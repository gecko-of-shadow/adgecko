// Ad landing pages (0.3.15). A pop-under or a forced redirect opens a page of
// an ad host. A whole-domain rule never matches main_frame, so that page
// opened. The lists name these hosts with a popup-only filter
// (`||host^$popup`), which was dropped. popupLandingEntries() in
// src/general/update.js (and popup_landing_entries() in
// scripts/pack-filter-lists.py) now gives such a host a main_frame entry, but
// only when a browser list also blocks the host whole and no list lets a
// pop-up or a page of it through. These tests are mostly about what must NOT
// get a page block: a site that a person opens on purpose.
// The matcher is test/fixtures/dnr-matcher.js. UNVERIFIED in Chrome.
import "../src/general/filter-options.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import "../src/threat/compile.js";
import source from "../src/general/update.js" with { type: "text" };
import bundled from "../src/rules/general-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };
import { ruleMatches, evaluate } from "./fixtures/dnr-matcher.js";
function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${source}\nreturn installGeneralAdblockUpdate;`)()(U);
const FO = globalThis.GeneralFilterOptions;
const DOC = FO.DOCUMENT_KEY;

async function runPython(code) {
  const root = new URL("..", import.meta.url);
  const bins = Deno.build.os === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]];
  const tried = [];
  for (const [bin, ...pre] of bins) {
    try {
      const res = await new Deno.Command(bin, { args: [...pre, "-c", code], cwd: root, env: { PYTHONDONTWRITEBYTECODE: "1" } }).output();
      const err = new TextDecoder().decode(res.stderr);
      if (res.code === 9009 || /Python was not found|Microsoft Store/.test(err)) { tried.push(bin + ": Store alias"); continue; }
      if (res.code !== 0) throw new Error(err);
      return new TextDecoder().decode(res.stdout);
    } catch (e) {
      if (e instanceof Deno.errors.NotFound) { tried.push(bin + ": not found"); continue; }
      throw e;
    }
  }
  throw new Error("no usable Python 3 (" + tried.join("; ") + ")");
}

// A typed address (no initiator), a link or pop-up from an adult site, and a
// request inside a page.
const typed = (host) => ({ url: `https://${host}/`, type: "main_frame", initiator: null });
const popped = (host, from = "tube.example") => ({ url: `https://${host}/land?zone=1`, type: "main_frame", initiator: from });
const sub = (host, type) => ({ url: `https://${host}/x`, type, initiator: "tube.example" });
const blocks = (rules, req) => evaluate(rules, req).action === "block";
const opensPage = (rules, host) => !blocks(rules, typed(host)) && !blocks(rules, popped(host));

// One small set of lists with every case. The host names say what they are.
const EASYLIST = [
  "! Title: EasyList",
  // An ad network: blocked whole and named for pop-ups. The target case.
  "||popnet.example^",
  "||popnet.example^$popup",
  // A subdomain of a whole-domain block, named for pop-ups.
  "||adnet.example^",
  "||land.adnet.example^$popup",
  // Named for pop-ups only: a landing page or a real site, no way to tell.
  "||datingsite.example^$popup",
  // A real site that ads open: third-party pop-ups only.
  "||camsite.example^$popup,third-party",
  // A company site: third-party requests blocked, plus a pop-up filter.
  "||network-site.example^$third-party",
  "||network-site.example^$popup",
  // Blocked whole here, but AdGuard Base withdraws the pop-up filter.
  "||withdrawn.example^",
  "||withdrawn.example^$popup",
  // An affiliate network: blocked whole, named for pop-ups, and AdGuard Base
  // lets its click path through.
  "||affiliate.example^",
  "||affiliate.example^$popup",
  // The same with a pop-up exception for the host itself.
  "||excepted.example^",
  "||excepted.example^$popup",
  "@@||excepted.example^$popup,domain=shop.example",
  // An exception with other options is about requests inside a page.
  "||scriptfix.example^",
  "||scriptfix.example^$popup",
  "@@||scriptfix.example/player.js$script,domain=video.example",
  "@@||static.scriptfix.example/js/guard.js",
  // A whole-domain block only from a DNS list (below).
  "||dnsonly.example^$popup",
  // Navigation-exempt (affiliate redirector) and stream hosts.
  "||redirectingat.com^",
  "||redirectingat.com^$popup",
  "||vcommission.com^",
  "||vcommission.com^$popup",
  "||ads.youtube.com^$popup",
  // Already a page block from an explicit $document filter.
  "||docblocked.example^",
  "||docblocked.example^$document",
  "||docblocked.example^$popup",
  // The whole-domain block is lifted by a plain exception in another list.
  "||lifted.example^",
  "||lifted.example^$popup",
].join("\n");
const ADGUARD = [
  "! Title: AdGuard Base filter",
  "||withdrawn.example^$popup,badfilter",
  "@@||go.affiliate.example/click/*&ulp=",
  "@@||lifted.example^",
  // AdGuard's own pop-up host, blocked whole by EasyPrivacy.
  "||agpop.example^$popup",
].join("\n");
const EASYPRIVACY = ["! Title: EasyPrivacy", "||agpop.example^"].join("\n");
const HAGEZI = ["! Title: HaGeZi", "||dnsonly.example^", "||datingsite.example^"].join("\n");

