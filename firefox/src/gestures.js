// Firefox build only: the click reporter for the pop-up blocker of the
// background page (firefox/src/popups.js). A content script: document_start,
// every frame of an ordinary site, never on the stream sites
// (firefox/manifest.overlay.json).
//
// The background page sees a new tab and its first request, but not what the
// person clicked before. This file tells it, for each real click and key
// press (isTrusted; a script cannot make one):
//   kind   "plain"   a left click, no key held, on page content
//          "link"    on a link (any button, any key)
//          "control" on a button or its like (the list of the page guard,
//                    src/guards/popups.js)
//          "other"   a middle or right click, a click with a key held, or a
//                    key press, not on a link
//   links  the host names of the clicked link, also the host that a page
//          script puts there between press and click. Host names only: no
//          path, no query.
// Nothing else leaves the page: no text, no address, no position. The
// background page keeps the report in memory for a few seconds and stores
// nothing. Equal reports in a row are sent once a second (once in four
// seconds for key presses), so typing does not send a message per key.
//
// The listeners are on the window in the capture phase and run before the
// page's own, so a page that stops the event cannot hide the click. They
// change nothing in the page and never stop an event.
// Tests: test/firefox-gestures.test.js. In a real Firefox:
// scripts/firefox-smoke.mjs --popups.
(function () {
  const api = typeof browser !== "undefined" && browser ? browser : typeof chrome !== "undefined" && chrome ? chrome : null;
  if (!api || !api.runtime || typeof api.runtime.sendMessage !== "function") return;
  if (typeof window === "undefined" || !window || typeof window.addEventListener !== "function") return;

  const MAX_LINKS = 4;
  const MAX_STEPS = 500; // elements above the click that are looked at
  const GESTURE_MS = 1000; // press and click of one click are this close
  const REPEAT_MS = 1000; // an equal report again after this time
  const REPEAT_KEY_MS = 4000;
  const CONTROL_TAGS = ["button", "summary", "select", "label"];
  const CONTROL_INPUTS = ["button", "submit", "image"];
  const CONTROL_ROLES = ["button", "link"];

  let gesture = null; // { at, linked, links } of the click that is going on
  let sent = null; // { at, key } of the last report

  const attr = (node, name) => {
    try {
      const v = typeof node.getAttribute === "function" ? node.getAttribute(name) : null;
      return typeof v === "string" ? v.trim().toLowerCase() : "";
    } catch {
      return "";
    }
  };

  // The address of a link element as text, "" when it has none.
  function hrefOf(node) {
    try {
      let h = node.href;
      if (h && typeof h === "object") h = h.baseVal; // a link in an SVG picture
      return typeof h === "string" ? h : "";
    } catch {
      return "";
    }
  }
  function hostOf(href) {
    try {
      const u = new URL(href, document.baseURI);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      let h = u.hostname.toLowerCase();
      while (h.endsWith(".")) h = h.slice(0, -1);
      return h;
    } catch {
      return "";
    }
  }

  // The elements from the clicked one up to the document, through shadow trees.
  function pathOf(e) {
    try {
      const p = typeof e.composedPath === "function" ? e.composedPath() : null;
      if (p && p.length) return p;
    } catch {
      // fall through to the target
    }
    const out = [];
    try {
      for (let n = e.target; n && out.length < MAX_STEPS; n = n.parentNode) out.push(n);
    } catch {
      // what there is
    }
    return out;
  }

  // -> { linked, control, links } or null when the event names no element.
  function look(e) {
    const path = pathOf(e);
    let seen = 0;
    let linked = false;
    let control = false;
    const links = [];
    for (let i = 0; i < path.length && seen < MAX_STEPS; i++) {
      const n = path[i];
      if (!n || n.nodeType !== 1) continue;
      seen++;
      const name = typeof n.localName === "string" ? n.localName : "";
      if (name === "a" || name === "area") {
        const href = hrefOf(n);
        if (href) {
          linked = true;
          const h = hostOf(href);
          if (h && !links.includes(h) && links.length < MAX_LINKS) links.push(h);
        }
        continue;
      }
      if (CONTROL_TAGS.includes(name) || (name === "input" && CONTROL_INPUTS.includes(attr(n, "type"))) || CONTROL_ROLES.includes(attr(n, "role"))) control = true;
    }
    return seen ? { linked, control, links } : null;
  }

  function report(kind, links, isKey) {
    const now = Date.now();
    const key = kind + " " + links.join(",");
    if (sent && sent.key === key && now - sent.at < (isKey ? REPEAT_KEY_MS : REPEAT_MS)) return;
    sent = { at: now, key };
    try {
      const p = api.runtime.sendMessage({ source: "adgecko-fx", type: "gesture", kind, links });
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch {
      // The add-on was updated or switched off: the page goes on as it is.
    }
  }

  function onEvent(e) {
    try {
      if (!e || e.isTrusted !== true) return;
      const seen = look(e);
      if (!seen) return;
      const now = Date.now();
      const isKey = e.type === "keydown";
      // Press and click of one click are one gesture: its link hosts add up
      // (a page script can put another address into the link in between).
      const same = gesture && !isKey && e.type !== "pointerdown" && now - gesture.at < GESTURE_MS;
      if (!same) gesture = { at: now, linked: false, links: [] };
      if (seen.linked) gesture.linked = true;
      for (const h of seen.links) if (!gesture.links.includes(h) && gesture.links.length < MAX_LINKS) gesture.links.push(h);
      const primary = !isKey && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.type !== "contextmenu" && e.type !== "auxclick";
      const kind = gesture.linked ? "link" : !primary ? "other" : seen.control ? "control" : "plain";
      report(kind, gesture.links.slice(), isKey);
    } catch {
      // No report: the background page then closes nothing for this click.
    }
  }

  for (const type of ["pointerdown", "mousedown", "click", "auxclick", "contextmenu", "keydown"]) {
    try {
      window.addEventListener(type, onEvent, true);
    } catch {
      // no report for this event
    }
  }
})();
