#!/usr/bin/env -S deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com --allow-run=git
// The Firefox-only YouTube filters of uBlock Origin, for the Firefox build.
//
//   deno run --allow-read --allow-write --allow-net=raw.githubusercontent.com --allow-run=git \
//     scripts/sync-firefox-youtube.mjs [--check] [--uassets <40-hex commit>]
//
// uBO has two forms of its YouTube filters. Chrome cannot change a response,
// so there uBO runs page scripts (scripts/sync-ubo-youtube.mjs ports those
// for both builds). Firefox can change a response before the page reads it
// (webRequest.filterResponseData), so there uBO uses network filters with the
// replace= option instead (the !#if cap_html_filtering branch of uAssets).
// This script reads that branch and writes firefox/rules/youtube-responses.json
// for firefox/src/responses.js.
//
// It reads the uAssets lists at the commit that src/vendor/ubo-youtube-meta.json
// pins (the Chrome sync's commit, so both builds use one uAssets state), and
// runs uBO's own preparser (the !#if lines) and replace= parser from a clone of
// the pinned uBO release, as the Chrome sync does (same commit check).
// What it keeps, each written out with the filter it came from:
//   ||<YouTube host><path>$<options> network filters with replace=/re/text/flags,
//   options xhr, 1p, 3p, script, doc, domain=. A filter with another option is
//   skipped and named in "skipped".
// What it skips and names: exceptions (@@), replace=json: forms, and HTML
// filters (##^): the page scripts of the Chrome sync still cover those.
// --check writes nothing and exits 1 when the file would change.
// uBlock Origin and uAssets are GPLv3; see src/vendor/LICENSE-uBlock.md.
import { expectedUboCommit, verifyUboClone } from "./lib/ubo-commit-pin.mjs";

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const OUT = ROOT + "firefox/rules/youtube-responses.json";
const args = Deno.args;
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const CHECK = args.includes("--check");
const run = async (cmd, cwd) => {
  const out = await new Deno.Command(cmd[0], { args: cmd.slice(1), cwd, stdout: "piped", stderr: "piped" }).output();
  if (!out.success) throw new Error(cmd.join(" ") + "\n" + new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout).trim();
};

// uBO's Firefox build: the env tokens its preparser sees (src/js/static-filtering-parser.js).
export const ENV_FIREFOX = ["firefox", "ublock", "html_filtering", "ipaddress", "native_css_has", "user_stylesheet"];
export const LISTS = ["filters", "quick-fixes", "unbreak"];
const YT_HOST = /(^|\.)(youtube|youtubekids|youtube-nocookie)\.com$/;

// Options that the Firefox build can express. Each maps to a part of a
// declarativeNetRequest-shaped condition (firefox/src/engine.js reads it).
const TYPE_OPTIONS = { xhr: "xmlhttprequest", xmlhttprequest: "xmlhttprequest", script: "script", doc: "main_frame", document: "main_frame" };

