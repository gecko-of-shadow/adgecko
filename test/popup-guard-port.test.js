// The pop-up guard shares its JavaScript world with the page. What comes over the
// private port (src/settings/flags.js) must not reach the page through
// Object.prototype or Array.prototype, and the page must not add to it: the host
// that a window of the page landed on is a secret of another site (review of
// 7d737a8, 2026-12-25). The real file runs here, with a real MessageChannel.
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import clipboardSource from "../src/guards/clipboard.js" with { type: "text" };
import fakeSource from "../src/guards/fake-replies.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };

function assert(c, l) { if (!c) throw new Error(l); }
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const SECRET = "secret-landing.other.example";

// A page with the guard in it. `say` is the extension's side of the port.
function page(change) {
  const listeners = {};
  const opened = [];
  const state = { last: null };
  const win = {
    open(url, ...more) {
      state.args = [url, ...more];
      const w = { shut() { w.closed = true; }, closed: false, landed: false, close() { w.closed = true; }, get document() { if (w.landed) throw new Error("SecurityError"); return {}; } };
      opened.push([String(url ?? ""), w]);
      state.last = w;
      return w;
    },
    addEventListener(type, f) { (listeners[type] ||= []).push(f); },
    removeEventListener(type, f) { listeners[type] = (listeners[type] || []).filter((x) => x !== f); },
    dispatchEvent() {},
  };
  win.top = win;
  if (change) change(win);
  const location = { href: "https://news.example/", hostname: "news.example", origin: "https://news.example", protocol: "https:" };
  new Function("window", "document", "navigator", "location", popupsSource)(win, { baseURI: location.href, querySelector: () => null }, { userActivation: { isActive: true } }, location);
  const channel = new MessageChannel();
  const heard = [];
  channel.port1.onmessage = (m) => heard.push(m.data);
  for (const f of listeners["gk-p1"]) f(new MessageEvent("gk-p1", { ports: [channel.port2] }));
  return {
    win, opened, state, heard, port: channel.port2, say: async (m) => { channel.port1.postMessage(m); await wait(); }, close: () => channel.port1.close(),
    click: () => { for (const type of ["pointerdown", "click"]) for (const f of listeners[type]) f({ isTrusted: true, type, target: { closest: () => null, getAttribute: () => null } }); },
  };
}
// The page puts something on a prototype of its own world, for as long as `run` takes.
async function poisoned(proto, props, run) {
  for (const [k, d] of Object.entries(props)) Object.defineProperty(proto, k, Object.assign({ configurable: true }, d));
  try {
    return await run();
  } finally {
    for (const k of Object.keys(props)) delete proto[k];
  }
}
const quiet = (name, fn) => Deno.test({ name, sanitizeOps: false, sanitizeResources: false, fn });

quiet("port: no getter or setter of the page sees the host that its window landed on", async () => {
  const p = page();
  await p.say({ f: { guardPopups: true } });
  p.click();
  p.win.open("about:blank");
  p.opened[0][1].landed = true;
  const seen = [];
  const look = (o) => { try { if (Object.values(o).includes(SECRET)) seen.push(JSON.stringify(o)); } catch { /* not an object */ } };
  const props = {};
  for (const k of ["f", "g", "w", "close", "landed", "leaving", "windows", "click", "url", "host", "waits", "timer", "filled", "shown", "went", "look"]) {
    props[k] = { get() { look(this); return undefined; }, set(v) { look(this); const o = this; if (o && typeof o === "object") { Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true }); setTimeout(() => look(o), 0); } } };
  }
  await poisoned(Object.prototype, props, () => p.say({ landed: SECRET }));
  await wait();
  assert(p.opened[0][1].closed, "the guard did its work");
  assert(p.heard.some((m) => m.w && m.w.host === SECRET && m.w.landed === true), "and reported it: " + JSON.stringify(p.heard));
  assert(!seen.length, "the page read: " + seen);
  p.close();
});

quiet("port: the page cannot give itself an \"Always allow\", nor close or judge windows", async () => {
  const p = page();
  await poisoned(Object.prototype, { windows: { value: ["ads.example"], writable: true } }, async () => {
    await p.say({ f: { guardPopups: true } });
    p.click();
    assert(p.win.open("https://x.ads.example/pop") === null, "opened: " + p.opened.map((x) => x[0]));
  });
  await p.say({ f: { guardPopups: true, windows: ["ads.example"] } });
  p.click();
  assert(p.win.open("https://x.ads.example/pop") !== null, "the visitor's own list counts");
  p.close();
});

