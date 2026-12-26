// The URL rules of the static "general" ruleset: list filters with a URL
// pattern, and the lists' exceptions with a path or options, as
// declarativeNetRequest rules with a `urlFilter` (scripts/lib/url-rules.mjs,
// scripts/pack-url-rules.mjs, scripts/merge-dnr-rules.py). Before them every
// such list line was dropped: a block with a path blocked nothing, and an
// exception with a path lifted nothing.
// Each guard here is a false-positive guard: a rule that a guard drops or
// narrows blocks less, never more.
import "../src/threat/psl.js";
import "../src/general/filter-options.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import "../src/settings/features.js";
import updateSource from "../src/general/update.js" with { type: "text" };
import generalRules from "../src/rules/general-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };
import meta from "../src/rules/meta.json" with { type: "json" };
import table from "../scripts/url-rule-sources.json" with { type: "json" };
import neverBlock from "../src/rules/never-block-captcha.json" with { type: "json" };
import {
  activeLines, buildUrlRules, cleanPattern, MAX_REGEX_RULES, MIN_GENERIC, MIN_NAV_GENERIC, parseLine, preprocessorValue,
  namesOwnPath, ruleProblem, splitOptions, toRule, urlFilterToRegExp,
} from "../scripts/lib/url-rules.mjs";
import { evaluate, urlFilterToRegExp as matcherRegExp } from "./fixtures/dnr-matcher.js";

const U = {};
new Function(`${updateSource}\nreturn installGeneralAdblockUpdate;`)()(U);
const FO = globalThis.GeneralFilterOptions;
const F = globalThis.GeckoFeatures;

function assert(c, l) { if (!c) throw new Error(l); }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The shared code-library hosts of the essential list (group "libraries").
const SHARED = neverBlock.essential.filter((e) => e.group === "libraries").map((e) => e.host);
const isSharedHost = (h) => SHARED.some((s) => h === s || h.endsWith("." + s));

// An environment as scripts/pack-url-rules.mjs builds it, with a small set
// of packed domain blocks.
const WHOLE = new Set(["adhost.example", "popads.example"]);
const ANY = new Set(["adhost.example", "popads.example", "scoped.example"]);
const covered = (h, set) => { for (let d = h; d;) { if (set.has(d)) return true; const i = d.indexOf("."); if (i < 0) return false; d = d.slice(i + 1); } return false; };
const env = {
  isNeverBlock: (h) => U.isNeverBlock(h),
  isNavBlocked: (h) => FO.isNavExempt(h) || FO.isNavProtected(h),
  isSharedHost,
  blockedWhole: (h) => covered(h, WHOLE),
  blockedAny: (h) => covered(h, ANY),
  isHostName: (h) => /\.(?:com|net|org|example)$/.test(h),
  neverBlockHosts: U.NEVER_BLOCK_SUFFIXES.concat(globalThis.GeckoNeverBlockCaptcha.SUFFIXES),
};
const rule = (line, opt) => { const f = parseLine(line); return f ? toRule(f, env, opt) : null; };
const cond = (line, opt) => { const r = rule(line, opt); return r ? r.condition : null; };
const build = (sources) => buildUrlRules(sources.map((s) => Object.assign({ tier: false, rules: "all" }, s)), env);

Deno.test("url rules: the options start at the last $ that reads as an option list", () => {
  assert(same(splitOptions("||a.example/x$script,third-party"), ["||a.example/x", "script,third-party"]), "plain options");
  assert(same(splitOptions("/path$x/file.js"), ["/path$x/file.js", ""]), "a $ in the path is not an option list");
  assert(same(splitOptions("||a.example/x$domain=b.example|c.example"), ["||a.example/x", "domain=b.example|c.example"]), "domain option");
  assert(same(splitOptions("/ads/banner."), ["/ads/banner.", ""]), "no options");
});

Deno.test("url rules: a pattern Chrome cannot hold, or that matches no address, is dropped", () => {
  for (const p of ["/ads?[0-9]+/", "/banner\\d+", "||*.example/ads", "||localhost/ads", "|www.site.example|", "|https:///a.example/x", "/ads/bänner", "||", "|", "a|b"]) {
    assert(cleanPattern(p) === null, "kept: " + p);
  }
  assert(same(cleanPattern("||Ads.Example/Path*"), { urlFilter: "||Ads.Example/Path", host: "ads.example" }), "the host is read in lower case, a trailing * goes");
  assert(same(cleanPattern("*/ads/**/x"), { urlFilter: "/ads/*/x", host: null }), "a leading * goes, ** is one *");
  assert(same(cleanPattern("|https://a.example/x|"), { urlFilter: "|https://a.example/x|", host: null }), "start and end anchors stay");
  assert(same(cleanPattern("*"), { urlFilter: "", host: null }), "a bare * is 'every address'");
  // `||host` with nothing after it also matches `host.other.example`.
  assert(cleanPattern("||ads.example").urlFilter === "||ads.example^", "a host at the end of a pattern gets its separator");
  assert(!urlFilterToRegExp("||ads.example^").test("https://ads.example.evil.test/x"), "and no longer matches a lookalike host");
});

Deno.test("url rules: a line that is no network filter gives nothing", () => {
  for (const l of ["", "! comment", "[Adblock Plus 2.0]", "example.com##.ad", "example.com#@#.ad", "example.com##+js(nowoif)", "example.com#?#div:has(.ad)", "#$#body { overflow: auto }", "||a.example/x$redirect=noop.js", "||a.example/x$csp=script-src", "||a.example/x$removeparam=utm", "||a.example/x$replace=/a/b/"]) {
    assert(parseLine(l) === null, "read as a network filter: " + l);
  }
  const f = parseLine("@@||a.example/x.js$script,domain=b.example");
  assert(f && f.exception && f.host === "a.example" && f.urlFilter === "||a.example/x.js" && !f.domainForm, JSON.stringify(f));
  assert(parseLine("||a.example^").plain && parseLine("||a.example^$script").domainForm && !parseLine("||a.example^$script").plain, "the forms of the list tier are marked");
});

Deno.test("url rules: !#if blocks are read as a Chromium Manifest V3 reader reads them", () => {
  assert(preprocessorValue("env_chromium") && preprocessorValue("env_mv3 && !env_firefox") && preprocessorValue("(env_firefox || ext_ubol)"), "true names");
  assert(!preprocessorValue("env_firefox") && !preprocessorValue("env_mobile || cap_html_filtering") && !preprocessorValue("!env_chromium"), "false names");
  assert(!preprocessorValue("") && !preprocessorValue("env_chromium &&") && !preprocessorValue("(env_chromium"), "an expression that does not parse is false");
  const text = ["a", "!#if env_firefox", "b", "!#else", "c", "!#endif", "!#if env_chromium", "d", "!#if env_mobile", "e", "!#endif", "f", "!#endif", "g"].join("\n");
  assert(same(activeLines(text), ["a", "c", "d", "f", "g"]), JSON.stringify(activeLines(text)));
  const { rules } = build([{ name: "l", text: "!#if env_firefox\n||fx.example/ads/\n!#endif\n||cr.example/ads/" }]);
  assert(rules.length === 1 && rules[0].condition.urlFilter === "||cr.example/ads/", "a block for another browser gives no rule");
});

