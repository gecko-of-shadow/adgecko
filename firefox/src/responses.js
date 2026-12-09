// Firefox response rewriting. Loaded in the background page after
// firefox/src/platform.js (firefox/manifest.overlay.json gives the order).
//
// Firefox lets an add-on change a response before the page reads it
// (webRequest.filterResponseData). Chrome does not. uBlock Origin uses this
// in Firefox for its YouTube filters with the replace= option: the player
// data loses its ad entries ("adPlacements", "adSlots") on the way, so no
// YouTube page code ever sees them and no hook in the page is needed.
// The rules come from firefox/rules/youtube-responses.json, which
// scripts/sync-firefox-youtube.mjs makes from uAssets (the pin of the Chrome
// sync). The Chrome page scripts for the same data still run in Firefox too
// (src/vendor/ubo-youtube.js); after a rewrite they find nothing to change.
//
// When a rewrite applies (all of these):
//   - the ubo-youtube ruleset is on. In Chrome that ruleset follows the master
//     switch only, and its rules outrank "Allow this site" (owner decision 3,
//     Option A). The rewrites do the same.
//   - a rule's condition matches the request (firefox/src/engine.js, the same
//     conditions as a declarativeNetRequest rule);
//   - GET or POST, status 200 to 299, not a download (Content-Disposition),
//     a text type (text/*, JSON, JavaScript, XML), UTF-8 or no charset named.
// How: the whole body is collected (10 MB at most; a larger one goes through
// unchanged), read as UTF-8, and each matching rule's regular expression is
// applied once, in rule order, as uBO does. A body that no rule changes is
// written back byte for byte. Any error writes the original bytes: a broken
// rewrite must not break YouTube.
//
// UNVERIFIED in Firefox: all of this file. Tests: test/firefox-responses.test.js.
function installGeckoFxResponses(root, api, platform) {
  const E = root.GeckoFxEngine;
  const FILE = "fx/rules/youtube-responses.json";
  const RULESET = "ubo-youtube";
  const MAX_BYTES = 10 * 1024 * 1024;
  const OTHER_TEXT = new Set([
    "application/json", "application/javascript", "application/x-javascript", "application/xml",
    "application/xhtml+xml", "application/vnd.api+json",
  ]);
  // The listener is added at once when the page starts, before the rule file
  // is read: Firefox wakes an unloaded background page only for listeners
  // that its first run adds. So its filter is fixed here: the YouTube hosts
  // and the types that scripts/sync-firefox-youtube.mjs can write
  // (test/firefox-responses.test.js checks that each rule is inside it).
  const LISTEN = {
    urls: [
      "*://youtube.com/*", "*://*.youtube.com/*",
      "*://youtubekids.com/*", "*://*.youtubekids.com/*",
      "*://youtube-nocookie.com/*", "*://*.youtube-nocookie.com/*",
    ],
    types: ["main_frame", "script", "xmlhttprequest"],
  };
  const READY_WAIT_MS = 5000;

  const state = { ready: false, rules: 0, skipped: 0, matched: 0, rewritten: 0, unchanged: 0, passed: 0, errors: 0, error: null };
  let store = null;
  const directives = new Map(); // rule id -> { re, replacement, id }
  let listening = false;

  function noteError(where, e) {
    state.errors++;
    state.error = where + ": " + (e && e.message ? e.message : String(e));
    try { console.warn("adgecko: " + state.error); } catch { /* no console */ }
  }

  // The rule file -> the matcher store and the replacements. Pure.
  function compile(file) {
    const list = file && Array.isArray(file.rules) ? file.rules : [];
    const raw = [];
    const out = new Map();
    let skipped = 0;
    for (const r of list) {
      try {
        if (!r || !Number.isInteger(r.id) || !r.replace || typeof r.replace.pattern !== "string") throw new Error("shape");
        const flags = typeof r.replace.flags === "string" ? r.replace.flags : "";
        const re = new RegExp(r.replace.pattern, flags);
        const replacement = typeof r.replace.replacement === "string" ? r.replace.replacement : "";
        const one = { id: r.id, priority: 1, action: { type: "block" }, condition: r.condition || {} };
        if (!E.compileRule(one)) throw new Error("condition");
        raw.push(one);
        out.set(r.id, { id: r.id, re, replacement });
      } catch {
        skipped++;
      }
    }
    return { store: E.buildStore(raw), directives: out, skipped, raw };
  }

  // Applies each directive once, in order. Returns { text, applied: [ids] }. Pure.
  function rewriteText(text, list) {
    let s = text;
    const applied = [];
    for (const d of list) {
      d.re.lastIndex = 0;
      if (!d.re.test(s)) continue;
      d.re.lastIndex = 0;
      s = s.replace(d.re, d.replacement);
      applied.push(d.id);
    }
    return { text: s, applied };
  }

  function header(details, name) {
    for (const h of Array.isArray(details.responseHeaders) ? details.responseHeaders : []) {
      if (h && typeof h.name === "string" && h.name.toLowerCase() === name) return typeof h.value === "string" ? h.value : "";
    }
    return "";
  }

  // The body is text we may read as UTF-8 (uBO's rules, narrowed to UTF-8).
  function textBody(details) {
    const disposition = header(details, "content-disposition").trim().toLowerCase();
    if (disposition && !disposition.startsWith("inline")) return false;
    const type = header(details, "content-type").toLowerCase();
    if (!type) return details.type === "xmlhttprequest" || details.type === "script";
    const mime = type.split(";")[0].trim();
    if (!mime.startsWith("text/") && !OTHER_TEXT.has(mime)) return false;
    const cs = /charset=['"]?([^'";\s]+)/.exec(type);
    return !cs || cs[1] === "utf-8" || cs[1] === "utf8";
  }

  // The directives for this response, or null. Pure apart from the state counter.
  function wants(details) {
    if (!state.ready || !store || !details) return null;
    if (platform && typeof platform.rulesetEnabled === "function" && !platform.rulesetEnabled(RULESET)) return null;
    const method = String(details.method || "GET").toUpperCase();
    if (method !== "GET" && method !== "POST") return null;
    const code = details.statusCode | 0;
    if (code < 200 || code > 299) return null;
    const initiator = E.hostOf(details.originUrl) || E.hostOf(details.documentUrl) || null;
    const hits = E.matchAll(store, { url: details.url, type: E.resourceType(details.type), method, initiator }, platform && platform.site);
    if (!hits.length) return null;
    if (!textBody(details)) return null;
    state.matched++;
    return hits.map((r) => directives.get(r.id)).filter(Boolean);
  }

  function concat(chunks, size) {
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { all.set(c, at); at += c.byteLength; }
    return all;
  }

  // Collects the body, rewrites it once at the end, and always closes.
  function filterBody(requestId, list) {
    let f;
    try {
      f = api.webRequest.filterResponseData(requestId);
    } catch (e) {
      noteError("filterResponseData", e);
      return;
    }
    const chunks = [];
    let size = 0;
    let through = false;
    f.ondata = (ev) => {
      if (through) { f.write(ev.data); return; }
      const c = new Uint8Array(ev.data);
      chunks.push(c);
      size += c.byteLength;
      if (size > MAX_BYTES) {
        // Too large to hold: what came so far goes out as it was, the rest
        // passes without us.
        through = true;
        state.passed++;
        try {
          for (const x of chunks) f.write(x);
          chunks.length = 0;
          f.disconnect();
        } catch (e) { noteError("pass through", e); }
      }
    };
    f.onstop = () => {
      if (through) return;
      const body = concat(chunks, size);
      try {
        // fatal: a body that is not valid UTF-8 is not ours to rewrite. The
        // plain decoder would put U+FFFD in place of each bad byte, and the
        // rewritten body would carry those to the page.
        let text = null;
        try { text = new TextDecoder("utf-8", { fatal: true }).decode(body); } catch { text = null; }
        const r = text === null ? { applied: [] } : rewriteText(text, list);
        if (r.applied.length) {
          f.write(new TextEncoder().encode(r.text));
          state.rewritten++;
        } else {
          f.write(body);
          state.unchanged++;
        }
      } catch (e) {
        noteError("rewrite", e);
        try { f.write(body); } catch { /* the stream is gone */ }
      }
      try { f.close(); } catch { /* the stream is gone */ }
    };
    f.onerror = () => {
      noteError("stream", new Error(String(f.error || "error")));
    };
  }

  function onHeadersReceived(details) {
    const go = () => {
      try {
        const list = wants(details);
        if (list && list.length) filterBody(details.requestId, list);
      } catch (e) {
        noteError("response check", e);
      }
      return {};
    };
    if (state.ready && platformReady) return go();
    // The background page has just started: wait for the rule file and the
    // platform layer's ruleset state (the response waits with us),
    // READY_WAIT_MS at most.
    // After the limit the response went on: no stream filter for it then.
    let over = false;
    return Promise.race([
      bothReady.then(() => (over ? {} : go())),
      new Promise((resolve) => setTimeout(() => { over = true; resolve({}); }, READY_WAIT_MS)),
    ]).catch(() => ({}));
  }

  // Is every rule inside the listener filter? (A rule outside it would never
  // run.) Pure; the tests ask it for the shipped rule file.
  function covered(raw) {
    const hostOk = (d) => LISTEN.urls.some((u) => {
      const m = /^\*:\/\/(\*\.)?([^/]+)\/\*$/.exec(u);
      return m && (d === m[2] || (m[1] && d.endsWith("." + m[2])));
    });
    for (const r of raw) {
      const c = r.condition || {};
      if (!Array.isArray(c.requestDomains) || !c.requestDomains.every(hostOk)) return false;
      if (!Array.isArray(c.resourceTypes) || !c.resourceTypes.every((t) => LISTEN.types.includes(t))) return false;
    }
    return true;
  }

  async function load() {
    const res = await fetch(api.runtime.getURL(FILE));
    const c = compile(await res.json());
    store = c.store;
    directives.clear();
    for (const [k, v] of c.directives) directives.set(k, v);
    state.rules = c.directives.size;
    state.skipped = c.skipped;
    if (!covered(c.raw)) noteError("rule load", new Error("a rule is outside the listener filter"));
    state.ready = true;
  }

  // Start: only in the background page (a test calls it by hand).
  function start() {
    const W = api.webRequest;
    if (!W || !W.onHeadersReceived || typeof W.filterResponseData !== "function") {
      noteError("start", new Error("this Firefox has no response filter"));
      return false;
    }
    W.onHeadersReceived.addListener(onHeadersReceived, LISTEN, ["blocking", "responseHeaders"]);
    listening = true;
    return true;
  }

  function status() {
    return Object.assign({ listening }, state);
  }

  const ready = load().catch((e) => noteError("rule load", e));
  let platformReady = !platform || !platform.ready;
  const bothReady = Promise.all([ready, platform && platform.ready]).then(() => { platformReady = true; }, () => { platformReady = true; });
  return { ready, start, status, wants, rewriteText, compile, textBody, covered, filterBody, onHeadersReceived, LISTEN, FILE, RULESET };
}

if (typeof self !== "undefined" && self.GeckoFxEngine && self.GeckoFxPlatform && (self.browser || self.chrome)) {
  self.GeckoFxResponses = installGeckoFxResponses(self, self.browser || self.chrome, self.GeckoFxPlatform);
  self.GeckoFxResponses.start();
}
