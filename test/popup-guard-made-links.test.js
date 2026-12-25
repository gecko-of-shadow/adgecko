// The pop-up guard judges every way of opening a window from a page, not only
// window.open (blocking audit of 2026-12, step 3): links that a script makes or
// clicks, forms, an invisible link over the page, an ad window next to the
// window of a clicked link, and a page that goes to an ad behind a new window.
// The same tricks in a real browser: scripts/block-bench-popups.mjs.
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import flagsSource from "../src/settings/flags.js" with { type: "text" };
import "../src/settings/features.js";
import { unwrapMain } from "./fixtures/main-source.mjs";
import { loadWorker } from "./fixtures/fake-chrome-worker.js";

const loadPop = () => { const api = {}; new Function(`${unwrapMain(popupsSource)}\nreturn installPopupGuard;`)()(api); return api; };
function assert(condition, label) { if (!condition) throw new Error(label || "assert failed"); }
const AD = "https://ads.example/x";
const tick = () => new Promise((r) => setTimeout(r, 5));

// A small page: elements with attributes and a parent, the prototypes that the
// guard wraps, and clicks that end in an opened window as in a browser.
function setup({ on = true, oneWindowPerClick = false } = {}) {
  const opened = [];
  const listeners = {};
  let signals = 0;
  let t = 10000;
  let handlers = [];
  const asks = [];
  class Element {
    constructor(tag, attrs = {}, parent = null) { this.localName = tag; this.attrs = attrs; this.parent = parent; this.childElementCount = 0; this.textContent = attrs.text || ""; this.style = { setProperty: (k, v) => { this.style[k] = v; } }; this.box = { width: 100, height: 20 }; this.look = { opacity: "1", position: "static", backgroundImage: "none", backgroundColor: "rgba(0, 0, 0, 0)" }; }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    getBoundingClientRect() { return this.box; }
    closest(sel) {
      for (let n = this; n; n = n.parent) {
        for (const s of sel.split(",")) {
          const m = /^([a-z]*)(?:\[([a-z]+)(?:=([a-z]+))?\])?$/.exec(s.trim());
          if (m && (!m[1] || m[1] === n.localName) && (!m[2] || (m[3] ? n.attrs[m[2]] === m[3] : m[2] in n.attrs))) return n;
        }
      }
      return null;
    }
  }
  class HTMLElement extends Element {
    click() { fire(this, false); }
  }
  class HTMLFormElement extends HTMLElement {
    submit() { opened.push(this.attrs.action); }
  }
  const event = (type, target, trusted) => ({ type, target, isTrusted: trusted, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, composedPath: () => [target] });
  const dispatch = (e) => { for (const f of listeners[e.type] || []) f(e); return e; };
  // A click event, the page's handlers, then the link itself.
  function fire(target, trusted) {
    const e = dispatch(event("click", target, trusted));
    for (const h of handlers) h(e);
    const a = target.closest("a[href]");
    // Chrome opens one window for each click: after a window.open the link's own
    // window does not come any more (measured, Chromium 159).
    if (a && !e.defaultPrevented && !(oneWindowPerClick && trusted && opened.length)) opened.push(a.attrs.href);
    return e;
  }
  const nav = {};
  const win = {
    Element, HTMLElement, HTMLFormElement, innerWidth: 1000, innerHeight: 800,
    open: (u) => { const w = { url: u, closed: false, close() { w.closed = true; opened.splice(opened.indexOf(u), 1); }, location: { replace(to) { opened[opened.indexOf(u)] = to; } } }; opened.push(u); return w; },
    addEventListener: (type, f) => { (listeners[type] ||= []).push(f); },
    getComputedStyle: (el) => el.look,
    navigation: { addEventListener: (type, f) => { nav[type] = f; } },
  };
  win.top = win;
  const activation = { isActive: false };
  const g = loadPop();
  let answer = null;
  g.install({
    window: win, document: { baseURI: "https://news.example/", querySelector: () => null }, navigator: { userActivation: activation },
    location: { href: "https://news.example/", hostname: "news.example" }, now: () => t, flagOn: () => on, signal: () => { signals++; },
    ask: (host) => asks.push(host), onAnswer: (f) => { answer = f; }, oneWindowPerClick,
  });
  return {
    win, opened, asks, answer: (h) => answer(h), signals: () => signals, advance: (ms) => { t += ms; },
    el: (tag, attrs, parent) => new HTMLElement(tag, attrs, parent),
    form: (attrs) => new HTMLFormElement("form", attrs),
    onClick: (h) => { handlers = [h]; },
    click: (target) => { activation.isActive = true; for (const type of ["pointerdown", "mousedown"]) dispatch(event(type, target, true)); return fire(target, true); },
    submit: (form) => dispatch(event("submit", form, true)),
    go: (url, userInitiated = false) => { const e = { destination: { url }, userInitiated, cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; nav.navigate(e); return e.defaultPrevented; },
  };
}
const text = (s) => s.el("p");

Deno.test("made link: a click on plain text opens no ad window through link.click()", () => {
  const s = setup();
  s.onClick((e) => { if (e.isTrusted) s.el("a", { href: AD, target: "_blank" }).click(); });
  s.click(text(s));
  assert(s.opened.length === 0 && s.signals() === 1, JSON.stringify(s.opened));
});

Deno.test("made link: also one that is clicked by a script event, and one inside the link", () => {
  const s = setup();
  s.click(text(s));
  const link = s.el("a", { href: AD, target: "_BLANK" });
  s.el("span", {}, link).click();
  assert(s.opened.length === 0, "a click on the span in the link: " + s.opened);
});

Deno.test("made link: a button may open one; downloads, same-site links, sign-in and links in the same tab are not touched", () => {
  const s = setup();
  s.click(s.el("button"));
  s.el("a", { href: AD, target: "_blank" }).click();
  assert(s.opened.length === 1, "the first window of a button");
  s.el("a", { href: "https://two.example/", target: "_blank" }).click();
  assert(s.opened.length === 1, "the second window of a button");
  s.click(text(s));
  const free = [
    { href: "blob:https://news.example/1", target: "_blank" }, { href: "https://files.example/a.zip", target: "_blank", download: "" },
    { href: "/next", target: "_blank" }, { href: "https://accounts.google.com/x", target: "_blank" }, { href: "https://other.example/" }, { href: "mailto:a@b.example", target: "_blank" },
  ];
  for (const attrs of free) {
    const before = s.opened.length;
    s.el("a", attrs).click();
    assert(s.opened.length === before + 1, "blocked: " + JSON.stringify(attrs));
  }
});

Deno.test("made link: a handler that opens the link's window itself counts once", () => {
  const s = setup();
  const link = s.el("a", { href: "https://shop.example/", target: "_blank" });
  s.onClick((e) => { if (e.target === link) { e.preventDefault(); s.win.open("https://shop.example/"); } });
  s.click(s.el("button"));
  link.click();
  assert(s.opened.length === 1 && s.signals() === 0, JSON.stringify(s.opened));
});

Deno.test("form: a click on plain text sends no form into a new window; a button does", () => {
  const s = setup();
  const form = s.form({ action: AD, target: "_blank" });
  s.click(text(s));
  form.submit();
  assert(s.opened.length === 0, "submit()");
  assert(s.submit(form).defaultPrevented, "requestSubmit() and a made submit button");
  s.form({ action: AD }).submit();
  assert(s.opened.length === 1, "a form in the same tab is not judged");
  s.click(s.el("button"));
  assert(!s.submit(form).defaultPrevented, "a real button");
  form.submit();
  assert(s.opened.length === 2, "a real button, submit()");
});

Deno.test("invisible link over the page: the click opens nothing, and the next click reaches the page", () => {
  const s = setup();
  const layer = (over) => { const l = s.el("a", { href: AD, target: "_blank" }); l.box = { width: 1000, height: 800 }; Object.assign(l.look, { position: "fixed", opacity: "0" }, over); return l; };
  const l = layer({});
  assert(s.click(l).defaultPrevented && s.opened.length === 0 && s.signals() === 1, "opacity 0");
  assert(l.style["pointer-events"] === "none", "the layer lets clicks through now");
  assert(s.click(layer({ opacity: "1" })).defaultPrevented, "an empty link without a background");
  assert(!s.click(layer({ opacity: "1", backgroundImage: "url(x)" })).defaultPrevented, "a link that shows a picture");
  assert(!s.click(layer({ position: "absolute" })).defaultPrevented, "a link that covers a card of the page");
  const small = layer({});
  small.box = { width: 300, height: 200 };
  assert(!s.click(small).defaultPrevented, "a small link");
  const own = layer({});
  own.attrs.href = "/next";
  assert(!s.click(own).defaultPrevented, "a link to the same site");
});

Deno.test("second window: an ad window next to the window of the clicked link is closed", async () => {
  const s = setup();
  const link = s.el("a", { href: "/next", target: "_blank" });
  s.onClick(() => s.win.open(AD));
  s.click(link);
  await tick();
  assert(s.opened.join() === "/next" && s.signals() === 1, JSON.stringify(s.opened));
});

Deno.test("second window: where the browser opens one window for each click, the ad's window shows the clicked link", async () => {
  const s = setup({ oneWindowPerClick: true });
  s.onClick(() => { s.win.open(AD); });
  s.click(s.el("a", { href: "/next", target: "_blank" }));
  await tick();
  assert(s.opened.join() === "https://news.example/next" && s.signals() === 1, JSON.stringify(s.opened));
  s.answer("ads.example");
  assert(s.opened.length === 1, "a late yes about the ad does not close the link's page");
});

Deno.test("second window: a site that opens the link's window itself keeps it, also at another address", async () => {
  const s = setup();
  s.onClick((e) => { e.preventDefault(); s.win.open("https://count.example/?to=shop"); });
  s.click(s.el("a", { href: "https://shop.example/", target: "_blank" }));
  await tick();
  assert(s.opened.length === 1 && s.signals() === 0, JSON.stringify(s.opened));
});

Deno.test("page goes to an ad behind a new window: stopped after a click on plain text only", () => {
  const s = setup();
  s.click(text(s));
  assert(!s.go(AD), "no window was opened: a redirect stays allowed");
  s.win.open("https://news.example/next");
  assert(!s.go("https://news.example/other") && !s.go("https://accounts.google.com/") && !s.go(AD, true), "same site, sign-in, the visitor's own click");
  assert(s.go(AD) && s.signals() === 1, "an ad behind the new window");
  s.click(s.el("button"));
  s.win.open("https://news.example/coupon");
  assert(!s.go("https://shop.example/"), "a coupon button opens the code and goes to the shop");
});

Deno.test("listed ad host: the guard asks about each other site that a page opens, and closes the window on a yes", () => {
  const s = setup();
  s.click(s.el("button"));
  s.win.open(AD);
  assert(s.asks.join() === "ads.example", "asked: " + s.asks);
  s.answer("other.example");
  assert(s.opened.length === 1, "an answer for another host");
  s.answer("ads.example");
  assert(s.opened.length === 0 && s.signals() === 1, "closed");
  s.click(s.el("button"));
  s.win.open("https://three.example/", "_self");
  s.click(s.el("button"));
  s.win.open("/own");
  s.win.open("https://accounts.google.com/");
  assert(s.asks.length === 1, "no question about the same site or a sign-in: " + s.asks);
});

Deno.test("switched off (allowed site, pop-ups allowed): nothing is judged, asked or closed", async () => {
  const s = setup({ on: false });
  s.onClick((e) => { if (e.isTrusted) { s.win.open(AD); s.el("a", { href: AD, target: "_blank" }).click(); } });
  s.click(s.el("a", { href: "/next", target: "_blank" }));
  await tick();
  assert(s.opened.length === 3 && !s.go(AD) && s.asks.length === 0 && s.signals() === 0, JSON.stringify(s.opened));
});

// ---- the question about a listed ad host: relay and worker ----
const EXT_ID = (w) => w.chrome.runtime.id;
const landing = (id, hosts) => ({ id, priority: 1, action: { type: "block" }, condition: { requestDomains: hosts, resourceTypes: ["main_frame"] } });
async function worker(store = {}) {
  const w = loadWorker({ store: Object.assign({ listState: { landingRules: [41] } }, store) });
  await new Promise((r) => setTimeout(r, 100));
  w.dnr.dynamic.push(landing(41, ["ads.example", "pop.example"]), { ...landing(42, ["tracker.example"]), condition: { requestDomains: ["tracker.example"] } });
  const ask = (host, from) => w.send({ source: "adgecko-general", type: "openedHost", host }, from || { id: EXT_ID(w), tab: { id: 7 }, url: "https://news.example/" });
  return { w, ask };
}

Deno.test("worker: yes only for a host whose pages the downloaded lists block", async () => {
  const { ask } = await worker();
  assert((await ask("ads.example")).close === true && (await ask("a.b.pop.example")).close === true, "a listed host and its subdomain");
  assert((await ask("shop.example")).close === false, "another site");
  assert((await ask("tracker.example")).close === false, "a host that is blocked inside pages only");
  for (const odd of ["", null, 5, "a b", "x".repeat(300)]) assert((await ask(odd))?.close !== true, "odd host " + odd);
});

Deno.test("worker: no for a host that the user allowed, with the lists off, and before the first download", async () => {
  assert((await (await worker({ threatAllowDomains: ["pop.example"] })).ask("a.pop.example")).close === false, "Never block list");
  assert((await (await worker({ siteOverrides: { "ads.example": { enabled: false } } })).ask("ads.example")).close === false, "Allow this site");
  assert((await (await worker({ listState: {} })).ask("ads.example")).close === false, "no downloaded lists");
  const { w } = await worker();
  assert(await w.send({ source: "adgecko-general", type: "openedHost", host: "ads.example" }, { id: "other", tab: { id: 7 } }) === undefined, "another extension");
});

Deno.test("relay: only a host name goes to the worker, and only a yes comes back on the same port", async () => {
  const sent = [];
  const channels = [];
  class Port { postMessage(m) { (this.got ||= []).push(m); } }
  const g = {
    window: null, location: { hostname: "news.example", href: "https://news.example/" }, document: { scripts: [], addEventListener() {}, querySelector: () => null },
    MessageChannel: class { constructor() { this.port1 = new Port(); this.port2 = new Port(); channels.push(this); } },
    MessageEvent: class { constructor(type, o) { Object.assign(this, { type }, o); } }, MutationObserver: class { observe() {} disconnect() {} },
    chrome: {
      runtime: { id: "x", getManifest: () => ({ version: "1", content_scripts: [] }), sendMessage: (m, cb) => { sent.push(m); if (cb) cb(m.type === "openedHost" ? { close: m.host === "ads.example" } : undefined); } },
      storage: { local: { get: (_k, cb) => cb({}) }, onChanged: { addListener() {} } },
    },
  };
  g.window = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  g.window.top = g.window;
  new Function(...Object.keys(g), flagsSource)(...Object.values(g));
  const port = channels[0].port1;
  const closes = () => (port.got || []).filter((m) => m.close).map((m) => m.close);
  port.onmessage({ data: { opened: "ads.example" } });
  port.onmessage({ data: { opened: "shop.example" } });
  for (const odd of [5, "", "a b", "https://ads.example/", "x".repeat(300)]) port.onmessage({ data: { opened: odd } });
  const asked = sent.filter((m) => m.type === "openedHost");
  assert(asked.map((m) => m.host).join() === "ads.example,shop.example", "asked: " + JSON.stringify(asked));
  assert(closes().join() === "ads.example", "answers: " + JSON.stringify(port.got));
  for (let i = 0; i < 30; i++) port.onmessage({ data: { opened: "h" + i + ".example" } });
  assert(sent.filter((m) => m.type === "openedHost").length <= 12, "a page that opens windows in a loop does not flood the worker");
});
