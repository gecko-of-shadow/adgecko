// Part A of docs/proposals/stand-ins.md (section 2.8): the page-world script
// src/guards/fake-replies.js. On a page of the reply table, a page fetch or
// XMLHttpRequest call to a listed request host gets a fake reply (status 200,
// empty body, owner decision 29) while the switch is on. Everything else goes
// to the native function unchanged. Source text with fake globals, as
// test/guards.test.js does. The behaviour in Chrome is UNVERIFIED.
import src from "../src/guards/fake-replies.js" with { type: "text" };
import { unwrapMain } from "./fixtures/main-source.mjs";
function assert(c, l) { if (!c) throw new Error(l); }
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const load = () => {
  const api = {};
  new Function(`${unwrapMain(src)}\nreturn installFakeReplies;`)()(api);
  return api;
};

// A small XMLHttpRequest model: native getters on the prototype, as in Chrome.
// calls gets { name, self, args } of each native open and send: all the
// arguments and "this". The native open throws for the marker method "TRACE"
// and changes nothing then.
function makeXHR(log, calls = []) {
  class FakeXHR extends EventTarget {
    constructor() {
      super();
      this._rs = 0;
      this._type = "";
    }
    open(...args) {
      if (args[0] === "TRACE") throw new Error("native open refused the method");
      calls.push({ name: "open", self: this, args });
      log.push(["open", String(args[1]), args[2]]);
      this._rs = 1;
    }
    send(...args) {
      calls.push({ name: "send", self: this, args });
      log.push(["send", args[0]]);
    }
    abort() { log.push(["abort"]); }
    getAllResponseHeaders() { return "native"; }
    getResponseHeader() { return "native"; }
  }
  const g = (k, f) => Object.defineProperty(FakeXHR.prototype, k, { configurable: true, enumerable: true, get: f });
  g("readyState", function () { return this._rs; });
  g("status", () => 0);
  g("statusText", () => "");
  g("responseText", () => "native");
  g("response", () => "native");
  g("responseXML", () => null);
  g("responseURL", () => "");
  Object.defineProperty(FakeXHR.prototype, "responseType", { configurable: true, enumerable: true, get() {
    // _typeFails: the read of responseType throws for this request.
    if (this._typeFails) throw new Error("responseType cannot be read");
    return this._type;
  }, set(v) { this._type = v; } });
  return FakeXHR;
}

// origin: window.origin of the fake window (the script reads it at install).
// skip: the first value of env.skipHosts(); state.skip changes it later.
// With no skip option the env has no skipHosts function.
// manualTimers: the fake window gets its own setTimeout, which only stores the
// callbacks; runTimers() calls them. A test then needs no await.
function setup({ page = "edition.cnn.com", base = null, flag = true, origin = null, skip = null, manualTimers = false } = {}) {
  const api = load();
  const log = [];
  const calls = [];
  const nativeFetch = function (...args) {
    calls.push({ name: "fetch", self: this, args });
    log.push(["fetch", args[0]]);
    return "native"; // not a promise: the poisoning test replaces Promise.resolve
  };
  const XHR = makeXHR(log, calls);
  const proto = { open: XHR.prototype.open, send: XHR.prototype.send };
  // The document is an instance of the Node class of the window, and baseURI
  // is a getter on the prototype, as in Chrome: the script captures it.
  class FakeNode {}
  Object.defineProperty(FakeNode.prototype, "baseURI", { configurable: true, enumerable: true, get() { return this._base; }, set(v) { this._base = v; } });
  const href = "https://" + page + "/2026/11/28/story/index.html";
  const win = { fetch: nativeFetch, XMLHttpRequest: XHR, Node: FakeNode, origin: origin || "https://" + page };
  const timers = [];
  if (manualTimers) win.setTimeout = (fn) => timers.push(fn);
  const runTimers = () => {
    for (const fn of timers.splice(0)) fn();
  };
  const doc = new FakeNode();
  doc.baseURI = base || href;
  const state = { flag, skip };
  const hosts = api.hostsFor(page);
  const env = { window: win, document: doc, location: { href }, hosts, flagOn: () => {
    if (state.flag === "throw") throw new Error("internal");
    return state.flag;
  } };
  // Without a skip option the env has no skipHosts, as before that key existed.
  if (skip !== null) env.skipHosts = () => state.skip;
  const installed = hosts ? api.install(env) : false;
  // The calls of one native function, in order.
  const callsOf = (name) => calls.filter((c) => c.name === name);
  return { api, log, calls, callsOf, win, XHR, proto, nativeFetch, state, hosts, installed, doc, runTimers };
}

Deno.test("fake replies: the reply table is stage A1 (3 page domains, the 3 brightline hosts)", () => {
  const api = load();
  const want = ["cdn-media.brightline.tv", "events.brightline.tv", "services.brightline.tv"];
  assert(JSON.stringify(Object.keys(api.TABLE)) === JSON.stringify(["cnn.com", "discoveryplus.com", "hbomax.com"]), JSON.stringify(api.TABLE));
  for (const p of Object.keys(api.TABLE)) assert(JSON.stringify(api.TABLE[p]) === JSON.stringify(want), p + ": " + api.TABLE[p]);
  assert(JSON.stringify(api.hostsFor("www.cnn.com")) === JSON.stringify(want), "subdomain of a page domain");
  assert(JSON.stringify(api.hostsFor("CNN.COM.")) === JSON.stringify(want), "upper case and trailing dot");
  for (const h of ["notcnn.com", "cnn.com.evil.example", "news.example", "com", "", "brightline.tv"]) assert(api.hostsFor(h) === null, "no entry for " + h);
});

