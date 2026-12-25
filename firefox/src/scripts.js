// Firefox script control: the NoScript part of the all-in-one Firefox build.
// Loaded in the background page after firefox/src/platform.js
// (firefox/manifest.overlay.json gives the order). Off until the user picks a
// mode (docs/firefox.md section 9).
//
// Modes, for the site in the address bar ("this site"):
//   off       every script runs (as before this file).
//   balanced  the scripts of the document's own site run, and of a site of the
//             same owner (Privacy Badger's same-owner groups and Adgecko's
//             own, firefox/rules/script-owners-own.json); scripts and
//             frames of other sites need an allow: the known services
//             (captcha, payment, sign-in, video and map embeds, library CDNs),
//             or the user's own click. uBlock Origin calls this "medium mode".
//   strict    no script runs, also not the site's own and not inline, until
//             the user allows it; only captcha, payment and sign-in services
//             are allowed. This is NoScript's default. The inline scripts are
//             stopped with a Content-Security-Policy header (script-src
//             'none') on the document; fx/noscript.js then shows the page's
//             <noscript> content.
// Order of a decision (the first that matches wins):
//   1. the filter lists (firefox/src/platform.js asks them first; an allow
//      here never lifts a list block);
//   2. the user's choice for this site (block, then allow), then for this
//      tab (allow);
//   3. the user's choice for everywhere (block, then allow). The nearer
//      choice wins: "Allow" on one site works for a host that is blocked
//      everywhere, and a block on one site for a host allowed everywhere;
//   4. own site and same owner (balanced only; a frame of the same site
//      always loads);
//   5. the known services (firefox/rules/script-allow.json, HTTPS only);
//   6. blocked.
// Never controlled: the stream sites (Twitch, YouTube, Kick: their own
// handlers), a site where the user chose "Allow this site", and everything
// while the master switch is off. Fail open: until the settings are read
// (5 seconds at most), and on any error, scripts run.
// What "site" means: the registrable domain (the public suffix list of
// src/threat/psl.js). The rules of a page are those of its top site; "own
// site" is judged against the document that loads the script, so the scripts
// of an allowed frame (a Vimeo player) are its own.
//
// UNVERIFIED in Firefox: all of this file. Tests: test/firefox-scripts.test.js.
function installGeckoFxScripts(root, api, platform) {
  const E = root.GeckoFxEngine;
  const KEY = "fxScripts"; // storage.local: the user's choices (normalize below)
  const KEY_TEMP = "fxScriptsTemp"; // storage.session: { "<tabId>": ["<top site> <site>", ...] }
  const ALLOW_FILE = "fx/rules/script-allow.json";
  const OWNERS_FILE = "fx/rules/script-owners.json";
  const OWN_OWNERS_FILE = "fx/rules/script-owners-own.json"; // kept by hand, a source for each group
  const MODES = ["off", "balanced", "strict"];
  const CSP_VALUE = "script-src 'none'";
  const READY_WAIT_MS = 5000;
  const MAX_SITES = 5000;
  const MAX_HOSTS = 500;
  const LOG_MAX = 400; // items per tab for the panel
  const PANEL = "fx/scripts.html";
  const ICONS = {
    off: "fx/icons/scripts-off.svg",
    clean: "fx/icons/scripts-on.svg",
    blocked: "fx/icons/scripts-blocked.svg",
  };

  const state = { ready: false, error: null, blocked: 0, allowed: 0, csp: 0, imported: 0, services: 0, owners: 0, ownOwners: 0 };
  let config = null; // set below, once normalize is defined
  let services = []; // [{ host, sub, paths, modes: Set, group }]
  const ownerOf = new Map(); // site -> group index
  const gate = { settings: null, overrides: null };
  const temp = new Map(); // tabId -> Set("<top site> <site>")
  const tabs = new Map(); // tabId -> { top, items: Map }

  // "moz-extension://<uuid>", from the address of a file of this add-on.
  const ownOrigin = (() => {
    try {
      const m = /^[a-z-]+:\/\/[^/]+/.exec(String(api.runtime.getURL("")));
      return m ? m[0] : "";
    } catch { return ""; }
  })();
  const site = (host) => (platform && typeof platform.site === "function" ? platform.site(host) : String(host || "").split(".").slice(-2).join("."));
  const ownerSite = (host) => (platform && typeof platform.ownerSite === "function" ? platform.ownerSite(host) : site(host));
  const originHost = (url) => {
    if (platform && typeof platform.originHost === "function") return platform.originHost(url);
    if (typeof url !== "string") return "";
    const inner = /^blob:(https?:\/\/.+)/i.exec(url);
    return E.hostOf(inner ? inner[1] : url);
  };

  function noteError(where, e) {
    state.error = where + ": " + (e && e.message ? e.message : String(e));
  }

  // ---- the user's choices -------------------------------------------------

  const cleanHost = (h) => {
    if (typeof h !== "string") return "";
    let s = h.trim().toLowerCase();
    while (s.endsWith(".")) s = s.slice(0, -1);
    return /^[a-z0-9.-]+$/.test(s) && s.includes(".") && !s.startsWith(".") && !s.includes("..") ? s : "";
  };
  const hostList = (list) => {
    const out = [];
    for (const h of Array.isArray(list) ? list : []) {
      const c = cleanHost(h);
      if (c && !out.includes(c)) out.push(c);
      if (out.length >= MAX_HOSTS) break;
    }
    return out;
  };

  // { v: 1, mode, sites: { "<site>": { mode?, allow?: [site], block?: [site] } },
  //   allowEverywhere: [host], blockEverywhere: [host] }. Anything else is dropped.
  function normalize(raw) {
    const r = raw && typeof raw === "object" ? raw : {};
    const out = { v: 1, mode: MODES.includes(r.mode) ? r.mode : "off", sites: {}, allowEverywhere: hostList(r.allowEverywhere), blockEverywhere: hostList(r.blockEverywhere) };
    const sites = r.sites && typeof r.sites === "object" ? r.sites : {};
    let n = 0;
    for (const [k, v] of Object.entries(sites)) {
      const key = cleanHost(k);
      if (!key || !v || typeof v !== "object") continue;
      const e = {};
      if (MODES.includes(v.mode)) e.mode = v.mode;
      const allow = hostList(v.allow);
      const block = hostList(v.block);
      if (allow.length) e.allow = allow;
      if (block.length) e.block = block;
      if (!Object.keys(e).length) continue;
      out.sites[key] = e;
      if (++n >= MAX_SITES) break;
    }
    return out;
  }

  config = normalize(null);

  // Why an entry would cover many sites of different people, or null: a
  // public suffix (co.uk, github.io, a.run.app) or the parent of a shared
  // platform whose subdomains belong to others (googleusercontent.com,
  // amazonaws.com). A single-service platform (live.com, github.com) is one
  // owner and is not wide. Audit of 0.3.28, MEDIUM-03: an imported or chosen
  // "github.io" allowed the scripts of every github.io site.
  const wideMemo = new Map();
  function wideReason(h) {
    if (!h) return null;
    if (wideMemo.has(h)) return wideMemo.get(h);
    const P = root.GeckoPublicSuffix;
    let why = null;
    if (P && typeof P.isPublicSuffix === "function" && P.DATA) {
      if (P.isPublicSuffix(h)) why = "a public suffix";
      else if (P.DATA.platforms.includes(h) && !P.DATA.servicePlatforms.includes(h)) why = "a shared platform";
    }
    if (wideMemo.size > 4096) wideMemo.clear();
    wideMemo.set(h, why);
    return why;
  }

  // The host or one of its parent domains is in the list. A wide entry
  // (wideReason) stands for that one host only, never for the sites under it.
  function listed(list, host) {
    if (!list || !list.length || !host) return false;
    for (const e of list) if (host === e || (host.endsWith("." + e) && !wideReason(e))) return true;
    return false;
  }

  function modeFor(topSite) {
    const e = config.sites[topSite];
    return e && e.mode ? e.mode : config.mode;
  }

  // ---- master switch, "Allow this site", stream sites -----------------------

  function controlled(topHost, docHost) {
    const F = root.GeckoFeatures;
    if (!F || gate.settings === null) return false;
    if (F.isStreamHost(topHost) || (docHost && F.isStreamHost(docHost))) return false;
    if (!F.normalizeSettings(gate.settings).enabled) return false;
    const o = F.overrideFor(F.normalizeOverrides(gate.overrides), topHost);
    return !(o && o.entry && o.entry.enabled === false);
  }

  // ---- known services and same owner ----------------------------------------

  function compileServices(file) {
    const out = [];
    for (const e of file && Array.isArray(file.entries) ? file.entries : []) {
      const host = cleanHost(e && e.host);
      if (!host || !Array.isArray(e.modes)) continue;
      const modes = new Set(e.modes.filter((m) => m === "balanced" || m === "strict"));
      if (!modes.size) continue;
      const paths = Array.isArray(e.paths) ? e.paths.filter((p) => typeof p === "string" && p.startsWith("/")) : [];
      out.push({ host, sub: e.subdomains === true, paths, modes, group: typeof e.group === "string" ? e.group : "service" });
    }
    return out;
  }

  function service(url, host, mode) {
    if (typeof url !== "string" || !url.toLowerCase().startsWith("https://")) return null;
    let path = "/";
    try { path = new URL(url).pathname; } catch { return null; }
    for (const s of services) {
      if (!s.modes.has(mode)) continue;
      if (!(host === s.host || (s.sub && host.endsWith("." + s.host)))) continue;
      if (s.paths.length && !s.paths.some((p) => path.startsWith(p))) continue;
      return s;
    }
    return null;
  }

  // file: Privacy Badger's groups ({ groups: [[site, ...], ...] }).
  // own: Adgecko's own groups ({ groups: [{ sites: [site, ...], ... }, ...] }).
  // An own group that names a site of a Privacy Badger group joins that group
  // (the first one it names); it never joins two of them.
  function loadOwners(file, own) {
    ownerOf.clear();
    const groups = file && Array.isArray(file.groups) ? file.groups : [];
    groups.forEach((g, i) => {
      if (!Array.isArray(g)) return;
      for (const d of g) { const c = cleanHost(d); if (c && !ownerOf.has(c)) ownerOf.set(c, i); }
    });
    const ownGroups = own && Array.isArray(own.groups) ? own.groups : [];
    let n = 0;
    ownGroups.forEach((g, i) => {
      const sites = g && Array.isArray(g.sites) ? g.sites.map(cleanHost).filter(Boolean) : [];
      if (sites.length < 2) return;
      let at = groups.length + i;
      for (const c of sites) if (ownerOf.has(c)) { at = ownerOf.get(c); break; }
      for (const c of sites) if (!ownerOf.has(c)) ownerOf.set(c, at);
      n++;
    });
    state.ownOwners = n;
    return groups.length;
  }

  function sameOwner(a, b) {
    const x = ownerOf.get(a);
    return x !== undefined && x === ownerOf.get(b);
  }

  // ---- the decision -----------------------------------------------------------

  // q: { url, host, type: "script" | "sub_frame", doc (host of the document
  // that loads it), top (host of the page), tabId }.
  // Returns { block, reason, group? }. reason: off, list, your-block, rule,
  // tab, everywhere, own, owner, service, strict-own, blocked.
  function judge(q) {
    if (!q.host || !q.top || !controlled(q.top, q.doc)) return { block: false, reason: "off" };
    const topSite = site(q.top);
    const mode = modeFor(topSite);
    if (mode === "off") return { block: false, reason: "off" };
    const reqSite = site(q.host);
    const reqOwner = ownerSite(q.host);
    const docOwner = ownerSite(q.doc || q.top);
    const rules = config.sites[topSite] || {};
    // The nearer choice first: this site, this tab, then everywhere. (Until
    // 0.3.28 a block everywhere came before an allow for the site or the tab,
    // so the panel's Allow buttons did nothing on such a row.)
    if (listed(rules.block, q.host)) return { block: true, reason: "your-block" };
    if (listed(rules.allow, q.host)) return { block: false, reason: "rule" };
    const t = temp.get(q.tabId);
    if (t && t.has(topSite + " " + reqSite)) return { block: false, reason: "tab" };
    if (listed(config.blockEverywhere, q.host)) return { block: true, reason: "your-block" };
    if (listed(config.allowEverywhere, q.host)) return { block: false, reason: "everywhere" };
    const own = reqOwner === docOwner;
    if (own && q.type === "sub_frame") return { block: false, reason: "own" };
    if (mode === "balanced") {
      if (own) return { block: false, reason: "own" };
      if (sameOwner(docOwner, reqOwner)) return { block: false, reason: "owner" };
    }
    const s = service(q.url, q.host, mode);
    if (s) return { block: false, reason: "service", group: s.group };
    if (own) return { block: true, reason: "strict-own" };
    return { block: true, reason: "blocked" };
  }

  // The page and the document of a request, as hosts.
  function where(details) {
    const up = Array.isArray(details.frameAncestors) ? details.frameAncestors : [];
    const topUrl = up.length && up[up.length - 1] && up[up.length - 1].url ? up[up.length - 1].url : details.documentUrl;
    let doc = originHost(details.documentUrl) || originHost(details.originUrl);
    // A document with no address of its own (about:srcdoc, data:, blob:null/): the
    // nearest document above it that has one.
    for (let i = 0; !doc && i < up.length; i++) doc = originHost(up[i] && up[i].url);
    return { top: originHost(topUrl) || doc, doc };
  }

  // ---- the log of each tab, for the panel ----------------------------------

  function tabLog(tabId, top) {
    let t = tabs.get(tabId);
    if (!t || t.top !== top) {
      t = { top, items: new Map() };
      tabs.set(tabId, t);
    }
    return t;
  }

  function note(tabId, top, item) {
    if (!Number.isInteger(tabId) || tabId < 0 || !top) return;
    const t = tabLog(tabId, top);
    const key = item.type + " " + item.host + " " + item.doc;
    const had = t.items.get(key);
    if (had) Object.assign(had, item, { n: had.n + 1 });
    else if (t.items.size < LOG_MAX) t.items.set(key, Object.assign({ n: 1 }, item));
    showButton(tabId);
  }

  function counts(tabId) {
    const t = tabs.get(tabId);
    let blocked = 0;
    let allowed = 0;
    if (t) for (const it of t.items.values()) { if (it.block) blocked++; else if (it.reason !== "off") allowed++; }
    return { blocked, allowed };
  }

  const quiet = (call) => {
    try {
      const p = call();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch { /* this Firefox has not the call */ }
  };

  function showButton(tabId) {
    const P = api.pageAction;
    if (!P) return;
    const t = tabs.get(tabId);
    const mode = t ? modeFor(site(t.top)) : config.mode;
    const c = counts(tabId);
    const off = !t || mode === "off" || !controlled(t.top, t.top);
    const icon = off ? ICONS.off : c.blocked ? ICONS.blocked : ICONS.clean;
    const title = off ? "Adgecko scripts: not controlled on this site"
      : "Adgecko scripts (" + mode + "): " + c.blocked + " blocked, " + c.allowed + " allowed";
    quiet(() => P.setIcon({ tabId, path: icon }));
    quiet(() => P.setTitle({ tabId, title }));
  }

  // ---- the request hooks --------------------------------------------------------

  // The answer of work() once the settings are read, or `late` after
  // READY_WAIT_MS. After the limit the request went on without us, so work()
  // does not run at all then (it would count and log a block that never was).
  function afterReady(work, late) {
    if (state.ready) return work();
    let over = false;
    return Promise.race([
      ready.then(() => (over ? late : work())),
      new Promise((resolve) => setTimeout(() => { over = true; resolve(late); }, READY_WAIT_MS)),
    ]).catch(() => late);
  }

  // Called by firefox/src/platform.js for each request after the filter lists.
  // info.listBlocked: the lists cancel it already (logged only).
  function onRequest(details, info) {
    const type = details.type;
    if (type === "main_frame") {
      if (Number.isInteger(details.tabId) && details.tabId >= 0) {
        const id = details.tabId;
        tabs.delete(id);
        tabLog(id, E.hostOf(details.url));
        // The button of a new page: "active" on a controlled site, also when
        // nothing is blocked there (it stayed grey until the first item).
        if (state.ready) showButton(id);
        else ready.then(() => showButton(id));
      }
      return undefined;
    }
    if (type !== "script" && type !== "sub_frame") return undefined;
    const host = E.hostOf(details.url);
    if (!host) return undefined;
    const run = () => {
      try {
        const w = where(details);
        if (!w.top) return undefined;
        if (info && info.listBlocked) {
          note(details.tabId, w.top, { type, host, doc: w.doc, block: true, reason: "list" });
          return undefined;
        }
        const v = judge({ url: details.url, host, type, doc: w.doc, top: w.top, tabId: details.tabId });
        note(details.tabId, w.top, { type, host, doc: w.doc, url: details.url, block: v.block, reason: v.reason, group: v.group });
        if (!v.block) { if (v.reason !== "off") state.allowed++; return undefined; }
        state.blocked++;
        return { cancel: true };
      } catch (e) {
        noteError("script check", e);
        return undefined;
      }
    };
    return afterReady(run, undefined);
  }

  // Strict mode: the inline scripts of a document that is not allowed are
  // stopped by a Content-Security-Policy header. Firefox applies every CSP
  // header of a response, so the site's own policy stays as it is.
  // Returns null (no policy) or { top, host, reason }.
  function documentVerdict(details) {
    const host = E.hostOf(details.url);
    if (!host) return null;
    const top = details.type === "main_frame" ? host : where(details).top;
    if (!top || !controlled(top, host)) return null;
    if (modeFor(site(top)) !== "strict") return null;
    // The document's own scripts are judged as one of its scripts.
    const v = judge({ url: details.url, host, type: "script", doc: host, top, tabId: details.tabId });
    return v.block ? { top, host, reason: v.reason } : null;
  }
  const documentBlocked = (details) => !!documentVerdict(details);

  // The documents that got the policy header: "<tabId>:<frameId>" -> the
  // document's address without its #part. fx/noscript.js shows <noscript>
  // only in such a document (audit of 0.3.28, MEDIUM-04): a page that a
  // service worker served from its cache, or that loaded while the background
  // page was still starting, never got the header, and its <noscript> content
  // could hold scripts that would run. A new response in the frame takes the
  // old entry away before anything else.
  const CSP_SENT_MAX = 2000;
  const cspSent = new Map();
  const frameKey = (tabId, frameId) => (Number.isInteger(tabId) && Number.isInteger(frameId) ? tabId + ":" + frameId : "");
  const docAddress = (url) => String(url || "").split("#")[0];

  function onHeadersReceived(details) {
    if (!details || (details.type !== "main_frame" && details.type !== "sub_frame")) return undefined;
    const key = frameKey(details.tabId, details.frameId);
    if (key) cspSent.delete(key);
    const go = () => {
      try {
        const v = documentVerdict(details);
        if (!v) return undefined;
        if (key) {
          if (cspSent.size >= CSP_SENT_MAX) cspSent.delete(cspSent.keys().next().value);
          cspSent.set(key, docAddress(details.url));
        }
        state.csp++;
        // One item for the document's own (inline) scripts, so the button and
        // the panel show that something is blocked on a page with no script
        // files, and the panel has a row to allow it from.
        note(details.tabId, v.top, { type: "inline", host: v.host, doc: v.host, url: details.url, block: true, reason: v.reason });
        const headers = Array.isArray(details.responseHeaders) ? details.responseHeaders.slice() : [];
        headers.push({ name: "Content-Security-Policy", value: CSP_VALUE });
        return { responseHeaders: headers };
      } catch (e) {
        noteError("script policy", e);
        return undefined;
      }
    };
    return afterReady(go, undefined);
  }

  // ---- changes --------------------------------------------------------------

  async function save() {
    try {
      await api.storage.local.set({ [KEY]: config });
    } catch (e) {
      noteError("save", e);
    }
  }

  async function saveTemp() {
    const S = api.storage && api.storage.session;
    if (!S) return;
    const out = {};
    for (const [id, set] of temp) out[id] = Array.from(set);
    try { await S.set({ [KEY_TEMP]: out }); } catch (e) { noteError("save tab rules", e); }
  }

  function siteEntry(topSite) {
    if (!config.sites[topSite]) config.sites[topSite] = {};
    return config.sites[topSite];
  }

  function dropEmpty(topSite) {
    const e = config.sites[topSite];
    if (!e) return;
    for (const k of ["allow", "block"]) if (Array.isArray(e[k]) && !e[k].length) delete e[k];
    if (!Object.keys(e).length) delete config.sites[topSite];
  }

  // The list without the site and without each host of it (an imported entry
  // can be one host, bad.example.com, where the panel names example.com).
  const without = (list, h) => (Array.isArray(list) ? list.filter((x) => x !== h && !x.endsWith("." + h)) : []);

  // One change from the panel or the settings page. Returns the new config.
  async function change(op) {
    const o = op && typeof op === "object" ? op : {};
    const topSite = cleanHost(o.site) ? site(cleanHost(o.site)) : "";
    const target = cleanHost(o.host) ? site(cleanHost(o.host)) : "";
    switch (o.op) {
      case "default-mode":
        if (!MODES.includes(o.mode)) throw new Error("unknown mode");
        config.mode = o.mode;
        break;
      case "site-mode": {
        if (!topSite) throw new Error("no site");
        if (o.mode === null || o.mode === "default") { const e = siteEntry(topSite); delete e.mode; dropEmpty(topSite); break; }
        if (!MODES.includes(o.mode)) throw new Error("unknown mode");
        siteEntry(topSite).mode = o.mode;
        break;
      }
      case "allow":
      case "block": {
        if (!target) throw new Error("no host");
        // A bare public suffix or shared platform parent serves many owners:
        // a choice for it could only mean every site under it.
        const wide = wideReason(target);
        if (wide !== null) throw new Error(target + " is " + wide + ": choose the sites under it one by one");
        if (o.scope === "tab") {
          if (o.op !== "allow" || !Number.isInteger(o.tabId) || !topSite) throw new Error("tab allow needs a tab and a site");
          if (!temp.has(o.tabId)) temp.set(o.tabId, new Set());
          temp.get(o.tabId).add(topSite + " " + target);
          await saveTemp();
          return config;
        }
        const other = o.op === "allow" ? "block" : "allow";
        if (o.scope === "everywhere") {
          const k = o.op === "allow" ? "allowEverywhere" : "blockEverywhere";
          const ko = o.op === "allow" ? "blockEverywhere" : "allowEverywhere";
          config[ko] = without(config[ko], target);
          if (!config[k].includes(target)) config[k] = config[k].concat(target).slice(-MAX_HOSTS);
          break;
        }
        if (!topSite) throw new Error("no site");
        const e = siteEntry(topSite);
        e[other] = without(e[other], target);
        e[o.op] = (Array.isArray(e[o.op]) ? e[o.op] : []).filter((x) => x !== target).concat(target).slice(-MAX_HOSTS);
        dropEmpty(topSite);
        break;
      }
      case "forget": {
        // Every entry for the host, a parent or a child of it: an imported
        // entry can be a host (ajax.googleapis.com) where the panel names the
        // site (googleapis.com). Never another host of the same site: until
        // 0.3.28 "Remove" on static.example.com also took cdn.example.com and
        // ads.example.com away, from both lists. exact (the settings page,
        // which shows each entry): that one entry only.
        const h = cleanHost(o.host);
        if (!h) throw new Error("no host");
        if (o.scope === "tab") {
          const mine = temp.get(o.tabId);
          if (!mine || !topSite) throw new Error("tab rule needs a tab and a site");
          mine.delete(topSite + " " + target);
          if (!mine.size) temp.delete(o.tabId);
          await saveTemp();
          return config;
        }
        const hit = o.exact === true ? (e) => e === h : (e) => e === h || h.endsWith("." + e) || e.endsWith("." + h);
        const keep = (list) => (Array.isArray(list) ? list.filter((e) => !hit(e)) : []);
        if (topSite && config.sites[topSite]) {
          const e = config.sites[topSite];
          e.allow = keep(e.allow);
          e.block = keep(e.block);
          dropEmpty(topSite);
        }
        if (o.scope === "everywhere") {
          config.allowEverywhere = keep(config.allowEverywhere);
          config.blockEverywhere = keep(config.blockEverywhere);
        }
        break;
      }
      case "forget-site":
        if (!topSite) throw new Error("no site");
        delete config.sites[topSite];
        break;
      case "forget-tab-rules":
        temp.clear();
        await saveTemp();
        return config;
      case "undo-import": {
        // The hosts one import added (its result), and nothing else.
        const set = (list) => new Set((Array.isArray(list) ? list.slice(0, MAX_HOSTS * 2) : []).map(cleanHost).filter(Boolean));
        const a = set(o.allow);
        const b = set(o.block);
        if (!a.size && !b.size) throw new Error("nothing to undo");
        config.allowEverywhere = config.allowEverywhere.filter((h) => !a.has(h));
        config.blockEverywhere = config.blockEverywhere.filter((h) => !b.has(h));
        break;
      }
      case "import-noscript": {
        const res = importNoScript(o.text);
        config = res.config;
        state.imported += res.added;
        await save();
        return Object.assign({}, config, { importResult: res.summary });
      }
      default:
        throw new Error("unknown change");
    }
    config = normalize(config);
    await save();
    return config;
  }

  // The import of NoScript settings. Files differ: the backup of NoScript 10
  // and later (Options, General, Backup, Export) is JSON with policy.sites;
  // a copied part of it, an older export or a hand-made list is not. So the
  // import reads what it can and skips the rest:
  // - JSON: the first object with a "trusted", "untrusted" or "custom" list,
  //   wherever it is in the file (policy.sites in a backup). trusted and a
  //   custom site with the "script" capability become "allowed everywhere",
  //   untrusted "blocked everywhere". NoScript trusts a source site on every
  //   page, as these lists do. A custom site without "script" and NoScript's
  //   temporary sites are left out, and named in the result. A JSON array of
  //   sites is read as trusted.
  // - Other text: a list of sites, one per line or separated by spaces or
  //   commas. A line such as "[UNTRUSTED]" or "blocked:" makes the sites after
  //   it blocked, "[TRUSTED]" or "allowed:" allowed again. In "name=value"
  //   only the value is read.
  // "§:example.com", "*.example.com", "https://www.example.com:8443/path" and
  // "example.com" all become the host and its subdomains (script control has
  // no rule per scheme or port). An entry that is not a web site (about:,
  // file:, an add-on page, a name without a dot) is skipped, and so is a public
  // suffix or a shared platform's parent (github.io, co.uk,
  // googleusercontent.com): it would cover the sites of many owners. Your own choices
  // win over the file: a host you allow or block already keeps that choice.
  // The result names what was added, so the settings page can show it and
  // undo it ("undo-import").
  const IMPORT_MAX_TEXT = 2 * 1024 * 1024;
  const IMPORT_SAMPLES = 20;

  const looksLikeHost = (h) => {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return h.split(".").every((n) => Number(n) <= 255);
    const labels = h.split(".");
    return labels.length >= 2 && labels.length <= 127 && h.length <= 253 &&
      labels.every((l) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) &&
      /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/.test(labels[labels.length - 1]);
  };

  // An entry of a NoScript list as a host, or why it is skipped.
  function entryHost(k) {
    if (typeof k !== "string") return { why: "not text" };
    let s = k.trim();
    if (s.startsWith("§:")) s = s.slice(2);
    s = s.replace(/^\*\./, "");
    if (!s) return { why: "empty" };
    if (s.includes("@")) return { why: "not a website" };
    const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(?:about|data|blob|javascript|file|chrome|resource|view-source|moz-extension):/i.test(s);
    let u;
    try { u = new URL(scheme ? s : "http://" + s); } catch { return { why: "not a website" }; }
    if (u.protocol !== "http:" && u.protocol !== "https:") return { why: "not a website" };
    const h = cleanHost(u.hostname);
    if (!h || !looksLikeHost(h)) return { why: "not a website" };
    // The URL parser reads a number such as "11.4" as an IPv4 address: an address counts only when written out in full.
    if (/^\d+(\.\d+){3}$/.test(h) && !s.includes(h)) return { why: "not a website" };
    // "github.io", "co.uk", "googleusercontent.com": every site under it
    // belongs to someone else (audit of 0.3.28, MEDIUM-03).
    const wide = wideReason(h);
    if (wide) return { why: wide + ", which covers the sites of many owners: add those sites one by one" };
    return { host: h };
  }

  // The first object with a NoScript site list, policy.sites first.
  function findSiteLists(data, depth) {
    if (!data || typeof data !== "object" || Array.isArray(data) || depth > 8) return null;
    const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
    if (Array.isArray(data.trusted) || Array.isArray(data.untrusted) || isObj(data.custom)) return data;
    const keys = Object.keys(data).sort((a, b) => ["policy", "sites"].indexOf(b) - ["policy", "sites"].indexOf(a));
    for (const k of keys) {
      const f = findSiteLists(data[k], depth + 1);
      if (f) return f;
    }
    return null;
  }

  function readImport(text) {
    const allow = [];
    const block = [];
    const skipped = [];
    const take = (entry, into) => {
      const r = entryHost(entry);
      if (r.host) into.push(r.host);
      else skipped.push({ entry: String(entry).slice(0, 80), why: r.why });
    };
    const body = text.replace(/^﻿/, "").trim();
    if (/^[[{]/.test(body)) {
      let data;
      try { data = JSON.parse(body); } catch { throw new Error("the file is damaged or cut off (it starts like a NoScript backup but is not complete JSON); export it again in NoScript"); }
      if (Array.isArray(data)) {
        for (const k of data) take(k, allow);
        return { format: "list", allow, block, skipped };
      }
      const sites = findSiteLists(data, 0);
      if (!sites) throw new Error("no NoScript site list in this file (it has no trusted, untrusted or custom sites)");
      for (const k of Array.isArray(sites.trusted) ? sites.trusted : []) take(k, allow);
      for (const k of Array.isArray(sites.untrusted) ? sites.untrusted : []) take(k, block);
      const custom = sites.custom && typeof sites.custom === "object" && !Array.isArray(sites.custom) ? sites.custom : {};
      for (const [k, v] of Object.entries(custom)) {
        const caps = v && Array.isArray(v.capabilities) ? v.capabilities : [];
        if (caps.includes("script")) take(k, allow);
        else skipped.push({ entry: k.slice(0, 80), why: "custom in NoScript, without scripts" });
      }
      for (const k of Array.isArray(sites.temp) ? sites.temp : []) skipped.push({ entry: String(k).slice(0, 80), why: "only temporary in NoScript" });
      return { format: "noscript", allow, block, skipped };
    }
    let into = allow;
    for (const raw of body.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || /^(?:#|!|\/\/|;)/.test(line)) continue;
      const head = line.toLowerCase().replace(/[\[\]:#\s]/g, "");
      if (/^(?:untrusted|blocked|block|blocklist|blacklist|denied|deny)$/.test(head)) { into = block; continue; }
      if (/^(?:trusted|allowed|allow|allowlist|whitelist)$/.test(head)) { into = allow; continue; }
      for (let w of line.split(/[\s,;|"'<>(){}]+/)) {
        if (!w) continue;
        if (w.includes("=")) w = w.slice(w.lastIndexOf("=") + 1);
        if (w) take(w, into);
      }
    }
    if (!allow.length && !block.length) throw new Error("no sites found in this text; choose the file NoScript exports (Options, General, Backup, Export) or paste a list of sites");
    return { format: "list", allow, block, skipped };
  }

  function importNoScript(text) {
    if (typeof text !== "string") throw new Error("nothing to import");
    if (text.length > IMPORT_MAX_TEXT) throw new Error("the file is too large for a NoScript backup (more than 2 MB)");
    const read = readImport(text);
    const next = normalize(config);
    const addedAllow = [];
    const addedBlock = [];
    let unchanged = 0;
    let kept = 0;
    let full = 0;
    const put = (hosts, mine, other, added) => {
      for (const h of hosts) {
        if (mine.includes(h)) { unchanged++; continue; }
        if (other.includes(h)) { kept++; continue; }
        if (mine.length >= MAX_HOSTS) { full++; continue; }
        mine.push(h);
        added.push(h);
      }
    };
    const uniq = (list) => Array.from(new Set(list));
    put(uniq(read.allow), next.allowEverywhere, next.blockEverywhere, addedAllow);
    put(uniq(read.block), next.blockEverywhere, next.allowEverywhere, addedBlock);
    const out = normalize(next);
    const added = addedAllow.length + addedBlock.length;
    return {
      config: out,
      added,
      summary: {
        format: read.format, allow: read.allow.length, block: read.block.length, added, addedAllow, addedBlock,
        unchanged, kept, full, max: MAX_HOSTS, skipped: read.skipped.length, skippedSamples: read.skipped.slice(0, IMPORT_SAMPLES),
      },
    };
  }

  // ---- the panel's view of a tab ----------------------------------------------

  // What holds for a logged script now. The log has what happened when the page was
  // loaded; a choice of the user since then counts from the next load, and the panel
  // shows it at once. The address stays here: the panel needs the host only.
  function holdsNow(tabId, top, { url, ...it }) {
    const v = it.reason === "list" ? it : judge({ url, host: it.host, type: it.type === "inline" ? "script" : it.type, doc: it.doc, top, tabId });
    return Object.assign({ site: site(it.host) }, it, { block: v.block, reason: v.reason, group: v.group });
  }

  function view(tabId, url) {
    const t = tabs.get(tabId);
    const topHost = E.hostOf(url) || (t && t.top) || "";
    const topSite = topHost ? site(topHost) : "";
    const F = root.GeckoFeatures;
    let why = null;
    if (!topHost) why = "page";
    else if (!F || gate.settings === null) why = "starting";
    else if (F.isStreamHost(topHost)) why = "stream";
    else if (!F.normalizeSettings(gate.settings).enabled) why = "master";
    else if (!controlled(topHost, topHost)) why = "allowed";
    const log = t && t.top === topHost ? Array.from(t.items.values()) : [];
    const items = log.map((it) => holdsNow(tabId, topHost, it));
    const rules = config.sites[topSite] || {};
    const tab = temp.get(tabId);
    return {
      ready: state.ready,
      top: topHost,
      site: topSite,
      defaultMode: config.mode,
      siteMode: rules.mode || null,
      mode: topSite ? modeFor(topSite) : config.mode,
      why,
      items,
      // The open page got another answer: it follows after a reload.
      stale: items.some((it, i) => it.block !== log[i].block),
      rules: { allow: rules.allow || [], block: rules.block || [], tab: tab ? Array.from(tab).filter((k) => k.startsWith(topSite + " ")).map((k) => k.slice(topSite.length + 1)) : [] },
    };
  }

  function status() {
    return Object.assign({}, state, { mode: config.mode, sites: Object.keys(config.sites).length, allowEverywhere: config.allowEverywhere.length, blockEverywhere: config.blockEverywhere.length });
  }

  // ---- start --------------------------------------------------------------

  async function fetchJson(path) {
    const res = await fetch(api.runtime.getURL(path));
    if (!res.ok) throw new Error(path + ": HTTP " + res.status);
    return res.json();
  }

  async function load() {
    const t0 = Date.now();
    const got = await api.storage.local.get([KEY, "settings", "siteOverrides"]);
    config = normalize(got && got[KEY]);
    gate.settings = got && got.settings ? got.settings : {};
    gate.overrides = got && got.siteOverrides ? got.siteOverrides : {};
    const S = api.storage.session;
    if (S) {
      try {
        const t = await S.get([KEY_TEMP]);
        const map = t && t[KEY_TEMP] && typeof t[KEY_TEMP] === "object" ? t[KEY_TEMP] : {};
        for (const [id, list] of Object.entries(map)) if (Array.isArray(list)) temp.set(Number(id), new Set(list.filter((x) => typeof x === "string")));
      } catch (e) { noteError("tab rules", e); }
    }
    try { services = compileServices(await fetchJson(ALLOW_FILE)); state.services = services.length; } catch (e) { noteError("known services", e); }
    try {
      let own = null;
      try { own = await fetchJson(OWN_OWNERS_FILE); } catch (e) { noteError("own same-owner groups", e); }
      state.owners = loadOwners(await fetchJson(OWNERS_FILE), own);
    } catch (e) { noteError("same-owner groups", e); }
    state.ready = true;
    state.loadMs = Date.now() - t0;
  }

  const ready = load().catch((e) => { noteError("load", e); state.ready = true; });

  function onStorageChanged(changes, area) {
    if (area !== "local") return;
    if (changes[KEY]) config = normalize(changes[KEY].newValue);
    if (changes.settings) gate.settings = changes.settings.newValue || {};
    if (changes.siteOverrides) gate.overrides = changes.siteOverrides.newValue || {};
  }

  function onMessage(msg, sender, sendResponse) {
    if (!msg || msg.source !== "adgecko-fx" || typeof msg.type !== "string" || !msg.type.startsWith("scripts-")) return undefined;
    if (sender && sender.id && api.runtime.id && sender.id !== api.runtime.id) return undefined;
    const fromPage = !!(sender && sender.tab && typeof sender.url === "string" && !sender.url.startsWith("moz-extension:"));
    // The rest is for the pages of this add-on only. Fail closed: a sender
    // whose address is missing or is not under this add-on's own origin gets
    // no answer.
    const fromOwnPage = !!(ownOrigin && sender && typeof sender.url === "string" && sender.url.startsWith(ownOrigin + "/"));
    if (msg.type === "scripts-noscript") {
      // fx/noscript.js asks for its own document only. Yes only when this
      // document got the policy header (cspSent) and is still blocked now.
      if (!fromPage) return undefined;
      ready.then(() => {
        let off = false;
        try {
          const key = frameKey(sender.tab.id, sender.frameId);
          const top = E.hostOf(sender.tab.url);
          const host = E.hostOf(sender.url);
          off = !!(key && cspSent.get(key) === docAddress(sender.url) &&
            top && host && controlled(top, host) && modeFor(site(top)) === "strict" &&
            judge({ url: sender.url, host, type: "script", doc: host, top, tabId: sender.tab.id }).block);
        } catch { off = false; }
        sendResponse({ scriptsOff: off });
      });
      return true;
    }
    if (fromPage || !fromOwnPage) return undefined;
    if (msg.type === "scripts-view") {
      ready.then(() => sendResponse(view(msg.tabId, msg.url)));
      return true;
    }
    if (msg.type === "scripts-change") {
      ready.then(() => change(msg.change)).then(
        (cfg) => sendResponse({ ok: true, config: cfg, view: Number.isInteger(msg.tabId) ? view(msg.tabId, msg.url) : null }),
        (e) => sendResponse({ ok: false, error: e && e.message ? e.message : String(e) }),
      );
      return true;
    }
    if (msg.type === "scripts-config") {
      ready.then(() => sendResponse({ config, status: status() }));
      return true;
    }
    return undefined;
  }

  function onTabRemoved(tabId) {
    tabs.delete(tabId);
    for (const k of Array.from(cspSent.keys())) if (k.startsWith(tabId + ":")) cspSent.delete(k);
    if (temp.delete(tabId)) saveTemp();
  }

  // Only in the background page: listeners are added in the first run, so
  // that Firefox wakes the page for them.
  function start() {
    api.webRequest.onHeadersReceived.addListener(onHeadersReceived, { urls: ["http://*/*", "https://*/*"], types: ["main_frame", "sub_frame"] }, ["blocking", "responseHeaders"]);
    api.storage.onChanged.addListener(onStorageChanged);
    api.runtime.onMessage.addListener(onMessage);
    if (api.tabs && api.tabs.onRemoved) api.tabs.onRemoved.addListener(onTabRemoved);
    if (platform && typeof platform.addDecider === "function") platform.addDecider(onRequest);
  }

  return {
    ready, start, status, judge, onRequest, onHeadersReceived, documentBlocked, change, view, importNoScript, normalize,
    sameOwner, service, onMessage, onTabRemoved, KEY, KEY_TEMP, CSP_VALUE, PANEL, MODES,
  };
}

if (typeof self !== "undefined" && self.GeckoFxEngine && self.GeckoFxPlatform && (self.browser || self.chrome)) {
  self.GeckoFxScripts = installGeckoFxScripts(self, self.browser || self.chrome, self.GeckoFxPlatform);
  self.GeckoFxScripts.start();
}
