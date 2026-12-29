// One click, one destination (the owner's word, 2026-12-25): when the clicked
// link opens, a window that a script opens from the same click is closed or
// never opens, also when its host is on no list. The same tricks in a real
// browser: scripts/block-bench-popups.mjs --links.
import { landingWorker } from "./fixtures/landing-worker.js";
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import { unwrapMain } from "./fixtures/main-source.mjs";

const loadPop = () => { const api = {}; new Function(`${unwrapMain(popupsSource)}\nreturn installPopupGuard;`)()(api); return api; };
function assert(condition, label) { if (!condition) throw new Error(label || "assert failed"); }
const AD = "https://ads.example/x";
const HOME = "https://news.example/";
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 400 && !fn(); i++) await wait(10); };

// A page with handlers for each event of a click. `windows` are the windows that
// a script or a link opened and that are still open; `at` is the page's address.
function setup({ on = true, oneWindowPerClick = false, helperFrame = false, allowed = [] } = {}) {
  const windows = [];
  const listeners = {};
  const handlers = {};
  const nav = {};
  const s = { windows, at: HOME, signals: 0, asks: [], tabs: [], back: [] };
  let t = 10000;
  const abs = (u) => new URL(u, HOME).href;
  const openWindow = (u, name = "") => {
    const address = u ? abs(u) : "about:blank";
    // A window with a name of its own that is still open is used again.
    const again = name && !name.startsWith("_") && windows.find((x) => x.name === name);
    if (again) {
      if (u) again.address = address;
      return again;
    }
    const w = {
      closed: false, address, name, children: 0, text: "", opener: win,
      get document() { if (/^http/.test(w.address)) throw new Error("SecurityError"); return { body: { childElementCount: w.children, textContent: w.text } }; },
      close() { w.closed = true; if (windows.includes(w)) windows.splice(windows.indexOf(w), 1); },
      location: { replace(to) { w.address = to; } },
    };
    windows.push(w);
    if (address === "about:blank") worker.opened(w);
    return w;
  };
  class Element {
    constructor(tag, attrs = {}, parent = null) { this.localName = tag; this.attrs = attrs; this.parent = parent; this.childElementCount = 0; this.textContent = "text"; this.look = attrs.look || {}; this.style = { setProperty() {} }; }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    setAttribute(k, v) { this.attrs[k] = v; }
    removeAttribute(k) { delete this.attrs[k]; }
    getBoundingClientRect() { return { width: 100, height: 20 }; }
    closest(sel) {
      for (let n = this; n; n = n.parent) {
        for (const one of sel.split(",")) {
          const m = /^([a-z]*)(?:\[([a-z]+)(?:=([a-z]+))?\])?$/.exec(one.trim());
          if (m && (!m[1] || m[1] === n.localName) && (!m[2] || (m[3] ? n.attrs[m[2]] === m[3] : m[2] in n.attrs))) return n;
        }
      }
      return null;
    }
  }
  class HTMLElement extends Element {
    click() { fire("click", this, { isTrusted: false }); }
  }
  class HTMLFormElement extends HTMLElement {
    submit() { if (s.sentForm) s.sentForm(this); openWindow(this.attrs.action); }
    remove() { this.isConnected = false; }
  }
  function fire(type, target, more) {
    const e = { type, target, isTrusted: true, eventPhase: 1, defaultPrevented: false, button: 0, preventDefault() { e.defaultPrevented = true; }, composedPath: () => [target], ...more };
    const run = (capture) => { for (const [f, c] of listeners[type] || []) if (c === capture) f(e); };
    run(true);
    for (const h of handlers[type] || []) h(e);
    run(false);
    e.eventPhase = 0;
    const a = type === "click" || type === "auxclick" ? target.closest("a[href]") : null;
    if (a && !e.defaultPrevented) {
      const own = e.ctrlKey || type === "auxclick";
      // The browser's own new tab: none after a window of a script (measured, Chromium 159).
      if (own) { if (!(oneWindowPerClick && windows.length)) s.tabs.push(abs(a.attrs.href)); }
      else if (a.attrs.target !== "_blank") s.at = abs(a.attrs.href);
      else if (!(oneWindowPerClick && e.isTrusted && windows.length)) openWindow(a.attrs.href);
    }
    return e;
  }
  const win = {
    Element, HTMLElement, HTMLFormElement, innerWidth: 1000, innerHeight: 800, open: openWindow,
    addEventListener: (type, f, c) => { (listeners[type] ||= []).push([f, c === true]); },
    getComputedStyle: (el) => el.look,
    navigation: { addEventListener: (type, f) => { nav[type] = f; } },
  };
  win.top = helperFrame ? {} : win;
  const activation = { isActive: false };
  const doc = { baseURI: HOME, querySelector: () => null, activeElement: null, documentElement: { appendChild(el) { el.isConnected = true; return el; } } };
  const worker = landingWorker({ page: "news.example", allowed, blocked: () => { s.signals++; } });
  loadPop().install({
    window: win, document: doc, navigator: { userActivation: activation },
    location: helperFrame ? { href: "about:blank", hostname: "", origin: "https://news.example", protocol: "about:" } : { href: HOME, hostname: "news.example", protocol: "https:" },
    now: () => t, flagOn: () => on, allowed: () => allowed, signal: () => { s.signals++; }, ask: (h) => s.asks.push(h), onAnswer() {},
    judgeEmpty: () => worker.judgeEmpty(), takeBack: (leaving, ago) => { s.back.push(ago); s.leaving = leaving; }, oneWindowPerClick,
  });
  return Object.assign(s, {
    win, doc, activation, fire, openWindow, land: (h) => worker.land(h), pass: (ms) => { t += ms; },
    el: (tag, attrs, parent) => new HTMLElement(tag, attrs, parent), form: (attrs) => new HTMLFormElement("form", attrs),
    on: (type, h) => { (handlers[type] ||= []).push(h); },
    // The events of one click, as in a browser.
    click: (target, more = {}, held = 80) => {
      activation.isActive = true;
      for (const type of ["pointerdown", "mousedown"]) fire(type, target, more);
      t += held;
      for (const type of ["pointerup", "mouseup"]) fire(type, target, more);
      return fire(more.button ? "auxclick" : "click", target, more);
    },
    // Enter on a focused element: the key, then the browser's click, unless the page
    // stopped the key.
    press: (target) => { activation.isActive = true; const e = fire("keydown", target, { key: "Enter" }); return e.defaultPrevented ? e : fire("click", target); },
    // The visitor clicks in a frame of the page: this page hears nothing of it.
    clickInFrame: () => { activation.isActive = true; doc.activeElement = { localName: "iframe" }; },
    // The page moves itself. true: stopped.
    go: (url, sameDocument = false) => {
      const e = { destination: { url: abs(url), sameDocument }, userInitiated: false, cancelable: true, defaultPrevented: false, preventDefault() { e.defaultPrevented = true; } };
      nav.navigate(e);
      if (!e.defaultPrevented) s.at = abs(url);
      return e.defaultPrevented;
    },
  });
}
const link = (s, more) => s.el("a", { href: "/next", ...more });
const left = (s) => JSON.stringify([s.windows.map((w) => w.address), s.at, s.signals]);
const onlyTheLink = async (s, label, ms) => { await wait(ms); assert(s.windows.length === 0 && s.at === HOME + "next" && s.signals > 0, label + ": " + left(s)); };

