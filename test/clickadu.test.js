// The ad network Clickadu (the owner's word, 2026-12-25: ban it completely): a
// tab that a page opened is closed when its address belongs to the network or
// carries its name in a parameter. An address that a person typed, a bookmark,
// a web search for the word and a link to an article about it keep working.
import "../src/settings/features.js";
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import flagsSource from "../src/settings/flags.js" with { type: "text" };
import { unwrapMain } from "./fixtures/main-source.mjs";
import { loadWorker } from "./fixtures/fake-chrome-worker.js";
import { loadFirefoxBackground } from "./fixtures/fake-firefox.js";

function assert(condition, label) { if (!condition) throw new Error(label || "assert failed"); }
const F = globalThis.GeckoFeatures;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const guardOf = (env) => { const api = {}; new Function(`${unwrapMain(popupsSource)}\nreturn installPopupGuard;`)()(api); if (env) api.install(env); return api; };

const ADS = [
  "https://clickadu.com/", "https://www.clickadu.net/x", "https://a.b.clickadu.io/", "https://clickadu.tech/?a=1",
  "https://shop.example/?utm_campaign=pu_pip_clickadu_1", "https://shop.example/x?a=1&clickid_clickadu=5#x", "https://shop.example/?src=CLICKADU",
];
const FINE = [
  "https://shop.example/", "https://search.example/?q=clickadu", "https://search.example/search?hl=en&query=clickadu+review", "https://search.example/?p=clickadu&x=1",
  "https://blog.example/how-to-block-clickadu", "https://blog.example/clickadu/?utm_source=mail", "https://blog.example/#clickadu", "https://notclickadu.example/",
  "https://share.example/?url=https%3A%2F%2Fblog.example%2Fclickadu&title=clickadu", "about:blank", "", "x", null,
];

Deno.test("clickadu: its hosts and its name in a parameter, not a search, an article or a share address", () => {
  const guard = guardOf();
  for (const url of ADS) assert(F.isAdAddress(url) && guard.isAdAddress(url), "an ad: " + url);
  for (const url of FINE) assert(!F.isAdAddress(url) && !guard.isAdAddress(url), "not an ad: " + url);
});

Deno.test("clickadu: the page guard opens no such window, also from a button; other windows open", () => {
  const opened = [];
  let signals = 0;
  const listeners = {};
  const win = { open: (u) => { opened.push(u); return { closed: false }; }, addEventListener: (t, f) => { (listeners[t] ||= []).push(f); } };
  win.top = win;
  guardOf({ window: win, document: { baseURI: "https://news.example/" }, navigator: { userActivation: { isActive: true } }, location: { href: "https://news.example/", hostname: "news.example" }, flagOn: () => true, signal: () => { signals++; } });
  const button = { closest: () => ({}) };
  for (const type of ["pointerdown", "click"]) for (const f of listeners[type]) f({ isTrusted: true, target: button });
  assert(win.open(ADS[4]) === null && win.open(ADS[0]) === null && opened.length === 0 && signals === 2, JSON.stringify(opened));
  assert(win.open("https://search.example/?q=clickadu") !== null && win.open("/search?tag=clickadu") !== null, "a search, and the page's own site");
});

Deno.test("clickadu: the worker hears of an empty window and of one without a handle, not of a page of the site itself", () => {
  let notes = 0;
  const listeners = {};
  let handle = { closed: false };
  const win = { open: () => handle, addEventListener: (t, f) => { (listeners[t] ||= []).push(f); } };
  win.top = win;
  guardOf({ window: win, document: { baseURI: "https://news.example/" }, navigator: { userActivation: { isActive: true } }, location: { href: "https://news.example/", hostname: "news.example" }, flagOn: () => true, signal() {}, note: () => { notes++; } });
  const click = () => { for (const type of ["pointerdown", "click"]) for (const f of listeners[type]) f({ isTrusted: true, target: { closest: () => ({}) } }); };
  for (const [args, more] of [[["about:blank"], 1], [[], 1], [["/next"], 0]]) {
    const before = notes;
    click();
    win.open(...args);
    assert(notes - before === more, JSON.stringify(args) + ": " + (notes - before));
  }
  handle = null;
  click();
  win.open("https://go.example/1", "_blank", "noopener");
  assert(notes === 3, "without a handle: " + notes);
});