Deno.test("url rules: a block becomes a priority-1 block rule with the list's scope", () => {
  assert(same(rule("||site.example/ads/"), { priority: 1, action: { type: "block" }, condition: { urlFilter: "||site.example/ads/" } }), JSON.stringify(rule("||site.example/ads/")));
  const c = cond("/adframe.$script,third-party,domain=a.example|b.example");
  assert(c.urlFilter === "/adframe." && c.domainType === "thirdParty" && same(c.resourceTypes, ["script"]) && same(c.initiatorDomains, ["a.example", "b.example"]), JSON.stringify(c));
  assert(same(cond("/ad.js$domain=~a.example").excludedInitiatorDomains, ["a.example"]), "a ~domain scope stays as an exclusion");
  assert(cond("/BannerAd.$match-case").isUrlFilterCaseSensitive === true && !("isUrlFilterCaseSensitive" in cond("/bannerad.")), "match-case");
  assert(rule("@@||site.example/ads/ok.js$script").action.type === "allow", "an exception is an allow rule");
  for (const r of [rule("||site.example/ads/"), rule("@@||site.example/x$script"), rule("*$script,domain=a.example")]) assert(ruleProblem(r) === null, ruleProblem(r));
});

Deno.test("url rules: a short or empty generic pattern needs named pages", () => {
  assert(MIN_GENERIC === 4, "the shortest generic pattern");
  assert(rule("/ad") === null && rule("ads") === null && rule("*") === null && rule("*$script") === null, "too short without pages");
  assert(rule("-ad-") !== null, "four characters are enough");
  assert(rule("/ads/") === null, "a pattern between two slashes is a regular expression, which is not converted");
  const c = cond("*$script,third-party,domain=page.example");
  assert(c && !("urlFilter" in c) && same(c.initiatorDomains, ["page.example"]), "every address, on named pages only: " + JSON.stringify(c));
  assert(rule("/ad$domain=page.example") !== null, "a short pattern with named pages");
});

Deno.test("url rules: no block names a never-block host, and a wide block leaves those hosts out", () => {
  for (const l of ["||youtube.com/pagead/", "||www.gstatic.com/ads/x.js", "||hcaptcha.com/1/api.js", "||static.twitchcdn.net/ads.js", "||fonts.googleapis.com/css$third-party"]) {
    assert(rule(l) === null, "block on a never-block host: " + l);
  }
  assert(rule("||imasdk.googleapis.com/js/sdkloader/") !== null, "the never-block exception stays blockable");
  assert(rule("@@||youtube.com/pagead/ok$script") !== null, "an exception for such a host is fine");
  // `http$domain=page` blocks every request of a page.
  const wide = cond("http$third-party,script,domain=page.example");
  assert(wide && ["hcaptcha.com", "youtube.com", "gstatic.com", "twitch.tv"].every((h) => wide.excludedRequestDomains.includes(h)), "a wide block leaves the never-block hosts out: " + JSON.stringify(wide));
  const all = cond("*$script,domain=page.example");
  assert(all && all.excludedRequestDomains.includes("hcaptcha.com"), "also with no pattern at all");
  assert(!("excludedRequestDomains" in cond("/ads/banner.")) && !("excludedRequestDomains" in cond("||site.example/ads/")), "a narrow pattern stays as the list has it");
  const kept = cond("http$script,domain=page.example,denyallow=cdn.example");
  assert(!kept || (kept.excludedRequestDomains || []).includes("hcaptcha.com"), "the list's own exclusions stay next to them");
  // Partial-match wide patterns exclude only matching never-block suffixes (not non-matching TLDs).
  const dotCom = cond(".com/$script,domain=page.example");
  assert(dotCom && dotCom.excludedRequestDomains.includes("hcaptcha.com") && dotCom.excludedRequestDomains.includes("youtube.com"), "dot-com matches .com never-block hosts");
  assert(!dotCom.excludedRequestDomains.includes("twitch.tv") && !dotCom.excludedRequestDomains.includes("ttvnw.net") && !dotCom.excludedRequestDomains.includes("youtu.be"), "dot-com omits non-.com never-block hosts: " + JSON.stringify(dotCom.excludedRequestDomains));
});

Deno.test("url rules: blocks covered by a third-party domain block or earlier whole-host URL block are dropped (except $important and main_frame)", () => {
  const PS = globalThis.GeckoPublicSuffix;
  const TP = new Set(["tp.example"]);
  const env2 = Object.assign({}, env, {
    blockedThirdParty: (h, initiators, domainType) => {
      if (!covered(h, TP)) return false;
      if (domainType === "thirdParty") return true;
      if (!initiators.length) return false;
      const site = PS.registrableDomain(h);
      return initiators.every((init) => PS.registrableDomain(init) !== site && !(init === h || init.endsWith("." + h) || h.endsWith("." + init)));
    },
  });
  const text = [
    "||tp.example^$script,xmlhttprequest,domain=news.test|blog.test",
    "||sub.tp.example/ad.js$third-party,script",
    "||tp.example/firstparty.js$script,domain=tp.example",
    "||tp.example/imp.js$script,third-party,important",
    "||tp.example/landing/$document",
    "||wholeurl.example^",
    "||wholeurl.example/sub.js$script",
    "||wholeurl.example/imp2.js$script,important",
  ].join("\n");
  const { rules, stats } = buildUrlRules([{ name: "u", text, tier: false, rules: "all" }], env2);
  const filters = rules.map((r) => r.condition.urlFilter);
  assert(same(filters, [
    "||tp.example/firstparty.js",
    "||tp.example/imp.js",
    "||tp.example/landing/",
    "||wholeurl.example^",
    "||wholeurl.example/imp2.js",
  ]), "kept filters: " + JSON.stringify(filters));
  assert(stats.u.covered === 3, "covered count: " + JSON.stringify(stats.u));
});

Deno.test("url rules: opening a page is blocked only for a named host that is not exempt", () => {
  // Without $document or $popup a rule has no main_frame type.
  for (const l of ["||site.example/ads/", "/ads/banner.", "||site.example/x$script"]) {
    const c = cond(l);
    assert(!(c.resourceTypes || []).includes("main_frame"), "main_frame in " + l);
    if (c.excludedResourceTypes) assert(c.excludedResourceTypes.includes("main_frame"), "an excluded-only rule leaves main_frame out: " + l);
  }
  assert(cond("||scam.example/landing/$document").resourceTypes.includes("main_frame"), "a named host with $document blocks the page");
  // An exempt or stream host never.
  const exempt = F.STREAM_SITES[0];
  assert(FO.isNavExempt(exempt) || FO.isNavProtected(exempt) || U.isNeverBlock(exempt), "the first stream site is exempt");
  const r = rule(`||${exempt}/ads/$document`);
  assert(r === null || !(r.condition.resourceTypes || []).includes("main_frame"), "navigation block on a stream site");
  // Without a host: only from a malware list, and only a long pattern.
  assert(MIN_NAV_GENERIC === 8, "the shortest page pattern without a host");
  assert(rule("/landing/prize-winner.$document") === null, "an ad list cannot block pages by a path alone");
  assert(cond("/landing/prize-winner.$document", { navigation: true }).resourceTypes.includes("main_frame"), "a malware list can");
  assert(rule("/win.$document", { navigation: true }) === null, "but not with a short pattern");
  const mixed = cond("/landing/prize-winner.$document,script");
  assert(mixed && same(mixed.resourceTypes, ["script"]), "from an ad list the page part goes and the rest stays: " + JSON.stringify(mixed));
});

