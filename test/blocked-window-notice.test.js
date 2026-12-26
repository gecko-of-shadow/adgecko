// The notice for a window that was blocked on a click (the owner's design of
// 2026-12-25): the toolbar gecko breathes for about 5 minutes, and the popup says
// which website it was, with "Open it" and "Always allow". The page can forge what
// it reports, so an address is checked here in each place that takes it.
import "../src/settings/features.js";
import flagsSource from "../src/settings/flags.js" with { type: "text" };
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import popupHtml from "../src/popup.html" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };
import { EXT, loadWorker } from "./fixtures/fake-chrome-worker.js";
import { loadFirefoxBackground } from "./fixtures/fake-firefox.js";
import { unwrapMain } from "./fixtures/main-source.mjs";
import { openPopup } from "./fixtures/popup-page.js";
import { openSettings } from "./fixtures/settings-page.js";

function assert(c, l) { if (!c) throw new Error(l); }
function same(a, b, l) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${l}: ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); }
const F = globalThis.GeckoFeatures;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label) {
  for (const end = Date.now() + 5000; Date.now() < end; await wait(5)) if (await check()) return;
  throw new Error("waited in vain for: " + label);
}
const settings = (features = {}, enabled = true) => ({ v: 2, enabled, features });
const slow = (name, fn) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

// ---- the address ----

Deno.test("address: only a web address is kept, without a name and password in it", () => {
  const url = (u) => { const w = F.cleanWindow({ url: u }); return [w.url, w.host]; };
  same(url("https://Shop.Example./a?b=1#c"), ["https://shop.example./a?b=1#c", "shop.example"], "an ordinary one");
  same(url("https://paypal.com@evil.example/x"), ["https://evil.example/x", "evil.example"], "the real host, and no user name");
  same(url("https://xn--pypal-4ve.example/"), ["https://xn--pypal-4ve.example/", "xn--pypal-4ve.example"], "a lookalike stays in its plain letters");
  same(url("https://p\u0430ypal.example/")[1].startsWith("xn--"), true, "also when the page writes it with the other letters");
  // Test text only: none of these is an address of a website.
  for (const bad of ["javascript:void(0)", "data:text/html,x", "file:///C:/x", "chrome://settings", "blob:https://a.example/1", "about:blank", "//", "", "x".repeat(20)]) same(url(bad), ["", ""], bad);
  for (const bad of [null, 5, "x", undefined]) same(F.cleanWindow(bad), null, "not a report: " + bad);
  same(F.cleanWindow({ url: { toString: () => "https://a.example" }, host: 7, click: 1 }), { url: "", host: "", click: false, landed: false, still: false }, "wrong types");
  const long = F.cleanWindow({ url: "https://long.example/" + "a".repeat(9000), host: "long.example" });
  same([long.url, long.host], ["", "long.example"], "too long to open: only the name stays");
  same(F.cleanWindow({ host: "<b>x</b>" }).host, "", "not a host name");
});

Deno.test("allowed windows: one domain, from one site", () => {
  const stored = { "news.example": ["shop.example"], "a.other.example": ["b.example", 5, "<x>"], bad: "x" };
  same(F.windowsAllowed(stored, "news.example"), ["shop.example"], "the site");
  same(F.windowsAllowed(stored, "www.news.example"), ["shop.example"], "with www.");
  same(F.windowsAllowed({ "www.news.example": ["shop.example"] }, "news.example"), ["shop.example"], "and without");
  same(F.windowsAllowed({ "github.io": ["shop.example"] }, "someone.github.io"), [], "not each customer of a shared platform");
  for (const h of ["__proto__", "constructor", "toString"]) same(F.windowsAllowed(stored, h), [], h);
  same(F.windowsAllowed(stored, "a.other.example"), ["b.example"], "names only");
  for (const h of ["other.example", "example", "", "sub.news.example", "xnews.example", "news.example.evil.test"]) same(F.windowsAllowed(stored, h), [], h);
  for (const bad of [null, 5, "x", []]) same(F.windowsAllowed(bad, "news.example"), [], "broken storage");
});

// ---- the guard says which window ----

function guard({ allowed = [] } = {}) {
  const api = {};
  new Function(`${unwrapMain(popupsSource)}\nreturn installPopupGuard;`)()(api);
  const said = [];
  const listeners = {};
  const opened = [];
  const win = { open: (u) => { opened.push(u); return { closed: false, close() {} }; }, addEventListener: (type, f) => (listeners[type] ||= []).push(f) };
  win.top = win;
  api.install({
    window: win, document: { baseURI: "https://news.example/a/" }, navigator: { userActivation: { isActive: true } },
    location: { href: "https://news.example/a/", hostname: "news.example", protocol: "https:" }, flagOn: () => true, allowed: () => allowed,
    signal: (leaving, w) => said.push(w),
  });
  const click = (target) => { for (const type of ["pointerdown", "click"]) for (const f of listeners[type]) f({ isTrusted: true, type, target }); };
  return { said, win, click, opened };
}
const PLAIN = { closest: () => null };

Deno.test("guard: it reports the address of the window, and whether there was a click", () => {
  const g = guard();
  g.click(PLAIN);
  g.win.open("//ads.example/x?y=1");
  same(g.said, [{ url: "https://ads.example/x?y=1", host: "ads.example", click: true }], "a click on the page");
});

Deno.test("guard: a domain that is always allowed here opens; others and lookalikes do not", () => {
  const g = guard({ allowed: ["shop.example", "github.io"] });
  g.click(PLAIN);
  g.win.open("https://www.shop.example/x");
  same([g.opened, g.said.length], [["https://www.shop.example/x"], 0], "the domain and the names under it");
  for (const u of ["https://shop.example.evil.test/", "https://xshop.example/", "https://other.example/", "https://someone.github.io/"]) {
    g.click(PLAIN);
    g.win.open(u);
  }
  same([g.opened.length, g.said.length], [1, 4], "a shared platform is not one domain either: " + g.opened);
});

// ---- the page's own script passes it on ----