const worker = async () => {
  const w = loadWorker({ store: { settings: { v: 2, enabled: true, features: {} } } });
  await wait(100);
  const say = (type, tab, url, more = {}) => w.send({ source: "adgecko-general", type, ...more }, { id: w.chrome.runtime.id, tab, frameId: 0, url });
  return { w, say };
};

Deno.test("clickadu: a tab that a script of another tab just opened is told to close, no other", async () => {
  const { say } = await worker();
  const ask = async (tab, url, more) => (await Promise.race([say("openedAd", tab, url, more), wait(1200)]))?.close === true;
  assert(!await ask({ id: 20, openerTabId: 7 }, ADS[4]), "a link of the page: no script opened a window");
  say("scriptWindow", { id: 7 }, "https://news.example/");
  assert(await ask({ id: 21, openerTabId: 7 }, ADS[4]), "opened by the script");
  assert(!await ask({ id: 22, openerTabId: 8 }, ADS[4]), "opened from another tab");
  assert(!await ask({ id: 23, openerTabId: 7 }, "https://shop.example/"), "another address");
  assert(!await ask({ id: 24 }, ADS[4]), "typed, or a bookmark");
  assert(await ask({ id: 25 }, ADS[4], { opener: true }), "a window of its own has no opener tab, but its page has an opener");
});

// src/settings/flags.js in the top frame of a page.
function relay({ href, opener = null, length = 1, close = true }) {
  const sent = [];
  let closed = 0;
  const g = {
    window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, opener, close() { closed++; } },
    location: { hostname: new URL(href).hostname, href }, history: { length }, document: { scripts: [], addEventListener() {}, querySelector: () => null },
    MessageChannel: class { constructor() { this.port1 = { postMessage() {} }; this.port2 = {}; } },
    MessageEvent: class { constructor(type, o) { Object.assign(this, { type }, o); } }, MutationObserver: class { observe() {} disconnect() {} },
    chrome: {
      runtime: { id: "x", getManifest: () => ({ version: "1", content_scripts: [] }), sendMessage: (m, cb) => { sent.push(m); if (cb) cb(m.type === "openedAd" ? { close } : undefined); } },
      storage: { local: { get: (_k, cb) => cb({}) }, onChanged: { addListener() {} } },
    },
  };
  g.window.top = g.window;
  new Function(...Object.keys(g), flagsSource)(...Object.values(g));
  return { asked: sent.some((m) => m.type === "openedAd"), closed };
}

Deno.test("clickadu: the page in a new tab asks once and closes on a yes; a page with a history asks nothing", () => {
  const yes = relay({ href: ADS[4] });
  assert(yes.asked && yes.closed === 1, "new tab without an opener");
  assert(relay({ href: ADS[4], opener: {}, length: 3 }).closed === 1, "a window that a script moved on");
  assert(relay({ href: ADS[4], close: false }).closed === 0, "no");
  assert(!relay({ href: ADS[4], length: 2 }).asked, "typed in a tab that showed a page");
  assert(!relay({ href: "https://search.example/?q=clickadu", opener: {} }).asked, "a search");
});

Deno.test("clickadu, Firefox: closed at any step of its redirects, unless the person clicked a link to it", async () => {
  const page = "https://news.example/story";
  const run = async (urls, { kind = "control", links = [], typed = false } = {}) => {
    const w = loadFirefoxBackground({ worker: false, rulesetList: [], local: { settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} } });
    await w.platform.ready;
    await w.popups.ready;
    w.openTab({ id: 1, url: page }, true);
    w.send({ source: "adgecko-fx", type: "gesture", kind, links }, { id: w.api.runtime.id, frameId: 0, url: page, tab: { id: 1, url: page } });
    w.openTab({ id: 2, windowId: 1, openerTabId: 1 });
    let stopped = false;
    for (const url of urls) {
      const details = { url, type: "main_frame", tabId: 2, frameId: 0, requestId: "r" };
      if (!typed) details.originUrl = page;
      stopped = (await w.request(details))?.cancel === true;
      if (stopped) break;
    }
    await w.idle();
    return stopped;
  };
  assert(await run([ADS[4]]), "the first address");
  assert(await run(["https://go.example/1", ADS[5], "https://shop.example/"]), "in the middle");
  assert(await run([ADS[4]], { kind: "link", links: ["shop2.example"] }), "beside a link to another site");
  assert(!await run([ADS[4]], { kind: "link", links: ["shop.example"] }), "a link to it");
  assert(!await run([ADS[4]], { typed: true }), "typed");
  assert(!await run(["https://search.example/?q=clickadu"]), "a search");
});