quiet("port: a page that catches writes to arrays cannot keep the guard from its windows", async () => {
  const p = page();
  await p.say({ f: { guardPopups: true } });
  await poisoned(Array.prototype, { 0: { get() { return undefined; }, set() {} } }, async () => {
    p.click();
    p.win.open("about:blank");
  });
  p.state.last.landed = true;
  await p.say({ landed: "ads.example" });
  assert(p.state.last.closed, "closed");
  p.close();
});

// A Proxy asks its handler for "get" too. A handler with a prototype takes that
// from the page, which gets the browser's own function with it.
quiet("the page cannot take the browser's own functions out of the guards", async () => {
  const p = page();
  await p.say({ f: { guardPopups: true } });
  const taken = [];
  const trap = (t) => { taken.push(t); return undefined; };
  const props = Object.fromEntries(["get", "has", "ownKeys", "getOwnPropertyDescriptor", "getPrototypeOf", "defineProperty"].map((k) => [k, { value: trap, writable: true }]));
  const names = (f) => { for (const look of [() => f.name, () => "x" in f, () => Object.getPrototypeOf(f), () => Object.keys(f)]) { try { look(); } catch { /* the trap's answer is refused */ } } };
  const clipboard = { writeText() {}, write() {} };
  const listeners = {};
  const win = { addEventListener(t, f) { (listeners[t] ||= []).push(f); }, removeEventListener() {}, dispatchEvent() {} };
  win.top = win;
  new Function("window", "document", "navigator", "location", clipboardSource)(win, { addEventListener() {}, execCommand() {} }, { clipboard }, { hostname: "news.example" });
  const before = [p.win.open, clipboard.writeText, clipboard.write].map(String).length;
  const found = [];
  // Without prototypes in the way: Object.defineProperty itself reads "get".
  for (const k of Object.keys(props)) Object.prototype[k] = trap;
  try {
    for (const f of [p.win.open, clipboard.writeText, clipboard.write]) names(f);
    found.push(...taken.filter((t) => typeof t === "function"));
  } finally {
    for (const k of Object.keys(props)) delete Object.prototype[k];
  }
  assert(before === 3 && !found.length, "taken: " + found.map((f) => f.name));
  p.click();
  assert(p.win.open("https://ads.example/") === null, "the guard still judges");
  p.close();
});