function openPage({ stored = {}, url = "https://news.example/", ancestors = null, reduced = false, past = 1, answers = [], used = true, hidden = false } = {}) {
  const sent = [];
  const win = new EventTarget();
  const { hostname, origin, href } = new URL(url);
  win.top = ancestors ? {} : win;
  win.origin = origin;
  win.matchMedia = (q) => ({ matches: reduced && /reduce/.test(q) });
  const doc = new EventTarget();
  doc.visibilityState = hidden ? "hidden" : "visible";
  win.close = () => { win.shut = true; };
  // Only the browser can send a trusted event: `browser` stands for it.
  const heard = [];
  for (const t of [win, doc]) {
    const add = t.addEventListener.bind(t);
    t.addEventListener = (type, fn, o) => { heard.push([t, type, fn]); add(type, fn, o); };
  }
  const browser = (t, type) => { for (const [x, y, fn] of heard) if (x === t && y === type) fn({ type, isTrusted: true }); };
  let port = null;
  win.addEventListener("gk-p1", (e) => { port = e.ports[0]; });
  const chrome = {
    runtime: { lastError: undefined, getManifest: () => manifest, sendMessage: (m, cb) => { sent.push(m); if (m.type === "openedPage") answers.push(cb); }, onMessage: { addListener() {} } },
    storage: { local: { get: (keys, cb) => cb(Object.fromEntries(keys.filter((k) => k in stored).map((k) => [k, structuredClone(stored[k])]))) }, onChanged: { addListener() {} } },
  };
  new Function("chrome", "window", "location", "document", "MutationObserver", "setTimeout", "history", "navigator", flagsSource)(chrome, win, { hostname, origin, href, ancestorOrigins: ancestors }, doc, class { observe() {} disconnect() {} }, () => 0, { length: past }, { userActivation: { hasBeenActive: used } });
  const flags = [];
  port.onmessage = (m) => flags.push(m.data.f);
  return {
    sent, flags, doc, win, browser, say: async (m) => { port.postMessage(m); await wait(20); },
    events: () => sent.filter((m) => m.type === "guardEvent"), close: () => port.close(),
  };
}

Deno.test("page: the report goes on with a checked address; a flood does not", async () => {
  const p = openPage();
  await p.say({ g: "popup", w: { url: "https://u:p@ads.example/x", click: true, extra: "no" } });
  same(p.events()[0].window, { url: "https://ads.example/x", host: "ads.example", click: true, landed: false, still: false }, "checked");
  for (let i = 0; i < 50; i++) await p.say({ g: "popup", w: { url: "https://a" + i + ".example/", click: true } });
  assert(p.events().length <= 6, "a flood: " + p.events().length);
  p.close();
});

Deno.test("page: it says when the page is hidden or left, only after a blocked click, and when movement is not wanted", async () => {
  const p = openPage({ reduced: true });
  const seen = () => p.sent.filter((m) => m.type === "pageSeen").map((m) => m.visible);
  p.browser(p.doc, "visibilitychange");
  same(seen(), [], "an ordinary page says nothing");
  await p.say({ g: "popup", w: { url: "https://ads.example/x", click: true } });
  same(p.events()[0].window.still, true, "the system asks for less movement");
  p.doc.visibilityState = "hidden";
  p.browser(p.doc, "visibilitychange");
  p.doc.visibilityState = "visible";
  p.browser(p.doc, "visibilitychange");
  same(seen(), [false, true], "hidden, and shown again");
  for (let i = 0; i < 20; i++) {
    p.win.dispatchEvent(new Event("pagehide"));
    p.doc.dispatchEvent(new Event("visibilitychange"));
  }
  same([seen().length, p.sent.filter((m) => m.type === "pageLeft").length], [2, 0], "events that the page made itself");
  p.browser(p.win, "pagehide");
  same(p.sent.filter((m) => m.type === "pageLeft").length, 1, "left");
  p.close();
});

Deno.test("page: a report about windows does not swallow the one about a copied command", async () => {
  const p = openPage();
  await p.say({ g: "popup", w: { url: "https://ads.example/x", click: true } });
  await p.say({ g: "clipboard" });
  same(p.events().map((m) => m.kind), ["popup", "clipboard"], "both");
  same(p.events()[0].top, "news.example", "with the site that it is from");
  p.close();
});

Deno.test("page: a new tab without a way back says so only when a window is always allowed", () => {
  const told = (o) => { const p = openPage(o); p.close(); return p.sent.filter((m) => m.type === "openedPage").length; };
  const stored = { windowAllow: { "news.example": ["shop.example"] } };
  const url = "https://shop.example/x";
  same(told({ url }), 0, "an ordinary new tab never wakes the worker");
  same(told({ url, stored: { windowAllow: {} } }), 0, "nothing is allowed any more");
  same(told({ url, stored }), 1, "with an allowed window, whatever the way that it came");
  same(told({ url: "https://www.youtube.com/watch?v=x", stored }), 1, "YouTube too");
  same(told({ url, stored, past: 2 }), 0, "a tab with a history");
  same(told({ url, stored, ancestors: ["https://news.example"] }), 0, "a frame");
});

Deno.test("page: a new tab closes itself only when nobody used it and it is in front", () => {
  const closed = ({ visible = true, used = false } = {}) => {
    const answers = [];
    const p = openPage({ url: "https://shop.example/x", stored: { windowAllow: { "news.example": ["shop.example"] } }, answers, used, hidden: !visible });
    p.close();
    answers[0]({ close: true });
    return p.win.shut === true;
  };
  same([closed(), closed({ visible: false }), closed({ used: true })], [true, false, false], "a script's window, a tab behind, a tab in use");
});

Deno.test("page: the allowed windows are those of the site in the address bar, also in a frame", async () => {
  const stored = { windowAllow: { "news.example": ["shop.example"], "player.example": ["other.example"] } };
  const look = async (o) => { const p = openPage({ stored, ...o }); await wait(20); p.close(); return p.flags.at(-1).windows; };
  same(await look({}), ["shop.example"], "the page");
  same(await look({ url: "https://player.example/", ancestors: ["https://mid.example", "https://news.example"] }), ["shop.example"], "a frame follows the top page");
  same(await look({ url: "https://player.example/", ancestors: ["https://unknown.example"] }), undefined, "the same frame on another site");
  same(await look({ url: "https://player.example/", ancestors: ["null"] }), undefined, "a top page without a name");
});