for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
  Deno.test("one click: an ordinary link opens, and the ad window that opens at " + type + " does not stay", async () => {
    const s = setup();
    s.on(type, () => { s.win.open(AD); });
    s.click(link(s));
    await onlyTheLink(s, type);
  });
}

Deno.test("one click: a slow press, a link to another site and a text inside the link are the same", async () => {
  const slow = setup();
  slow.on("mousedown", () => { slow.win.open(AD); });
  slow.click(link(slow), {}, 1500);
  await onlyTheLink(slow, "slow press");
  const other = setup();
  other.on("click", () => { other.win.open(AD); });
  other.click(other.el("span", {}, other.el("a", { href: "https://shop.example/x" })));
  await wait();
  assert(other.windows.length === 0 && other.at === "https://shop.example/x", "another site: " + left(other));
});

Deno.test("one click: a window that opens a moment after the link is stopped too", async () => {
  const s = setup();
  s.click(link(s));
  await wait();
  assert(s.win.open(AD) === null && s.windows.length === 0, left(s));
});

Deno.test("one click: an empty window that gets the ad later is closed", async () => {
  const s = setup();
  let w = null;
  s.on("click", () => { w = s.win.open("about:blank"); });
  s.click(link(s));
  await onlyTheLink(s, "empty window");
  assert(w.closed, "closed");
  const early = setup();
  early.on("mousedown", () => { w = early.win.open(""); });
  early.click(link(early));
  await onlyTheLink(early, "empty window at mousedown");
});

Deno.test("one click: a window that the page filled itself stays (print, receipt)", async () => {
  const s = setup();
  s.on("click", () => { s.win.open("").children = 1; });
  s.click(link(s));
  await wait();
  assert(s.windows.length === 1 && s.signals === 0, left(s));
});

Deno.test("one click: made links and forms", async () => {
  for (const type of ["mousedown", "click"]) {
    const s = setup();
    s.on(type, (e) => { if (e.isTrusted) s.el("a", { href: AD, target: "_blank" }).click(); });
    s.click(link(s));
    await onlyTheLink(s, "made link at " + type, 1300);
    const f = setup();
    f.on(type, () => { f.form({ action: AD, target: "_blank" }).submit(); });
    f.click(link(f));
    await onlyTheLink(f, "form at " + type, 1300);
  }
});

Deno.test("one click: a window without a handle (noopener) never opens, its stand-in does", async () => {
  const s = setup();
  s.on("click", () => { assert(s.win.open(AD, "_blank", "noopener") === null); assert(s.windows.length === 0, "opened"); });
  s.click(link(s));
  await onlyTheLink(s, "noopener");
  const w = setup();
  w.on("click", (e) => { w.win.open("https://shop.example/x", "_blank", "noopener,noreferrer"); e.preventDefault(); });
  w.click(link(w));
  await wait(400);
  assert(w.windows.length === 1 && w.signals === 0, left(w));
});

Deno.test("one click: an address and target that change under the finger go back", async () => {
  const s = setup();
  const a = link(s);
  s.on("mousedown", () => { a.attrs.href = AD; a.attrs.target = "_blank"; });
  s.click(a);
  await onlyTheLink(s, "swapped at mousedown");
  const late = setup();
  const b = link(late);
  late.on("click", () => { b.attrs.href = AD; b.attrs.target = "_blank"; });
  late.click(b);
  await onlyTheLink(late, "swapped at click");
});