Deno.test("url rules: $popup blocks a new page only for a host the lists block whole, or from a malware list", () => {
  assert(cond("||popads.example/go/$popup").resourceTypes.includes("main_frame"), "whole-blocked host");
  assert(rule("||news.example/out/$popup") === null, "a host the lists do not block whole");
  assert(cond("||news.example/out/$popup", { navigation: true }).resourceTypes.includes("main_frame"), "malware list");
  assert(rule("/ads?$popup") === null && rule(".com/ads?$popup") === null, "a generic $popup filter from an ad list gives nothing");
  const both = cond("||news.example/out/$popup,script");
  assert(both && same(both.resourceTypes, ["script"]), "the other types of the line stay: " + JSON.stringify(both));
});

Deno.test("url rules: an exception without a host and without pages is narrowed, never widened", () => {
  // The file of an anti-adblock check: for the page's own site only.
  const bait = cond("@@/wp-content/plugins/detector/assets/js/prebid-ads.js");
  assert(bait.domainType === "firstParty" && bait.urlFilter === "/wp-content/plugins/detector/assets/js/prebid-ads.js", JSON.stringify(bait));
  assert(cond("@@/js/advert.js$script,~third-party").domainType === "firstParty", "already first-party");
  assert(rule("@@/js/advert.js$third-party") === null, "a third-party exception for every host is dropped");
  // The text starts with a host name: anchored to that host.
  assert(cond("@@adhost.example/ads/preferences/").urlFilter === "||adhost.example/ads/preferences/", "host at the start");
  assert(cond("@@://www.adhost.example/ads.js|").urlFilter === "||www.adhost.example/ads.js|", "scheme separator at the start");
  assert(cond("@@.adhost.example/abvs.php?a=").urlFilter === "||adhost.example/abvs.php?a=", "dot at the start");
  assert(!("domainType" in cond("@@adhost.example/ads/preferences/")), "an anchored exception keeps its party");
  // A file name is not a host name.
  assert(cond("@@/ads.js/loader").domainType === "firstParty", "path stays a path");
  // With named pages nothing changes.
  const scoped = cond("@@/js/advert.js$domain=page.example");
  assert(!("domainType" in scoped) && same(scoped.initiatorDomains, ["page.example"]), JSON.stringify(scoped));
  // A block is never touched by this.
  assert(!("domainType" in cond("/wp-content/plugins/detector/assets/js/prebid-ads.js")), "blocks stay");
});

Deno.test("url rules: a list of the list tier keeps its ||host^ lines for that tier", () => {
  const text = ["||adhost.example^", "||scoped.example^$script", "@@||adhost.example^", "@@||adhost.example^$script,domain=page.example", "||site.example/ads/", "@@||site.example/ads/ok.js"].join("\n");
  const tier = build([{ name: "easylist", text, tier: true }]);
  assert(same(tier.rules.map((r) => r.condition.urlFilter), ["||site.example/ads/", "||adhost.example^", "||site.example/ads/ok.js"]), JSON.stringify(tier.rules.map((r) => r.action.type + " " + r.condition.urlFilter)));
  assert(tier.rules[1].action.type === "allow" && same(tier.rules[1].condition.initiatorDomains, ["page.example"]), "the exception with options is a URL rule");
  // A list outside the tier gives all of its lines.
  const other = build([{ name: "extra", text: "||other.example^$script\n@@||other.example^" }]);
  assert(other.rules.length === 2, JSON.stringify(other.rules));
});

Deno.test("url rules: blocks come first, a covered block is left out, and equal rules are one rule", () => {
  const { rules, stats } = build([
    { name: "a", text: "@@||site.example/ok.js\n||adhost.example/banner/\n||site.example/ads/\n||site.example/ads/" },
    { name: "b", text: "||site.example/ads/\n/adframe.$domain=one.example\n/adframe.$domain=two.example\n||sub.adhost.example/x$document" },
  ]);
  assert(same(rules.map((r) => r.action.type), ["block", "block", "block", "allow"]), "blocks before allows: " + JSON.stringify(rules.map((r) => r.action.type)));
  assert(!rules.some((r) => r.condition.urlFilter === "||adhost.example/banner/") && stats.a.covered === 1, "a block under a whole-domain block adds nothing");
  assert(rules.some((r) => r.condition.urlFilter === "||sub.adhost.example/x" && r.condition.resourceTypes.includes("main_frame")), "but its page block stays: the domain block does not open-block");
  assert(rules.filter((r) => r.condition.urlFilter === "||site.example/ads/").length === 1 && stats.a.duplicate === 1 && stats.b.duplicate === 1, "duplicates: " + JSON.stringify(stats));
  const merged = rules.find((r) => r.condition.urlFilter === "/adframe.");
  assert(same(merged.condition.initiatorDomains, ["one.example", "two.example"]), "filters that differ only in their pages share a rule");
});

Deno.test("url rules: $badfilter cancels the same filter in every list", () => {
  const { rules, stats } = build([
    { name: "a", text: "||site.example/ads/$script\n||site.example/keep/" },
    { name: "b", text: "||site.example/ads/$script,badfilter" },
  ]);
  assert(same(rules.map((r) => r.condition.urlFilter), ["||site.example/keep/"]) && stats.a.cancelled === 1, JSON.stringify(stats));
});

Deno.test("url rules: per-initiator $badfilter strips only the named initiator", () => {
  const { rules, stats } = build([
    { name: "a", text: "||site.example/ad.js$script,domain=a.example|b.example\n||site.example/gone.js$script,domain=only.example" },
    { name: "b", text: "||site.example/ad.js$script,domain=a.example,badfilter\n||site.example/gone.js$script,domain=only.example,badfilter" },
  ]);
  assert(rules.length === 1 && rules[0].condition.urlFilter === "||site.example/ad.js", JSON.stringify(rules));
  assert(same(rules[0].condition.initiatorDomains, ["b.example"]), "b.example stays intact: " + JSON.stringify(rules[0].condition));
  assert(stats.a.cancelled === 1, "fully stripped rule counted as cancelled: " + JSON.stringify(stats));
});

