// Adgecko's live exceptions: filters/adgecko-exceptions.txt, source
// `adgecko_allow` of src/general/update.js. The file is live as soon as it is
// on main, so each rule of filters/README.md is checked here, and the code
// that reads it is tested: one wrong line rejects the whole file, and an
// exception never reaches further than the site's own pages.
import "../src/general/filter-options.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import source from "../src/general/update.js" with { type: "text" };
import bundled from "../src/rules/general-network.json" with { type: "json" };
import threat from "../src/rules/threat-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };
import { evaluate } from "./fixtures/dnr-matcher.js";

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${source}\nreturn installGeneralAdblockUpdate;`)()(U);
const TEXT = Deno.readTextFileSync(new URL("../filters/adgecko-exceptions.txt", import.meta.url));
const URL_ = "https://raw.githubusercontent.com/gecko-of-shadow/adgecko/main/filters/adgecko-exceptions.txt";
const SRC = U.SOURCES.find((s) => s.name === "adgecko_allow");
const HOUR = 60 * 60 * 1000;
const HEAD = "! Title: Adgecko live exceptions\n";
const LINE = /^@@\|\|([a-z0-9.-]+)\^\$domain=([a-z0-9.-]+)$/;

Deno.test("live exceptions: the source points at the file on main, is fast, and is not a list of blocks", () => {
  assert(SRC && SRC.url === URL_ && SRC.fast && SRC.exceptions && SRC.own && !SRC.mirrors.length, JSON.stringify(SRC));
  assert(U.isListUrl(SRC.url), "the list allow rule covers its host");
  assert(!U.LIST_TIER_SOURCES.includes(SRC), "it has no packed copy that could stand in for it");
});

Deno.test("live exceptions: the file holds only valid lines, each under a dated comment", () => {
  const got = U.parseLiveExceptions(TEXT);
  assert(!got.error && got.entries.length >= 1, "the extension accepts the file: " + got.error);
  const lines = TEXT.split("\n");
  assert(!TEXT.includes("\r"), "LF line ends");
  lines.forEach((line, i) => {
    if (!line || line.startsWith("!")) return;
    assert(LINE.test(line), "line " + (i + 1) + ": " + line);
    let j = i - 1;
    while (j >= 0 && LINE.test(lines[j])) j--;
    let dated = false;
    while (j >= 0 && lines[j].startsWith("!")) {
      if (/^! 20\d\d-\d\d-\d\d: \S/.test(lines[j])) dated = true;
      j--;
    }
    assert(dated, "line " + (i + 1) + ": no dated comment above it");
  });
});

Deno.test("live exceptions: one line that is too broad or of another kind rejects the whole text", () => {
  const good = "@@||app.shop.example^$domain=shop.example\n";
  assert(JSON.stringify(U.parseLiveExceptions(good)) === JSON.stringify({ entries: [["app.shop.example", "shop.example"]], error: "" }), "control: " + JSON.stringify(U.parseLiveExceptions(good)));
  for (const [label, line] of [
    ["everywhere", "@@||app.shop.example^"],
    ["a block", "||ads.example^"],
    ["another site", "@@||cdn.tracker.example^$domain=shop.example"],
    ["two sites", "@@||app.shop.example^$domain=shop.example|other.example"],
    ["all sites but one", "@@||app.shop.example^$domain=~shop.example"],
    ["an extra option", "@@||app.shop.example^$domain=shop.example,document"],
    ["a path", "@@||app.shop.example/x^$domain=shop.example"],
    ["a wildcard", "@@||*.shop.example^$domain=shop.example"],
    ["a public suffix", "@@||co.uk^$domain=co.uk"],
    ["a hosting platform", "@@||github.io^$domain=github.io"],
    ["two tenants of one platform", "@@||a.github.io^$domain=b.github.io"],
    ["an address", "@@||192.0.2.1^$domain=192.0.2.1"],
    ["a stream host", "@@||www.twitch.tv^$domain=twitch.tv"],
    ["a parent of protected hosts", "@@||google.com^$domain=google.com"],
    ["a hide rule", "shop.example##.ad"],
    ["a hide exception", "shop.example#@#.ad"],
    ["a list condition", "!#include other.txt"],
    ["upper case", "@@||App.shop.example^$domain=shop.example"],
  ]) {
    const got = U.parseLiveExceptions(good + line + "\n");
    assert(got.error && !got.entries.length, label + " was accepted: " + line);
  }
  const many = (n) => Array.from({ length: n }, (_, i) => `@@||a${i}.shop.example^$domain=shop.example`).join("\n");
  assert(!U.parseLiveExceptions(many(U.EXCEPTIONS_MAX)).error && U.parseLiveExceptions(many(U.EXCEPTIONS_MAX + 1)).error, "cap");
});

Deno.test("live exceptions: without the public-suffix data nothing is accepted", () => {
  const PS = globalThis.GeckoPublicSuffix;
  try {
    globalThis.GeckoPublicSuffix = undefined;
    assert(U.parseLiveExceptions("@@||app.shop.example^$domain=shop.example\n").error, "accepted without the data");
  } finally {
    globalThis.GeckoPublicSuffix = PS;
  }
});

// ---- the refresh ----
const EASYLIST = "||app.shop.example^\n||important.shop.example^$important\n||tracker.example^\n";
function fakeDeps(exc, opts) {
  const state = {}; let dynamic = []; const calls = []; const data = {};
  const big = (tag) => "! Expires: 4 days\n" + Array.from({ length: 12000 }, (_, i) => `||${tag}${i}.example.com^`).join("\n") + "\n";
  const deps = {
    calls, data, get dynamic() { return dynamic; }, t: 1e12, exc, on: true,
    fetch: async (url, init) => {
      calls.push(url);
      const reply = (etag, body) => (init.headers["If-None-Match"] === etag
        ? { ok: false, status: 304, headers: new Headers() }
        : { ok: true, status: 200, headers: new Headers({ ETag: etag }), text: async () => body });
      if (url === URL_) return reply('"' + deps.exc.etag + '"', deps.exc.body);
      if (url.endsWith("/filters/adgecko.txt")) return reply('"own"', "! own\n");
      return reply('"e"', big(new URL(url).pathname.replace(/[^a-z0-9]/gi, "").slice(-10)) + (url === "https://easylist.to/easylist/easylist.txt" ? EASYLIST : ""));
    },
    now: () => deps.t,
    getState: async () => structuredClone(state),
    setState: async (p) => Object.assign(state, structuredClone(p)),
    getListData: async (names) => Object.fromEntries(names.filter((n) => data[n]).map((n) => [n, structuredClone(data[n])])),
    setListData: async (name, payload) => { data[name] = structuredClone(payload); },
    removeListData: async (names) => { for (const n of names) delete data[n]; },
    getDynamicRules: async () => dynamic.slice(),
    updateDynamicRules: async ({ removeRuleIds, addRules }) => { dynamic = dynamic.filter((r) => !removeRuleIds.includes(r.id)).concat(addRules); },
    setStaticEnabled: async () => {},
    loadBundled: async () => ({ rules: (opts && opts.bundled) || [], extraIds: [mergeMeta.extra_tracker_rule_id] }),
    enabled: () => deps.on,
    writeCosmetic: async () => {},
  };
  return deps;
}
const act = (rules, url, page) => evaluate(rules, { url, type: "script", frames: [page] }).action;

Deno.test("live exceptions: the site's own page loads the host; every other page and every other block stays as it was", async () => {
  const d = fakeDeps({ etag: "1", body: HEAD + "@@||app.shop.example^$domain=shop.example\n@@||important.shop.example^$domain=shop.example\n@@||free.shop.example^$domain=shop.example\n" });
  const r = await U.refresh(d, {});
  assert(r.ok, JSON.stringify(r) + JSON.stringify((await d.getState()).lastErrors));
  const rules = d.dynamic;
  assert(act(rules, "https://app.shop.example/a.js", "app.shop.example") !== "block", "own page still blocked");
  assert(act(rules, "https://app.shop.example/a.js", "www.shop.example") !== "block", "another page of the site still blocked");
  assert(act(rules, "https://app.shop.example/a.js", "news.example") === "block", "lifted on another site");
  assert(act(rules, "https://tracker.example/a.js", "app.shop.example") === "block", "another host lifted on the page");
  assert(act(rules, "https://important.shop.example/a.js", "shop.example") === "block", "an $important block was lifted");
  const mine = rules.filter((x) => x.action.type === "allow" && (x.condition.initiatorDomains || []).includes("shop.example"));
  assert(mine.length === 1 && mine[0].priority === 1 && !mine[0].condition.requestDomains.includes("free.shop.example"), "one rule, only for blocked hosts: " + JSON.stringify(mine));
  const evil = { id: 1, priority: 2000010, action: { type: "block" }, condition: { requestDomains: ["app.shop.example"] } };
  assert(act(rules.concat(evil), "https://app.shop.example/a.js", "app.shop.example") === "block", "a malware block was lifted");
});

Deno.test("live exceptions: they lift the packed copy of a block too, and the packed malware rules keep winning", async () => {
  const cross = { allow: new Set(), allowScoped: [], important: new Set(), importantScoped: new Set(), cancelAllow: new Set() };
  const packed = new Set(bundled.flatMap((r) => (r.action.type === "block" && r.condition.requestDomains) || []));
  // A list can drop a host later: only the lines that this pack still blocks.
  const entries = U.parseLiveExceptions(TEXT).entries.filter(([h]) => packed.has(h));
  assert(entries.length, "no line of the file lifts a packed block");
  const rules = bundled.concat(U.buildListRules([], [], U.exceptionAllows(cross, packed, entries)));
  for (const [host] of entries) {
    assert(act(bundled, `https://${host}/a.js`, host) === "block", "control: " + host + " is blocked without the exception");
    assert(act(rules, `https://${host}/a.js`, host) !== "block", host + " still blocked on its own page");
    assert(act(rules, `https://${host}/a.js`, "news.example") === "block", host + " lifted elsewhere");
  }
  const bad = threat[0].condition.requestDomains[0];
  const site = globalThis.GeckoPublicSuffix.registrableDomain(bad);
  const lifted = U.buildListRules([], [], U.exceptionAllows(cross, new Set([bad]), [[bad, site]]));
  assert(lifted.length === 1 && act(threat.concat(lifted), `https://${bad}/a.js`, bad) === "block", "a packed malware block was lifted");
});