// ---- the worker ----

const from = (tabId, more = {}) => Object.assign({ id: EXT, tab: { id: tabId }, frameId: 0, documentId: "doc-" + tabId, url: "https://news.example/" }, more);
const say = (w, type, more, sender) => w.send(Object.assign({ source: "adgecko-general", type }, more), sender);
const report = (w, tabId, url, more = {}, sender) => say(w, "guardEvent", { kind: "popup", top: "news.example", window: { url, click: true, ...more } }, from(tabId, sender));
const ask = async (w, tabId, host) => (await say(w, "tabSignal", { tabId, host })).signal;
async function world(opts = {}) {
  const w = loadWorker(Object.assign({ store: { settings: settings(), siteOverrides: {} } }, opts));
  await until(() => w.button.look(0) !== "none", "the icon for all tabs");
  return w;
}
const stored = (w, tabId) => until(() => (w.session.tabSignals || {})[tabId], "an entry for tab " + tabId);

slow("worker: the newest three windows, each domain once, and a count of the rest", async () => {
  const w = await world();
  for (const u of ["https://a.one.example/1", "https://two.test/", "https://three.test/", "https://b.one.example/2", "https://four.test/", "https://five.test/"]) await report(w, 7, u);
  await until(() => ((w.session.tabSignals || {})[7] || {}).windows?.length === 5, "five domains");
  const s = await ask(w, 7);
  same([s.kind, s.windows.map((x) => x.host), s.more], ["popup", ["five.test", "four.test", "b.one.example"], 2], "newest first");
  same([s.windows[2].site, s.windows[2].url, s.windows[2].click], ["one.example", "https://b.one.example/2", true], "its domain and its newest address");
});

slow("worker: a page that floods it, or forges its report", async () => {
  const w = await world();
  for (let i = 0; i < 300; i++) report(w, 7, "https://a" + i + ".test/" + "x".repeat(3000), {}, { documentId: "doc-" + i });
  await stored(w, 7);
  await wait(400);
  const entry = w.session.tabSignals[7];
  assert(entry.windows.length <= 10 && JSON.stringify(entry).length < 60000, "kept small: " + entry.windows.length + ", " + JSON.stringify(entry).length);
  for (const [i, url] of ["javascript:void(0)", "data:text/html,x", "https://long.test/" + "a".repeat(9000)].entries()) {
    await report(w, 20 + i, url);
    await stored(w, 20 + i);
    same((await ask(w, 20 + i)).windows[0].url, "", "nothing to open: " + url.slice(0, 20));
  }
  await say(w, "guardEvent", { kind: "popup", window: "x" }, from(30));
  await stored(w, 30);
  same((await ask(w, 30)).windows, [], "no window at all");
  // Another extension, or a page that is not in a tab.
  await say(w, "guardEvent", { kind: "popup", window: { url: "https://x.test/" } }, { id: "z".repeat(32), tab: { id: 31 } });
  same(await say(w, "describeWindows", { hosts: ["x.test"] }, from(7)), undefined, "a page may not ask what is on the lists");
});

slow("worker: the card belongs to the site that it is from", async () => {
  const w = await world({ setTimeout: (fn, ms) => (ms <= 3000 ? setTimeout(fn, ms / 5) : 0) });
  await say(w, "guardEvent", { kind: "popup", leaving: true, top: "bad.example", window: { url: "https://evil.test/", click: true } }, from(7));
  await stored(w, 7);
  w.button.leave(7);
  await until(() => w.button.look(7) === "working+dot", "carried to the next page");
  same(await ask(w, 7, "bank.example"), null, "nothing on the page of another site");
  same([w.button.look(7), JSON.stringify(w.session.tabSignals).includes("evil")], ["working", false], "no dot, and the address is gone");
  await say(w, "guardEvent", { kind: "popup", top: "www.news.example", window: { url: "https://ads.test/", click: true } }, from(8));
  await stored(w, 8);
  same((await ask(w, 8, "news.example")).windows.length, 1, "the same site");
  same(await ask(w, 8, ""), null, "a page that Adgecko does not know");
});

slow("worker: a blocked command stays on the card, whatever the page reports after it", async () => {
  const w = await world();
  for (let i = 0; i < 9; i++) await report(w, 7, "https://a" + i + ".test/");
  await say(w, "guardEvent", { kind: "clipboard" }, from(7));
  await until(() => ((w.session.tabSignals || {})[7] || {}).kind === "clipboard", "heard after a flood");
  await report(w, 7, "https://ads.test/", {}, { documentId: "doc-b" });
  await wait(50);
  const s = await ask(w, 7);
  same([s.kind, s.windows.length], ["clipboard", 3], "both");
});

slow("worker: windows of two sites never stand on one card", async () => {
  const w = await world({ setTimeout: (fn, ms) => (ms <= 3000 ? setTimeout(fn, ms / 5) : 0) });
  const from8 = (top, url) => say(w, "guardEvent", { kind: "popup", top, window: { url, click: true } }, from(8, { documentId: top + url }));
  await from8("bad.example", "https://evil.test/");
  await stored(w, 8);
  await from8("", "https://frame.test/");
  await wait(50);
  same((await ask(w, 8, "bad.example")).windows.map((x) => x.host), ["evil.test"], "a frame that does not know its site takes nothing away");
  await from8("bank.example", "https://own.test/");
  await until(() => JSON.stringify(w.session.tabSignals).includes("own.test"), "the next one");
  same((await ask(w, 8, "bank.example")).windows.map((x) => x.host), ["own.test"], "only its own");
  await from8("forum.bank.example", "https://two.test/");
  await until(() => JSON.stringify(w.session.tabSignals).includes("two.test"), "from another host of the same site");
  same((await ask(w, 8, "www.bank.example")).windows.map((x) => [x.host, x.from]), [["two.test", "forum.bank.example"], ["own.test", "bank.example"]], "each with the host that opened it");
});

