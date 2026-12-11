(function () {
  // Adgecko popup (design rules, update 2026-11-02): icon,
  // name and gear; the site; one status line; "Something broke? / Fix this
  // site"; Allow this site / Block again; a folded "Show more". Advanced
  // switches and the per-site list live on the settings page (the gear).
  // popup.html may only load this file, so the feature registry is reached
  // through the worker ("siteInfo"). Writes go to the small `settings` /
  // `siteOverrides` keys; the worker turns them into blocking rules and the legacy
  // generalEnabled / generalAllowedOrigins mirrors. No network calls here.
  const KEYS = {
    enabled: "generalEnabled",
    allowedOrigins: "generalAllowedOrigins",
    listUpdatedAt: "generalListUpdatedAt",
    listStatus: "generalListStatus",
    settings: "settings",
    overrides: "siteOverrides",
    // { host, at, prev: { <feature id>: true | false | null }, lists?: true, others?: { <host>: { at, prev, lists? } } }
    // The newest unanswered Fix at the top level; earlier ones (other sites)
    // under `others`, so a Fix on a second site does not drop the first question.
    // `lists: true` marks the second test ("Test with the ad lists off"): it
    // wrote enabled:false on the host's own entry, and prev is empty.
    fix: "popupFix",
    welcomed: "popupWelcomed",
    theme: "uiTheme", // "auto" | "purple" | "contrast" (settings page)
  };
  const DEFAULTS = {
    generalEnabled: true,
    generalAllowedOrigins: [],
    generalListUpdatedAt: null,
    generalListStatus: "Packed lists (checked every 3 hours).",
  };
  const FIX_TTL_MS = 24 * 60 * 60 * 1000;
  // "Something broke?" is a test in two steps. Each step says what is off and
  // what stays on, so a "No" is not read as "not Adgecko". The line comes
  // from the worker's siteInfo for this page (features[].on), never from a
  // fixed text: a switch turned off before the test (the ad lists, the
  // malware list, a guard) is not claimed to be on. Both steps match the
  // page's own host only. Each frame resolves its own address (the worker's
  // allow rule matches the request's initiator; cosmetic.js and the guard
  // flags read the frame's hostname), so a frame from another address keeps
  // its own filters, and the line says so. The page-world guards stay
  // installed whatever the switches say (they read their flag at use time),
  // so only chrome://extensions gives a page with no Adgecko at all.
  const SCOPE_NAMES = [
    ["network", "the ad lists"],
    ["threatTier", "malware blocking"],
    ["cosmetic", "ad box hiding"],
    ["guardClipboard", "the clipboard guard"],
    ["guardPopups", "the pop-up guard"],
  ];
  // A frame under the tested host (login.example.com under example.com)
  // follows the page: the allow rule's initiatorDomains and overrideFor both
  // cover subdomains. Only frames from addresses outside the host keep their
  // own filters, so the line names the host.
  const SCOPE_FRAMES = "Frames from addresses outside {host} keep their own filters.";
  const SCOPE_FIX_STREAM = "Off here now: Adgecko's hiding helpers. The built-in ad blocking still runs.";
  const NOTE_FIX_NO = "Turned back on. If the site still breaks, use Allow this site.";
  const NOTE_FIX_NO_NEXT = "Turned back on. Still broken? Test with the ad lists off too.";
  // The Firefox build shows this same page (docs/firefox.md, section 1). There
  // the add-ons page is about:addons, and the browser is not Chrome.
  // UNVERIFIED in Firefox. Test: test/firefox-ui-words.test.js.
  const IN_FIREFOX = (() => {
    try {
      return String(chrome.runtime.getURL("")).startsWith("moz-extension:");
    } catch {
      return false;
    }
  })();
  const ADDONS_PAGE = IN_FIREFOX ? "about:addons" : "chrome://extensions";
  const NOTE_LISTS_NO = "Blocking is back on. The problem stayed with these filters off on this page, so they are likely not the cause. Frames from addresses outside {host} kept their own filters. To rule out Adgecko fully, turn it off in {addons} and reload the page.";
  const FEED_STATE_KEY = "feedState";
  const FEED_PAUSE_KEY = "feedPaused";

  function normalizeOrigin(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") return null;
      return u.origin;
    } catch {
      return null;
    }
  }
  function hostOfOrigin(origin) {
    try {
      return new URL(origin).hostname.toLowerCase().replace(/\.$/, "");
    } catch {
      return "";
    }
  }

  const el = (id) => document.getElementById(id);
  const brandIcon = el("brand-icon");
  const siteHost = el("site-host");
  const siteStatus = el("site-status");
  const welcome = el("welcome");
  const welcomeClose = el("welcome-close");
  const fixSite = el("fix-site");
  const fixAsk = el("fix-ask");
  const fixYes = el("fix-yes");
  const fixNo = el("fix-no");
  const fixNote = el("fix-note");
  const allowSite = el("allow-site");
  const pageStatus = el("page-status");
  const openSettings = el("open-settings");
  const signalLine = el("signal-line");
  const listsStatus = el("lists-status");
  const feedStatus = el("feed-status");
  const versionLine = el("version-line");
  const fixReload = el("fix-reload");
  const undoFixButton = el("undo-fix");
  const reloadPage = el("reload-page");
  const openAllowDomain = el("open-allow-domain");
  if (IN_FIREFOX && openAllowDomain) openAllowDomain.textContent = "Firefox blocked the page? Allow its domain";
  const fixScope = el("fix-scope");
  const fixLists = el("fix-lists");
  const popupCard = el("popup-card");
  const popupTitle = el("popup-title");
  const popupNote = el("popup-note");
  const allowPopups = el("allow-popups");

  let activeTab = null;
  let pageChecked = false;
  let all = {}; // stored small keys
  let info = null; // worker's siteInfo answer for this page
  let saveError = "";
  let note = "";
  let busy = false; // a button's save / worker round trip is still running
  // Set only by a click on Allow this site / Block again / Undo fix in this
  // popup: then the Reload page button shows. Nothing reloads by itself (a
  // reload can lose what was typed into a form).
  let offerReload = false;
  // Set only by a "No" to the first test in this popup: then "Test with the
  // ad lists off" shows (render() checks that it still applies).
  let offerLists = false;
  // The dot on this tab was about a blocked pop-up (readSignal): the pop-up
  // card offers "Allow pop-ups on this site" while this popup is open.
  let popupBlocked = false;

  function packagedVersion() {
    try {
      return chrome.runtime.getManifest().version;
    } catch {
      return "";
    }
  }

  function applyTheme() {
    const t = all[KEYS.theme];
    try {
      const root = document.documentElement;
      if (!root) return;
      if (t === "purple" || t === "contrast") root.setAttribute("data-theme", t);
      else root.removeAttribute("data-theme");
    } catch {
      // fake DOM in tests
    }
  }

  function currentOrigin() {
    if (!activeTab) return null;
    // Without the "tabs" permission Chrome leaves tab.url out, so the page's
    // own content script (cosmetic.js, or settings/flags.js on stream sites)
    // reports its origin instead.
    return normalizeOrigin(activeTab.url || activeTab.pageOrigin || "");
  }

  function overridesCopy() {
    const o = all[KEYS.overrides];
    return o && typeof o === "object" ? JSON.parse(JSON.stringify(o)) : {};
  }

  function extensionOn() {
    const s = all[KEYS.settings];
    return !(s && typeof s === "object" && s.enabled === false);
  }

  // The lists switch: the master switch and the "network" feature, read from
  // `settings` as the worker reads them (the generalEnabled mirror is only
  // its change signal). Before the worker migrated (no settings), the old key.
  function listsOn() {
    const s = all[KEYS.settings];
    if (s && typeof s === "object") return s.enabled !== false && !(s.features && s.features.network === false);
    return all[KEYS.enabled] !== false;
  }

  // The site switch: this host's override says enabled:false. Before the
  // worker migrated, the legacy allowed-origins list still counts.
  function siteOff(origin) {
    const host = hostOfOrigin(origin);
    const o = all[KEYS.overrides];
    const key = info && info.host === host && info.overrideHost ? info.overrideHost : host;
    if (o && typeof o === "object" && o[key] && o[key].enabled === false) return true;
    if (info && info.host === host && info.siteEnabled === false) return true;
    const legacy = Array.isArray(all[KEYS.allowedOrigins]) ? all[KEYS.allowedOrigins] : [];
    return !all[KEYS.settings] && legacy.includes(origin);
  }

  // "Fix this site": the extra filters only - cosmetic hiding and the page
  // guards on ordinary sites, the hide-type helpers on YouTube and Twitch.
  // Never the lists, never the threat tier (not a per-site switch; its allow
  // box is on the settings page) and never what keeps streams playing (the
  // YouTube stuck-start reload, the Kick ad skip, the vendored players): that
  // stays baked in, so on Kick there is nothing to fix here.
  const FIXABLE = ["cosmetic", "guardClipboard", "guardPopups", "youtubeCosmetic", "twitchDisplay"];
  function fixIds() {
    const list = info && Array.isArray(info.features) ? info.features : [];
    return list.filter((f) => FIXABLE.includes(f.id) && f.perSite && f.available !== false && f.apply !== "always").map((f) => f.id);
  }

  // The threat tier is on for this page (worker's siteInfo).
  function threatHere() {
    const list = info && Array.isArray(info.features) ? info.features : [];
    return list.some((f) => f.id === "threatTier" && f.on === true);
  }

  function streamHere(host) {
    return !!(host && info && info.host === host && info.stream === true);
  }

  function joinNames(names) {
    return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  }

  // The scope line under "Did that fix it?": what is off on this page now,
  // what is still on, and that frames from other addresses keep their own
  // filters. Built from siteInfo, so it follows every switch.
  function scopeLine(host) {
    if (streamHere(host)) return SCOPE_FIX_STREAM;
    const list = info && info.host === host && Array.isArray(info.features) ? info.features : [];
    const on = new Map(list.map((f) => [f.id, f.on === true]));
    const named = SCOPE_NAMES.filter(([id]) => on.has(id));
    const off = named.filter(([id]) => !on.get(id)).map(([, name]) => name);
    const still = named.filter(([id]) => on.get(id)).map(([, name]) => name);
    const parts = [];
    if (off.length) parts.push("Off here now: " + joinNames(off) + ".");
    if (still.length) parts.push("Still on: " + joinNames(still) + ".");
    parts.push(SCOPE_FRAMES.replace("{host}", host));
    return parts.join(" ");
  }

  // The second test applies where the ad lists act and are on: an ordinary
  // site (the lists never act on stream sites), not allowed, lists switch on.
  function listsTestable(origin, host) {
    if (!origin || !host || !info || info.host !== host || info.limited === true) return false;
    if (!extensionOn() || siteOff(origin) || streamHere(host) || !listsOn()) return false;
    const list = Array.isArray(info.features) ? info.features : [];
    return list.some((f) => f.id === "network" && f.on !== false);
  }

  // Ends the second test: takes its Allow off the host's own entry. Returns
  // true when the entry changed.
  function undoListsTest(o, host) {
    if (!host || !o[host] || o[host].enabled !== false) return false;
    const entry = Object.assign({}, o[host]);
    delete entry.enabled;
    if (Object.keys(entry).length) o[host] = entry;
    else delete o[host];
    return true;
  }

  // Allow this site cannot stop the always-on vendored parts (owner decision
  // D-3): the uBO scriptlets and network rules on YouTube, the stream swap on
  // Twitch (README "How to use"). Returns the site name, or "".
  function builtInBlocker(host) {
    if (!streamHere(host)) return "";
    const list = Array.isArray(info.features) ? info.features : [];
    const has = (id) => list.some((f) => f.id === id && f.apply === "always");
    return has("youtubeScriptlets") ? "YouTube" : has("twitchPlayer") ? "Twitch" : "";
  }

  function overrideKey(host) {
    return info && info.host === host && info.overrideHost ? info.overrideHost : host;
  }

  // Every unanswered Fix still inside its TTL, by host. A list test
  // (lists:true) never ages out here: only the worker ends it
  // (expireListTests), because it must also take the test's Allow off. If the
  // popup dropped the record, its next write would save popupFix without it
  // and the Allow would stay for good (review of 0.3.8). pendingFix() asks no
  // question for a list test past its time. Test: test/popup-allow-page.test.js.
  function fixMap() {
    const f = all[KEYS.fix];
    const out = {};
    if (!f || typeof f !== "object") return out;
    const add = (host, e) => {
      if (typeof host !== "string" || !host || !e || typeof e !== "object") return;
      if (typeof e.at !== "number") return;
      if (e.lists !== true && Date.now() - e.at > FIX_TTL_MS) return;
      if (!out[host] || out[host].at < e.at) {
        out[host] = { at: e.at, prev: e.prev && typeof e.prev === "object" ? e.prev : {} };
        if (e.lists === true) out[host].lists = true;
      }
    };
    if (f.others && typeof f.others === "object") for (const [h, e] of Object.entries(f.others)) add(h, e);
    add(f.host, f);
    return out;
  }

  // fixMap() -> [patch, removeKeys] for save(): the newest entry at the top
  // level, the rest under `others`; no entries -> the key is removed.
  function fixWrite(map, patch) {
    const hosts = Object.keys(map).sort((a, b) => map[b].at - map[a].at);
    if (!hosts.length) return [patch, [KEYS.fix]];
    const [top, ...rest] = hosts;
    const value = { host: top, at: map[top].at, prev: map[top].prev };
    if (map[top].lists === true) value.lists = true;
    if (rest.length) {
      value.others = {};
      for (const h of rest) value.others[h] = map[h];
    }
    return [Object.assign({}, patch, { [KEYS.fix]: value }), []];
  }

  // A Fix that was kept (Yes, or the question timed out): this host's own
  // entry still has an extra filter switched off. Only the own entry, because
  // Fix and Undo fix write only that one.
  function fixedHere(host) {
    if (!host) return false;
    const o = all[KEYS.overrides];
    const entry = o && typeof o === "object" ? o[host] : null;
    const features = entry && entry.features && typeof entry.features === "object" ? entry.features : null;
    if (!features) return false;
    if (popupsAllowedHere(host)) return false;
    return fixIds().some((id) => features[id] === false);
  }

  // "Allow pop-ups on this site" was used here: this host's own entry turns
  // off the pop-up guard and no other extra filter (a Fix turns off several,
  // and its Undo fix puts the guard back with the rest).
  function popupsAllowedHere(host) {
    if (!host) return false;
    const o = all[KEYS.overrides];
    const entry = o && typeof o === "object" ? o[host] : null;
    const features = entry && entry.features && typeof entry.features === "object" ? entry.features : null;
    if (!features || features.guardPopups !== false) return false;
    return !FIXABLE.some((id) => id !== "guardPopups" && features[id] === false);
  }

  // The pop-up guard is on for this page (worker's siteInfo).
  function popupGuardHere(host) {
    const list = info && info.host === host && Array.isArray(info.features) ? info.features : [];
    return list.some((f) => f.id === "guardPopups" && f.on === true);
  }

  // The fixMap() key of the unanswered Fix for this page: its own host, or
  // (a Fix saved by 0.3.4, which wrote the most specific existing entry) the
  // nearest parent domain that has an override entry when this host has none.
  // That parent entry is the one whose switches apply here (overrideFor).
  function fixKey(host, fixes) {
    if (!host) return "";
    if (fixes[host]) return host;
    const o = all[KEYS.overrides];
    if (!o || typeof o !== "object" || o[host]) return "";
    const labels = host.split(".");
    for (let i = 1; i < labels.length - 1; i++) {
      const key = labels.slice(i).join(".");
      if (o[key]) return fixes[key] ? key : "";
    }
    return "";
  }

  // The unanswered Fix for this page, or null. A Fix that was undone in the
  // meantime (settings page Undo fix or Reset: none of its switches is still
  // off in that entry) is stale: no question, Fix this site shows again.
  // The second test is live while its Allow is still on the host's own entry
  // (Block again on the popup or the settings page ends it).
  function fixIsLive(key, fixes) {
    if (!key || !fixes[key]) return false;
    const o = all[KEYS.overrides];
    const entry = o && typeof o === "object" ? o[key] : null;
    if (fixes[key].lists === true) return !!entry && entry.enabled === false;
    const features = entry && entry.features && typeof entry.features === "object" ? entry.features : {};
    return Object.keys(fixes[key].prev).some((id) => features[id] === false);
  }

  function pendingFix(host) {
    const fixes = fixMap();
    const key = fixKey(host, fixes);
    // A list test past its time waits for the worker to end it: no question.
    if (key && Date.now() - fixes[key].at > FIX_TTL_MS) return null;
    return fixIsLive(key, fixes) ? Object.assign({ host: key }, fixes[key]) : null;
  }

  // Puts back exactly the switches one Fix changed (a change made on the
  // settings page in between is kept). Returns true when a switch changed.
  function undoFix(o, host, prev) {
    if (!prev || !o[host]) return false;
    let changed = false;
    const entry = Object.assign({}, o[host]);
    const features = Object.assign({}, entry.features);
    for (const id of Object.keys(prev)) {
      const before = features[id];
      if (prev[id] === null) delete features[id];
      else features[id] = prev[id];
      if (features[id] !== before) changed = true;
    }
    if (Object.keys(features).length) entry.features = features;
    else delete entry.features;
    if (Object.keys(entry).length) o[host] = entry;
    else delete o[host];
    return changed;
  }

  function feedText() {
    if (!extensionOn()) return "Threat feed: off (extension turned off, packed threat list off too).";
    const s = all[KEYS.settings];
    // The stored feed text assumes the packed list is on.
    const tell = (t) => (s && s.features && s.features.threatTier === false ? t.replace(/packed threat list (still on|in use)/, "packed threat list off too") : t);
    if (all[FEED_PAUSE_KEY] === true) return tell("Threat feed: paused (packed threat list still on).");
    const st = all[FEED_STATE_KEY] || {};
    const base = tell(st.text || "Threat feed: not set up (packed threat list in use).");
    if (st.status === "active" && st.source === "feed" && st.fetchedAt) {
      const mins = Math.max(0, Math.round((Date.now() - st.fetchedAt) / 60000));
      return base + (mins < 120 ? " Checked " + mins + " min ago." : " Checked " + Math.round(mins / 60) + " h ago.");
    }
    return base;
  }

  function listText() {
    const base = all[KEYS.listStatus] || DEFAULTS.generalListStatus;
    if (!all[KEYS.listUpdatedAt]) return base;
    try {
      return base + " Last update: " + new Date(all[KEYS.listUpdatedAt]).toLocaleString() + ".";
    } catch {
      return base;
    }
  }

  function render() {
    const on = extensionOn();
    const origin = currentOrigin();
    const host = origin ? hostOfOrigin(origin) : "";
    const allowed = origin ? siteOff(origin) : false;
    // A stream-family host without our scripts (worker's siteInfo): there is
    // nothing to allow or fix, so the popup says what does apply.
    const limited = !!(origin && info && info.host === host && info.limited === true);
    const pending = pendingFix(host);
    const fixed = !!origin && on && !allowed && !limited && !pending && fixedHere(host);
    if (brandIcon) {
      // Same trigger as the toolbar icon: the master switch and list blocking.
      const blocking = on && listsOn();
      brandIcon.dataset.glow = blocking ? "on" : "off";
      brandIcon.src = blocking ? "../icons/icon48-working.png" : "../icons/icon48-off.png";
    }
    siteHost.textContent = host || (pageChecked ? "No web page" : "Checking this page…");

    // One status line, text first (never colour alone).
    if (!origin) siteStatus.textContent = "";
    else if (!on) siteStatus.textContent = "Off – turned off in settings";
    else if (limited) siteStatus.textContent = threatHere() ? "Malware blocking only – ad scripts don't run on this site" : "Nothing runs on this site";
    else if (allowed) siteStatus.textContent = builtInBlocker(host) ? "Allowed – built-in " + builtInBlocker(host) + " ad blocking still runs" : "Allowed – not blocking here";
    // The "Block ads and trackers (filter lists)" switch is off (listsOn, the
    // same test as the icon above).
    // The lists never act on stream sites, so the line is for ordinary sites.
    else if (!listsOn() && !streamHere(host)) siteStatus.textContent = "Ad lists off – turned off in settings";
    else if (fixed) siteStatus.textContent = "Protected – some filters off here (Fix this site)";
    else siteStatus.textContent = "✅ Protected";

    allowSite.disabled = !origin || !on || limited;
    // No aria-pressed: the label names the action and changes, and the
    // status line gives the state ("Block again, pressed" read as blocking).
    // data-allowed only gives the outlined look (popup.css).
    allowSite.dataset.allowed = allowed ? "true" : "false";
    allowSite.textContent = allowed ? "Block again" : "Allow this site";
    if (!origin) {
      // Pages open from before the extension loaded have no content script to ask.
      pageStatus.textContent = pageChecked ? "Open a normal http(s) page to allow it. Already on one? Reload it." : "Checking this page…";
    } else {
      pageStatus.textContent = saveError;
    }
    // Chrome's own "blocked by an extension" page has no address the popup
    // can read, so the way out (settings > Allow this domain) is offered on
    // every page without one.
    if (openAllowDomain) openAllowDomain.hidden = !!origin || !pageChecked;
    if (reloadPage) reloadPage.hidden = !(offerReload && origin && tabId() !== null);

    const canFix = !!origin && on && !allowed && fixIds().length > 0;
    fixSite.hidden = !!pending || fixed;
    fixSite.disabled = !canFix || busy;
    if (undoFixButton) {
      undoFixButton.hidden = !fixed;
      undoFixButton.disabled = busy;
    }
    fixAsk.hidden = !pending;
    if (fixScope) fixScope.textContent = pending ? scopeLine(host) : "";
    if (fixLists) {
      fixLists.hidden = !(offerLists && !pending && listsTestable(origin, host));
      fixLists.disabled = busy;
    }
    fixNote.textContent = note;

    // Pop-up card: a pop-up was just blocked here (offer to allow pop-ups on
    // this site), or pop-ups are allowed here (offer to block them again).
    if (popupCard) {
      const usable = !!origin && on && !allowed && !limited && !pending;
      const popupsAllowed = usable && popupsAllowedHere(host);
      const offer = usable && !popupsAllowed && popupBlocked && popupGuardHere(host);
      popupCard.hidden = !(popupsAllowed || offer);
      popupTitle.textContent = popupsAllowed ? "Pop-ups are allowed on this site." : offer ? "A pop-up was blocked on this page." : "";
      popupNote.textContent = popupsAllowed
        ? (popupBlocked ? "Click the link or button on the page again to open it." : "")
        : offer ? "Wanted it? Allow pop-ups here, then click the link or button again." : "";
      allowPopups.textContent = popupsAllowed ? "Block pop-ups again" : "Allow pop-ups on this site";
      allowPopups.disabled = busy;
    }

    if (listsStatus) listsStatus.textContent = listText();
    if (feedStatus) feedStatus.textContent = feedText();
    if (versionLine) versionLine.textContent = "Version " + packagedVersion();
  }

  function load() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(Object.keys(DEFAULTS).concat([KEYS.settings, KEYS.overrides, KEYS.fix, KEYS.welcomed, KEYS.theme, FEED_STATE_KEY, FEED_PAUSE_KEY]), (got) => {
          void chrome.runtime.lastError;
          all = Object.assign({}, DEFAULTS, got || {});
          resolve();
        });
      } catch {
        all = Object.assign({}, DEFAULTS);
        resolve();
      }
    });
  }

  // A failed write (quota, I/O) changes nothing: `all` keeps what storage holds
  // and the visitor is told. Resolves true when everything was saved.
  function save(patch, removeKeys) {
    return new Promise((resolve) => {
      const done = (err, patchStored) => {
        saveError = err ? "Could not save. Try again." : "";
        if (patchStored) Object.assign(all, patch);
        if (!err) for (const k of removeKeys || []) delete all[k];
        resolve(!err);
      };
      try {
        chrome.storage.local.set(patch, () => {
          const err = chrome.runtime.lastError;
          if (err || !removeKeys || !removeKeys.length || !chrome.storage.local.remove) return done(err, !err);
          chrome.storage.local.remove(removeKeys, () => done(chrome.runtime.lastError, true));
        });
      } catch (e) {
        done(e, false);
      }
    });
  }

  function notifyBackground(type, extra) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(Object.assign({ source: "adgecko-general", type }, extra || {}), (response) => {
          void chrome.runtime.lastError;
          resolve(response || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  async function refreshInfo() {
    const res = await notifyBackground("siteInfo", { origin: currentOrigin() || "" });
    info = res && res.ok ? res : null;
    // The worker may have ended an unanswered "Test with the ad lists off"
    // (24 hours, owner decision) since the popup read storage: on this
    // siteInfo, at worker start or on its alarm. Read storage again every
    // time, so a later popup write never puts the ended Allow back.
    await load();
  }

  function queryActiveTab() {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        void chrome.runtime.lastError;
        activeTab = tabs && tabs[0] ? tabs[0] : null;
        resolve(activeTab);
      });
    }).then(askPageOrigin);
  }

  // Browser pages have no content script: no answer, no origin. Only the top
  // frame is asked.
  function askPageOrigin(tab) {
    if (!tab || tab.url || typeof tab.id !== "number") return tab;
    return new Promise((resolve) => {
      try {
        chrome.tabs.sendMessage(tab.id, { type: "pageOrigin" }, { frameId: 0 }, (response) => {
          void chrome.runtime.lastError;
          if (response && typeof response.origin === "string") tab.pageOrigin = response.origin;
          resolve(tab);
        });
      } catch {
        resolve(tab);
      }
    });
  }

  // The magenta dot: the worker says what a page guard blocked on this tab
  // and clears the dot (the visitor has now seen it).
  async function readSignal() {
    if (!activeTab || typeof activeTab.id !== "number" || !signalLine) return;
    const res = await notifyBackground("tabSignal", { tabId: activeTab.id });
    const kind = res && res.ok && res.signal ? res.signal.kind : "";
    const reason = kind === "clipboard"
      ? "Blocked: this page tried to put a command into your clipboard."
      : kind === "popup" ? "Blocked a pop-up on this page." : "";
    signalLine.textContent = reason;
    popupBlocked = kind === "popup";
    render();
    // The dot is already gone, so this is the one chance to read why. A
    // blocked pop-up shows in its own card at the top when it can be allowed
    // there; anything else opens Show more.
    const more = el("more");
    if (reason && more && !(popupBlocked && popupCard && !popupCard.hidden)) more.open = true;
  }

  function tabId() {
    return activeTab && typeof activeTab.id === "number" ? activeTab.id : null;
  }

  // Reload only on a click. tabs.reload needs no "tabs" permission.
  function reloadTab() {
    const id = tabId();
    if (id === null) return;
    try {
      chrome.tabs.reload(id, {}, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // tab gone or API missing
    }
  }

  // Asks the worker to apply the rules now. The buttons do not wait for the
  // answer: the storage write already makes the worker apply them
  // (storage.onChanged), and the worker's rule queue can be busy for a long
  // time (a list swap). Waiting kept `busy` set, so clicks on No and Block
  // again were lost.
  function applyRules() {
    void notifyBackground("applyGeneralState");
  }

  // A double click must not run a handler twice on stale state: the second
  // click would read what the first one just wrote. `busy` covers the save
  // and the siteInfo answer, not the rule update. The handler returns the
  // button that gets keyboard focus. It is focused after busy is cleared,
  // when it is enabled again (a disabled button cannot take focus).
  function guarded(fn) {
    return async () => {
      if (busy) return;
      busy = true;
      fixSite.disabled = true;
      let target = null;
      try {
        target = await fn();
      } finally {
        busy = false;
        render();
        try {
          if (target && !target.hidden && !target.disabled) target.focus();
        } catch {
          // fake DOM
        }
      }
    };
  }

  // Allow writes this page's own host (other addresses of the same site count
  // separately). Block again edits the entry that holds the Allow, which can
  // be a parent domain. An unanswered Fix on this host is undone first: Allow
  // keeps the clipboard guard on, and Block again must not bring back a Fix
  // the visitor never confirmed.
  allowSite.addEventListener("click", guarded(async () => {
    const origin = currentOrigin();
    const host = origin ? hostOfOrigin(origin) : "";
    if (!host) return;
    const o = overridesCopy();
    const off = siteOff(origin);
    const key = off ? overrideKey(host) : host;
    const fixes = fixMap();
    if (!off && fixes[host]) {
      // A stale entry (Fix undone on the settings page) has nothing to undo.
      if (fixIsLive(host, fixes)) undoFix(o, host, fixes[host].prev);
      delete fixes[host];
    }
    // Block again during the second test ends the test: no question is left.
    if (off && fixes[key] && fixes[key].lists === true) delete fixes[key];
    offerLists = false;
    const entry = Object.assign({}, o[key]);
    if (off) delete entry.enabled;
    else entry.enabled = false;
    if (Object.keys(entry).length) o[key] = entry;
    else delete o[key];
    note = "";
    if (await save(...fixWrite(fixes, { [KEYS.overrides]: o }))) offerReload = true;
    await refreshInfo();
    render();
    applyRules();
    return null;
  }));

  // Fix writes this page's own host only, never a parent domain's entry.
  fixSite.addEventListener("click", guarded(async () => {
    const origin = currentOrigin();
    const host = origin ? hostOfOrigin(origin) : "";
    const ids = fixIds();
    if (!host || !ids.length) return;
    const o = overridesCopy();
    const entry = Object.assign({}, o[host]);
    const features = Object.assign({}, entry.features);
    const fixes = fixMap();
    // An unanswered Fix on this host keeps what was there before it. A stale
    // one (undone on the settings page) does not: today's state counts.
    if (fixes[host] && !fixIsLive(host, fixes)) delete fixes[host];
    const prev = Object.assign({}, fixes[host] && fixes[host].prev);
    for (const id of ids) {
      if (!(id in prev)) prev[id] = typeof features[id] === "boolean" ? features[id] : null;
      features[id] = false;
    }
    entry.features = features;
    o[host] = entry;
    fixes[host] = { at: Date.now(), prev };
    note = "";
    await save(...fixWrite(fixes, { [KEYS.overrides]: o }));
    await refreshInfo();
    render();
    applyRules();
    return fixYes;
  }));

  function pageHost() {
    const origin = currentOrigin();
    return origin ? hostOfOrigin(origin) : "";
  }

  fixYes.addEventListener("click", async () => {
    note = "";
    const fixes = fixMap();
    delete fixes[fixKey(pageHost(), fixes)];
    const saved = await save(...fixWrite(fixes, {}));
    render();
    if (!saved) return;
    try {
      if (typeof window !== "undefined" && window.close) window.close();
    } catch {
      // stays open
    }
  });

  // "No" to the first test: put back exactly the switches Fix changed (a
  // change made on the settings page in between is kept), then offer the
  // second test where the ad lists act, else point to Allow this site.
  // "No" to the second test: take its Allow off again and say what that
  // shows, and what it does not show.
  fixNo.addEventListener("click", guarded(async () => {
    const fixes = fixMap();
    const host = fixKey(pageHost(), fixes);
    const o = overridesCopy();
    const lists = !!(host && fixes[host].lists === true);
    const changed = !host ? false : lists ? undoListsTest(o, host) : undoFix(o, host, fixes[host].prev);
    delete fixes[host];
    const saved = await save(...fixWrite(fixes, { [KEYS.overrides]: o }));
    // The filters are back on: the page needs another reload to show it.
    if (saved && changed) offerReload = true;
    await refreshInfo();
    const origin = currentOrigin();
    offerLists = saved && !lists && listsTestable(origin, pageHost());
    if (lists) note = saved && changed ? NOTE_LISTS_NO.replace("{host}", host).replace("{addons}", ADDONS_PAGE) : "";
    else note = saved && changed ? (offerLists ? NOTE_FIX_NO_NEXT : NOTE_FIX_NO) : "";
    render();
    applyRules();
    if (offerLists) return fixLists;
    return lists && saved && changed ? reloadPage : allowSite;
  }));

  // The second test: an Allow of this page's own host, with the same
  // question. Yes keeps the Allow; No takes it off again.
  if (fixLists) {
    fixLists.addEventListener("click", guarded(async () => {
      const origin = currentOrigin();
      const host = origin ? hostOfOrigin(origin) : "";
      if (!listsTestable(origin, host)) return null;
      const o = overridesCopy();
      o[host] = Object.assign({}, o[host], { enabled: false });
      const fixes = fixMap();
      fixes[host] = { at: Date.now(), prev: {}, lists: true };
      note = "";
      if (await save(...fixWrite(fixes, { [KEYS.overrides]: o }))) offerLists = false;
      await refreshInfo();
      render();
      applyRules();
      return fixYes;
    }));
  }

  // "Undo fix": turns back on the extra filters a kept Fix switched off on
  // this host (its own entry only; an Allow on the entry stays).
  if (undoFixButton) {
    undoFixButton.addEventListener("click", guarded(async () => {
      const host = pageHost();
      if (!host || !fixedHere(host)) return;
      const o = overridesCopy();
      const prev = {};
      const features = (o[host] && o[host].features) || {};
      for (const id of FIXABLE) if (features[id] === false) prev[id] = null;
      undoFix(o, host, prev);
      note = "";
      if (await save({ [KEYS.overrides]: o })) offerReload = true;
      await refreshInfo();
      render();
      applyRules();
      return fixSite;
    }));
  }

  // "Allow pop-ups on this site" / "Block pop-ups again": the pop-up guard
  // switch of this page's own host, nothing else. The guard reads its flag at
  // use time, so no reload is needed.
  if (allowPopups) {
    allowPopups.addEventListener("click", guarded(async () => {
      const host = pageHost();
      if (!host) return null;
      const o = overridesCopy();
      const entry = Object.assign({}, o[host]);
      const features = Object.assign({}, entry.features);
      if (popupsAllowedHere(host)) delete features.guardPopups;
      else features.guardPopups = false;
      if (Object.keys(features).length) entry.features = features;
      else delete entry.features;
      if (Object.keys(entry).length) o[host] = entry;
      else delete o[host];
      note = "";
      await save({ [KEYS.overrides]: o });
      await refreshInfo();
      render();
      applyRules();
      return allowPopups;
    }));
  }

  if (fixReload) fixReload.addEventListener("click", reloadTab);
  if (reloadPage) reloadPage.addEventListener("click", reloadTab);

  // Opens the settings page at the Allow this domain box. tabs.create needs no
  // "tabs" permission; openOptionsPage is the fallback (no jump to the box).
  if (openAllowDomain) {
    const fallback = () => {
      try {
        chrome.runtime.openOptionsPage();
      } catch {
        // settings page unavailable
      }
    };
    openAllowDomain.addEventListener("click", () => {
      try {
        chrome.tabs.create({ url: chrome.runtime.getURL("src/settings.html#allow") }, () => {
          if (chrome.runtime.lastError) fallback();
        });
      } catch {
        fallback();
      }
    });
  }

  if (openSettings) {
    openSettings.addEventListener("click", () => {
      try {
        chrome.runtime.openOptionsPage();
      } catch {
        // settings page unavailable
      }
    });
  }

  if (welcomeClose) {
    welcomeClose.addEventListener("click", () => {
      welcome.hidden = true;
    });
  }

  (async function init() {
    // A busy page answers late, so show the stored state before asking it.
    await load();
    applyTheme();
    // One small "You're protected" card on the very first open, never again.
    if (welcome && all[KEYS.welcomed] !== true && extensionOn()) {
      welcome.hidden = false;
      await save({ [KEYS.welcomed]: true });
      saveError = ""; // nothing the visitor did or can retry
    }
    render();
    await queryActiveTab();
    pageChecked = true;
    await refreshInfo();
    render();
    await readSignal();
    await applyRules();
  })();
})();