Deno.test("one click: a site may put a counting address in its link, or open its link in a new tab", async () => {
  const s = setup();
  const a = s.el("a", { href: "https://shop.example/x" });
  s.on("mousedown", () => { a.attrs.href = "https://count.example/?to=shop"; });
  s.click(a);
  await wait();
  assert(s.at === "https://count.example/?to=shop" && s.signals === 0, left(s));
  const t = setup();
  const b = link(t);
  t.on("mousedown", () => { b.attrs.target = "_blank"; });
  t.click(b);
  await wait();
  assert(t.windows.length === 1 && t.signals === 0, left(t));
});

Deno.test("one click: a page that goes to the link by script (one-page sites) counts as the link", async () => {
  const s = setup();
  s.on("click", (e) => { e.preventDefault(); s.win.open(AD); });
  s.click(link(s));
  await wait();
  assert(s.windows.length === 1, "not known yet");
  s.go("/next");
  await wait();
  assert(s.windows.length === 0 && s.at === HOME + "next" && s.signals === 1, left(s));
  assert(s.win.open(AD) === null, "a window after it");
  const m = setup();
  m.on("click", (e) => { if (e.isTrusted) { e.preventDefault(); m.el("a", { href: AD, target: "_blank" }).click(); m.go("/next"); } });
  m.click(link(m));
  await onlyTheLink(m, "made link on a one-page site", 400);
});

Deno.test("one click: the wanted page in a new tab and the ad in the old one", async () => {
  const s = setup();
  s.on("click", (e) => { e.preventDefault(); s.win.open("/next"); });
  s.click(link(s));
  assert(s.go(AD) === true, "the page stays");
  await wait();
  assert(s.windows.length === 1 && s.at === HOME && s.signals === 1, left(s));
  // A coupon: the link has a new tab of its own, and the page goes to the shop.
  const c = setup();
  c.click(link(c, { target: "_blank" }));
  assert(c.go("https://shop.example/") === false, "coupon");
});

Deno.test("stays: a link whose handler opens the window in its place", async () => {
  for (const type of ["mousedown", "click"]) {
    for (const how of ["window", "made link", "form"]) {
      const s = setup();
      s.on(type, (e) => {
        if (!e.isTrusted) return;
        if (how === "window") s.win.open("https://shop.example/x");
        if (how === "made link") s.el("a", { href: "https://shop.example/x", target: "_blank" }).click();
        if (how === "form") s.form({ action: "https://shop.example/x", target: "_blank" }).submit();
      });
      s.on("click", (e) => { if (e.isTrusted) e.preventDefault(); });
      s.click(s.el("a", { href: "/fallback" }));
      await wait(400);
      assert(s.windows.length === 1 && s.windows[0].address === "https://shop.example/x" && s.at === HOME, type + ", " + how + ": " + left(s));
    }
  }
});

Deno.test("stays: the link's own site, the page's site, sign-in, payment and share windows", async () => {
  for (const url of ["https://www.shop.example/y", "/window", "https://accounts.google.com/x", "https://checkout.stripe.com/x", "https://wa.me/1"]) {
    for (const type of ["mousedown", "click"]) {
      const s = setup();
      s.on(type, () => { s.win.open(url); });
      s.click(s.el("a", { href: "https://shop.example/x" }));
      await wait();
      assert(s.windows.length === 1 && s.signals === 0, type + " " + url + ": " + left(s));
    }
  }
});

Deno.test("stays: a button, a card, a dummy link and a link inside the page that open a window", async () => {
  const targets = [(s) => s.el("button"), (s) => s.el("a", { href: "#" }), (s) => s.el("a", { href: "#top" }), (s) => s.el("a", { href: "javascript:void 0" }), (s) => s.el("a", { href: "" }), (s) => s.el("a", { href: "mailto:a@b.example" })];
  for (const target of targets) {
    for (const type of ["mousedown", "click"]) {
      const s = setup();
      s.on(type, () => { s.win.open("https://shop.example/x"); });
      s.click(target(s));
      await wait();
      assert(s.windows.length === 1 && s.signals === 0, type + " " + target + ": " + left(s));
    }
  }
});

Deno.test("Ctrl and middle click: the browser's own tab stays, the ad window does not", async () => {
  for (const more of [{ ctrlKey: true }, { button: 1 }]) {
    for (const type of ["mousedown", more.button ? "auxclick" : "click"]) {
      for (const [target, oneWindowPerClick] of [[undefined, true], ["_blank", true], [undefined, false], ["_blank", false]]) {
        const s = setup({ oneWindowPerClick });
        s.on(type, () => { s.win.open(AD); });
        s.click(link(s, target ? { target } : {}), more);
        await wait();
        const all = s.tabs.concat(s.windows.map((w) => w.address));
        assert(all.length === 1 && all[0] === HOME + "next" && s.signals === 1, type + JSON.stringify(more) + target + ": " + left(s));
      }
    }
  }
  const plain = setup();
  plain.click(link(plain), { button: 1 });
  await wait();
  assert(plain.tabs.length === 1 && plain.signals === 0, "nothing else happens");
});

Deno.test("Enter on a link is a click too", async () => {
  const s = setup();
  const a = link(s);
  s.activation.isActive = true;
  s.on("keydown", () => { s.win.open(AD); });
  s.press(a);
  await onlyTheLink(s, "Enter");
});

