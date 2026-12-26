// Builds the reply table of src/guards/fake-replies.js (the block between
// /*FAKE-REPLY-TABLE-START*/ and /*FAKE-REPLY-TABLE-END*/) from the curated
// scriptlet lines in scripts/fake-reply-sources.json.
// Plan: docs/proposals/stand-ins.md, Part A, section 2.4. Local files only:
// the committed packed rules (src/rules/general-network.json,
// threat-network.json, packed-cross.json) and the registry
// (src/settings/features.js, the one stream-site list). No network.
//
//   deno run --allow-read --allow-write scripts/build-fake-replies.mjs
//       writes the table block, prints the report
//   deno run --allow-read scripts/build-fake-replies.mjs --check
//       writes nothing; exit 1 when the block differs from the output
//   deno run --allow-read scripts/build-fake-replies.mjs --check-lists [DIR]
//       writes nothing; exit 1 when a curated line is no longer in its list
//       file DIR/<list>.txt (default scripts/.list-cache, not in git, so CI
//       does not run this mode)
//   --check and --check-lists together: both checks run, nothing is written;
//       exit 1 when one of them fails
//   Another argument that starts with "--" is an error: exit 2, nothing is
//       written.
//
// When src/settings/flags.js has the FAKE-REPLY-HOSTS markers (the wiring of
// the fake replies is applied), the write mode also writes that block (the
// request hosts of the table) and --check also compares it.
//
// Rules (section 2.4):
//  1. Each request host is under a whole-host block of the packed "general"
//     ruleset (action block, condition with requestDomains only).
//  2. Narrow, do not widen: an argument host that is not whole-blocked itself
//     becomes the whole-blocked hosts under it.
//  3. Host match only (the script matches a host and its subdomains).
//  4. Page scope stays: only the page domains of the line; entity domains
//     (name.*) are dropped. A line with a ~ domain is refused.
//  5. Never threat hosts: no request host in the packed threat set or under a
//     protected host (src/threat/protected-hosts.js), in either direction.
//  6. Never stream, never-block or captcha hosts as request hosts, in either
//     direction; no page domain under a stream site.
//  7. Exceptions win: a pair is dropped when a packed list exception
//     (packed-cross.json allow, limit or cancel host, in either direction)
//     or an allow rule of the packed general ruleset can cover it. An allow
//     rule with domainType firstParty covers only a pair of one site.
// Exit code 1 when a curated line gives no entry (the report says why).
// Exit code 1 also when a packed allowAllRequests rule is for a site that is
// not a stream site (see buildTable).
// Not checked: the scriptlet exception lines (#@#+js) of the lists.
import "../src/settings/features.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";

export const MARK_START = "/*FAKE-REPLY-TABLE-START*/";
export const MARK_END = "/*FAKE-REPLY-TABLE-END*/";
export const SCRIPT = "src/guards/fake-replies.js";
export const SOURCES = "scripts/fake-reply-sources.json";

const ROOT = new URL("../", import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, ROOT));
const HOST_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const LINE_RE = /^([^#]*)##\+js\((no-xhr-if|no-fetch-if)(?:,\s*([^)]*))?\)$/;
const under = (h, d) => h === d || h.endsWith("." + d);
const related = (a, b) => under(a, b) || under(b, a);

// The list tier's never-block suffixes (src/general/update.js), read the same
// way as test/settings.test.js reads them, plus the captcha suffixes.
export function neverBlockSuffixes() {
  const update = read("src/general/update.js");
  const m = /const NEVER_BLOCK_SUFFIXES = \[([\s\S]*?)\];/.exec(update);
  if (!m) throw new Error("NEVER_BLOCK_SUFFIXES not found in src/general/update.js");
  const list = JSON.parse("[" + m[1].replace(/,\s*$/, "") + "]");
  const ex = /const NEVER_BLOCK_EXCEPTIONS = (\[[^\]]*\]);/.exec(update);
  return { suffixes: list.concat(globalThis.GeckoNeverBlockCaptcha.SUFFIXES), exceptions: ex ? JSON.parse(ex[1]) : [] };
}

export function loadInputs() {
  return {
    sources: JSON.parse(read(SOURCES)),
    general: JSON.parse(read("src/rules/general-network.json")),
    threat: JSON.parse(read("src/rules/threat-network.json")),
    packedCross: JSON.parse(read("src/rules/packed-cross.json")),
    neverBlock: neverBlockSuffixes(),
  };
}

// One curated line -> { pages, arg, kind } or { error }.
export function parseLine(line) {
  const m = LINE_RE.exec(String(line || "").trim());
  if (!m) return { error: "not a no-xhr-if or no-fetch-if scriptlet line" };
  const args = (m[3] || "").split(",").map((s) => s.trim()).filter((s) => s !== "");
  if (args.length !== 1) return { error: "needs exactly one argument" };
  const arg = args[0].toLowerCase();
  if (!HOST_RE.test(arg)) return { error: "the argument is not a plain host name: " + args[0] };
  const raw = m[1].split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!raw.length) return { error: "no page domain (a generic line)" };
  if (raw.some((d) => d.startsWith("~"))) return { error: "a ~ page domain is not supported" };
  return { kind: m[2], arg, pages: raw };
}

