// Outdated packed blocks. The packed list rules are the floor until the lists
// are downloaded. A list that drops a host then lifted nothing: the packed
// copy went on blocking it until the next release (app.dub.co, 2026-12-23).
// After a complete refresh the packed domain rules are switched off one by
// one (deps.setPackedRulesOff), and every way back switches them on again.
import "../src/general/filter-options.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import source from "../src/general/update.js" with { type: "text" };
import general from "../src/rules/general-network.json" with { type: "json" };
import mergeMeta from "../src/rules/dnr-merge-meta.json" with { type: "json" };
import packMeta from "../src/rules/meta.json" with { type: "json" };
import workerSource from "../src/general-background.js" with { type: "text" };
import { evaluate } from "./fixtures/dnr-matcher.js";
import { loadWorker } from "./fixtures/fake-chrome-worker.js";
import { loadFirefoxBackground, settle, until } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const U = {};
new Function(`${source}\nreturn installGeneralAdblockUpdate;`)()(U);
const HOUR = 60 * 60 * 1000;
const PACKED_AT = 1e12;

const COMMON = Array.from({ length: 60 }, (_, i) => "ads" + i + ".example");
const PACKED = [
  { id: 1, priority: 2000000, action: { type: "allow" }, condition: { requestDomains: ["stream.example"] } },
  { id: 100, priority: 1, action: { type: "block" }, condition: { requestDomains: COMMON.concat("dropped.example") } },
  { id: 101, priority: 1, action: { type: "block" }, condition: { requestDomains: ["dropped-party.example"], domainType: "thirdParty" } },
  { id: 200, priority: 1, action: { type: "block" }, condition: { urlFilter: "/adframe." } },
  { id: 300, priority: 1, action: { type: "block" }, condition: { requestDomains: ["extra.example"] } },
];
const down = () => { throw new TypeError("Failed to fetch"); };

function fakeDeps(opts) {
  const o = Object.assign({ packedAt: PACKED_AT, packId: "pack 1", down: [], common: COMMON }, opts);
  const state = {}; const data = {}; let dynamic = []; let off = []; const log = []; let round = 0;
  const deps = {
    o, data, log, get dynamic() { return dynamic; }, get off() { return off; }, forgetOff() { off = []; }, keepOff(ids) { off = ids; }, t: PACKED_AT + HOUR,
    // The rules that decide a request: the packed ones that are on, and the dynamic ones.
    get active() { return PACKED.filter((r) => !off.includes(r.id)).concat(dynamic); },
    next: () => { round++; },
    fetch: async (url) => {
      const src = U.SOURCES.find((s) => [s.url].concat(s.mirrors).includes(url));
      if (o.down.includes(src.name)) return down();
      const n = src.own ? 0 : 12000;
      const body = "! Expires: 12 hours\n! " + round + "\n" + Array.from({ length: n }, (_, i) => `||${src.name.replace(/_/g, "-")}-${i}.example^`).join("\n") + "\n" +
        (src.name === "easylist" ? o.common.map((d) => `||${d}^`).join("\n") : "");
      return { ok: true, status: 200, headers: new Headers({ ETag: '"' + round + '"' }), text: async () => body };
    },
    now: () => deps.t,
    getState: async () => structuredClone(state),
    setState: async (p) => Object.assign(state, structuredClone(p)),
    getListData: async (names) => Object.fromEntries(names.filter((n) => data[n]).map((n) => [n, structuredClone(data[n])])),
    setListData: async (name, payload) => { data[name] = structuredClone(payload); },
    removeListData: async (names) => { for (const n of names) delete data[n]; },
    getDynamicRules: async () => dynamic.slice(),
    updateDynamicRules: async ({ removeRuleIds, addRules }) => {
      if (o.failSwap && addRules.length) throw new Error("quota");
      log.push(addRules.length ? "dynamic" : "dynamic removed");
      dynamic = dynamic.filter((r) => !removeRuleIds.includes(r.id)).concat(addRules);
    },
    setStaticEnabled: async () => {},
    setPackedRulesOff: async (ids) => {
      if (o.failOff && ids.length) throw new Error("no more rules can be switched off");
      if (o.failOn && !ids.length) throw new Error("internal error");
      log.push("off " + ids.length);
      off = ids.slice();
    },
    loadBundled: async () => { log.push("bundle read"); return { rules: PACKED, extraIds: [300], packedAt: o.packedAt, packId: o.packId }; },
    packId: async () => o.packId,
    enabled: () => true,
    writeCosmetic: async () => {},
  };
  return deps;
}
const blocks = (d, url) => evaluate(d.active, { url, type: "script", frames: ["news.example"] }).action === "block";
const old = (d) => blocks(d, "https://dropped.example/a.js") || blocks(d, "https://dropped-party.example/a.js");
const still = (d) => blocks(d, "https://ads7.example/a.js") && blocks(d, "https://x.example/adframe.js") && blocks(d, "https://extra.example/a.js");

