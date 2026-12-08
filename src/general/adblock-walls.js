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
// Switch: feature "adblockWalls" (src/settings/features.js), read from
// storage. Off until storage says on. "Allow this site" turns it off.
// A wall inside a frame: some sites show the wall as a frame in a box over
// the page (a message service). The top frame cannot read that text. So in a
// direct child frame the script only reads the frame's own text, and when the
// whole frame is a wall text it posts one message ({ "gk-w1": 1 }) to the top
// frame. The top frame then hides the box that holds that frame, by the same
// rules. A page can post this message itself; it then hides a box of its own
// page, nothing else. A frame deeper than one level is not read.
// Limits: at most MAX_WALLS walls for each page load. A wall that is part of
// the article text (not a box over the page) is not touched.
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

    // From `el` up to the page root: the layers that pass the wall text test.
    // Returns the outermost one whose text is not much longer than the text
    // of the innermost one (so a wall keeps its own cover and frame, but a
    // page shell around a wall is never taken). null when there is none.
    function wallAbove(el) {
      let inner = null;
      let innerLen = 0;
      let best = null;
      for (let a = el, depth = 0; a && !isRoot(a) && depth < 60; a = parentOf(a), depth++) {
        if (!isLayer(a)) continue;
        const text = textOf(a, MAX_TEXT);
        if (text.length > MAX_TEXT) break; // every outer box is longer still
        if (!isWallText(text)) continue;
        if (!inner) {
          inner = a;
          innerLen = text.length;
          best = a;
        } else if (text.length <= innerLen + 300) best = a;
        else break;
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
    const changes = [];
    function setStyle(el, prop, value) {
      try {
        const st = el.style;
        if (!st || typeof st.setProperty !== "function") return false;
        if (st.getPropertyValue(prop) === value && st.getPropertyPriority(prop) === "important") return false;
        changes.push({ el, prop, value: st.getPropertyValue(prop), priority: st.getPropertyPriority(prop) });
        st.setProperty(prop, value, "important");
        return true;
      } catch {
        return false;
      }
    }

    function undoAll() {
      while (changes.length) {
        const c = changes.pop();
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

    // A blur on the page content: <body>, its children and their children,
    // and the usual article containers.
    function clearBlur() {
      const seen = [];
      const add = (el) => {
        if (el && seen.length < 400 && !seen.includes(el)) seen.push(el);
      };
      add(D.body);
      try {
        const kids = D.body ? D.body.children : [];
        for (let i = 0; i < kids.length; i++) {
          add(kids[i]);
          const g = kids[i].children || [];
          for (let j = 0; j < g.length && j < 40; j++) add(g[j]);
        }
        for (const el of D.querySelectorAll("main,article,[role=main],#content,#main")) add(el);
      } catch {
        // what was found is enough
      }
      let n = 0;
      for (const el of seen) {
        const cs = styleOf(el);
        if (cs && typeof cs.filter === "string" && cs.filter.includes("blur(")) n += setStyle(el, "filter", "none") ? 1 : 0;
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

    return { textOf, coverOf, isLayer, wallAbove, findWalls, hideWall, hideCovers, unlockScroll, clearBlur, scrollLocked, frameLayer, frameWall, sweep, undoAll, changes, count: () => walls, done: () => walls >= MAX_WALLS };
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
    shadowRoot: (el) => {
      try {
        if (chrome.dom && typeof chrome.dom.openOrClosedShadowRoot === "function") return chrome.dom.openOrClosedShadowRoot(el);
      } catch {
        // an element with no shadow root
      }
      return el.shadowRoot || null;
    },
  });
  if (!top) return reportFrameWall(api, guard);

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
    window.removeEventListener("message", onFrameMessage, true);
  }

  function run() {
    pending = false;
    if (!on || !document.body) return;
    last = Date.now();
    try {
      guard.sweep();
    } catch {
      // fail open: the page stays as it is
    }
    if (guard.done()) stop();
  }

  function schedule() {
    if (!on || pending) return;
    pending = true;
    const wait = Math.max(0, api.MIN_SCAN_GAP_MS - (Date.now() - last));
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
// tell the top frame, one time. The switch is the top frame's: it ignores the
// message while the feature is off for its site.
function reportFrameWall(api, guard) {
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
