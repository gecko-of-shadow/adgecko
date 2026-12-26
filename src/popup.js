(function () {
  // Adgecko popup (design rules, updates 2026-11-02 and 2026-12-23): gecko,
  // name and gear; the site; one status line; "Something broke? / Fix this
  // site"; Allow this site / Block again; a folded "Show more". The gecko is
  // lit only while ads are blocked on the open page. One button at most is
  // filled, and a button that could do nothing does not show. Advanced
  // switches and the list of sites live on the settings page (the gear).
  // popup.html may only load this file, so the feature registry is reached
  // through the worker ("siteInfo"). Writes go to the small `settings` /
  // `siteOverrides` keys; the worker turns them into blocking rules and the legacy
  // generalEnabled / generalAllowedOrigins mirrors. No network calls here.
  const KEYS = {
    enabled: "generalEnabled",
    allowedOrigins: "generalAllowedOrigins",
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
    windows: "windowAllow", // { "<site>": ["<domain>", ...] }: windows that may always open from there
  };
  const DEFAULTS = {
    generalEnabled: true,
    generalAllowedOrigins: [],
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
    ["network", "ad blocking"],
    ["threatTier", "the bad-site check"],
    ["cosmetic", "hiding of empty ad boxes"],
    ["guardClipboard", "the copy guard"],
    ["guardPopups", "the pop-up guard"],
  ];
  // A frame under the tested host (login.example.com under example.com)
  // follows the page: the allow rule's initiatorDomains and overrideFor both
  // cover subdomains. Only frames from addresses outside the host keep their
  // own filters, so the line names the host.
  const SCOPE_FRAMES = "Embedded pages from outside {host} keep their own filters.";
  const SCOPE_FIX_STREAM = "Off: hiding of ads around the video. On: the built-in ad blocking.";
  // What stands in the card after a "No": [title, text].
  const AFTER_FIX = ["Still broken?", "All filters are back on. You can allow this site instead."];
  const AFTER_FIX_NEXT = ["Still broken?", "All filters are back on. Next, test the page without ad blocking."];
  // The Firefox build shows this same page (docs/firefox.md, section 1). There
  // the add-ons page is about:addons. Test: test/firefox-ui-words.test.js.
  const IN_FIREFOX = (() => {
    try {
      return String(chrome.runtime.getURL("")).startsWith("moz-extension:");
    } catch {
      return false;
    }
  })();
  const ADDONS_PAGE = IN_FIREFOX ? "about:addons" : "chrome://extensions";
  // Never "not Adgecko": the page guards stay installed whatever the switches
  // say, and embedded pages from other addresses kept their own filters.
  const AFTER_LISTS = ["Ad blocking is probably not the cause", "The page stayed broken without it. All filters are back on. Embedded pages from outside {host} kept their own filters. To rule out Adgecko fully, turn it off in {addons} and reload the page."];
  const ASK = "Reload the page and look.";
  const ASK_LISTS = ASK + " Yes keeps ad blocking off here.";
  const HINT_FIX = "Keeps ad blocking on";
  // Fix turns off the clipboard guard too (FIXABLE below).
  const HINT_FIX_COPIED = "Turns off the guard that blocked this";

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
  const statusMark = el("status-mark");
  const turnOn = el("turn-on");
  const welcome = el("welcome");
  const welcomeClose = el("welcome-close");
  const fixCard = el("fix-card");
  const fixStart = el("fix-start");
  const fixHint = el("fix-hint");
  const fixKept = el("fix-kept");
  const fixAfter = el("fix-after");
  const fixSite = el("fix-site");
  const fixAsk = el("fix-ask");
  const fixYes = el("fix-yes");
  const fixNo = el("fix-no");
  const fixNote = el("fix-note");
  const allowSite = el("allow-site");
  const pageStatus = el("page-status");
  const openSettings = el("open-settings");
  const copyCard = el("copy-card");
  const listsStatus = el("lists-status");
  const feedStatus = el("feed-status");
  const versionLine = el("version-line");
  const fixReload = el("fix-reload");
  const undoFixButton = el("undo-fix");
  const reloadPage = el("reload-page");
  const openAllowDomain = el("open-allow-domain");
  const fixScope = el("fix-scope");
  const fixAskNote = el("fix-ask-note");
  const said = el("said"); // for a screen reader only
  const copyKeys = el("copy-keys");
  const fixLists = el("fix-lists");
  const popupCard = el("popup-card");
  const popupTitle = el("popup-title");
  const popupNote = el("popup-note");
  const popupList = el("popup-list");
  const popupRest = el("popup-rest");
  const allowPopups = el("allow-popups");

  let activeTab = null;
  let pageChecked = false;
  let all = {}; // stored small keys
  let info = null; // worker's siteInfo answer for this page
  let settled = false; // the worker was asked about this page once
  let saveError = "";
  let after = null; // AFTER_... since a "No" in this popup
  let busy = false; // a button's save / worker round trip is still running
  // Set only by a click on Allow this site / Block again / Undo fix in this
  // popup: then the Reload page button shows. Nothing reloads by itself (a
  // reload can lose what was typed into a form).
  let offerReload = false;
  // "Did that fix it?" asks for a reload first; true once that button was used.
  let reloadDone = false;
  // Set only by a "No" to the first test in this popup: then "Test with the
  // ad lists off" shows (render() checks that it still applies).
  let offerLists = false;
  // What a page guard blocked on this page (readSignal): the pop-up card
  // offers to allow pop-ups here, the card about a copied command warns.
  let popupBlocked = false;
  // The windows it blocked, newest first: { host, site, url, click, landed, network },
  // how many more there were, and what the worker knows about each host.
  let blockedWindows = [];
  let moreWindows = 0;
  let aboutHosts = null;
  let aboutFailed = false;
  let copyBlocked = false;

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
    if (off.length) parts.push("Off: " + joinNames(off) + ".");
    if (still.length) parts.push("On: " + joinNames(still) + ".");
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

  // Are ads blocked on this page? The gecko is lit only then. The rule is
  // adsBlocked() in src/settings/features.js, the same as for the toolbar icon.
  function adsBlocked(host, allowed) {
    if (!host) return false;
    return info ? info.adsBlocked === true : listsOn() && !allowed;
  }

  // Nothing blocks ads on this page although nothing else says so: Kick with its
  // switch off, or a site whose entry has the ad lists off.
  function offHere(host) {
    return !!info && info.host === host && info.adsBlocked === false;
  }

  // The status line: [mark, words]. The mark is a tick, a power sign or none;
  // the words alone say it too.
  function statusLine(origin, host, limited, allowed, fewer) {
    if (!extensionOn()) return ["stop", builtInBlocker(host) ? "Off – built-in " + builtInBlocker(host) + " ad blocking still runs" : "Adgecko is off"];
    if (!origin) return ["none", pageChecked ? "Adgecko works on websites only" : ""];
    if (limited) return ["none", threatHere() ? "Only known bad sites are blocked here" : "Nothing is blocked here"];
    if (allowed) return builtInBlocker(host) ? ["none", "Allowed – built-in " + builtInBlocker(host) + " ad blocking still runs"] : ["stop", "Allowed – not blocking here"];
    // The "ads and trackers" switch is off. The lists never act on stream
    // sites, so the line is for ordinary sites.
    if (!listsOn() && !streamHere(host)) return ["stop", "Ad blocking is off"];
    if (offHere(host)) return ["stop", "Ad blocking is off here"];
    return ["ok", fewer ? "Protected – fewer filters here" : "Protected"];
  }

  // ---- the windows that were blocked ----

  // The page can write its address as it likes, so everything here is text, and only
  // a web address can be opened.
  const isWebAddress = (url) => {
    try {
      return /^https?:$/.test(new URL(url).protocol);
    } catch {
      return false;
    }
  };
  function windowsAllowedHere(host) {
    const o = all[KEYS.windows];
    return o && typeof o === "object" && Array.isArray(o[host]) ? o[host] : [];
  }
  // The host whose page opened the window. The card can stand on the next page of
  // the same site (forum.example.com -> shop.example.com).
  const openerOf = (w) => w.from || pageHost();
  function elsewhereFrom(w) {
    const bare = (h) => h.replace(/^www\./, "");
    return bare(openerOf(w)) === bare(pageHost()) ? "" : openerOf(w);
  }
  // What it is, in a few words: [words, can it be opened].
  function windowWords(w, allowed) {
    const other = elsewhereFrom(w);
    if (!w.host) return ["It was closed before it had an address.", false];
    const about = aboutHosts && aboutHosts[w.host];
    if (!about) return [aboutFailed ? "Adgecko couldn’t check its lists. Open this menu again." : "\u00a0", true]; // a line, so nothing moves when the answer comes
    if (about.bad) return ["Known bad site, on the list of malware and scams. It stays closed.", false];
    const what = w.network ? "Ad network: " + w.network : about.listed ? "On the ad lists" : "Not on any list";
    if (about.stays) return [what + ", so its page stays blocked. To open it anyway, use Never block in Settings.", false];
    if (allowed) return ["Always allowed from " + (other ? other + ". Click the link there again." : "this site. Click the link again."), true];
    return [(other ? "From " + other + ". " : "") + what + "." + (w.landed ? "" : " May lead elsewhere."), true];
  }
  const windowRows = new Map(); // host -> { li, host, what, open, always, w }
  function windowRow(w) {
    const make = (tag, className) => {
      const e = document.createElement(tag);
      e.className = className || "";
      return e;
    };
    const row = { li: make("li"), name: make("p", "window-host"), what: make("p", "note"), pair: make("div", "pair"), open: make("button", "secondary small"), always: make("button", "secondary small"), w };
    const front = make("span");
    const site = make("strong");
    front.textContent = w.host.endsWith(w.site) ? w.host.slice(0, w.host.length - w.site.length) : "";
    site.textContent = w.host ? w.site : "Unknown website";
    row.name.append(front, site);
    row.open.type = row.always.type = "button";
    row.open.textContent = "Open it";
    row.open.setAttribute("aria-label", "Open it: " + w.site); // begins with the words on it
    row.open.addEventListener("click", () => openWindow(row.w));
    row.always.addEventListener("click", guarded(() => allowWindow(row.w, row.always)));
    row.pair.append(row.open, row.always);
    row.li.append(row.name, row.what, row.pair);
    return row;
  }
  function renderWindows(show) {
    if (!popupList) return;
    const list = show ? blockedWindows : [];
    for (const w of list) if (!windowRows.has(w.host)) windowRows.set(w.host, windowRow(w));
    for (const [key, row] of windowRows) {
      const here = list.some((w) => w.host === key);
      if (here && !row.li.parentNode) popupList.append(row.li);
      if (!here && row.li.parentNode) popupList.removeChild(row.li);
      if (!here) continue;
      const allowed = windowsAllowedHere(openerOf(row.w)).includes(row.w.site);
      const [words, can] = windowWords(row.w, allowed);
      const known = !!(aboutHosts && aboutHosts[key]);
      row.what.textContent = words;
      row.open.hidden = !can || !isWebAddress(row.w.url);
      row.always.hidden = !can;
      row.always.textContent = allowed ? "Undo" : "Always allow";
      row.always.setAttribute("aria-label", allowed ? "Undo: do not always allow " + row.w.site : "Always allow " + row.w.site + " from " + (elsewhereFrom(row.w) || "this site"));
      // Never a button for a website that turns out to be a bad one.
      row.open.disabled = row.always.disabled = busy || !known;
    }
    popupRest.textContent = list.length && moreWindows > 0 ? "And " + moreWindows + (moreWindows > 98 ? "+" : "") + " more" : "";
  }
  // In a new tab with no way back to the page. Opened by this page, not by the
  // browser: a website then treats it like a link from anywhere, not like an
  // address that the visitor typed.
  function openWindow(w) {
    if (!isWebAddress(w.url)) return;
    chrome.runtime.sendMessage({ source: "adgecko-general", type: "visitorOpens", host: w.host, tabId: tabId() }, () => void chrome.runtime.lastError);
    window.open(w.url, "_blank", "noopener,noreferrer");
  }
  // One domain, from the host whose page opened the window. The pop-up guard reads it at once.
  async function allowWindow(w, button) {
    const host = openerOf(w);
    if (!host || !w.site) return null;
    await load();
    const stored = all[KEYS.windows];
    const map = stored && typeof stored === "object" ? JSON.parse(JSON.stringify(stored)) : {};
    const list = windowsAllowedHere(host);
    const next = list.includes(w.site) ? list.filter((d) => d !== w.site) : list.concat(w.site);
    if (next.length) map[host] = next;
    else delete map[host];
    await save({ [KEYS.windows]: map });
    render();
    return button;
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
    const works = !!origin && on && !limited; // Fix and Allow can do something

    if (brandIcon) brandIcon.dataset.lit = !settled ? "wait" : adsBlocked(host, allowed) ? "on" : "off";
    siteHost.textContent = host || (pageChecked ? "No website found" : "Checking this page…");
    siteHost.dataset.long = host.length > 22 ? "true" : "false";
    const [mark, words] = statusLine(origin, host, limited, allowed, fixed || !!pending);
    siteStatus.textContent = words;
    if (statusMark) statusMark.dataset.mark = mark;

    // What is switched off in settings can be switched on right here.
    const listsOff = works && !listsOn() && !streamHere(host);
    if (turnOn) {
      turnOn.hidden = !(!on || listsOff);
      turnOn.textContent = on ? "Turn ad blocking on" : "Turn on";
      turnOn.disabled = busy;
    }

    // What a page guard blocked. Allow keeps the clipboard guard on, so that
    // card shows on an allowed site too.
    if (copyCard) copyCard.hidden = !copyBlocked;
    if (popupCard) {
      const popupsAllowed = works && !allowed && !pending && popupsAllowedHere(host);
      const offer = works && !allowed && !pending && !popupsAllowed && popupBlocked && popupGuardHere(host);
      // With the guard off in settings there is no switch to offer, but the
      // card still says what the dot was about.
      const blocked = popupBlocked && works && !allowed && !pending && !fixed;
      const listed = blocked && !popupsAllowed && blockedWindows.length > 0;
      popupCard.hidden = !(popupsAllowed || blocked);
      popupTitle.textContent = popupsAllowed ? "Pop-ups are allowed here" : !blocked ? "" : listed && blockedWindows[0].click ? "Blocked on your click" : "Pop-up blocked";
      renderWindows(listed);
      popupNote.textContent = popupsAllowed
        ? (popupBlocked ? "Click the link on the page again." : "")
        : offer && !listed ? "Wanted it? Allow pop-ups, then click the link again." : "";
      allowPopups.textContent = popupsAllowed ? "Block pop-ups again" : listed ? "Allow all pop-ups here" : "Allow pop-ups here";
      allowPopups.hidden = !(popupsAllowed || offer);
      allowPopups.disabled = busy;
    }
    // The first card of all goes when there is something to read above it.
    if (welcome && (copyBlocked || popupBlocked)) welcome.hidden = true;

    // "Something broke?": the button, the question, the kept fix, or what a
    // "No" showed. Before the page has answered, the button stands there
    // greyed out, so nothing jumps under the mouse a moment later.
    const canFix = works && !allowed && fixIds().length > 0;
    const starts = !pending && !fixed && !after;
    if (fixCard) fixCard.hidden = (settled || !on) && !pending && !fixed && !after && !canFix;
    if (fixStart) fixStart.hidden = !starts;
    fixSite.hidden = !!pending || fixed;
    fixSite.disabled = !canFix || busy;
    if (fixHint) fixHint.textContent = copyBlocked ? HINT_FIX_COPIED : listsOff ? "" : HINT_FIX;
    if (fixKept) fixKept.hidden = !fixed;
    if (undoFixButton) {
      undoFixButton.hidden = !fixed;
      undoFixButton.disabled = busy;
    }
    fixAsk.hidden = !pending;
    if (fixScope) fixScope.textContent = pending ? scopeLine(host) : "";
    if (fixAskNote) fixAskNote.textContent = pending && pending.lists ? ASK_LISTS : ASK;
    if (fixReload) fixReload.dataset.quiet = reloadDone ? "true" : "false";
    const next = !!after && offerLists && !pending && listsTestable(origin, host);
    if (fixLists) {
      fixLists.hidden = !next;
      fixLists.disabled = busy;
    }
    if (fixAfter) fixAfter.textContent = after ? after[0] : "";
    fixNote.textContent = after ? after[1] : "";

    // One button at most is filled: the next step. Allow is the filled one
    // when nothing else is next, but not after a trick of the page.
    const reload = !!(offerReload && origin && !pending && tabId() !== null);
    if (reloadPage) {
      reloadPage.hidden = !reload;
      reloadPage.dataset.quiet = next ? "true" : "false";
    }
    if (said) said.textContent = reload ? "Reload the page to see the change." : "";
    allowSite.disabled = !works;
    // Not next to the second question: its "No" brings the blocking back.
    allowSite.hidden = (pageChecked || !on) && (!works || !!(pending && pending.lists));
    // No aria-pressed: the label names the action and changes, and the
    // status line gives the state ("Block again, pressed" read as blocking).
    // data-allowed and data-quiet only give the outlined look (popup.css).
    allowSite.dataset.allowed = allowed ? "true" : "false";
    allowSite.dataset.quiet = !allowed && (reload || next || !!pending || copyBlocked || listsOff || offHere(host)) ? "true" : "false";
    allowSite.textContent = allowed ? "Block again" : "Allow this site";

    // Pages open from before the extension loaded have no content script to ask.
    pageStatus.textContent = saveError || (!origin && on && pageChecked ? "Already on a website? Reload the page." : "");
    // The browser's own "blocked by an extension" page has no address the
    // popup can read, so the way out (the settings page) is offered on every
    // page without one.
    if (openAllowDomain) openAllowDomain.hidden = !!origin || !pageChecked;

    // The words come from the worker (listLines in src/settings/features.js).
    const lines = (info && info.lines) || { lists: "", badSites: "" };
    if (listsStatus) listsStatus.textContent = lines.lists;
    if (feedStatus) feedStatus.textContent = lines.badSites;
    if (versionLine) versionLine.textContent = packagedVersion();
  }

  function load() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(Object.keys(DEFAULTS).concat([KEYS.settings, KEYS.overrides, KEYS.fix, KEYS.welcomed, KEYS.theme, KEYS.windows]), (got) => {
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

  // The magenta dot: the worker says what a page guard blocked on this page
  // and takes the dot away (the visitor has now seen it).
  async function readSignal() {
    if (!activeTab || typeof activeTab.id !== "number") return;
    const res = await notifyBackground("tabSignal", { tabId: activeTab.id, host: pageHost() });
    const kind = res && res.ok && res.signal ? res.signal.kind : "";
    copyBlocked = kind === "clipboard";
    blockedWindows = kind && Array.isArray(res.signal.windows) ? res.signal.windows : [];
    moreWindows = kind ? res.signal.more || 0 : 0;
    popupBlocked = kind === "popup" || blockedWindows.length > 0;
  }
  // The worker reads its lists, which takes a moment: the card stands there already.
  async function readAbout() {
    const hosts = blockedWindows.map((w) => w.host).filter(Boolean);
    if (!hosts.length) return;
    const res = await notifyBackground("describeWindows", { hosts });
    aboutFailed = !res || !res.ok;
    if (!aboutFailed) aboutHosts = res.about;
    render();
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
        focusOn(target);
      }
    };
  }

  // A button that goes away takes the keyboard focus with it: hand it on.
  function focusOn(target) {
    try {
      if (target && !target.hidden && !target.disabled) target.focus();
    } catch {
      // fake DOM
    }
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
    after = null;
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
    after = null;
    reloadDone = false;
    await save(...fixWrite(fixes, { [KEYS.overrides]: o }));
    await refreshInfo();
    render();
    applyRules();
    return fixReload;
  }));

  function pageHost() {
    const origin = currentOrigin();
    return origin ? hostOfOrigin(origin) : "";
  }

  fixYes.addEventListener("click", async () => {
    after = null;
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
    after = !(saved && changed) ? null : lists ? [AFTER_LISTS[0], AFTER_LISTS[1].replace("{host}", host).replace("{addons}", ADDONS_PAGE)] : offerLists ? AFTER_FIX_NEXT : AFTER_FIX;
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
      after = null;
      reloadDone = false;
      if (await save(...fixWrite(fixes, { [KEYS.overrides]: o }))) offerLists = false;
      await refreshInfo();
      render();
      applyRules();
      return fixReload;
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
      after = null;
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
      after = null;
      await save({ [KEYS.overrides]: o });
      await refreshInfo();
      render();
      applyRules();
      return allowPopups;
    }));
  }

  // "Turn on" / "Turn the ad lists on": that one switch of the settings page,
  // the others stay as they are.
  if (turnOn) {
    turnOn.addEventListener("click", guarded(async () => {
      const old = all[KEYS.settings] && typeof all[KEYS.settings] === "object" ? all[KEYS.settings] : {};
      const settings = extensionOn()
        ? Object.assign({}, old, { features: Object.assign({}, old.features, { network: true }) })
        : Object.assign({}, old, { enabled: true });
      if (await save({ [KEYS.settings]: settings })) offerReload = true;
      await refreshInfo();
      render();
      applyRules();
      return reloadPage;
    }));
  }

  // Reloaded: the button steps back, and what comes after it is next.
  if (fixReload) {
    fixReload.addEventListener("click", () => {
      reloadTab();
      reloadDone = true;
      render();
    });
  }
  if (reloadPage) {
    reloadPage.addEventListener("click", () => {
      reloadTab();
      offerReload = false;
      render();
      focusOn(allowSite);
    });
  }

  // Opens the settings page at the Never block box. tabs.create needs no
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
      focusOn(fixCard.hidden || fixSite.hidden ? allowSite : fixSite);
    });
  }

  (async function init() {
    // A busy page answers late, so show the stored state before asking it.
    await load();
    applyTheme();
    if (copyKeys && typeof navigator !== "undefined" && /^Mac/.test(navigator.platform)) copyKeys.textContent = "Cmd+C";
    // One small "You're protected" card on the first website, never again.
    let first = !!welcome && all[KEYS.welcomed] !== true && extensionOn();
    if (first) welcome.hidden = false;
    render();
    await queryActiveTab();
    pageChecked = true;
    if (first && !currentOrigin()) {
      first = false; // it waits for a website
      welcome.hidden = true;
    }
    // Both answers before the page is drawn, so no card pushes a button away
    // from under the mouse.
    await Promise.all([refreshInfo(), readSignal()]);
    settled = true;
    render();
    readAbout();
    applyRules();
    if (first) {
      await save({ [KEYS.welcomed]: true });
      saveError = ""; // nothing the visitor did or can retry
    }
  })();
})();
