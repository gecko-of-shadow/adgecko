#!/usr/bin/env -S deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com --allow-run=git
// Refresh the YouTube port of uBlock Origin's own filters.
//
//   deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com --allow-run=git \
//     scripts/sync-ubo-youtube.mjs [--uassets <commit|master>] [--ubo <tag> --ubo-commit <40-hex>]
//
// (The weekly workflow also limits --allow-write to src/vendor, src/rules and
// its temp dir.) Pulls uBlockOrigin/uAssets filters/{filters,quick-fixes,unbreak}.txt
// at a pinned commit and gorhill/uBlock scriptlet sources at a release tag
// whose commit must equal ublock_commit in src/vendor/ubo-youtube-meta.json
// (a new tag needs --ubo-commit, after a review of that commit), keeps
// only the YouTube-scoped filters (as uBO would see them on Chromium, MV2,
// no HTML filtering), and writes:
//   src/vendor/ubo-youtube.js            MAIN-world scriptlets, built exactly as uBO injects them
//   src/vendor/ubo-youtube.css           plain cosmetic hides
//   src/rules/ubo-youtube-network.json   DNR rules (uBO's own DNR converter)
//   src/vendor/ubo-youtube-meta.json     commits used, ported and skipped filters
// uBlock Origin and uAssets are GPLv3; see src/vendor/LICENSE-uBlock.md.
import { widenYoutubeExpireWindow } from "./lib/youtube-expire-window.mjs";
import { ensurePlayerAdsPruned, excludeCaptchaFromAdMediaRule, unmatchedPatchErrors } from "./lib/youtube-local-patches.mjs";
import { expectedUboCommit, verifyUboClone } from "./lib/ubo-commit-pin.mjs";
const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const arg = (k, d) => { const i = Deno.args.indexOf(k); return i >= 0 ? Deno.args[i + 1] : d; };
const run = async (cmd, cwd) => {
  const out = await new Deno.Command(cmd[0], { args: cmd.slice(1), cwd, stdout: "piped", stderr: "piped" }).output();
  if (!out.success) throw new Error(cmd.join(" ") + "\n" + new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout).trim();
};

const uboTag = arg("--ubo", "1.75.0");
// The uBO code below is imported and run, so the clone must be the commit
// pinned in src/vendor/ubo-youtube-meta.json (or --ubo-commit, after a
// review); a moved tag stops here (review 2026-11-16).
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
const LISTS = ["filters", "quick-fixes", "unbreak"];
const texts = {};
for (const name of LISTS) {
  const res = await fetch(`https://raw.githubusercontent.com/uBlockOrigin/uAssets/${uassets}/filters/${name}.txt`);
  if (!res.ok) throw new Error(name + " " + res.status);
  texts[name] = await res.text();
}

const sfp = await import(`file://${tmp}/ubo/src/js/static-filtering-parser.js`);
const { builtinScriptlets } = await import(`file://${tmp}/ubo/src/js/resources/scriptlets.js`);
const { dnrRulesetFromRawLists } = await import(`file://${tmp}/ubo/src/js/static-dnr-filtering.js`);

