// Firefox platform layer. First scripts of the background page, before the
// shared worker files (firefox/manifest.overlay.json gives the order).
//
// What it does:
//   0. It keeps the megabytes (the dynamic rules, the parsed lists) in a
//      database of the background page and not in storage.local ("the big
//      store" below), and gives the shared worker that store for its lists.
//   1. The shared worker (src/general-background.js) was written for a Chrome
//      service worker. It calls importScripts() and
//      chrome.declarativeNetRequest. A Firefox background page has neither
//      (the Firefox build does not ask for the declarativeNetRequest
//      permission). This file gives the worker both: importScripts() does
//      nothing, because the manifest lists the files, and
//      chrome.declarativeNetRequest is a small object with the five calls the
//      worker uses. The rules that the worker writes go to the matcher
//      (firefox/src/engine.js) and to storage, not to the browser.
//   2. It asks the matcher about each request (blocking webRequest) and
//      cancels what a block rule decides.
//   3. It looks whether Firefox lets the add-on see the requests of websites
//      at all, and says so on the toolbar button when it does not
//      (checkAccess below).
//   4. A ruleset file larger than addons.mozilla.org accepts is in parts
//      (scripts/build-firefox.mjs). This file reads the parts, and answers
//      the worker's fetch of the Chrome path with the whole array (fetch
//      below), so the worker runs unchanged.
//   5. After the lists, it asks the deciders that other Firefox files add
//      (addDecider: the script control of firefox/src/scripts.js, the pop-up
//      blocker of firefox/src/popups.js). A decider can only cancel more; it
//      never lifts a list block.
//
// Fail open: when the rules are not loaded in time, or the matcher throws, the
// request goes through. A broken blocker must not break the web.
//
// UNVERIFIED in Firefox: all of this file. Tests: test/firefox-platform.test.js
// (a model of the Firefox APIs).
function installGeckoFxPlatform(root, api) {
  const E = root.GeckoFxEngine;
  const KEY_DYNAMIC = "fxDynamicRules"; // the big store: JSON text of the dynamic rules
  const KEY_RULESETS = "fxRulesets"; // storage.local: { rulesetId: bool }, only the changed ones
  const KEY_SESSION = "fxSessionRules"; // storage.session: array of the session rules
  const KEY_RULES_OFF = "fxRulesOff"; // storage.local: { version, off: { rulesetId: [rule id] } }, of this add-on version only
  const RULESETS_FILE = "fx/rulesets.json"; // written by scripts/build-firefox.mjs
  // The big store: an IndexedDB database of the background page, for the data
  // that is megabytes large (the dynamic rules, the parsed lists). Not
  // storage.local: Firefox sends each storage.local change, with the whole old
  // and new value, to every open document where a content script of this
  // add-on listens (every frame of every tab). The first list refresh of
  // 0.3.22 wrote about 15 MB there; with 12 tabs open a test Firefox on the
  // owner's PC stopped for 45 seconds and used 19 GB of memory
  // (docs/firefox.md, section 6).
  const DB_NAME = "adgecko-fx";
  const DB_STORE = "kv";
  const KEY_MOVED = "fxMoved"; // the big store: { left: [storage.local keys of 0.3.22 still to remove] }
  const LIST_PREFIX = "listData:"; // as in src/general-background.js
  const COS_PREFIX = "cos"; // the hide-rule keys of src/general/cosmetic-parse.js
  const COS_META = "cosMeta"; // but this one: small, stays in storage.local (the content scripts' change signal)
  const COS_READ_MAX = 64; // keys in one read of a content script (it asks for about 10)
  const isCosKey = (k) => typeof k === "string" && k.startsWith(COS_PREFIX) && k !== COS_META;
  const timing = { dropGapMs: 4000 }; // pause between two removals of old storage.local keys
  const READY_WAIT_MS = 5000;
  const ALL_SITES = { origins: ["<all_urls>"] };
  const ACCESS_PANEL = "fx/access.html"; // firefox/src/access.html

  const state = {
    ready: false,
    error: null, // why the rules are not complete, as text
    facade: false, // chrome.declarativeNetRequest is our object
    hostAccess: null, // Firefox gives the requests of all websites: true or false, null = no answer yet
    blocked: 0,
    seen: 0,
    loadMs: 0,
    startedAt: Date.now(),
  };
  const site = (host) => {
    const P = root.GeckoPublicSuffix;
    return P && P.registrableDomain ? P.registrableDomain(host) : String(host || "").split(".").slice(-2).join(".");
  };
  const ownerSite = (host) => {
    const P = root.GeckoPublicSuffix;
    return P && typeof P.ownerDomain === "function" ? P.ownerDomain(host) : site(host);
  };
  const originHost = (url) => {
    if (typeof url !== "string") return "";
    const inner = /^blob:(https?:\/\/.+)/i.exec(url);
    return E.hostOf(inner ? inner[1] : url);
  };
  const engine = E.createEngine({ site });
  let rulesets = []; // [{ id, path, enabled }] from RULESETS_FILE
  let rulesetState = {}; // overrides of "enabled"
  let rulesOff = {}; // rulesetId -> Set of rule ids: single rules that are off
  const dynamic = new Map(); // id -> rule
  const session = new Map();
  const deciders = []; // fn(details, { listBlocked }) -> { cancel: true } | undefined | Promise of one
  const ownId = api && api.runtime && typeof api.runtime.id === "string" ? api.runtime.id : "";
  const ownOrigin = (() => {
    try { return new URL(api.runtime.getURL("/")).origin; } catch { return ""; }
  })();
  // The browser's fetch, before start() puts the parts-aware one in its place.
  const realFetch = typeof root.fetch === "function" ? root.fetch.bind(root) : typeof fetch === "function" ? fetch : null;
  let listLoaded = () => {};
  const listReady = new Promise((resolve) => { listLoaded = resolve; });

  function noteError(where, e) {
    const text = where + ": " + (e && e.message ? e.message : String(e));
    state.error = text;
    try { console.warn("adgecko: " + text); } catch { /* no console */ }
  }

  // The promise form of the storage API (Firefox has it in both namespaces).
  async function storageGet(area, keys) {
    try {
      return (await area.get(keys)) || {};
    } catch {
      return {};
    }
  }
  async function storageSet(area, items) {
    await area.set(items);
  }
  const sessionArea = () => (api.storage && api.storage.session ? api.storage.session : null);

  // ---- the big store ---------------------------------------------------------
  // When the database does not open (no IndexedDB, a broken profile), the data
  // lives in memory for this run of the background page, and state.error says
  // so: the next start has the packed rules until the next list refresh.
  const mem = new Map();
  const copy = (v) => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
  let dbOpen = null;
  function openDb() {
    if (dbOpen) return dbOpen;
    dbOpen = new Promise((resolve) => {
      const giveUp = (e) => { noteError("big store", e || new Error("the database did not open")); resolve(null); };
      try {
        const idb = root.indexedDB;
        if (!idb) return giveUp(new Error("no IndexedDB"));
        const req = idb.open(DB_NAME, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(DB_STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => giveUp(req.error);
        req.onblocked = () => giveUp(new Error("the database is blocked"));
      } catch (e) { giveUp(e); }
      return undefined;
    });
    return dbOpen;
  }
  // work(store) runs in one transaction; store is null without a database.
  async function kvRun(mode, work) {
    const db = await openDb();
    if (!db) return work(null);
    return new Promise((resolve, reject) => {
      const t = db.transaction(DB_STORE, mode);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error || new Error("big store: the transaction failed"));
      t.onabort = () => reject(t.error || new Error("big store: the transaction was stopped"));
      work(t.objectStore(DB_STORE));
    });
  }
  async function kvGet(keys) {
    const out = {};
    await kvRun("readonly", (s) => {
      for (const k of keys) {
        if (!s) { if (mem.has(k)) out[k] = copy(mem.get(k)); continue; }
        const r = s.get(k);
        r.onsuccess = () => { if (r.result !== undefined) out[k] = r.result; };
      }
    });
    return out;
  }
  // The keys of the list that have a value (the values are not read).
  async function kvHas(keys) {
    const out = [];
    await kvRun("readonly", (s) => {
      for (const k of keys) {
        if (!s) { if (mem.has(k)) out.push(k); continue; }
        const r = s.getKey(k);
        r.onsuccess = () => { if (r.result !== undefined) out.push(k); };
      }
    });
    return out;
  }
  async function kvSet(items) {
    await kvRun("readwrite", (s) => {
      for (const [k, v] of Object.entries(items)) {
        if (s) s.put(v, k);
        else mem.set(k, copy(v));
      }
    });
  }
  async function kvRemove(keys) {
    await kvRun("readwrite", (s) => {
      for (const k of keys) {
        if (s) s.delete(k);
        else mem.delete(k);
      }
    });
  }

  // 0.3.22 kept the dynamic rules and the parsed lists in storage.local. One
  // time: copy them to the big store, then remove them from storage.local,
  // one key after the other with a pause (each removal is sent to every open
  // document one last time). The keys still to remove are in the big store, so
  // a background page that stops in between goes on at its next start.
  // An entry of the list is one key, or an array of keys that go in one call
  // (the thousands of small hide-rule keys).
  async function dropOldKeys(left) {
    const todo = left.slice();
    while (todo.length) {
      await new Promise((resolve) => setTimeout(resolve, timing.dropGapMs));
      const k = todo.shift();
      try {
        await api.storage.local.remove(k);
        await kvSet({ [KEY_MOVED]: { left: todo.slice() } });
      } catch (e) { noteError("old storage key", e); return; }
    }
  }
  async function moveOld() {
    const mark = (await kvGet([KEY_MOVED]))[KEY_MOVED];
    if (mark && Array.isArray(mark.left)) {
      if (mark.left.length) dropOldKeys(mark.left);
      return;
    }
    const old = await storageGet(api.storage.local, null);
    const items = {};
    const left = [];
    const cos = [];
    for (const k of Object.keys(old)) {
      if (isCosKey(k)) {
        items[k] = old[k];
        cos.push(k);
      } else if (k === KEY_DYNAMIC) {
        if (typeof old[k] === "string") items[k] = old[k];
        left.push(k);
      } else if (k.startsWith(LIST_PREFIX)) {
        // A packed copy ("listData:z:") is never written by this build line.
        if (!k.startsWith(LIST_PREFIX + "z:") && old[k] && typeof old[k] === "object") items[k] = old[k];
        left.push(k);
      }
    }
    if (cos.length) left.push(cos);
    items[KEY_MOVED] = { left };
    await kvSet(items);
    if (left.length) dropOldKeys(left);
  }
  const moved = moveOld().catch((e) => noteError("move to the big store", e));

  // The hide-rule keys of the shared worker (GeckoCosStore in
  // src/general-background.js), and the read for a content script.
  const cosStore = {
    async get(keys) {
      await moved;
      return kvGet(keys.filter(isCosKey));
    },
    async set(items) {
      await moved;
      const own = {};
      for (const [k, v] of Object.entries(items)) if (isCosKey(k)) own[k] = v;
      await kvSet(own);
    },
    async remove(keys) {
      await moved;
      await kvRemove(keys.filter(isCosKey));
    },
  };

  // The parsed lists of the shared worker (GeckoListStore in
  // src/general-background.js). Same key names as the worker's storage.local
  // keys, in the big store.
  const listStore = {
    async get(names) {
      await moved;
      const got = await kvGet(names.map((n) => LIST_PREFIX + n));
      const out = {};
      for (const n of names) if (got[LIST_PREFIX + n]) out[n] = got[LIST_PREFIX + n];
      return out;
    },
    async set(name, payload) {
      await moved;
      await kvSet({ [LIST_PREFIX + name]: payload });
    },
    async remove(names) {
      await moved;
      await kvRemove(names.map((n) => LIST_PREFIX + n));
    },
    async present(names) {
      await moved;
      const has = new Set(await kvHas(names.map((n) => LIST_PREFIX + n)));
      return names.filter((n) => has.has(LIST_PREFIX + n));
    },
  };

  // The rules of one ruleset: its file, or its parts in order. The parts are
  // added to one array in place (concat made a new array of up to 19,000
  // rules for each part: audit of 0.3.28, LOW-01).
  async function readRuleset(entry) {
    const paths = Array.isArray(entry.parts) && entry.parts.length ? entry.parts : [entry.path];
    const out = [];
    for (const p of paths) {
      const res = await realFetch(api.runtime.getURL(p));
      if (!res.ok) throw new Error(p + ": HTTP " + res.status);
      const rules = await res.json();
      if (!Array.isArray(rules)) throw new Error(p + ": not a rule array");
      for (let i = 0; i < rules.length; i++) out.push(rules[i]);
    }
    return out;
  }

  async function loadStatic(id) {
    const entry = rulesets.find((r) => r.id === id);
    if (!entry) return;
    const rules = await readRuleset(entry);
    const off = rulesOff[id];
    engine.setRules("static:" + id, off && off.size ? rules.filter((r) => !off.has(r.id)) : rules);
  }

  const version = () => {
    try { return String(api.runtime.getManifest().version); } catch { return ""; }
  };

  // fetch for the background page: the Chrome path of a cut ruleset file
  // gives the whole array (the worker reads src/rules/general-network.json
  // at a list refresh); everything else goes to the browser's fetch.
  async function partsFetch(input, init) {
    const url = typeof input === "string" ? input : input && typeof input.url === "string" ? input.url : String(input);
    await listReady;
    const entry = rulesets.find((r) => Array.isArray(r.parts) && r.parts.length && api.runtime.getURL(r.path) === url);
    if (!entry) return realFetch(input, init);
    const rules = await readRuleset(entry);
    // The worker reads it with json(): the parsed array is given back as it
    // is, not written to text (7 MB) and parsed again (LOW-01). text(),
    // arrayBuffer() and the rest still work, from the text, made when asked.
    const response = new Response(null, { status: 200, headers: { "Content-Type": "application/json" } });
    let text = null;
    const body = () => (text === null ? (text = JSON.stringify(rules)) : text);
    let used = false;
    const once = () => { if (used) throw new TypeError("body already used"); used = true; };
    Object.defineProperties(response, {
      json: { value: async () => { once(); return rules; } },
      text: { value: async () => { once(); return body(); } },
      arrayBuffer: { value: async () => { once(); return new TextEncoder().encode(body()).buffer; } },
      blob: { value: async () => { once(); return new Blob([body()], { type: "application/json" }); } },
      bodyUsed: { get: () => used },
      clone: { value: () => { throw new TypeError("not cloned: read it once"); } },
    });
    return response;
  }
  const rulesetOnIn = (map, r) => (Object.prototype.hasOwnProperty.call(map, r.id) ? map[r.id] === true : r.enabled !== false);
  const rulesetOn = (r) => rulesetOnIn(rulesetState, r);

  async function load() {
    const t0 = Date.now();
    const got = await storageGet(api.storage.local, [KEY_RULESETS, KEY_RULES_OFF]);
    if (got[KEY_RULESETS] && typeof got[KEY_RULESETS] === "object") rulesetState = got[KEY_RULESETS];
    // Like Chrome, an update of the add-on switches every rule on: the new
    // package numbers its rules anew.
    const saved = got[KEY_RULES_OFF];
    if (saved && saved.version === version() && saved.off && typeof saved.off === "object") {
      for (const [id, ids] of Object.entries(saved.off)) if (Array.isArray(ids)) rulesOff[id] = new Set(ids);
    }
    try {
      const list = await (await realFetch(api.runtime.getURL(RULESETS_FILE))).json();
      rulesets = Array.isArray(list) ? list.filter((r) => r && typeof r.id === "string" && typeof r.path === "string") : [];
    } catch (e) { noteError("ruleset list", e); }
    listLoaded();
    await Promise.all(rulesets.filter(rulesetOn).map((r) => loadStatic(r.id).catch((e) => noteError("ruleset " + r.id, e))));
    try {
      await moved;
      const text = (await kvGet([KEY_DYNAMIC]))[KEY_DYNAMIC];
      const rules = typeof text === "string" && text ? JSON.parse(text) : [];
      for (const r of Array.isArray(rules) ? rules : []) if (r && Number.isInteger(r.id)) dynamic.set(r.id, r);
    } catch (e) { noteError("stored dynamic rules", e); }
    engine.setRules("dynamic", Array.from(dynamic.values()));
    const area = sessionArea();
    if (area) {
      const s = (await storageGet(area, [KEY_SESSION]))[KEY_SESSION];
      for (const r of Array.isArray(s) ? s : []) if (r && Number.isInteger(r.id)) session.set(r.id, r);
    }
    engine.setRules("session", Array.from(session.values()));
    state.loadMs = Date.now() - t0;
    state.ready = true;
  }
  const ready = load().catch((e) => { noteError("rule load", e); listLoaded(); });

  // One rule change at a time, in call order, each after the first load.
  let queue = ready;
  function exclusive(op) {
    const run = queue.then(op);
    queue = run.catch(() => {});
    return run;
  }

  // The callback when there is one (the shared worker's form, with no
  // runtime.lastError: a failed write is in state.error), else a promise.
  function answer(promise, cb) {
    if (typeof cb !== "function") return promise;
    promise.then((v) => cb(v), (e) => { noteError("rule write", e); cb(); });
    return undefined;
  }

  // Returns false when the update leaves every rule as it was (the worker
  // removes and adds the same rules again at each "apply": at a start, and
  // each time the popup opens).
  function applyUpdate(map, opts) {
    const o = opts || {};
    const remove = Array.isArray(o.removeRuleIds) ? o.removeRuleIds : [];
    const add = (Array.isArray(o.addRules) ? o.addRules : []).filter((r) => r && Number.isInteger(r.id));
    const text = (id) => (map.has(id) ? JSON.stringify(map.get(id)) : "");
    const before = new Map();
    for (const id of remove) if (!before.has(id)) before.set(id, text(id));
    for (const r of add) if (!before.has(r.id)) before.set(r.id, text(r.id));
    for (const id of remove) map.delete(id);
    for (const r of add) map.set(r.id, r);
    for (const [id, was] of before) if (text(id) !== was) return true;
    return false;
  }

  const facade = {
    getDynamicRules(cb) {
      return answer(exclusive(() => Array.from(dynamic.values())), cb);
    },
    updateDynamicRules(opts, cb) {
      return answer(exclusive(async () => {
        // Nothing changed: no new index and no write. Until 0.3.28 each
        // open of the popup wrote all dynamic rules (megabytes) again,
        // several times.
        if (!applyUpdate(dynamic, opts)) return;
        const all = Array.from(dynamic.values());
        engine.setRules("dynamic", all);
        // The matcher has the rules now. A failed write only means that the
        // next start has the older set until the next list refresh.
        await kvSet({ [KEY_DYNAMIC]: JSON.stringify(all) }).catch((e) => noteError("dynamic rule store", e));
      }), cb);
    },
    getSessionRules(cb) {
      return answer(exclusive(() => Array.from(session.values())), cb);
    },
    updateSessionRules(opts, cb) {
      return answer(exclusive(async () => {
        if (!applyUpdate(session, opts)) return;
        const all = Array.from(session.values());
        engine.setRules("session", all);
        const area = sessionArea();
        if (area) await storageSet(area, { [KEY_SESSION]: all }).catch((e) => noteError("session rule store", e));
      }), cb);
    },
    getEnabledRulesets(cb) {
      return answer(exclusive(() => rulesets.filter(rulesetOn).map((r) => r.id)), cb);
    },
    getDisabledRuleIds(opts, cb) {
      return answer(exclusive(() => Array.from(rulesOff[opts && opts.rulesetId] || [])), cb);
    },
    // Single rules of one static ruleset, off or on. The ruleset is read
    // again before anything changes, so a failed read leaves the old state.
    updateStaticRules(opts, cb) {
      return answer(exclusive(async () => {
        const o = opts || {};
        const id = o.rulesetId;
        if (!rulesets.some((r) => r.id === id)) return;
        const before = rulesOff[id];
        const next = new Set(before || []);
        for (const n of Array.isArray(o.disableRuleIds) ? o.disableRuleIds : []) if (Number.isInteger(n)) next.add(n);
        for (const n of Array.isArray(o.enableRuleIds) ? o.enableRuleIds : []) next.delete(n);
        rulesOff[id] = next;
        try {
          if (engine.has("static:" + id)) await loadStatic(id);
        } catch (e) {
          if (before) rulesOff[id] = before;
          else delete rulesOff[id];
          throw e;
        }
        const off = {};
        for (const [k, v] of Object.entries(rulesOff)) if (v.size) off[k] = Array.from(v);
        await storageSet(api.storage.local, { [KEY_RULES_OFF]: { version: version(), off } }).catch((e) => noteError("single rule store", e));
      }), cb);
    },
    updateEnabledRulesets(opts, cb) {
      return answer(exclusive(async () => {
        const o = opts || {};
        const known = (id) => rulesets.some((r) => r.id === id);
        const next = Object.assign({}, rulesetState);
        for (const id of Array.isArray(o.disableRulesetIds) ? o.disableRulesetIds : []) if (known(id)) next[id] = false;
        for (const id of Array.isArray(o.enableRulesetIds) ? o.enableRulesetIds : []) if (known(id)) next[id] = true;
        for (const r of rulesets) {
          const on = rulesetOnIn(next, r);
          if (on && !engine.has("static:" + r.id)) await loadStatic(r.id).catch((e) => noteError("ruleset " + r.id, e));
          else if (!on && engine.has("static:" + r.id)) engine.setRules("static:" + r.id, null);
        }
        rulesetState = next;
        await storageSet(api.storage.local, { [KEY_RULESETS]: next }).catch((e) => noteError("ruleset state store", e));
      }), cb);
    },
  };

  function installFacade(obj) {
    if (!obj) return false;
    try { obj.declarativeNetRequest = facade; } catch { /* a getter with no setter */ }
    if (obj.declarativeNetRequest !== facade) {
      try { Object.defineProperty(obj, "declarativeNetRequest", { value: facade, configurable: true, enumerable: true, writable: true }); } catch { /* not configurable */ }
    }
    return obj.declarativeNetRequest === facade;
  }

  // The documents above a request, the top document first.
  function frameChain(details) {
    const out = [];
    const up = Array.isArray(details.frameAncestors) ? details.frameAncestors : [];
    for (let i = up.length - 1; i >= 0; i--) if (up[i] && typeof up[i].url === "string") out.push(up[i].url);
    // The document that sends the request. For a frame's own navigation
    // (sub_frame) that is the parent, which frameAncestors has already.
    if (details.type !== "sub_frame" || !out.length) {
      if (typeof details.documentUrl === "string") out.push(details.documentUrl);
    }
    return out;
  }

  const isExtensionUrl = (u) => typeof u === "string" && u.startsWith("moz-extension:");

  function decide(details) {
    state.seen++;
    const url = details.url;
    if (!E.hostOf(url)) return {};
    // Requests of this add-on (list downloads) and of other add-ons.
    if (isExtensionUrl(details.originUrl) || isExtensionUrl(details.documentUrl)) return {};
    if (ownOrigin && typeof details.originUrl === "string" && details.originUrl.startsWith(ownOrigin)) return {};
    const type = E.resourceType(details.type);
    let initiator = originHost(details.originUrl);
    if (type === "main_frame") {
      // A typed address or a bookmark has no initiator.
    } else {
      if (!initiator) initiator = originHost(details.documentUrl);
      // A frame with no address of its own (about:srcdoc, data:, blob:null/, also
      // in a sandbox): the nearest document above it that has one. Until
      // 0.3.28 such a request passed the lists and the script control.
      // UNVERIFIED in Firefox: what originUrl and documentUrl hold there.
      if (!initiator) {
        const up = Array.isArray(details.frameAncestors) ? details.frameAncestors : [];
        for (let i = 0; !initiator && i < up.length; i++) initiator = originHost(up[i] && up[i].url);
      }
      // A request that no web page sent (the browser itself): not ours to block.
      if (!initiator) return {};
    }
    const res = engine.evaluate({
      url,
      type,
      method: details.method,
      initiator: initiator || null,
      frames: type === "main_frame" ? null : frameChain(details),
    });
    if (res.action === "block") {
      state.blocked++;
      for (const fn of deciders) {
        try { fn(details, { listBlocked: true }); } catch (e) { noteError("decider", e); }
      }
      return { cancel: true };
    }
    return askDeciders(details);
  }

  // The deciders after the lists. Each answer can be a promise (a decider
  // that is still loading its settings); the request then waits for it.
  function askDeciders(details) {
    if (!deciders.length) return {};
    const answers = [];
    for (const fn of deciders) {
      try {
        const a = fn(details, { listBlocked: false });
        if (a && typeof a.then === "function") answers.push(a);
        else if (a && a.cancel) return { cancel: true };
      } catch (e) {
        noteError("decider", e);
      }
    }
    if (!answers.length) return {};
    return Promise.all(answers.map((p) => p.catch(() => undefined))).then((list) => (list.some((a) => a && a.cancel) ? { cancel: true } : {}));
  }

  function addDecider(fn) {
    if (typeof fn === "function" && !deciders.includes(fn)) deciders.push(fn);
  }

  function onBeforeRequest(details) {
    try {
      if (state.ready) return decide(details);
      // The background page has just started: hold the request until the
      // rules are loaded, for READY_WAIT_MS at most.
      // After the limit the request went on: decide() must not run for it
      // any more (it would count it, and tell the deciders of a block that
      // never happened).
      let over = false;
      return Promise.race([
        ready.then(() => (state.ready && !over ? decide(details) : {})),
        new Promise((resolve) => setTimeout(() => { over = true; resolve({}); }, READY_WAIT_MS)),
      ]).catch(() => ({}));
    } catch (e) {
      noteError("request check", e);
      return {};
    }
  }

  // In Firefox the "Access your data for all websites" permission is the
  // user's: it can be switched off on the Add-ons page, and a host permission
  // that an update adds is not given without a question. Without it no request
  // reaches the listener, and nothing is blocked with no sign of it. So: ask
  // Firefox, and while the permission is away put a "!" on the toolbar button
  // and make its panel the one that asks for the permission. Each check sets
  // the button, also to "normal": an older background page of this browser
  // session may have left the warning there.
  async function checkAccess() {
    const P = api.permissions;
    if (!P || typeof P.contains !== "function") return state.hostAccess;
    let has;
    try {
      has = (await P.contains(ALL_SITES)) === true;
    } catch (e) {
      noteError("permission check", e);
      return state.hostAccess;
    }
    state.hostAccess = has;
    const A = api.action;
    if (!A) return has;
    const quiet = (call) => {
      try {
        const p = call();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch { /* this Firefox has not the call */ }
    };
    quiet(() => A.setPopup({ popup: has ? null : ACCESS_PANEL })); // null: the manifest's panel
    quiet(() => A.setBadgeText({ text: has ? "" : "!" }));
    if (!has) quiet(() => A.setBadgeBackgroundColor({ color: "#b3261e" }));
    return has;
  }
  let access = Promise.resolve(null);

  function status() {
    return {
      ok: true,
      ready: state.ready,
      facade: state.facade,
      hostAccess: state.hostAccess,
      error: state.error,
      blocked: state.blocked,
      seen: state.seen,
      loadMs: state.loadMs,
      upMs: Date.now() - state.startedAt,
      rules: engine.stats(),
      dynamic: dynamic.size,
      session: session.size,
      rulesets: rulesets.map((r) => ({ id: r.id, on: rulesetOn(r) })),
      responses: root.GeckoFxResponses && typeof root.GeckoFxResponses.status === "function" ? root.GeckoFxResponses.status() : null,
      scripts: root.GeckoFxScripts && typeof root.GeckoFxScripts.status === "function" ? root.GeckoFxScripts.status() : null,
      popups: root.GeckoFxPopups && typeof root.GeckoFxPopups.status === "function" ? root.GeckoFxPopups.status() : null,
    };
  }

  // Is this static ruleset on now? (firefox/src/responses.js follows the
  // ubo-youtube ruleset, as that ruleset's network rules do in Chrome.)
  function rulesetEnabled(id) {
    const r = rulesets.find((x) => x.id === id);
    return !!r && rulesetOn(r);
  }

  // Start: only in the background page (a test calls the parts by hand).
  function start() {
    root.importScripts = function () {};
    if (realFetch) root.fetch = partsFetch;
    const a = installFacade(root.chrome);
    const b = root.browser && root.browser !== root.chrome ? installFacade(root.browser) : a;
    state.facade = a && b;
    if (!state.facade) noteError("start", new Error("the rule interface could not be installed"));
    api.webRequest.onBeforeRequest.addListener(onBeforeRequest, { urls: ["<all_urls>"] }, ["blocking"]);
    const P = api.permissions;
    if (P && P.onAdded && P.onRemoved) {
      P.onAdded.addListener(() => { access = checkAccess(); });
      P.onRemoved.addListener(() => { access = checkAccess(); });
    }
    access = checkAccess();
    // Status for the pages of this add-on (and for a test in a real Firefox).
    // "access" looks at the permission again first (the permission panel).
    api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.source !== "adgecko-fx" || (msg.type !== "status" && msg.type !== "access" && msg.type !== "cos")) return undefined;
      if (!ownId || !sender || !sender.id || sender.id !== ownId) return undefined;
      if (msg.type === "cos") {
        // A content script (src/cosmetic.js) reads the hide rules of its page.
        const keys = Array.isArray(msg.keys) ? msg.keys.filter(isCosKey).slice(0, COS_READ_MAX) : [];
        cosStore.get(keys).then((items) => sendResponse({ ok: true, items }), () => sendResponse({ ok: false }));
        return true;
      }
      if (msg.type === "access") access = checkAccess();
      Promise.all([ready, access]).then(() => sendResponse(status()), () => sendResponse(status()));
      return true;
    });
  }

  return { start, facade, listStore, cosStore, timing, bigStore: { get: kvGet, set: kvSet, remove: kvRemove, has: kvHas }, moved, decide, addDecider, partsFetch, onBeforeRequest, frameChain, status, checkAccess, rulesetEnabled, site, ownerSite, originHost, ready, engine, KEYS: { KEY_DYNAMIC, KEY_RULESETS, KEY_SESSION }, RULESETS_FILE };
}

if (typeof self !== "undefined" && self.GeckoFxEngine && (self.browser || self.chrome) && (self.browser || self.chrome).webRequest) {
  self.GeckoFxPlatform = installGeckoFxPlatform(self, self.browser || self.chrome);
  // Before the shared worker loads: it takes the list store at its start.
  self.GeckoListStore = self.GeckoFxPlatform.listStore;
  self.GeckoCosStore = self.GeckoFxPlatform.cosStore;
  self.GeckoFxPlatform.start();
}
