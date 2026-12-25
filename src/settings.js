// Settings page (options_ui): the main switch, every site that differs from the
// others in one list, the look, the filter lists, one switch for each feature of
// src/settings/features.js, and what only helps with a problem, folded away
// (YouTube start times, the full text of the last list update). Writes only the
// small keys settings / siteOverrides / threatAllowDomains / uiTheme /
// windowAllow / iconBreathes / ytStartTimes; the worker does the rest. No remote code, no eval, text only.
(function () {
  const F = globalThis.GeckoFeatures;
  const TC = globalThis.GeckoThreatCompile;
  const $ = (id) => document.getElementById(id);
  const ST = F.startTimes;
  const KEYS = ["settings", "siteOverrides", "threatAllowDomains", "feedState", "generalListStatus", "generalListUpdatedAt", "uiTheme", "windowAllow", "iconBreathes", ST.KEY];
  const THEMES = ["auto", "purple", "contrast"];
  let stored = {};

  const get = () => new Promise((resolve) => chrome.storage.local.get(KEYS, (s) => {
    void chrome.runtime.lastError;
    resolve(s || {});
  }));
  // Resolves to true when it is stored. A switch that shows its own state needs
  // no "Saved"; only a failure has something to say.
  const set = (patch) => new Promise((resolve) => chrome.storage.local.set(patch, () => {
    const err = chrome.runtime.lastError;
    $("status").textContent = err ? "Could not save. Try again." : "";
    resolve(!err);
  }));
  const send = (type) => new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ source: "adgecko-general", type }, (r) => {
        void chrome.runtime.lastError;
        resolve(r || null);
      });
    } catch {
      resolve(null);
    }
  });
  const el = (tag, text, className) => {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (className) e.className = className;
    return e;
  };
  const show = (id, text) => {
    if ($(id).textContent !== text) $(id).textContent = text;
  };

  // The Firefox build shows this same page (docs/firefox.md, section 1). There the
  // add-ons page is about:addons. Test: test/settings-page.test.js.
  const ADDONS_PAGE = (() => {
    try {
      return String(chrome.runtime.getURL("")).startsWith("moz-extension:") ? "about:addons" : "chrome://extensions";
    } catch {
      return "chrome://extensions";
    }
  })();

  // Every read-modify-write runs in one queue and reads fresh storage first.
  // Two changes that overlap a slow write (the worker writes big list data
  // at the same time) then both stay; before, the second one was built from
  // the old snapshot and wrote the first one away.
  let writes = Promise.resolve();
  function queued(step) {
    const run = writes.then(async () => {
      stored = await get();
      await step();
      await load();
    });
    writes = run.catch(() => {});
    return run;
  }

  // ---- the main switch and the switches of the features ----

  // The caller reads the control's value at click time: a new drawing from an
  // earlier write can change the box before this step runs.
  function saveSettings(change) {
    return queued(async () => {
      const s = F.normalizeSettings(stored.settings);
      change(s);
      await set({ settings: s });
    });
  }

  // Which switch stands where, in this order. The words are the labels in
  // src/settings/features.js. Features that cannot be switched have none.
  const PLACES = {
    "features-web": ["network", "threatTier", "cosmetic", "guardPopups", "guardClipboard", "adblockWalls"],
    "features-video": ["twitchDisplay", "kick", "youtubeWatchdog"],
    // What hides the ads in the YouTube feed always runs (src/youtube-ads.css), so
    // that switch only helps to find a problem.
    "features-more": ["youtubeCosmetic", "fakeReplies", "threatFeed"],
  };
  const switches = new Map(); // feature id -> its checkbox, built once

  function buildSwitches() {
    for (const [place, ids] of Object.entries(PLACES)) {
      for (const id of ids) {
        const input = el("input", null, "switch");
        input.type = "checkbox";
        input.setAttribute("role", "switch");
        input.dataset.feature = id;
        input.addEventListener("change", () => {
          const on = input.checked;
          return saveSettings((s) => { s.features[id] = on; });
        });
        const row = el("label", null, "row");
        row.append(el("span", F.byId(id).label), input);
        $(place).append(row);
        switches.set(id, input);
      }
    }
  }

  // The signed feed of bad sites is dormant until it is set up (docs/feed-setup.md).
  function feedIsSetUp() {
    const { status } = stored.feedState || {};
    return !!status && status !== "dormant";
  }

  // Changed in place: every save and every storage write ends up here, and new
  // boxes would throw the keyboard focus back to the top of the page.
  function renderSwitches() {
    const s = F.normalizeSettings(stored.settings);
    $("master").checked = s.enabled;
    for (const [id, input] of switches) {
      input.checked = !!s.features[id];
      input.disabled = !s.enabled;
    }
    switches.get("threatFeed").parentNode.hidden = !feedIsSetUp();
    // Lit as on the toolbar: while the ad lists are on.
    $("brand-icon").dataset.lit = F.legacyMirror(stored.settings).generalEnabled ? "on" : "off";
    show("master-note", s.enabled ? "" : "Off. The built-in ad blocking on Twitch and YouTube still runs. To stop that too, turn Adgecko off in " + ADDONS_PAGE + ".");
  }

  // ---- your sites ----

  // The switches that "Fix this site" in the popup turns off (same list as popup.js).
  const FIXABLE = ["cosmetic", "guardClipboard", "guardPopups", "youtubeCosmetic", "twitchDisplay"];
  // What a row says, what its button does, and what it says afterwards.
  const KINDS = {
    allowed: { what: "Allowed", button: "Block again", done: "Blocked again" },
    popups: { what: "Pop-ups allowed", button: "Block pop-ups", done: "Pop-ups blocked again" },
    fixed: { what: "Fixed, fewer filters", button: "Undo fix", done: "Fix undone" },
    other: { button: "Reset", done: "Reset" },
    never: { what: "Never blocked, no bad-site check", button: "Remove", done: "Removed" },
  };

  function kindOf(entry) {
    const features = Object.entries(entry.features || {});
    if (entry.enabled === false) return "allowed";
    if (features.length === 1 && features[0][0] === "guardPopups" && features[0][1] === false) return "popups";
    if (features.length && features.every(([id, on]) => FIXABLE.includes(id) && on === false)) return "fixed";
    return "other";
  }
  const wordsOf = (entry) => Object.entries(entry.features || {}).map(([id, on]) => F.byId(id).label + ": " + (on ? "on" : "off")).join(", ");
  const allowedDomains = () => (Array.isArray(stored.threatAllowDomains) ? [...new Set(stored.threatAllowDomains)] : []);

  // "Always allow" on the popup's card: { site: [domains whose windows may open] }.
  function allowedWindows() {
    const out = {};
    for (const [host, list] of Object.entries(stored.windowAllow && typeof stored.windowAllow === "object" ? stored.windowAllow : {})) {
      const domains = Array.isArray(list) ? [...new Set(list.filter(F.isHostName))] : [];
      if (F.isHostName(host) && domains.length) out[host] = domains;
    }
    return out;
  }
  function lessMovement() {
    try {
      return matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      return false;
    }
  }
  const setWindow = (host, to, on) => {
    const map = allowedWindows();
    const rest = (map[host] || []).filter((d) => d !== to);
    map[host] = on ? rest.concat(to) : rest;
    if (!map[host].length) delete map[host];
    return set({ windowAllow: map });
  };

  // What was taken away on this page and can be put back while the page is open:
  // row key -> { host, was (its entry in siteOverrides, or null for a domain), what }.
  const gone = new Map();

  function siteRows() {
    const rows = [];
    for (const [host, entry] of Object.entries(F.normalizeOverrides(stored.siteOverrides))) {
      const kind = kindOf(entry);
      rows.push({ key: "site " + host, host, kind, what: KINDS[kind].what || wordsOf(entry), button: KINDS[kind].button });
    }
    for (const [host, domains] of Object.entries(allowedWindows())) {
      for (const to of domains) rows.push({ key: "window " + host + " " + to, host, to, kind: "window", what: "Opens windows to " + to, button: "Block again" });
    }
    for (const host of allowedDomains()) rows.push({ key: "domain " + host, host, kind: "never", what: KINDS.never.what, button: KINDS.never.button });
    const keys = new Set(rows.map((r) => r.key));
    for (const [key, g] of gone) {
      if (keys.has(key)) gone.delete(key); // that site was changed again, here or in the popup
      else rows.push({ key, host: g.host, to: g.to, kind: "gone", what: g.what, button: "Undo" });
    }
    return rows.sort((a, b) => (a.host + " " + a.key < b.host + " " + b.key ? -1 : 1));
  }

  // The row is the one that was on screen at the click; the step reads fresh storage.
  function pressRow({ key, host, to, kind }) {
    return queued(async () => {
      const sites = F.normalizeOverrides(stored.siteOverrides);
      const domains = allowedDomains();
      const back = kind === "gone" ? gone.get(key) : null;
      if (kind === "gone") {
        if (!back) return;
        const saved = to ? await setWindow(host, to, true) : back.was ? await set({ siteOverrides: Object.assign(sites, { [host]: back.was }) }) : await set({ threatAllowDomains: domains.concat(host) });
        if (saved) gone.delete(key);
        show("sites-said", host + ": " + (saved ? "as before" : ""));
        return;
      }
      if (kind === "window") {
        if (!await setWindow(host, to, false)) return;
        gone.set(key, { host, to, was: null, what: "Windows to " + to + " blocked again" });
        show("sites-said", host + ": windows to " + to + " blocked again");
        return;
      }
      let was = null;
      if (kind === "never") {
        if (!await set({ threatAllowDomains: domains.filter((d) => d !== host) })) return;
      } else {
        if (!sites[host]) return;
        was = structuredClone(sites[host]);
        const entry = sites[host];
        if (kind === "allowed") delete entry.enabled;
        else if (kind === "other") delete sites[host];
        else for (const id of FIXABLE) if (entry.features[id] === false) delete entry.features[id];
        if (entry.features && !Object.keys(entry.features).length) delete entry.features;
        if (!Object.keys(entry).length) delete sites[host];
        if (!await set({ siteOverrides: sites })) return;
      }
      // A site with something left (Allowed and Fixed) shows that instead.
      if (kind === "never" || !sites[host]) gone.set(key, { host, was, what: KINDS[kind].done });
      show("sites-said", host + ": " + KINDS[kind].done);
    });
  }

  const focused = () => {
    try {
      return document.activeElement || null;
    } catch {
      return null;
    }
  };
  const focus = (node) => {
    try {
      if (node && node.focus) node.focus();
    } catch {
      // nothing to focus
    }
  };

  // Rows are kept by key and changed in place, so a storage write never replaces
  // the button that has the keyboard focus. When the row with the focus goes away
  // (a change in the popup), the focus moves to the next row, or the one before.
  const shown = new Map(); // row key -> { li, what, button, row }
  let empty = null;
  function renderSites() {
    const list = $("site-list");
    const rows = siteRows();
    const keys = rows.map((r) => r.key);
    const active = focused();
    const old = [...shown.keys()];
    let next = null;
    let lost = false;
    for (const [i, key] of old.entries()) {
      if (keys.includes(key)) continue;
      const s = shown.get(key);
      if (active && s.button === active) {
        lost = true;
        next = old.slice(i + 1).find((k) => keys.includes(k)) || old.slice(0, i).reverse().find((k) => keys.includes(k)) || null;
      }
      list.removeChild(s.li);
      shown.delete(key);
    }
    for (const row of rows) {
      let s = shown.get(row.key);
      if (!s) {
        s = { li: el("li"), what: el("span", null, "what"), button: el("button", null, "secondary small") };
        s.button.type = "button";
        s.button.addEventListener("click", () => pressRow(s.row));
        s.li.append(el("span", row.host, "host"), s.what, s.button);
        shown.set(row.key, s);
        list.append(s.li);
      }
      if (!s.row || s.row.what !== row.what) s.what.textContent = row.what;
      if (!s.row || s.row.button !== row.button) {
        s.button.textContent = row.button;
        // The name says which site: "Remove example.com", not five times "Remove".
        s.button.setAttribute("aria-label", row.to ? row.button + ": windows from " + row.host + " to " + row.to : row.button + " " + row.host);
      }
      s.row = row;
    }
    // Moved only when the order is wrong: a move can drop the focus.
    const want = keys.map((k) => shown.get(k).li);
    if ([...list.children].filter((n) => n !== empty).some((n, i) => n !== want[i])) {
      const keep = focused();
      list.append(...want);
      if (keep && keep !== focused()) focus(keep);
    }
    if (!rows.length && !empty) {
      empty = el("li", "None yet. A site that you allow or fix in the popup shows here.");
      empty.tabIndex = -1; // for the focus when the last row goes
      list.append(empty);
    } else if (rows.length && empty) {
      list.removeChild(empty);
      empty = null;
    }
    if (lost) focus(next ? shown.get(next).button : empty);
  }

  // "Never block": the site and everything under it, also for the bad-site lists,
  // on every page (docs/threat-tier.md). For the browser's own "blocked by an
  // extension" page, where the popup cannot see which site it is.
  async function neverBlock() {
    const { domain, reason } = TC.userDomainReason($("allow-domain").value);
    if (!domain) {
      show("allow-said", reason === "not a domain name"
        ? "Type a site name, for example example.com."
        : "Many sites share that name. Add the one site instead, for example name.github.io.");
      return;
    }
    $("allow-domain").value = "";
    await queued(async () => {
      const list = allowedDomains();
      if (list.includes(domain)) show("allow-said", domain + " is already in the list.");
      else if (await set({ threatAllowDomains: list.concat(domain) })) show("allow-said", "Adgecko never blocks " + domain + " now. Reload the blocked page.");
      else $("allow-domain").value = domain;
    });
  }

  // ---- look ----

  // This page wears the same look as the popup ("auto" = no attribute: purple, or
  // high contrast when the system asks for it).
  function applyTheme(t) {
    const root = document.documentElement;
    if (t === "purple" || t === "contrast") root.setAttribute("data-theme", t);
    else root.removeAttribute("data-theme");
  }
  function renderLook() {
    const theme = THEMES.includes(stored.uiTheme) ? stored.uiTheme : "auto";
    for (const t of THEMES) $("look-" + t).checked = t === theme;
    applyTheme(theme);
    // Until it is picked here, the system's wish for less movement counts.
    $("icon-breathes").checked = typeof stored.iconBreathes === "boolean" ? stored.iconBreathes : !lessMovement();
  }

  // ---- filter lists ----

  let checking = false;
  let listProblem = "";
  function renderLists() {
    const text = stored.generalListStatus || "Built-in lists, checked every 3 hours.";
    const at = stored.generalListUpdatedAt ? " Last update: " + new Date(stored.generalListUpdatedAt).toLocaleString() + "." : "";
    show("lists-status", checking ? "Checking…" : listProblem || F.listLines(stored, Date.now()).lists);
    const feed = stored.feedState || {};
    show("lists-detail", text + at + (feedIsSetUp() && feed.text ? " " + feed.text : ""));
    // Not `disabled`: that drops the keyboard focus from the button.
    for (const id of ["update-lists", "revert-lists"]) $(id).setAttribute("aria-disabled", String(checking));
    // Downloaded lists are in use, also after a way back that failed.
    $("revert-lists").hidden = !/^(?:Lists updated|Revert failed)/.test(text);
  }

  // ---- YouTube start times ----

  function renderStartTimes() {
    const st = ST.normalize(stored[ST.KEY]);
    $("yt-start-on").checked = st.on;
    $("yt-start-log").hidden = !st.on && !st.log.length;
    show("yt-start-summary", (st.on ? "Recording. " : "Not recording. ") + ST.summary(st.log));
  }

  async function load() {
    stored = await get();
    renderSwitches();
    renderSites();
    renderLook();
    renderLists();
    renderStartTimes();
  }

  buildSwitches();
  $("master").addEventListener("change", () => {
    const on = $("master").checked;
    return saveSettings((s) => { s.enabled = on; });
  });
  $("allow-form").addEventListener("submit", (e) => {
    e.preventDefault();
    return neverBlock();
  });
  for (const t of THEMES) {
    $("look-" + t).addEventListener("change", async () => {
      applyTheme(t);
      await set({ uiTheme: t });
    });
  }
  $("icon-breathes").addEventListener("change", () => set({ iconBreathes: $("icon-breathes").checked }));
  $("update-lists").addEventListener("click", async () => {
    if (checking) return;
    checking = true;
    listProblem = "";
    renderLists();
    const r = await send("updateLists");
    checking = false;
    listProblem = r && r.ok ? "" : "Could not check. Your lists stay in use.";
    await load();
  });
  $("revert-lists").addEventListener("click", async () => {
    if (checking) return;
    const r = await send("revertLists");
    listProblem = "";
    show("revert-status", r && r.ok ? "Back to the built-in lists." : "Could not go back. Try again.");
    await load();
    if ($("revert-lists").hidden) $("update-lists").focus();
  });
  $("yt-start-on").addEventListener("change", () => {
    const on = $("yt-start-on").checked;
    return queued(async () => {
      await set({ [ST.KEY]: Object.assign(ST.normalize(stored[ST.KEY]), { on }) });
    });
  });
  $("yt-start-copy").addEventListener("click", async () => {
    const st = ST.normalize((await get())[ST.KEY]);
    let ok = false;
    try {
      await navigator.clipboard.writeText(ST.text(st.log));
      ok = true;
    } catch {
      ok = false;
    }
    show("yt-start-status", ok ? "Copied " + st.log.length + " video starts as text." : "Could not copy. Use Download instead.");
    return ok;
  });
  $("yt-start-download").addEventListener("click", async () => {
    const st = ST.normalize((await get())[ST.KEY]);
    const json = JSON.stringify({ starts: st.log, summary: ST.stats(st.log) }, null, 2) + "\n";
    try {
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "adgecko-youtube-start-times.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      show("yt-start-status", "Downloaded " + st.log.length + " video starts.");
    } catch {
      show("yt-start-status", "Could not download. Use Copy as text instead.");
    }
    return json;
  });
  $("yt-start-clear").addEventListener("click", () => queued(async () => {
    const st = ST.normalize(stored[ST.KEY]);
    st.log = [];
    if (await set({ [ST.KEY]: st })) show("yt-start-status", "Cleared the YouTube start times.");
  }));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && KEYS.some((k) => changes[k])) load();
  });

  // settings.html#allow (the popup's "Website blocked by mistake?"): the box in
  // view and the cursor in it. Once, after the first load: later loads come from
  // storage writes and must not move the focus.
  function goToAllow() {
    if (location.hash !== "#allow") return;
    $("allow-domain").scrollIntoView({ block: "center" });
    focus($("allow-domain"));
  }
  load().then(goToAllow);
  addEventListener("hashchange", goToAllow);
})();