Deno.test("the next click is a new one", async () => {
  const s = setup();
  s.click(link(s));
  await wait();
  s.pass(500);
  s.on("click", (e) => { if (e.target.localName === "button") s.win.open("https://shop.example/x"); });
  s.click(s.el("button"));
  await wait();
  assert(s.windows.length === 1 && s.signals === 0, left(s));
});

Deno.test("switched off (allowed site, pop-ups allowed): both open", async () => {
  const s = setup({ on: false });
  s.on("mousedown", () => { s.win.open(AD); });
  s.on("click", () => { s.win.open(AD); });
  s.click(link(s));
  await wait();
  assert(s.windows.length === 2 && s.signals === 0, left(s));
});

Deno.test("an empty helper frame that nobody clicked opens no other site", () => {
  const s = setup({ helperFrame: true });
  s.activation.isActive = true;
  assert(s.win.open(AD) === null && s.signals === 1, "stopped");
  s.click(s.el("button"));
  assert(s.win.open(AD) !== null, "a button in the frame may");
});

// "Always allow" for one domain (2026-12-25) must not open the way for an empty
// window that gets the address of another website.
Deno.test("one click: an empty window on a site with an allowed domain is judged by the page that shows up in it", async () => {
  const open = (oneWindowPerClick) => {
    const s = setup({ allowed: ["shop.example"], oneWindowPerClick });
    s.on("click", () => { s.empty = s.win.open("about:blank"); });
    s.click(link(s, oneWindowPerClick ? { target: "_blank" } : {}));
    return s;
  };
  const ad = open(false);
  await wait();
  assert(ad.windows.length === 1, "it waits: " + left(ad));
  ad.empty.address = AD;
  ad.land("ads.example");
  assert(ad.empty.closed && ad.signals === 1, "an ad: closed " + left(ad));
  const shop = open(false);
  await wait();
  shop.empty.address = "https://shop.example/x";
  shop.land("shop.example");
  await wait(4200);
  assert(!shop.empty.closed && shop.signals === 0, "the allowed one: stays " + left(shop));
  // Chrome gave the one window of the click to the script: it shows the link.
  const one = open(true);
  await wait();
  assert(!one.empty.closed && one.empty.address === HOME + "next", "the link's page is not lost: " + left(one));
  // Nothing shows up in it at all: it is no window that the visitor allowed.
  const none = open(false);
  await wait(10200);
  assert(none.empty.closed && none.signals === 1, "empty for 10 seconds: " + left(none));
});

Deno.test("one click: with an allowed domain, a slow website and the link's own stand-in stay", async () => {
  const slow = setup({ allowed: ["shop.example"] });
  slow.on("click", () => { slow.empty = slow.win.open("about:blank"); });
  slow.click(link(slow));
  await wait(3300);
  assert(!slow.empty.closed, "still empty after 3 seconds: " + left(slow));
  slow.empty.address = "https://shop.example/x";
  slow.land("shop.example");
  await wait(7600);
  assert(!slow.empty.closed && slow.signals === 0, "the allowed one: stays " + left(slow));
  // The page stops its link and opens a window in its place, by way of another host.
  for (const oneWindowPerClick of [false, true]) for (const to of ["go.example", "store.example"]) {
    const s = setup({ allowed: ["shop.example"], oneWindowPerClick });
    s.on("click", (e) => { e.preventDefault(); s.empty = s.win.open("about:blank"); });
    s.click(link(s, { href: "https://store.example/x", target: "_blank" }));
    await wait();
    s.empty.address = "https://" + to + "/x";
    s.land(to);
    await wait(20);
    assert(!s.empty.closed && s.empty.address === "https://" + to + "/x" && s.signals === 0, to + ": " + left(s));
  }
});

Deno.test("one click: with an allowed domain, an empty window from the first event of the click", async () => {
  const s = setup({ allowed: ["shop.example"], oneWindowPerClick: true });
  s.on("pointerdown", () => { s.empty = s.win.open("about:blank"); });
  s.click(link(s, { target: "_blank" }));
  await wait();
  assert(!s.empty.closed && s.empty.address === HOME + "next" && s.signals === 1, "it shows the link: " + left(s));
  // An ordinary link, and the ad's page is there while the finger is down.
  const early = setup({ allowed: ["shop.example"], oneWindowPerClick: true });
  early.on("pointerdown", () => { early.empty = early.win.open("about:blank"); });
  early.on("pointerup", () => { early.empty.address = AD; early.land("ads.example"); });
  early.click(link(early));
  await onlyTheLink(early, "closed", 20);
});

// ---- wanted windows that 0.3.34 opened (review of 7d737a8) ----

// A one-page site: the click on its link changes the address, the page stays.
const routed = (s, address) => s.on("click", (e) => { if (e.isTrusted) { e.preventDefault(); s.at = HOME + "next"; s.go("/next"); if (address) s.win.open(address); } });

