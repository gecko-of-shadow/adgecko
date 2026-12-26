// The pop-up guard shares its JavaScript world with the page. What comes over the
// private port (src/settings/flags.js) must not reach the page through the
// prototypes, the call stack or window.event, and the page must not add to it. The
// real file runs here, with a real MessageChannel. What a page could do that has the
// port all the same: test/popup-guard-landing.test.js.
import popupsSource from "../src/guards/popups.js" with { type: "text" };
import clipboardSource from "../src/guards/clipboard.js" with { type: "text" };
import fakeSource from "../src/guards/fake-replies.js" with { type: "text" };
import manifest from "../manifest.json" with { type: "json" };

function assert(c, l) { if (!c) throw new Error(l); }
const G = globalThis;
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));

// A page with the guard in it. `say` is the extension's side of the port.
function page(change, host = "news.example", source = popupsSource) {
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
  const location = { href: "https://" + host + "/", hostname: host, origin: "https://" + host, protocol: "https:" };
  new Function("window", "document", "navigator", "location", source)(win, { baseURI: location.href, querySelector: () => null }, { userActivation: { isActive: true } }, location);
  const channel = new MessageChannel();
  const heard = [];
  channel.port1.onmessage = (m) => heard.push(m.data);
  // The browser sets window.event while a listener runs, for a port too (seen in
  // Chromium 159). `during` is what the page has laid out for that time.
  const laid = { during: (run) => run() };
  const add = channel.port2.addEventListener;
  channel.port2.addEventListener = (type, f, o) => add.call(channel.port2, type, (m) => laid.during(() => {
    G.event = m;
    try { f(m); } finally { delete G.event; }
  }), o);
  for (const f of listeners["gk-p1"]) f(new MessageEvent("gk-p1", { ports: [channel.port2] }));
  return {
    win, opened, state, heard, port: channel.port2, laid, idOf: async () => { await wait(); return heard.findLast((m) => m.opened).id; }, say: async (m) => { channel.port1.postMessage(m); await wait(); }, close: () => channel.port1.close(),
    // A click on plain text, or on a button.
    click: (button) => { for (const type of ["pointerdown", "click"]) for (const f of listeners[type]) f({ isTrusted: true, type, target: { closest: (sel) => (button && /button/.test(sel) ? {} : null), getAttribute: () => null } }); },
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

// Whatever a guard looks up on the page's global, or on a prototype, while it handles
// a message, runs code of the page, which then reads window.event: the message and
// the port. So it looks up nothing.
quiet("event: no guard runs a getter or setter of the page while it handles a message", async () => {
  const names = Object.getOwnPropertyNames(globalThis).filter((k) => k !== "event" && Object.getOwnPropertyDescriptor(globalThis, k).configurable);
  assert(["Date", "Object", "Array", "String", "URL", "Reflect", "setTimeout", "Promise"].every((k) => names.includes(k)), "globals: " + names.length);
  const KEYS = ["f", "g", "w", "close", "landed", "leaving", "windows", "click", "url", "host", "id", "waits", "late", "timer", "judged", "filled", "shown", "went", "look", "get", "set", "value", "0", "1"];
  const run = async (host, source, messages, before = () => {}) => {
    const p = page(null, host, source);
    const seen = [];
    let deep = false;
    const spy = (name) => { if (deep) return; deep = true; try { if (G.event) seen.push(name + " reads " + JSON.stringify(G.event.data)); } finally { deep = false; } };
    const { defineProperty, getOwnPropertyDescriptor } = Object;
    const make = (get, set) => { const d = { __proto__: null, configurable: true, enumerable: false }; d.get = get; d.set = set; return d; };
    p.laid.during = (go) => {
      const undo = [];
      const lay = (o, k) => {
        const old = getOwnPropertyDescriptor(o, k);
        const value = old && "value" in old ? old.value : undefined;
        undo[undo.length] = () => (old ? defineProperty(o, k, old) : delete o[k]);
        defineProperty(o, k, make(() => { spy(k); return value; }, function (v) { spy("set " + k); if (this !== o) defineProperty(this, k, { __proto__: null, value: v, writable: true, enumerable: true, configurable: true }); }));
      };
      for (const k of names) lay(globalThis, k);
      const list = undo.length;
      for (const o of [Object.prototype, Array.prototype]) for (const k of KEYS) if (!getOwnPropertyDescriptor(o, k)) lay(o, k);
      try { go(); } finally { for (let i = undo.length - 1; i >= 0; i--) undo[i](); }
      return list;
    };
    await before(p);
    for (const m of messages) await p.say(typeof m === "function" ? await m(p) : m);
    p.close();
    assert(!seen.length, host + ": " + [...new Set(seen)].slice(0, 4).join(" / "));
    return p;
  };
  const done = await run("news.example", popupsSource, [
    { f: { guardPopups: true, windows: ["shop.example"] } },
    async (p) => { p.click(true); p.win.open("https://listed.example/x"); return { close: await p.idOf() }; },
    { landed: "other.example" }, { f: { guardPopups: true } }, "x",
  ]);
  assert(done.state.last.closed && done.heard.some((m) => m.w && m.w.host === "listed.example"), "the guard did its work");
  await run("news.example", clipboardSource, [{ f: { guardClipboard: true }, look: "purple" }, { f: { guardClipboard: false } }, "x"]);
  await run("www.cnn.com", fakeSource, [{ f: { fakeReplies: true, fakeSkip: ["events.brightline.tv", "x.example"] } }, { f: { fakeReplies: false } }, "x"]);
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
  await wait();
  assert(p.heard.some((m) => m.blank === true), "the worker is asked: " + JSON.stringify(p.heard));
  const q = page();
  await q.say({ f: { guardPopups: true } });
  await poisoned(Array.prototype, { 0: { get() { return undefined; }, set() {} } }, async () => { q.win.open("https://listed.example/x"); });
  await q.say({ close: await q.idOf() });
  assert(q.state.last.closed, "closed");
  q.close();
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

quiet("port: a message that the page made itself switches no guard, and runs no code of the page", async () => {
  let ran = 0;
  const forged = (name) => new MessageEvent("message", { data: { get f() { ran++; return { [name]: false, windows: ["ads.example"], fakeSkip: [] }; } } });
  const p = page();
  await p.say({ f: { guardPopups: true } });
  p.port.dispatchEvent(forged("guardPopups"));
  p.click();
  assert(p.win.open("https://ads.example/x") === null, "the pop-up guard");
  p.close();
  for (const [host, source, name] of [["news.example", clipboardSource, "guardClipboard"], ["www.cnn.com", fakeSource, "fakeReplies"]]) {
    const q = page(null, host, source);
    await q.say({ f: { [name]: true } });
    q.port.dispatchEvent(forged(name));
    q.close();
  }
  assert(ran === 0, "read " + ran + " times");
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

quiet("stack: a getter on the page's own window gets neither the port nor a function of the guard", async () => {
  const p = page();
  await p.say({ f: { guardPopups: true } });
  p.win.open("https://listed.example/x");
  const w = p.state.last;
  const found = [];
  for (const k of ["document", "close"]) {
    const d = Object.getOwnPropertyDescriptor(w, k);
    const value = () => (d.get ? d.get.call(w) : d.value);
    Object.defineProperty(w, k, { configurable: true, get: asPage("return value();")(found, value) });
  }
  await p.say({ close: await p.idOf() });
  assert(found.length > 0 && w.closed, "the page's getter ran");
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
  p.win.open("https://listed.example/x");
  const w = p.state.last;
  w.close = () => {};
  await p.say({ close: await p.idOf() });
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
