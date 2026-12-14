// The Firefox background page holds a request while its rules and settings
// load, 5 seconds at most (READY_WAIT_MS in firefox/src/platform.js,
// responses.js and scripts.js). After that limit the request went on without
// an answer. These tests make the load slower than the limit and ask: does
// anything still run for that request when the load ends? It must not: it
// would count and log a block that never happened, or open a response filter
// on a response that is gone. Also here: frames with no address of their own,
// invalid UTF-8 in a rewritten response, and the cost of opening the popup.
// UNVERIFIED in a real Firefox.
import "../src/settings/features.js";
import "../src/threat/psl.js";
import { loadFirefoxBackground, ORIGIN, settle, until } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const blocked = (r) => !!(r && r.cancel === true);
const ON = { settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} };
const PAGE = "https://news.example/article";
// The 5 second limit takes 30 ms here; every other timer is the real one.
const shortWait = (fn, ms, ...a) => setTimeout(fn, ms === 5000 ? 30 : ms, ...a);
const PANEL = { id: "@adgecko.test", url: ORIGIN + "/fx/scripts.html" };

Deno.test("firefox start wait: a script that went on after the limit is not counted or logged as blocked when the settings arrive", async () => {
  const local = Object.assign(structuredClone(ON), { fxScripts: { v: 1, mode: "balanced" } });
  const w = loadFirefoxBackground({ local, worker: false, setTimeout: shortWait, fetchDelay: (p) => (p === "fx/rules/script-allow.json" ? 1500 : 0) });
  await w.platform.ready;
  assert(!w.scripts.status().ready, "the script control is still loading");
  const r = await w.request({ url: "https://cdn.unknown-widgets.example/w.js", type: "script", originUrl: PAGE, documentUrl: PAGE });
  assert(!blocked(r), "fail open after the limit");
  await w.scripts.ready;
  await settle(50);
  const s = w.scripts.status();
  assert(s.ready && s.blocked === 0, "no block is counted for a request that ran: " + s.blocked);
  const v = await w.send({ source: "adgecko-fx", type: "scripts-view", tabId: 1, url: PAGE }, PANEL);
  assert(v.items.length === 0, "and the panel lists nothing: " + JSON.stringify(v.items));
  // After the load the same request is blocked and counted, as before.
  assert(blocked(await w.request({ url: "https://cdn.unknown-widgets.example/w.js", type: "script", originUrl: PAGE, documentUrl: PAGE })), "blocked once ready");
  assert(w.scripts.status().blocked === 1, "counted once");
});

Deno.test("firefox start wait: a strict document that went on after the limit gets no late policy count", async () => {
  const local = Object.assign(structuredClone(ON), { fxScripts: { v: 1, mode: "strict" } });
  const w = loadFirefoxBackground({ local, worker: false, setTimeout: shortWait, fetchDelay: (p) => (p === "fx/rules/script-allow.json" ? 1500 : 0) });
  await w.platform.ready;
  assert(!w.scripts.status().ready, "the script control is still loading");
  const r = await w.respond({ url: PAGE, type: "main_frame" }, "");
  assert(!(r.answer && r.answer.responseHeaders), "no header after the limit");
  await w.scripts.ready;
  await settle(50);
  assert(w.scripts.status().csp === 0, "no policy is counted: " + w.scripts.status().csp);
});

Deno.test("firefox start wait: a request that went on after the limit is not counted by the matcher later", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(ON), worker: false, setTimeout: shortWait, fetchDelay: (p) => (p === "fx/rulesets.json" ? 300 : 0) });
  assert(!w.platform.status().ready, "the rules are still loading");
  const r = await w.request({ url: "https://securepubads.g.doubleclick.net/tag/js/gpt.js", type: "script", originUrl: PAGE, documentUrl: PAGE });
  assert(!blocked(r), "fail open after the limit");
  await w.platform.ready;
  await settle(50);
  const s = w.platform.status();
  assert(s.ready && s.seen === 0 && s.blocked === 0, "nothing counted late: seen " + s.seen + ", blocked " + s.blocked);
  assert(blocked(await w.request({ url: "https://securepubads.g.doubleclick.net/tag/js/gpt.js", type: "script", originUrl: PAGE, documentUrl: PAGE })), "blocked once ready");
});

Deno.test("firefox start wait: a response that went on after the limit gets no late stream filter", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(ON), worker: false, setTimeout: shortWait, fetchDelay: (p) => (p === "fx/rules/youtube-responses.json" ? 300 : 0) });
  const YT = "https://www.youtube.com/watch?v=abc";
  const r = await w.respond({ url: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false", originUrl: YT, documentUrl: YT }, '{"adPlacements":[]}');
  assert(!r.filtered, "not filtered after the limit");
  await w.responses.ready;
  await w.platform.ready;
  await settle(50);
  assert(w.streams.length === 0, "no stream filter is opened late: " + w.streams.length);
});

