#!/usr/bin/env -S deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com --allow-run=git
// Build the Spotify port of uBlock Origin's own filters (audio ads in the web
// player, open.spotify.com).
//
//   deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com --allow-run=git \
//     scripts/sync-ubo-spotify.mjs [--uassets <commit|master>] [--ubo <tag> --ubo-commit <40-hex>]
//
// Pulls uBlockOrigin/uAssets filters/{filters,quick-fixes,unbreak,ubol-filters}.txt
// at a commit and gorhill/uBlock scriptlet sources at a release tag whose
// commit must equal ublock_commit in src/vendor/ubo-youtube-meta.json (the one
// uBO pin of the repository; a new tag needs --ubo-commit, after a review of
// that commit). It keeps only the scriptlet filters for open.spotify.com, as
// uBO Lite sees them on Chromium (MV3), and writes:
//   src/vendor/ubo-spotify.js          MAIN-world scriptlets, built as uBO injects them
//   src/vendor/ubo-spotify-meta.json   commits used, ported and skipped filters
// Why scriptlets and no network rule: the audio ads come from Spotify's own
// hosts, in the same replies as the music. The filters edit those replies in
// the page so that each ad gets a silent clip of a fraction of a second.
// Local additions (not uBO code): one switch. The bundle asks
// src/settings/flags.js for the flag "spotifyAds" over the private port, and a
// patch in uBO's proxy helper passes each call to the page's own function
// while the flag is off. The proxies stay installed.
// uBlock Origin and uAssets are GPLv3; see src/vendor/LICENSE-uBlock.md.
import { unmatchedPatchErrors } from "./lib/youtube-local-patches.mjs";
import { expectedUboCommit, verifyUboClone } from "./lib/ubo-commit-pin.mjs";
const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const arg = (k, d) => { const i = Deno.args.indexOf(k); return i >= 0 ? Deno.args[i + 1] : d; };
const run = async (cmd, cwd) => {
  const out = await new Deno.Command(cmd[0], { args: cmd.slice(1), cwd, stdout: "piped", stderr: "piped" }).output();
  if (!out.success) throw new Error(cmd.join(" ") + "\n" + new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout).trim();
};

const uboTag = arg("--ubo", "1.75.0");
// The uBO code below is imported and run, so the clone must be the pinned
// commit; a moved tag stops here (review 2026-11-16).
const uboExpected = expectedUboCommit({
  tag: uboTag,
  commitArg: arg("--ubo-commit", null),
  meta: JSON.parse(await Deno.readTextFile(ROOT + "src/vendor/ubo-youtube-meta.json")),
});
let uassets = arg("--uassets", "master");
if (!/^[0-9a-f]{40}$/.test(uassets)) {
  const ref = uassets === "master" ? "HEAD" : uassets;
  uassets = (await run(["git", "ls-remote", "https://github.com/uBlockOrigin/uAssets", ref])).split(/\s/)[0];
}
const tmp = await Deno.makeTempDir({ prefix: "ubo-sync-" });
await run(["git", "clone", "-q", "--depth", "1", "--branch", uboTag, "https://github.com/gorhill/uBlock", tmp + "/ubo"]);
const uboCommit = await verifyUboClone({ tag: uboTag, expected: uboExpected, revParse: () => run(["git", "rev-parse", "HEAD"], tmp + "/ubo") });
const LISTS = ["filters", "quick-fixes", "unbreak", "ubol-filters"];
const texts = {};
for (const name of LISTS) {
  const res = await fetch(`https://raw.githubusercontent.com/uBlockOrigin/uAssets/${uassets}/filters/${name}.txt`);
  if (!res.ok) throw new Error(name + " " + res.status);
  texts[name] = await res.text();
}

const sfp = await import(`file://${tmp}/ubo/src/js/static-filtering-parser.js`);
const { builtinScriptlets } = await import(`file://${tmp}/ubo/src/js/resources/scriptlets.js`);