slow("worker: many frames with a blocked command do not fill the queue", async () => {
  const w = await world();
  let writes = 0;
  const set = w.chrome.storage.session.set;
  w.chrome.storage.session.set = (...a) => { writes++; return set(...a); };
  for (let i = 0; i < 300; i++) say(w, "guardEvent", { kind: "clipboard" }, from(7, { documentId: "frame" + i }));
  same((await ask(w, 7)).kind, "clipboard", "it is told");
  assert(writes <= 10, "writes: " + writes);
});

slow("worker: the icon follows the switches after a card of another site is dropped", async () => {
  const w = await world();
  await report(w, 7, "https://ads.test/");
  await stored(w, 7);
  same(await ask(w, 7, "other.example"), null, "dropped");
  same(w.button.look(7), "working", "ads are blocked here");
  same(w.session.tabSignals[7].lit, null, "it still follows the switches");
});

slow("worker: a page that says again and again that it is left or shown", async () => {
  const w = await world({ setTimeout: (fn, ms) => (ms <= 500 ? setTimeout(fn, ms / 10) : 0) });
  await report(w, 7, "https://ads.test/", { still: true });
  await stored(w, 7);
  let reads = 0;
  const get = w.chrome.storage.session.get;
  w.chrome.storage.session.get = (...a) => { reads++; return get(...a); };
  for (let i = 0; i < 2000; i++) {
    say(w, "pageLeft", {}, from(7));
    say(w, "pageSeen", { visible: true }, from(7));
  }
  await ask(w, 8);
  await wait(100);
  assert(reads < 10, "the queue of all tabs stays short: " + reads);
});

slow("worker: \"it did load\" counts only when the worker saw it", async () => {
  const w = await world();
  await report(w, 7, "https://ads.test/", { landed: true });
  await stored(w, 7);
  same((await ask(w, 7)).windows[0].landed, false, "the page only says so");
});

slow("worker: a window that its page cannot close any more closes itself, once it is judged", async () => {
  const w = await world({ setTimeout: (fn, ms) => (ms === 5000 ? setTimeout(fn, 300) : setTimeout(fn, ms)) });
  const land = async (url) => {
    const asked = say(w, "openedBlank", { top: "news.example" }, from(7));
    const page = say(w, "openedPage", {}, { id: EXT, tab: { id: 9, openerTabId: 7 }, frameId: 0, url });
    await asked;
    return page;
  };
  const ad = land("https://ads.test/long?x=1");
  await wait(20);
  await report(w, 7, "https://ads.test/", { landed: true });
  same(await ad, { close: true }, "blocked");
  same((await ask(w, 7)).windows[0].url, "https://ads.test/long?x=1", "with its whole address");
  const shop = land("https://shop.test/");
  await wait(20);
  await report(w, 7, "https://ads.test/", { landed: true }, { documentId: "d2" });
  same(await shop, { close: false }, "another website stays");
  // After a flood of other windows it is still heard, but only while a page waits.
  for (let i = 0; i < 12; i++) await report(w, 7, "https://a" + i + ".test/", {}, { documentId: "d3" });
  const last = land("https://late.test/");
  await wait(20);
  await report(w, 7, "https://late.test/", { landed: true }, { documentId: "d3" });
  same(await last, { close: true }, "after a flood");
  // "Open it" is the visitor's own.
  await say(w, "visitorOpens", { host: "own.test", tabId: 7 });
  say(w, "openedBlank", { top: "news.example" }, from(7));
  same(await say(w, "openedPage", {}, { id: EXT, tab: { id: 9, openerTabId: 7 }, frameId: 0, url: "https://own.test/" }), undefined, "not judged");
});

slow("worker: no answer about the lists is no \"not on any list\"", async () => {
  for (const name of ["getDynamicRules", "getSessionRules", "getEnabledRulesets"]) {
    const w = await world();
    w.chrome.declarativeNetRequest[name] = (cb) => { w.chrome.runtime.lastError = { message: "x" }; cb(undefined); w.chrome.runtime.lastError = undefined; };
    same(await say(w, "describeWindows", { hosts: ["a.test"] }), { ok: false }, name);
  }
});

slow("worker: a web page outside a tab gets no answer meant for the menu", async () => {
  const w = await world();
  same(await say(w, "describeWindows", { hosts: ["a.test"] }, { id: EXT, url: "https://news.example/" }), undefined, "a web page");
  same((await say(w, "describeWindows", { hosts: ["a.test"] }, { id: EXT, url: "chrome-extension://" + EXT + "/src/popup.html" })) !== undefined, true, "the menu");
});

slow("worker: the addresses go when the page is left, also when nobody asks", async () => {
  const w = await world({ setTimeout: (fn, ms) => (ms <= 500 ? setTimeout(fn, ms / 10) : 0) });
  await report(w, 7, "https://ads.test/", { still: true });
  await until(() => w.button.look(7) === "working+dot", "the dot");
  w.button.leave(7);
  await say(w, "pageLeft", {}, from(7));
  await until(() => !(w.session.tabSignals || {})[7], "the entry is gone");
  await report(w, 8, "https://ads.test/", { still: true });
  await until(() => w.button.look(8) === "working+dot", "the dot");
  w.button.leave(8);
  w.fireAlarm("gecko-refresh");
  await until(() => !(w.session.tabSignals || {})[8], "the refresh alarm looks, too");
  assert(!JSON.stringify(w.store).includes("ads.test"), "never on the disk");
});

slow("worker: a block at the moment the page is left keeps its address for the next page", async () => {
  const w = await world({ setTimeout: (fn, ms) => (ms <= 3000 ? setTimeout(fn, ms / 5) : 0) });
  await say(w, "guardEvent", { kind: "popup", leaving: true, top: "news.example", window: { url: "https://ads.test/x", click: true } }, from(7));
  await stored(w, 7);
  w.button.leave(7);
  await say(w, "pageLeft", {}, from(7));
  await until(() => w.button.look(7) === "working+dot", "the next page");
  same((await ask(w, 7)).windows.map((x) => x.url), ["https://ads.test/x"], "on the card");
});