Deno.test("url rules: the modes of a source and the dropped section", () => {
  const text = "||site.example/ads/\n@@||adhost.example/ok.js\n@@||scoped.example/ok.js$script\n@@||unblocked.example/ok.js";
  const ex = build([{ name: "l", text, rules: "exceptions" }]);
  assert(ex.rules.length === 3 && ex.rules.every((r) => r.action.type === "allow"), "exceptions only");
  const bl = build([{ name: "l", text, rules: "blocked-exceptions" }]);
  assert(same(bl.rules.map((r) => r.condition.urlFilter), ["||adhost.example/ok.js", "||scoped.example/ok.js"]), "only exceptions for hosts with a packed block: " + JSON.stringify(bl.rules));
  let threw = false;
  try { build([{ name: "l", text, rules: "some" }]); } catch { threw = true; }
  assert(threw, "an unknown mode stops the build");
  const drop = build([{ name: "l", text: "! Title: x\n||one.example/a/\n! skipped part\n||two.example/a/\n! next part\n||three.example/a/", dropSection: /^!\s*skipped part/i }]);
  assert(same(drop.rules.map((r) => r.condition.urlFilter), ["||one.example/a/", "||three.example/a/"]), "a dropped section ends at the next comment line");
});

Deno.test("url rules: $important block rules get priority 2 and defeat @@ exceptions while losing to Allow this site and cancelling via $badfilter", () => {
  const imp = rule("||site.example/ads.js$script,important");
  assert(imp && imp.priority === 2 && imp.action.type === "block", "important block gets priority 2: " + JSON.stringify(imp));
  const exc = rule("@@||site.example/ads.js$script,important");
  assert(exc && exc.priority === 1 && exc.action.type === "allow", "exception ignores $important and stays priority 1: " + JSON.stringify(exc));
  // Even under a whole-domain block (adhost.example), $important URL block must survive so it beats priority-1 @@ allows.
  const built = build([
    { name: "a", text: "||site.example/ads.js$script,important\n||adhost.example/ads.js$script,important\n||cancel.example/ad.js$script,important" },
    { name: "b", text: "@@||site.example/ads.js$script\n@@||adhost.example/ads.js$script\n||cancel.example/ad.js$script,badfilter" },
  ]);
  assert(built.rules.some((r) => r.condition.urlFilter === "||adhost.example/ads.js" && r.priority === 2), "important rule under whole-domain block kept");
  assert(!built.rules.some((r) => r.condition.urlFilter === "||cancel.example/ad.js"), "$badfilter cancels $important rule");
  const req = (rules, url, initiator = "news.example") => evaluate(rules, { url, type: "script", method: "get", initiator, frames: [initiator] }).action;
  assert(req(built.rules, "https://site.example/ads.js") === "block", "$important beats @@ exception");
  assert(req(built.rules, "https://adhost.example/ads.js") === "block", "$important under whole-domain block beats @@ exception");
  const withAllowSite = built.rules.concat([{ id: 900001, priority: 10000, action: { type: "allowAllRequests" }, condition: { requestDomains: ["news.example"], resourceTypes: ["main_frame", "sub_frame"] } }]);
  assert(req(withAllowSite, "https://site.example/ads.js", "news.example") === "allow", "Allow this site (priority 10000) still overrides $important");
  assert(U.isPackedUrlRule({ id: 5000, ...imp }, new Set()), "isPackedUrlRule treats priority-2 URL block as a packed URL rule");
  // Priority-2 $important strips overlapping initiators from a priority-1 rule with the same urlFilter and subset types.
  const overlap = build([
    { name: "a", text: "||hl.example^$script,xmlhttprequest,domain=a.test|b.test,important\n||hl.example^$script,domain=a.test|c.test\n||hl.example^$script,domain=b.test" },
  ]);
  const p1 = overlap.rules.filter((r) => r.priority === 1);
  assert(p1.length === 1 && same(p1[0].condition.initiatorDomains, ["c.test"]), "prio-2 strips covered initiators from prio-1: " + JSON.stringify(overlap.rules));
});

Deno.test("url rules: ruleProblem refuses each field form Chrome or the merger refuses", () => {
  const ok = { priority: 1, action: { type: "block" }, condition: { urlFilter: "||a.example/x" } };
  assert(ruleProblem(ok) === null, "a good rule");
  assert(ruleProblem({ ...ok, priority: 2 }) === null, "priority-2 $important block rule");
  const bad = [
    { ...ok, priority: 3 },
    { priority: 2, action: { type: "allow" }, condition: { urlFilter: "||a.example/x" } },
    { ...ok, action: { type: "redirect" } },
    { ...ok, condition: {} },
    { ...ok, condition: { urlFilter: "" } },
    { ...ok, condition: { urlFilter: "||*.example/x" } },
    { ...ok, condition: { urlFilter: "/bänner" } },
    { ...ok, condition: { urlFilter: "/x", initiatorDomains: [] } },
    { ...ok, condition: { urlFilter: "/x", resourceTypes: ["script"], excludedResourceTypes: ["image"] } },
    { ...ok, condition: { urlFilter: "/x", requestDomains: ["a.example"] } },
    { ...ok, condition: { regexFilter: "x", urlFilter: "/x" } },
    { ...ok, condition: { regexFilter: "" } },
    { ...ok, condition: { regexFilter: "x", resourceTypes: ["main_frame"] } },
  ];
  for (const r of bad) assert(ruleProblem(r) !== null, "accepted: " + JSON.stringify(r));
});

Deno.test("url rules: the converter and the test matcher read a urlFilter the same way", () => {
  for (const f of ["||a.example/x", "|https://a.example/x|", "/ads/*/banner.", "||a.example^", "a.example/x^y"]) {
    for (const u of ["https://a.example/x", "https://b.a.example/x?y", "https://c.example/ads/1/banner.gif", "https://a.example.evil.test/x", "https://a.example/x/y"]) {
      assert(urlFilterToRegExp(f).test(u) === matcherRegExp(f).test(u), f + " on " + u);
    }
  }
});

// ---- the shipped file ----
const urlRules = generalRules.filter((r) => r.id >= mergeMeta.url_rule_id_start && r.id < mergeMeta.extra_tracker_rule_id);
const filterHost = (f) => ((/^\|\|([a-z0-9.-]+)/i.exec(f || "") || [])[1] || "").toLowerCase();

Deno.test("shipped url rules: every rule passes the field check and the budget of the source table", () => {
  assert(urlRules.length > 10000, "the URL rules are in the packed file: " + urlRules.length);
  for (const r of urlRules) assert(ruleProblem({ priority: r.priority, action: r.action, condition: r.condition }) === null, `rule ${r.id}: ${ruleProblem(r)}`);
  assert(urlRules.length <= table.budget_rules && meta.url_rules.bytes <= table.budget_bytes, `over the budget: ${urlRules.length} rules, ${meta.url_rules.bytes} bytes`);
  const firstAllow = urlRules.findIndex((r) => r.action.type === "allow");
  assert(firstAllow > 0 && urlRules.slice(firstAllow).every((r) => r.action.type === "allow"), "blocks first, then allows");
  assert(same(Object.keys(meta.url_rules.lists), table.lists.map((l) => l.name)), "meta.json names the lists of the source table");
});

