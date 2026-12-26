// Model of a Firefox background page for the Firefox build (firefox/src/).
// It runs the real files in the order of the built manifest: the matcher
// (firefox/src/engine.js), the platform layer (firefox/src/platform.js), the
// response rewriter (firefox/src/responses.js), then the shared worker
// (src/general-background.js) with its importScripts files.
//
// The model is Firefox-shaped where that matters to the code under test:
//   - no chrome.declarativeNetRequest (the build does not ask for it);
//   - webRequest.onBeforeRequest with a blocking listener, onHeadersReceived,
//     and filterResponseData with a stream filter that the test feeds
//     (respond() below);
//   - storage calls answer a callback (with runtime.lastError) or, with no
//     callback, return a promise;
//   - alarms.create throws on a key it does not know;
//   - tabs: onCreated / onRemoved, get, query, remove, and windows.getAll,
//     over a small table of tabs that the test fills (openTab below);
//   - extension URLs start with moz-extension://<uuid>/, and getManifest() gives
//     the files of the content scripts as such full addresses (seen in Firefox
//     162; Chrome gives them as the manifest has them).
// UNVERIFIED: that a real Firefox behaves like this model.
import "../../firefox/src/engine.js";
import platformSource from "../../firefox/src/platform.js" with { type: "text" };
import responsesSource from "../../firefox/src/responses.js" with { type: "text" };
import scriptsSource from "../../firefox/src/scripts.js" with { type: "text" };
import popupsSource from "../../firefox/src/popups.js" with { type: "text" };
import backgroundSource from "../../src/general-background.js" with { type: "text" };
import { rulesetList } from "../../scripts/build-firefox.mjs";
import { canvas, fakeButton } from "./fake-button.js";

const ROOT = new URL("../../", import.meta.url);
const SRC = new URL("src/", ROOT);
export const UUID = "0f0e0d0c-0b0a-4908-8706-050403020100";
export const ORIGIN = "moz-extension://" + UUID;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
export const settle = (ms = 400) => tick(ms);
// Waits until the background page has done what a test waits for. A fixed
// wait was too short on the CI machine, where the rule files load slower.
export async function until(check, label = "condition", ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await tick(20);
  }
  throw new Error("waited " + ms + " ms in vain for: " + label);
}
function concatBytes(parts) {
  const size = parts.reduce((n, p) => n + p.byteLength, 0);
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return all;
}