// inputs: see loadInputs(). Returns { table, report, empty }.
export function buildTable(inputs) {
  const F = globalThis.GeckoFeatures;
  const P = globalThis.GeckoProtectedHosts;
  const PS = globalThis.GeckoPublicSuffix;
  if (!F || !P) throw new Error("registry or protected hosts not loaded");
  const report = [];
  const empty = [];
  const whole = new Set();
  const allowRules = [];
  for (const r of inputs.general) {
    const c = r.condition || {};
    const keys = Object.keys(c);
    if (r.action && r.action.type === "block" && keys.length === 1 && keys[0] === "requestDomains") for (const d of c.requestDomains) whole.add(d);
    // An allowAllRequests rule allows each request of a frame tree. The script
    // cannot see such a rule. src/settings/flags.js turns the fake replies off
    // only in frames under a stream site, so an allowAllRequests rule for
    // another site would allow requests that the script still fakes. Thus
    // such a rule must name stream hosts only, in requestDomains, with no
    // other condition key than resourceTypes. If not, the generator stops.
    if (r.action && r.action.type === "allowAllRequests") {
      const doms = c.requestDomains;
      const onlyStream = Array.isArray(doms) && doms.length > 0 && doms.every((d) => F.isStreamHost(d));
      if (!onlyStream || keys.some((k) => k !== "requestDomains" && k !== "resourceTypes")) {
        throw new Error("packed allowAllRequests rule " + r.id + " is not for stream hosts only (requestDomains, optional resourceTypes): the fake replies are off only under a stream site");
      }
    }
    if (r.action && (r.action.type === "allow" || r.action.type === "allowAllRequests")) allowRules.push(r);
  }
  const threat = new Set();
  for (const r of inputs.threat) for (const d of (r.condition && r.condition.requestDomains) || []) threat.add(d);
  const exceptionHosts = new Set();
  for (const part of Object.values((inputs.packedCross && inputs.packedCross.lists) || {})) {
    for (const k of ["allow", "limit", "cancel"]) for (const v of part[k] || []) exceptionHosts.add(String(v).split("\n")[0]);
  }
  // Every never-block and captcha suffix counts, also one with a list-tier
  // exception (imasdk.googleapis.com stays blocked, but is under googleapis.com).
  const nb = inputs.neverBlock;

  // Rules 5 and 6 for a request host: null or the reason it is dropped.
  const hostReason = (h) => {
    for (const t of threat) if (related(h, t)) return "rule 5: threat host " + t;
    const pr = P.protectedReason(h);
    if (pr) return "rule 5: " + pr;
    if (F.isStreamHost(h) || F.STREAM_SITES.some((s) => under(s, h))) return "rule 6: stream host";
    for (const s of nb.suffixes) if (related(h, s)) return "rule 6: never-block or captcha host " + s;
    return null;
  };
  // Rule 7 for a pair: true when the rule can cover it. Fail closed: a
  // regexFilter, or a urlFilter that does not name one host with a separator
  // after it, counts as covering every address (a DNR regex escapes its dots,
  // so a text search for the host cannot see it).
  const filterHost = (f) => {
    const m = /^(?:\|\||\|https?:\/\/)([a-z0-9.-]+)[\^\/:?]/i.exec(String(f || ""));
    return m ? m[1].toLowerCase().replace(/\.$/, "") : null;
  };
  // `||name*.site.example/path`, `||site.*/path` (wildHostPattern in
  // scripts/lib/url-rules.mjs): the host is compared with its wildcards, and the
  // plain end of the pattern (site.example) as in the other rules, for a fake reply
  // answers subdomains too. A wildcard that runs on into the path is not followed.
  const wildHostMisses = (f, host) => {
    const m = /^\|\|([a-z0-9][a-z0-9.*-]*\*[a-z0-9.*-]*)[\^\/:?]/i.exec(String(f || ""));
    if (!m) return false;
    const end = m[1].toLowerCase().split("*").pop().replace(/^\./, "");
    if (end.includes(".") && related(host, end)) return false;
    return !new RegExp("(?:^|\\.)" + m[1].toLowerCase().replace(/[.]/g, "\\.").replace(/[*]/g, ".*") + "$").test(host);
  };
  const allowCovers = (r, page, host) => {
    const c = r.condition || {};
    if (r.action.type === "allowAllRequests") {
      if (c.requestDomains && !c.requestDomains.some((d) => related(page, d))) return false;
      if (c.initiatorDomains && !c.initiatorDomains.some((d) => related(page, d))) return false;
      if (!c.requestDomains && !c.initiatorDomains && !c.regexFilter && c.urlFilter) {
        const fh = filterHost(c.urlFilter);
        if (fh && !related(page, fh)) return false;
      }
      return true;
    }
    if (c.resourceTypes && !c.resourceTypes.includes("xmlhttprequest")) return false;
    if (c.excludedResourceTypes && c.excludedResourceTypes.includes("xmlhttprequest")) return false;
    if (c.requestDomains && !c.requestDomains.some((d) => related(host, d))) return false;
    if (c.initiatorDomains && !c.initiatorDomains.some((d) => related(page, d))) return false;
    // A first-party allow rule cannot decide a request from the page to
    // another site. Fail closed: page and host count as one site when one
    // is under the other or both have the same registrable domain.
    if (c.domainType === "firstParty" && !related(page, host) && PS.registrableDomain(page) !== PS.registrableDomain(host)) return false;
    if (!c.requestDomains && !c.regexFilter && c.urlFilter) {
      const fh = filterHost(c.urlFilter);
      if (fh && !related(host, fh)) return false;
      if (!fh && wildHostMisses(c.urlFilter, host)) return false;
    }
    return true;
  };
  const pairReason = (page, host) => {
    for (const e of exceptionHosts) if (related(host, e)) return "rule 7: packed list exception for " + e;
    for (const r of allowRules) if (allowCovers(r, page, host)) return "rule 7: packed allow rule " + r.id;
    return null;
  };

  const table = {};
  for (const src of inputs.sources.lines || []) {
    const entry = { list: src.list, line: src.line, pages: [], hosts: [], dropped: [] };
    report.push(entry);
    const parsed = parseLine(src.line);
    if (parsed.error) {
      entry.dropped.push(parsed.error);
      empty.push(src.line);
      continue;
    }
    // Rules 1 and 2.
    let hosts;
    if ([...whole].some((w) => under(parsed.arg, w))) hosts = [parsed.arg];
    else {
      hosts = [...whole].filter((w) => w !== parsed.arg && under(w, parsed.arg)).sort();
      entry.dropped.push(`rule 2: ${parsed.arg} is not whole-blocked; narrowed to ${hosts.length ? hosts.join(", ") : "nothing"}`);
    }
    if (!hosts.length) entry.dropped.push("rule 1: no whole-host block for " + parsed.arg + " or a host under it");
    hosts = hosts.filter((h) => {
      const why = hostReason(h);
      if (why) entry.dropped.push(h + ": " + why);
      return !why;
    });
    // Rule 4 and the page part of rule 6.
    const pages = parsed.pages.filter((p) => {
      if (p.endsWith(".*")) { entry.dropped.push(p + ": rule 4: entity domain"); return false; }
      if (!HOST_RE.test(p)) { entry.dropped.push(p + ": not a plain host name"); return false; }
      if (F.isStreamHost(p) || F.STREAM_SITES.some((s) => under(s, p))) { entry.dropped.push(p + ": rule 6: stream page"); return false; }
      return true;
    });
    for (const p of pages) {
      for (const h of hosts) {
        const why = pairReason(p, h);
        if (why) { entry.dropped.push(`${p} + ${h}: ${why}`); continue; }
        table[p] = table[p] || [];
        if (!table[p].includes(h)) table[p].push(h);
        if (!entry.pages.includes(p)) entry.pages.push(p);
        if (!entry.hosts.includes(h)) entry.hosts.push(h);
      }
    }
    if (!entry.pages.length) empty.push(src.line);
  }
  const sorted = {};
  for (const p of Object.keys(table).sort()) sorted[p] = table[p].sort();
  return { table: sorted, report, empty };
}