Deno.test("fake replies: on a page with no entry, fetch and the XMLHttpRequest methods are unchanged, and no port is asked for", () => {
  const log = [];
  const XHR = makeXHR(log);
  const open = XHR.prototype.open;
  const send = XHR.prototype.send;
  const descs = JSON.stringify(Object.getOwnPropertyNames(XHR.prototype).map((k) => [k, typeof Object.getOwnPropertyDescriptor(XHR.prototype, k).get]));
  const getStatus = Object.getOwnPropertyDescriptor(XHR.prototype, "status").get;
  const fetchFn = () => Promise.resolve("native");
  const win = new EventTarget();
  win.fetch = fetchFn;
  win.XMLHttpRequest = XHR;
  const events = [];
  const dispatch = win.dispatchEvent.bind(win);
  win.dispatchEvent = (e) => { events.push(e.type); return dispatch(e); };
  const added = [];
  const addL = win.addEventListener.bind(win);
  win.addEventListener = (t, ...rest) => { added.push(t); return addL(t, ...rest); };
  new Function("window", "document", "location", src)(win, { baseURI: "https://news.example/" }, { hostname: "news.example", href: "https://news.example/" });
  assert(win.fetch === fetchFn, "fetch changed");
  assert(XHR.prototype.open === open && XHR.prototype.send === send, "open or send changed");
  assert(Object.getOwnPropertyDescriptor(XHR.prototype, "status").get === getStatus, "a getter changed");
  assert(JSON.stringify(Object.getOwnPropertyNames(XHR.prototype).map((k) => [k, typeof Object.getOwnPropertyDescriptor(XHR.prototype, k).get])) === descs, "prototype shape changed");
  assert(events.length === 0 && added.length === 0, "asked for a port or added a listener: " + events.concat(added));
});

Deno.test("fake replies: switch off, the native fetch and XMLHttpRequest get the call with the same arguments", async () => {
  const t = setup({ flag: false });
  assert(t.installed === true, "installed on a listed page");
  const init = { credentials: "include" };
  const r = await t.win.fetch("https://cdn-media.brightline.tv/config/v3/1018.json", init);
  assert(r === "native" && t.log[0][0] === "fetch" && t.log[0][1] === "https://cdn-media.brightline.tv/config/v3/1018.json", JSON.stringify(t.log));
  const f = t.calls[0];
  assert(f.args.length === 2 && f.args[1] === init && f.self === t.win, "fetch: the same init object, 2 arguments and the same this");
  const x = new t.win.XMLHttpRequest();
  x.open("GET", "https://events.brightline.tv/track");
  x.send("body");
  assert(JSON.stringify(t.log.slice(1)) === JSON.stringify([["open", "https://events.brightline.tv/track", null], ["send", "body"]]), JSON.stringify(t.log));
  assert(t.calls[1].args.length === 2 && t.calls[1].self === x && t.calls[2].args.length === 1 && t.calls[2].self === x, "open with 2 arguments and send with 1 argument, on the request");
  // open() with all five arguments: method, url, async, user, password.
  const y = new t.win.XMLHttpRequest();
  y.open("POST", "https://events.brightline.tv/track", true, "u1", "p1");
  const o = t.callsOf("open")[1];
  assert(JSON.stringify(o.args) === JSON.stringify(["POST", "https://events.brightline.tv/track", true, "u1", "p1"]) && o.self === y, "open: five arguments: " + JSON.stringify(o.args));
  // A call with no argument gives the native fetch no argument.
  await t.win.fetch();
  assert(t.callsOf("fetch")[1].args.length === 0, "fetch() with no argument");
});

Deno.test("fake replies: switch on and a host that is not listed, the native fetch and open get all the arguments unchanged", async () => {
  const t = setup();
  const U = "https://www.cnn.com/data.json";
  const init = { method: "POST", body: "b" };
  assert((await t.win.fetch(U, init, "third")) === "native", "not native");
  const f = t.callsOf("fetch")[0];
  assert(f.args.length === 3 && f.args[0] === U && f.args[1] === init && f.args[2] === "third" && f.self === t.win, "fetch arguments");
  assert((await t.win.fetch(U)) === "native" && t.callsOf("fetch")[1].args.length === 1, "fetch with one argument");
  const x = new t.win.XMLHttpRequest();
  x.open("PUT", U, true, "u1", "p1");
  x.send("body");
  const o = t.callsOf("open")[0];
  assert(JSON.stringify(o.args) === JSON.stringify(["PUT", U, true, "u1", "p1"]) && o.self === x, "open: five arguments: " + JSON.stringify(o.args));
  const s = t.callsOf("send")[0];
  assert(s.args.length === 1 && s.args[0] === "body" && s.self === x, "send arguments");
  // An address that the script converts to text: the other arguments and
  // their count stay the same.
  await t.win.fetch(new URL(U), init);
  const c = t.callsOf("fetch")[2];
  assert(c.args.length === 2 && c.args[0] === U && c.args[1] === init && c.self === t.win, "fetch with a URL object and init");
  const z = new t.win.XMLHttpRequest();
  z.open("PUT", new URL(U), false, "u1", "p1");
  const oz = t.callsOf("open")[1];
  assert(JSON.stringify(oz.args) === JSON.stringify(["PUT", U, false, "u1", "p1"]) && oz.self === z, "open with a URL object: " + JSON.stringify(oz.args));
  z.open("GET", new URL(U));
  assert(t.callsOf("open")[2].args.length === 2, "open with a URL object and 2 arguments");
});

Deno.test("fake replies: switch on and a listed host, the native function gets no call; status 200 and an empty body", async () => {
  const t = setup();
  const r = await t.win.fetch("https://cdn-media.brightline.tv/config/v3/1018.json");
  assert(t.log.length === 0, "native fetch called: " + JSON.stringify(t.log));
  assert(r instanceof Response && r.status === 200 && r.ok, "status " + (r && r.status));
  assert((await r.text()) === "" && r.headers.get("content-type") === null, "empty body, no content type");
  const x = new t.win.XMLHttpRequest();
  x.open("GET", "https://services.brightline.tv/v1/ads?x=1");
  x.send();
  assert(JSON.stringify(t.log) === JSON.stringify([["open", "https://services.brightline.tv/v1/ads?x=1", null]]), "native send called: " + JSON.stringify(t.log));
  assert(x.readyState === 1 && x.status === 0, "not done before the timer");
  await tick();
  assert(x.readyState === 4 && x.status === 200 && x.statusText === "OK", `state ${x.readyState} ${x.status}`);
  assert(x.responseText === "" && x.response === "" && x.responseXML === null, "empty text");
  assert(x.responseURL === "https://services.brightline.tv/v1/ads?x=1", "responseURL " + x.responseURL);
  assert(x.getAllResponseHeaders() === "" && x.getResponseHeader("content-type") === null, "no headers");
  const j = new t.win.XMLHttpRequest();
  j.responseType = "json";
  j.open("GET", "https://cdn-media.brightline.tv/config/v3/1018.json", true);
  j.send();
  await tick();
  assert(j.status === 200 && j.response === null, "json response with an empty body is null: " + j.response);
  // A request that is not faked keeps the native values.
  const n = new t.win.XMLHttpRequest();
  n.open("GET", "https://www.cnn.com/data.json");
  n.send();
  await tick();
  assert(n.status === 0 && n.responseText === "native" && n.getAllResponseHeaders() === "native", "native getters for other requests");
  // A faked request opened again is native again.
  x.open("GET", "https://www.cnn.com/other.json");
  assert(x.readyState === 1 && x.responseText === "native", "open() again resets the fake reply");
});

