// Filter lines with a URL pattern -> declarativeNetRequest rules with a
// `urlFilter`. Used by scripts/pack-url-rules.mjs (the packer of the URL
// rules in src/rules/general-network.json) and by the tests.
//
// The list tier (src/general/update.js, scripts/pack-filter-lists.py) reads
// only `||host^` filters. Every other network filter of a list was dropped:
// `||host/path`, `/generic-path`, `|https://...`, and the `@@` exceptions
// with a path or with options. This module converts those.
//
// Rule: a filter converts exactly, or it is dropped. Never wider.
//  - The pattern must be a plain Adblock Plus pattern that Chrome reads the
//    same way: printable ASCII, `||` or `|` only at the start, `|` only at the
//    end, `^` and `*` anywhere. A block for a host with a wildcard
//    (`||ads*.example.com/`, `||example.*^`) and a pattern with a space are
//    dropped. An exception for such a host is kept when it names its pages, is
//    for the page's own site, or names a path (wildHostPattern): without it the
//    list's wide blocks (`/gtm.js`) would hold where the list lifts them.
//  - A regular expression (`/.../`) becomes a `regexFilter` in two cases only:
//    the filter names the pages it applies to (`$domain=`) and does not match
//    ordinary script addresses, or it is a narrow pattern of an ad list
//    (narrowRegex). It never blocks opening a page. A
//    pattern that Chrome refuses (isRegexSupported, asked by
//    scripts/check-regex-rules.mjs) is on the list
//    scripts/regex-refused.json and is left out. Chrome takes 1,000 of them
//    in all rule files of a package (MAX_REGEX_RULES).
//  - The options go through src/general/filter-options.js (convertOptions),
//    the table of the list tier. An option with no exact DNR form drops the
//    filter (`redirect=`, `csp=`, `removeparam=`, `popup` alone, ...).
//  - A block rule never names a never-block host (stream sites, Google API
//    hosts, captcha hosts), and never blocks opening a page of a
//    navigation-exempt or stream host.
//  - An unanchored pattern shorter than MIN_GENERIC characters is dropped
//    unless the filter names the pages it applies to (`$domain=`), or blocks
//    third-party pings only (`*$ping,third-party`).
//  - `$important` on a block filter gets priority 2 (IMPORTANT_PRIORITY), so it
//    overrides priority-1 `@@` list exceptions while staying well below Allow
//    this site (10,000), stream allows (2,000,000), threat tier (2,000,010) and
//    Allow this domain (2,000,020). `$important` on an `@@` exception is ignored.
//  - `$match-case` -> isUrlFilterCaseSensitive (Chrome's default is false,
//    as in the lists).
//  - A `$popup` filter becomes a block of that navigation (resource type
//    main_frame: a pop-up is a new top-level page) only when it names a host
//    that is already a whole-domain block (an ad host), or comes from a
//    malware list. Chrome cannot tell a pop-up from a link that the user
//    clicked, so any other `$popup` filter is dropped (`.com/ads?$popup`, or
//    the affiliate path of a shop): it would refuse pages that people open
//    on purpose. `$popup` with `$domain=` is dropped too (convertOptions
//    keeps no navigation block with an initiator).
//  - An unanchored `$document` filter blocks a navigation only from a
//    malware list (opt.navigation) and with MIN_NAV_GENERIC characters or
//    more: the scam-page patterns of the uBlock Origin badware list.
//  - An exception whose only type is the page itself (`@@||host^$document`)
//    becomes a plain allow rule for that navigation. It does not switch the
//    blocking off for the whole page, as it does in Adblock Plus.
import "../../src/general/filter-options.js";

const FO = globalThis.GeneralFilterOptions;
export const MIN_GENERIC = 4;
export const MIN_NAV_GENERIC = 8;
export const BLOCK_PRIORITY = 1;
export const IMPORTANT_PRIORITY = 2;
export const MAX_REGEX_RULES = 1000;
const POPUP_RE = /^(?:popup|popunder)$/i;
const IMPORTANT_RE = /(?:^|,)\s*important\s*(?:,|$)/i;