export const renderBlock = (table) => MARK_START + JSON.stringify(table) + MARK_END;

export function replaceBlock(source, block) {
  const a = source.indexOf(MARK_START);
  const b = source.indexOf(MARK_END);
  if (a < 0 || b < a || source.indexOf(MARK_START, a + 1) >= 0) throw new Error(SCRIPT + ": table markers not found once");
  return source.slice(0, a) + block + source.slice(b + MARK_END.length);
}

export function currentBlock(source) {
  const a = source.indexOf(MARK_START);
  const b = source.indexOf(MARK_END);
  return a < 0 || b < a ? null : source.slice(a, b + MARK_END.length);
}

// The second block: the request hosts of the table (sorted, each once) in
// src/settings/flags.js. flags.js compares the user's "Allow this domain" list
// with them, so that the list itself never goes to the page. The block exists
// only when the wiring of the fake replies is applied; without the markers
// the file is left alone.
export const FLAGS = "src/settings/flags.js";
export const HOSTS_START = "/*FAKE-REPLY-HOSTS-START*/";
export const HOSTS_END = "/*FAKE-REPLY-HOSTS-END*/";
export const tableHosts = (table) => [...new Set(Object.values(table).flat())].sort();
export const renderHosts = (table) => HOSTS_START + JSON.stringify(tableHosts(table)) + HOSTS_END;
// null when the file has no block; else the file text with the new block.
export function replaceHosts(source, block) {
  const a = source.indexOf(HOSTS_START);
  const b = source.indexOf(HOSTS_END);
  if (a < 0 && b < 0) return null;
  if (a < 0 || b < a || source.indexOf(HOSTS_START, a + 1) >= 0) throw new Error(FLAGS + ": host markers not found once");
  return source.slice(0, a) + block + source.slice(b + HOSTS_END.length);
}