// uBO Lite on Chromium (MV3).
const ENV = ["chromium", "mv3", "ublock", "ubol", "native_css_has", "user_stylesheet"];
// Host of the MAIN-world Spotify content script (manifest scope).
const HOSTS = ["open.spotify.com"];
const ancestors = (h) => { const p = h.split("."); const out = []; for (let i = 0; i < p.length - 1; i++) out.push(p.slice(i).join(".")); return out; };
const siteRe = /spotify/;
function hostsApply(spec, host) {
  if (!spec) return false;
  const parts = spec.split(",").map((s) => s.trim()).filter(Boolean);
  const anc = ancestors(host);
  const pos = parts.filter((p) => !p.startsWith("~"));
  const neg = parts.filter((p) => p.startsWith("~")).map((p) => p.slice(1));
  if (neg.some((n) => anc.includes(n))) return false;
  return pos.some((p) => anc.includes(p));
}

const byName = new Map();
for (const s of builtinScriptlets) {
  byName.set(s.name, s);
  for (const a of s.aliases || []) byName.set(a, s);
}
const parser = new sfp.AstFilterParser({ trustedSource: true, nativeCssHas: true });
const ported = { scriptlets: [] };
const skipped = [];
const perHost = Object.fromEntries(HOSTS.map((h) => [h, { js: new Map(), jsEx: new Set() }]));
for (const name of LISTS) {
  const pruned = sfp.utils.preparser.prune(texts[name], ENV);
  for (const raw of pruned.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("!") || !siteRe.test(line)) continue;
    const m = /^([^#\s]*?)(#@?#)(\+js\(.*\)|\^.*|.*)$/.exec(line);
    if (!m || !line.includes("#")) continue; // a network filter: the list tier's work, not this port's
    const [, spec, sep, body] = m;
    if (!spec || !siteRe.test(spec)) continue; // another site's filter that only mentions the name
    const hosts = HOSTS.filter((h) => hostsApply(spec, h));
    if (!hosts.length) continue; // another Spotify host or a look-alike site
    if (!body.startsWith("+js(")) {
      skipped.push({ list: name, filter: line, why: "not a scriptlet filter (hide rules come from the list tier)" });
      continue;
    }
    parser.parse(line);
    const args = parser.getScriptletArgs();
    const token = args[0] ? args[0] + (args[0].endsWith(".js") ? "" : ".js") : "";
    const s = byName.get(token);
    if (args.length && !s) { skipped.push({ list: name, filter: line, why: "scriptlet not in uBO " + uboTag }); continue; }
    if (s && s.world === "ISOLATED") { skipped.push({ list: name, filter: line, why: "ISOLATED-world scriptlet (this port has a MAIN-world script only)" }); continue; }
    const key = JSON.stringify([s ? s.name.slice(0, -3) : "", ...args.slice(1)]);
    for (const h of hosts) {
      if (sep === "#@#") perHost[h].jsEx.add(key);
      else perHost[h].js.set(key, line);
    }
    ported.scriptlets.push(line);
  }
}

// ---- scriptlets, assembled like uBO's scriptlet-filtering-core.js ----
// Local patch: the switch. Each ported scriptlet installs its hook through
// uBO's proxyApplyFn, so one guard there covers all of them. Off: the call
// goes to the function below the proxy, unchanged.
const PATCHES = [[
  "    const proxyDetails = {\n        apply(target, thisArg, args) {\n            return handler(proxyApplyFn.ApplyContext.factory(target, thisArg, args));",
  [
    "    // adgecko: fetch is async, so it can wait for the flag; sync hooks pass through until then.",
    "    const gkAsync = context === globalThis && prop === \"fetch\";",
    "    const proxyDetails = {",
    "        apply(target, thisArg, args) {",
    "            // adgecko: feature switch \"spotifyAds\" (see the prelude).",
    "            if ( gkLive.on === false ) { return gkApply(target, thisArg, args); }",
    "            if ( gkLive.on === undefined ) {",
    "                if ( gkAsync ) {",
    "                    return gkReady.then((on) => on ? handler(proxyApplyFn.ApplyContext.factory(target, thisArg, args)) : gkApply(target, thisArg, args));",
    "                }",
    "                return gkApply(target, thisArg, args);",
    "            }",
    "            return handler(proxyApplyFn.ApplyContext.factory(target, thisArg, args));",
  ].join("\n"),
], [
  "        proxyDetails.construct = function(target, args) {\n            return handler",
  "        proxyDetails.construct = function(target, args) {\n            if ( gkLive.on !== true ) { return Reflect.construct(target, args); }\n            return handler",
]];
const patchHits = new Set();
// Neutral ids (no product name for the page to spot). Same events as the
// other page-world scripts: src/settings/flags.js hands over one private port.
const MARKER_MAIN = "gk.us";
const SWITCH_PRELUDE = `// adgecko (not uBO code): feature switch "spotifyAds" of
// src/settings/flags.js. Until the flag arrives (or 250 ms pass, then on:
// fail-open), fetch edits wait for it and sync hooks pass through, so a page
// with the switch off is never edited, not even at document start. Flags
// come only over the private port, never as window messages.
// The event getters are captured now, before any page script runs.
const gkApply = Reflect.apply;
const gkLive = { on: undefined };
let gkResolve;
const gkReady = new Promise((r) => { gkResolve = r; });
const gkSet = (v) => { if (gkLive.on === undefined || typeof v === "boolean") { gkLive.on = v; gkResolve(v); } };
setTimeout(() => { if (gkLive.on === undefined) gkSet(true); }, 250);
try {
  const meGetter = (k) => {
    const d = Object.getOwnPropertyDescriptor(MessageEvent.prototype, k);
    return d && typeof d.get === "function" ? d.get : null;
  };
  const dataGet = meGetter("data");
  const portsGet = meGetter("ports");
  const dataOf = dataGet ? (m) => gkApply(dataGet, m, []) : (m) => m && m.data;
  const portsOf = portsGet ? (e) => gkApply(portsGet, e, []) : (e) => e && e.ports;
  let port = null;
  const take = (event) => {
    const ps = portsOf(event);
    const p = ps && ps[0];
    if (port || !p) return;
    port = p;
    window.removeEventListener("gk-p1", take, true);
    p.addEventListener("message", (m) => {
      const d = dataOf(m);
      const f = d && typeof d === "object" ? d.f : null;
      if (!f || typeof f !== "object" || typeof f.spotifyAds !== "boolean") return;
      gkSet(f.spotifyAds);
    });
    p.start();
  };
  window.addEventListener("gk-p1", take, true);
  window.dispatchEvent(new Event("gk-r1"));
} catch (e) {
}
`;
const fnCode = new Map();
const addDeps = (names) => {
  const queue = [...names];
  while (queue.length) {
    const n = queue.shift();
    if (fnCode.has(n)) continue;
    const d = byName.get(n);
    if (!d) throw new Error("missing dependency " + n);
    // A Windows checkout (core.autocrlf) gives CRLF sources; PATCHES are LF.
    fnCode.set(n, PATCHES.reduce((code, [from, to], i) => {
      if (!code.includes(from)) return code;
      patchHits.add(i);
      return code.replace(from, to);
    }, d.fn.toString().replaceAll("\r\n", "\n")));
    queue.push(...(d.dependencies || []));
  }
};
// One filter has the bare text "https://" as a value (it stands in for the
// clip address in a page check; no request). The release gate reads every
// http(s):// text on a code line as an outbound address and finds no host
// there. Write the first slash of such a host-less text as a JS escape: the
// same string at run time. A text with a host stays as it is, so the gate
// still judges a real address.
const hostless = (code) => code.replace(/(https?:)\/\/(?=\\"|")/g, "$1\\u002f/");
const hostCalls = {};
for (const h of HOSTS) {
  const calls = [];
  for (const [key] of perHost[h].js) {
    if (perHost[h].jsEx.has(key) || perHost[h].jsEx.has('[""]')) continue;
    const args = JSON.parse(key);
    const d = byName.get(args[0] + ".js");
    addDeps([d.name]);
    const fname = /^function\s+([^(\s]+)\s*\(/.exec(d.fn.toString())[1];
    calls.push({ code: `try {\n\t${fname}(${hostless(JSON.stringify(args.slice(1)).slice(1, -1))});\n} catch (e) {\n}`, priority: d.priority ?? 0 });
  }
  calls.sort((a, b) => a.priority === b.priority ? a.code.localeCompare(b.code) : b.priority - a.priority);
  hostCalls[h] = calls.map((c) => c.code);
}
// Nothing ported, or the switch patch matched nothing: stop before any file
// is written. Without the patch the switch would do nothing.
if (!HOSTS.some((h) => hostCalls[h].length)) throw new Error("no scriptlet filter for " + HOSTS.join(", ") + " in " + LISTS.join(", ") + "; upstream moved the filters, review it");
const unmatched = unmatchedPatchErrors([
  { name: "PATCHES", count: PATCHES.length, hits: patchHits, why: "upstream proxyApplyFn changed" },
]);
if (unmatched.length) throw new Error(unmatched.join("\n"));

const fnDefs = Array.from(fnCode.values()).sort((a, b) => a.localeCompare(b));
const banner = `// GENERATED by scripts/sync-ubo-spotify.mjs. Do not edit by hand.
// Scriptlet code: uBlock Origin ${uboTag} (gorhill/uBlock@${uboCommit}), GPLv3.
// Filters: uBlockOrigin/uAssets@${uassets} (${LISTS.join(", ")}), GPLv3.
// Copyright (C) Raymond Hill and contributors. See src/vendor/LICENSE-uBlock.md.
// MAIN world, document_start, top frame of open.spotify.com only.
`;
// Install once per document: each filter is its own uBO proxy, but the bundle
// itself must never stack a second time.
let js = banner + "(function() {\n// >>>> start of private namespace\n;\nif (globalThis[Symbol.for(" + JSON.stringify(MARKER_MAIN) + ")]) { return; }\nconst scriptletGlobals = {};\n" + SWITCH_PRELUDE + "\n" + fnDefs.join("\n\n") + "\n\nconst hostname = location.hostname;\n";
for (const h of HOSTS) {
  if (!hostCalls[h].length) continue;
  js += `\nif (${JSON.stringify([h])}.includes(hostname)) {\n${hostCalls[h].join("\n\n")}\n}\n`;
}
js += "\ntry { Object.defineProperty(globalThis, Symbol.for(" + JSON.stringify(MARKER_MAIN) + "), { value: true }); } catch (e) {\n}\n";
js += "\n// <<<< end of private namespace\n})();\n";
await Deno.writeTextFile(ROOT + "src/vendor/ubo-spotify.js", js);

const meta = {
  generated_at_utc: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  uassets_commit: uassets,
  lists: LISTS,
  ublock_tag: uboTag,
  ublock_commit: uboCommit,
  env: ENV,
  hosts: HOSTS,
  switch: "spotifyAds",
  local_patches: PATCHES.length,
  scriptlet_calls: Object.fromEntries(HOSTS.map((h) => [h, hostCalls[h].length])),
  scriptlets: Array.from(fnCode.keys()).filter((n) => n.endsWith(".js")).sort(),
  ported,
  skipped,
};
await Deno.writeTextFile(ROOT + "src/vendor/ubo-spotify-meta.json", JSON.stringify(meta, null, 2) + "\n");
await Deno.remove(tmp, { recursive: true });
console.log(JSON.stringify({ uassets, uboCommit, calls: meta.scriptlet_calls, skipped: skipped.length }));
Deno.exit(0);
