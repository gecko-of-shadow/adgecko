// Cosmetic element-hide for leftover ad boxes on ordinary sites.
// Never runs on Twitch / YouTube family / Kick (manifest exclude_matches + host check).
// Master switch: chrome.storage.local.generalEnabled (default ON; shared with popup/DNR).
function installCosmeticHide(api) {
  const STYLE_ID = "gk-c1"; // neutral id (no product name in the page)
  // Same key as popup src/general-settings.js — do not rename without coordinating.
  const STORAGE_KEY = "generalEnabled";
  const ALLOWED_ORIGINS_KEY = "generalAllowedOrigins";
  const CSS_PATH = "src/cosmetic-hide.css";
  const SHEET_GROUP = 50; // selectors per rule in the stored-rules sheet
  const SETTINGS_KEY = "settings";
  const OVERRIDES_KEY = "siteOverrides";

  // Stream hosts are hard-excluded from the cosmetic hide (second guard after
  // the manifest exclude_matches). The one list: src/settings/features.js,
  // listed before this file in the manifest.
  const features = () => (typeof globalThis !== "undefined" && globalThis.GeckoFeatures) || null;
  const EXCLUDED_HOST_SUFFIXES = (features() && features().STREAM_SITES) || [];

  function hostExcluded(hostname) {
    const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
    if (!host) return true;
    if (host.includes("twitchcdn")) return true;
    const F = features();
    // Fail open (hide nothing) if the registry did not load.
    return F ? F.isStreamHost(host) : true;
  }

  // Phase 0 decision 6: default ON for every site except the stream excludes.
  function isEnabled(value) {
    return value !== false;
  }

  function pageOrigin(hostname, href) {
    try {
      if (href) return new URL(href).origin;
    } catch {
      // fall through
    }
    const host = String(hostname || "").toLowerCase();
    if (!host) return "";
    return "https://" + host;
  }

  function originAllowed(origin, allowedList) {
    if (!origin || !Array.isArray(allowedList) || allowedList.length === 0) return false;
    return allowedList.indexOf(origin) !== -1;
  }

  // No window (unit tests without a DOM) counts as the top frame.
  function isTopFrame() {
    if (api.isTop != null) return api.isTop;
    return typeof window === "undefined" || window.top === window;
  }

  // The top site's origin, seen from this frame. A child frame learns it from
  // location.ancestorOrigins (its last entry is the top frame). Anything that
  // is not an http(s) origin (for example "null") counts as not known: "".
  // UNVERIFIED in Chrome: ancestorOrigins in a content script.
  function topOrigin() {
    let o = api.topOrigin;
    if (o == null) {
      try {
        const list = typeof location !== "undefined" ? location.ancestorOrigins : null;
        o = list && list.length ? list[list.length - 1] : "";
      } catch {
        o = "";
      }
    }
    o = String(o || "");
    return /^https?:\/\//.test(o) ? o : "";
  }

  function topHostname() {
    const o = topOrigin();
    if (!o) return "";
    try {
      return new URL(o).hostname.toLowerCase();
    } catch {
      return "";
    }
  }

  let cssText = null;
  let styleEl = null;
  // The hide CSS lives in a constructed sheet in document.adoptedStyleSheets.
  // A <style> node under <html> (added at document_start, before <head>
  // exists) breaks React 18 whole-document hydration (hydrateRoot(document)):
  // React re-renders the whole document and the node is lost. An adopted
  // sheet is not a DOM node. It has no id, so the page sees no product name.
  // The <style> node stays as the fallback when the sheet API fails.
  let sheet = null;
  let sheetOn = false; // our sheet should be adopted now
  let sheetFailed = false;
  // The CSS text now in our sheet (null = none). An equal text is not
  // written again: a write re-parses the whole sheet (about 500 KB) and
  // restyles the page, in every frame of every tab. When the frame is idle
  // the text is swapped for its fingerprint (sheetKey): the text held about
  // 1 MB of script memory in each top frame for the life of the page.
  let sheetText = null;
  let sheetKey = null;
  let keyTimer = false;
  let watchers = false;
  let styleObserver = null;

  function adoptedHas(s) {
    return Array.prototype.includes.call(document.adoptedStyleSheets || [], s);
  }

  function adoptSheet() {
    if (!sheet || !sheetOn || adoptedHas(sheet)) return;
    document.adoptedStyleSheets = Array.from(document.adoptedStyleSheets || []).concat(sheet);
  }

  // A page script may replace document.adoptedStyleSheets. Check again when
  // the document is parsed and when the page has loaded.
  function watchAdopted() {
    if (watchers) return;
    watchers = true;
    const again = () => {
      try {
        adoptSheet();
      } catch {
        // The page made the list read-only: nothing more to do.
      }
    };
    try {
      document.addEventListener("DOMContentLoaded", again, { once: true });
      if (typeof window !== "undefined" && window && window.addEventListener) window.addEventListener("load", again, { once: true });
    } catch {
      // No events in unit tests without a DOM.
    }
  }

  function removeStyle() {
    sheetOn = false;
    sheetText = null;
    sheetKey = null;
    if (sheet) {
      try {
        if (adoptedHas(sheet)) document.adoptedStyleSheets = Array.from(document.adoptedStyleSheets).filter((s) => s !== sheet);
      } catch {
        // document may be unavailable in unit tests.
      }
    }
    if (styleObserver) {
      try {
        styleObserver.disconnect();
      } catch {
        // ignore
      }
      styleObserver = null;
    }
    if (styleEl) {
      try {
        styleEl.remove();
      } catch {
        // Page may have already torn the node down.
      }
      styleEl = null;
    }
    try {
      const existing = document.getElementById(STYLE_ID);
      if (existing) existing.remove();
    } catch {
      // document may be unavailable in unit tests.
    }
  }

  // Length plus two 32-bit hashes (FNV-1a and djb2) of the UTF-16 code units.
  function textKey(text) {
    let a = 0x811c9dc5;
    let b = 5381;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = (Math.imul(b, 33) + c) | 0;
    }
    return text.length + ":" + (a >>> 0) + ":" + (b >>> 0);
  }

  function sameSheetText(text) {
    if (sheetText !== null) return sheetText === text;
    return sheetKey !== null && sheetKey === textKey(text);
  }

  function forgetSheetTextWhenIdle() {
    if (keyTimer) return;
    keyTimer = true;
    const run = () => {
      keyTimer = false;
      if (sheetText === null) return;
      sheetKey = textKey(sheetText);
      sheetText = null;
    };
    try {
      if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 10000 });
      else setTimeout(run, 0);
    } catch {
      keyTimer = false;
    }
  }

  // Grouped sheet text (cosmetic-parse.js buildPageCss with a group size):
  // one rule per line. A selector Chrome does not know drops its whole line,
  // so when rules are missing, put the lines in one by one and split each
  // dropped line back into single-selector rules.
  function fillSheet(target, text, P) {
    target.replaceSync(text);
    let lines = 0;
    for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) lines += 1;
    const rules = target.cssRules;
    if (!rules || rules.length >= lines) return;
    target.replaceSync("");
    for (const line of text.split("\n")) {
      if (!line) continue;
      try {
        target.insertRule(line, target.cssRules.length);
      } catch {
        for (const one of line.slice(0, line.length - P.HIDE.length).split(P.GROUP_SEP)) {
          try {
            target.insertRule(one + P.HIDE, target.cssRules.length);
          } catch {
            // this selector only
          }
        }
      }
    }
  }

  function injectSheet(text, P) {
    if (sheetFailed || typeof CSSStyleSheet === "undefined" || !document.adoptedStyleSheets) return false;
    try {
      if (!sheet) sheet = new CSSStyleSheet();
      if (!sheetOn || !sameSheetText(text)) {
        if (P) fillSheet(sheet, text, P);
        else sheet.replaceSync(text);
        sheetText = text;
        sheetKey = null;
        forgetSheetTextWhenIdle();
      }
      sheetOn = true;
      adoptSheet();
      watchAdopted();
      return true;
    } catch {
      sheetFailed = true;
      sheetOn = false;
      sheetText = null;
      sheetKey = null;
      sheet = null;
      return false;
    }
  }

  function appendStyleEl() {
    const root = document.documentElement || document.head || document;
    root.appendChild(styleEl);
  }

  // Fallback only: put the <style> node back when the page (or a hydration
  // re-render) removes it.
  function watchStyleEl() {
    if (styleObserver || typeof MutationObserver === "undefined") return;
    try {
      styleObserver = new MutationObserver(() => {
        if (styleEl && !styleEl.isConnected) appendStyleEl();
      });
      styleObserver.observe(document, { childList: true });
      if (document.documentElement) styleObserver.observe(document.documentElement, { childList: true });
    } catch {
      styleObserver = null;
    }
  }

  // P: the text is grouped (see fillSheet). The <style> fallback gets one
  // rule per selector again.
  function injectStyle(text, P) {
    if (typeof document === "undefined") return;
    if (injectSheet(text, P)) return;
    if (P) text = text.split(P.GROUP_SEP).join(P.HIDE + "\n");
    if (!styleEl || !styleEl.isConnected) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      appendStyleEl();
    }
    if (styleEl.textContent !== text) styleEl.textContent = text;
    watchStyleEl();
  }

  // The bundled fallback sheet comes from the service worker by message: it is
  // no longer a web-accessible resource that any page could probe for (Block I).
  // (A fetcher argument keeps the old path for unit tests.)
  function askWorkerForCss() {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ source: "adgecko-general", type: "cosmeticCss" }, (r) => {
          const err = chrome.runtime.lastError;
          if (err || !r || typeof r.css !== "string") reject(new Error("cosmetic css unavailable"));
          else resolve(r.css);
        });
      } catch (e) {
        reject(e);
      }
    });
  }

  function loadCss(fetcher) {
    if (cssText != null) return Promise.resolve(cssText);
    if (!fetcher && !api.runtimeGetURL && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
      return askWorkerForCss().then((text) => {
        cssText = text;
        return cssText;
      });
    }
    const getURL = (api.runtimeGetURL || (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL));
    const doFetch = fetcher || fetch;
    if (typeof getURL !== "function") {
      return Promise.reject(new Error("runtime.getURL unavailable"));
    }
    return doFetch(getURL(CSS_PATH)).then((res) => {
      if (!res || !res.ok) throw new Error("cosmetic css fetch failed");
      return res.text();
    }).then((text) => {
      cssText = text;
      return cssText;
    });
  }

  // Each applyState call bumps this. A slow fallback-sheet load injects only
  // if no newer call ran meanwhile (master off, allowed site, per-host CSS).
  let applyGen = 0;

  // May a child frame use the generic hides? Only when the top site is known,
  // is not a stream site, hiding is on there, and it has no $generichide.
  function frameGenericOk(stored, state, F, settings, P) {
    const top = topHostname();
    if (!top || hostExcluded(top)) return false;
    if (F && settings && typeof settings === "object") {
      if (!F.resolve(settings, stored[OVERRIDES_KEY], top).cosmetic) return false;
    } else {
      const allowed = state && typeof state === "object" ? state.allowedOrigins : undefined;
      if (originAllowed(topOrigin(), allowed)) return false;
    }
    if (P && stored && P.noHideFlags && (P.noHideFlags(top, stored) & P.NO_HIDE_GENERIC)) return false;
    return true;
  }

  function applyState(state, fetcher) {
    const gen = ++applyGen;
    const hostname = api.hostname != null
      ? api.hostname
      : (typeof location !== "undefined" ? location.hostname : "");
    const href = api.href != null
      ? api.href
      : (typeof location !== "undefined" ? location.href : "");
    if (hostExcluded(hostname)) {
      removeStyle();
      return Promise.resolve(false);
    }
    const stored = state && typeof state === "object" ? state.stored : null;
    // Feature switches (src/settings/features.js): the "cosmetic" feature, the
    // extension master and this site's override. Live: storage.onChanged re-runs.
    // When settings exist, they alone decide. generalEnabled and
    // generalAllowedOrigins mirror the "network" feature (legacyMirror), so
    // they must not switch off "Hide leftover ad boxes". They decide only
    // before the migration, when no settings key exists yet.
    const F = features();
    const settings = stored && stored[SETTINGS_KEY];
    if (F && settings && typeof settings === "object") {
      if (!F.resolve(settings, stored[OVERRIDES_KEY], hostname).cosmetic) {
        removeStyle();
        return Promise.resolve(false);
      }
    } else {
      const enabled = state && typeof state === "object" ? state.enabled : state;
      const allowed = state && typeof state === "object" ? state.allowedOrigins : undefined;
      if (!isEnabled(enabled)) {
        removeStyle();
        return Promise.resolve(false);
      }
      if (originAllowed(pageOrigin(hostname, href), allowed)) {
        removeStyle();
        return Promise.resolve(false);
      }
    }
    // Refreshed / installed rules in storage: the generic sheet in the top
    // frame, the compact frame sheet in child frames, plus this host's site
    // rules, minus its #@# exceptions. One <style>.
    const P = api.parse || (typeof globalThis !== "undefined" && globalThis.GeneralCosmeticParse);
    // A child frame drops the generic hides when the top site is allowed or
    // has $generichide, or when the top site is not known.
    const noFrameGeneric = !isTopFrame() && !frameGenericOk(stored, state, F, settings, P);
    if (P && stored && stored[P.KEY_META]) {
      try {
        const grouped = !!P.GROUP_SEP;
        const view = noFrameGeneric ? Object.assign({}, stored, { [P.KEY_GENERIC]: "", [P.KEY_GENERIC_FRAME]: "" }) : stored;
        injectStyle(P.buildPageCss(hostname, view, "", grouped ? SHEET_GROUP : 0), grouped ? P : null);
        return Promise.resolve(true);
      } catch {
        // fall back to the bundled sheet below
      }
    }
    // The bundled sheet holds only generic hides.
    if (noFrameGeneric) {
      removeStyle();
      return Promise.resolve(false);
    }
    return loadCss(fetcher).then((text) => {
      if (gen !== applyGen) return false;
      injectStyle(text);
      return true;
    }).catch(() => {
      // Fail open for playback safety: do not throw into the page.
      if (gen === applyGen) removeStyle();
      return false;
    });
  }

  // Back-compat name used by early tests / callers.
  function applyEnabled(enabled, fetcher) {
    return applyState(enabled, fetcher);
  }

  // The Firefox build keeps the hide-rule keys (all "cos..." keys but cosMeta)
  // in a database of its background page, not in storage.local: Firefox sends
  // each storage.local change, with its values, to this script in every frame
  // of every tab (docs/firefox.md, section 4). There the small keys come from
  // storage.local and the hide-rule keys from the background page, by one
  // message. No answer, or an answer with no rules: the page gets the bundled
  // generic sheet only. For that, cosMeta is taken out of the result: with
  // it, applyState builds the page's sheet from the stored keys, and with
  // none of them here that sheet is empty (0.3.25 to 0.3.28 hid nothing then).
  const FIREFOX_BUILD = (() => {
    try {
      return typeof chrome !== "undefined" && !!chrome.runtime && String(chrome.runtime.getURL("")).startsWith("moz-extension:");
    } catch {
      return false;
    }
  })();
  function firefoxGet(keys, cb) {
    const big = keys.filter((k) => typeof k === "string" && k.startsWith("cos") && k !== "cosMeta");
    const small = keys.filter((k) => !big.includes(k));
    chrome.storage.local.get(small, (a) => {
      void chrome.runtime.lastError;
      const out = Object.assign({}, a || {});
      if (!big.length) return cb(out);
      const done = (items) => {
        if (items && typeof items === "object" && Object.keys(items).length) Object.assign(out, items);
        else delete out.cosMeta;
        cb(out);
      };
      try {
        chrome.runtime.sendMessage({ source: "adgecko-fx", type: "cos", keys: big }, (r) => {
          void chrome.runtime.lastError;
          done(r && r.ok ? r.items : null);
        });
      } catch {
        done(null);
      }
      return undefined;
    });
  }

  function readStorage(getLocal) {
    const getter = getLocal || (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local &&
      (FIREFOX_BUILD ? firefoxGet : (keys, cb) => chrome.storage.local.get(keys, cb)));
    return new Promise((resolve) => {
      if (typeof getter !== "function") {
        resolve({ enabled: undefined, allowedOrigins: [] });
        return;
      }
      try {
        const P = api.parse || (typeof globalThis !== "undefined" && globalThis.GeneralCosmeticParse);
        const host = api.hostname != null ? api.hostname : (typeof location !== "undefined" ? location.hostname : "");
        const top = isTopFrame();
        // Subframes read the compact frame sheet (cosGF), not the full generic
        // list, and the top site's page exceptions.
        const extra = P ? P.keysForHost(host, top, top ? "" : topHostname()) : [];
        getter([STORAGE_KEY, ALLOWED_ORIGINS_KEY, SETTINGS_KEY, OVERRIDES_KEY].concat(extra), (result) => {
          if (typeof chrome !== "undefined") void chrome.runtime.lastError;
          resolve({
            stored: result || {},
            enabled: result ? result[STORAGE_KEY] : undefined,
            allowedOrigins: result && Array.isArray(result[ALLOWED_ORIGINS_KEY])
              ? result[ALLOWED_ORIGINS_KEY]
              : [],
          });
        });
      } catch {
        resolve({ enabled: undefined, allowedOrigins: [] });
      }
    });
  }

  function start(opts) {
    opts = opts || {};
    if (hostExcluded(opts.hostname != null ? opts.hostname : (typeof location !== "undefined" ? location.hostname : ""))) {
      return;
    }

    // The settings and site switches this frame last read. A change to them
    // re-reads storage only when it changes this frame's cosmetic result
    // (an Allow on another site does not).
    let seen = null;
    const sync = () => {
      readStorage(opts.getLocal).then((state) => {
        const st = (state && state.stored) || {};
        seen = { settings: st[SETTINGS_KEY], overrides: st[OVERRIDES_KEY] };
        return applyState(state, opts.fetch);
      });
    };
    const frameHost = () => (opts.hostname != null ? opts.hostname : (api.hostname != null ? api.hostname : (typeof location !== "undefined" ? location.hostname : "")));
    const resultUnchanged = (changes) => {
      const F = features();
      if (!F || !seen || changes.cosMeta) return false;
      const valid = (x) => !!x && typeof x === "object";
      if (!valid(seen.settings)) return false;
      const next = {
        settings: changes[SETTINGS_KEY] ? changes[SETTINGS_KEY].newValue : seen.settings,
        overrides: changes[OVERRIDES_KEY] ? changes[OVERRIDES_KEY].newValue : seen.overrides,
      };
      if (!valid(next.settings)) return false;
      const host = frameHost();
      // A child frame also depends on the top site (frameGenericOk).
      const top = isTopFrame() ? "" : topHostname();
      const same = (h) => !h || F.resolve(seen.settings, seen.overrides, h).cosmetic === F.resolve(next.settings, next.overrides, h).cosmetic;
      const unchanged = same(host) && same(top);
      seen = next;
      // With settings, generalEnabled / generalAllowedOrigins do not decide
      // (applyState), so a change to them alone changes nothing here.
      return unchanged;
    };

    sync();

    // The popup can't read tab URLs (no "tabs" permission), so the top frame
    // tells it which origin "Allow this page" should toggle.
    try {
      const onMessage = opts.onMessage || (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage);
      const top = opts.isTop != null ? opts.isTop : (typeof window !== "undefined" && window.top === window);
      if (top && onMessage && onMessage.addListener) {
        onMessage.addListener((msg, _sender, sendResponse) => {
          if (!msg || msg.type !== "pageOrigin") return;
          sendResponse({ origin: pageOrigin(opts.hostname, opts.href != null ? opts.href : (typeof location !== "undefined" ? location.href : "")) });
        });
      }
    } catch {
      // Popup falls back to "Open a normal http(s) page".
    }

    try {
      const onChanged = opts.onChanged || (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged);
      if (onChanged && onChanged.addListener) {
        onChanged.addListener((changes, area) => {
          if (area && area !== "local") return;
          if (!changes || (!changes[STORAGE_KEY] && !changes[ALLOWED_ORIGINS_KEY] && !changes.cosMeta && !changes[SETTINGS_KEY] && !changes[OVERRIDES_KEY])) return;
          if (resultUnchanged(changes)) return;
          sync();
        });
      }
    } catch {
      // Storage watch is optional; initial sync already ran.
    }
  }

  api.STYLE_ID = STYLE_ID;
  api.STORAGE_KEY = STORAGE_KEY;
  api.ALLOWED_ORIGINS_KEY = ALLOWED_ORIGINS_KEY;
  api.CSS_PATH = CSS_PATH;
  api.EXCLUDED_HOST_SUFFIXES = EXCLUDED_HOST_SUFFIXES.slice();
  api.hostExcluded = hostExcluded;
  api.isEnabled = isEnabled;
  api.originAllowed = originAllowed;
  api.applyEnabled = applyEnabled;
  api.applyState = applyState;
  api.removeStyle = removeStyle;
  api.readStorage = readStorage;
  api.start = start;
  api.loadCss = loadCss;
}