const WANT = ["popnet.example", "land.adnet.example", "scriptfix.example", "agpop.example"];
const NEVER = [
  "datingsite.example", "camsite.example", "network-site.example", "withdrawn.example", "affiliate.example",
  "go.affiliate.example", "excepted.example", "dnsonly.example", "redirectingat.com", "vcommission.com",
  "ads.youtube.com", "youtube.com", "lifted.example", "adnet.example",
];

// What swap() does with the parsed lists, without the download.
function landing(texts) {
  const payloads = {};
  for (const [n, t] of Object.entries(texts)) payloads[n] = U.parseEntriesFull(t);
  const cross = U.crossListRules ? U.crossListRules(payloads, [], null) : null;
  const perList = {};
  for (const [n, p] of Object.entries(payloads)) perList[n] = cross ? p.domains.filter((d) => cross.keepWhole(d)) : p.domains;
  const domains = U.mergeDomains(perList);
  const perListScoped = {};
  for (const [n, p] of Object.entries(payloads)) perListScoped[n] = p.scoped;
  const scoped = U.mergeScoped(perListScoped, domains);
  const extra = U.popupLandingEntries(payloads, perList, scoped);
  return { payloads, perList, domains, scoped, extra, rules: U.buildListRules(domains, scoped.concat(extra)) };
}
const ALL = { easylist: EASYLIST, easyprivacy: EASYPRIVACY, adguard_base: ADGUARD, hagezi_pro_mini: HAGEZI };

Deno.test("parser: a `$popup,badfilter` line and the hosts of pop-up, page and option-less exceptions are kept; parseEntries shows neither", () => {
  const p = U.parseEntriesFull([
    "||a.example^$popup",
    "||b.example^$popup,badfilter",
    "||c.example^$badfilter,popunder,important",
    "||d.example^$script,popup,badfilter",
    "@@||e.example^$popup",
    "@@||f.example/out?$document,domain=x.example",
    "@@||g.example/click/*&ulp=",
    "@@||h.example^$all",
    "@@||i.example/a.js$script,domain=x.example",
    "@@||j.example^$domain=x.example",
    "@@/generic/path$popup",
    "@@||static.k.example/js/guard.js",
    "@@||l.example/img/logo.png?v=2",
  ].join("\n"));
  assert(JSON.stringify(p.popup) === '["a.example"]', "popup " + JSON.stringify(p.popup));
  assert(JSON.stringify(p.popupCancel) === '["b.example","c.example"]', "popupCancel " + JSON.stringify(p.popupCancel));
  assert(JSON.stringify(p.popupAllow) === '["e.example","f.example","g.example","h.example"]', "popupAllow " + JSON.stringify(p.popupAllow));
  const short = U.parseEntries("||a.example^$popup\n||b.example^$popup,badfilter\n@@||e.example^$popup");
  assert(!("popupCancel" in short) && !("popupAllow" in short) && JSON.stringify(short.popup) === '["a.example"]', "parseEntries keeps its shape");
  assert(U.PARSER_VERSION === 8, "the stored payload changed: parser version " + U.PARSER_VERSION);
});

Deno.test("only a pop-up host that a browser list blocks whole, with no exception, gets a page block", () => {
  const r = landing(ALL);
  const got = r.extra.map((e) => e[0]).sort();
  assert(JSON.stringify(got) === JSON.stringify(WANT.slice().sort()), "entries: " + JSON.stringify(got));
  assert(r.extra.every((e) => e[1] === DOC), "each entry is the main_frame key");
  for (const h of WANT) {
    assert(blocks(r.rules, popped(h)), "the pop-under landing page is blocked: " + h);
    assert(blocks(r.rules, typed(h)), "DNR cannot tell a typed address from a pop-up: " + h);
  }
  for (const h of NEVER) assert(opensPage(r.rules, h), "this page must open: " + h);
  // The entry adds the page only: requests inside a page keep their old rule.
  assert(blocks(r.rules, sub("popnet.example", "script")) && !blocks(r.rules, sub("datingsite.example.invalid", "script")), "page parts unchanged");
  // The explicit $document host keeps its one entry.
  assert(blocks(r.rules, typed("docblocked.example")) && !got.includes("docblocked.example"), "no second entry next to a $document filter");
});