slow("worker: what it knows about a website, from its own lists only", async () => {
  const packed = JSON.parse(Deno.readTextFileSync(new URL("../src/rules/threat-network.json", import.meta.url)));
  const bad = packed.find((r) => r.action.type === "block").condition.requestDomains[0];
  const general = JSON.parse(Deno.readTextFileSync(new URL("../src/rules/general-network.json", import.meta.url)));
  const ad = general.find((r) => r.action.type === "block" && r.condition.requestDomains && !r.condition.initiatorDomains).condition.requestDomains[0];
  // The fixture leaves the big file out.
  const listFetch = async (url) => new Response(url.endsWith("src/rules/threat-network.json") ? JSON.stringify(packed) : "");
  const whole = general.find((r) => r.action.type === "block" && /^\|\|[a-z0-9.-]+\^$/.test(r.condition.urlFilter || "") && !r.condition.initiatorDomains && (r.condition.resourceTypes || []).includes("main_frame")).condition.urlFilter.slice(2, -1);
  const w = await world({ listFetch });
  same((await say(w, "describeWindows", { hosts: [whole] })).about[whole], { bad: false, listed: true, stays: true }, "a host that a pattern blocks");
  const before = w.fetched.length;
  const about = (await say(w, "describeWindows", { hosts: [bad, "x." + ad, "plain.test", "<b>", 5] })).about;
  same([about[bad].bad, about["x." + ad].listed, about["plain.test"]], [true, true, { bad: false, listed: false, stays: false }], "malware, an ad host, nobody");
  assert(!("<b>" in about), "names only");
  assert(w.fetched.slice(before).every((u) => u.startsWith("chrome-extension://")), "nothing is asked on the internet: " + w.fetched.slice(before));
  const trusted = await world({ listFetch, store: { settings: settings(), siteOverrides: {}, threatAllowDomains: [bad] } });
  same((await say(trusted, "describeWindows", { hosts: [bad] })).about[bad].bad, false, "the visitor's own Never block");
});

slow("worker: an ad page that the visitor always allows here is not closed by its mark", async () => {
  const w = await world({ store: { settings: settings(), siteOverrides: {}, windowAllow: { "news.example": ["shop.test"] } } });
  const opened = (url) => say(w, "openedAd", { opener: true }, { id: EXT, tab: { id: 9, openerTabId: 7 }, frameId: 0, url });
  await say(w, "scriptWindow", { top: "news.example" }, from(7));
  same(await opened("https://www.shop.test/?x=clickadu"), { close: false }, "allowed");
  same(await opened("https://other.test/?x=clickadu"), { close: true }, "another domain");
  await until(() => ((w.session.tabSignals || {})[7] || {}).windows?.length, "reported");
  const [one] = (await ask(w, 7)).windows;
  same([one.host, one.landed, one.network], ["other.test", true, "Clickadu"], "the page that did load");
  await say(w, "scriptWindow", { top: "elsewhere.example" }, from(7));
  same(await opened("https://www.shop.test/?x=clickadu"), { close: true }, "not on another site");
  await say(w, "visitorOpens", { host: "www.shop.test" });
  same(await opened("https://www.shop.test/?x=clickadu"), { close: false }, "the visitor pressed Open it");
  await say(w, "visitorOpens", { host: "go.test", tabId: 7 });
  same(await opened("https://land.test/?x=clickadu"), { close: false }, "it went on to another address");
  same(await opened("https://land.test/?x=clickadu"), { close: true }, "once only");
  // A window with no opener tab, and two tabs that opened one a moment ago.
  const alone = (url) => say(w, "openedAd", { opener: true }, { id: EXT, tab: { id: 9 }, frameId: 0, url });
  await until(() => JSON.stringify(w.session.tabSignals).includes("land.test"), "told");
  const kept = JSON.stringify(w.session.tabSignals);
  await say(w, "scriptWindow", { top: "third.example" }, from(8));
  same(await alone("https://ads2.test/?x=clickadu"), { close: true }, "closed");
  await wait(50);
  same(JSON.stringify(w.session.tabSignals), kept, "but not told on a tab that may be the wrong one");
  await say(w, "scriptWindow", { top: "news.example" }, from(7));
  same(await alone("https://m.shop.test/?x=clickadu"), { close: false }, "one of them always allows it");
});

// ---- the breathing icon ----

// Timers of the worker run 100 times faster; `steps` counts drawn icons of a tab.
const fast = (fn, ms) => setTimeout(fn, ms / 100);
const steps = (w, tabId) => w.button.calls.filter(([what, tab]) => what === "icon" && tab === tabId).length;
const rests = async (w, tabId) => { await wait(40); const n = steps(w, tabId); await wait(80); return steps(w, tabId) === n; };

slow("breathing: it starts on a blocked click, keeps the dot, and stops when the popup opens", async () => {
  const w = await world({ setTimeout: fast });
  await report(w, 7, "https://ads.test/");
  await until(() => steps(w, 7) > 8, "it moves");
  const light = w.button.calls.filter(([what, tab]) => what === "icon" && tab === 7).slice(2, 10).map(([, , icon]) => JSON.stringify(Object.values(icon)[0].drawn));
  assert(new Set(light).size >= 3, "different pictures: " + new Set(light).size);
  same(w.button.look(7), "working+dot", "each with the gecko and the dot");
  await ask(w, 7);
  assert(await rests(w, 7), "still after the popup opened");
  same(w.button.look(7), "working", "seen: no dot");
});

slow("breathing: it ends with the still dot, and a page cannot keep it going", async () => {
  const w = await world({ setTimeout: (fn, ms) => setTimeout(fn, ms / 1000) });
  const real = Date.now;
  await report(w, 7, "https://ads.test/");
  await until(() => steps(w, 7) > 4, "it moves");
  try {
    Date.now = () => real() + 4 * 60000;
    await report(w, 7, "https://more.test/", {}, { documentId: "doc-b" });
    await wait(50);
    assert(!(await rests(w, 7)), "after 4 minutes it still moves");
    Date.now = () => real() + 5.1 * 60000;
    await report(w, 7, "https://again.test/", {}, { documentId: "doc-c" });
    assert(await rests(w, 7), "5 minutes from the first block, not from the last");
  } finally {
    Date.now = real;
  }
  same(w.button.look(7), "working+dot", "the still dot");
});