Deno.test("fake replies: a subdomain of a listed host matches; bare brightline.tv and look-alikes do not", async () => {
  const t = setup();
  const faked = async (url) => {
    const before = t.log.length;
    await t.win.fetch(url);
    return t.log.length === before;
  };
  assert(await faked("https://x.cdn-media.brightline.tv/a.json"), "subdomain");
  assert(await faked("https://EVENTS.BRIGHTLINE.TV/track"), "upper case");
  // A request host with a trailing dot is not listed: the native fetch gets it.
  assert(!(await faked("https://events.brightline.tv./x")) && t.log[t.log.length - 1][1] === "https://events.brightline.tv./x", "trailing dot: " + JSON.stringify(t.log));
  assert(!(await faked("https://x.cdn-media.brightline.tv./a.json")), "subdomain with a trailing dot");
  assert(await faked("http://events.brightline.tv/track"), "http");
  for (const u of ["https://brightline.tv/config.json", "https://xbrightline.tv/a", "https://cdn-media.brightline.tv.evil.example/a", "https://xcdn-media.brightline.tv/a", "https://www.cnn.com/a.json"]) {
    assert(!(await faked(u)), "faked: " + u);
  }
  assert(!(await faked("data:application/json,{}")), "data: address");
  assert(!(await faked("not a url :// at all")), "relative junk resolves to the page host");
  const x = new t.win.XMLHttpRequest();
  x.open("GET", "https://events.brightline.tv./x");
  x.send();
  await tick();
  assert(t.callsOf("send").length === 1 && x.status === 0, "XMLHttpRequest to a host with a trailing dot goes to the native send");
  // The page host with a trailing dot still has its entry.
  assert(JSON.stringify(t.api.hostsFor("edition.cnn.com.")) === JSON.stringify(t.hosts), "page host with a trailing dot");
  assert(t.api.pageHost({ hostname: "edition.cnn.com." }, {}) === "edition.cnn.com", "pageHost with a trailing dot");
});

Deno.test("fake replies: a relative address, a URL object and a Request object are read correctly", async () => {
  const t = setup({ base: "https://cdn-media.brightline.tv/config/" });
  const faked = async (input) => {
    const before = t.log.length;
    await t.win.fetch(input);
    return t.log.length === before;
  };
  assert(await faked("v3/1018.json"), "relative against the document base URL");
  assert(await faked("//events.brightline.tv/track"), "scheme-relative");
  assert(await faked(new URL("https://services.brightline.tv/x")), "URL object");
  assert(await faked(new Request("https://services.brightline.tv/x", { method: "POST" })), "Request object");
  assert(await faked({ toString: () => "https://events.brightline.tv/t" }), "object with toString");
  assert(!(await faked(new Request("https://www.cnn.com/x"))), "Request to another host");
  t.doc.baseURI = "https://www.cnn.com/a/";
  assert(!(await faked("v3/1018.json")), "relative against the page");
  const x = new t.win.XMLHttpRequest();
  x.open("GET", new URL("https://events.brightline.tv/track"));
  x.send();
  await tick();
  assert(x.status === 200 && !t.log.some((l) => l[0] === "send"), "XMLHttpRequest with a URL object");
});

Deno.test("fake replies: an internal error calls the native function (fail-open)", async () => {
  const t = setup();
  t.state.flag = "throw";
  assert((await t.win.fetch("https://cdn-media.brightline.tv/a.json")) === "native", "fetch fails open");
  const x = new t.win.XMLHttpRequest();
  x.open("GET", "https://events.brightline.tv/track");
  x.send();
  assert(t.log.some((l) => l[0] === "send"), "send fails open");
  // A synchronous request is never faked (a timer cannot answer it).
  t.state.flag = true;
  const s = new t.win.XMLHttpRequest();
  s.open("GET", "https://events.brightline.tv/track", false);
  s.send();
  assert(t.log.filter((l) => l[0] === "send").length === 2, "sync request goes to the native send");
  // A fetch input whose text cannot be read goes to the native fetch.
  const bad = { toString() { throw new Error("page trap"); } };
  let threw = false;
  try { await t.win.fetch(bad); } catch { threw = true; }
  assert(!threw && t.log.some((l) => l[0] === "fetch" && l[1] === bad), "unreadable input goes native");
});