Deno.test("outdated blocks: a host that every list dropped is free after a complete refresh; all other blocks stay", async () => {
  const d = fakeDeps();
  assert(old(d) && still(d), "control: the packed rules block before the first download");
  const r = await U.refresh(d, {});
  assert(r.ok, JSON.stringify(r));
  assert(!old(d), "the packed copy still blocks a dropped host");
  assert(still(d), "a listed host, a URL rule or the extra tracker rule was lost");
  assert(JSON.stringify(d.off) === "[100,101]", "only the packed domain rules are off: " + d.off);
  assert(d.log.indexOf("off 2") > d.log.indexOf("dynamic"), "switched off only after the new rules are in: " + d.log);
});

Deno.test("outdated blocks: without a copy of one public list the packed rules stay on", async () => {
  const d = fakeDeps({ down: ["adguard_base"] });
  assert((await U.refresh(d, {})).ok, "refresh");
  assert(old(d) && still(d) && !d.off.length, "off: " + d.off);
});

Deno.test("outdated blocks: a list that fails later uses its own last copy and brings nothing old back", async () => {
  const d = fakeDeps();
  await U.refresh(d, {});
  d.t += 13 * HOUR;
  d.next();
  d.o.down = ["adguard_base"];
  assert((await U.refresh(d, {})).ok, "second refresh");
  assert(!old(d) && still(d) && blocks(d, "https://adguard-base-5.example/a.js"), "the failed list's own blocks, and only they, come from its last copy");
});

Deno.test("outdated blocks: Adgecko's own two files do not hold the old rules in place", async () => {
  const d = fakeDeps({ down: ["adgecko_own", "adgecko_allow"] });
  assert((await U.refresh(d, {})).ok, "refresh");
  assert(!old(d) && still(d), "old packed blocks stay because a file without packed rules is missing");
});

Deno.test("outdated blocks: a copy that is older than the package, or a package without a date, keeps the packed rules on", async () => {
  for (const packedAt of [PACKED_AT + 2 * HOUR, 0, undefined]) {
    const d = fakeDeps({ packedAt });
    await U.refresh(d, {});
    assert(old(d) && !d.off.length, "packedAt " + packedAt + ": off " + d.off);
  }
  // One list alone is enough: the add-on was updated while this list was down.
  const d = fakeDeps();
  await U.refresh(d, {});
  d.t += 13 * HOUR;
  d.next();
  d.o.packedAt = d.t - HOUR;
  d.o.down = ["easyprivacy"];
  await U.refresh(d, {});
  assert(!d.off.length, "an old copy of one list replaced the newer packed one");
});

Deno.test("outdated blocks: when too much is gone at once the packed rules stay on (a cut-off first download)", async () => {
  const d = fakeDeps({ common: COMMON.slice(0, 40) });
  assert((await U.refresh(d, {})).ok, "refresh");
  assert(!d.off.length && blocks(d, "https://ads50.example/a.js"), "a third of the packed hosts went away in one refresh");
});