Deno.test("shipped url rules: no block names a never-block, stream or captcha host", () => {
  const stream = F.STREAM_SITES;
  for (const r of urlRules) {
    if (r.action.type !== "block") continue;
    const h = filterHost(r.condition.urlFilter);
    if (!h) continue;
    // A file of its own on a shared code-library host may be blocked (the test below).
    if (isSharedHost(h) && namesOwnPath(r.condition.urlFilter, h)) continue;
    assert(!U.isNeverBlock(h), `rule ${r.id} blocks on the never-block host ${h}`);
    assert(!stream.some((s) => h === s || h.endsWith("." + s)), `rule ${r.id} blocks on the stream host ${h}`);
  }
});

// The essential hosts (0.3.29) name two code-library hosts where anyone can
// publish a file (jsDelivr, unpkg). The guard is against a line that blocks
// the host: an ad script there, named by its path, stays blockable. Without
// this the next list pack would drop the shipped blocks of such scripts.
Deno.test("url rules: on a shared code-library host a named file is blocked, the host and its folders are not; other essential hosts take no block", () => {
  assert(SHARED.includes("cdn.jsdelivr.net") && SHARED.includes("unpkg.com"), "the shared hosts: " + SHARED.join());
  const r = rule("||cdn.jsdelivr.net/npm/prebid-universal-creative@latest/dist/creative.js$script");
  assert(r && r.action.type === "block" && r.condition.urlFilter.includes("prebid-universal-creative"), "a named file: " + JSON.stringify(r));
  assert(rule("||unpkg.com/videojs-vast-vpaid@") !== null, "a named package on unpkg");
  for (const wide of ["||cdn.jsdelivr.net/npm/", "||cdn.jsdelivr.net/gh/*", "||cdn.jsdelivr.net/", "||unpkg.com/*.js", "||cdn.jsdelivr.net^*ads"]) {
    assert(rule(wide) === null, "too wide for a shared host: " + wide);
  }
  for (const pay of ["||js.stripe.com/v3/fingerprinted/js/checkout-app.js", "||www.paypal.com/sdk/js-loader-file", "||accounts.google.com/gsi/client-library"]) {
    assert(rule(pay) === null, "an essential host that is not shared takes no block: " + pay);
  }
  assert(namesOwnPath("||cdn.jsdelivr.net/gh/cnmseo/LookMother", "cdn.jsdelivr.net") === true, "names a path");
  assert(namesOwnPath("||cdn.jsdelivr.net/gh/", "cdn.jsdelivr.net") === false, "a folder only");
  assert(namesOwnPath("||cdn.jsdelivr.net", "cdn.jsdelivr.net") === false, "the host only");
});

Deno.test("shipped url rules: a block without a host that is wide enough for any address leaves the never-block hosts out", () => {
  const probes = U.NEVER_BLOCK_SUFFIXES.concat(globalThis.GeckoNeverBlockCaptcha.SUFFIXES).flatMap((h) => [`https://${h}/`, `https://www.${h}/a/b.js?c=d`]);
  let wide = 0;
  for (const r of urlRules) {
    const c = r.condition;
    if (r.action.type !== "block" || filterHost(c.urlFilter)) continue;
    const re = c.regexFilter ? new RegExp(c.regexFilter, "i") : c.urlFilter ? matcherRegExp(c.urlFilter) : null;
    const hit = probes.find((u) => (!re || re.test(u)) && !(c.excludedRequestDomains || []).some((d) => new URL(u).hostname === d || new URL(u).hostname.endsWith("." + d)));
    assert(!hit, `rule ${r.id} (${c.urlFilter || c.regexFilter || "no pattern"}) can block ${hit}`);
    if ((c.excludedRequestDomains || []).includes("hcaptcha.com")) wide++;
  }
  assert(wide > 0, "the pack has wide page-scoped blocks, and each leaves the never-block hosts out");
});

Deno.test("shipped url rules: no exception allows its text on every host of every page", () => {
  for (const r of urlRules) {
    const c = r.condition;
    if (r.action.type !== "allow" || filterHost(c.urlFilter) || (c.initiatorDomains || []).length) continue;
    if ((c.urlFilter || "").startsWith("|")) continue; // anchored at the start of the address
    assert(c.domainType === "firstParty", `allow rule ${r.id} (${c.urlFilter}) names no host and no page and is not first-party`);
  }
});

Deno.test("shipped url rules: sample list filters block, their exceptions allow, and plain site addresses stay open", () => {
  const ask = (url, type, initiator) => evaluate(generalRules, { url, type, method: "get", initiator }).action;
  // Generic EasyList path filters, on a site no list names.
  assert(ask("https://news.example/adserver/www/delivery/ajs.php?zoneid=1", "script", "news.example") === "block", "ad server path");
  // The same site's own pages and files.
  for (const [u, t] of [["https://news.example/", "main_frame"], ["https://news.example/assets/js/main.js", "script"], ["https://news.example/images/header.jpg", "image"], ["https://news.example/api/v1/articles", "xmlhttprequest"], ["https://news.example/checkout/cart", "main_frame"]]) {
    assert(ask(u, t, t === "main_frame" ? null : "news.example") !== "block", "blocked: " + u);
  }
});

Deno.test("url rules at run time: the packed URL rules are list rules and are not copied into dynamic rules", () => {
  const extra = new Set([mergeMeta.extra_tracker_rule_id]);
  assert(urlRules.every((r) => U.isPackedUrlRule(r, extra)), "each URL rule is read as one");
  const others = generalRules.filter((r) => !(r.id >= mergeMeta.url_rule_id_start && r.id < mergeMeta.extra_tracker_rule_id));
  assert(!others.some((r) => U.isPackedUrlRule(r, extra)), "no other packed rule is read as a URL rule");
  const kept = U.keptBundledRules(generalRules, [mergeMeta.extra_tracker_rule_id]);
  assert(kept.length === mergeMeta.allow_rules + mergeMeta.youtube_ad_block_rules + 1, "kept: the stream allows, the YouTube ad rule and the extra tracker rule; got " + kept.length);
  assert(!kept.some((r) => r.priority === 1 && r.action.type === "allow"), "no list exception is copied");
});

// ---- the merger ----
async function runPython(script) {
  const root = new URL("..", import.meta.url);
  const bins = Deno.build.os === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"], ["python"]];
  let out = null;
  const tried = [];
  for (const [bin, ...pre] of bins) {
    try {
      const res = await new Deno.Command(bin, { args: [...pre, "-c", script], cwd: root, env: { PYTHONDONTWRITEBYTECODE: "1" } }).output();
      if (res.code === 9009 || /Python was not found|Microsoft Store/.test(new TextDecoder().decode(res.stderr))) { tried.push(bin + ": Store alias"); continue; }
      out = res;
      break;
    } catch (err) {
      tried.push(bin + ": " + String((err && err.message) || err));
    }
  }
  assert(out, "no usable Python 3 (" + tried.join("; ") + ")");
  assert(out.code === 0, new TextDecoder().decode(out.stderr));
  return new TextDecoder().decode(out.stdout).replace(/\r/g, "").trim();
}