slow("breathing: not in a hidden tab, not after the page is left, not without a click, not when it is switched off or movement is not wanted", async () => {
  const w = await world({ setTimeout: fast });
  await report(w, 7, "https://ads.test/");
  await until(() => steps(w, 7) > 4, "it moves");
  await say(w, "pageSeen", { visible: false }, from(7));
  assert(await rests(w, 7), "hidden");
  same(w.button.look(7), "working+dot", "with the dot");
  const n = steps(w, 7);
  await say(w, "pageSeen", { visible: true }, from(7));
  await until(() => steps(w, 7) > n + 4, "shown again");
  w.button.leave(7);
  await wait(60);
  assert(await rests(w, 7), "left");
  same(w.button.look(7), "working", "the next page has the ordinary icon");
  await report(w, 8, "https://ads.test/", { click: false });
  await stored(w, 8);
  assert(await rests(w, 8), "a window that came by itself");
  await report(w, 9, "https://ads.test/", { still: true });
  await stored(w, 9);
  assert(await rests(w, 9), "less movement");
  const off = await world({ setTimeout: fast, store: { settings: settings(), siteOverrides: {}, iconBreathes: false } });
  await report(off, 7, "https://ads.test/");
  await stored(off, 7);
  assert(await rests(off, 7), "switched off");
  same(off.button.look(7), "working+dot", "the dot stays");
  // The visitor's own pick counts more than the system's general one.
  const on = await world({ setTimeout: fast, store: { settings: settings(), siteOverrides: {}, iconBreathes: true } });
  await report(on, 7, "https://ads.test/", { still: true });
  await until(() => steps(on, 7) > 4, "switched on by hand");
});

slow("breathing: it goes on in a tab that is shown again after Chrome stopped the worker", async () => {
  const one = await world({ setTimeout: fast });
  await report(one, 7, "https://ads.test/");
  await until(() => steps(one, 7) > 2, "it moves");
  await say(one, "pageSeen", { visible: false }, from(7));
  assert(await rests(one, 7), "hidden");
  const two = loadWorker({ store: one.store, session: one.session, button: one.button, setTimeout: fast });
  const n = steps(two, 7);
  await say(two, "pageSeen", { visible: true }, from(7));
  await until(() => steps(two, 7) > n + 4, "it moves again");
  await ask(two, 7);
  await say(two, "pageSeen", { visible: true }, from(7));
  assert(await rests(two, 7), "but not when the visitor has seen it");
});

slow("breathing: switched off in Settings while it runs", async () => {
  const w = await world({ setTimeout: fast });
  await report(w, 7, "https://ads.test/");
  await until(() => steps(w, 7) > 4, "it moves");
  await new Promise((r) => w.chrome.storage.local.set({ iconBreathes: false }, r));
  assert(await rests(w, 7), "still at once");
  same(w.button.look(7), "working+dot", "the dot stays");
});

slow("Firefox: a tab that the background page closed stands on the card too, and an allowed one stays open", async () => {
  const w = loadFirefoxBackground({ local: { settings: settings(), siteOverrides: {}, windowAllow: { "news.example": ["shop.test"] } } });
  await w.platform.ready;
  await until(() => w.toolbar.look(1) !== "none", "the icon for all tabs");
  w.popups.relay.signal(1, "popup", { url: "https://ads.test/x", click: true }, "news.example");
  await until(() => w.toolbar.look(1) === "working+dot", "the dot");
  same((await w.send({ source: "adgecko-general", type: "tabSignal", tabId: 1 })).signal.windows.map((x) => x.host), ["ads.test"], "the card");
});

slow("Firefox: an empty window on a site with an allowed domain is judged by its page too", async () => {
  const w = loadFirefoxBackground({ local: { settings: settings(), siteOverrides: {}, windowAllow: { "news.example": ["shop.example"] } } });
  await w.platform.ready;
  const tell = (type, tab, url, more) => w.send({ source: "adgecko-general", type, ...more }, { id: "@adgecko.test", tab, url, frameId: 0 });
  same(await tell("openedBlank", { id: 5 }, "https://other.example/", { top: "other.example" }), { host: null }, "a site without one: Firefox closes tabs itself");
  const first = tell("openedBlank", { id: 7 }, "https://news.example/", { top: "news.example" }); // and the page comes at once
  tell("openedPage", { id: 20, openerTabId: 7 }, "https://shop.example/x");
  same(await first, { host: "shop.example" }, "the page that asked hears it");
});

slow("breathing: a hidden tab that goes to another page breathes again at the next blocked window", async () => {
  for (const order of ["left first", "title first"]) {
    const w = await world({ setTimeout: fast });
    await report(w, 7, "https://ads.test/");
    await until(() => steps(w, 7) > 4, "it moves");
    if (order === "title first") w.button.leave(7);
    await say(w, "pageSeen", { visible: false }, from(7));
    await say(w, "pageLeft", {}, from(7));
    w.button.leave(7);
    await wait(60);
    await report(w, 7, "https://more.test/", {}, { documentId: "doc-next" });
    const n = steps(w, 7);
    await until(() => steps(w, 7) > n + 4, "the next page, " + order);
  }
});

slow("breathing: the next page's icon follows the switches, also after the last picture of the page before", async () => {
  for (const on of [true, false]) {
    const w = await world({ setTimeout: fast, store: { settings: settings(on ? {} : { network: false }), siteOverrides: {} } });
    await report(w, 7, "https://ads.test/");
    await until(() => steps(w, 7) > 4, "it moves");
    w.button.leave(7);
    // On a busy PC a picture of the page before can still come: the end counts.
    await until(async () => (await rests(w, 7)) && w.button.look(7) === (on ? "working" : "off"), "the next page, still, with its own icon");
    await new Promise((r) => w.chrome.storage.local.set({ settings: settings({ network: !on }) }, r));
    await until(() => w.button.look(8) === (on ? "off" : "working"), "every other tab");
    await until(() => w.button.look(7) === (on ? "off" : "working"), "this tab too, from " + (on ? "on to off" : "off to on"));
  }
});