if (typeof document !== "undefined" && typeof chrome !== "undefined" && chrome.storage) {
  const api = {};
  installCosmeticHide(api);
  api.start();
}

// Feature "adblockWalls": takes away a "turn off your ad blocker" wall.
// All behaviour in Chrome is UNVERIFIED on the owner's PC.
// ISOLATED world, document_start, ordinary sites (never on Twitch, YouTube
// or Kick). The work is in the top frame.
// A wall is a box that lies over the page (a modal dialog, or a fixed or
// absolute box in front of the middle of the window), has a short text, and
// that text names an ad blocker AND asks for something or says it was found
// ("disable", "allow ads", "detected", ...). Both parts must be there.
// For a wall the script does three things, and nothing else:
//   1. it hides the wall (and closes it when it is a modal <dialog>), and an
//      empty cover that is left over the whole window;
//   2. it gives the page its scrolling back when <html> or <body> was locked;
//   3. it takes a blur off the page content.
// Not in scope, on purpose: a wall for subscribers ("subscribe to read",
// "you have reached your limit"). Its text names no ad blocker, so the script
// does not touch it. The script never loads, unhides or rebuilds content that
// the site did not send.
// Each change is an inline style with !important. The script keeps the old
// value and puts it back when the switch goes off. It adds no attribute, no
// class and no element to the page.
// Switch: feature "adblockWalls" (src/settings/features.js), default on; stays
// inactive until storage confirms it is on. "Allow this site" turns it off.
// A wall inside a frame: some sites show the wall as a frame in a box over
// the page (a message service). The top frame cannot read that text. So in a
// direct child frame the script only reads the frame's own text, and when the
// whole frame is a wall text it posts one message ({ "gk-w1": 1 }) to the top
// frame. The top frame then hides the box that holds that frame, by the same
// rules. A page can post this message itself; it then hides a box of its own
// page, nothing else. A frame deeper than one level is not read.
// Limits: at most MAX_WALLS walls for each page load. A wall that is part of
// the article text (not a box over the page) is not touched. A wall in a
// closed shadow tree is not read.
// This part lives in this file (and not in a file of its own) so that the
// release gate's file lists stay as they are.
function installAdblockWalls(target) {
  // A wall text is short. A longer text is page content that only talks
  // about ad blockers.
  const MAX_TEXT = 1500;
  const MIN_TEXT = 12;
  // A box smaller than this part of the window is a notice, not a wall. It is
  // touched only when the page is also scroll-locked.
  const MIN_AREA = 0.2;
  // An empty box that covers at least this part of the window, found in front
  // of the middle after a wall was hidden, is the wall's cover.
  const COVER_AREA = 0.85;
  const COVER_MAX_TEXT = 40;
  const MAX_WALLS = 6;
  // The text a wall's own frame may add around the wall (a title bar, a
  // close button).
  const WALL_FRAME_TEXT = 300;
  // Parts of a page. A box that holds one is not a wall.
  const PAGE_PARTS = "main,article,nav,[role=main],[role=navigation]";
  // The text a box may have around a wall frame.
  const FRAME_BOX_MAX_TEXT = 300;
  // The message of a child frame to the top frame (a neutral name).
  const FRAME_MESSAGE = "gk-w1";
  const MIN_SCAN_GAP_MS = 700;

  // Part 1: the text names an ad blocker.
  const TERM_RE = new RegExp([
    "ad[\\s\\u00ad-]?block", // adblock, ad block, ad-blocker, ad blocking
    "ads?[\\s-]blocker",
    "block(?:ing|s|ed)?\\s+(?:our\\s+|the\\s+)?ad(?:s|vert)",
    "ad(?:s|verts?|vertising)\\s+(?:are\\s+|is\\s+|being\\s+|have\\s+been\\s+|were\\s+)?blocked",
    "(?:ad|script)[\\s-]blocking",
    "werbeblocker", "werbung\\s+blockier",
    "bloqueurs?\\s+de\\s+pub", "bloqueurs?\\s+publicitaire",
    "bloqueador(?:es)?\\s+de\\s+(?:anuncios|publicidad|an[u\\u00fa]ncios)",
    "blocco\\s+(?:degli\\s+)?annunci", "blocca[\\s-]?pubblicit",
    "advertentieblokker", "reklamblock", "reklam\\s+engelleyici",
    "blokowani[ea]\\s+reklam",
    "\\u0431\\u043b\\u043e\\u043a\\u0438\\u0440\\u043e\\u0432\\u0449\\u0438\\u043a\\S*\\s+\\u0440\\u0435\\u043a\\u043b\\u0430\\u043c",
    "\\u5e83\\u544a\\u30d6\\u30ed\\u30c3\\u30af", "\\uad11\\uace0\\s?\\ucc28\\ub2e8",
    "\\u5e7f\\u544a\\u62e6\\u622a", "\\u5ee3\\u544a\\u6514\\u622a", "\\u5e7f\\u544a\\u5c4f\\u853d",
  ].join("|"), "i");
  // Part 2: the text asks for something, or says that a blocker was found.
  const ASK_RE = new RegExp([
    "disabl", "turn(?:ing)?\\s+(?:it\\s+|them\\s+)?off", "switch(?:ing)?\\s+(?:it\\s+)?off", "paus(?:e|ing)", "deactivat",
    "white[\\s-]?list", "allow[\\s-]?list", "allow(?:ing)?\\s+ads", "unblock", "detect", "you(?:'|\\u2019|\\s+a)re\\s+using",
    "looks\\s+like", "seems\\s+(?:like|that)", "appear(?:s)?\\s+to\\s+be", "interfering", "support\\s+(?:us|our)", "continue\\s+without",
    "adjust(?:ing)?\\s+your", "make\\s+an\\s+exception", "add\\s+(?:us|an\\s+exception)", "please\\s+(?:consider|allow|help)",
    "deaktivier", "ausschalt", "abschalt", "erkannt", "ausnahme", "pausier",
    "d[\\u00e9e]sactiv", "d[\\u00e9e]tect", "autoris",
    "des[ah]bilit", "desactiv", "desativ", "disattiv", "rilevat", "permett", "consenti",
    "uitschakel", "uitzetten", "gedetecteerd", "wy[\\u0142l][\\u0105a]cz",
    "\\u043e\\u0442\\u043a\\u043b\\u044e\\u0447", "\\u043e\\u0431\\u043d\\u0430\\u0440\\u0443\\u0436",
    "kapat", "devre\\s+d[\\u0131i][\\u015fs][\\u0131i]",
    "\\u7121\\u52b9", "\\u89e3\\u9664", "\\u30aa\\u30d5", "\\ud574\\uc81c", "\\ube44\\ud65c\\uc131", "\\u5173\\u95ed", "\\u505c\\u7528", "\\u7981\\u7528", "\\u95dc\\u9589",
  ].join("|"), "i");

  // True for the text of a wall: short, names an ad blocker, and asks.
  function isWallText(text) {
    const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
    if (t.length < MIN_TEXT || t.length > MAX_TEXT) return false;
    return TERM_RE.test(t) && ASK_RE.test(t);
  }

  const COVER_CONTENT = "video,audio,iframe,img,picture,canvas,svg,object,embed,input,select,textarea,button,a[href]";
  const COVER_CONTENT_TAGS = { video: 1, audio: 1, iframe: 1, img: 1, picture: 1, canvas: 1, svg: 1, object: 1, embed: 1, input: 1, select: 1, textarea: 1, button: 1, a: 1 };
  const SKIP_TEXT_TAGS = { script: 1, style: 1, noscript: 1, template: 1, textarea: 1, title: 1, option: 1 };

  // env: { window, document, shadowRoot(el) }. All DOM work goes through it,
  // so a test can pass a small model of a page.
  function makeGuard(env) {
    const W = env.window;
    const D = env.document;
    const shadowOf = env.shadowRoot || ((el) => el.shadowRoot || null);
    const styleOf = (el) => {
      try {
        return W.getComputedStyle(el);
      } catch {
        return null;
      }
    };
    const tagOf = (el) => String((el && el.localName) || "").toLowerCase();
    const isRoot = (el) => !el || el === D.documentElement || el === D.body;
    const parentOf = (el) => {
      if (el.parentElement) return el.parentElement;
      try {
        const r = el.getRootNode && el.getRootNode();
        return r && r.host ? r.host : null;
      } catch {
        return null;
      }
    };

    // The text of an element, also in shadow trees, cut at `max` + 1
    // characters (a longer text is never a wall, so the rest is not read).
    function textOf(el, max) {
      let out = "";
      const walk = (node) => {
        if (out.length > max) return;
        for (let c = node.firstChild; c && out.length <= max; c = c.nextSibling) {
          if (c.nodeType === 3) out += c.nodeValue + " ";
          else if (c.nodeType === 1 && !SKIP_TEXT_TAGS[tagOf(c)]) {
            walk(c);
            const s = shadowOf(c);
            if (s) walk(s);
          }
        }
      };
      const own = shadowOf(el);
      if (own) walk(own);
      walk(el);
      return out.replace(/\s+/g, " ").trim();
    }

    function viewport() {
      const de = D.documentElement;
      return { w: W.innerWidth || (de && de.clientWidth) || 0, h: W.innerHeight || (de && de.clientHeight) || 0 };
    }

    // The part of the window that the box of `el` covers, 0 to 1.
    function coverOf(el) {
      const v = viewport();
      if (!v.w || !v.h) return 0;
      let r;
      try {
        r = el.getBoundingClientRect();
      } catch {
        return 0;
      }
      const w = Math.min(r.right, v.w) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, v.h) - Math.max(r.top, 0);
      if (w <= 0 || h <= 0) return 0;
      return (w * h) / (v.w * v.h);
    }

    function shown(el) {
      const cs = styleOf(el);
      if (!cs || cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) return false;
      return coverOf(el) > 0;
    }

    // A box that lies over the page: a modal dialog or a popover, or a fixed
    // box, or an absolute or sticky box with a z-index.
    function isLayer(el) {
      if (isRoot(el)) return false;
      const tag = tagOf(el);
      if (tag === "dialog") return true;
      const cs = styleOf(el);
      if (!cs) return false;
      if (cs.position === "fixed") return true;
      const z = Number(cs.zIndex);
      return (cs.position === "absolute" || cs.position === "sticky") && z >= 10;
    }

    function scrollLocked() {
      for (const el of [D.documentElement, D.body]) {
        if (!el) continue;
        const cs = styleOf(el);
        if (!cs) continue;
        if (cs.overflowY === "hidden" || cs.overflowY === "clip") return true;
        if (el === D.body && cs.position === "fixed") return true;
      }
      return false;
    }

    // A box that holds a part of the page itself is a page shell, never a
    // wall, however short its text is.
    function holdsPage(el) {
      try {
        return !!el.querySelector(PAGE_PARTS);
      } catch {
        return true;
      }
    }

    function passes(el) {
      const text = textOf(el, MAX_TEXT);
      return text.length <= MAX_TEXT && isWallText(text) && !holdsPage(el) ? text.length : 0;
    }

    // The innermost layer in `el` (or `el`) that passes the wall test: the
    // wall itself, when `el` is a box around it.
    function coreOf(el) {
      let core = el;
      let all = [];
      try {
        all = el.querySelectorAll("*");
      } catch {
        all = [];
      }
      for (let i = 0; i < all.length && i < 400; i++) {
        const d = all[i];
        if (isLayer(d) && core.contains(d) && passes(d)) core = d;
      }
      return core;
    }

    // The wall that `el` is a part of, or null. From `el` up to the page
    // root, the first layer that passes the wall test is taken down to its
    // core (coreOf). From the core up, the outermost layer whose text is not
    // much longer than the core's text is the wall: a wall keeps its own
    // cover and frame, but a box around a wall with more text is never taken.
    function wallAbove(el) {
      let first = null;
      for (let a = el, depth = 0; a && !isRoot(a) && depth < 60; a = parentOf(a), depth++) {
        if (!isLayer(a)) continue;
        if (textOf(a, MAX_TEXT).length > MAX_TEXT) return null; // every outer box is longer still
        if (passes(a)) {
          first = a;
          break;
        }
      }
      if (!first) return null;
      const core = coreOf(first);
      const coreLen = passes(core);
      if (!coreLen) return null;
      let best = core;
      for (let a = parentOf(core), depth = 0; a && !isRoot(a) && depth < 60; a = parentOf(a), depth++) {
        if (!isLayer(a)) continue;
        const len = passes(a);
        if (!len || len > coreLen + WALL_FRAME_TEXT) break;
        best = a;
      }
      return best;
    }

    function probePoints() {
      const v = viewport();
      return [[0.5, 0.5], [0.5, 0.3], [0.5, 0.7], [0.3, 0.5], [0.7, 0.5]].map((p) => [v.w * p[0], v.h * p[1]]);
    }

    // The walls that show now.
    function findWalls() {
      const found = [];
      const add = (el) => {
        if (!el || found.includes(el)) return;
        for (const f of found) if (f.contains && f.contains(el)) return;
        if (!shown(el)) return;
        if (tagOf(el) !== "dialog" && coverOf(el) < MIN_AREA && !scrollLocked()) return;
        found.push(el);
      };
      try {
        for (const d of D.querySelectorAll("dialog[open]")) add(wallAbove(d));
      } catch {
        // no dialogs
      }
      if (typeof D.elementsFromPoint === "function") {
        for (const [x, y] of probePoints()) {
          let stack = [];
          try {
            stack = D.elementsFromPoint(x, y) || [];
          } catch {
            stack = [];
          }
          for (let i = 0; i < stack.length && i < 6; i++) add(wallAbove(stack[i]));
        }
      }
      return found;
    }

    // Inline style changes, with the old value of each for the way back.
    const edits = [];
    function setStyle(el, prop, value) {
      try {
        const st = el.style;
        if (!st || typeof st.setProperty !== "function") return false;
        if (st.getPropertyValue(prop) === value && st.getPropertyPriority(prop) === "important") return false;
        edits.push({ el, prop, value: st.getPropertyValue(prop), priority: st.getPropertyPriority(prop) });
        st.setProperty(prop, value, "important");
        return true;
      } catch {
        return false;
      }
    }

    function undoAll() {
      while (edits.length) {
        const c = edits.pop();
        try {
          if (c.value) c.el.style.setProperty(c.prop, c.value, c.priority || "");
          else c.el.style.removeProperty(c.prop);
        } catch {
          // the element is gone
        }
      }
    }

    function hideWall(el) {
      setStyle(el, "display", "none");
      // A modal <dialog> makes the rest of the page inert while it is open.
      for (let a = el; a && !isRoot(a); a = parentOf(a)) {
        if (tagOf(a) !== "dialog") continue;
        try {
          if (a.open && typeof a.close === "function") a.close();
        } catch {
          // stays hidden
        }
      }
    }

    // After a wall is gone: an empty box that still covers the window.
    function hideCovers() {
      if (typeof D.elementFromPoint !== "function") return 0;
      const v = viewport();
      let n = 0;
      for (let round = 0; round < 3; round++) {
        let top = null;
        try {
          top = D.elementFromPoint(v.w / 2, v.h / 2);
        } catch {
          top = null;
        }
        let cover = null;
        for (let a = top, depth = 0; a && !isRoot(a) && depth < 60; a = parentOf(a), depth++) {
          if (isLayer(a) && coverOf(a) >= COVER_AREA) cover = a;
        }
        if (!cover) break;
        if (textOf(cover, COVER_MAX_TEXT).length > COVER_MAX_TEXT) break;
        // A box with a picture, a player, a frame or a control is not an
        // empty cover.
        let content = COVER_CONTENT_TAGS[tagOf(cover)] ? cover : null;
        try {
          content = content || cover.querySelector(COVER_CONTENT);
        } catch {
          content = cover;
        }
        if (content) break;
        if (!setStyle(cover, "display", "none")) break;
        n++;
      }
      return n;
    }

    function unlockScroll() {
      let n = 0;
      for (const el of [D.documentElement, D.body]) {
        if (!el) continue;
        const cs = styleOf(el);
        if (!cs) continue;
        if (cs.overflowY === "hidden" || cs.overflowY === "clip") n += setStyle(el, "overflow-y", "visible") ? 1 : 0;
        if (el === D.body && cs.position === "fixed") n += setStyle(el, "position", "static") ? 1 : 0;
        if (el === D.body && cs.pointerEvents === "none") n += setStyle(el, "pointer-events", "auto") ? 1 : 0;
      }
      return n;
    }

    // A blur on the page content: <body> up to depth 5 (capped at 600 elements),
    // and the usual article containers. Clears filter and backdrop-filter blur.
    function clearBlur() {
      const seen = [];
      const seenSet = new Set();
      const MAX_SEEN = 600;
      const MAX_DEPTH = 5;
      const add = (el) => {
        if (el && seen.length < MAX_SEEN && !seenSet.has(el)) {
          seenSet.add(el);
          seen.push(el);
          return true;
        }
        return false;
      };
      add(D.body);
      try {
        if (D.body) {
          const queue = [[D.body, 0]];
          for (let q = 0; q < queue.length && seen.length < MAX_SEEN; q++) {
            const [node, depth] = queue[q];
            if (depth >= MAX_DEPTH) continue;
            const kids = node.children || [];
            for (let i = 0; i < kids.length && i < 60 && seen.length < MAX_SEEN; i++) {
              if (add(kids[i]) && depth + 1 < MAX_DEPTH) queue.push([kids[i], depth + 1]);
            }
          }
        }
        for (const el of D.querySelectorAll("main,article,[role=main],#content,#main")) add(el);
      } catch {
        // what was found is enough
      }
      let n = 0;
      for (const el of seen) {
        const cs = styleOf(el);
        if (!cs) continue;
        if (typeof cs.filter === "string" && cs.filter.includes("blur(")) n += setStyle(el, "filter", "none") ? 1 : 0;
        if (typeof cs.backdropFilter === "string" && cs.backdropFilter.includes("blur(")) n += setStyle(el, "backdrop-filter", "none") ? 1 : 0;
      }
      return n;
    }

    // The box over the page that holds `frame`: the outermost layer above it
    // with next to no text of its own (a close button, a logo line).
    function frameLayer(frame) {
      let best = null;
      for (let a = parentOf(frame), depth = 0; a && !isRoot(a) && depth < 60; a = parentOf(a), depth++) {
        if (!isLayer(a)) continue;
        if (textOf(a, FRAME_BOX_MAX_TEXT).length > FRAME_BOX_MAX_TEXT) break;
        best = a;
      }
      return best;
    }

    let walls = 0;
    // A child frame said that its whole text is a wall. Returns true when
    // the box of that frame was hidden.
    function frameWall(frame) {
      if (walls >= MAX_WALLS || !frame) return false;
      const layer = frameLayer(frame);
      if (!layer || !shown(layer)) return false;
      if (coverOf(layer) < MIN_AREA && !scrollLocked()) return false;
      hideWall(layer);
      walls++;
      hideCovers();
      unlockScroll();
      clearBlur();
      return true;
    }

    // One pass. Returns the number of walls it hid.
    function sweep() {
      if (walls >= MAX_WALLS) return 0;
      let hid = 0;
      for (const el of findWalls()) {
        if (walls >= MAX_WALLS) break;
        hideWall(el);
        walls++;
        hid++;
      }
      // A page can lock the scroll or blur the content a moment after it
      // shows the wall, so these run on each pass once a wall was hidden.
      if (walls > 0) {
        if (hid) hideCovers();
        unlockScroll();
        clearBlur();
      }
      return hid;
    }

    return { textOf, coverOf, isLayer, wallAbove, findWalls, hideWall, hideCovers, unlockScroll, clearBlur, scrollLocked, frameLayer, frameWall, sweep, undoAll, edits, count: () => walls, done: () => walls >= MAX_WALLS };
  }

  target.MAX_TEXT = MAX_TEXT;
  target.MAX_WALLS = MAX_WALLS;
  target.MIN_SCAN_GAP_MS = MIN_SCAN_GAP_MS;
  target.FRAME_MESSAGE = FRAME_MESSAGE;
  target.isWallText = isWallText;
  target.makeGuard = makeGuard;
}