Deno.test("one click: after a link of a one-page site, a click in a frame of the page opens its window", async () => {
  for (const address of ["https://bank.example/3ds", "about:blank"]) {
    const s = setup();
    routed(s);
    s.click(link(s));
    await wait();
    s.pass(1500);
    s.clickInFrame();
    const w = s.win.open(address);
    assert(w, "no window for " + address);
    await wait(300);
    assert(!w.closed && s.signals === 0, address + ": " + left(s));
  }
  // The page puts the focus into its frame during the click: nobody clicked there.
  const fake = setup();
  fake.on("click", () => { fake.clickInFrame(); fake.win.open(AD); });
  fake.click(link(fake));
  await onlyTheLink(fake, "a focus by script", 30);
  // Nobody clicked in a frame: as before.
  const ad = setup();
  routed(ad, AD);
  ad.click(link(ad));
  await wait(300);
  assert(ad.windows.length === 0 && ad.signals > 0, "the ad of the click itself: " + left(ad));
});

Deno.test("one click: Enter on a link that the page handles itself opens the page's window", async () => {
  for (const when of ["before", "after"]) for (const address of ["https://article.example/x", "about:blank"]) {
    const s = setup();
    s.on("keydown", (e) => {
      if (when === "before") e.preventDefault();
      s.w = s.win.open(address);
      if (when === "after") e.preventDefault();
    });
    s.press(link(s));
    await wait(30);
    assert(s.windows.length === 1 && s.signals === 0, "prevented " + when + " the window, " + address + ": " + left(s));
    if (address === "about:blank") {
      s.windows[0].address = "https://article.example/x";
      s.land("article.example");
      await wait(1400);
      assert(s.windows.length === 1 && s.signals === 0, "and it stays, prevented " + when + ": " + left(s));
    }
  }
  // The link opens: the window is a second destination.
  const s = setup();
  s.on("keydown", () => { s.win.open(AD); });
  s.press(link(s));
  await onlyTheLink(s, "Enter on an ordinary link", 1400);
});

Deno.test("one click: an empty window from the first event of the click that shows the link itself stays", async () => {
  for (const target of ["_blank", null]) for (const type of ["pointerdown", "mousedown"]) for (const oneWindowPerClick of [false, true]) {
    const s = setup({ oneWindowPerClick });
    const label = [type, target, oneWindowPerClick].join(" ");
    s.on(type, () => { s.empty = s.empty || s.win.open("about:blank"); });
    s.on("click", (e) => { e.preventDefault(); s.empty.address = "https://shop.example/x"; });
    s.click(link(s, Object.assign({ href: "https://shop.example/x" }, target ? { target } : {})));
    await wait(20);
    s.land("shop.example");
    await wait(20);
    assert(!s.empty.closed && s.signals === 0, label + ": " + left(s));
  }
  // An ad in it, and the link opens: closed as before.
  const s = setup();
  s.on("mousedown", () => { s.empty = s.win.open("about:blank"); });
  s.click(link(s));
  await onlyTheLink(s, "an ad beside the link", 20);
});

Deno.test("one click: a link into a named window that a script opens for it", async () => {
  for (const oneWindowPerClick of [false, true]) for (const type of ["mousedown", "click"]) {
    const s = setup({ oneWindowPerClick });
    s.on(type, () => { s.empty = s.empty || s.win.open("", "pay", "width=500,height=600"); });
    s.click(link(s, { href: "https://bank.example/pay", target: "pay" }));
    await wait(1300);
    assert(!s.empty.closed && s.empty.address === "about:blank" && s.signals === 0, type + ": " + left(s));
  }
  // A window with another name is a second destination, as before.
  const s = setup();
  s.on("click", () => { s.empty = s.win.open("", "ad"); });
  s.click(link(s, { target: "pay" }));
  await wait();
  assert(s.empty.closed && s.signals === 1, "another name: " + left(s));
});

// ---- review of a015d7c ----

Deno.test("one click: \"_blank\" and the other keywords are no name of the link's own window", async () => {
  for (const oneWindowPerClick of [false, true]) for (const type of ["mousedown", "click"]) for (const address of ["", "about:blank"]) for (const target of ["_blank", "_BLANK"]) {
    const s = setup({ oneWindowPerClick });
    s.on(type, () => { s.empty = s.empty || s.win.open(address, target); });
    s.click(link(s, { target }));
    await wait(10);
    const label = [oneWindowPerClick, type, address, target].join(" ");
    assert(s.signals === 1 && s.windows.every((w) => w.address === HOME + "next"), label + ": " + left(s));
  }
});

Deno.test("one click: \"_new\" is a name like any other", async () => {
  const s = setup();
  s.on("click", () => { s.empty = s.win.open("", "_new", "width=500"); });
  s.click(link(s, { href: "https://bank.example/pay", target: "_new" }));
  await wait(10);
  assert(!s.empty.closed && s.signals === 0, left(s));
});

Deno.test("one click: a target that the link gets after this tab went to it does not save an ad", async () => {
  const s = setup();
  const a = link(s);
  s.on("click", () => { s.empty = s.win.open("", "x"); });
  s.click(a);
  s.go("/next"); // the browser follows the link in this tab
  a.setAttribute("target", "x"); // from the page's own navigate listener
  await wait(10);
  assert(s.empty.closed && s.signals === 1, left(s));
});

Deno.test("one click: a link that gets the window's name as its target in its own handler", async () => {
  for (const order of ["window first", "target first"]) for (const oneWindowPerClick of [false, true]) {
    const s = setup({ oneWindowPerClick });
    const a = link(s, { href: "https://bank.example/pay" });
    s.on("click", () => {
      if (order === "target first") a.setAttribute("target", "pay");
      s.empty = s.win.open("", "pay", "width=500");
      a.setAttribute("target", "pay");
    });
    s.click(a);
    await wait(20);
    assert(!s.empty.closed && s.signals === 0, order + ": " + left(s));
  }
});