Deno.test("outdated blocks: every way back to the packed rules switches them on, before anything is removed", async () => {
  const d = fakeDeps();
  await U.refresh(d, {});
  assert(d.off.length, "control");
  // A failed swap.
  d.t += 13 * HOUR;
  d.next();
  d.o.failSwap = true;
  d.log.length = 0;
  assert(!(await U.refresh(d, {})).ok, "the swap fails");
  assert(!d.off.length && still(d) && d.log.indexOf("off 0") < d.log.indexOf("dynamic removed"), "fallback: " + d.log);
  // Revert lists.
  const e = fakeDeps();
  await U.refresh(e, {});
  e.log.length = 0;
  await U.revertLists(e);
  assert(!e.off.length && still(e) && e.log.indexOf("off 0") < e.log.indexOf("dynamic removed"), "revert: " + e.log);
  // Lists on again after the stored copies are gone: the packed rules decide.
  const f = fakeDeps();
  await U.refresh(f, {});
  await f.updateDynamicRules({ removeRuleIds: f.dynamic.map((r) => r.id), addRules: [] });
  await f.setState({ dynamicActive: false });
  assert((await U.applyEnabled(f, true)).mode === "static" && !f.off.length && still(f), "static mode with the packed rules off");
});

Deno.test("outdated blocks: a browser that switches the rules on at its start gets them off again, without a download and without reading the packed rules", async () => {
  // Seen on 2026-12-23 in a test browser: all 2,778 rules were on after a restart.
  const d = fakeDeps();
  await U.refresh(d, {});
  d.forgetOff();
  d.log.length = 0;
  assert(old(d), "control: the packed copy blocks again");
  assert((await U.applyEnabled(d, true)).mode === "dynamic", "mode");
  assert(!old(d) && still(d) && JSON.stringify(d.off) === "[100,101]" && !d.log.includes("bundle read"), "off: " + d.off + " " + d.log);
  // A new package: the old rule numbers mean nothing there.
  d.o.packId = "pack 2";
  await U.applyEnabled(d, true);
  assert(!d.off.length, "rule numbers of the old package are off in the new one: " + d.off);
  // The packed rules stayed on in the last refresh: a leftover is switched on.
  const e = fakeDeps({ down: ["adguard_base"] });
  await U.refresh(e, {});
  e.keepOff([100]);
  await U.applyEnabled(e, true);
  assert(!e.off.length, "a leftover stays off: " + e.off);
});

Deno.test("outdated blocks: an error while switching leaves more blocked, never less", async () => {
  const d = fakeDeps({ failOff: true });
  const r = await U.refresh(d, {});
  assert(r.ok && !d.off.length && still(d), "the refresh itself is fine: " + JSON.stringify(r));
  const e = fakeDeps();
  await U.refresh(e, {});
  e.t += 13 * HOUR;
  e.next();
  e.o.failSwap = true;
  e.o.failOn = true;
  await U.refresh(e, {});
  assert(still(e), "the packed rules could not be switched on, and the downloaded ones were removed");
  await e.setState({ dynamicActive: false });
  await U.applyEnabled(e, true);
  assert(still(e), "the same at the next start of the worker");
});