Deno.test("fake replies: built-ins that the page changes after the script ran do not change the result", async () => {
  const t = setup({ base: "https://cdn-media.brightline.tv/config/" });
  const saved = {
    URL: globalThis.URL, slice: String.prototype.slice, indexOf: String.prototype.indexOf, lower: String.prototype.toLowerCase,
    get: WeakMap.prototype.get, set: WeakMap.prototype.set, del: WeakMap.prototype.delete,
    apply: Function.prototype.apply, call: Function.prototype.call, reflectApply: Reflect.apply,
    dispatch: EventTarget.prototype.dispatchEvent, isProto: Object.prototype.isPrototypeOf,
    Response: globalThis.Response, Event: globalThis.Event, ProgressEvent: globalThis.ProgressEvent,
    resolve: Promise.resolve, hostname: Object.getOwnPropertyDescriptor(URL.prototype, "hostname"),
    protocol: Object.getOwnPropertyDescriptor(URL.prototype, "protocol"), href: Object.getOwnPropertyDescriptor(URL.prototype, "href"),
  };
  const poisoned = class { constructor() { throw new Error("poisoned"); } };
  try {
    globalThis.URL = class { constructor() { throw new Error("poisoned"); } };
    t.win.URL = globalThis.URL;
    String.prototype.slice = () => "x";
    String.prototype.indexOf = () => -1;
    String.prototype.toLowerCase = () => "x";
    WeakMap.prototype.get = () => undefined;
    WeakMap.prototype.set = () => { throw new Error("poisoned"); };
    WeakMap.prototype.delete = () => { throw new Error("poisoned"); };
    Function.prototype.apply = () => { throw new Error("poisoned"); };
    Function.prototype.call = () => { throw new Error("poisoned"); };
    Reflect.apply = () => { throw new Error("poisoned"); };
    EventTarget.prototype.dispatchEvent = () => { throw new Error("poisoned"); };
    Object.prototype.isPrototypeOf = () => false;
    globalThis.Response = poisoned;
    globalThis.Event = poisoned;
    globalThis.ProgressEvent = poisoned;
    Promise.resolve = () => Promise.reject(new Error("poisoned"));
    Object.defineProperty(saved.URL.prototype, "hostname", { configurable: true, get: () => "www.cnn.com" });
    Object.defineProperty(saved.URL.prototype, "protocol", { configurable: true, get: () => "ftp:" });
    Object.defineProperty(saved.URL.prototype, "href", { configurable: true, get: () => "https://www.cnn.com/poisoned" });
    // The baseURI getter of the Node class of the window: the script uses the
    // getter that it captured at install.
    Object.defineProperty(t.win.Node.prototype, "baseURI", { configurable: true, get: () => "https://www.cnn.com/a/" });
    const r = await t.win.fetch("https://cdn-media.brightline.tv/config/v3/1018.json");
    assert(t.log.length === 0 && r.status === 200, "fetch not faked after poisoning");
    assert(r.url === "https://cdn-media.brightline.tv/config/v3/1018.json", "Response url after poisoning: " + r.url);
    const rel = await t.win.fetch("v3/1018.json");
    assert(t.log.length === 0 && rel.status === 200 && rel.url === "https://cdn-media.brightline.tv/config/v3/1018.json", "relative address after poisoning");
    const x = new t.win.XMLHttpRequest();
    const loads = [];
    const states = [];
    x.addEventListener("load", () => loads.push(x.responseURL));
    x.addEventListener("readystatechange", () => states.push(x.readyState));
    x.open("GET", "https://events.brightline.tv/track");
    x.send();
    await tick();
    assert(x.readyState === 4 && x.status === 200 && !t.log.some((l) => l[0] === "send"), "XMLHttpRequest not faked after poisoning");
    assert(JSON.stringify(states) === JSON.stringify([2, 4]), "readystatechange events after poisoning: " + JSON.stringify(states));
    assert(JSON.stringify(loads) === JSON.stringify(["https://events.brightline.tv/track"]), "load event after poisoning: " + JSON.stringify(loads));
    // open() again removes the old fake state (WeakMap delete), and the new
    // request is faked again.
    x.open("GET", "https://services.brightline.tv/again");
    assert(x.readyState === 1, "open() again after poisoning");
    x.send();
    await tick();
    assert(x.status === 200 && loads.length === 2 && loads[1] === "https://services.brightline.tv/again" && !t.log.some((l) => l[0] === "send"), "second request after poisoning: " + JSON.stringify(loads));
    const n = await t.win.fetch("https://www.cnn.com/a.json");
    assert(n === "native", "other host not native after poisoning");
  } finally {
    globalThis.URL = saved.URL;
    String.prototype.slice = saved.slice;
    String.prototype.indexOf = saved.indexOf;
    String.prototype.toLowerCase = saved.lower;
    WeakMap.prototype.get = saved.get;
    WeakMap.prototype.set = saved.set;
    WeakMap.prototype.delete = saved.del;
    Function.prototype.apply = saved.apply;
    Function.prototype.call = saved.call;
    Reflect.apply = saved.reflectApply;
    EventTarget.prototype.dispatchEvent = saved.dispatch;
    Object.prototype.isPrototypeOf = saved.isProto;
    globalThis.Response = saved.Response;
    globalThis.Event = saved.Event;
    globalThis.ProgressEvent = saved.ProgressEvent;
    Promise.resolve = saved.resolve;
    Object.defineProperty(saved.URL.prototype, "hostname", saved.hostname);
    Object.defineProperty(saved.URL.prototype, "protocol", saved.protocol);
    Object.defineProperty(saved.URL.prototype, "href", saved.href);
  }
});