function startAdblockWalls() {
  const F = typeof globalThis !== "undefined" ? globalThis.GeckoFeatures : null;
  if (!F || typeof chrome === "undefined" || !chrome.storage || !chrome.storage.local) return;
  let top = false;
  try {
    if (F.isStreamHost(location.hostname)) return;
    top = window.top === window;
    if (!top && window.parent !== window.top) return;
  } catch {
    return;
  }
  const api = {};
  installAdblockWalls(api);
  const guard = api.makeGuard({
    window,
    document,
  });
  if (!top) return reportFrameWall(api, guard, F);

  let on = false;
  let last = 0;
  let pending = false;
  let observer = null;
  const timers = [];

  // A direct child frame whose whole text is a wall (reportFrameWall).
  function onFrameMessage(event) {
    try {
      if (!on || guard.done()) return;
      const d = event && event.data;
      if (!d || typeof d !== "object" || d[api.FRAME_MESSAGE] !== 1 || !event.source) return;
      for (const frame of document.querySelectorAll("iframe")) {
        if (frame.contentWindow !== event.source) continue;
        guard.frameWall(frame);
        break;
      }
      if (guard.done()) stop();
    } catch {
      // fail open
    }
  }

  function stop() {
    try {
      if (observer) observer.disconnect();
    } catch {
      // already off
    }
    observer = null;
    started = false;
    while (timers.length) clearTimeout(timers.pop());
    document.removeEventListener("scroll", schedule, true);
    document.removeEventListener("visibilitychange", schedule, true);
    window.removeEventListener("message", onFrameMessage, true);
  }

  function run() {
    pending = false;
    if (!on || !document.body || document.visibilityState === "hidden") return;
    last = Date.now();
    try {
      guard.sweep();
    } catch {
      // fail open: the page stays as it is
    }
    if (guard.done()) stop();
  }

  // The gap between two passes grows with the age of the page: a wall comes
  // in the first seconds as a rule, and a busy page changes all the time.
  const born = Date.now();
  function gap() {
    const age = Date.now() - born;
    return age < 20000 ? api.MIN_SCAN_GAP_MS : age < 120000 ? 2500 : 6000;
  }

  function schedule() {
    if (!on || pending) return;
    pending = true;
    const wait = Math.max(0, gap() - (Date.now() - last));
    setTimeout(run, wait);
  }

  let started = false;
  function start() {
    if (started || guard.done()) return;
    started = true;
    if (typeof MutationObserver === "function") {
      observer = new MutationObserver(schedule);
      // New boxes anywhere, a <dialog> that opens, and a class or style
      // change on <html> or <body> (the usual place of a scroll lock).
      observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
      const watchRoot = () => {
        for (const el of [document.documentElement, document.body]) {
          if (el && observer) observer.observe(el, { attributes: true, attributeFilter: ["class", "style"] });
        }
      };
      watchRoot();
      document.addEventListener("DOMContentLoaded", watchRoot, { once: true });
    }
    document.addEventListener("scroll", schedule, { capture: true, passive: true });
    document.addEventListener("visibilitychange", schedule, true);
    window.addEventListener("message", onFrameMessage, true);
    for (const ms of [1500, 4000, 8000, 15000, 30000, 60000]) timers.push(setTimeout(schedule, ms));
    schedule();
  }

  const read = () => {
    try {
      chrome.storage.local.get(["settings", "siteOverrides"], (s) => {
        void chrome.runtime.lastError;
        try {
          const next = F.resolve(s && s.settings, s && s.siteOverrides, location.hostname).adblockWalls === true;
          if (next === on) return;
          on = next;
          if (on) start();
          else {
            stop();
            guard.undoAll();
          }
        } catch {
          // stays as it is
        }
      });
    } catch {
      // stays off
    }
  };
  read();
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes && (changes.settings || changes.siteOverrides)) read();
    });
  } catch {
    // no live updates
  }
}

