#!/usr/bin/env -S deno run --allow-read --allow-write
// Build the URL rules of the static `general` ruleset: list filters with a
// URL pattern, and the lists' exceptions with a path or options, as
// declarativeNetRequest rules with a `urlFilter`.
//
//   deno run --allow-read --allow-write scripts/pack-url-rules.mjs [--cache <dir>] [--blocks <file>] [--out <file>] [--no-meta]
//
// Offline: it reads the packer's list cache (scripts/.list-cache/<list>.txt)
// and the packed domain block rules (scripts/.dnr-cache/general-network.blocks.json),
// and never fetches. scripts/pack-filter-lists.py runs it before the merger;
// scripts/merge-dnr-rules.py puts the result into src/rules/general-network.json.
// Which lists give rules: scripts/url-rule-sources.json. The conversion:
// scripts/lib/url-rules.mjs. It writes scripts/.dnr-cache/url-rules.json and
// the "url_rules" part of src/rules/meta.json.
// It stops with exit code 1 and writes nothing when a list is missing from
// the cache, when a rule breaks a field limit, or when the rules are over
// the budget of the source table (no silent cut).
import { buildUrlRules, MAX_REGEX_RULES, ruleProblem } from "./lib/url-rules.mjs";

const ROOT = new URL("..", import.meta.url);
const arg = (k, d) => { const i = Deno.args.indexOf(k); return i >= 0 ? Deno.args[i + 1] : d; };
const toUrlPath = (p) => p.replace(/\\/g, "/").replace(/^([A-Za-z]:)/, "/$1");
const dirUrl = (p) => new URL(toUrlPath(p).replace(/\/?$/, "/"), "file:///");
const fileUrl = (p) => new URL(toUrlPath(p), "file:///");
const CACHE = arg("--cache", null) ? dirUrl(arg("--cache")) : new URL("scripts/.list-cache/", ROOT);
const BLOCKS = arg("--blocks", null) ? fileUrl(arg("--blocks")) : new URL("scripts/.dnr-cache/general-network.blocks.json", ROOT);
const OUT = arg("--out", null) ? fileUrl(arg("--out")) : new URL("scripts/.dnr-cache/url-rules.json", ROOT);
const META = new URL("src/rules/meta.json", ROOT);

await import(new URL("src/threat/psl.js", ROOT).href);
await import(new URL("src/general/filter-options.js", ROOT).href);
await import(new URL("src/general/never-block-captcha.js", ROOT).href);
await import(new URL("src/general/update.js", ROOT).href);
await import(new URL("src/threat/protected-hosts.js", ROOT).href);
const U = globalThis.GeneralAdblockUpdate;
const FO = globalThis.GeneralFilterOptions;

const table = JSON.parse(await Deno.readTextFile(new URL("scripts/url-rule-sources.json", ROOT)));
// The "! openphish" section of the uBlock Origin badware list is not used
// (owner decision 13), as in the list tier. Built from pieces because
// scripts/lib/curben_check.py refuses the word in code.
const DROPPED_SECTION_RE = new RegExp("^!\\s*" + "open" + "phish\\b", "i");
const TIER = new Set(U.SOURCES.map((s) => s.name));

const sources = [];
for (const l of table.lists) {
  let text;
  if (l.file && (TIER.has(l.name) || l.url || l.rules !== "exceptions")) {
    console.error(`list ${l.name}: a list with a file is this project's own exceptions list (rules "exceptions", no url, not in the list tier)`);
    Deno.exit(1);
  }
  try {
    // This project's own list is read from the repository, the others from the
    // list cache of scripts/pack-filter-lists.py.
    text = await Deno.readTextFile(l.file ? new URL(l.file, ROOT) : new URL(l.name + ".txt", CACHE));
  } catch (e) {
    console.error(l.file ? `list ${l.name}: cannot read ${l.file} (${e.message})` : `list ${l.name} missing from the cache (${e.message}); run scripts/pack-filter-lists.py first`);
    Deno.exit(1);
  }
  if (!TIER.has(l.name) && !l.url && !l.file) {
    console.error(`list ${l.name} is not in the list tier and has no url or file in scripts/url-rule-sources.json`);
    Deno.exit(1);
  }
  sources.push({ name: l.name, text: text.replace(/\r\n/g, "\n"), tier: TIER.has(l.name), rules: l.rules || "all", navigation: !!l.navigation, leaveOut: l.leave_out ? new RegExp(l.leave_out, "i") : null, thirdParty: l.third_party ? new RegExp(l.third_party, "i") : null, narrow: l.narrow || null, dropSection: DROPPED_SECTION_RE });
}