Deno.test("fake replies: a faked request sends the native events of an empty reply in the native order, each once", async () => {
  const t = setup();
  const x = new t.win.XMLHttpRequest();
  const seen = [];
  for (const type of ["loadstart", "readystatechange", "progress", "load", "loadend", "error", "abort", "timeout"]) x.addEventListener(type, (e) => seen.push(type + ":" + x.readyState + ":" + x.status + ":" + (e.target === x)));
  x.open("GET", "https://cdn-media.brightline.tv/config/v3/1018.json");
  x.send();
  assert(JSON.stringify(seen) === JSON.stringify(["loadstart:1:0:true"]), "events in send(): " + seen);
  await tick();
  assert(JSON.stringify(seen) === JSON.stringify(["loadstart:1:0:true", "readystatechange:2:200:true", "progress:2:200:true", "readystatechange:4:200:true", "load:4:200:true", "loadend:4:200:true"]), JSON.stringify(seen));
  // abort() before the timer: readystatechange (readyState 4), abort and
  // loadend, then readyState 0, as the native abort() of a sent request.
  const a = new t.win.XMLHttpRequest();
  const seenA = [];
  for (const type of ["readystatechange", "load", "loadend", "abort"]) a.addEventListener(type, () => seenA.push(type + ":" + a.readyState));
  a.open("GET", "https://events.brightline.tv/track");
  a.send();
  a.abort();
  await tick();
  assert(JSON.stringify(seenA) === JSON.stringify(["readystatechange:4", "abort:4", "loadend:4"]) && a.status === 0 && a.readyState === 0, JSON.stringify(seenA) + " " + a.readyState);
  // abort() after the fake reply: readyState 0, status 0, no event.
  const seenD = [];
  for (const type of ["readystatechange", "abort", "loadend"]) x.addEventListener(type, () => seenD.push(type));
  x.abort();
  assert(x.readyState === 0 && x.status === 0 && seenD.length === 0, `abort after the reply: ${x.readyState} ${x.status} ${seenD}`);
  // open() in a readystatechange handler stops the rest of the fake events.
  // The open() itself fires readystatechange (readyState 1), as the native
  // open() of a request at HEADERS_RECEIVED does (review of 0.3.8).
  const o = new t.win.XMLHttpRequest();
  const seenO = [];
  o.addEventListener("readystatechange", () => {
    seenO.push("rs" + o.readyState);
    if (o.readyState === 2) o.open("GET", "https://www.cnn.com/a.json");
  });
  o.addEventListener("load", () => seenO.push("load"));
  o.open("GET", "https://events.brightline.tv/track");
  o.send();
  await tick();
  assert(JSON.stringify(seenO) === JSON.stringify(["rs2", "rs1"]) && o.readyState === 1, JSON.stringify(seenO));
});

Deno.test("fake replies: a second send() on a faked request throws InvalidStateError and never calls the native send", async () => {
  const t = setup();
  const sends = () => t.log.filter((l) => l[0] === "send").length;
  const throwsState = (x) => {
    try {
      x.send();
    } catch (e) {
      return e instanceof DOMException && e.name === "InvalidStateError";
    }
    return false;
  };
  // While the fake reply waits (the native send flag would be set).
  const w = new t.win.XMLHttpRequest();
  w.open("GET", "https://events.brightline.tv/track");
  w.send();
  assert(throwsState(w) && sends() === 0, "send() while the reply waits: native sends " + sends());
  // After the fake reply (the native state would be DONE).
  const loads = [];
  w.addEventListener("load", () => loads.push("load"));
  await tick();
  assert(loads.length === 1 && throwsState(w) && sends() === 0, "send() after the reply: native sends " + sends());
  await tick();
  assert(loads.length === 1 && w.readyState === 4 && w.status === 200, "answered twice");
  // After abort() (the native state would be UNSENT).
  const a = new t.win.XMLHttpRequest();
  a.open("GET", "https://events.brightline.tv/track");
  a.send();
  a.abort();
  assert(throwsState(a) && sends() === 0, "send() after abort(): native sends " + sends());
  // open() again starts a new request.
  a.open("GET", "https://events.brightline.tv/track");
  a.send();
  await tick();
  assert(a.status === 200 && sends() === 0, "open() after abort() is faked again");
});

// Review of 0.3.8: a faked request never calls the native send, so the
// native object stays OPENED, and the native open() of a reused object fires
// no event. The open() of a real request at DONE or UNSENT (after abort())
// fires readystatechange once, with readyState 1; a request that is still
// waiting (OPENED, send flag set) fires none. The script fires it for the
// native one (UNVERIFIED in Chrome).
Deno.test("fake replies: open() again on a faked request fires readystatechange once (readyState 1) after the reply or abort(), none while it waits", async () => {
  const t = setup();
  const track = (x) => {
    const seen = [];
    for (const type of ["readystatechange", "load", "loadend", "abort"]) x.addEventListener(type, () => seen.push(type + ":" + x.readyState));
    return seen;
  };
  // After the fake reply (DONE).
  const d = new t.win.XMLHttpRequest();
  d.open("GET", "https://events.brightline.tv/track");
  d.send();
  await tick();
  assert(d.readyState === 4, "the reply came");
  const seenD = track(d);
  d.open("GET", "https://events.brightline.tv/track");
  assert(JSON.stringify(seenD) === JSON.stringify(["readystatechange:1"]), "after the reply: " + JSON.stringify(seenD));
  d.send();
  await tick();
  assert(d.status === 200 && d.readyState === 4, "the new request is faked again");

  // After abort() while the reply waits (UNSENT).
  const a = new t.win.XMLHttpRequest();
  a.open("GET", "https://events.brightline.tv/track");
  a.send();
  a.abort();
  assert(a.readyState === 0, "aborted");
  const seenA = track(a);
  a.open("GET", "https://www.cnn.com/a.json");
  assert(JSON.stringify(seenA) === JSON.stringify(["readystatechange:1"]), "after abort(): " + JSON.stringify(seenA));

  // After abort() after the reply (UNSENT).
  const b = new t.win.XMLHttpRequest();
  b.open("GET", "https://events.brightline.tv/track");
  b.send();
  await tick();
  b.abort();
  const seenB = track(b);
  b.open("GET", "https://events.brightline.tv/track");
  assert(JSON.stringify(seenB) === JSON.stringify(["readystatechange:1"]), "after the reply and abort(): " + JSON.stringify(seenB));

  // While the reply waits (OPENED, send flag set): no event, and the old reply never comes.
  const w = new t.win.XMLHttpRequest();
  w.open("GET", "https://events.brightline.tv/track");
  w.send();
  const seenW = track(w);
  w.open("GET", "https://www.cnn.com/a.json");
  await tick();
  assert(seenW.length === 0 && w.readyState === 1, "while it waits: " + JSON.stringify(seenW));
  assert(t.callsOf("send").length === 0, "no native send");
});

Deno.test("fake replies: open(method, url, undefined) is synchronous and goes to the native send", () => {
  const t = setup();
  const x = new t.win.XMLHttpRequest();
  x.open("GET", "https://events.brightline.tv/track", undefined);
  x.send();
  assert(t.log.some((l) => l[0] === "send"), "open(m, u, undefined) was faked: " + JSON.stringify(t.log));
  const y = new t.win.XMLHttpRequest();
  y.open("GET", "https://events.brightline.tv/track", 1);
  y.send();
  assert(t.log.filter((l) => l[0] === "send").length === 1, "open(m, u, 1) is asynchronous and faked");
});