Deno.test("one click: a form that the page sends and takes away at once is sent all the same", async () => {
  const s = setup();
  const sent = [];
  const form = s.form({ action: "https://bank.example/pay", target: "_blank" });
  form.isConnected = true;
  const native = form.submit;
  s.sentForm = (f) => sent.push([f.isConnected, f.attrs.action, f.attrs.target]);
  s.on("click", (e) => {
    e.preventDefault();
    native.call(form);
    form.isConnected = false; // form.remove()
    form.attrs.action = "/other";
    delete form.attrs.target;
  });
  s.click(link(s));
  await wait(400);
  assert(JSON.stringify(sent) === JSON.stringify([[true, "https://bank.example/pay", "_blank"]]), "sent: " + JSON.stringify(sent));
  assert(form.isConnected === false && form.attrs.action === "/other" && !("target" in form.attrs), "and is as the page left it: " + JSON.stringify([form.isConnected, form.attrs]));
  // In a box that the page took out: it goes back into it, to its place.
  for (const root of [true, false]) {
    const b = setup();
    const box = { put: [], insertBefore(el, next) { this.put.push([el, next]); el.parentNode = this; el.isConnected = false; } };
    const f = b.form({ action: "https://bank.example/pay", target: "_blank" });
    Object.assign(f, { isConnected: true, parentNode: box, nextSibling: "after" });
    if (!root) b.doc.documentElement = null; // the page has no root just now
    b.on("click", (e) => { e.preventDefault(); f.submit(); f.isConnected = false; f.attrs.action = "/other"; });
    b.click(link(b));
    await wait(400);
    assert(f.attrs.action === "/other" && f.attrs.target === "_blank", "the form keeps what the page gave it: " + JSON.stringify(f.attrs));
    if (root) assert(box.put.length === 1 && box.put[0][0] === f && box.put[0][1] === "after", "back in its box");
  }
});

Deno.test("one click: a menu item or an option is a control for made links, forms and empty windows, not for an address", async () => {
  for (const role of ["menuitem", "menuitemcheckbox", "menuitemradio", "option"]) {
    const s = setup();
    const item = s.el("div", { role, look: { cursor: "default" } });
    s.on("click", (e) => { if (e.isTrusted) s.el("a", { href: "https://shop.example/x", target: "_blank" }).click(); });
    s.click(item);
    assert(s.windows.length === 1 && s.signals === 0, role + ", made link: " + left(s));
    const f = setup();
    f.on("click", () => f.form({ action: "https://shop.example/x", target: "_blank" }).submit());
    f.click(f.el("div", { role }));
    assert(f.windows.length === 1 && f.signals === 0, role + ", form: " + left(f));
    const e = setup();
    e.on("click", () => { e.empty = e.win.open(""); });
    e.click(e.el("div", { role }));
    e.land("shop.example");
    assert(!e.empty.closed && e.signals === 0, role + ", empty window: " + left(e));
    const u = setup();
    u.on("click", () => { u.win.open("https://shop.example/x"); });
    u.click(u.el("div", { role }));
    assert(u.windows.length === 0 && u.signals === 1, role + ", an address: refused as in 0.3.34: " + left(u));
  }
});

Deno.test("one click: a window into which the page wrote only text is not empty", async () => {
  for (const [text, stays] of [["Receipt 123", true], [" \n ", false]]) {
    const s = setup();
    s.on("click", () => { s.empty = s.win.open("", "print"); s.empty.text = text; });
    s.click(link(s));
    await wait(10);
    assert(s.empty.closed !== stays, JSON.stringify(text) + ": " + left(s));
  }
  // "Loading..." and then an ad: judged by the website that shows up in it.
  const s = setup();
  s.on("click", () => { s.empty = s.win.open(""); s.empty.text = "Loading..."; });
  s.click(link(s));
  await wait(10);
  s.land("ads.example");
  assert(s.empty.closed && s.signals === 1, "an ad after text: " + left(s));
});

// ---- second review of ef27ce9 ----

Deno.test("one click: a window with the link's own name is the link's only while the link goes there", async () => {
  for (const type of ["mousedown", "click"]) {
    const s = setup();
    const a = link(s, { target: "x" });
    s.on(type, () => { s.empty = s.empty || s.win.open("", "x"); });
    s.on("click", () => { a.removeAttribute("target"); }); // so the link opens in this tab
    s.click(a);
    await wait(10);
    assert(s.empty.closed && s.at === HOME + "next" && s.signals === 1, type + ": " + left(s));
  }
  // The tab goes to the link a moment later.
  const late = setup();
  late.on("click", () => { late.empty = late.win.open("", "x"); });
  late.click(link(late, { target: "x" }));
  await wait(10);
  assert(!late.empty.closed, "the link's window so far");
  late.go("/next");
  await wait(10);
  assert(late.empty.closed && late.signals === 1, "now this tab shows the link: " + left(late));
});