Deno.test("merger: URL rules get the ids after the domain rules, and a rule of another kind stops the merge", async () => {
  const good = [
    { priority: 1, action: { type: "block" }, condition: { urlFilter: "||site.example/ads/", resourceTypes: ["script"] } },
    { priority: 2, action: { type: "block" }, condition: { urlFilter: "||imp.example/ads.js", resourceTypes: ["script"] } },
    { priority: 1, action: { type: "allow" }, condition: { urlFilter: "||site.example/ads/ok.js" } },
    { priority: 1, action: { type: "block" }, condition: { initiatorDomains: ["page.example"], resourceTypes: ["script"] } },
  ];
  const stream = F.STREAM_SITES[0];
  const bad = {
    "priority": { priority: 10000, action: { type: "allow" }, condition: { urlFilter: "||site.example/x" } },
    "allow priority 2": { priority: 2, action: { type: "allow" }, condition: { urlFilter: "||site.example/x" } },
    "block priority 3": { priority: 3, action: { type: "block" }, condition: { urlFilter: "||site.example/x" } },
    "action": { priority: 1, action: { type: "allowAllRequests" }, condition: { urlFilter: "||site.example/x" } },
    "domain rule field": { priority: 1, action: { type: "block" }, condition: { urlFilter: "/x/y/z", requestDomains: ["site.example"] } },
    "regexFilter": { priority: 1, action: { type: "block" }, condition: { regexFilter: "ads", urlFilter: "/ads" } },
    "no pattern and no pages": { priority: 1, action: { type: "block" }, condition: { resourceTypes: ["script"] } },
    "wildcard host": { priority: 1, action: { type: "block" }, condition: { urlFilter: "||*.example/x" } },
    "stream host": { priority: 1, action: { type: "block" }, condition: { urlFilter: `||${stream}/ads/` } },
  };
  const out = JSON.parse(await runPython([
    "import importlib.util, json, sys",
    "from pathlib import Path",
    "sys.argv = ['merge-dnr-rules.py']",
    "spec = importlib.util.spec_from_file_location('mdr', Path('scripts/merge-dnr-rules.py'))",
    "mod = importlib.util.module_from_spec(spec)",
    "spec.loader.exec_module(mod)",
    `good = json.loads(${JSON.stringify(JSON.stringify(good))})`,
    `bad = json.loads(${JSON.stringify(JSON.stringify(bad))})`,
    "res = {'good': mod.number_url_rules(good, 500), 'bad': {}, 'priority': mod.BLOCK_PRIORITY}",
    "for name, rule in bad.items():",
    "    try:",
    "        mod.number_url_rules([good[0], rule], 500)",
    "        res['bad'][name] = 'accepted'",
    "    except ValueError as e:",
    "        res['bad'][name] = 'refused'",
    "print(json.dumps(res))",
  ].join("\n")));
  assert(same(out.good.map((r) => r.id), [500, 501, 502, 503]) && same(out.good.map((r) => r.priority), [1, 2, 1, 1]) && out.priority === 1, JSON.stringify(out.good));
  assert(same(out.good.map((r) => r.condition), good.map((r) => r.condition)), "the conditions are kept as given");
  for (const name of Object.keys(bad)) assert(out.bad[name] === "refused", name + ": " + out.bad[name]);
});

Deno.test("merger: the stream allows, the YouTube ad rule and the extra tracker rule keep their place around the URL rules", () => {
  const ids = generalRules.map((r) => r.id);
  assert(ids.every((id, i) => i === 0 || id > ids[i - 1]), "ids rise through the file");
  assert(mergeMeta.url_rule_id_start > mergeMeta.block_id_start && mergeMeta.extra_tracker_rule_id === mergeMeta.url_rule_id_start + mergeMeta.url_rules, "URL rules sit between the domain rules and the extra tracker rule");
  const high = generalRules.filter((r) => r.priority >= mergeMeta.exclusion_priority);
  assert(high.length >= mergeMeta.allow_rules && high.every((r) => r.id < mergeMeta.block_id_start), "the stream allows keep the first ids and their priority");
  assert(generalRules.filter((r) => r.priority > 2).every((r) => r.id < mergeMeta.block_id_start), "every rule from the block ids on has a list priority");
});