Deno.test("fake replies: responseURL leaves out the fragment", async () => {
  const t = setup();
  const x = new t.win.XMLHttpRequest();
  x.open("GET", "https://events.brightline.tv/t?a=1#frag");
  x.send();
  await tick();
  assert(x.responseURL === "https://events.brightline.tv/t?a=1", "responseURL " + x.responseURL);
});

Deno.test("fake replies: a fetch with an aborted signal goes to the native fetch (which rejects with AbortError)", async () => {
  const t = setup();
  const U = "https://cdn-media.brightline.tv/config/v3/1018.json";
  const ac = new AbortController();
  ac.abort();
  assert((await t.win.fetch(U, { signal: ac.signal })) === "native", "init.signal aborted");
  assert((await t.win.fetch(new Request(U, { signal: ac.signal }))) === "native", "Request signal aborted");
  assert(t.log.filter((l) => l[0] === "fetch").length === 2, JSON.stringify(t.log));
  // A signal that is not aborted: faked.
  const live = new AbortController();
  const r = await t.win.fetch(U, { signal: live.signal });
  assert(r instanceof Response && r.status === 200 && t.log.length === 2, "live signal not faked");
  // init.signal null leaves out the signal of the Request.
  const r2 = await t.win.fetch(new Request(U, { signal: ac.signal }), { signal: null });
  assert(r2 instanceof Response && t.log.length === 2, "init.signal null");
  // A signal that is not an AbortSignal goes native (the native fetch throws).
  assert((await t.win.fetch(U, { signal: {} })) === "native", "bad signal");
});

Deno.test("fake replies: the page host of a blank frame comes from the inherited origin", () => {
  const api = load();
  assert(api.pageHost({ hostname: "edition.cnn.com" }, {}) === "edition.cnn.com", "own host");
  assert(api.pageHost({ hostname: "" }, { origin: "https://www.cnn.com" }) === "www.cnn.com", "inherited origin");
  assert(api.pageHost({ hostname: "", ancestorOrigins: ["https://www.hbomax.com"] }, { origin: "null" }) === "www.hbomax.com", "ancestor origin");
  assert(api.pageHost({ hostname: "" }, { origin: "null" }) === "", "opaque origin");
  assert(api.pageHost({ hostname: "" }, { origin: "chrome-extension://abc" }) === "", "not http(s)");
});

Deno.test("fake replies: the fake Response has the request address without the fragment and the type of a network reply", async () => {
  const t = setup();
  const r = await t.win.fetch("https://cdn-media.brightline.tv/config/v3/1018.json?a=1#frag");
  assert(t.log.length === 0 && r.url === "https://cdn-media.brightline.tv/config/v3/1018.json?a=1", "url " + r.url);
  assert(r.type === "cors", "another origin: type " + r.type);
  // A relative address: the url is the resolved address.
  const b = setup({ base: "https://events.brightline.tv/a/" });
  const rel = await b.win.fetch("b/../c#frag");
  assert(rel.url === "https://events.brightline.tv/a/c" && rel.type === "cors", "relative: " + rel.url + " " + rel.type);
  // The request origin equals window.origin (a frame of the request host on a
  // listed page): type "basic".
  const s = setup({ origin: "https://events.brightline.tv" });
  const same = await s.win.fetch("https://events.brightline.tv/track");
  assert(s.log.length === 0 && same.type === "basic" && same.url === "https://events.brightline.tv/track", "same origin: type " + same.type);
  assert((await s.win.fetch("https://services.brightline.tv/x")).type === "cors", "another host");
  assert((await s.win.fetch("http://events.brightline.tv/track")).type === "cors", "another scheme is another origin");
});

Deno.test("fake replies: an address object is converted to text once, and the native call gets that text", async () => {
  const LISTED = "https://events.brightline.tv/t";
  const OTHER = "https://www.cnn.com/t";
  // An object whose toString gives another text at each call.
  const counter = (...texts) => {
    const c = { reads: 0, toString() {
      const i = c.reads++;
      return texts[i < texts.length ? i : texts.length - 1];
    } };
    return c;
  };
  const t = setup();
  const init = { method: "POST" };
  // First text listed, second text not: faked, and nothing is sent.
  const a = counter(LISTED, OTHER);
  const ra = await t.win.fetch(a, init);
  assert(ra instanceof Response && ra.url === LISTED && t.calls.length === 0 && a.reads === 1, "listed first: reads " + a.reads + " " + JSON.stringify(t.log));
  // First text not listed, second text listed: the native fetch gets the
  // first text, as a string.
  const b = counter(OTHER, LISTED);
  assert((await t.win.fetch(b, init)) === "native" && b.reads === 1, "other first: reads " + b.reads);
  let f = t.callsOf("fetch")[0];
  assert(f.args.length === 2 && f.args[0] === OTHER && f.args[1] === init, "native fetch got " + typeof f.args[0] + " " + String(f.args[0]));
  // The same for open(): the checked text goes to the native open.
  const c = counter(LISTED, OTHER);
  const x = new t.win.XMLHttpRequest();
  x.open("GET", c, true, "u1", "p1");
  let o = t.callsOf("open")[0];
  assert(c.reads === 1 && JSON.stringify(o.args) === JSON.stringify(["GET", LISTED, true, "u1", "p1"]), "open, listed first: reads " + c.reads + " " + JSON.stringify(o.args));
  x.send();
  await tick();
  assert(x.status === 200 && x.responseURL === LISTED && t.callsOf("send").length === 0, "open, listed first: not faked");
  const d = counter(OTHER, LISTED);
  const y = new t.win.XMLHttpRequest();
  y.open("GET", d);
  o = t.callsOf("open")[1];
  assert(d.reads === 1 && o.args.length === 2 && o.args[1] === OTHER, "open, other first: reads " + d.reads + " " + typeof o.args[1]);
  y.send();
  await tick();
  assert(y.status === 0 && t.callsOf("send").length === 1, "open, other first: faked");
  // A URL object: the native call gets its text.
  await t.win.fetch(new URL(OTHER));
  f = t.callsOf("fetch")[1];
  assert(f.args.length === 1 && f.args[0] === OTHER, "URL object: native fetch got " + typeof f.args[0]);
  // A Request object goes to the native fetch as the same object.
  const req = new Request(OTHER, { method: "POST" });
  await t.win.fetch(req);
  assert(t.callsOf("fetch")[2].args[0] === req, "Request object changed");
  // Switch off: the address is converted once too.
  t.state.flag = false;
  const e = counter(LISTED, OTHER);
  await t.win.fetch(e);
  f = t.callsOf("fetch")[3];
  assert(e.reads === 1 && f.args[0] === LISTED, "switch off: reads " + e.reads + " " + typeof f.args[0]);
  const g = counter(LISTED, OTHER);
  new t.win.XMLHttpRequest().open("GET", g);
  o = t.callsOf("open")[2];
  assert(g.reads === 1 && o.args[1] === LISTED, "switch off, open: reads " + g.reads + " " + typeof o.args[1]);
  await t.win.fetch(req);
  assert(t.callsOf("fetch")[4].args[0] === req, "switch off: Request object changed");
});