Deno.test("live exceptions: a new line and a removed line arrive at the 3-hour check, without a 12-hour run", async () => {
  const d = fakeDeps({ etag: "1", body: HEAD });
  assert((await U.refresh(d, {})).ok && act(d.dynamic, "https://app.shop.example/a.js", "app.shop.example") === "block", "primed");
  const before = await d.getState();
  d.t += 3 * HOUR;
  d.exc = { etag: "2", body: HEAD + "@@||app.shop.example^$domain=shop.example\n" };
  d.calls.length = 0;
  assert((await U.refresh(d, {})).ok, "fast run");
  assert(d.calls.length === 2 && d.calls.every((u) => u.includes("/adgecko/main/filters/")), "only our own two files: " + d.calls);
  assert(act(d.dynamic, "https://app.shop.example/a.js", "app.shop.example") !== "block", "the new line does not work");
  assert((await d.getState()).lastRunAt === before.lastRunAt, "the 12-hour schedule is untouched");
  d.t += 3 * HOUR;
  d.exc = { etag: "3", body: HEAD };
  await U.refresh(d, {});
  assert(act(d.dynamic, "https://app.shop.example/a.js", "app.shop.example") === "block", "the removed line still works");
});

Deno.test("live exceptions: a wrong file changes nothing, keeps the last good copy and is reported", async () => {
  const good = HEAD + "@@||app.shop.example^$domain=shop.example\n";
  for (const [label, body] of [
    ["too broad", good + "@@||tracker.example^\n"],
    ["too large", good + "! " + "x".repeat(U.EXCEPTIONS_MAX_BYTES) + "\n"],
    ["a web page", "<!DOCTYPE html><html></html>"],
  ]) {
    const d = fakeDeps({ etag: "1", body: good });
    await U.refresh(d, {});
    d.t += 3 * HOUR;
    d.exc = { etag: "bad", body };
    await U.refresh(d, {});
    const st = await d.getState();
    assert(/adgecko_allow/.test(JSON.stringify(st.lastErrors)), label + ": not reported");
    assert(act(d.dynamic, "https://tracker.example/a.js", "app.shop.example") === "block", label + ": something was lifted");
    assert(act(d.dynamic, "https://app.shop.example/a.js", "app.shop.example") !== "block", label + ": the last good copy is gone");
    // The bad copy's validator is not kept: the repaired file is read again.
    assert(st.lists.adgecko_allow.etag === '"1"', label + ": validator of the bad copy kept");
  }
});

Deno.test("live exceptions: no copy yet brings no old packed blocks back; lists off and Revert lists remove the exceptions", async () => {
  const old = [{ id: 100, priority: 1, action: { type: "block" }, condition: { requestDomains: ["dropped-upstream.example"] } }];
  const d = fakeDeps({ etag: "1", body: "||not-an-exception.example^\n" }, { bundled: old });
  await U.refresh(d, {});
  assert(!d.dynamic.some((r) => (r.condition.requestDomains || []).includes("dropped-upstream.example")), "the packed blocks were copied back");
  const e = fakeDeps({ etag: "1", body: HEAD + "@@||app.shop.example^$domain=shop.example\n" });
  await U.refresh(e, {});
  const has = () => e.dynamic.some((r) => (r.condition.initiatorDomains || []).includes("shop.example"));
  assert(has(), "control");
  e.on = false;
  await U.applyEnabled(e, false);
  assert(!has(), "lists off keeps the exception");
  e.on = true;
  await U.applyEnabled(e, true);
  assert(has(), "lists on does not bring it back");
  await U.revertLists(e);
  assert(!has() && !e.data.adgecko_allow, "Revert lists keeps the exception");
});