// Splits "a,b,replace=/x\,y/z/" at the commas that are not escaped.
export function splitOptions(text) {
  const out = [];
  let cur = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && i + 1 < text.length) { cur += ch + text[i + 1]; i++; continue; }
    if (ch === ",") { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

// One network filter line -> { rule } or { why } (not taken). parseReplace is
// uBO's parseReplaceByRegexValue: { re, replacement } or undefined.
export function toRule(line, parseReplace) {
  if (line.startsWith("@@")) return { why: "exception filter: the Firefox build has no replace= exceptions" };
  const dollar = line.lastIndexOf("$", line.indexOf("replace=") >= 0 ? line.indexOf("replace=") : line.length);
  if (dollar < 0) return { why: "no options" };
  const pattern = line.slice(0, dollar);
  const m = /^\|\|([a-z0-9.-]+)(\/[^\s*^|]*)?$/.exec(pattern);
  if (!m) return { why: "pattern is not ||host/path" };
  const host = m[1];
  if (!YT_HOST.test(host)) return { why: "host is not a YouTube host" };
  const condition = { requestDomains: [host], urlFilter: pattern };
  let replace = null;
  const types = [];
  const init = [];
  const exInit = [];
  for (const opt of splitOptions(line.slice(dollar + 1))) {
    if (opt.startsWith("replace=")) {
      const value = opt.slice("replace=".length);
      if (!value.startsWith("/")) return { why: "replace= that is not /regex/text/ (json: forms are not built)" };
      const r = parseReplace(value);
      if (!r || !r.re) return { why: "replace= value that uBO does not parse" };
      replace = { pattern: r.re.source, flags: r.re.flags, replacement: r.replacement };
    } else if (TYPE_OPTIONS[opt]) {
      if (!types.includes(TYPE_OPTIONS[opt])) types.push(TYPE_OPTIONS[opt]);
    } else if (opt === "1p" || opt === "first-party") {
      condition.domainType = "firstParty";
    } else if (opt === "3p" || opt === "third-party") {
      condition.domainType = "thirdParty";
    } else if (opt.startsWith("domain=") || opt.startsWith("from=")) {
      for (const d of opt.slice(opt.indexOf("=") + 1).split("|")) {
        const neg = d.startsWith("~");
        const name = (neg ? d.slice(1) : d).toLowerCase();
        if (!/^[a-z0-9.-]+$/.test(name) || name.endsWith(".*")) return { why: "domain= entry that is not a plain host: " + d };
        (neg ? exInit : init).push(name);
      }
    } else {
      return { why: "option the Firefox build does not take: " + opt };
    }
  }
  if (!replace) return { why: "no replace= option" };
  if (types.length) condition.resourceTypes = types;
  if (init.length) condition.initiatorDomains = init;
  if (exInit.length) condition.excludedInitiatorDomains = exInit;
  return { rule: { condition, replace } };
}

// The kept rules and the skipped lines of the pruned list texts.
export function collect(pruned, parseReplace) {
  const rules = [];
  const skipped = [];
  const seen = new Set();
  for (const name of LISTS) {
    for (const raw of String(pruned[name] || "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith("!") || !/youtube/.test(line)) continue;
      if (line.includes("##^") || line.includes("#@#^")) {
        if (!seen.has(line)) { seen.add(line); skipped.push({ list: name, filter: line, why: "HTML filtering is not built in the Firefox build (the Chrome sync's page scripts cover it)" }); }
        continue;
      }
      if (!line.includes("replace=") || line.includes("#")) continue;
      if (seen.has(line)) continue;
      seen.add(line);
      const r = toRule(line, parseReplace);
      if (r.rule) rules.push(Object.assign({ id: rules.length + 1, list: name, filter: line }, r.rule));
      else skipped.push({ list: name, filter: line, why: r.why });
    }
  }
  return { rules, skipped };
}

async function main() {
  const meta = JSON.parse(await Deno.readTextFile(ROOT + "src/vendor/ubo-youtube-meta.json"));
  const uassets = arg("--uassets", meta.uassets_commit);
  if (!/^[0-9a-f]{40}$/.test(uassets)) throw new Error("--uassets must be a 40-hex commit (default: uassets_commit of src/vendor/ubo-youtube-meta.json)");
  const uboTag = meta.ublock_tag;
  const uboExpected = expectedUboCommit({ tag: uboTag, commitArg: null, meta });
  const tmp = await Deno.makeTempDir({ prefix: "ubo-fx-sync-" });
  try {
    await run(["git", "clone", "-q", "--depth", "1", "--branch", uboTag, "https://github.com/gorhill/uBlock", tmp + "/ubo"]);
    const uboCommit = await verifyUboClone({ tag: uboTag, expected: uboExpected, revParse: () => run(["git", "rev-parse", "HEAD"], tmp + "/ubo") });
    const sfp = await import(`file://${tmp}/ubo/src/js/static-filtering-parser.js`);
    const pruned = {};
    for (const name of LISTS) {
      const res = await fetch(`https://raw.githubusercontent.com/uBlockOrigin/uAssets/${uassets}/filters/${name}.txt`);
      if (!res.ok) throw new Error(name + " " + res.status);
      pruned[name] = sfp.utils.preparser.prune(await res.text(), ENV_FIREFOX);
    }
    const { rules, skipped } = collect(pruned, sfp.parseReplaceByRegexValue);
    if (!rules.length) throw new Error("no replace= filter for YouTube found: refusing to write an empty file");
    const out = {
      _about: "Generated by scripts/sync-firefox-youtube.mjs. Do not edit. uBlock Origin's Firefox-only YouTube network filters with replace=, for firefox/src/responses.js. GPLv3, see src/vendor/LICENSE-uBlock.md.",
      generated_at_utc: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
      uassets_commit: uassets,
      ublock_tag: uboTag,
      ublock_commit: uboCommit,
      env: ENV_FIREFOX,
      rules,
      skipped,
    };
    const strip = (o) => JSON.stringify(Object.assign({}, o, { generated_at_utc: "" }));
    let old = null;
    try { old = JSON.parse(await Deno.readTextFile(OUT)); } catch { /* no file yet */ }
    if (CHECK) {
      const same = old && strip(old) === strip(out);
      console.log(same ? "unchanged: " + rules.length + " rules" : "CHANGED: run without --check and review the diff");
      Deno.exit(same ? 0 : 1);
    }
    if (old && strip(old) === strip(out)) {
      console.log("unchanged: " + rules.length + " rules, " + skipped.length + " skipped");
      return;
    }
    await Deno.mkdir(ROOT + "firefox/rules", { recursive: true });
    await Deno.writeTextFile(OUT, JSON.stringify(out, null, 2) + "\n");
    console.log("wrote firefox/rules/youtube-responses.json: " + rules.length + " rules, " + skipped.length + " skipped");
  } finally {
    await Deno.remove(tmp, { recursive: true }).catch(() => {});
  }
}

if (import.meta.main) await main();