// uBO on Chromium (MV2): no html filtering, native :has().
const ENV = ["chromium", "ublock", "native_css_has", "user_stylesheet"];
// Hosts our MAIN-world YouTube content script runs on (manifest scope).
// www.youtube-nocookie.com is here for embedded players only: the manifest
// matches its /embed/ paths in every frame, and no other path of that host.
// music.youtube.com and www.youtubekids.com (the owner's choice of 2026-12-07): the
// page-world bundle runs in their top frame. No other file of the layer runs there.
const HOSTS = ["www.youtube.com", "m.youtube.com", "youtube.com", "www.youtube-nocookie.com", "music.youtube.com", "www.youtubekids.com"];
const ancestors = (h) => { const p = h.split("."); const out = []; for (let i = 0; i < p.length - 1; i++) out.push(p.slice(i).join(".")); return out; };
const ytRe = /youtube|youtubekids|youtube-nocookie/;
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
const ported = { scriptlets: [], cosmetic: [], network: [] };
const skipped = [];
const perHost = Object.fromEntries(HOSTS.map((h) => [h, { js: new Map(), jsEx: new Set(), css: new Set(), cssEx: new Set() }]));
const networkLines = [];
// Local additions, each the Chrome-scriptlet form of a uAssets filter that uBO
// only applies on Firefox (cap_html_filtering $replace branch). A test-machine
// trace (2026-10-16): SPA starts sat ~4s on a SABR wait when get_watch kept
// "adPlacements" (the Chromium branch only rewrites "adSlots" there).
texts.local = [
  "! from: ||youtube.com/youtubei/v1/get_watch?$xhr,1p,replace=/\"adPlacements\"/\"no_ads\"/ (filters.txt, Firefox-only)",
  "www.youtube.com##+js(trusted-rpfr, '\"adPlacements\"', '\"no_ads\"', /get_watch?)",
].join("\n");
for (const name of [...LISTS, "local"]) {
  const pruned = sfp.utils.preparser.prune(texts[name], ENV);
  for (const raw of pruned.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("!") || !ytRe.test(line)) continue;
    const m = /^([^#\s]*?)(#@?#)(\+js\(.*\)|\^.*|.*)$/.exec(line);
    if (m && m[1] !== undefined && line.includes("#")) {
      const [, spec, sep, body] = m;
      const hosts = HOSTS.filter((h) => hostsApply(spec, h));
      if (!spec || !ytRe.test(spec)) continue; // other sites' rules that merely mention youtube
      if (!hosts.length) { skipped.push({ list: name, filter: line, why: "host outside our YouTube content-script scope (manifest limit to www/m/youtube.com, YouTube Music, YouTube Kids and embedded www.youtube-nocookie.com players)" }); continue; }
      if (body.startsWith("+js(")) {
        parser.parse(line);
        const args = parser.getScriptletArgs();
        let token = args[0] ? args[0] + (args[0].endsWith(".js") ? "" : ".js") : "";
        const s = byName.get(token);
        if (args.length && !s) { skipped.push({ list: name, filter: line, why: "scriptlet not in uBO " + uboTag }); continue; }
        const key = JSON.stringify([s ? s.name.slice(0, -3) : "", ...args.slice(1)]);
        for (const h of hosts) {
          if (sep === "#@#") perHost[h].jsEx.add(key);
          else perHost[h].js.set(key, line);
        }
        ported.scriptlets.push(line);
      } else if (body.startsWith("^")) {
        skipped.push({ list: name, filter: line, why: "HTML filtering is Firefox-only (not possible in Chrome MV3)" });
      } else {
        parser.parse(line);
        if (parser.hasError() || parser.isProceduralFilter?.() || /:(has-text|upward|xpath|remove|style|min-text-length|watch-attr|matches-css|matches-attr|matches-path|matches-prop|others|remove-attr|remove-class)\(/.test(body)) {
          skipped.push({ list: name, filter: line, why: "procedural cosmetic filter (needs uBO's procedural engine)" });
          continue;
        }
        for (const h of hosts) (sep === "#@#" ? perHost[h].cssEx : perHost[h].css).add(body);
        ported.cosmetic.push(line);
      }
      continue;
    }
    if (line.includes("##") || line.includes("#@#") || line.includes("#$#")) continue;
    networkLines.push({ list: name, line });
  }
}

// ---- scriptlets, assembled like uBO's scriptlet-filtering-core.js ----
const WORLDS = ["MAIN", "ISOLATED"];
// Every ported scriptlet belongs to a group. Groups are switched here, at
// generation time only: the bundle no longer reads a localStorage override,
// which the page itself could write (Block I hardening). Test harnesses edit
// the `defaults` line of the generated prelude instead.
// Groups in OFF_BY_DEFAULT patch page-wide globals or rewrite YouTube's own
// bootstrap/request code; they are off until proven safe in Chrome (0.2.17:
// 9b82bf8 with them on left youtube.com blank).
const TOGGLES = {
  "replace-node-text.js": "rpnt",
  "trusted-replace-node-text.js": "rpnt",
  "remove-node-text.js": "rmnt",
  "trusted-prevent-dom-bypass.js": "domBypass",
  "trusted-edit-inbound-object.js": "inboundEdit",
  "adjust-setTimeout.js": "nanoStb",
  "json-prune.js": "jsonPrune",
  "json-prune-fetch-response.js": "pruneFetch",
  "json-prune-xhr-response.js": "pruneXhr",
  "trusted-replace-fetch-response.js": "replaceFetch",
  "trusted-replace-xhr-response.js": "replaceXhr",
  "set-constant.js": "setConstant",
  "json-edit-fetch-response.js": "jsonEditFetch",
};
// rpnt (105-byte wait-reply reload + UA hint), inboundEdit (/player request markers)
// and nanoStb are on as in uBO Lite's default ruleset (test machine 2026-10-16: uBOL
// got the same 105-byte waits but started in ~1s). rmnt/domBypass stay off.
const PATCHES = [[
  "    const editObj = obj => {\n        let clone;",
  [
    "    // adgecko: a root filter \"[?.key]\" can only match an object that",
    "    // carries that key, or an array with an element that does, so skip the",
    "    // full stringify/parse clone otherwise. On JSON.stringify this ran on",
    "    // every call (top CPU item on the homepage).",
    "    // A dotted root filter \"[?.a.b.c]\" (uAssets 1fbf62c) is walked in full.",
    "    const rootKey = /^\\[\\?\\.([A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*)\\]/.exec(jsonq);",
    "    const rootPath = rootKey !== null ? rootKey[1].split('.') : [];",
    "    const hasRootKey = o => { for ( const k of rootPath ) { if ( typeof o !== 'object' || o === null ) { return false; } o = o[k]; } return o !== undefined; };",
    "    const editObj = obj => {",
    "        if ( rootKey !== null && (Array.isArray(obj) ? obj.some(hasRootKey) : hasRootKey(obj)) === false ) { return; }",
    "        let clone;",
  ].join("\n"),
]];
// Local edits to filter arguments (the rpnt payload uBO splices into YouTube's
// inline script). Same checks, less page-wide work: its document observer ran
// player API calls (getStatsForNerds etc.) on every mutation batch, on every
// page. Now: watch/embed URL test first, and at most one check per 250ms.
// Leave the Array.prototype.push trap's test order alone: constructor.name
// first keeps it from reading .length on DOM prototypes ("Illegal invocation").
const ARG_PATCHES = [
  [
    // `o` is the payload's working marker list and `t` its full list (the
    // payload's own last branch is "else o=t"). Upstream renames these
    // minified variables from time to time (uAssets c7e01d3: list `r`, locals
    // `e,l` / `i`; uAssets 1fbf62c: list `n`, locals `e,i` / `l`; uAssets
    // 461b899: list `o`, locals `e,l` / `i`, and `n` is now the player
    // getter); re-check the names whenever this patch stops matching.
    "const e=()=>{let e,l,{player:i,",
    // Also in this patch (adgecko, 2026-11-20): when the address names another
    // video and the marker list is empty, the list starts again. Upstream keeps
    // an empty list until the page is not a watch page; in a live test every
    // later video in that tab then waited 5 to 14 s with no recovery attempt.
    // `gkv` is declared by the next patch.
    "const e=()=>{if(!window.location.href.includes(\"/watch?\")&&!window.location.href.includes(\"/embed/\"))return void(o=t);const gk=location.pathname+\"|\"+new URLSearchParams(location.search).get(\"v\");gk!==gkv&&(gkv=gk,0===o.length&&(o=t));let e,l,{player:i,",
  ],
  [
    "let r=!1,o=t;const a=",
    "let r=!1,o=t,gkv=\"\";const a=",
  ],
  [
    "e(),new MutationObserver((()=>{e()})).observe(document,",
    "e();let q=0;new MutationObserver((()=>{q||(q=setTimeout((()=>{q=0,e()}),250))})).observe(document,",
  ],
  // The guarded #masthead read (a third patch, added for uAssets c7e01d3) is
  // upstream again since uAssets 1fbf62c; test/ubo-rpnt-payload.test.js still
  // checks that the shipped payload does not throw without #masthead.
];
const patchHits = new Set();
const argPatchHits = new Set();
const patchArg = (a) => ARG_PATCHES.reduce((s, [from, to], i) => {
  if (!s.includes(from)) return s;
  argPatchHits.add(i);
  return s.replace(from, to);
}, a);
const OFF_BY_DEFAULT = ["rmnt", "domBypass"];
const TOGGLE_PRELUDE = `const uboOn = (() => {
  const defaults = ${JSON.stringify(Object.fromEntries(OFF_BY_DEFAULT.map((k) => [k, false])))};
  return (key) => defaults[key] !== false;
})();
`;
// Neutral global ids (Symbol.for registry; no product name for the page to spot).
// MARKER_MAIN also tells src/youtube.js that uBO's layer is present.
const MARKER_MAIN = "gk.u";
const MARKER_ISOLATED = "gk.ui";
const fnCodeBy = { MAIN: new Map(), ISOLATED: new Map() };
let fnCode;
const addDeps = (names) => {
  const queue = [...names];
  while (queue.length) {
    const n = queue.shift();
    if (fnCode.has(n)) continue;
    const d = byName.get(n);
    if (!d) throw new Error("missing dependency " + n);
    // Local patch (see PATCHES): cheap root-key guard in editInboundObjectFn.
    // A Windows checkout (core.autocrlf) gives CRLF sources; PATCHES are LF.
    fnCode.set(n, PATCHES.reduce((code, [from, to], i) => {
      if (!code.includes(from)) return code;
      patchHits.add(i);
      return code.replace(from, to);
    }, d.fn.toString().replaceAll("\r\n", "\n")));
    queue.push(...(d.dependencies || []));
  }
};
const hostCallsBy = { MAIN: {}, ISOLATED: {} };
for (const world of WORLDS) {
fnCode = fnCodeBy[world];
const hostCalls = hostCallsBy[world];
for (const h of HOSTS) {
  const calls = [];
  for (const [key] of perHost[h].js) {
    if (perHost[h].jsEx.has(key) || perHost[h].jsEx.has('[""]')) continue;
    const args = JSON.parse(key);
    const d = byName.get(args[0] + ".js");
    if ((d.world === "ISOLATED" ? "ISOLATED" : "MAIN") !== world) continue;
    addDeps([d.name]);
    const fname = /^function\s+([^(\s]+)\s*\(/.exec(d.fn.toString())[1];
    const toggle = TOGGLES[d.name] || d.name.replace(/\.js$/, "");
    calls.push({ code: `if (uboOn(${JSON.stringify(toggle)})) try {\n\t${fname}(${JSON.stringify(args.slice(1).map(patchArg)).slice(1, -1)});\n} catch (e) {\n}`, priority: d.priority ?? 0, toggle });
  }
  calls.sort((a, b) => a.priority === b.priority ? a.code.localeCompare(b.code) : b.priority - a.priority);
  hostCalls[h] = calls.map((c) => c.code);
}
}
// A local patch that matched nothing stops the sync here, before any file is
// written (CONCERNS H4; the drift workflow header relies on this).
const unmatched = unmatchedPatchErrors([
  { name: "PATCHES", count: PATCHES.length, hits: patchHits, why: "upstream scriptlet changed" },
  { name: "ARG_PATCHES", count: ARG_PATCHES.length, hits: argPatchHits, why: "upstream payload changed" },
]);
if (unmatched.length) throw new Error(unmatched.join("\n"));
for (const world of WORLDS) {
const fnCode = fnCodeBy[world];
const hostCalls = hostCallsBy[world];
const fnDefs = Array.from(fnCode.values()).sort((a, b) => a.localeCompare(b));
var banner = `// GENERATED by scripts/sync-ubo-youtube.mjs. Do not edit by hand.
// Scriptlet code: uBlock Origin ${uboTag} (gorhill/uBlock@${uboCommit}), GPLv3.
// Filters: uBlockOrigin/uAssets@${uassets} (filters, quick-fixes, unbreak), GPLv3.
// Copyright (C) Raymond Hill and contributors. See src/vendor/LICENSE-uBlock.md.
`;
const groups = new Map();
for (const h of HOSTS) {
  const body = hostCalls[h].join("\n\n");
  if (!groups.has(body)) groups.set(body, []);
  groups.get(body).push(h);
}
const GUARD = world === "MAIN" ? MARKER_MAIN : MARKER_ISOLATED;
// Install once per document: each filter is its own uBO proxy (that layering is
// by design), but the bundle itself must never stack a second time.
let js = banner + "(function() {\n// >>>> start of private namespace\n;\nif (globalThis[Symbol.for(" + JSON.stringify(GUARD) + ")]) { return; }\nif (" + JSON.stringify(world) + " !== \"MAIN\") { try { Object.defineProperty(globalThis, Symbol.for(" + JSON.stringify(GUARD) + "), { value: true }); } catch (e) {} }\nconst scriptletGlobals = {};\n" + TOGGLE_PRELUDE + "\n" + fnDefs.join("\n\n") + "\n\nconst hostname = location.hostname;\n";
for (const [body, hosts] of groups) {
  if (!body) continue;
  js += `\nif (${JSON.stringify(hosts)}.includes(hostname)) {\n${body}\n}\n`;
}
if (world === "MAIN") js += "\n// Tells src/youtube.js that uBO's filters own player-response pruning.\ntry { Object.defineProperty(globalThis, Symbol.for(" + JSON.stringify(MARKER_MAIN) + "), { value: true }); } catch (e) {\n}\n";
js += "\n// <<<< end of private namespace\n})();\n";
if (world === "MAIN") {
  const pruned = ensurePlayerAdsPruned(js);
  if (pruned.patched !== 2 && pruned.patched !== 0) throw new Error("playerAds prune patch applied " + pruned.patched + " time(s)");
  js = pruned.source;
}
await Deno.writeTextFile(ROOT + (world === "MAIN" ? "src/vendor/ubo-youtube.js" : "src/vendor/ubo-youtube-isolated.js"), js);
}

// ---- cosmetic ----
const cssRules = new Map();
for (const h of HOSTS) for (const sel of perHost[h].css) if (!perHost[h].cssEx.has(sel)) cssRules.set(sel, true);
const css = banner.replace(/^\/\/ (.*)$/gm, "/* $1 */") + Array.from(cssRules.keys()).map((s) => `${s} { display: none !important; }`).join("\n") + "\n";
await Deno.writeTextFile(ROOT + "src/vendor/ubo-youtube.css", css);
for (const h of HOSTS) for (const sel of perHost[h].cssEx) ported.cosmetic.push(`(exception) ${h}#@#${sel} — no matching hide in these lists; nothing to undo`);

// ---- network: uBO's own DNR converter over the YouTube-related lines ----
const result = await dnrRulesetFromRawLists([{ name: "youtube", text: networkLines.map((x) => x.line).join("\n") }], { env: ENV });
const ytDomain = (d) => ytRe.test(d);
const PRIORITY_BASE = 2000001; // must outrank the general ruleset's YouTube allowAllRequests / video-CDN allow (2000000)
const rules = [];
for (const r of result.network.ruleset || []) {
  if (r._error || r._warning) { skipped.push({ filter: JSON.stringify(r), why: "uBO DNR converter: " + (r._error || r._warning) }); continue; }
  const c = r.condition || {};
  const init = c.initiatorDomains || [];
  const targetsYt = (c.requestDomains || []).some(ytDomain) || /^\|\|[^/^*]*(youtube|googlevideo)/.test(c.urlFilter || "") || /youtube|googlevideo/.test(c.regexFilter || "");
  const onYt = init.some(ytDomain);
  const keep = onYt || (r.action.type === "block" && targetsYt && !init.length);
  if (!keep) continue;
  const clean = JSON.parse(JSON.stringify(r, (k, v) => (k.startsWith("_") ? undefined : v)));
  clean.priority = PRIORITY_BASE + (clean.priority || 1);
  rules.push(clean);
}
rules.forEach((r, i) => { r.id = i + 1; });
// Upstream's videoplayback?expire= decoy window is only widened after real links
// break; widen it locally (allow-only) or stop here. See scripts/lib/youtube-expire-window.mjs.
const expireFix = widenYoutubeExpireWindow(rules);
excludeCaptchaFromAdMediaRule(expireFix.rules);
console.log("videoplayback expire window: " + expireFix.action);
await Deno.writeTextFile(ROOT + "src/rules/ubo-youtube-network.json", JSON.stringify(expireFix.rules, null, 1) + "\n");
for (const x of networkLines) ported.network.push(x.line);

const meta = {
  generated_at_utc: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  uassets_commit: uassets,
  local_additions: texts.local.split("\n"),
  ublock_tag: uboTag,
  ublock_commit: uboCommit,
  env: ENV,
  toggles: TOGGLES,
  off_by_default: OFF_BY_DEFAULT,
  hosts: HOSTS,
  scriptlet_calls: Object.fromEntries(WORLDS.map((w) => [w, Object.fromEntries(HOSTS.map((h) => [h, hostCallsBy[w][h].length]))])),
  css_rules: cssRules.size,
  dnr_rules: rules.length,
  ported,
  skipped,
};
await Deno.writeTextFile(ROOT + "src/vendor/ubo-youtube-meta.json", JSON.stringify(meta, null, 2) + "\n");
await Deno.remove(tmp, { recursive: true });
console.log(JSON.stringify({ uassets, uboCommit, calls: meta.scriptlet_calls, css: cssRules.size, dnr: rules.length, skipped: skipped.length }));
Deno.exit(0);