const COSMETIC_RE = /#@?[?$%]?#|#@?\$\?#|##\^|#\+js\(/;
const OPTIONS_RE = /^~?[a-z0-9_-]+(?:=[^,]*)?(?:,\s*~?[a-z0-9_-]+(?:=[^,]*)?)*$/i;
const ASCII_RE = /^[\x21-\x7e]+$/;
const ANCHOR_HOST_RE = /^\|\|([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?=[\^\/:?]|$)/i;
// "host.example/", ".host.example/" or "://host.example/" at the start of a pattern.
const LEADING_HOST_RE = /^(?::\/\/|\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)[\/^]/i;
const MATCH_CASE_RE = /(?:^|,)\s*match-case\s*(?:,|$)/i;

// "pattern$options" -> [pattern, options]. The options start at the last "$"
// when the text after it reads as an option list.
export function splitOptions(text) {
  const i = text.lastIndexOf("$");
  if (i < 0) return [text, ""];
  const tail = text.slice(i + 1);
  if (!tail || !OPTIONS_RE.test(tail)) return [text, ""];
  return [text.slice(0, i), tail];
}

// The text of a regular expression pattern (`/.../`), or null. `/ads/` has no
// sign of one and is dropped as before. Look-around and back references are not
// in the engine of Chrome (RE2).
export function regexSource(p) {
  if (!(p.length > 2 && p.startsWith("/") && p.endsWith("/"))) return null;
  const src = p.slice(1, -1);
  if (!ASCII_RE.test(src) || !/[\\[(^$?+|]/.test(src) || /\(\?(?!:)|\\[1-9]/.test(src)) return null;
  // Not in RE2 either: more than 1,000 repeats. The package would not load.
  if ((src.match(/\{[\d,]+\}/g) || []).some((m) => m.match(/\d+/g).some((n) => Number(n) > 1000))) return null;
  try {
    new RegExp(src);
  } catch {
    return null;
  }
  return src;
}

// Narrow enough for every page: scripts and requests of scripts that go to
// another site, with the address described from its start, and to its end or in
// exact letters. A fixed path (`cdn.<any>.<any>/app.js`) can be anybody's.
export function narrowRegex(src, parts, matchCase) {
  const types = parts.t ? parts.t.split(",") : [];
  const path = src.replace(/^\^https\??:\\?\/\\?\//, "").split(/\\?\/(.*)/)[1] || "";
  return parts.p === "thirdParty" && /\[|\\d/.test(path) && types.length > 0 && types.every((t) => t === "script" || t === "xmlhttprequest") &&
    /^\^https\??:\\?\/\\?\//.test(src) && (src.endsWith("$") || matchCase);
}

// Ordinary script addresses. A regular expression that matches one says "nearly
// any script". On a large site such a rule needs somebody who looks after it, so
// it is left out on named pages too (`*$script,domain=` keeps its `$denyallow=`).
// The last two: a shop's own interface on a short name of its own. uBlock Origin has
// these patterns too, but only for certain servers, which Chrome cannot ask for.
const ORDINARY = ["https://newshop.de/api/cart", "https://partner.in/js/main", "https://cdn.somesite.com/assets/scripts/main.js", "https://static.newshop.net/js/player.min.js?v=12", "https://www.otherpage.org/lib/app-4f2a.js"];

// A list pattern -> { urlFilter, host } or null. host: the host of a
// `||host...` pattern (lower case), else null. urlFilter "" stands for "every
// URL" (a bare `*`), which the caller keeps only with a `$domain=` scope.
export function cleanPattern(p0) {
  let p = String(p0 || "");
  if (p.length > 1 && p.startsWith("/") && p.endsWith("/")) return null; // regular expression
  if (p && (!ASCII_RE.test(p) || p.includes("\\"))) return null; // a backslash: a regular expression that was cut
  const anchored = p.startsWith("||");
  if (!anchored && !p.startsWith("|")) p = p.replace(/^\*+/, "");
  p = p.replace(/\*+$/, "");
  if (p === "" ) return { urlFilter: "", host: null };
  if (p === "|" || p === "||") return null;
  const body = p.slice(anchored ? 2 : p.startsWith("|") ? 1 : 0, p.endsWith("|") ? -1 : undefined);
  if (!body || body.includes("|")) return null;
  // `|` is the start of the address, so a scheme (or a wildcard) follows it.
  // `|www.host|` or `|https:///host` matches no address.
  if (!anchored && p.startsWith("|") && (!/^(?:\*|https?:|wss?:)/i.test(body) || body.includes(":///"))) return null;
  let host = null;
  if (anchored) {
    const m = ANCHOR_HOST_RE.exec(p);
    if (!m) return null;
    host = FO.cleanHost(m[1]);
    if (!host || !host.includes(".")) return null;
    // `||host` with nothing after the host also matches `host.other.example`.
    // The lists mean the host: the pattern gets its separator.
    if (m[0].length === p.length) p += "^";
  }
  return { urlFilter: p.replace(/\*{2,}/g, "*"), host };
}

// The pattern of an exception with a wildcard in its host (`||gtm.site.*/gtm.js?`),
// or null. The host needs a dot and a label of 4 characters in plain letters.
// path: how many characters after the host are no wildcards.
export function wildHostPattern(p0) {
  const p = String(p0 || "").replace(/\*+$/, "");
  const m = /^\|\|([a-z0-9][a-z0-9.*-]*)([\/^?:][^|]*\|?)$/i.exec(p);
  if (!m || !m[1].includes("*") || !ASCII_RE.test(p) || p.includes("\\")) return null;
  const plain = m[1].split("*");
  if (!plain.some((t) => t.includes(".")) || !plain.some((t) => /[a-z0-9-]{4,}/i.test(t))) return null;
  return { urlFilter: p.replace(/\*{2,}/g, "*"), host: null, wildHost: true, path: m[2].replace(/[*^|]/g, "").length };
}

const hostUnder = (h, d) => h === d || h.endsWith("." + d);

// One list line -> null (not a network filter, or dropped) or
// { exception, urlFilter, host, key, cancel, matchCase, domainForm, tierReads, plain }.
//  key: a filter-options.js scope key ("" = every type but the page itself).
//  domainForm: the line is `||host^` with or without options (the form the
//  list tier reads). plain: domainForm without options.
export function parseLine(raw) {
  const line = String(raw || "").trim();
  if (!line || line.startsWith("!") || line.startsWith("[") || line.startsWith("#")) return null;
  if (COSMETIC_RE.test(line) || line.includes("##") || line.includes("#@#")) return null;
  const exception = line.startsWith("@@");
  const [pat, opts0] = splitOptions(exception ? line.slice(2) : line);
  const regex = regexSource(pat);
  const clean = regex ? { urlFilter: pat, host: null } : cleanPattern(pat) || (exception ? wildHostPattern(pat) : null);
  if (!clean) return null;
  // `$popup`: the navigation of the new page. Other types next to it stay.
  const optParts = opts0.split(",").map((o) => o.trim()).filter(Boolean);
  const popup = optParts.some((o) => POPUP_RE.test(o));
  const opts = popup ? optParts.filter((o) => !POPUP_RE.test(o)).concat("document").join(",") : opts0;
  const res = FO.convertOptions(opts, { exclusionOnly: true });
  if (!res) return null;
  const domainForm = FO.DOMAIN_RE.test(pat);
  // The list tier has no form for a `||host^` filter that only names pages to
  // leave alone (`$domain=~host.example`), and drops it. A URL rule has one.
  const tierReads = domainForm && !!FO.convertOptions(opts);
  return {
    exception,
    urlFilter: clean.urlFilter, // of a regular expression: its text with the slashes, for the ids
    regex,
    host: clean.host,
    wildHost: clean.wildHost ? { path: clean.path } : null,
    key: res.key,
    cancel: res.cancel,
    important: !exception && IMPORTANT_RE.test(opts),
    matchCase: MATCH_CASE_RE.test(opts),
    domainForm,
    tierReads,
    plain: domainForm && !opts0,
    popup,
  };
}

// The `!#if` lines of the uBlock Origin and AdGuard lists. A list is read as
// uBlock Origin Lite reads it, the nearest reader to this extension (Chromium,
// Manifest V3, declarativeNetRequest rules): a name not in this table is
// false, so a block for another browser, for a phone or for a reader with
// HTML filtering is left out.
export const PREPROCESSOR_TRUE = new Set(["env_chromium", "env_mv3", "ext_ublock", "ext_ubol", "cap_user_stylesheet"]);

// The value of one `!#if` expression: names, `!`, `&&`, `||` and brackets.
// An expression that does not parse is false.
export function preprocessorValue(expr) {
  const tokens = String(expr || "").match(/[A-Za-z0-9_]+|&&|\|\||[!()]/g) || [];
  let i = 0;
  let bad = false;
  const primary = () => {
    const t = tokens[i++];
    if (t === "!") return !primary();
    if (t === "(") { const v = or(); if (tokens[i++] !== ")") bad = true; return v; }
    if (!t || !/^[A-Za-z0-9_]+$/.test(t)) { bad = true; return false; }
    return PREPROCESSOR_TRUE.has(t);
  };
  const and = () => { let v = primary(); while (tokens[i] === "&&") { i++; const r = primary(); v = v && r; } return v; };
  const or = () => { let v = and(); while (tokens[i] === "||") { i++; const r = and(); v = v || r; } return v; };
  const v = or();
  return !bad && i === tokens.length && tokens.length > 0 && v;
}

// The lines of a list that its `!#if` / `!#else` / `!#endif` lines leave in.
export function activeLines(text) {
  const out = [];
  const stack = []; // { parent, value, inElse }
  let on = true;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("!#if ")) {
      stack.push({ parent: on, value: preprocessorValue(line.slice(5)) });
      on = on && stack[stack.length - 1].value;
      continue;
    }
    if (line === "!#else") {
      const top = stack[stack.length - 1];
      if (top) on = top.parent && !top.value;
      continue;
    }
    if (line === "!#endif") {
      const top = stack.pop();
      if (top) on = top.parent;
      continue;
    }
    if (on) out.push(line);
  }
  return out;
}

// The id of a filter for $badfilter and for the duplicate check.
export function filterId(f) {
  return (f.exception ? "@@" : "") + f.urlFilter + "\n" + f.key + (f.matchCase ? "\nmc" : "");
}

function baseFilterId(f, restKey) {
  return (f.exception ? "@@" : "") + f.urlFilter + "\n" + restKey + (f.matchCase ? "\nmc" : "");
}

// The addresses of a never-block host that a wide block is tried on.
const NEVER_BLOCK_PATHS = ["/", "/1/api.js", "/a/b.js?c=d", "/a/b.html", "/a.png"];

// A urlFilter as a regular expression (the reading of test/fixtures/dnr-matcher.js).
export function urlFilterToRegExp(f) {
  let s = f;
  let prefix = "";
  let suffix = "";
  if (s.startsWith("||")) { prefix = "^[a-z][a-z0-9+.-]*://(?:[^/?#@]*\\.)?"; s = s.slice(2); }
  else if (s.startsWith("|")) { prefix = "^"; s = s.slice(1); }
  if (s.endsWith("|")) { suffix = "$"; s = s.slice(0, -1); }
  const body = s.split("").map((c) => (c === "*" ? ".*" : c === "^" ? "(?:[^a-zA-Z0-9_\\-.%]|$)" : c.replace(/[.+?${}()|[\]\\/]/g, "\\$&"))).join("");
  return new RegExp(prefix + body + suffix, "i");
}

// A shared code-library host (jsDelivr, unpkg: group "libraries" of the
// essential hosts) serves the files of anyone who publishes there. No rule
// may block the host or a folder of it, but a block that names a path of its
// own (an ad script) is kept. "Names a path": after the host comes "/" (or the
// separator "^") and at least MIN_SHARED_PATH more characters that are not
// wildcards.
export const MIN_SHARED_PATH = 8;
export function namesOwnPath(urlFilter, host) {
  const text = String(urlFilter || "").toLowerCase();
  const at = text.indexOf(String(host || "").toLowerCase());
  if (!host || at < 0) return false;
  const rest = text.slice(at + host.length);
  if (!rest.startsWith("/") && !rest.startsWith("^")) return false;
  return rest.slice(1).replace(/[*^|]/g, "").length >= MIN_SHARED_PATH;
}

// A parsed filter -> one DNR rule without an id, or null when a guard drops
// it. env: { isNeverBlock(host), isSharedHost(host) (optional: a shared
// code-library host, see namesOwnPath), isNavBlocked(host), blockedWhole(host),
// isHostName(text): the text reads as a host name, not as a file name;
// neverBlockHosts: the host suffixes no rule may block }.
// opt.navigation: the list is a malware list, so an unanchored `$document`
// filter of MIN_NAV_GENERIC characters or more may block a navigation (the
// scam-page patterns of the uBlock Origin badware list). From another list
// such a filter loses its navigation part.
export function toRule(f, env, opt) {
  let key = f.key;
  let parts = key ? FO.parseKey(key) : {};
  const scoped = !!(parts.i);
  if (f.regex) {
    const wide = f.exception || (opt && (opt.navigation || opt.leaveOut)) || !narrowRegex(f.regex, parts, f.matchCase);
    if ((!scoped && wide) || (parts.t || "").includes("main_frame")) return null;
    if (!f.exception && ORDINARY.some((u) => new RegExp(f.regex, f.matchCase ? "" : "i").test(u))) return null;
    // The merger takes no regular expression that reaches a captcha host.
    if (!f.exception && (env.neverBlockHosts || []).some((h) => /captcha/.test(h) && ["", "a.", "widget."].some((l) => ["/", "/1/api.js", "/captcha"].some((p) => new RegExp(f.regex, "i").test("https://" + l + h + p))))) return null;
    if (env.regexRefused && env.regexRefused(f.regex, f.matchCase)) return null;
  }
  // Never the opening of a page: `google.*` is also google.somebody.example.
  if (f.wildHost && ((!scoped && parts.p !== "firstParty" && f.wildHost.path <= MIN_SHARED_PATH) || (parts.t || "").includes("main_frame"))) return null;
  // "Every URL" needs named pages. The one exception: a third-party block of
  // pings only (`*$ping,third-party`). A ping carries no answer to the page.
  const pingsOnly = !f.exception && !f.urlFilter && parts.t === "ping" && parts.p === "thirdParty";
  if (!f.urlFilter && !scoped && !pingsOnly) return null;
  if (!f.host && f.urlFilter && !f.urlFilter.startsWith("|") && f.urlFilter.replace(/[*^]/g, "").length < MIN_GENERIC && !scoped) return null;
  if (!f.exception) {
    if (f.host && env.isNeverBlock(f.host)) {
      const shared = typeof env.isSharedHost === "function" && env.isSharedHost(f.host);
      if (!shared || !namesOwnPath(f.urlFilter, f.host)) return null;
    }
    const t = parts.t ? parts.t.split(",") : [];
    const literal = f.urlFilter.replace(/[*^|]/g, "").length;
    const nav = !!(opt && opt.navigation);
    const navOk = f.host
      ? !env.isNavBlocked(f.host) && (!f.popup || nav || env.blockedWhole(f.host))
      : nav && literal >= MIN_NAV_GENERIC;
    if (t.includes("main_frame") && !navOk) {
      // Opening a page is blocked only for a named host that is not exempt.
      const rest = t.filter((v) => v !== "main_frame");
      if (!rest.length) return null;
      key = FO.buildKey(Object.assign({}, parts, { t: rest.join(",") }));
      parts = FO.parseKey(key);
    }
  }
  const condition = {};
  if (f.regex) condition.regexFilter = f.regex;
  else if (f.urlFilter) condition.urlFilter = f.urlFilter;
  Object.assign(condition, FO.keyToCondition(key));
  if (f.exception && !f.host && f.urlFilter && !f.urlFilter.startsWith("|") && !scoped) {
    // An exception that names no host and no page would allow its text on
    // every host. It is narrowed, never widened:
    //  - the text starts with a host name ("host.example/path"): it is
    //    anchored to that host ("||host.example/path");
    //  - else it stays only for requests of the page's own site (the files
    //    of anti-adblock checks, which a site serves itself). With
    //    `$third-party` nothing is left, and the exception is dropped.
    const m = LEADING_HOST_RE.exec(f.urlFilter);
    const named = m && env.isHostName && env.isHostName(m[1].toLowerCase()) ? m[1].toLowerCase() : null;
    if (named) condition.urlFilter = "||" + named + f.urlFilter.slice(m[0].length - 1);
    else if (condition.domainType === "thirdParty") return null;
    else condition.domainType = "firstParty";
  }
  if (!f.exception && !f.host && env.neverBlockHosts && env.neverBlockHosts.length) {
    // A block without a host that is wide enough to hit the plain address of
    // a never-block host (`http$domain=page.example` blocks every request of
    // a page) leaves out every matching never-block host (parent-deduped so
    // redundant children like youtubei.googleapis.com under googleapis.com are
    // not repeated). A narrow pattern (`/ads/banner.`) stays as the lists have it.
    // Which hosts a regular expression for every page reaches cannot be told from
    // a few addresses: it leaves out all of them.
    const re = f.regex ? new RegExp(f.regex, "i") : f.urlFilter ? urlFilterToRegExp(f.urlFilter) : null;
    const matched = env.neverBlockHosts.filter((h) => (f.regex && !scoped) || NEVER_BLOCK_PATHS.some((p) => !re || re.test("https://" + h + p) || re.test("https://www." + h + p)));
    if (matched.length) {
      const deduped = matched.filter((h) => !matched.some((p) => h !== p && h.endsWith("." + p)));
      condition.excludedRequestDomains = Array.from(new Set((condition.excludedRequestDomains || []).concat(deduped))).sort();
    }
  }
  if (f.matchCase && f.urlFilter) condition.isUrlFilterCaseSensitive = true;
  const priority = (!f.exception && f.important) ? IMPORTANT_PRIORITY : BLOCK_PRIORITY;
  return { priority, action: { type: f.exception ? "allow" : "block" }, condition };
}

// Field limits of one rule that Chrome enforces, checked before a rule ships.
export function ruleProblem(rule) {
  const c = rule && rule.condition;
  if (!c || typeof c !== "object") return "no condition";
  if (!["block", "allow"].includes(rule.action && rule.action.type)) return "action";
  if (rule.action.type === "allow" ? rule.priority !== BLOCK_PRIORITY : ![BLOCK_PRIORITY, IMPORTANT_PRIORITY].includes(rule.priority)) return "priority";
  if ("regexFilter" in c) {
    if ("urlFilter" in c || typeof c.regexFilter !== "string" || !c.regexFilter || !ASCII_RE.test(c.regexFilter)) return "regexFilter text";
    if ((c.resourceTypes || []).includes("main_frame")) return "regexFilter for a page";
  } else if ("urlFilter" in c) {
    if (typeof c.urlFilter !== "string" || !c.urlFilter || !ASCII_RE.test(c.urlFilter)) return "urlFilter text";
    if (c.urlFilter.startsWith("||*")) return "urlFilter starts with ||*";
  } else if (!(Array.isArray(c.initiatorDomains) && c.initiatorDomains.length) &&
    !(rule.action.type === "block" && c.domainType === "thirdParty" && JSON.stringify(c.resourceTypes) === '["ping"]')) return "no urlFilter and no initiatorDomains";
  for (const k of ["initiatorDomains", "excludedInitiatorDomains", "excludedRequestDomains", "resourceTypes", "excludedResourceTypes", "requestMethods", "excludedRequestMethods"]) {
    if (k in c && !(Array.isArray(c[k]) && c[k].length && c[k].every((v) => typeof v === "string" && v))) return k;
  }
  if (c.resourceTypes && c.excludedResourceTypes) return "both type lists";
  if ("requestDomains" in c) return "field of another tier";
  return null;
}

// sources: [{ name, text, tier, rules, navigation, leaveOut }] in priority order
// (navigation: see toRule). tier true: a list
// that the list tier reads too, so its `||host^` block lines and its plain
// `@@||host^` lines are left to that tier. rules: "all" (default),
// "exceptions" (only the `@@` lines) or "blocked-exceptions" (only the `@@`
// lines that name a host with a packed domain block on it, on a parent or on
// a subdomain: the exceptions that can lift a block of the list tier).
// leaveOut (RegExp, optional): block filters whose pattern matches it are not
// used; the exceptions of the list stay. thirdParty (RegExp, optional): block
// filters whose pattern matches it hold only for requests to another site. narrow
// (optional): { pattern: [longer patterns] }, a block filter that is used for
// these parts of it only. env as
// in toRule, plus blockedWhole(host): the host or a parent is a whole-domain
// block of the packed list rules (a block rule under it adds nothing and is
// left out), and blockedAny(host) for "blocked-exceptions".
// Returns { rules, stats }: rules without ids, blocks first, each group in
// source order.
export function buildUrlRules(sources, env) {
  const parsed = [];
  const cancelled = new Set();
  const partial = new Map();
  const stats = {};
  for (const src of sources) {
    const st = stats[src.name] = { lines: 0, network: 0, converted: 0, block: 0, allow: 0, covered: 0, guarded: 0, duplicate: 0, cancelled: 0, not_wanted: 0, left_out: 0 };
    const mode = src.rules || "all";
    if (!["all", "exceptions", "blocked-exceptions"].includes(mode)) throw new Error("unknown rules mode of " + src.name + ": " + mode);
    let dropping = false;
    for (const line of activeLines(src.text)) {
      if (line.startsWith("!")) dropping = !!(src.dropSection && src.dropSection.test(line));
      if (dropping || !line || line.startsWith("!")) continue;
      st.lines++;
      const f = parseLine(line);
      if (!f) continue;
      st.network++;
      if (f.cancel) {
        cancelled.add(filterId(f));
        const split = FO.initiatorSplit(f.key);
        if (split) {
          const pid = baseFilterId(f, split[0]);
          if (!partial.has(pid)) partial.set(pid, new Set());
          for (const h of split[1]) partial.get(pid).add(h);
        }
        continue;
      }
      if (src.tier && f.domainForm && (f.exception ? f.plain : f.tierReads)) continue;
      // Rules of this list that a page can need (leave_out in the source table).
      if (src.leaveOut && !f.exception && src.leaveOut.test(f.urlFilter)) { st.left_out++; continue; }
      if (mode !== "all" && (!f.exception || (mode === "blocked-exceptions" && !(f.host && env.blockedAny(f.host))))) { st.not_wanted++; continue; }
      const whole = f; // as the list has it: a $badfilter line names that one
      let used = [f];
      if (!f.exception && src.narrow && Object.hasOwn(src.narrow, f.urlFilter)) {
        used = src.narrow[f.urlFilter].map((p) => {
          if (!p.startsWith(f.urlFilter) || p.length === f.urlFilter.length) throw new Error("narrow of " + src.name + ": " + p + " is no part of " + f.urlFilter);
          return Object.assign({}, f, { urlFilter: p });
        });
      }
      if (!f.exception && src.thirdParty && src.thirdParty.test(f.urlFilter)) {
        const p = f.key ? FO.parseKey(f.key) : {};
        if (p.p !== "firstParty") used = used.map((u) => Object.assign({}, u, { key: FO.buildKey(Object.assign({}, p, { p: "thirdParty" })) }));
      }
      for (const u of used) parsed.push([src.name, u === whole ? u : Object.assign(u, { whole }), src]);
    }
  }
  const seen = new Map();
  const seenWholeUrl = new Set();
  const hostCoveredIn = (h, set) => {
    for (let d = h; d;) {
      if (set.has(d)) return true;
      const i = d.indexOf(".");
      if (i < 0) return false;
      d = d.slice(i + 1);
    }
    return false;
  };
  const blocks = [];
  const allows = [];
  for (const [name, f0, src] of parsed) {
    const st = stats[name];
    if (cancelled.has(filterId(f0.whole || f0))) { st.cancelled++; continue; }
    let f = f0;
    if (partial.size) {
      const listed = f0.whole || f0;
      const split = FO.initiatorSplit(listed.key);
      const drop = split ? partial.get(baseFilterId(listed, split[0])) : null;
      if (drop) {
        const nextKey = FO.removeInitiators(f0.key, drop);
        if (nextKey === null) { st.cancelled++; continue; }
        if (nextKey !== f0.key) f = Object.assign({}, f0, { key: nextKey });
      }
    }
    st.converted++;
    const parts = f.key ? FO.parseKey(f.key) : {};
    const isMainFrame = (parts.t || "").split(",").includes("main_frame");
    if (!f.exception && !f.important && f.host && !isMainFrame) {
      if (env.blockedWhole(f.host) || hostCoveredIn(f.host, seenWholeUrl)) { st.covered++; continue; }
      if (typeof env.blockedThirdParty === "function" && env.blockedThirdParty(f.host, parts.i ? parts.i.split(",") : [], parts.p || "")) { st.covered++; continue; }
    }
    const rule = toRule(f, env, { navigation: !!src.navigation, leaveOut: !!src.leaveOut });
    if (!rule || ruleProblem(rule)) { st.guarded++; continue; }
    // Filters that differ only in their `$domain=` pages share one rule.
    const { initiatorDomains, ...rest } = rule.condition;
    const id = rule.priority + "\n" + rule.action.type + "\n" + JSON.stringify(rest) + (initiatorDomains ? "\ni" : "");
    const prev = seen.get(id);
    if (prev) {
      if (initiatorDomains) {
        const all = new Set(prev.condition.initiatorDomains.concat(initiatorDomains));
        if (all.size !== prev.condition.initiatorDomains.length) { prev.condition.initiatorDomains = Array.from(all).sort(); st[f.exception ? "allow" : "block"]++; continue; }
      }
      st.duplicate++;
      continue;
    }
    seen.set(id, rule);
    if (!f.exception && f.domainForm && f.host && f.urlFilter === "||" + f.host + "^" && f.key === "") seenWholeUrl.add(f.host);
    (f.exception ? allows : blocks).push(rule);
    st[f.exception ? "allow" : "block"]++;
  }
  // Strip priority-1 block initiatorDomains already covered by a priority-2
  // ($important) block rule with the same urlFilter and equal-or-broader types.
  const p2Blocks = blocks.filter((r) => r.priority === IMPORTANT_PRIORITY && r.condition.urlFilter &&
    !r.condition.domainType && !r.condition.excludedResourceTypes && !r.condition.excludedInitiatorDomains &&
    !r.condition.excludedRequestDomains && !r.condition.requestMethods && !r.condition.excludedRequestMethods);
  let finalBlocks = blocks;
  if (p2Blocks.length) {
    const p2ByFilter = new Map();
    for (const r of p2Blocks) {
      const k = r.condition.urlFilter + (r.condition.isUrlFilterCaseSensitive ? "\nmc" : "");
      if (!p2ByFilter.has(k)) p2ByFilter.set(k, []);
      p2ByFilter.get(k).push(r);
    }
    finalBlocks = [];
    for (const r of blocks) {
      if (r.priority === BLOCK_PRIORITY && r.condition.urlFilter && Array.isArray(r.condition.initiatorDomains) &&
        !r.condition.domainType && !r.condition.excludedResourceTypes && !r.condition.excludedInitiatorDomains &&
        !r.condition.excludedRequestDomains && !r.condition.requestMethods && !r.condition.excludedRequestMethods) {
        const k = r.condition.urlFilter + (r.condition.isUrlFilterCaseSensitive ? "\nmc" : "");
        const covers = p2ByFilter.get(k);
        if (covers) {
          const rTypes = r.condition.resourceTypes || null;
          let dropAll = false;
          const dropInits = new Set();
          for (const c of covers) {
            const cTypes = c.condition.resourceTypes || null;
            const typesCover = !cTypes || (rTypes !== null && rTypes.every((t) => cTypes.includes(t)));
            if (!typesCover) continue;
            if (!c.condition.initiatorDomains) { dropAll = true; break; }
            for (const h of c.condition.initiatorDomains) dropInits.add(h);
          }
          if (dropAll) continue;
          if (dropInits.size) {
            const kept = r.condition.initiatorDomains.filter((h) => !dropInits.has(h));
            if (!kept.length) continue;
            if (kept.length !== r.condition.initiatorDomains.length) r.condition.initiatorDomains = kept;
          }
        }
      }
      finalBlocks.push(r);
    }
  }
  return { rules: finalBlocks.concat(allows), stats };
}

export { hostUnder };