Deno.test("outdated blocks: the real package has a pack date, and few enough domain rules for the browser's limit", () => {
  assert(Date.parse(packMeta.packed_at_utc) > 0 && packMeta.general_network_merged_at_utc, "packed_at_utc and the merge time");
  const n = general.filter((r) => r.action.type === "block" && r.priority === 1 && r.condition.requestDomains && r.id !== mergeMeta.extra_tracker_rule_id).length;
  assert(n > 0 && n <= U.MAX_PACKED_RULES_OFF && U.MAX_PACKED_RULES_OFF === 5000, n + " packed domain rules");
  assert(/packedAt: Date\.parse\(m\.packed_at_utc/.test(workerSource) && workerSource.includes("src/rules/meta.json"), "the worker reads it");
});

Deno.test("outdated blocks: Chrome gets exactly the rules to switch, and a browser without the call keeps everything on", async () => {
  const start = workerSource.indexOf("async function setPackedRulesOff(");
  assert(start > 0, "worker function");
  const body = workerSource.slice(start, workerSource.indexOf("\n}\n", start) + 3);
  const make = (dnr) => new Function("chrome", "GS", "cb", body + "\nreturn setPackedRulesOff;")(
    { declarativeNetRequest: dnr, runtime: {} }, { RULESET_ID: "general" }, (fn) => new Promise((resolve) => fn(resolve)));
  const calls = [];
  let off = [3, 4];
  const fn = make({
    getDisabledRuleIds: (o, done) => { assert(o.rulesetId === "general", "ruleset"); done(off.slice()); },
    updateStaticRules: (o, done) => { calls.push(o); off = off.filter((id) => !(o.enableRuleIds || []).includes(id)).concat(o.disableRuleIds || []); done(); },
  });
  await fn([4, 5]);
  assert(JSON.stringify(off) === "[4,5]" && calls.length === 1, JSON.stringify(calls));
  await fn([4, 5]);
  assert(calls.length === 1, "no write when nothing changes");
  await fn([]);
  assert(!off.length, "all on again");
  await make({})([1, 2]);
  // Firefox's platform layer has no lastError: a change that did not happen must not count as done.
  const deaf = make({ getDisabledRuleIds: (_o, done) => done([1]), updateStaticRules: (_o, done) => done() });
  assert(await deaf([]).then(() => false, () => true), "a call without effect was taken for a success");
});

Deno.test("outdated blocks: an update of the extension switches every packed rule on (the new package numbers them anew)", async () => {
  const w = loadWorker({ store: { generalEnabled: true, generalAllowedOrigins: [] } });
  await settle(100);
  w.dnr.disabled = [100, 101];
  w.install({ reason: "update" });
  await until(() => w.dnr.disabled.length === 0, "every packed rule on again");
});

Deno.test("outdated blocks: Firefox switches single packed rules too, keeps it over a restart, and starts fresh after an add-on update", async () => {
  const list = general.find((r) => r.id === 100);
  const host = list.condition.requestDomains[0];
  const ask = (w) => w.request({ url: "https://" + host + "/a.js", type: "script", originUrl: "https://news.example/", documentUrl: "https://news.example/" });
  const hit = async (w) => !!((await ask(w)) || {}).cancel;
  const ON = { settings: { v: 1, enabled: true, features: {} }, siteOverrides: {} };
  const kept = structuredClone(ON);
  const w = loadFirefoxBackground({ local: kept, worker: false });
  await settle();
  const dnr = w.api.declarativeNetRequest;
  assert(await hit(w), "control: blocked");
  await dnr.updateStaticRules({ rulesetId: "general", disableRuleIds: [100] });
  assert(JSON.stringify(await dnr.getDisabledRuleIds({ rulesetId: "general" })) === "[100]" && !(await hit(w)), "rule 100 still blocks");
  const again = loadFirefoxBackground({ local: structuredClone(kept), worker: false });
  await settle();
  assert(!(await hit(again)), "forgotten at a restart");
  const updated = loadFirefoxBackground({ local: structuredClone(kept), worker: false, version: "99.0.0" });
  await settle();
  assert(await hit(updated), "an add-on update has new rule numbers: all rules on");
  await dnr.updateStaticRules({ rulesetId: "general", enableRuleIds: [100] });
  assert(await hit(w), "on again");
});

// ---- the lists must arrive, soon (owner's Chrome, 2026-12-23: app.dub.co was still blocked) ----
// One public list without a copy keeps every packed rule on. AdGuard's own
// server answers some browsers with 403 and sometimes not at all, the next try
// came 12 hours later, and a first download cut off by a reload was not
// started again.
const ADGUARD = U.SOURCES.find((s) => s.name === "adguard_base");
const MIN = 60 * 1000;
const nameOf = (url) => U.SOURCES.find((s) => [s.url].concat(s.mirrors).includes(url)).name;

Deno.test("lists arrive: AdGuard's server refuses, AdGuard's own copy on GitHub is used, and the old packed blocks go", async () => {
  const d = fakeDeps();
  const plain = d.fetch;
  const asked = [];
  d.fetch = async (url, o) => { asked.push(url); return url === ADGUARD.url ? { ok: false, status: 403, headers: new Headers() } : plain(url, o); };
  assert((await U.refresh(d, {})).ok, "refresh");
  assert(!old(d) && still(d), "one refused address keeps the outdated blocks on");
  const own = asked.filter((u) => u.includes("adtidy") || u.includes("AdguardTeam"));
  assert(own.length === 2 && own[1] === "https://raw.githubusercontent.com/AdguardTeam/FiltersRegistry/master/platforms/extension/ublock/filters/2_without_easylist.txt", "asked: " + own);
});

Deno.test("lists arrive: a server that takes the connection and never answers is given up early, and the next address is asked", async () => {
  const d = fakeDeps();
  const plain = d.fetch;
  d.answerTimeoutMs = 30;
  let waited = 0;
  d.fetch = (url, o) => {
    if (url !== ADGUARD.url) return plain(url, o);
    const t0 = Date.now();
    return new Promise((_res, rej) => o.signal.addEventListener("abort", () => { waited = Date.now() - t0; rej(new DOMException("aborted", "AbortError")); }));
  };
  d.fetchTimeoutMs = 5000; // without the answer limit the test ends too
  const r = await U.refresh(d, {});
  assert(r.ok && !old(d), "the next address was not used: " + JSON.stringify(r));
  assert(waited > 0 && waited < 4000, "the refresh waited " + waited + " ms for the silent server");
  assert(U.ANSWER_TIMEOUT_MS <= 20000 && U.FETCH_TIMEOUT_MS >= 60000, "a slow download still gets its time");
});

Deno.test("lists arrive: a body that is slower than the answer limit is still read", async () => {
  const d = fakeDeps();
  const plain = d.fetch;
  d.answerTimeoutMs = 30;
  d.fetch = async (url, o) => {
    const res = await plain(url, o);
    if (url !== ADGUARD.url) return res;
    return Object.assign({}, res, { text: () => new Promise((ok, no) => {
      const t = setTimeout(async () => ok(await res.text()), 120);
      o.signal.addEventListener("abort", () => { clearTimeout(t); no(new DOMException("aborted", "AbortError")); });
    }) });
  };
  await U.refresh(d, {});
  const st = await d.getState();
  assert(st.lists.adguard_base && st.lists.adguard_base.url === ADGUARD.url && !old(d), "cut off while the body was coming: " + JSON.stringify(st.lastErrors));
});

Deno.test("lists arrive: a list with no copy yet is asked again after 30 minutes, not 12 hours; the others keep their times", async () => {
  const d = fakeDeps({ down: ["adguard_base"] });
  const r = await U.refresh(d, {});
  assert(r.ok && r.missing === 1 && old(d), "the result names the gap: " + JSON.stringify(r));
  d.t += 5 * MIN;
  assert(!(await U.refresh(d, {})).ran, "not hammered");
  d.t += 26 * MIN;
  d.o.down = [];
  const asked = [];
  const plain = d.fetch;
  d.fetch = (url, o) => { asked.push(nameOf(url)); return plain(url, o); };
  const again = await U.refresh(d, {});
  assert(again.ran && !again.missing && !old(d) && still(d), "second try: " + JSON.stringify(again));
  assert(asked.join() === "adguard_base", "only the missing list is downloaded: " + asked);
  d.t += 40 * MIN;
  assert(!(await U.refresh(d, {})).ran, "complete: back to the 12-hour schedule");
});

Deno.test("lists arrive: while a list stays away, Adgecko's own files are still checked every 3 hours", async () => {
  const d = fakeDeps({ down: ["adguard_base"] });
  await U.refresh(d, {});
  d.t += 3 * HOUR;
  const asked = [];
  const plain = d.fetch;
  d.fetch = (url, o) => { asked.push(nameOf(url)); return plain(url, o); };
  await U.refresh(d, {});
  assert([...new Set(asked)].sort().join() === "adgecko_allow,adgecko_own,adguard_base", "asked: " + asked);
});

Deno.test("lists arrive: a rejected list and a revert do not start the short schedule", () => {
  const now = PACKED_AT + 10 * HOUR;
  const st = { lastRunAt: now - HOUR, lastAttemptAt: now - HOUR, lists: { easylist: { fetchedAt: 1 } }, lastErrors: { adguard_base: "x" } };
  assert(U.shouldRun(st, now, false), "control: a list without a copy");
  assert(!U.shouldRun({ ...st, lastRejected: { adguard_base: { reason: "too many" } } }, now, false), "a rejected list is 4 MB on every try");
  assert(!U.shouldRun({ ...st, lists: {}, lastErrors: {} }, now, false), "after Revert lists");
  assert(!U.shouldRun({ ...st, lastErrors: { adgecko_own: "x", hagezi_fake: "x" } }, now, false), "a file that keeps no packed rule on");
});

const listServer = (counter, refuse = () => false) => async (url) => {
  if (url.startsWith("chrome-extension://")) return new Response(Deno.readTextFileSync(new URL("../" + new URL(url).pathname.slice(1), import.meta.url)));
  counter.n++;
  if (refuse(url)) return new Response("", { status: 403 });
  const src = U.SOURCES.find((s) => [s.url].concat(s.mirrors).includes(url));
  return new Response("! Expires: 4 days\n" + Array.from({ length: src.own ? 0 : 30000 }, (_, i) => `||${src.name.replace(/_/g, "-")}${i}.example.com^`).join("\n"));
};
const BASE = { generalEnabled: true, generalAllowedOrigins: [] };

Deno.test("lists arrive: a first download that a reload cut off starts again with the worker, three times at most", async () => {
  const cut = { schema: 2, lastAttemptAt: Date.now() - 5000 };
  const c = { n: 0 };
  const w = loadWorker({ store: { ...BASE, listState: cut }, listFetch: listServer(c) });
  for (let i = 0; i < 150 && !w.store.listState.lastRunAt; i++) await settle(100);
  assert(w.store.listState.lastRunAt > 0 && w.store.listState.dynamicActive, "not started again: " + c.n + " downloads");
  for (const [label, state] of Object.entries({
    "tried three times": { ...cut, firstTries: 3 },
    "every server was down (the retry alarm is set)": { ...cut, lastErrors: { all: "network error" }, lastErrorAt: 1 },
    "reverted by hand": { ...cut, revertedAt: 1, lastRunAt: Date.now() },
    "never started (the install event does it)": { schema: 2 },
    "finished before": { ...cut, lastRunAt: Date.now() - HOUR, dynamicActive: true, lists: {} },
  })) {
    const k = { n: 0 };
    loadWorker({ store: { ...BASE, listState: state }, listFetch: listServer(k) });
    await settle(300);
    assert(k.n === 0, label + ": " + k.n + " downloads");
  }
});

Deno.test("lists arrive: the worker plans one early retry when a list is missing, and the status says whether the old blocks are off", async () => {
  const c = { n: 0 };
  const w = loadWorker({ store: { ...BASE, listState: { schema: 2, lastRunAt: Date.now() - 13 * HOUR, lists: {} } }, listFetch: listServer(c, (u) => u.includes("adtidy") || u.includes("AdguardTeam")) });
  await settle(50);
  w.fireAlarm("gecko-refresh");
  for (let i = 0; i < 150 && !/domains/.test(w.store.generalListStatus || ""); i++) await settle(100);
  assert(w.alarmCreates.filter((a) => a.name === U.RETRY_ALARM).length === 1, "retry alarm: " + JSON.stringify(w.alarmCreates));
  assert(/Outdated blocks: still on\./.test(w.store.generalListStatus) && /adtidy/.test(w.store.generalListStatus), w.store.generalListStatus);
  const text = new Function(workerSource.match(/function listStatusText[\s\S]*?\r?\n}\r?\n/)[0] + "; return listStatusText;")();
  const on = { dynamicActive: true, domainCount: 5, packedOff: { pack: "p", runs: [[1, 2]], done: true } };
  assert(text(on, { ok: true }) === "Lists updated (5 domains). Outdated blocks: off.", text(on, { ok: true }));
  assert(/still on/.test(text({ ...on, packedOff: { ...on.packedOff, done: false } }, { ok: true })), "the browser refused the change");
  assert(/still on/.test(text({ ...on, packedOff: { pack: "p", runs: [], done: true } }, { ok: true })), "nothing was switched off");
  assert(/: off\./.test(text({ ...on, packedOff: { pack: "p", runs: [[1, 2]] } }, { ok: true })), "a state from before `done`");
});