slow("breathing: a late last picture does not stay on the next page of a hidden tab", async () => {
  const w = await world({ setTimeout: fast });
  await report(w, 7, "https://ads.test/");
  await until(() => steps(w, 7) > 4, "it moves");
  await say(w, "pageSeen", { visible: false }, from(7));
  await until(() => rests(w, 7), "hidden");
  const [, , picture] = w.button.calls.filter(([what, tab]) => what === "icon" && tab === 7).at(-1);
  w.button.leave(7);
  w.chrome.action.setIcon({ tabId: 7, imageData: picture });
  same(w.button.look(7), "working+dot", "the late picture");
  await say(w, "pageLeft", {}, from(7));
  await until(() => w.button.look(7) === "working", "the next page's own icon");
});

slow("breathing: not in a tab that is hidden already when the report comes", async () => {
  const still = async (w, label) => { await wait(60); const n = steps(w, 7); await wait(150); assert(steps(w, 7) - n <= 1, label + ": " + (steps(w, 7) - n) + " pictures"); };
  // The page says so with the report.
  const w = await world({ setTimeout: fast });
  await say(w, "guardEvent", { kind: "popup", top: "news.example", hidden: true, window: { url: "https://ads.test/", click: true } }, from(7));
  await stored(w, 7);
  await still(w, "hidden before");
  same(w.button.look(7), "working+dot", "the dot is there");
  await say(w, "pageSeen", { visible: true }, from(7));
  await until(() => steps(w, 7) > 8, "it breathes when the tab is shown");
  // Both words arrive together.
  const both = await world({ setTimeout: fast });
  say(both, "guardEvent", { kind: "popup", top: "news.example", hidden: false, window: { url: "https://ads.test/", click: true } }, from(7));
  say(both, "pageSeen", { visible: false }, from(7));
  await stored(both, 7);
  await still(both, "hidden at the same moment");
  // The page is left, which hides it too: the next page of the tab is in front.
  const next = await world({ setTimeout: fast });
  await say(next, "pageSeen", { visible: false }, from(7));
  await say(next, "pageLeft", {}, from(7));
  await say(next, "pageSeen", { visible: false }, from(7));
  await report(next, 7, "https://ads.test/");
  await until(() => steps(next, 7) > 8, "the next page breathes");
});

Deno.test("page: a report says whether the page is hidden", async () => {
  for (const hidden of [false, true]) {
    const p = openPage({ hidden });
    await p.say({ g: "popup", w: { url: "https://ads.example/x", click: true } });
    same(p.events().map((m) => m.hidden), [hidden], "hidden: " + hidden);
    p.close();
  }
  // An ad tab that the worker closes later: this page is told about it, too.
  const p = openPage();
  await p.say({ script: true });
  p.doc.visibilityState = "hidden";
  p.browser(p.doc, "visibilitychange");
  same(p.sent.filter((m) => m.type === "pageSeen").map((m) => m.visible), [false], "after a window of a script");
  p.close();
});

// ---- the card in the popup ----

const card = async (windows, { about = {}, more = 0, stored = {}, storage, kind = "popup" } = {}) => {
  const p = await openPopup({ pageHref: "https://news.example/", stored: { popupWelcomed: true, ...stored }, storage, signal: { kind, at: 1, windows, more }, about });
  const rows = () => p.el["popup-list"].children.map((li) => ({
    host: li.children[0].textContent, strong: li.querySelector("strong").textContent, what: li.children[1].textContent,
    buttons: li.children[2].children.filter((b) => !b.hidden),
  }));
  return Object.assign(p, { rows, words: () => rows().map((r) => [r.host, r.what, r.buttons.map((b) => b.textContent)]) });
};
const win = (host, more = {}) => ({ host, site: host.split(".").slice(-2).join("."), url: "https://" + host + "/x", click: true, landed: false, network: "", ...more });
const NOBODY = { bad: false, listed: false, stays: false };

Deno.test("card: right below the header, with the domain, what it is, and two choices", async () => {
  const body = popupHtml.slice(popupHtml.indexOf("</header>"));
  assert(/^<\/header>\s*(<!--[\s\S]*?-->\s*)?<section id="popup-card"/.test(body), "the first thing below the header");
  const p = await card([win("go.shop.test")], { about: { "go.shop.test": NOBODY } });
  same([p.el["popup-card"].hidden, p.el["popup-title"].textContent], [false, "Blocked on your click"], "the title");
  same(p.words(), [["go.shop.test", "Not on any list. May lead elsewhere.", ["Open it", "Always allow"]]], "the row");
  same(p.rows()[0].strong, "shop.test", "the domain stands out");
  same(p.rows()[0].buttons.map((b) => b.attrs["aria-label"]), ["Open it: shop.test", "Always allow shop.test from this site"], "for a screen reader, each with the words on the button");
});

Deno.test("card: what Adgecko knows about the website", async () => {
  const say = async (w, about) => (await card([w], { about: { [w.host]: { ...NOBODY, ...about } } })).words()[0].slice(1);
  const both = ["Open it", "Always allow"];
  same(await say(win("a.test", { landed: true }), {}), ["Not on any list.", both], "it did load, so this is the website");
  same(await say(win("a.test"), { listed: true }), ["On the ad lists. May lead elsewhere.", both], "an ad host");
  same(await say(win("a.test", { network: "Clickadu", landed: true }), {}), ["Ad network: Clickadu.", both], "a known network");
  same(await say(win("a.test"), { bad: true, listed: true, stays: true }), ["Known bad site, on the list of malware and scams. It stays closed.", []], "malware: nothing to press");
  same(await say(win("a.test"), { listed: true, stays: true }), ["On the ad lists, so its page stays blocked. To open it anyway, use Never block in Settings.", []], "a button would do nothing");
  same(await say(win("a.test", { url: "" }), {}), ["Not on any list. May lead elsewhere.", ["Always allow"]], "no address to open");
});