Deno.test("fake replies: an address that cannot be converted to text reaches the native function unchanged (fail-open)", async () => {
  const t = setup();
  const sym = Symbol("address");
  const init = {};
  let threw = false;
  try {
    await t.win.fetch(sym, init);
  } catch {
    threw = true;
  }
  const f = t.callsOf("fetch")[0];
  assert(!threw && f && f.args.length === 2 && f.args[0] === sym && f.args[1] === init, "fetch(Symbol()) did not reach the native fetch");
  const x = new t.win.XMLHttpRequest();
  threw = false;
  try {
    x.open("GET", sym, true, "u1", "p1");
  } catch {
    threw = true;
  }
  const o = t.callsOf("open")[0];
  assert(!threw && o && o.args.length === 5 && o.args[0] === "GET" && o.args[1] === sym && o.args[2] === true && o.args[3] === "u1" && o.args[4] === "p1", "open(method, Symbol()) did not reach the native open");
  x.send();
  await tick();
  assert(t.callsOf("send").length === 1 && x.status === 0, "send after open(method, Symbol()) goes to the native send");
});

Deno.test("fake replies: only http and https addresses are faked", async () => {
  const t = setup();
  for (const u of ["ftp://events.brightline.tv/x", "ws://cdn-media.brightline.tv/x", "wss://cdn-media.brightline.tv/x"]) {
    assert((await t.win.fetch(u)) === "native", "fetch faked: " + u);
    const x = new t.win.XMLHttpRequest();
    const before = t.callsOf("send").length;
    x.open("GET", u);
    x.send();
    await tick();
    assert(t.callsOf("send").length === before + 1 && x.status === 0, "XMLHttpRequest faked: " + u);
  }
  assert(t.callsOf("fetch").length === 3, JSON.stringify(t.log));
});

Deno.test("fake replies: an open() whose native call throws leaves a fake reply that waits alone", async () => {
  const t = setup();
  const U = "https://events.brightline.tv/track";
  const x = new t.win.XMLHttpRequest();
  const seen = [];
  for (const type of ["load", "loadend", "abort", "error"]) x.addEventListener(type, () => seen.push(type + ":" + x.readyState + ":" + x.status));
  x.open("GET", U);
  x.send();
  let threw = null;
  try {
    x.open("TRACE", "https://www.cnn.com/other.json");
  } catch (e) {
    threw = e;
  }
  assert(threw instanceof Error && threw.message === "native open refused the method", "the error of the native open did not reach the caller");
  await tick();
  assert(JSON.stringify(seen) === JSON.stringify(["load:4:200", "loadend:4:200"]), JSON.stringify(seen));
  assert(x.responseURL === U && t.callsOf("send").length === 0 && t.callsOf("open").length === 1, "responseURL " + x.responseURL);
});

Deno.test("fake replies: after a native send, a second send() without a new open() is native again", async () => {
  const t = setup({ flag: false });
  const x = new t.win.XMLHttpRequest();
  const seen = [];
  for (const type of ["loadstart", "readystatechange", "progress", "load", "loadend"]) x.addEventListener(type, () => seen.push(type));
  x.open("GET", "https://events.brightline.tv/track");
  x.send("one");
  t.state.flag = true;
  x.send("two");
  await tick();
  const sends = t.callsOf("send");
  assert(sends.length === 2 && sends[1].args[0] === "two" && sends[1].self === x, "native sends: " + JSON.stringify(t.log));
  assert(seen.length === 0 && x.status === 0 && x.readyState === 1, "fake events: " + seen);
  // A new open() with the switch on is faked.
  x.open("GET", "https://events.brightline.tv/track");
  x.send();
  await tick();
  assert(x.status === 200 && t.callsOf("send").length === 2, "new open() not faked");
});

Deno.test("fake replies: a request object of another window goes to the native send", async () => {
  const A = setup();
  const B = setup();
  const U = "https://events.brightline.tv/track";
  // An object of window A with the open and send of window B: the wrapped
  // prototype of B is not in its prototype chain.
  const a = new A.win.XMLHttpRequest();
  const seen = [];
  for (const type of ["loadstart", "readystatechange", "progress", "load", "loadend"]) a.addEventListener(type, () => seen.push(type));
  B.XHR.prototype.open.call(a, "GET", U);
  B.XHR.prototype.send.call(a, "body");
  await tick();
  const sends = B.callsOf("send");
  assert(sends.length === 1 && sends[0].self === a && sends[0].args[0] === "body", "native send of B: " + JSON.stringify(B.log));
  assert(seen.length === 0 && a.status === 0 && A.calls.length === 0, "fake events: " + seen);
  // An object of B itself is faked.
  const b = new B.win.XMLHttpRequest();
  b.open("GET", U);
  b.send();
  await tick();
  assert(b.status === 200 && B.callsOf("send").length === 1, "own request not faked");
});