Deno.test("every proxy of the page guards has a handler without a prototype", () => {
  for (const [name, text] of [["popups", popupsSource], ["clipboard", clipboardSource]]) {
    const all = text.match(/new Proxy\([^{]*\{[^\n]*(?:\n[^\n]*)?/g) || [];
    assert(all.length > 0 && all.every((x) => x.includes("__proto__: null")), name + ": " + all.filter((x) => !x.includes("__proto__: null")).join(" / "));
  }
});

quiet("port: the clipboard guard gives the page nothing of the flags either", async () => {
  const listeners = {};
  const win = { addEventListener(t, f) { (listeners[t] ||= []).push(f); }, removeEventListener() {}, dispatchEvent() {} };
  win.top = win;
  new Function("window", "document", "navigator", "location", clipboardSource)(win, { addEventListener() {} }, {}, { hostname: "news.example" });
  const channel = new MessageChannel();
  for (const f of listeners["gk-p1"]) f(new MessageEvent("gk-p1", { ports: [channel.port2] }));
  const seen = [];
  await poisoned(Object.prototype, { look: { get() { if (this && this.f) seen.push(JSON.stringify(this.f)); return undefined; } } }, async () => {
    channel.port1.postMessage({ f: { guardClipboard: true, windows: ["shop.example"] } });
    await wait();
  });
  assert(!seen.length, "the page read: " + seen);
  channel.port1.close();
});

// ---- the call stack (review of 2a70269) ----

// Code of the page that the guard calls (a getter on the page's own window, an
// iterator) can ask V8 for the functions and the `this` of all callers. Strict code
// and what stands above it is left out of that answer. The page's own code is made
// with `new Function`, for this file is strict and would hide everything itself.
const asPage = (body) => new Function("found", "value", `return function () {
  const was = Error.prepareStackTrace, limit = Error.stackTraceLimit;
  try {
    Error.stackTraceLimit = 100;
    Error.prepareStackTrace = function (e, sites) { return sites; };
    const sites = new Error().stack;
    for (let i = 0; i < sites.length; i++) found.push(sites[i].getThis(), sites[i].getFunction());
  } finally {
    Error.prepareStackTrace = was;
    Error.stackTraceLimit = limit;
  }
  ${body}
};`);

Deno.test("stack: the test's own page can read a caller that is not strict", () => {
  const found = [];
  const secret = { call: new Function("f", "return f();") };
  secret.call(asPage("")(found));
  assert(found.includes(secret), "the check below would see nothing");
});

quiet("stack: a getter on the page's own empty window gets neither the port nor a function of the guard", async () => {
  const p = page();
  await p.say({ f: { guardPopups: true } });
  p.click();
  p.win.open("about:blank");
  const w = p.state.last;
  const found = [];
  for (const k of ["closed", "document", "close"]) {
    const d = Object.getOwnPropertyDescriptor(w, k);
    const value = () => (d.get ? d.get.call(w) : d.value);
    Object.defineProperty(w, k, { configurable: true, get: asPage("return value();")(found, value) });
  }
  await p.say({ landed: SECRET });
  assert(!found.includes(p.port) && !found.some((x) => x instanceof MessagePort), "the page has the private port");
  const guard = found.filter((x) => typeof x === "function" && popupsSource.includes(Function.prototype.toString.call(x)));
  assert(!guard.length, "the page has functions of the guard: " + guard.map((f) => String(f).slice(0, 60)));
  p.close();
});

quiet("stack: an iterator of the page gets nothing of the clipboard guard", async () => {
  const clipboard = { writeText() {}, write(items) { return Promise.resolve([...items].length); } };
  class ClipboardItem { get types() { return []; } getType() {} }
  class Blob { text() {} }
  const win = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, ClipboardItem, Blob };
  win.top = win;
  const native = clipboard.write;
  new Function("window", "document", "navigator", "location", clipboardSource)(win, { addEventListener() {} }, { clipboard }, { hostname: "news.example" });
  assert(clipboard.write !== native, "guarded");
  const found = [];
  await clipboard.write({ [Symbol.iterator]: asPage("return [][Symbol.iterator]();")(found) });
  assert(!found.some((x) => x === native || (x && typeof x === "object" && typeof x.apply === "function")), "the page has the handler, and with it the browser's own function");
  assert(!found.some((x) => typeof x === "function" && clipboardSource.includes(Function.prototype.toString.call(x))), "the page has a function of the guard");
});

Deno.test("stack: every page guard is strict from its first line; no caller of page code can be read", () => {
  const guards = manifest.content_scripts.filter((c) => c.world === "MAIN").flatMap((c) => c.js).filter((f) => f.startsWith("src/guards/"));
  assert(guards.length === 3, "guards: " + guards);
  for (const [name, text] of [["clipboard", clipboardSource], ["popups", popupsSource], ["fake-replies", fakeSource]]) {
    assert(/^\(\(\) => \{\r?\n"use strict";/m.test(text), name);
    assert((text.match(/"use strict"/g) || []).length === 1, name + ": once");
  }
});

quiet("a window that the page changed is closed with the browser's own close()", async () => {
  const p = page((win) => { win.close = function () { this.shut(); }; });
  await p.say({ f: { guardPopups: true } });
  p.click();
  p.win.open("about:blank");
  const w = p.state.last;
  w.close = () => {};
  w.landed = true;
  await p.say({ landed: "ads.example" });
  assert(w.closed, "still open");
  p.close();
});

quiet("the name and the features of a window are read once", async () => {
  const p = page();
  await p.say({ f: { guardPopups: true } });
  let n = 0;
  const twice = (a, b) => ({ toString: () => (n++ % 2 ? b : a) });
  p.win.open("https://shop.example/x", twice("_self", "_blank"), twice("popup", "noopener"));
  assert(p.state.args[1] === "_self" && n === 2, "given on: " + p.state.args[1] + ", read " + n + " times");
  assert(p.state.args.every((x) => typeof x === "string"), "text only: " + p.state.args.map((x) => typeof x));
  p.close();
});
