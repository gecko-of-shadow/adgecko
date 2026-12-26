// Firefox pop-up blocker of the background page. Loaded after
// firefox/src/scripts.js (firefox/manifest.overlay.json gives the order).
//
// Why Firefox has this and Chrome has not: the page guard
// (src/guards/popups.js) wraps window.open in the page. It cannot see a
// pop-up that a script opens with a made link, a form or the window.open of a
// fresh frame, and it cannot close a tab. In Firefox the background page sees
// every new tab and its first request, and may answer that request. Measured
// in Firefox 162 on the owner's PC (2026-12-09, docs/firefox.md section 11):
// a tab that a page opens is reported by tabs.onCreated, and its first
// request names the page as originUrl. A page block of the lists stopped the
// page, and the empty tab stayed open.
//
// Which tab is judged: a tab that is new (pendingMs), with the first request
// of that tab (and the redirects of that request), when a web page asked for
// it (originUrl is a web page). Never a tab that shows a page, never an
// address that somebody typed, never a tab of another add-on.
//
// The rules, the first that matches:
//   1. The lists block the page: the request is stopped already
//      (firefox/src/platform.js). Here the empty tab is closed.
//   2. The last click in the opening tab was a plain left click on page
//      content (not a link, not a button), and the new tab goes to another
//      site: stopped and closed. The same rule as the page guard, for every
//      way of opening a tab.
//   3. There was a click, the click was not on a link that goes to that host,
//      and the lists block every request to the site, also the site's own
//      (an ad host: its pages cannot work with Adgecko on anyway): stopped
//      and closed. A host that the lists block as a third party only (a
//      redirector with a site of its own) is not such a site.
//   4. The address, at any step of the redirects of that request, belongs to the
//      ad network Clickadu or carries its name (isAdAddress in
//      src/settings/features.js), and the click was not on a link to that site:
//      stopped and closed.
// A tab stays open when: the address is on the same site as the opening page;
// it is a sign-in, payment or share window (ALLOWED_DESTINATIONS, the list of
// the page guard); the click was on a link to that host, or on a link to
// another site (a script may rewrite an outbound link at the click); the
// host is navigation-exempt (affiliate redirectors) or a stream host; no
// click is known for rules 2 and 3 (a restored tab is not a pop-up).
// Off: with the master switch, on a site with "Allow this site" or with
// pop-ups allowed (the popup's card), and on the stream sites. Rule 3 is off
// where the network blocking is off. Until the settings are read, and on any
// error, nothing is closed. The last tab of the last window is never closed.
//
// The clicks come from firefox/src/gestures.js (a content script): the kind
// of the clicked thing and the host names of a clicked link, kept here in
// memory for gestureMs and never stored.
//
// A closed pop-up shows the magenta dot on the tab that opened it, through
// the shared worker (relay below; guardEvent in src/general-background.js).
//
// Tests: test/firefox-popups.test.js (a model of the Firefox APIs).
function installGeckoFxPopups(root, api, platform) {
  const E = root.GeckoFxEngine;
  // The same list as in src/guards/popups.js (test/firefox-popups.test.js
  // keeps the two equal). A host matches itself and its subdomains.
  const ALLOWED_DESTINATIONS = [
    "accounts.google.com", "login.microsoftonline.com", "login.live.com", "appleid.apple.com", "github.com", "gitlab.com",
    "paypal.com", "stripe.com", "checkout.stripe.com", "auth0.com", "okta.com",
    "facebook.com", "twitter.com", "x.com", "linkedin.com", "reddit.com", "pinterest.com", "t.me", "wa.me", "api.whatsapp.com",
  ];
  const KINDS = ["plain", "link", "control", "other"]; // as firefox/src/gestures.js sends them
  const MAX_LINKS = 4;
  const MAX_TABS = 200;
  const timing = {
    pendingMs: 10000, // how long a new tab can be a pop-up
    gestureMs: 5000, // how long a click counts (Firefox lets a click open windows for 5 seconds)
    settleMs: 40, // a click report can come a moment after the request
    waitMs: 150, // and with no click known, this long more
  };
  const state = { ready: false, error: null, closed: { listed: 0, popunder: 0, adsite: 0 }, kept: 0 };
  const gate = { settings: null, overrides: null, windows: null };
  const pending = new Map(); // tabId -> { at, opener (tab id or null), req (request id or null), origin }
  const gestures = new Map(); // tabId -> { at, kind, links: [host], tabUrl, docUrl }
  const waiters = new Set(); // called at the next click report
  // The shared worker puts its dot function here when it loads.
  const relay = { signal: null };

  const site = (host) => (platform && typeof platform.site === "function" ? platform.site(host) : String(host || "").split(".").slice(-2).join("."));
  const originHost = (url) => {
    if (platform && typeof platform.originHost === "function") return platform.originHost(url);
    if (typeof url !== "string") return "";
    const inner = /^blob:(https?:\/\/.+)/i.exec(url);
    return E.hostOf(inner ? inner[1] : url);
  };

  function noteError(where, e) {
    state.error = where + ": " + (e && e.message ? e.message : String(e));
  }

  const cleanHost = (h) => {
    if (typeof h !== "string") return "";
    let s = h.trim().toLowerCase();
    while (s.endsWith(".")) s = s.slice(0, -1);
    return /^[a-z0-9.-]+$/.test(s) && s.includes(".") && !s.startsWith(".") && !s.includes("..") ? s : "";
  };
  const listed = (list, host) => list.some((e) => host === e || host.endsWith("." + e));
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // ---- master switch, "Allow this site", pop-ups allowed, stream sites -----

  function guardOn(hosts) {
    const F = root.GeckoFeatures;
    if (!F || gate.settings === null) return false;
    for (const h of hosts) {
      if (!h) continue;
      if (F.isStreamHost(h)) return false;
      if (!F.resolve(gate.settings, gate.overrides, h).guardPopups) return false;
    }
    return hosts.some(Boolean);
  }
  function networkOn(host) {
    const F = root.GeckoFeatures;
    return !!(F && host && F.resolve(gate.settings, gate.overrides, host).network);
  }

  // ---- the clicks -----------------------------------------------------------

  function freshGesture(tabId) {
    const g = tabId === null ? null : gestures.get(tabId);
    return g && Date.now() - g.at <= timing.gestureMs ? g : null;
  }
  // A pop-up window has no opener tab in Firefox's report: the tab with a
  // fresh click in the page that the request names.
  function tabOfOrigin(origin) {
    let best = null;
    for (const [tabId, g] of gestures) {
      if (g.docUrl !== origin && g.tabUrl !== origin) continue;
      if (Date.now() - g.at > timing.gestureMs) continue;
      if (!best || g.at > gestures.get(best).at) best = tabId;
    }
    return best;
  }
  function nextGesture(ms) {
    return new Promise((resolve) => {
      const done = () => { waiters.delete(done); resolve(); };
      waiters.add(done);
      setTimeout(done, ms);
    });
  }

  // The tab and the page that opened the pop-up: { tabId or null, top (host of
  // the page in the address bar), doc (host of the document that asked) }.
  async function openerOf(p) {
    const doc = originHost(p.origin);
    const tabId = p.opener !== null ? p.opener : tabOfOrigin(p.origin);
    let top = "";
    if (tabId !== null) {
      try {
        const t = await api.tabs.get(tabId);
        top = originHost(t && t.url);
      } catch { /* the tab is gone */ }
      if (!top && gestures.has(tabId)) top = originHost(gestures.get(tabId).tabUrl);
    }
    return { tabId, top: top || doc, doc: doc || top };
  }

  // The opening page's own site, a sign-in, payment or share window, or a domain
  // that the visitor always allows from that site.
  function alwaysOpen(o, host) {
    if (listed(ALLOWED_DESTINATIONS, host)) return true;
    const F = root.GeckoFeatures;
    if (o.top && F && F.windowsAllowed && F.windowsAllowed(gate.windows, o.top).some((d) => d === host || d === site(host))) return true;
    return [o.top, o.doc].some((h) => h && (h === host || site(h) === site(host)));
  }

  // The click was on a link that explains the new tab.
  function deliberate(g, host, o) {
    if (g.kind !== "link") return false;
    const own = [o.top, o.doc].filter(Boolean).map(site);
    for (const h of g.links) {
      if (h === host || site(h) === site(host)) return true; // the link goes there
      if (!own.includes(site(h))) return true; // an outbound link: a script may rewrite it at the click
    }
    return false;
  }

  // The lists block every request to this site, also the site's own.
  function adSite(url, host) {
    const FO = root.GeneralFilterOptions;
    if (FO && ((FO.isNavExempt && FO.isNavExempt(host)) || (FO.isNavProtected && FO.isNavProtected(host)))) return false;
    if (!platform || !platform.engine) return false;
    const s = site(host) || host;
    const own = (u, h, type) => platform.engine.evaluate({ url: u, type, method: "get", initiator: h, frames: null }).action === "block";
    const home = "https://" + s + "/";
    return own(url, host, "sub_frame") && own(home, s, "sub_frame") && own(home, s, "script");
  }

  // ---- closing --------------------------------------------------------------

  // Never the last tab of the last window: that would close Firefox.
  async function safeToClose(tabId) {
    const t = await api.tabs.get(tabId);
    const same = await api.tabs.query({ windowId: t.windowId });
    if (same.length > 1) return true;
    const all = api.windows && api.windows.getAll ? await api.windows.getAll() : [];
    return all.length > 1;
  }
  // `url`: for the popup's card. The tab was closed before a page showed up in it.
  async function close(tabId, o, why, url) {
    try {
      const ok = await safeToClose(tabId);
      if (ok) {
        await api.tabs.remove(tabId);
        state.closed[why]++;
      } else {
        state.kept++;
      }
      // The dot: also for a stopped pop-up whose tab had to stay.
      if ((ok || why !== "listed") && o.tabId !== null && typeof relay.signal === "function") relay.signal(o.tabId, "popup", { url, click: freshGesture(o.tabId) !== null }, o.top);
    } catch (e) {
      noteError("close", e);
    }
  }
  async function closeListed(tabId, p, url) {
    try {
      await ready;
      const o = await openerOf(p);
      if (guardOn([o.top, o.doc])) await close(tabId, o, "listed", url);
    } catch (e) {
      noteError("blocked pop-up", e);
    }
  }

  // Rule 4: the address of an ad network.
  const adAddress = (url) => !!(root.GeckoFeatures && root.GeckoFeatures.isAdAddress && root.GeckoFeatures.isAdAddress(url));
  async function judgeAd(details, p) {
    try {
      await ready;
      await pause(timing.settleMs);
      const host = E.hostOf(details.url);
      const o = await openerOf(p);
      if (!guardOn([o.top, o.doc]) || alwaysOpen(o, host)) return undefined;
      const g = freshGesture(o.tabId);
      if (g && g.kind === "link" && g.links.some((h) => site(h) === site(host))) return undefined;
      close(details.tabId, o, "adsite", details.url);
      return { cancel: true };
    } catch (e) {
      noteError("ad address", e);
      return undefined;
    }
  }

  // Rules 2 and 3 for the first request of a pop-up tab.
  async function judge(details, p) {
    try {
      const host = E.hostOf(details.url);
      if (!host) return undefined;
      await ready;
      // Where the blocker is off, and where no click changes the answer, the
      // tab is not held back for a click report.
      let o = await openerOf(p);
      if ((o.top || o.doc) && !guardOn([o.top, o.doc])) return undefined;
      if (alwaysOpen(o, host)) return undefined;
      await pause(timing.settleMs);
      o = await openerOf(p);
      let g = freshGesture(o.tabId);
      if (!g) {
        await nextGesture(timing.waitMs);
        o = await openerOf(p);
        g = freshGesture(o.tabId);
      }
      if (!g || !guardOn([o.top, o.doc]) || alwaysOpen(o, host)) return undefined;
      let why = null;
      if (g.kind === "plain") why = "popunder";
      else if (!deliberate(g, host, o) && networkOn(o.top) && adSite(details.url, host)) why = "adsite";
      if (!why) return undefined;
      close(details.tabId, o, why, details.url);
      return { cancel: true };
    } catch (e) {
      noteError("pop-up check", e);
      return undefined;
    }
  }

  // ---- the hooks --------------------------------------------------------------

  function sweep(map, maxAgeMs) {
    const now = Date.now();
    for (const [k, v] of map) if (now - v.at > maxAgeMs) map.delete(k);
    while (map.size > MAX_TABS) map.delete(map.keys().next().value);
  }

  function onTabCreated(tab) {
    if (!tab || !Number.isInteger(tab.id)) return;
    sweep(pending, timing.pendingMs);
    pending.set(tab.id, { at: Date.now(), opener: Number.isInteger(tab.openerTabId) ? tab.openerTabId : null, req: null, origin: "" });
  }

  function onTabRemoved(tabId) {
    pending.delete(tabId);
    gestures.delete(tabId);
  }

  // Called by firefox/src/platform.js for each request after the filter lists.
  // info.listBlocked: the lists cancel it already.
  function onRequest(details, info) {
    if (details.type !== "main_frame") return undefined;
    const tabId = details.tabId;
    if (!Number.isInteger(tabId) || tabId < 0) return undefined;
    const p = pending.get(tabId);
    if (!p) return undefined;
    if (Date.now() - p.at > timing.pendingMs) { pending.delete(tabId); return undefined; }
    const req = details.requestId === undefined ? "" : String(details.requestId);
    const first = p.req === null;
    if (first) {
      p.req = req;
      p.origin = typeof details.originUrl === "string" ? details.originUrl : "";
      // A web page asked for it (also a sandboxed frame, which has no address
      // of its own). Not: a typed address, a bookmark, another add-on.
      if (!originHost(p.origin) && !p.origin.startsWith("moz-nullprincipal:")) { pending.delete(tabId); return undefined; }
    } else if (req !== p.req) {
      // The tab's second navigation: it shows a page now.
      pending.delete(tabId);
      return undefined;
    }
    if (info && info.listBlocked) {
      closeListed(tabId, p, details.url);
      return undefined;
    }
    if (adAddress(details.url)) return judgeAd(details, p);
    return first ? judge(details, p) : undefined;
  }

  function onMessage(msg, sender) {
    if (!msg || msg.source !== "adgecko-fx" || msg.type !== "gesture") return undefined;
    if (!sender || (sender.id && api.runtime.id && sender.id !== api.runtime.id)) return undefined;
    if (!sender.tab || !Number.isInteger(sender.tab.id) || !KINDS.includes(msg.kind)) return undefined;
    const links = [];
    for (const h of Array.isArray(msg.links) ? msg.links : []) {
      const c = cleanHost(h);
      if (c && !links.includes(c)) links.push(c);
      if (links.length >= MAX_LINKS) break;
    }
    const tabId = sender.tab.id;
    sweep(gestures, timing.pendingMs);
    gestures.set(tabId, {
      at: Date.now(), kind: msg.kind, links,
      tabUrl: typeof sender.tab.url === "string" ? sender.tab.url : "",
      docUrl: typeof sender.url === "string" ? sender.url : "",
    });
    // A click inside a new tab: it is the person's own tab now.
    pending.delete(tabId);
    for (const done of Array.from(waiters)) done();
    return undefined;
  }

  function status() {
    return { ready: state.ready, error: state.error, closed: Object.assign({}, state.closed), kept: state.kept, pending: pending.size, gestures: gestures.size };
  }

  // ---- start ------------------------------------------------------------------

  async function load() {
    const got = await api.storage.local.get(["settings", "siteOverrides", "windowAllow"]);
    gate.settings = got && got.settings ? got.settings : {};
    gate.overrides = got && got.siteOverrides ? got.siteOverrides : {};
    gate.windows = got ? got.windowAllow : null;
    state.ready = true;
  }
  // On a failed read the settings stay unknown, and nothing is closed.
  const ready = load().catch((e) => noteError("load", e));

  function onStorageChanged(changes, area) {
    if (area !== "local") return;
    if (changes.settings) gate.settings = changes.settings.newValue || {};
    if (changes.windowAllow) gate.windows = changes.windowAllow.newValue || null;
    if (changes.siteOverrides) gate.overrides = changes.siteOverrides.newValue || {};
  }

  // Only in the background page: listeners are added in the first run, so
  // that Firefox wakes the page for them.
  function start() {
    api.storage.onChanged.addListener(onStorageChanged);
    api.runtime.onMessage.addListener(onMessage);
    if (api.tabs && api.tabs.onCreated) api.tabs.onCreated.addListener(onTabCreated);
    if (api.tabs && api.tabs.onRemoved) api.tabs.onRemoved.addListener(onTabRemoved);
    if (platform && typeof platform.addDecider === "function") platform.addDecider(onRequest);
  }

  return { ready, start, status, onRequest, onMessage, onTabCreated, onTabRemoved, relay, timing, ALLOWED_DESTINATIONS };
}

if (typeof self !== "undefined" && self.GeckoFxEngine && self.GeckoFxPlatform && (self.browser || self.chrome)) {
  self.GeckoFxPopups = installGeckoFxPopups(self, self.browser || self.chrome, self.GeckoFxPlatform);
  // Before the shared worker loads: it puts its dot function into the relay.
  self.GeckoGuardRelay = self.GeckoFxPopups.relay;
  self.GeckoFxPopups.start();
}