Deno.test("one click: a second address in a window that is still open counts as the window of that click", () => {
  const s = setup();
  const button = s.el("button");
  s.on("click", () => { s.first = s.win.open("https://shop.example/a", "x"); s.second = s.win.open(AD); });
  s.click(button);
  assert(s.first && s.second === null, "first click: " + left(s));
  s.pass(20000);
  s.click(button);
  assert(s.first && s.second === null && s.windows.length === 1, "second click: " + left(s));
  // Without an address nothing new opens: "is it still there?", then its page.
  const twice = setup();
  twice.win.open("", "pay");
  twice.on("click", () => { twice.win.open("", "pay"); twice.bank = twice.win.open("https://bank.example/pay", "other"); });
  twice.click(twice.el("button"));
  assert(twice.bank, "the page's window opens: " + left(twice));
});

Deno.test("one click: a form that waits goes where its button says, and a box that refuses it back does no harm", async () => {
  const s = setup();
  const sent = [];
  s.sentForm = (f) => sent.push({ ...f.attrs });
  const form = s.form({ action: "/basket" });
  form.isConnected = true;
  const button = s.el("button", { formaction: "https://bank.example/pay", formtarget: "_blank", formmethod: "post" }, form);
  s.on("click", (e) => { e.preventDefault(); s.fire("submit", form, { submitter: button }); });
  s.click(link(s));
  await wait(400);
  assert(JSON.stringify(sent) === JSON.stringify([{ action: "https://bank.example/pay", target: "_blank", method: "post" }]), "sent: " + JSON.stringify(sent));
  assert(JSON.stringify(form.attrs) === JSON.stringify({ action: "/basket" }), "as before: " + JSON.stringify(form.attrs));
  const b = setup();
  const f = b.form({ action: "https://bank.example/pay", target: "_blank" });
  Object.assign(f, { isConnected: true, parentNode: { insertBefore() { throw new Error("NotFoundError"); } }, nextSibling: null });
  b.on("click", (e) => { e.preventDefault(); f.submit(); f.isConnected = false; });
  b.click(link(b));
  await wait(400); // an error in a timer fails the test
  assert(b.windows.length === 1, "sent: " + left(b));
});

Deno.test("one click: about:blank in other spellings is an empty window too", async () => {
  for (const address of ["about:blank", "about:BLANK", "ABOUT:blank", "about:blank#x", "about:blank?x", " about:blank "]) {
    const s = setup();
    s.on("click", () => { s.empty = s.win.open(address); });
    s.click(link(s));
    await wait(10);
    assert(s.empty.closed && s.signals === 1, address + ": " + left(s));
  }
  const other = setup();
  other.on("click", () => { other.empty = other.win.open("about:blanket"); });
  other.click(link(other));
  await wait(10);
  assert(!other.empty.closed, "another page of the browser");
});

Deno.test("one click: the link's own named window stays after a slow press, and when the page only writes the link's address into its own", async () => {
  for (const oneWindowPerClick of [false, true]) {
    const bank = { href: "https://bank.example/pay", target: "pay" };
    const slow = setup({ oneWindowPerClick });
    slow.on("mousedown", () => { slow.empty = slow.win.open("", "pay", "width=500"); });
    const a = link(slow, bank);
    slow.activation.isActive = true;
    for (const type of ["pointerdown", "mousedown"]) slow.fire(type, a);
    slow.pass(1400);
    await wait(1300); // the finger is still down
    slow.fire("click", a);
    slow.land("bank.example");
    await wait(10);
    assert(!slow.empty.closed && slow.signals === 0, "slow press: " + left(slow));
    for (const when of ["before", "after", "later"]) {
      const s = setup({ oneWindowPerClick });
      const push = () => s.go("/watch/5", true); // history.pushState
      s.on("click", () => {
        if (when === "before") push();
        s.empty = s.win.open("", "player", "width=500");
        if (when === "after") push();
      });
      s.click(link(s, { href: "/watch/5", target: "player" }));
      await wait(10);
      if (when === "later") push();
      await wait(10);
      assert(!s.empty.closed && s.signals === 0, "pushState " + when + ": " + left(s));
    }
  }
  // A one-page site that stops its link and goes there itself: this tab shows the link.
  const routed = setup();
  routed.on("click", (e) => { e.preventDefault(); routed.empty = routed.win.open("", "x"); routed.go("/next", true); });
  routed.click(link(routed, { target: "x" }));
  await wait(300);
  assert(routed.empty.closed && routed.signals === 1, "one-page site: " + left(routed));
});

Deno.test("one click: with Ctrl or the middle button a named window is never the link's", async () => {
  for (const more of [{ ctrlKey: true }, { button: 1 }]) for (const oneWindowPerClick of [false, true]) {
    const s = setup({ oneWindowPerClick });
    s.on(more.button ? "auxclick" : "click", () => { s.empty = s.win.open("", "x"); });
    s.click(link(s, { target: "x" }), more);
    await wait(10);
    const label = JSON.stringify(more) + " " + oneWindowPerClick + ": ";
    assert(s.signals === 1 && s.windows.every((w) => w.address === HOME + "next"), label + left(s));
  }
});

Deno.test("one click: a window of the link that shows its page already stays, whatever button is used", async () => {
  for (const more of [{}, { ctrlKey: true }, { shiftKey: true }, { button: 1 }]) for (const oneWindowPerClick of [false, true]) {
    const s = setup({ oneWindowPerClick });
    // Opened before this page was loaded: the guard does not know it.
    const chat = s.openWindow("https://chat.example/room", "chat");
    Object.defineProperty(chat, "opener", { set() { throw new Error("SecurityError"); } });
    s.on(more.button ? "auxclick" : "click", () => { s.win.open("", "chat", "width=500"); });
    s.click(link(s, { href: "https://chat.example/start", target: "chat" }), more);
    await wait(10);
    assert(!chat.closed && s.signals === 0, JSON.stringify(more) + " " + oneWindowPerClick + ": " + left(s));
  }
});