Deno.test("card: a window without an address, a window without a click, one with more behind it, an old worker", async () => {
  const none = await card([win("x.test", { host: "", site: "", url: "" })]);
  same(none.words(), [["Unknown website", "It was closed before it had an address.", []]], "no address");
  const alone = await card([win("a.test", { click: false })], { about: { "a.test": NOBODY } });
  same(alone.el["popup-title"].textContent, "Pop-up blocked", "nobody clicked");
  const many = await card([win("a.test"), win("b.test"), win("c.test")], { more: 4 });
  same([many.rows().length, many.el["popup-rest"].textContent], [3, "And 4 more"], "three and a count");
  const old = await openPopup({ pageHref: "https://news.example/", stored: { popupWelcomed: true }, signal: { kind: "popup", at: 1 } });
  same([old.el["popup-card"].hidden, old.el["popup-title"].textContent], [false, "Pop-up blocked"], "no windows known");
});

Deno.test("card: nothing can be pressed until it is known whether the website is bad", async () => {
  const p = await card([win("a.test")], { about: null });
  same(p.rows()[0].buttons.map((b) => b.disabled), [true, true], "no answer yet");
});

Deno.test("card: the lists cannot be read", async () => {
  const p = await card([win("a.test")], { about: "failed" });
  same([p.rows()[0].what, p.rows()[0].buttons.map((b) => b.disabled)], ["Adgecko couldn’t check its lists. Open this menu again.", [true, true]], "it says why the buttons are off");
});

Deno.test("card: text of a page is text only, and nothing opens without a click", async () => {
  const odd = win("a.test", { url: "javascript:void(0)" });
  const p = await card([odd], { about: { "a.test": NOBODY } });
  same(p.opened, [], "opened by itself");
  same(p.rows()[0].buttons.map((b) => b.textContent), ["Always allow"], "not a web address: no Open");
  const src = Deno.readTextFileSync(new URL("../src/popup.js", import.meta.url));
  assert(!/innerHTML|outerHTML|insertAdjacentHTML/.test(src), "no HTML from data");
});

Deno.test("card: Open it opens that address in a new tab that has no way back; the worker leaves it alone", async () => {
  const p = await card([win("a.test")], { about: { "a.test": NOBODY } });
  await p.rows()[0].buttons[0].fire("click");
  same(p.opened, [["https://a.test/x", "_blank", "noopener,noreferrer"]], "opened");
  assert(p.background.some((m) => m.type === "visitorOpens" && m.host === "a.test"), "the worker knows that it was the visitor");
});

Deno.test("card: Always allow covers the domain on this site only, and can be undone at once", async () => {
  const storage = { popupWelcomed: true, windowAllow: { "other.example": ["b.test"] } };
  const p = await card([win("go.a.test")], { about: { "go.a.test": NOBODY }, storage });
  await p.rows()[0].buttons[1].fire("click");
  same(storage.windowAllow, { "other.example": ["b.test"], "news.example": ["a.test"] }, "saved");
  same(storage.siteOverrides, undefined, "the pop-up guard of the site stays on");
  same(p.words(), [["go.a.test", "Always allowed from this site. Click the link again.", ["Open it", "Undo"]]], "says so");
  await p.rows()[0].buttons[1].fire("click");
  same(storage.windowAllow, { "other.example": ["b.test"] }, "undone");
  same(p.rows()[0].buttons[1].textContent, "Always allow", "as before");
});

Deno.test("card: carried over to another host of the site, Always allow is for the host that opened the window", async () => {
  const storage = { popupWelcomed: true };
  const p = await card([win("a.test", { from: "forum.news.example" }), win("b.test", { from: "www.news.example" })], { about: { "a.test": NOBODY, "b.test": NOBODY }, storage });
  same(p.words().map((r) => r[1]), ["From forum.news.example. Not on any list. May lead elsewhere.", "Not on any list. May lead elsewhere."], "it names the other host; www. is the same site");
  same(p.rows()[0].buttons[1].attrs["aria-label"], "Always allow a.test from forum.news.example", "for a screen reader");
  await p.rows()[0].buttons[1].fire("click");
  same(storage.windowAllow, { "forum.news.example": ["a.test"] }, "saved for the page that opened it");
  same(p.words()[0].slice(1), ["Always allowed from forum.news.example. Click the link there again.", ["Open it", "Undo"]], "says where");
  await p.rows()[0].buttons[1].fire("click");
  same(storage.windowAllow, {}, "undone");
});

// ---- settings ----

Deno.test("settings: each allowed window can be blocked again, and that can be undone", async () => {
  const p = await openSettings({ windowAllow: { "news.example": ["a.test", "b.test"], "x.example": ["a.test"] } });
  const rows = () => p.rows().map((r) => [r.host, r.what, r.button.textContent]);
  same(rows(), [["news.example", "Opens windows to a.test", "Block again"], ["news.example", "Opens windows to b.test", "Block again"], ["x.example", "Opens windows to a.test", "Block again"]], "one row each");
  same(p.rows()[1].button.attrs["aria-label"], "Block again: windows from news.example to b.test", "for a screen reader");
  await p.press(p.rows()[1].button);
  same(p.storage.windowAllow, { "news.example": ["a.test"], "x.example": ["a.test"] }, "only that one");
  same(rows()[1], ["news.example", "Windows to b.test blocked again", "Undo"], "says so");
  await p.press(p.rows()[1].button);
  same(p.storage.windowAllow["news.example"].slice().sort(), ["a.test", "b.test"], "back");
  await p.press(p.rows()[2].button);
  same(p.storage.windowAllow["x.example"], undefined, "no empty rest");
});

Deno.test("settings: a switch for the breathing icon, on by default", async () => {
  const p = await openSettings({});
  same(p.el["icon-breathes"].checked, true, "on");
  await p.tick(p.el["icon-breathes"], false);
  same(p.storage.iconBreathes, false, "saved");
  same((await openSettings({ iconBreathes: false })).el["icon-breathes"].checked, false, "kept");
  const matchMedia = (q) => ({ matches: /reduce/.test(q) });
  same((await openSettings({}, { extra: { matchMedia } })).el["icon-breathes"].checked, false, "off at first when the system asks for less movement");
  same((await openSettings({ iconBreathes: true }, { extra: { matchMedia } })).el["icon-breathes"].checked, true, "the visitor's pick stays");
});