// A small IndexedDB, as far as firefox/src/platform.js uses it: one database,
// object stores with out-of-line keys, get / getKey / put / delete in a
// transaction, values copied in and out. `data` holds the stores
// ({ storeName: Map }), so a second background page can start on the same
// data. data.failOpen = true makes open() fail.
export function fakeIndexedDB(data = {}) {
  const later = (fn) => setTimeout(fn, 0);
  return {
    data,
    open() {
      const req = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      later(() => {
        if (data.failOpen) { req.error = new Error("InvalidStateError: the database did not open"); if (req.onerror) req.onerror(); return; }
        const stores = data.stores || (data.stores = {});
        const db = {
          createObjectStore(name) { stores[name] = stores[name] || new Map(); },
          transaction(name, _mode) {
            const map = stores[name];
            if (!map) throw new Error("NotFoundError: no object store " + name);
            const t = { oncomplete: null, onerror: null, onabort: null, error: null };
            let open = 0;
            let ended = false;
            const end = () => { if (!ended && open === 0) { ended = true; if (t.oncomplete) t.oncomplete(); } };
            const request = (work) => {
              const r = { result: undefined, onsuccess: null };
              open++;
              later(() => { r.result = work(); if (r.onsuccess) r.onsuccess(); open--; later(end); });
              return r;
            };
            t.objectStore = () => ({
              get: (k) => request(() => (map.has(k) ? structuredClone(map.get(k)) : undefined)),
              getKey: (k) => request(() => (map.has(k) ? k : undefined)),
              put: (v, k) => { const c = structuredClone(v); return request(() => { map.set(k, c); return k; }); },
              delete: (k) => request(() => { map.delete(k); return undefined; }),
            });
            later(end);
            return t;
          },
        };
        if (!data.opened) { data.opened = true; req.result = db; if (req.onupgradeneeded) req.onupgradeneeded(); }
        req.result = db;
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };
}

// opts.db: the data of the background page's IndexedDB (fakeIndexedDB above;
// an object that the model changes in place). opts.noDb: the page has no
// IndexedDB at all.
// opts.local / opts.session: the storage areas (objects that the model
// changes in place, so a second background page can start on the same data).
// opts.failFetch(path): true makes the fetch of that package file fail.
// opts.worker === false: only the Firefox files, without the shared worker.
// opts.setTimeout: the timer of the three Firefox files (a test of the start
// wait makes the 5 seconds short). opts.fetchDelay(path): milliseconds that
// the fetch of that package file takes.
// opts.workerTimeout: the timer of the shared worker (none runs without it).
// opts.hostAccess === false: Firefox withholds the "all websites" permission
// (setHostAccess(bool) changes it later, as the user would on the Add-ons page).
export function loadFirefoxBackground(opts = {}) {
  const local = opts.local || {};
  const db = opts.db || {};
  const session = opts.session || {};
  const changeListeners = [];
  const messageListeners = [];
  const requestListeners = [];
  const headerListeners = [];
  const streams = [];
  const installListeners = [];
  const startupListeners = [];
  const alarmListeners = [];
  const alarms = new Map();
  const fetched = [];
  let hostAccess = opts.hostAccess !== false;
  const permissionChecks = [];
  const permissionListeners = { added: [], removed: [] };
  // The toolbar button: the global badge text and panel, and every badge call.
  const button = { text: "", popup: null, badge: [] };
  const toolbar = fakeButton({ later: (fn) => later(fn) });
  // The address-bar button (script control): the last icon and title per tab.
  const pageButton = { icon: {}, title: {} };
  const tabRemovedListeners = [];
  const tabCreatedListeners = [];
  // The open tabs: id -> { id, windowId, url, openerTabId? }. closedTabs: the
  // ids that the code under test closed with tabs.remove, in order.
  const tabTable = new Map();
  const closedTabs = [];
  let lastError;
  // Calls of the fake API, storage events and the pop-up module's timers that
  // have not finished yet: idle() below waits until there are none, so a test
  // needs no fixed wait (audit of 0.3.28, LOW-04: 30 ms was too short for four
  // 1 ms ticks with Windows' 15.6 ms timer).
  let pending = 0;
  const track = (p) => { pending++; return p.finally(() => { pending--; }); };
  const trackedTimeout = (fn, ms, ...args) => { pending++; return setTimeout(() => { pending--; fn(...args); }, ms); };
  const later = (fn) => trackedTimeout(fn, 1);
  const withErr = (err, cb, ...args) => { lastError = err; try { cb(...args); } finally { lastError = undefined; } };
  // A callback when the caller gave one, else a promise.
  const reply = (cb, value) => {
    if (typeof cb === "function") { later(() => withErr(undefined, cb, value)); return undefined; }
    return track(tick(1)).then(() => value);
  };
  function area(store, name) {
    return {
      get(keys, cb) {
        const snap = {};
        const list = keys === null || keys === undefined ? Object.keys(store) : [].concat(keys);
        for (const k of list) if (k in store) snap[k] = structuredClone(store[k]);
        return reply(cb, snap);
      },
      set(items, cb) {
        const changes = {};
        for (const [k, v] of Object.entries(items)) { changes[k] = { oldValue: store[k], newValue: v }; store[k] = structuredClone(v); }
        later(() => { for (const l of changeListeners) l(changes, name); });
        return reply(cb, undefined);
      },
      remove(keys, cb) {
        for (const k of [].concat(keys)) delete store[k];
        return reply(cb, undefined);
      },
      getBytesInUse(keys, cb) {
        let n = 0;
        for (const k of [].concat(keys || [])) if (k in store) n += k.length + JSON.stringify(store[k]).length;
        return reply(cb, n);
      },
    };
  }
  const chromeManifest = JSON.parse(Deno.readTextFileSync(new URL("manifest.json", ROOT)));
  const api = {
    runtime: {
      id: "@adgecko.test",
      get lastError() { return lastError; },
      getURL: (p) => ORIGIN + "/" + String(p).replace(/^\//, ""),
      // opts.version: the add-on after an update.
      getManifest: () => {
        const m = structuredClone(chromeManifest);
        for (const cs of m.content_scripts) for (const k of ["js", "css"]) if (cs[k]) cs[k] = cs[k].map((p) => ORIGIN + "/" + p);
        if (opts.version) m.version = opts.version;
        return m;
      },
      onMessage: { addListener(f) { messageListeners.push(f); } },
      onInstalled: { addListener(f) { installListeners.push(f); } },
      onStartup: { addListener(f) { startupListeners.push(f); } },
    },
    storage: {
      local: area(local, "local"),
      session: area(session, "session"),
      onChanged: { addListener(f) { changeListeners.push(f); } },
    },
    webRequest: {
      onBeforeRequest: { addListener(fn, filter, extra) { requestListeners.push({ fn, filter, extra }); } },
      onHeadersReceived: { addListener(fn, filter, extra) { headerListeners.push({ fn, filter, extra }); } },
      // A stream filter as Firefox gives it: the code sets ondata / onstop /
      // onerror and calls write, close, disconnect. respond() drives it.
      filterResponseData(requestId) {
        const f = { requestId, written: [], closed: false, disconnected: false, status: "transferringdata", ondata: null, onstop: null, onerror: null };
        f.write = (data) => { if (f.closed || f.disconnected) throw new Error("stream is closed"); f.written.push(new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer ? data.slice().buffer : data)); };
        f.close = () => { f.closed = true; };
        f.disconnect = () => { f.disconnected = true; };
        streams.push(f);
        return f;
      },
    },
    action: {
      setIcon: toolbar.action.setIcon,
      setTitle: toolbar.action.setTitle,
      getTitle: toolbar.action.getTitle,
      setBadgeText(o, cb) { button.badge.push(o); if (o.tabId === undefined) button.text = o.text; if (cb) cb(); return cb ? undefined : Promise.resolve(); },
      setBadgeBackgroundColor(_o, cb) { if (cb) cb(); return cb ? undefined : Promise.resolve(); },
      getBadgeText(_o, cb) { if (cb) cb(""); },
      // null puts the manifest's panel back, as in Firefox.
      setPopup(o) { button.popup = o.popup === null ? chromeManifest.action.default_popup : o.popup; return Promise.resolve(); },
    },
    pageAction: {
      setIcon(o) { pageButton.icon[o.tabId] = o.path; return Promise.resolve(); },
      setTitle(o) { pageButton.title[o.tabId] = o.title; return Promise.resolve(); },
    },
    tabs: {
      onRemoved: { addListener(f) { tabRemovedListeners.push(f); } },
      onCreated: { addListener(f) { tabCreatedListeners.push(f); } },
      get(id) {
        return track(tick(1)).then(() => {
          if (!tabTable.has(id)) throw new Error("Invalid tab ID: " + id);
          return Object.assign({}, tabTable.get(id));
        });
      },
      query(q) {
        const want = q && q.windowId;
        return track(tick(1)).then(() => Array.from(tabTable.values()).filter((t) => want === undefined || t.windowId === want).map((t) => Object.assign({}, t)));
      },
      remove(id) {
        return track(tick(1)).then(() => {
          if (!tabTable.has(id)) throw new Error("Invalid tab ID: " + id);
          tabTable.delete(id);
          closedTabs.push(id);
          for (const f of tabRemovedListeners) f(id, {});
        });
      },
    },
    windows: {
      getAll() {
        return track(tick(1)).then(() => Array.from(new Set(Array.from(tabTable.values()).map((t) => t.windowId))).map((id) => ({ id, type: "normal" })));
      },
    },
    permissions: {
      contains(p) {
        permissionChecks.push(p);
        const all = (p.origins || []).includes("<all_urls>");
        return track(tick(1)).then(() => (all ? hostAccess : true));
      },
      onAdded: { addListener(f) { permissionListeners.added.push(f); } },
      onRemoved: { addListener(f) { permissionListeners.removed.push(f); } },
    },
    alarms: {
      create(name, info, cb) {
        for (const k of Object.keys(info || {})) {
          if (!["when", "delayInMinutes", "periodInMinutes"].includes(k)) throw new TypeError("Type error for parameter alarmInfo (Unexpected property \"" + k + "\") for alarms.create.");
        }
        alarms.set(name, { name, periodInMinutes: info.periodInMinutes });
        return reply(cb, undefined);
      },
      get(name, cb) { return reply(cb, alarms.get(name)); },
      clear(name, cb) { return reply(cb, alarms.delete(name)); },
      onAlarm: { addListener(f) { alarmListeners.push(f); } },
    },
  };
  const fakeFetch = async (url) => {
    await tick(1);
    fetched.push(url);
    if (!String(url).startsWith(ORIGIN + "/")) {
      if (opts.listFetch) return opts.listFetch(url);
      throw new TypeError("NetworkError when attempting to fetch resource.");
    }
    const p = String(url).slice(ORIGIN.length + 1);
    if (opts.fetchDelay) await tick(opts.fetchDelay(p) || 0);
    if (opts.failFetch && opts.failFetch(p)) throw new TypeError("NetworkError when attempting to fetch resource.");
    if (p === "fx/rulesets.json" && opts.rulesetList) return new Response(JSON.stringify(opts.rulesetList));
    if (opts.files && Object.prototype.hasOwnProperty.call(opts.files, p)) return new Response(opts.files[p]);
    if (p === "fx/rulesets.json") return new Response(JSON.stringify(rulesetList(chromeManifest)));
    if (p === "fx/rules/youtube-responses.json" && opts.responseRules) return new Response(JSON.stringify(opts.responseRules));
    if (p.startsWith("fx/rules/")) return new Response(Deno.readTextFileSync(new URL("firefox/rules/" + p.slice(9), ROOT)));
    if (p.startsWith("icons/")) return new Response(p);
    return new Response(Deno.readTextFileSync(new URL(p, ROOT)));
  };
  const warnings = [];
  const quietConsole = Object.assign(Object.create(console), { warn: (...a) => { warnings.push(a.map(String).join(" ")); } });
  // The page's global, as the platform layer sees it.
  const root = {
    GeckoFxEngine: globalThis.GeckoFxEngine,
    get GeckoPublicSuffix() { return globalThis.GeckoPublicSuffix; },
    get GeckoFeatures() { return globalThis.GeckoFeatures; },
    get GeneralFilterOptions() { return globalThis.GeneralFilterOptions; },
    chrome: api,
    browser: api,
  };
  if (!opts.noDb) root.indexedDB = fakeIndexedDB(db);
  const timer = opts.setTimeout || setTimeout;
  const install = new Function("fetch", "console", "setTimeout", platformSource + "\nreturn installGeckoFxPlatform;")(fakeFetch, quietConsole, timer);
  const platform = install(root, api);
  if (typeof opts.dropGapMs === "number") platform.timing.dropGapMs = opts.dropGapMs;
  platform.start();
  root.GeckoFxPlatform = platform;
  const installResponses = new Function("fetch", "console", "setTimeout", responsesSource + "\nreturn installGeckoFxResponses;")(fakeFetch, quietConsole, timer);
  const responses = installResponses(root, api, platform);
  root.GeckoFxResponses = responses;
  responses.start();
  const installScripts = new Function("fetch", "console", "setTimeout", scriptsSource + "\nreturn installGeckoFxScripts;")(fakeFetch, quietConsole, timer);
  const scripts = installScripts(root, api, platform);
  root.GeckoFxScripts = scripts;
  scripts.start();
  const installPopups = new Function("fetch", "console", "setTimeout", popupsSource + "\nreturn installGeckoFxPopups;")(fakeFetch, quietConsole, trackedTimeout);
  const popups = installPopups(root, api, platform);
  root.GeckoFxPopups = popups;
  popups.start();
  if (opts.worker !== false) {
    const importScripts = (...names) => { for (const n of names) (0, eval)(Deno.readTextFileSync(new URL(n, SRC))); };
    // The worker's fetch is the page's global fetch, which the platform layer
    // replaced in start() (the parts of a cut ruleset file).
    const pageFetch = (...a) => (typeof root.fetch === "function" ? root.fetch(...a) : fakeFetch(...a));
    // The worker takes the list store from the page's global when it loads
    // (the last lines of firefox/src/platform.js put it there).
    globalThis.GeckoListStore = platform.listStore;
    globalThis.GeckoCosStore = platform.cosStore;
    // And the relay for the toolbar dot (the last lines of firefox/src/popups.js).
    globalThis.GeckoGuardRelay = popups.relay;
    try {
      new Function("chrome", "importScripts", "setTimeout", "fetch", "console", "createImageBitmap", "OffscreenCanvas", backgroundSource)(api, importScripts, opts.workerTimeout || (() => 0), pageFetch, quietConsole, canvas.createImageBitmap, canvas.OffscreenCanvas);
    } finally {
      delete globalThis.GeckoListStore;
      delete globalThis.GeckoCosStore;
      delete globalThis.GeckoGuardRelay;
    }
  }
  // One request, as Firefox reports it. Returns the listener's answer.
  const request = async (details) => {
    let out = {};
    for (const l of requestListeners) {
      const r = await l.fn(Object.assign({ method: "GET", tabId: 1, frameId: 0, type: "script" }, details));
      if (r && r.cancel) out = r;
    }
    return out;
  };
  // One response, as Firefox reports it: the header listeners run, then the
  // body goes through the stream filter that they opened (if any), in the
  // given chunks. Returns { body (text the page gets), filtered, answer }.
  let nextRequestId = 1;
  const respond = async (details, chunks) => {
    const requestId = String(nextRequestId++);
    const before = streams.length;
    let answer = {};
    for (const l of headerListeners) answer = (await l.fn(Object.assign({ requestId, method: "POST", statusCode: 200, type: "xmlhttprequest", tabId: 1, frameId: 0, responseHeaders: [{ name: "Content-Type", value: "application/json; charset=UTF-8" }] }, details))) || answer;
    const f = streams.slice(before).find((x) => x.requestId === requestId);
    const enc = new TextEncoder();
    const parts = (Array.isArray(chunks) ? chunks : [chunks]).map((c) => (typeof c === "string" ? enc.encode(c) : c));
    if (!f) return { body: new TextDecoder().decode(concatBytes(parts)), filtered: false, answer };
    for (const c of parts) {
      if (f.disconnected) { f.written.push(c); continue; }
      f.ondata({ data: c.slice().buffer });
    }
    if (!f.disconnected) {
      f.status = "finishedtransferringdata";
      f.onstop({});
    }
    return { body: new TextDecoder().decode(concatBytes(f.written)), bytes: concatBytes(f.written), filtered: true, closed: f.closed, disconnected: f.disconnected, answer };
  };
  const send = (message, sender) => new Promise((resolve) => {
    let kept = false;
    for (const f of messageListeners) {
      if (f(message, sender || { id: api.runtime.id, url: ORIGIN + "/src/popup.html" }, resolve) === true) kept = true;
    }
    if (!kept) resolve(undefined);
  });
  return {
    api, root, platform, responses, scripts, popups, local, session, db, closedTabs,
    // A tab appears, as Firefox reports it. quiet: it was there before the
    // background page started (no onCreated event).
    openTab: (tab, quiet) => {
      const t = Object.assign({ windowId: 1, url: "about:blank" }, tab);
      tabTable.set(t.id, t);
      if (!quiet) for (const f of tabCreatedListeners) f(Object.assign({}, t));
      return t;
    },
    tabIds: () => Array.from(tabTable.keys()),
    // A value of the big store (the page's IndexedDB), or undefined.
    big: (key) => (db.stores && db.stores.kv ? db.stores.kv.get(key) : undefined), request, respond, send, fetched, warnings, requestListeners, headerListeners, streams, alarms, button, toolbar, pageButton, permissionChecks,
    removeTab: (tabId) => { for (const f of tabRemovedListeners) f(tabId, {}); },
    setHostAccess: (on) => {
      hostAccess = on;
      for (const f of on ? permissionListeners.added : permissionListeners.removed) f({ origins: ["<all_urls>"], permissions: [] });
    },
    install: (details = { reason: "install" }) => { for (const f of installListeners) f(details); },
    startup: () => { for (const f of startupListeners) f(); },
    // Waits until no fake API call, storage event or pop-up timer is under
    // way, on three turns of the event loop in a row (LOW-04).
    get pending() { return pending; },
    idle: async (label = "idle", ms = 15000) => {
      const end = Date.now() + ms;
      let calm = 0;
      while (Date.now() < end) {
        await tick(0);
        if (pending === 0) { if (++calm >= 3) return; } else calm = 0;
      }
      throw new Error("waited " + ms + " ms in vain for: " + label + " (" + pending + " still under way)");
    },
  };
}