function printReport(report) {
  for (const e of report) {
    console.log(`${e.list}: ${e.line}`);
    console.log(`  pages: ${e.pages.join(", ") || "none"}; request hosts: ${e.hosts.join(", ") || "none"}`);
    for (const d of e.dropped) console.log("  - " + d);
  }
}

if (import.meta.main) {
  const args = Deno.args;
  // An unknown flag must not fall through to the write mode.
  const unknown = args.filter((a) => a.startsWith("--") && a !== "--check" && a !== "--check-lists");
  if (unknown.length) {
    console.error("Unknown argument: " + unknown.join(" "));
    console.error("Usage: build-fake-replies.mjs [--check] [--check-lists [DIR]]");
    Deno.exit(2);
  }
  const checkLists = args.includes("--check-lists");
  const check = args.includes("--check");
  const inputs = loadInputs();
  let failed = false;
  if (checkLists) {
    const i = args.indexOf("--check-lists");
    const dir = args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "scripts/.list-cache";
    let missing = 0;
    for (const src of inputs.sources.lines || []) {
      let text = "";
      try {
        text = Deno.readTextFileSync(dir.replace(/[\\/]$/, "") + "/" + src.list + ".txt");
      } catch {
        console.log(`MISSING  ${src.list}: no list file in ${dir}`);
        missing++;
        continue;
      }
      const found = text.split(/\r?\n/).some((l) => l.trim() === src.line.trim());
      console.log(`${found ? "FOUND  " : "MISSING"}  ${src.list}: ${src.line}`);
      if (!found) missing++;
    }
    if (missing) failed = true;
    // --check-lists alone never builds or writes the table.
    if (!check) Deno.exit(failed ? 1 : 0);
  }
  const { table, report, empty } = buildTable(inputs);
  printReport(report);
  const block = renderBlock(table);
  const source = read(SCRIPT);
  const flagsSource = read(FLAGS);
  const flagsNext = replaceHosts(flagsSource, renderHosts(table));
  if (check) {
    const same = currentBlock(source) === block;
    console.log(same ? "The table block is current." : "The table block differs from the generator output.");
    const sameHosts = flagsNext === null || flagsNext === flagsSource;
    if (flagsNext !== null) console.log(sameHosts ? "The host block of " + FLAGS + " is current." : "The host block of " + FLAGS + " differs from the generator output.");
    if (empty.length) console.log("No entry from: " + empty.join(" | "));
    Deno.exit(same && sameHosts && !empty.length && !failed ? 0 : 1);
  }
  const next = replaceBlock(source, block);
  if (next !== source) Deno.writeTextFileSync(new URL(SCRIPT, ROOT), next);
  console.log(next !== source ? "Wrote the table block of " + SCRIPT : "The table block of " + SCRIPT + " is current.");
  if (flagsNext !== null) {
    if (flagsNext !== flagsSource) Deno.writeTextFileSync(new URL(FLAGS, ROOT), flagsNext);
    console.log(flagsNext !== flagsSource ? "Wrote the host block of " + FLAGS : "The host block of " + FLAGS + " is current.");
  }
  if (empty.length) {
    console.log("No entry from: " + empty.join(" | "));
    Deno.exit(1);
  }
}