// ---- EasyPrivacy's address rules (2026-12-25) ----
Deno.test("url rules: leave_out drops the block filters of that list whose address matches, and keeps its exceptions and every other list", () => {
  const text = "/pixel/track.\n/OtAutoBlock.js\n||shop.example/px/abc/init.js\n@@||shop.example/consent.js$script";
  const pack = (leaveOut) => build([
    { name: "easyprivacy", text, tier: true, leaveOut },
    { name: "easylist", text: "/consent-ads/x.", tier: true },
  ]);
  assert(pack(null).rules.length === 5, "control: every filter converts: " + JSON.stringify(pack(null)));
  const { rules, stats } = pack(/consent|otautoblock|\/px\//i);
  assert(same(rules.map((r) => r.condition.urlFilter), ["/pixel/track.", "/consent-ads/x.", "||shop.example/consent.js"]), JSON.stringify(rules));
  assert(stats.easyprivacy.left_out === 2 && stats.easylist.left_out === 0, JSON.stringify(stats));
});

Deno.test("shipped url rules: trackers by address are blocked; cookie notices, bot checks, log-ins and players keep their files", () => {
  const block = (url, type, initiator) => evaluate(generalRules, { url, type, method: "get", initiator }).action === "block";
  for (const [url, type] of [
    ["https://www.facebook.com/tr/?id=1&ev=PageView", "image"],
    ["https://www.google.com/ccm/collect?en=page_view", "xmlhttprequest"],
    ["https://t.co/1/i/adsct?bci=4", "image"],
    ["https://www.redditstatic.com/ads/pixel.js", "script"],
    ["https://s.pinimg.com/ct/core.js", "script"],
  ]) assert(block(url, type, "news.example"), "a tracker passes: " + url);
  for (const [url, type, site] of [
    ["https://news.example/OtAutoBlock.js", "script", "news.example"],
    ["https://cdn.news.example/Quantcast/cmp_v2.js", "script", "news.example"],
    ["https://delivery.consentmanager.net/delivery/info/?id=1", "xmlhttprequest", "news.example"],
    ["https://www.walmart.ca/px/PXnp9B16Cq/init.js", "script", "www.walmart.ca"],
    ["https://www.priceline.com/9aTjSd0n/init.js", "script", "www.priceline.com"],
    ["https://news.example/akam/13/5a1b2c", "script", "news.example"],
    ["https://news.example/js/fingerprint2.min.js", "script", "news.example"],
    ["https://embed.reddit.com/svc/shreddit/graphql", "xmlhttprequest", "embed.reddit.com"],
  ]) assert(!block(url, type, site), "a file that the page needs is blocked: " + url);
});

// ---- Two forms that no tier could read (2026-12-25) ----
Deno.test("url rules: `||host^` with only pages to leave alone becomes a URL rule, because the list tier drops it", () => {
  const { rules } = build([{ name: "easyprivacy", tier: true, text: [
    "||tags.example^$third-party,domain=~owner.example|~shop.example",
    "||read-by-tier.example^$third-party",
    "||one-page.example^$domain=a.example",
    "||gone.example^$third-party,domain=~owner.example",
    "||gone.example^$third-party,domain=~owner.example,badfilter",
    "@@||tags.example/launch-$script",
  ].join("\n") }]);
  assert(same(rules.map((r) => [r.action.type, r.condition]), [
    ["block", { urlFilter: "||tags.example^", domainType: "thirdParty", excludedInitiatorDomains: ["owner.example", "shop.example"] }],
    ["allow", { urlFilter: "||tags.example/launch-", resourceTypes: ["script"] }],
  ]), JSON.stringify(rules));
});

Deno.test("url rules: `*$ping,third-party` blocks pings to other sites; no wider form without an address does", () => {
  const { rules } = build([{ name: "easyprivacy", tier: true, text: "*$ping,third-party\n*$ping\n*$script,third-party\n*$ping,image,third-party\n@@*$ping,third-party" }]);
  assert(rules.length === 1 && ruleProblem(rules[0]) === null, JSON.stringify(rules));
  const c = rules[0].condition;
  assert(same(c.resourceTypes, ["ping"]) && c.domainType === "thirdParty" && !("urlFilter" in c), JSON.stringify(c));
  assert(c.excludedRequestDomains.includes("youtube.com") && c.excludedRequestDomains.includes("hcaptcha.com"), "the never-block hosts stay out");
  assert(ruleProblem({ priority: 1, action: { type: "block" }, condition: { resourceTypes: ["ping"] } }) !== null, "not for the page's own pings");
  assert(ruleProblem({ priority: 1, action: { type: "allow" }, condition: { resourceTypes: ["ping"], domainType: "thirdParty" } }) !== null, "not as an exception");
});

Deno.test("shipped url rules: both forms are in the package, with their exceptions", () => {
  const ask = (url, type, initiator) => evaluate(generalRules, { url, type, method: "get", initiator }).action;
  assert(ask("https://assets.adobedtm.com/abc/track.js", "script", "news.example") === "block", "a tag manager on another site");
  assert(ask("https://assets.adobedtm.com/abc/track.js", "script", "www.adobe.com") !== "block", "its owner's site");
  assert(ask("https://assets.adobedtm.com/launch-abc.min.js", "script", "news.example") !== "block", "the exception of the list");
  assert(ask("https://collect.stats-host.example/b", "ping", "news.example") === "block", "a ping to another site");
  assert(ask("https://news.example/b", "ping", "news.example") !== "block", "a site's own ping");
});

// ---- regular expressions (`/.../` patterns) ----
const RE_DE = "/^https:\\/\\/[0-9a-z]{6,12}\\.de(?:\\/[a-z]{2,10}){1,3}$/$script,xhr,3p,match-case";
const RE_AD = "/^https:\\/\\/[0-9a-z]{6,12}\\.de\\/[0-9]{5}\\/[a-z]{2,10}$/$script,xhr,3p,match-case";
Deno.test("url rules: a regular expression becomes a rule only on named pages, or when it is narrow", () => {
  const c = cond(RE_AD);
  assert(c && c.regexFilter === "^https:\\/\\/[0-9a-z]{6,12}\\.de\\/[0-9]{5}\\/[a-z]{2,10}$" && !("urlFilter" in c) && c.isUrlFilterCaseSensitive === true && c.domainType === "thirdParty", JSON.stringify(c));
  assert(ruleProblem(rule(RE_AD)) === null && ["hcaptcha.com", "gstatic.com", "twitch.tv"].every((h) => c.excludedRequestDomains.includes(h)), "it leaves the never-block hosts out");
  const named = cond("/\\/[a-z]{5}\\.js/$script,domain=page.example");
  assert(named && named.regexFilter && same(named.initiatorDomains, ["page.example"]), "named pages");
  for (const l of [
    RE_DE, RE_DE.replace(".de", ".in"), // a shop's own https://myshop.de/api/cart
    "/\\/[a-z]{5}\\.js$/$script,3p", // not from the start of the address
    "/^https:\\/\\/[a-z]{5}\\.example\\//$script,3p", // open end, any case
    "/^https:\\/\\/cdn\\.[a-z]{5}\\.example\\/app\\.js$/$script,3p,match-case", // anybody's file name
    "/^https:\\/\\/[a-z]{5}\\.example\\/[a-z]x$/$script", // also the page's own files
    "/^https:\\/\\/[a-z]{5}\\.example\\/[a-z]x$/$3p", // every type
    "/^https:\\/\\/[a-z]{5}\\.example\\/x$/$document", "/^https:\\/\\/[a-z]{5}\\.example\\/x$/$popup",
    "@@/^https:\\/\\/[a-z]{5}\\.example\\/x$/$script,3p,match-case", // an exception for every page
    "/^https:\\/\\/[a-z]{3,}\\.[a-z]{7,}\\.[a-z]{2,4}\\/.{12,}/$script,3p,domain=page.example", // nearly any script
    "/(?=x)y[a-z]/$script,domain=page.example", "/(a)\\1/$script,domain=page.example", "/a{1200}b/$script,domain=page.example", "/a(b/$script,domain=page.example",
  ]) assert(rule(l) === null, "kept: " + l);
  assert(toRule(parseLine(RE_AD), Object.assign({}, env, { regexRefused: () => true }), {}) === null, "refused by Chrome");
  assert(toRule(parseLine(RE_AD), env, { leaveOut: true }) === null, "a list with rules that are left out gives none for every page");
});

Deno.test("url rules: an exception with a wildcard in its host is kept when it is about named pages or a path of its own", () => {
  for (const [line, filter] of [
    ["@@||kilimall.com*/js/sensorsdata.min.js$script,domain=kilimall.co.ke", "||kilimall.com*/js/sensorsdata.min.js"],
    ["@@||gtm.idealo.*/gtm.js?$domain=idealo.at|idealo.de", "||gtm.idealo.*/gtm.js?"],
    ["@@||media.foundit.*/theme/userTracking.js$script,~third-party", "||media.foundit.*/theme/userTracking.js"],
    ["@@||coremetrics.com*/eluminate.js", "||coremetrics.com*/eluminate.js"],
  ]) {
    const r = rule(line);
    assert(r && r.action.type === "allow" && r.condition.urlFilter === filter && ruleProblem(r) === null, line + ": " + JSON.stringify(r));
  }
  const at = (list, url, page) => evaluate(list.map((r, i) => Object.assign({ id: i + 1 }, r)), { url, initiator: new URL(page).hostname, type: "script" });
  const { rules } = build([{ name: "p", text: "/gtm.js\n@@||gtm.idealo.*/gtm.js?$domain=idealo.de" }]);
  const says = (url, page) => JSON.stringify(at(rules, url, page));
  assert(says("https://gtm.idealo.com/gtm.js?id=1", "https://www.idealo.de/") !== says("https://gtm.other.example/gtm.js?id=1", "https://www.idealo.de/"), "it lifts the block there");
  assert(says("https://gtm.idealo.com/gtm.js?id=1", "https://page.example/") === says("https://gtm.other.example/gtm.js?id=1", "https://page.example/"), "and on no other page");
  for (const l of ["||ads.idealo.*/x.js$domain=page.example", "@@||*optout$domain=page.example", "@@||google.*^", "@@||ab.*/x.js", "@@||google.*/chrome/newtab$document", "@@||*.example/advert.js$domain=page.example"]) assert(rule(l) === null, "kept: " + l);
});

Deno.test("url rules: third_party and narrow of the source table make a block smaller, never an exception", () => {
  const { rules } = build([{ name: "p", text: "://matomo.\n/piwik.$image,script,domain=~a.example\n/other.js\n@@/matomo.gif$image", thirdParty: /^:\/\/matomo\.$/, narrow: { "/piwik.": ["/piwik.js", "/piwik.php"] } }]);
  const by = (u) => rules.find((r) => r.condition.urlFilter === u);
  assert(by("://matomo.").condition.domainType === "thirdParty" && !by("/other.js").condition.domainType, "third party only");
  assert(!by("/piwik.") && by("/piwik.js") && same(by("/piwik.php").condition.excludedInitiatorDomains, ["a.example"]) && same(by("/piwik.js").condition.resourceTypes, by("/piwik.php").condition.resourceTypes), "the parts keep the options");
  const back = build([{ name: "p", text: "/piwik.$script,domain=a.example|b.example\n://matomo.$domain=a.example|b.example\n/piwik.$script,domain=b.example,badfilter\n://matomo.$domain=b.example,badfilter", thirdParty: /^:\/\/matomo\.$/, narrow: { "/piwik.": ["/piwik.js"] } }]).rules;
  assert(back.length === 2 && back.every((r) => same(r.condition.initiatorDomains, ["a.example"])), "a page that the list takes back: " + JSON.stringify(back.map((r) => r.condition)));
  let refused = "";
  try { build([{ name: "p", text: "/piwik.", narrow: { "/piwik.": ["/matomo.js"] } }]); } catch (e) { refused = e.message; }
  assert(/narrow/.test(refused), "a part that is not smaller is refused");
});

// The owner of a website opens their own Matomo: its files come from its own host.
Deno.test("packed rules: a site's own Matomo or Piwik works, and their trackers stay blocked", () => {
  const says = (url, page, type) => evaluate(generalRules, { url, initiator: new URL(page).hostname, type }).action;
  const own = "https://matomo.firma.example";
  const none = says("https://www.firma.example/app.css", "https://www.firma.example/", "stylesheet");
  for (const [url, page, type] of [
    [own + "/index.php?module=Proxy&action=getCoreJs", own + "/", "script"], [own + "/index.php?module=Proxy&action=getCss", own + "/", "stylesheet"],
    [own + "/index.php?module=API", own + "/", "xmlhttprequest"], ["https://piwik.firma.example/index.php?module=Proxy&action=getCoreJs", "https://piwik.firma.example/", "script"],
    ["https://www.firma.example/matomo/index.php?module=Proxy&action=getCoreJs", "https://www.firma.example/matomo/", "script"],
    ["https://www.firma.example/piwik/index.php?module=API", "https://www.firma.example/piwik/", "xmlhttprequest"],
  ]) assert(says(url, page, type) === none, "blocked: " + url);
  for (const [url, page, type] of [
    ["https://matomo.stats.example/x", "https://www.firma.example/", "script"], [own + "/matomo.js", "https://www.firma.example/", "script"],
    [own + "/matomo.php?idsite=1", "https://www.firma.example/", "image"], ["https://www.firma.example/piwik/piwik.js", "https://www.firma.example/", "script"],
    ["https://stats.firma.example/piwik.php?idsite=1", "https://www.firma.example/", "image"],
  ]) assert(says(url, page, type) === "block", "not blocked: " + url);
});

Deno.test("packed rules: exceptions of EasyPrivacy with a wildcard host, and no short .de or .in hosts", () => {
  const says = (url, page, type) => evaluate(generalRules, { url, initiator: new URL(page).hostname, type }).action;
  assert(says("https://image.kilimall.com/a/js/sensorsdata.min.js", "https://www.kilimall.co.ke/", "script") !== "block", "kilimall");
  assert(says("https://gtm.idealo.com/gtm.js?id=GTM-X", "https://www.idealo.de/", "script") !== "block", "idealo");
  assert(says("https://gtm.idealo.com/gtm.js?id=GTM-X", "https://page.example/", "script") === "block", "on another page the block stays");
  assert(says("https://meinshop.de/api/cart", "https://www.meinshop.com/", "xmlhttprequest") !== "block" && says("https://partner.in/js/main", "https://page.example/", "script") !== "block", "a shop's own API");
});

Deno.test("url rules: `_` between options says nothing, so the filter is kept", () => {
  assert(same(cond("*$script,3p,denyallow=cdn.example,_,domain=page.example"), cond("*$script,3p,denyallow=cdn.example,domain=page.example")), "the same rule");
});

Deno.test("packed rules: regular expressions stay under Chrome's limit, block no page, and take no long time (Firefox)", async () => {
  const packed = JSON.parse(await Deno.readTextFile(new URL("../src/rules/general-network.json", import.meta.url))).filter((r) => r.condition.regexFilter);
  assert(packed.length > 100 && packed.length <= MAX_REGEX_RULES, "count: " + packed.length);
  const refused = JSON.parse(await Deno.readTextFile(new URL("../scripts/regex-refused.json", import.meta.url))).refused.map((r) => r.regex);
  assert(packed.some((r) => r.condition.regexFilter.includes("id=[12]")), "the Clickadu script pattern");
  const long = ["https://abcdefgh.com/en/" + "ab/".repeat(600) + "?" + "a=b&".repeat(500), "https://abcdefgh.xyz/" + "aB3-".repeat(500) + "!", "https://a.example/" + "a".repeat(2000), "https://" + "a1-".repeat(60) + ".com/x.js"];
  for (const r of packed) {
    const c = r.condition;
    assert(!refused.includes(c.regexFilter) && !(c.resourceTypes || []).includes("main_frame"), "rule " + r.id);
    const re = new RegExp(c.regexFilter, c.isUrlFilterCaseSensitive ? "" : "i");
    const t = performance.now();
    for (const u of long) re.test(u);
    assert(performance.now() - t < 60, `rule ${r.id} is slow (${Math.round(performance.now() - t)} ms): ${c.regexFilter}`);
  }
});