// In a direct child frame: when the whole text of the frame is a wall text,
// tell the top frame, one time. The switch is the top frame's, and this frame
// reads it too: while the feature is off for the top site (master switch,
// the feature's switch, "Allow this site"), or the top site is not known, the
// frame looks at nothing and sends nothing. Until 0.3.28 it sent the message
// in every case, so a page could find the extension with a frame of its own,
// also on an allowed site. Fail closed: no answer from storage, no message.
function reportFrameWall(api, guard, F) {
  let topHost = "";
  try {
    const list = location.ancestorOrigins;
    const o = list && list.length ? String(list[list.length - 1]) : "";
    if (/^https?:\/\//.test(o)) topHost = new URL(o).hostname.toLowerCase();
  } catch {
    topHost = "";
  }
  if (!topHost) return;
  try {
    chrome.storage.local.get(["settings", "siteOverrides"], (s) => {
      void chrome.runtime.lastError;
      try {
        if (F.resolve(s && s.settings, s && s.siteOverrides, topHost).adblockWalls === true) watchFrameWall(api, guard);
      } catch {
        // stays silent
      }
    });
  } catch {
    // stays silent
  }
}

function watchFrameWall(api, guard) {
  let sent = false;
  let tries = 0;
  const check = () => {
    if (sent || !document.body) return;
    try {
      if (!api.isWallText(guard.textOf(document.body, api.MAX_TEXT))) return;
      sent = true;
      window.parent.postMessage({ [api.FRAME_MESSAGE]: 1 }, "*");
    } catch {
      // the top frame gets no message
    }
  };
  // A message frame fills in after its load, so look a few times.
  const again = () => {
    check();
    if (!sent && ++tries < 6) setTimeout(again, 1500 * tries);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", again, { once: true });
  else again();
}

if (typeof document !== "undefined" && typeof location !== "undefined") {
  startAdblockWalls();
}