Deno.test("firefox frames: a request from a frame with no address of its own (about:srcdoc, data:) is judged with the page above it", async () => {
  const local = Object.assign(structuredClone(ON), { fxScripts: { v: 1, mode: "balanced" } });
  const w = loadFirefoxBackground({ local, worker: false });
  await w.platform.ready;
  await w.scripts.ready;
  const AD = "https://securepubads.g.doubleclick.net/tag/js/gpt.js";
  const up = [{ url: PAGE, frameId: 0 }];
  for (const [origin, doc] of [["about:srcdoc", "about:srcdoc"], ["moz-nullprincipal:{0f0e0d0c-0b0a-4908-8706-050403020100}", "data:text/html,x"], [undefined, "blob:null/0f0e0d0c"]]) {
    const from = { originUrl: origin, documentUrl: doc, frameAncestors: up, frameId: 5 };
    assert(blocked(await w.request(Object.assign({ url: AD, type: "script" }, from))), "the filter lists see it: " + doc);
    assert(blocked(await w.request(Object.assign({ url: "https://cdn.unknown-widgets.example/w.js", type: "script" }, from))), "the script control sees it: " + doc);
    assert(!blocked(await w.request(Object.assign({ url: "https://static.news.example/app.js", type: "script" }, from))), "the page's own script still runs: " + doc);
  }
  // Two levels: the nearest document with an address is the one that counts.
  const deep = { originUrl: "about:srcdoc", documentUrl: "about:srcdoc", frameAncestors: [{ url: "about:srcdoc", frameId: 4 }, { url: PAGE, frameId: 0 }], frameId: 6 };
  assert(blocked(await w.request(Object.assign({ url: AD, type: "script" }, deep))), "a frame in such a frame");
  // No page above it at all: the browser's own request, not ours.
  assert(!blocked(await w.request({ url: AD, type: "script", originUrl: undefined, documentUrl: undefined })), "no page: left alone");
  assert(!blocked(await w.request({ url: AD, type: "script", originUrl: ORIGIN + "/src/popup.html", documentUrl: ORIGIN + "/src/popup.html" })), "this add-on's own request: left alone");
});

Deno.test("firefox responses: a body that is not valid UTF-8 passes byte for byte, with no error", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(ON) });
  await settle();
  await w.responses.ready;
  const YT = "https://www.youtube.com/watch?v=abc";
  const enc = new TextEncoder();
  const head = enc.encode('{"adPlacements":[{"x":1}],"title":"');
  const tail = enc.encode('"}');
  const body = new Uint8Array(head.length + 2 + tail.length);
  body.set(head, 0);
  body.set([0xff, 0xfe], head.length); // never valid in UTF-8
  body.set(tail, head.length + 2);
  const before = w.responses.status();
  const r = await w.respond({ url: "https://www.youtube.com/youtubei/v1/player?prettyPrint=false", originUrl: YT, documentUrl: YT }, [body]);
  assert(r.filtered && r.closed, "the stream was read and closed");
  assert(r.bytes.length === body.length && r.bytes.every((b, i) => b === body[i]), "the bytes are the server's: " + r.bytes.length + " of " + body.length);
  const s = w.responses.status();
  assert(s.rewritten === before.rewritten && !s.error, "not rewritten, no error: " + JSON.stringify(s));
});

Deno.test("firefox popup: opening the popup (applyGeneralState with nothing changed) does not write the dynamic rules again", async () => {
  const local = structuredClone(ON);
  const db = {};
  const w = loadFirefoxBackground({ local, db });
  w.install({ reason: "install" });
  await until(() => !!local.cosMeta, "the worker's first start");
  // The install-time list refresh (every list fails here) ends with its
  // status text; its own rule writes are not popup opens (0.3.31: one more
  // list made that refresh end inside the count now and then).
  await until(() => local.generalListStatus !== undefined, "the install refresh");
  const APPLY = { source: "adgecko-general", type: "applyGeneralState" };
  const first = await w.send(APPLY);
  assert(first && first.ok, "applied: " + JSON.stringify(first));
  await settle(100);
  const kv = db.stores.kv;
  let writes = 0;
  const put = kv.set.bind(kv);
  kv.set = (k, v) => { if (k === "fxDynamicRules") writes++; return put(k, v); };
  for (let i = 0; i < 3; i++) assert((await w.send(APPLY)).ok, "applied again");
  await settle(100);
  assert(writes === 0, "writes of the dynamic rules for three popup opens: " + writes);
  // A real change is still written.
  await new Promise((resolve) => w.api.declarativeNetRequest.updateDynamicRules({ addRules: [{ id: 987654, priority: 1, action: { type: "block" }, condition: { urlFilter: "||late.example^" } }] }, resolve));
  assert(writes === 1 && String(w.big("fxDynamicRules")).includes("late.example"), "a new rule is stored: " + writes);
  await new Promise((resolve) => w.api.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [987654] }, resolve));
  assert(writes === 2 && !String(w.big("fxDynamicRules")).includes("late.example"), "a removed rule too: " + writes);
});
