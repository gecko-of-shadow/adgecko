import "../src/general/filter-options.js";
import "../src/general/never-block-captcha.js";
import source from "../src/general/update.js" with { type: "text" };
import cosSource from "../src/general/cosmetic-parse.js" with { type: "text" };
import bundled from "../src/rules/general-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };
import { evaluate } from "./fixtures/dnr-matcher.js";
const EXTRA_ID = mergeMeta.extra_tracker_rule_id;
function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${source}\nreturn installGeneralAdblockUpdate;`)()(U);
const CP = new Function("self", `${cosSource}\nreturn self.GeneralCosmeticParse;`)({});

Deno.test("parser keeps domain rules and skips exceptions, cosmetics, scoped and junk", () => {
  const text = ["[Adblock Plus 2.0]", "! Expires: 4 days", "||ads.example.com^", "||track.example.net^$third-party",
    "||scoped.example.org^$domain=foo.com", "@@||ok.example.com^", "example.com##.ad", "/banner/*",
    "0.0.0.0 hosts.example.io", "127.0.0.1 localhost", "bare.example.co", "||bad*.example.com^", ""].join("\n");
  const d = U.parseList(text);
  // H-2: "$third-party" is kept as a third-party-only rule, not a whole-domain block.
  assert(JSON.stringify(d) === JSON.stringify(["ads.example.com", "hosts.example.io", "bare.example.co"]), JSON.stringify(d));
  // Wave 2: "$domain=foo.com" is an initiator-scoped rule now (never a whole-domain block).
  assert(JSON.stringify(U.parseEntries(text).scoped) === JSON.stringify([["track.example.net", "p=thirdParty|t=|x="], ["scoped.example.org", "p=|t=|x=|i=foo.com"]]), "third-party and initiator scopes kept");
  assert(U.parseExpires(text) === 4 * 86400000, "4 days");
  assert(U.parseExpires("! Expires: 1 hours") === U.MIN_INTERVAL_MS, "floored to 12h");
  assert(U.parseExpires("no header") === 86400000, "default 1 day");
});

// Review 2026-11-16 WP-09 item 6: update.js localAddress rejects the CGNAT
// range 100.64.0.0/10 (100.64.0.0 - 100.127.255.255). The addresses just
// outside the range are kept.
Deno.test("parser rejects CGNAT (100.64.0.0/10) IP literals and keeps the addresses next to the range", () => {
  const rejected = ["0.0.0.0 100.64.0.1", "||100.127.255.255^", "||100.64.1.1^", "100.100.100.100"];
  for (const line of rejected) {
    assert(U.parseList(line).length === 0, "CGNAT kept: " + line + " -> " + JSON.stringify(U.parseList(line)));
  }
  const kept = ["100.63.255.255", "100.128.0.1"]; // privacy-check: allow (CGNAT boundary test addresses)
  const text = ["0.0.0.0 " + kept[0], "||" + kept[1] + "^"].join("\n");
  assert(JSON.stringify(U.parseList(text)) === JSON.stringify(kept), "boundary addresses: " + JSON.stringify(U.parseList(text)));
});

Deno.test("merge drops stream domains and dupes; few rules with many domains", () => {
  const merged = U.mergeDomains({ peter_lowe: ["a.com", "googlevideo.com", "r1.googlevideo.com"], easylist: ["a.com", "b.com", "x.twitch.tv"] });
  assert(JSON.stringify(merged) === '["a.com","b.com"]', JSON.stringify(merged));
  const N = U.DOMAINS_PER_RULE;
  const rules = U.buildListRules(Array.from({ length: 2 * N + 1 }, (_, i) => "d" + i + ".com"));
  assert(rules.length === 3 && rules[0].condition.requestDomains.length === N && rules[0].id === U.LIST_RULE_ID_BASE, "chunking");
  // Chrome looks at every rule without a URL pattern for each request: a real
  // set (162,000 hosts) must stay a few dozen rules, not two thousand.
  assert(Math.ceil(162000 / N) <= 50, "domains per rule " + N);
  const kept = U.keptBundledRules(bundled, [EXTRA_ID]);
  assert(kept.length === 5 && kept.every((r) => r.id >= U.KEPT_RULE_ID_BASE && r.id < U.ALLOW_RULE_ID_BASE), "allows + extra tracker + priority blocks kept");
  // The YouTube doubleclick block outranks the YouTube allowAllRequests; losing it on refresh lets ads load.
  const dc = kept.find((r) => r.action.type === "block" && r.condition.requestDomains?.includes("doubleclick.net"));
  assert(dc && dc.priority === 2000001 && dc.condition.initiatorDomains.includes("youtube.com"), "doubleclick-on-YouTube block kept");
});

function fakeDeps({ responses, enabled = true, failUpdate = false }) {
  const state = {}; let dynamic = []; const calls = []; let staticOn = true; const cosmetic = []; const data = {};
  const deps = {
    calls, cosmetic, data, get staticOn() { return staticOn; }, get dynamic() { return dynamic; }, t: 1e12,
    fetch: async (url, init) => { calls.push({ url, headers: init.headers, redirect: init.redirect }); const r = responses(url, init); if (r instanceof Error) throw r; return r; },
    now: () => deps.t,
    getState: async () => structuredClone(state),
    setState: async (p) => Object.assign(state, structuredClone(p)),
    getListData: async (names) => Object.fromEntries(names.filter((n) => data[n]).map((n) => [n, structuredClone(data[n])])),
    setListData: async (name, payload) => { data[name] = structuredClone(payload); },
    removeListData: async (names) => { for (const n of names) delete data[n]; },
    getDynamicRules: async () => dynamic.slice(),
    updateDynamicRules: async ({ removeRuleIds, addRules }) => {
      if (failUpdate && addRules.length) throw new Error("quota");
      dynamic = dynamic.filter((r) => !removeRuleIds.includes(r.id)).concat(addRules);
    },
    setStaticEnabled: async (on) => { staticOn = on; },
    loadBundled: async () => ({ rules: bundled, extraIds: [EXTRA_ID] }),
    enabled: () => enabled,
    cosmeticParse: CP,
    writeCosmetic: async (data) => { cosmetic.push(data); },
  };
  return deps;
}
const OWN_URL = U.SOURCES.find((s) => s.own).url;
// The live exceptions file holds no blocks: a valid one with no line.
const EXCEPTIONS_URL = U.SOURCES.find((s) => s.exceptions).url;
const NO_EXCEPTIONS = "! Expires: 4 days\n";
const big = (tag, n = 30000) => "! Expires: 4 days\nexample.com##.promo-" + tag + "\n" + Array.from({ length: n }, (_, i) => `||${tag}${i}.example.com^`).join("\n");
const ok = (url) => ({ ok: true, status: 200, headers: new Headers({ ETag: '"e"' }), text: async () => url === EXCEPTIONS_URL ? NO_EXCEPTIONS : big(new URL(url).pathname.replace(/[^a-z0-9]/gi, ""), url === OWN_URL ? 2000 : 30000) });

Deno.test("document rule cache: a smaller payload rebuilds the same rules offline, in the same order", async () => {
  const src = U.SOURCES.find((s) => s.name === "dandelion_antimalware");
  const body = [
    "||lift.example^$all", "@@||lift.example^",
    "||page.example^$document", "||typed.example^$script,domain=news.example",
    "||both.example^$all", "||both.example^$document", "@@||both.example^",
    "||gone.example^$document", "||gone.example^$document,badfilter",
    ...Array.from({ length: 1200 }, (_, i) => "||site" + i + ".example^$all"),
  ].join("\n");
  const d = fakeDeps({ responses: (url) => url === src.url ? new Response(body) : new Error("offline") });
  d.loadBundled = async () => ({ rules: [] });
  assert((await U.refresh(d, { manual: true })).ok && d.data[src.name], "list installed");
  const original = JSON.stringify(d.dynamic);
  const calls = d.calls.length;
  const stored = JSON.stringify(d.data[src.name]).length;
  const full = JSON.stringify(U.parseEntriesFull(body)).length;
  await d.updateDynamicRules({ removeRuleIds: d.dynamic.map((r) => r.id), addRules: [] });
  assert(!d.dynamic.length, "restart without dynamic rules");
  assert((await U.applyEnabled(d, true)).mode === "dynamic", "cache rebuild");
  assert(d.calls.length === calls && JSON.stringify(d.dynamic) === original, "same ordered rules, no download");
  const blocks = (host, type, initiator = null) => evaluate(d.dynamic, {
    url: "https://" + host + ".example/", type, method: "get", initiator,
  }).action === "block";
  assert(blocks("page", "main_frame") && !blocks("page", "script"), "document stays navigation-only");
  assert(!blocks("lift", "main_frame") && blocks("both", "main_frame"), "exception lifts only the implicit page rule");
  assert(!blocks("gone", "main_frame") && blocks("site111", "main_frame"), "canceled vs active page");
  assert(blocks("typed", "script", "news.example") && !blocks("typed", "script", "other.example"), "initiator scope");
  assert(stored <= full * 0.8, "repeated document conditions still occupy the cache: " + stored + " of " + full);
});

Deno.test("first refresh swaps to dynamic rules, writes cosmetics; startup throttled 12h; expiry respected", async () => {
  const d = fakeDeps({ responses: ok });
  const r = await U.refresh(d, {});
  assert(r.ok && r.rules > 0, JSON.stringify(r));
  assert(d.staticOn === true, "packed floor stays on after swap");
  assert(d.dynamic.length < 30000 && d.dynamic.some((x) => x.id >= U.KEPT_RULE_ID_BASE), "under limit, allows kept");
  assert(d.cosmetic.length === 1 && d.cosmetic[0].sites["example.com"].length === 2, "cosmetic from easylist+easyprivacy (AdGuard Base: network rules only)");
  d.t += 60 * 60 * 1000;
  assert((await U.refresh(d, {})).reason === "throttled", "startup throttled");
  const n = d.calls.length;
  d.t += 12 * 60 * 60 * 1000;
  await U.refresh(d, {});
  assert(d.calls.length === n, "lists not expired (4 days) are not refetched");
  await U.refresh(d, { manual: true });
  assert(d.calls.length === n + U.SOURCES.length && d.calls.slice(-U.SOURCES.length).every((c) => c.headers["If-None-Match"]), "manual click sends conditional requests");
});

Deno.test("304 keeps cached domains and cosmetics", async () => {
  const d = fakeDeps({ responses: ok });
  await U.refresh(d, {});
  const before = d.dynamic.length;
  d.fetch = async () => ({ ok: false, status: 304, headers: new Headers() });
  const r = await U.refresh(d, { manual: true });
  assert(r.ok && r.reason === "unchanged" && d.dynamic.length === before && d.staticOn && d.cosmetic.length === 1, JSON.stringify(r));
});

Deno.test("errors fall back to the bundled ruleset silently", async () => {
  for (const [name, d] of [
    ["offline", fakeDeps({ responses: () => new Error("offline") })],
    ["quota", fakeDeps({ responses: ok, failUpdate: true })],
    // Our own list (adgecko_own) is small by design: it is down here, so
    // only the tiny bodies of the other lists are in play.
    ["tiny", fakeDeps({ responses: (url) => (url.includes("/gecko-of-shadow/adgecko/") ? new Error("offline") : { ok: true, status: 200, headers: new Headers(), text: async () => "||a.com^\n" }) })],
    ["429", fakeDeps({ responses: () => ({ ok: false, status: 429, headers: new Headers() }) })],
  ]) {
    const r = await U.refresh(d, {});
    assert(!r.ok && d.staticOn && d.dynamic.filter((x) => x.id < U.ALLOW_RULE_ID_BASE).length === 0, name + " keeps bundle");
  }
});

Deno.test("a failed later refresh keeps a good earlier swap; toggling off/on works", async () => {
  const d = fakeDeps({ responses: ok });
  await U.refresh(d, {});
  const count = d.dynamic.length;
  d.fetch = async () => { throw new Error("offline"); };
  const r = await U.refresh(d, { manual: true });
  assert(d.dynamic.length === count && d.staticOn && Object.keys((await d.getState()).lastErrors).length === U.SOURCES.length, "keeps previous dynamic set, records errors");
  await U.applyEnabled(d, false);
  assert(!d.staticOn && d.dynamic.length === 0, "off removes list rules");
  await U.applyEnabled(d, true);
  assert(d.staticOn && d.dynamic.length === count, "on rebuilds from cache");
});

Deno.test("EasyList failing on the first refresh leaves the hide list alone until both cosmetic lists are in", async () => {
  let easylistDown = true;
  const d = fakeDeps({ responses: (url) => (easylistDown && /easylist\.txt|easylist-downloads|fanboy/.test(url) ? new TypeError("Failed to fetch") : ok(url)) });
  const r = await U.refresh(d, {});
  assert(r.ok && d.staticOn, "network lists still swap " + JSON.stringify(r));
  assert(d.cosmetic.length === 0, "no partial hide list written: " + JSON.stringify(d.cosmetic.map((c) => c.general?.length)));
  easylistDown = false;
  await U.refresh(d, { manual: true });
  assert(d.cosmetic.length === 1 && d.cosmetic[0].sites["example.com"].length === 2, "written once both cosmetic lists parsed (AdGuard Base: network rules only)");
});

Deno.test("one list failing keeps the others and records a readable reason", async () => {
  const d = fakeDeps({ responses: (url) => (url.includes("malware-filter") ? { ok: false, status: 403, headers: new Headers() } : url.includes("pgl.yoyo") ? new TypeError("Failed to fetch") : ok(url)) });
  const r = await U.refresh(d, {});
  const st = await d.getState();
  assert(r.ok && d.staticOn && d.dynamic.length > 0, "partial success swaps " + JSON.stringify(r));
  assert(st.lastErrors.urlhaus_hosts === "malware-filter.gitlab.io: HTTP 403", JSON.stringify(st.lastErrors));
  assert(/pgl\.yoyo\.org: network error/.test(st.lastErrors.peter_lowe), st.lastErrors.peter_lowe);
  const abort = new Error("aborted"); abort.name = "AbortError";
  assert(U.describeError(U.SOURCES[2], abort) === "easylist.to: timeout", "timeout text");
});

Deno.test("offline cache upgrade keeps each distinct host error once and returns the full failure", async () => {
  const reason = (url) => url.includes("easyprivacy") ? new Error("second problem") : new TypeError("Failed to fetch");
  const d = fakeDeps({ responses: reason });
  const lists = {};
  for (const s of U.SOURCES) {
    lists[s.name] = { parser: 7, url: s.url, etag: "old" };
    d.data[s.name] = { parser: 7, domains: ["unused.example"] };
  }
  await d.setState({ lists });
  const result = await U.refresh(d, { manual: true });
  const st = await d.getState();
  assert(!result.ok && d.staticOn && d.calls.length > 10, "offline upgrade must exercise the mirrors");
  const parts = d.calls.map(({ url }) => U.describeError({ url }, reason(url)));
  const distinct = [...new Set(parts)];
  assert(distinct.length < parts.length && distinct.some((s) => s.includes("second problem")), "mixed failures");
  assert(result.reason === parts.join("; "), "the caller still gets every failure");
  assert(st.lastErrors.all === distinct.join("; "), "duplicate reasons still consume fallback quota or a distinct reason was lost");
  assert(!d.calls.some((c) => c.headers["If-None-Match"]), "do not send stale validators");
});

Deno.test("a nearly full old cache leaves space for the offline status before the first download", async () => {
  const d = fakeDeps({ responses: () => new TypeError("Failed to fetch") });
  const lists = {};
  for (const s of U.SOURCES) {
    lists[s.name] = {
      parser: 7, url: s.url, etag: '"' + s.name.padEnd(32, "a") + '"',
      lastModified: "Thu, 01 Jan 1970 00:00:00 GMT", count: 1234,
    };
    d.data[s.name] = { parser: 7, domains: ["old.example"] };
  }
  await d.setState({ lists });
  const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
  // With no extra space, the state and the additional popup error text
  // must fit in the bytes previously occupied by the old state alone.
  const before = bytes(await d.getState());
  const r = await U.refresh(d, { manual: true });
  const st = await d.getState();
  assert(!r.ok && d.staticOn && st.lastErrors.all, "offline failure recorded with packed coverage");
  assert(bytes(st) + bytes(st.lastErrors.all) <= before, "offline errors and popup text cannot fit next to the old metadata");
  for (const s of U.SOURCES) {
    assert(st.lists[s.name].parser === 7 && st.lists[s.name].count === 1234, "old list identity lost");
    assert(d.data[s.name].domains[0] === "old.example", "old payload must stay in place until a new one is accepted");
  }
});

Deno.test("a partial upgrade revalidates the current list only", async () => {
  const [current, old] = U.SOURCES;
  const d = fakeDeps({ responses: (url) => url === current.url ? new Response(null, { status: 304 }) : new TypeError("offline") });
  const lists = {};
  for (const s of [current, old]) {
    const parser = s === current ? U.PARSER_VERSION : 7;
    lists[s.name] = { parser, url: s.url, etag: '"tag"', lastModified: "Thu, 01 Jan 1970 00:00:00 GMT" };
    d.data[s.name] = { parser, domains: ["cached.example"], scoped: [] };
  }
  await d.setState({ lists });
  await U.refresh(d, { manual: true });
  for (const s of [current, old]) {
    const headers = d.calls.find((c) => c.url === s.url).headers;
    assert(headers["If-None-Match"] === (s === current ? '"tag"' : undefined), "wrong validator");
    assert(headers["If-Modified-Since"] === (s === current ? lists[s.name].lastModified : undefined), "wrong date");
  }
  const st = await d.getState();
  assert(st.lists[current.name].etag === '"tag"' && st.lists[current.name].fetchedAt === d.t, "304 did not preserve the current cache");
});

Deno.test("all lists failing keeps the bundle and stores the reasons; manual click bypasses throttle", async () => {
  const d = fakeDeps({ responses: () => new TypeError("Failed to fetch") });
  const r = await U.refresh(d, {});
  const st = await d.getState();
  assert(!r.ok && d.staticOn && /network error/.test(st.lastErrors.all), JSON.stringify(st.lastErrors));
  assert((await U.refresh(d, {})).reason === "throttled", "startup throttled after a failure");
  d.fetch = async (url) => ok(url);
  const m = await U.refresh(d, { manual: true });
  assert(m.ok && d.staticOn && Object.keys((await d.getState()).lastErrors).length === 0, "manual retry succeeds and clears errors");
});

Deno.test("easylist.to failing in Chrome falls through to a mirror; validators stay per URL", async () => {
  const d = fakeDeps({ responses: (url) => (url.includes("easylist.to") ? new TypeError("Failed to fetch") : ok(url)) });
  const r = await U.refresh(d, {});
  const st = await d.getState();
  assert(r.ok && d.staticOn && Object.keys(st.lastErrors).length === 0, JSON.stringify(st.lastErrors));
  assert(st.lists.easylist.url.includes("ublockorigin.github.io") && /easylist\.to: network error \(Failed to fetch\)/.test(st.lastNotes.easylist), JSON.stringify(st.lastNotes));
  d.calls.length = 0;
  await U.refresh(d, { manual: true });
  const el = d.calls.filter((c) => c.url.includes("easylist.txt"));
  assert(!el[0].headers["If-None-Match"] && el[1].headers["If-None-Match"], "etag sent only to the URL that issued it");
});

Deno.test("lists failing everywhere: successes merged with packed copies, no 'too small' rejection", async () => {
  const d = fakeDeps({ responses: (url) => (/easylist|easyprivacy/.test(url) ? new TypeError("Failed to fetch") : ok(url)) });
  const r = await U.refresh(d, {});
  const st = await d.getState();
  const packed = bundled.filter((x) => x.action.type === "block" && x.id !== EXTRA_ID).reduce((n, x) => n + (x.condition.requestDomains || []).length, 0);
  assert(r.ok && d.staticOn && st.domainCount >= packed, "partial swap keeps packed protection " + JSON.stringify(r));
  assert(/easylist\.to: network error \(Failed to fetch\).*ublockorigin\.github\.io/.test(st.lastErrors.easylist), st.lastErrors.easylist);
});

Deno.test("parser skips non-blocking options; merge drops live-video.net", () => {
  const text = [
    "||stats.live-video.net^",
    "||rp.example.com^$removeparam",
    "||pop.example.com^$popup",
    "||both.example.com^$script,popup",
    "||redir.example.com^$redirect=noopjs",
    "||csp.example.com^$csp=script-src 'none'",
    "||lim.example.com^$domain=news.com",
    "||from.example.com^$from=news.com",
    "||ok.example.com^",
  ].join("\n");
  const parsed = U.parseList(text);
  // H-2: "$script,popup" stays a script-only rule instead of a whole-domain block.
  assert(JSON.stringify(parsed) === JSON.stringify(["stats.live-video.net", "ok.example.com"]), JSON.stringify(parsed));
  // Wave 2: $domain= / $from= filters are initiator-scoped rules, not dropped.
  assert(JSON.stringify(U.parseEntries(text).scoped) === JSON.stringify([["both.example.com", "p=|t=script|x="], ["lim.example.com", "p=|t=|x=|i=news.com"], ["from.example.com", "p=|t=|x=|i=news.com"]]), "script and initiator scopes kept");
  const merged = U.mergeDomains({ peter_lowe: parsed });
  assert(JSON.stringify(merged) === JSON.stringify(["ok.example.com"]), JSON.stringify(merged));
  assert(U.isNeverBlock("stats.live-video.net") && U.isNeverBlock("edge.live-video.net"), "live-video family");
  assert(U.isNeverBlock("www.youtubekids.com") && U.isNeverBlock("www.youtube-nocookie.com"), "frame hosts");
  assert(!U.isNeverBlock("not-live-video.net") && !U.isNeverBlock("live-video.net.evil.test"), "lookalikes stay blockable");
  for (const src of U.SOURCES) {
    assert(src.url.startsWith("https://"), src.name);
    // Our own list is small by design (one line is a good copy).
    assert(src.own ? src.minDomains >= 0 : src.minDomains >= 50, src.name + " min");
  }
});

Deno.test("offline, garbage, and empty lists keep the last good copy", async () => {
  const d = fakeDeps({ responses: ok });
  const first = await U.refresh(d, {});
  assert(first.ok && d.staticOn, JSON.stringify(first));
  const before = await d.getState();
  const keep = ["hagezi_pro_mini", "dandelion_antimalware", "adguard_base"];
  const saved = Object.fromEntries(keep.map((name) => [name, before.lists[name].count]));
  const savedData = Object.fromEntries(keep.map((name) => [name, d.data[name].domains.length]));
  const rulesBefore = d.dynamic.length;
  d.fetch = async (url) => {
    if (url.includes("pro.mini")) throw new Error("offline");
    if (url.includes("Anti-Malware")) return { ok: true, status: 200, headers: new Headers(), text: async () => "this is garbage\n!!!" };
    if (url.includes("adtidy.org")) return { ok: true, status: 200, headers: new Headers(), text: async () => "" };
    return ok(url);
  };
  const again = await U.refresh(d, { manual: true });
  const st = await d.getState();
  assert(again.ok && d.staticOn && d.dynamic.length > 0, JSON.stringify(again));
  assert(d.dynamic.length >= rulesBefore, "rules were not dropped");
  for (const name of keep) {
    assert(st.lists[name].count === saved[name], name + " kept " + st.lists[name].count);
    assert(d.data[name].domains.length === savedData[name] && savedData[name] === saved[name], name + " payload kept " + d.data[name].domains.length);
    assert(st.lastErrors[name], name + " recorded " + JSON.stringify(st.lastErrors));
  }
});

// Security review L-2: the download timeout covers the body, and a body over
// the cap is cut off; the next mirror (or the last good copy) is used.
Deno.test("list download: a stalled body times out and an oversized body is refused; reading stops early", async () => {
  const stalled = (signal) => new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode("||slow.example^\n"));
      signal.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError")));
    },
  });
  const d = fakeDeps({ responses: (_url, init) => new Response(stalled(init.signal), { status: 200 }) });
  d.fetchTimeoutMs = 30;
  const r = await U.refresh(d, { manual: true });
  assert(r.ok === false || (r.errors && Object.keys(r.errors).length), "stalled bodies fail: " + JSON.stringify(r).slice(0, 200));
  const st = await d.getState();
  assert(Object.values(st.lastErrors || {}).some((e) => /abort|timeout/i.test(String(e))), "error recorded: " + JSON.stringify(st.lastErrors).slice(0, 300));
  let pulled = 0;
  const huge = () => new ReadableStream({ pull(c) { pulled++; if (pulled > 100) { c.close(); return; } c.enqueue(new Uint8Array(4096).fill(97)); } });
  assert(await U.readListText(new Response(huge()), 10000).then(() => false, (e) => /larger than 10000/.test(e.message)), "oversize refused");
  assert(pulled < 10, "stopped early: " + pulled);
  assert(await U.readListText(new Response("||a.example^\n||b.example^"), 1000) === "||a.example^\n||b.example^", "normal body");
  assert(await U.readListText(new Response("x".repeat(20), { headers: { "Content-Length": "20" } }), 10).then(() => false, () => true), "Content-Length over the cap");
  assert(U.MAX_LIST_BYTES >= 8 * 1024 * 1024, "cap leaves room for the biggest list");
});

Deno.test("list fetches refuse redirects, on mirrors too; a refused redirect falls through to the next mirror", async () => {
  const d = fakeDeps({ responses: (url) => (/easylist\.to/.test(url) ? new TypeError("Failed to fetch") : ok(url)) });
  const r = await U.refresh(d, {});
  assert(r.ok, JSON.stringify(r));
  assert(d.calls.length > U.SOURCES.length && d.calls.every((c) => c.redirect === "error"), "a list fetch can follow a redirect");
  assert(d.calls.some((c) => c.url.includes("ublockorigin.github.io/uAssets/thirdparties")), "mirror was not tried");
});

// Review 2026-11-16 WP-09 item 2: the expiry branch of listDue in an
// automatic (alarm) refresh. Expired lists are fetched again; lists that are
// not expired are not fetched. Also the DEFAULT_EXPIRES_MS (1 day) fallback.
const sourceOf = (url) => U.SOURCES.find((s) => [s.url].concat(s.mirrors || []).includes(url));

Deno.test("automatic refresh refetches expired lists only (listDue expiry)", async () => {
  const d = fakeDeps({ responses: ok });
  const t0 = d.t;
  assert((await U.refresh(d, {})).ok, "first refresh");
  const st = await d.getState();
  assert(U.SOURCES.every((s) => st.lists[s.name] && st.lists[s.name].expiresMs === 4 * 86400000), "each list has a 4-day expiry");
  // 13 h later: past MIN_INTERVAL_MS, but no list expired.
  d.t = t0 + 13 * 3600 * 1000;
  d.calls.length = 0;
  const notDue = await U.refresh(d, {});
  assert(notDue.ran && d.calls.length === 0, "lists not expired were fetched: " + d.calls.length + " " + JSON.stringify(notDue));
  // 10 days later: every list expired, so each one is fetched again.
  d.t = t0 + 10 * 86400000;
  d.calls.length = 0;
  const due = await U.refresh(d, {});
  const fetched = new Set(d.calls.map((c) => sourceOf(c.url)?.name));
  assert(due.ran && U.SOURCES.every((s) => fetched.has(s.name)), "expired lists not fetched: " + JSON.stringify([...fetched]) + " " + JSON.stringify(due));
  assert(d.calls.every((c) => c.headers["If-None-Match"]), "expired lists are fetched with validators");
});

// uBlock Origin's badware list asks for 5 days, but new scam pages go into it
// daily (blocking audit of 2026-12, step 4). An unchanged list costs a 304.
Deno.test("the badware list is checked daily, also with a longer expiry stored by an earlier version; the other lists keep theirs", async () => {
  const d = fakeDeps({ responses: ok });
  const t0 = d.t;
  assert((await U.refresh(d, {})).ok, "first refresh");
  assert((await d.getState()).lists.ublock_badware.expiresMs === 4 * 86400000, "the stored expiry is the list's own");
  d.t = t0 + 13 * 3600 * 1000;
  d.calls.length = 0;
  await U.refresh(d, {});
  assert(d.calls.length === 0, "nothing after 13 h: " + d.calls.map((c) => c.url));
  d.t = t0 + 25 * 3600 * 1000;
  await U.refresh(d, {});
  const fetched = [...new Set(d.calls.map((c) => sourceOf(c.url)?.name))];
  assert(fetched.join() === "ublock_badware", "after 25 h: " + fetched);
  assert(d.calls.every((c) => c.headers["If-None-Match"]), "with validators");
});

Deno.test("automatic refresh uses the 1-day default expiry when a list has no Expires header", async () => {
  const noExpires = (url) => ({ ok: true, status: 200, headers: new Headers({ ETag: '"e"' }), text: async () => (url === EXCEPTIONS_URL ? NO_EXCEPTIONS : big(new URL(url).pathname.replace(/[^a-z0-9]/gi, ""), url === OWN_URL ? 2000 : 30000)).replace(/^! Expires:.*\n/, "") });
  const d = fakeDeps({ responses: noExpires });
  const t0 = d.t;
  assert((await U.refresh(d, {})).ok, "first refresh");
  d.t = t0 + 13 * 3600 * 1000;
  d.calls.length = 0;
  await U.refresh(d, {});
  assert(d.calls.length === 0, "fetched before the 1-day default: " + d.calls.length);
  d.t = t0 + 26 * 3600 * 1000;
  d.calls.length = 0;
  await U.refresh(d, {});
  const fetched = new Set(d.calls.map((c) => sourceOf(c.url)?.name));
  assert(U.SOURCES.every((s) => fetched.has(s.name)), "not fetched after the 1-day default: " + JSON.stringify([...fetched]));
});