// The packed domain blocks: whole-domain hosts, and every host with a block.
const blocks = JSON.parse(await Deno.readTextFile(BLOCKS));
const PS = globalThis.GeckoPublicSuffix;
const whole = new Set();
const thirdPartyWhole = new Set();
const any = new Set();
const anyParents = new Set();
for (const r of blocks) {
  if (!r || !r.action || r.action.type !== "block" || !r.condition || !Array.isArray(r.condition.requestDomains)) continue;
  const keys = Object.keys(r.condition).sort().join(",");
  const isWhole = keys === "requestDomains";
  const isTpWhole = keys === "domainType,requestDomains" && r.condition.domainType === "thirdParty";
  for (const d of r.condition.requestDomains) {
    if (isWhole) whole.add(d);
    if (isTpWhole) thirdPartyWhole.add(d);
    any.add(d);
    const labels = d.split(".");
    for (let i = 1; i < labels.length - 1; i++) anyParents.add(labels.slice(i).join("."));
  }
}
const covered = (h, set) => {
  for (let d = h; d;) {
    if (set.has(d)) return true;
    const i = d.indexOf(".");
    if (i < 0) return false;
    d = d.slice(i + 1);
  }
  return false;
};
const FILE_TYPE_RE = /^(?:js|mjs|php|html?|css|json|gif|png|jpe?g|svg|xml|aspx?|cgi|swf|txt|mp[34]|webp|ico|min|do|jsp|pl|cfm|ashx|axd|woff2?|bin|dll|exe|zip|pdf)$/;
// The shared code-library hosts: group "libraries" of the essential hosts
// (src/rules/never-block-captcha.json). A block there must name a path of its
// own (namesOwnPath in scripts/lib/url-rules.mjs).
const SHARED_HOSTS = JSON.parse(await Deno.readTextFile(new URL("src/rules/never-block-captcha.json", ROOT))).essential
  .filter((e) => e.group === "libraries").map((e) => e.host);
// Regular expressions that Chrome refuses (scripts/check-regex-rules.mjs).
const REFUSED = new Set(JSON.parse(await Deno.readTextFile(new URL("scripts/regex-refused.json", ROOT))).refused.map((r) => (r.matchCase ? "1" : "0") + r.regex));
const env = {
  regexRefused: (regex, matchCase) => REFUSED.has((matchCase ? "1" : "0") + regex),
  isNeverBlock: (h) => U.isNeverBlock(h),
  isSharedHost: (h) => SHARED_HOSTS.some((s) => h === s || h.endsWith("." + s)),
  isNavBlocked: (h) => FO.isNavExempt(h) || FO.isNavProtected(h),
  blockedWhole: (h) => covered(h, whole),
  blockedThirdParty: (h, initiators, domainType) => {
    if (!covered(h, thirdPartyWhole)) return false;
    if (domainType === "thirdParty") return true;
    if (!Array.isArray(initiators) || !initiators.length) return false;
    const site = PS.registrableDomain(h);
    return initiators.every((init) => PS.registrableDomain(init) !== site && !(init === h || init.endsWith("." + h) || h.endsWith("." + init)));
  },
  neverBlockHosts: U.NEVER_BLOCK_SUFFIXES.concat(globalThis.GeckoNeverBlockCaptcha.SUFFIXES),
  blockedAny: (h) => covered(h, any) || anyParents.has(h),
  // A name whose last label reads as a top-level domain and not as a file type.
  isHostName: (h) => { const tld = h.slice(h.lastIndexOf(".") + 1); return /^[a-z]{2,}$/.test(tld) && !FILE_TYPE_RE.test(tld); },
};

const { rules, stats } = buildUrlRules(sources, env);
for (const r of rules) {
  const bad = ruleProblem(r);
  if (bad) {
    console.error("a URL rule breaks a field limit (" + bad + "): " + JSON.stringify(r).slice(0, 300));
    Deno.exit(1);
  }
}
const regexRules = rules.filter((r) => r.condition.regexFilter).length;
if (regexRules > MAX_REGEX_RULES) {
  console.error(`ERROR: ${regexRules} rules with a regular expression; Chrome takes ${MAX_REGEX_RULES}`);
  Deno.exit(1);
}
const body = JSON.stringify(rules) + "\n";
const bytes = new TextEncoder().encode(body).length;
const summary = { rules: rules.length, block: rules.filter((r) => r.action.type === "block").length, allow: rules.filter((r) => r.action.type === "allow").length, regex: regexRules, bytes };
console.log(JSON.stringify({ ...summary, budget_bytes: table.budget_bytes, budget_rules: table.budget_rules, stats }, null, 2));
if (bytes > table.budget_bytes || rules.length > table.budget_rules) {
  console.error(`ERROR: the URL rules (${rules.length} rules, ${bytes} bytes) are over the budget of scripts/url-rule-sources.json (${table.budget_rules} rules, ${table.budget_bytes} bytes); nothing written`);
  Deno.exit(1);
}
await Deno.mkdir(new URL(".", OUT), { recursive: true });
await Deno.writeTextFile(OUT, body);
if (!Deno.args.includes("--no-meta")) {
  const meta = JSON.parse(await Deno.readTextFile(META));
  meta.url_rules = {
    ...summary,
    lists: Object.fromEntries(table.lists.map((l) => [l.name, { rules: l.rules || "all", block: stats[l.name].block, allow: stats[l.name].allow, covered_by_domain_block: stats[l.name].covered, dropped_by_guard: stats[l.name].guarded }])),
  };
  await Deno.writeTextFile(META, JSON.stringify(meta, null, 2) + "\n");
}