// A page of a slow one-page site stops its link, opens an ad, and goes to the link later on.
const slowly = (s, ms, act) => s.on("click", (e) => { if (!e.isTrusted) return; e.preventDefault(); act(); setTimeout(() => { s.pass(ms); s.go("/next", true); }, 300); });
const WITHOUT = {
  "noopener": (s) => s.win.open(AD, "_blank", "noopener"),
  "a made link": (s) => s.el("a", { href: AD, target: "_blank" }).click(),
  "a made form": (s) => s.form({ action: AD, target: "_blank" }).submit(),
};

Deno.test("one click, slow page: an ad window that nobody holds is handed to the worker when the page goes to its link after all", async () => {
  for (const [name, act] of Object.entries(WITHOUT)) for (const ms of [400, 3000]) {
    const s = setup();
    slowly(s, ms, () => act(s));
    s.click(link(s));
    await wait(290);
    assert(s.windows.length === 1 && !s.back.length, name + ": the stand-in opened: " + left(s));
    await wait(60);
    assert(s.back.length === 1 && s.back[0] === ms, name + " after " + ms + ": " + JSON.stringify(s.back));
    s.go("/next", true);
    assert(s.back.length === 1, name + ": told once");
  }
});

Deno.test("one click, slow page: nothing is handed over when the page stays, goes elsewhere, comes in time or much later", async () => {
  for (const [label, go, ms] of [["stays", null, 0], ["elsewhere", "/other", 400], ["much later", "/next", 6000]]) {
    const s = setup();
    s.on("click", (e) => { if (e.isTrusted) { e.preventDefault(); WITHOUT.noopener(s); } });
    s.click(link(s));
    await wait(300);
    s.pass(ms);
    if (go) s.go(go, true);
    assert(!s.back.length && s.windows.length === 1, label + ": " + JSON.stringify(s.back) + left(s));
  }
  const s = setup();
  s.on("click", (e) => { if (e.isTrusted) { e.preventDefault(); WITHOUT.noopener(s); s.go("/next", true); } });
  s.click(link(s));
  await wait(300);
  assert(!s.back.length && !s.windows.length, "in time: it never opened");
});

Deno.test("one click, slow page: a second click, or a key, before the page went to the link of the first one", async () => {
  for (const next of ["the same link", "another link", "plain text", "a key"]) {
    for (const [name, act] of [["with a handle", (s) => s.win.open(AD)], ["noopener", WITHOUT.noopener]]) {
      const s = setup();
      let n = 0;
      s.on("click", (e) => { if (e.isTrusted && !n++) { e.preventDefault(); act(s); } else e.preventDefault(); });
      const a = link(s);
      s.click(a);
      await until(() => s.windows.length);
      s.pass(1000);
      if (next === "a key") s.fire("keydown", s.el("input"), { key: "x" });
      else s.click(next === "the same link" ? a : next === "another link" ? link(s, { href: "/third" }) : s.el("p"));
      s.pass(500);
      s.go("/next", true);
      await wait(10);
      if (name === "noopener") assert(s.back.length === 1, next + ", " + name + ": " + JSON.stringify(s.back));
      else assert(!s.windows.length && s.signals === 1, next + ", " + name + ": " + left(s));
    }
  }
});

Deno.test("one click, slow page: the window of a later click stays when the page goes to the link of an earlier one", async () => {
  const s = setup();
  let n = 0;
  s.on("click", (e) => { if (!e.isTrusted) return; e.preventDefault(); s.win.open(n++ ? "https://article.example/" : AD); });
  s.click(link(s));
  await until(() => s.windows.length);
  s.pass(800);
  s.click(link(s, { href: "/story" }));
  await until(() => s.windows.length > 1);
  s.go("/next", true);
  await wait(10);
  assert(s.windows.length === 1 && s.windows[0].address === "https://article.example/", left(s));
});

Deno.test("one click, slow page: a double click whose second click is on plain text: the page goes to the link all the same", async () => {
  const s = setup();
  let n = 0;
  s.on("click", (e) => { if (e.isTrusted && !n++) { e.preventDefault(); WITHOUT.noopener(s); } });
  s.click(link(s, { href: "https://shop.example/a" }));
  await wait(60);
  s.click(s.el("p"));
  await until(() => s.windows.length);
  s.go("https://shop.example/a");
  assert(s.at === "https://shop.example/a" && s.back.length === 1, JSON.stringify([s.at, s.back, s.signals]));
});

Deno.test("one click, slow page: the notice goes with the visitor to the link of the earlier click", async () => {
  for (const [href, leaving] of [["/next", true], ["https://shop.example/a", false]]) {
    const s = setup();
    let n = 0;
    s.on("click", (e) => { if (e.isTrusted && !n++) { e.preventDefault(); WITHOUT.noopener(s); } });
    s.click(link(s, { href }));
    await until(() => s.windows.length);
    s.click(s.el("p"));
    s.go(href);
    assert(s.back.length === 1 && s.leaving === leaving, href + ": " + JSON.stringify([s.back, s.leaving]));
  }
});