Deno.test("each condition alone: remove it and the host is named, so the test above proves the guard", () => {
  const base = { easyprivacy: EASYPRIVACY, hagezi_pro_mini: HAGEZI };
  const names = (texts) => landing(texts).extra.map((e) => e[0]);
  // Without AdGuard Base's lines, its three vetoes are gone.
  const noVeto = names({ ...base, easylist: EASYLIST, adguard_base: "! Title: AdGuard Base filter\n||agpop.example^$popup" });
  for (const h of ["withdrawn.example", "affiliate.example", "lifted.example"]) assert(noVeto.includes(h), "named without the veto: " + h);
  // A DNS list's whole-domain block does not count as agreement.
  assert(!names(ALL).includes("dnsonly.example") && !names(ALL).includes("datingsite.example"), "DNS list alone is no agreement");
  const asBrowser = names({ ...base, adguard_base: ADGUARD, easylist: EASYLIST + "\n||dnsonly.example^" });
  assert(asBrowser.includes("dnsonly.example"), "named once a browser list blocks it whole");
});

Deno.test("with one of the three browser lists missing, nothing is made (its exceptions are not known)", () => {
  for (const missing of U.POPUP_AGREE_LISTS) {
    const texts = { ...ALL };
    delete texts[missing];
    assert(landing(texts).extra.length === 0, "entries without " + missing);
  }
  assert(JSON.stringify(U.POPUP_LANDING_LISTS) === '["easylist","adguard_base"]' && JSON.stringify(U.POPUP_AGREE_LISTS) === '["easylist","easyprivacy","adguard_base"]', "the lists that count");
  assert(U.popupLandingEntries(null, null, null).length === 0 && U.popupLandingEntries({}, {}, []).length === 0, "empty input");
});

Deno.test("the entries are capped and never repeat a host", () => {
  const many = Array.from({ length: U.MAX_POPUP_LANDING_HOSTS + 50 }, (_, i) => `pop${i}.example`);
  const payloads = {
    easylist: { domains: many, scoped: [], popup: many.concat(many.slice(0, 10)) },
    easyprivacy: { domains: [], scoped: [] },
    adguard_base: { domains: [], scoped: [], popup: many.slice(0, 20) },
  };
  const out = U.popupLandingEntries(payloads, { easylist: many }, [["pop0.example", DOC]]);
  assert(out.length === U.MAX_POPUP_LANDING_HOSTS, "capped: " + out.length);
  assert(new Set(out.map((e) => e[0])).size === out.length && !out.some((e) => e[0] === "pop0.example"), "no host two times, none that has the entry already");
});

Deno.test("the user's switches still win: Allow this site, Allow this domain", () => {
  const r = landing(ALL);
  const TC = globalThis.GeckoThreatCompile;
  const siteAllow = [{ id: 900000, priority: 10000, action: { type: "allow" }, condition: { initiatorDomains: ["tube.example"], resourceTypes: ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "media", "websocket", "other"] } }];
  assert(evaluate(r.rules.concat(siteAllow), popped("popnet.example")).action === "allow", "a pop-up from an allowed site opens");
  assert(evaluate(r.rules.concat(siteAllow), popped("popnet.example", "other.example")).action === "block", "from another site it stays blocked");
  const userAllow = TC.buildUserAllowRules(["popnet.example"], 950000, 1000);
  assert(evaluate(r.rules.concat(userAllow), typed("popnet.example")).action === "allow", "Allow this domain opens the page");
  // Priority 1 and the list id series: the lists switch and fallback() remove them with the other list rules.
  const nav = r.rules.filter((x) => (x.condition.resourceTypes || []).includes("main_frame"));
  assert(nav.length >= 1 && nav.every((x) => x.priority === 1 && x.action.type === "block" && x.id >= U.LIST_RULE_ID_BASE && x.id < U.KEPT_RULE_ID_BASE), "priority and id range");
});