Deno.test("fake replies: a request host under a domain that the user allowed gets no fake reply", async () => {
  const U = "https://events.brightline.tv/track";
  const xhrFaked = async (t) => {
    const before = t.callsOf("send").length;
    const x = new t.win.XMLHttpRequest();
    x.open("GET", U);
    x.send();
    await tick();
    return x.status === 200 && t.callsOf("send").length === before;
  };
  const t = setup({ skip: ["brightline.tv"] });
  assert((await t.win.fetch(U)) === "native", "fetch faked under an allowed domain");
  assert(!(await xhrFaked(t)) && t.callsOf("send").length === 1, "XMLHttpRequest faked under an allowed domain");
  // The list is read at call time.
  t.state.skip = null;
  assert((await t.win.fetch(U)) instanceof Response && (await xhrFaked(t)), "skipHosts null: not faked");
  t.state.skip = ["other.example", "xbrightline.tv", "cdn-media.brightline.tv"];
  assert((await t.win.fetch(U)) instanceof Response && (await xhrFaked(t)), "unrelated hosts: not faked");
  assert((await t.win.fetch("https://cdn-media.brightline.tv/a.json")) === "native", "the allowed host itself is faked");
  t.state.skip = ["events.brightline.tv"];
  assert((await t.win.fetch(U)) === "native" && !(await xhrFaked(t)), "exact host allowed: faked");
  assert(t.callsOf("fetch").length === 3, JSON.stringify(t.log));
});

Deno.test("fake replies: properties that the page adds to Object.prototype do not reach the wrappers, the fake Response or the fake events", async () => {
  const U = "https://cdn-media.brightline.tv/config/v3/1018.json";
  // Each change is alone, and the test does not wait while it is there.
  // Proxy traps "get" and "has".
  const t = setup({ manualTimers: true });
  let seen = null;
  let p = null;
  try {
    Object.prototype.get = () => "page";
    Object.prototype.has = () => false;
    seen = [typeof t.win.fetch.call, typeof t.XHR.prototype.open.apply, typeof t.XHR.prototype.send.call, "call" in t.win.fetch, "apply" in t.XHR.prototype.open];
    p = t.win.fetch(U + "#frag");
  } finally {
    delete Object.prototype.get;
    delete Object.prototype.has;
  }
  assert(JSON.stringify(seen) === JSON.stringify(["function", "function", "function", true, true]), "a page trap ran: " + JSON.stringify(seen));
  const r = await p;
  assert(t.log.length === 0 && r instanceof Response && r.status === 200, "fetch not faked");
  assert(r.url === U && r.type === "cors", "the url and type descriptors took a page property: " + r.url + " " + r.type);
  // Response option "headers".
  try {
    Object.prototype.headers = { "x-evil": "1" };
    p = t.win.fetch(U);
  } finally {
    delete Object.prototype.headers;
  }
  const h = await p;
  assert(t.log.length === 0 && h instanceof Response && h.headers.get("x-evil") === null && [...h.headers].length === 0, "the fake Response has a page header");
  // Event option "bubbles" that throws.
  const x = new t.win.XMLHttpRequest();
  const events = [];
  for (const type of ["loadstart", "progress", "load", "loadend"]) x.addEventListener(type, () => events.push(type + ":" + x.status));
  try {
    Object.defineProperty(Object.prototype, "bubbles", { __proto__: null, configurable: true, get() { throw new Error("page trap"); } });
    x.open("GET", "https://events.brightline.tv/track");
    x.send();
    t.runTimers();
  } finally {
    delete Object.prototype.bubbles;
  }
  assert(JSON.stringify(events) === JSON.stringify(["loadstart:0", "progress:200", "load:200", "loadend:200"]), JSON.stringify(events));
  assert(t.callsOf("send").length === 0, "native send called");
});

Deno.test("fake replies: abort() in a readystatechange handler at readyState 2 sends the abort events and no load", async () => {
  const t = setup();
  const x = new t.win.XMLHttpRequest();
  const seen = [];
  for (const type of ["readystatechange", "progress", "load", "abort", "loadend", "error"]) {
    x.addEventListener(type, () => {
      seen.push(type + ":" + x.readyState);
      if (type === "readystatechange" && x.readyState === 2) x.abort();
    });
  }
  x.open("GET", "https://events.brightline.tv/track");
  x.send();
  await tick();
  assert(JSON.stringify(seen) === JSON.stringify(["readystatechange:2", "readystatechange:4", "abort:4", "loadend:4"]), JSON.stringify(seen));
  assert(x.readyState === 0 && x.status === 0 && x.responseText === "native", `after abort: ${x.readyState} ${x.status}`);
  assert(t.log.filter((l) => l[0] === "abort").length === 1 && t.callsOf("send").length === 0, JSON.stringify(t.log));
  await tick();
  assert(seen.length === 4, "more events after abort: " + seen);
});

Deno.test("fake replies: responseType arraybuffer and blob give an empty object, the same one at each read", async () => {
  const t = setup();
  const done = async (type) => {
    const x = new t.win.XMLHttpRequest();
    x.open("GET", "https://events.brightline.tv/track");
    x.responseType = type;
    x.send();
    await tick();
    assert(x.status === 200, type + " not faked");
    return x;
  };
  const a = await done("arraybuffer");
  const buf = a.response;
  assert(buf instanceof ArrayBuffer && buf.byteLength === 0, "arraybuffer: " + buf);
  assert(a.response === buf && a.response === buf, "arraybuffer: another object at the second read");
  const b = await done("blob");
  const blob = b.response;
  assert(blob instanceof Blob && blob.size === 0, "blob: " + blob);
  assert(b.response === blob && b.response === blob, "blob: another object at the second read");
  assert((await done("text")).response === "", "text");
  // A fake value that throws: the native value.
  const f = await done("blob");
  f._typeFails = true;
  let v = "threw";
  try {
    v = f.response;
  } catch {
    // v keeps "threw"
  }
  assert(v === "native" && f.status === 200, "response after an internal error: " + String(v));
  assert(t.callsOf("send").length === 0, "native send called");
});
