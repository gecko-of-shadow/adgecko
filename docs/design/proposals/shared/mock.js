// Plays the popup's states for the mockups. Nothing here blocks anything.
// Address: popup.html#state=allowed&theme=contrast
// index.html talks to the page through messages, so it also works from a file.
window.Mock = (function () {
  const START = {
    site: "news.example",
    enabled: true,
    page: "site", // "site" or "none" (a page Adgecko cannot work on)
    welcomed: true,
    level: "full", // "full", "light" (extra filters off) or "off" (allowed)
    ask: null, // the open question: "light" or "lists"
    after: null, // the answer was No: "light" or "lists"
    popups: "none", // "blocked" or "allowed"
    copied: false, // a copied command was blocked
    builtIn: false, // YouTube, Twitch: ad blocking goes on although the site is allowed
    fixable: true, // Kick has no extra filters, so there is nothing to fix
    ads: true, // false where only known bad sites are blocked (YouTube Studio)
    lists: true, // the ad lists are on in settings
    reload: false, // a change waits for a page reload
    more: false,
  };
  const STATES = {
    "first-open": { welcomed: false },
    protected: {},
    "fix-asked": { level: "light", ask: "light", reload: true },
    "fix-second": { level: "off", ask: "lists", reload: true },
    "fix-failed": { after: "lists" },
    fixed: { level: "light" },
    "light-now": { level: "light", reload: true }, // direction 3: just picked
    "allowed-now": { level: "off", reload: true },
    allowed: { level: "off" },
    "popup-blocked": { popups: "blocked" },
    "copy-blocked": { copied: true },
    off: { enabled: false },
    "no-page": { page: "none" },
    "show-more": { more: true },
    "video-allowed": { site: "www.youtube.com", level: "off", builtIn: true },
    kick: { site: "kick.com", fixable: false },
    "bad-only": { site: "studio.youtube.com", ads: false },
    "lists-off": { lists: false },
    "long-name": { site: "customer-login.region-west-1.shop-and-news-network.example" },
  };
  const address = new URLSearchParams(location.hash.slice(1));
  let state = null;
  let paint = null;

  function theme(name) {
    const root = document.documentElement;
    if (name === "purple" || name === "contrast") root.dataset.theme = name;
    else delete root.dataset.theme;
  }

  function tell(message) {
    if (window.parent !== window) window.parent.postMessage(Object.assign({ from: "adgecko-mock" }, message), "*");
  }

  // Are ads blocked on the open page? The gecko is lit only then.
  function blocks(s) {
    if (!s.enabled || s.page !== "site" || !s.ads) return false;
    return s.level === "off" ? s.builtIn : s.lists;
  }

  // The toolbar icon: grey where ads are not blocked, a dot for a page guard.
  function icon(s) {
    if (s.page === "site" && !blocks(s)) return "off";
    return s.popups === "blocked" || s.copied ? "dot" : "on";
  }

  function refresh() {
    if (paint) paint(state);
    tell({ type: "size", height: Math.ceil(document.documentElement.getBoundingClientRect().height), icon: state && icon(state) });
  }

  // What each button does to the state. Same steps as the real popup.
  const ACTIONS = {
    welcome: (s) => { s.welcomed = true; },
    fix: (s) => { Object.assign(s, { level: "light", ask: "light", after: null, reload: true }); },
    lists: (s) => { Object.assign(s, { level: "off", ask: "lists", after: null, reload: true }); },
    yes: (s) => { Object.assign(s, { ask: null, reload: false }); },
    no: (s) => { Object.assign(s, { after: s.ask, level: "full", ask: null, reload: false }); },
    undo: (s) => { Object.assign(s, { level: "full", reload: true }); },
    allow: (s) => { Object.assign(s, { level: "off", ask: null, after: null, reload: true }); },
    block: (s) => { Object.assign(s, { level: "full", ask: null, after: null, reload: true }); },
    level: (s, value) => { s.reload = s.reload || s.level !== value; s.level = value; },
    reload: (s) => { Object.assign(s, { reload: false, popups: s.popups === "blocked" ? "none" : s.popups, copied: false }); },
    popups: (s) => { s.popups = s.popups === "allowed" ? "none" : "allowed"; },
    on: (s) => { Object.assign(s, { enabled: true, lists: true }); },
    more: (s) => { s.more = !s.more; },
  };

  // A button that goes away hands the keyboard focus to the next control.
  function act(name, value) {
    const old = document.activeElement;
    ACTIONS[name](state, value);
    refresh();
    if (!old || old === document.body || old.getClientRects().length) return;
    const left = [...document.querySelectorAll("button, summary")].filter((b) => b.getClientRects().length);
    const next = left.find((b) => old.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) || left[left.length - 1];
    if (next) next.focus();
  }

  function open(surface) {
    if (window.parent !== window) tell({ type: "open", surface });
    else location.href = surface + ".html" + (document.documentElement.dataset.theme ? "#theme=" + document.documentElement.dataset.theme : "");
  }

  function start(painter) {
    paint = painter;
    state = Object.assign({}, START, STATES[address.get("state")] || {});
    refresh();
  }

  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.to !== "adgecko-mock") return;
    if (m.theme) theme(m.theme);
    if (m.state && paint) state = Object.assign({}, START, STATES[m.state] || {});
    refresh();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act], [data-open]");
    if (!b) return;
    if (b.dataset.open) open(b.dataset.open);
    else act(b.dataset.act, b.dataset.value);
  });
  // A fold inside a mockup changes its height.
  document.addEventListener("toggle", (e) => {
    if (state && e.target.id === "more") state.more = e.target.open;
    refresh();
  }, true);

  theme(address.get("theme"));
  const $ = (id) => document.getElementById(id);
  return {
    $, start, act, open, theme, refresh, tell, blocks,
    states: Object.keys(STATES),
    show(id, on) { $(id).hidden = !on; },
    text(id, value) { if ($(id).textContent !== value) $(id).textContent = value; },
    // A site name may break after a dot before it breaks inside a word.
    name(id, value) {
      const parts = value.split(".");
      $(id).replaceChildren(...parts.flatMap((p, i) => (i < parts.length - 1 ? [p + ".", document.createElement("wbr")] : [p])));
      $(id).classList.toggle("long", value.length > 22);
    },
    // The mark in front of the status line: "ok", "stop" or none.
    mark(id, kind) {
      const slot = $(id);
      slot.hidden = !kind;
      for (const svg of slot.children) svg.toggleAttribute("hidden", svg.dataset.mark !== kind);
    },
  };
})();