Deno.test("a list refresh installs the page blocks as dynamic list rules", async () => {
  const pad = (n, tag) => Array.from({ length: n }, (_, i) => `||${tag}${i}.example^`).join("\n");
  const bodies = {
    "/easylist.txt": "! Expires: 4 days\n" + EASYLIST + "\n" + pad(10000, "el"),
    "/easyprivacy.txt": "! Expires: 4 days\n" + EASYPRIVACY + "\n" + pad(10000, "ep"),
    "2_without_easylist.txt": "! Expires: 4 days\n" + ADGUARD + "\n" + pad(1000, "ag"),
  };
  let dynamic = [];
  const state = {};
  const data = {};
  const deps = {
    t: 1e12, now: () => deps.t,
    fetch: async (url) => {
      const hit = Object.keys(bodies).find((k) => url.endsWith(k));
      if (!hit) throw new TypeError("network error");
      return { ok: true, status: 200, headers: new Headers({}), text: async () => bodies[hit] };
    },
    getState: async () => structuredClone(state),
    setState: async (p) => Object.assign(state, structuredClone(p)),
    getListData: async (names) => Object.fromEntries(names.filter((n) => data[n]).map((n) => [n, structuredClone(data[n])])),
    setListData: async (name, payload) => { data[name] = structuredClone(payload); },
    removeListData: async (names) => { for (const n of names) delete data[n]; },
    getDynamicRules: async () => dynamic.slice(),
    updateDynamicRules: async ({ removeRuleIds, addRules }) => { dynamic = dynamic.filter((r) => !removeRuleIds.includes(r.id)).concat(addRules); },
    setStaticEnabled: async () => {}, loadBundled: async () => ({ rules: bundled, extraIds: [mergeMeta.extra_tracker_rule_id] }),
    enabled: () => true, cosmeticParse: null, writeCosmetic: async () => {},
  };
  const r = await U.refresh(deps, { manual: true });
  assert(r.ok && r.ran, "refresh ran: " + JSON.stringify(r));
  assert(data.adguard_base && JSON.stringify(data.adguard_base.popupCancel) === '["withdrawn.example"]' && data.adguard_base.popupAllow.includes("go.affiliate.example"), "the stored payload keeps the pop-up data");
  const list = dynamic.filter((x) => x.id >= U.LIST_RULE_ID_BASE && x.id < U.KEPT_RULE_ID_BASE);
  const navBlocks = (req) => list.some((x) => x.action.type === "block" && ruleMatches(x, req));
  for (const h of WANT) assert(navBlocks(popped(h)), "installed: " + h);
  for (const h of NEVER.filter((h) => h.endsWith(".example"))) assert(!navBlocks(popped(h)) && !navBlocks(typed(h)), "not installed: " + h);
  // The worker finds the page blocks again by their ids (the pop-up guard's question).
  const pages = list.filter((x) => (state.landingRules || []).includes(x.id));
  for (const h of WANT) assert(pages.some((x) => U.blocksPage(x, h)), "not among the page rules: " + h);
  assert(pages.length < list.length && pages.every((x) => x.condition.resourceTypes.includes("main_frame")), "only page rules: " + pages.length + " of " + list.length);
});

// The packer writes the same entries into the packed rules at the next pack.
Deno.test("packer and runtime make the same entries from the same lists", async () => {
  const js = landing(ALL).extra;
  const out = await runPython([
    "import importlib.util, json",
    "from pathlib import Path",
    "spec = importlib.util.spec_from_file_location('pfl', Path('scripts/pack-filter-lists.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    `texts = json.loads(${JSON.stringify(JSON.stringify(ALL))})`,
    "lists = {n: mod.extract_list(t) for n, t in texts.items()}",
    "buckets = {n: e[0] for n, e in lists.items()}",
    "scoped_buckets = {n: e[1] for n, e in lists.items()}",
    "buckets, scoped_buckets = mod.apply_cross_list(buckets, scoped_buckets, list(lists.values()))",
    "domains, _ = mod.merge_domains(buckets)",
    "scoped, _ = mod.merge_scoped(scoped_buckets, domains)",
    "full = mod.popup_landing_entries(texts, buckets, lists, scoped)",
    "part = {n: t for n, t in texts.items() if n != 'easyprivacy'}",
    "none = mod.popup_landing_entries(part, buckets, lists, scoped)",
    "hosts = mod.popup_hosts('||b.example^$popup,badfilter\\n||c.example^$badfilter,popunder,important\\n@@||g.example/click/*&ulp=\\n@@||i.example/a.js$script\\n@@||static.k.example/js/guard.js\\n||a.example^$popup')",
    "print(json.dumps({'full': full, 'none': none, 'hosts': hosts, 'lists': [mod.POPUP_LANDING_LISTS, mod.POPUP_AGREE_LISTS, mod.MAX_POPUP_LANDING_HOSTS]}))",
  ].join("\n"));
  const py = JSON.parse(out);
  assert(JSON.stringify(py.full) === JSON.stringify(js), "python " + JSON.stringify(py.full) + " js " + JSON.stringify(js));
  assert(py.none.length === 0, "packer: nothing with a browser list missing");
  assert(JSON.stringify(py.hosts) === JSON.stringify([["a.example"], ["b.example", "c.example"], ["g.example"]]), "packer popup_hosts " + JSON.stringify(py.hosts));
  assert(JSON.stringify(py.lists) === JSON.stringify([U.POPUP_LANDING_LISTS, U.POPUP_AGREE_LISTS, U.MAX_POPUP_LANDING_HOSTS]), "same lists and cap");
});
