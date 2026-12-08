// Firefox request matcher.
//
// The Chrome build gives its rules to the browser (declarativeNetRequest). The
// Firefox build decides each request itself, in the background page, on the
// blocking webRequest API. This file is that decision: it reads the SAME rule
// objects that the shared list engine, the threat tier and the allow rules
// produce for Chrome, and gives the same answer that Chrome's matcher gives.
// So the two builds block the same requests, and the Firefox build has no rule
// cap (Firefox allows 5,000 dynamic declarativeNetRequest rules; Chrome 30,000).
//
// No browser API in this file. firefox/src/platform.js feeds it and asks it.
// Tests: test/firefox-engine.test.js (the packed rules and the request corpus,
// against the offline matcher test/fixtures/dnr-matcher.js).
//
// Precedence (the documented declarativeNetRequest order):
//   - the matching rule with the highest priority wins;
//   - at equal priority: allow > allowAllRequests > block;
//   - an allowAllRequests rule that wins for the document of a frame is
//     inherited by every request from that frame and from its child frames.
// Conditions that the matcher knows: requestDomains, excludedRequestDomains,
// initiatorDomains, excludedInitiatorDomains (each also matches subdomains),
// resourceTypes, excludedResourceTypes, domainType, requestMethods,
// excludedRequestMethods, urlFilter, regexFilter, isUrlFilterCaseSensitive.
// A rule with a different action or an unknown condition is NOT applied, and
// stats() counts it: a rule that the matcher cannot read exactly must never
// block more than its author meant.
(function (root) {
  const ACTION_RANK = { allow: 3, allowAllRequests: 2, block: 1 };
  const KNOWN_CONDITIONS = new Set([
    "requestDomains", "excludedRequestDomains", "initiatorDomains", "excludedInitiatorDomains",
    "resourceTypes", "excludedResourceTypes", "domainType", "requestMethods", "excludedRequestMethods",
    "urlFilter", "regexFilter", "isUrlFilterCaseSensitive",
  ]);
  // Firefox webRequest type -> declarativeNetRequest resource type.
  const TYPE_MAP = {
    main_frame: "main_frame", sub_frame: "sub_frame", stylesheet: "stylesheet", script: "script",
    image: "image", imageset: "image", font: "font", object: "object", object_subrequest: "object",
    xmlhttprequest: "xmlhttprequest", ping: "ping", beacon: "ping", csp_report: "csp_report",
    media: "media", websocket: "websocket", webtransport: "webtransport", other: "other",
  };
  const DOC_CACHE_MAX = 400;

  function resourceType(firefoxType) {
    return TYPE_MAP[firefoxType] || "other";
  }

  // Host of an http(s) or ws(s) URL, lower case, without a trailing dot. "" for
  // every other URL (about:, data:, moz-extension:, a broken URL).
  function hostOf(url) {
    if (typeof url !== "string") return "";
    const m = /^(?:https?|wss?):\/\/(?:[^/?#@]*@)?(\[[^\]]*\]|[^/?#:]*)/i.exec(url);
    if (!m) return "";
    let h = m[1].toLowerCase();
    while (h.endsWith(".")) h = h.slice(0, -1);
    return h;
  }

  function lastTwoLabels(host) {
    return String(host || "").split(".").slice(-2).join(".");
  }

  // True when the set has the host or one of its parent domains.
  function hostIn(set, host) {
    let h = host;
    for (;;) {
      if (set.has(h)) return true;
      const dot = h.indexOf(".");
      if (dot < 0) return false;
      h = h.slice(dot + 1);
    }
  }

  function toSet(list) {
    if (!Array.isArray(list) || !list.length) return null;
    const out = new Set();
    for (const d of list) if (typeof d === "string" && d) out.add(d.toLowerCase());
    return out;
  }

  function urlFilterSource(filter) {
    let s = filter;
    let prefix = "";
    let suffix = "";
    if (s.startsWith("||")) { prefix = "^[a-z][a-z0-9+.-]*://(?:[^/?#]*\\.)?"; s = s.slice(2); }
    else if (s.startsWith("|")) { prefix = "^"; s = s.slice(1); }
    if (s.endsWith("|")) { suffix = "$"; s = s.slice(0, -1); }
    let body = "";
    for (const ch of s) {
      if (ch === "*") body += ".*";
      else if (ch === "^") body += "(?:[^a-zA-Z0-9_\\-.%]|$)";
      else body += ch.replace(/[.+?${}()|[\]\\/]/g, "\\$&");
    }
    return prefix + body + suffix;
  }

  // One rule in the form that the matcher tests. null: the rule is not applied.
  function compileRule(raw) {
    if (!raw || typeof raw !== "object" || !Number.isInteger(raw.id)) return null;
    const type = raw.action && raw.action.type;
    if (!ACTION_RANK[type]) return null;
    const c = raw.condition || {};
    for (const k of Object.keys(c)) if (!KNOWN_CONDITIONS.has(k)) return null;
    if (c.urlFilter !== undefined && c.regexFilter !== undefined) return null;
    const rule = {
      id: raw.id,
      priority: Number.isInteger(raw.priority) && raw.priority > 0 ? raw.priority : 1,
      action: type,
      rank: ACTION_RANK[type],
      domains: Array.isArray(c.requestDomains) ? c.requestDomains : null,
      exReq: toSet(c.excludedRequestDomains),
      init: toSet(c.initiatorDomains),
      exInit: toSet(c.excludedInitiatorDomains),
      types: Array.isArray(c.resourceTypes) ? new Set(c.resourceTypes) : null,
      exTypes: Array.isArray(c.excludedResourceTypes) && c.excludedResourceTypes.length ? new Set(c.excludedResourceTypes) : null,
      domainType: c.domainType === "firstParty" || c.domainType === "thirdParty" ? c.domainType : null,
      methods: Array.isArray(c.requestMethods) ? new Set(c.requestMethods) : null,
      exMethods: Array.isArray(c.excludedRequestMethods) ? new Set(c.excludedRequestMethods) : null,
      re: null,
    };
    // An empty list where the format wants at least one entry matches nothing.
    if (c.requestDomains !== undefined && !(rule.domains && rule.domains.length)) return null;
    if (c.initiatorDomains !== undefined && !rule.init) return null;
    if (c.resourceTypes !== undefined && !(rule.types && rule.types.size)) return null;
    if (c.domainType !== undefined && !rule.domainType) return null;
    const flags = c.isUrlFilterCaseSensitive === true ? "" : "i";
    try {
      if (typeof c.urlFilter === "string" && c.urlFilter) rule.re = new RegExp(urlFilterSource(c.urlFilter), flags);
      else if (typeof c.regexFilter === "string" && c.regexFilter) rule.re = new RegExp(c.regexFilter, flags);
      else if (c.urlFilter !== undefined || c.regexFilter !== undefined) return null;
    } catch {
      return null;
    }
    return rule;
  }

  // A store is one set of rules with its own index: one static ruleset, the
  // dynamic rules, or the session rules. A change to one store builds only
  // that store's index again.
  function buildStore(rawRules) {
    const byHost = new Map(); // request host -> rule, or an array of rules
    const generic = []; // rules with no requestDomains
    let applied = 0;
    let skipped = 0;
    for (const raw of Array.isArray(rawRules) ? rawRules : []) {
      const rule = compileRule(raw);
      if (!rule) { skipped++; continue; }
      applied++;
      if (!rule.domains) { generic.push(rule); continue; }
      for (const d of rule.domains) {
        if (typeof d !== "string" || !d) continue;
        const key = d.toLowerCase();
        const had = byHost.get(key);
        if (had === undefined) byHost.set(key, rule);
        else if (Array.isArray(had)) { if (had[had.length - 1] !== rule) had.push(rule); }
        else if (had !== rule) byHost.set(key, [had, rule]);
      }
      rule.domains = true; // the index holds the hosts now
    }
    return { byHost, generic, applied, skipped, hosts: byHost.size };
  }

  // Everything but the request host, which the index answered.
  function restMatches(rule, req) {
    if (rule.exReq && hostIn(rule.exReq, req.host)) return false;
    if (rule.init && !(req.initiator && hostIn(rule.init, req.initiator))) return false;
    if (rule.exInit && req.initiator && hostIn(rule.exInit, req.initiator)) return false;
    if (rule.types ? !rule.types.has(req.type) : (req.type === "main_frame" && !rule.exTypes)) return false;
    if (rule.exTypes && rule.exTypes.has(req.type)) return false;
    if (rule.domainType) {
      // Worked out for the first rule that asks, then kept on the request.
      if (req.third === undefined) req.third = !req.initiator || req.site(req.initiator) !== req.site(req.host);
      if ((rule.domainType === "thirdParty") !== req.third) return false;
    }
    if (rule.methods && !rule.methods.has(req.method)) return false;
    if (rule.exMethods && rule.exMethods.has(req.method)) return false;
    if (rule.re && !rule.re.test(req.url)) return false;
    return true;
  }

  function better(a, b) {
    if (!b) return a;
    if (a.priority !== b.priority) return a.priority > b.priority ? a : b;
    return a.rank > b.rank ? a : b;
  }

  // The winning rule of one store for one request, or null.
  function bestInStore(store, req, win) {
    let h = req.host;
    for (;;) {
      const hit = store.byHost.get(h);
      if (hit !== undefined) {
        if (Array.isArray(hit)) {
          for (const rule of hit) if (restMatches(rule, req)) win = better(rule, win);
        } else if (restMatches(hit, req)) win = better(hit, win);
      }
      const dot = h.indexOf(".");
      if (dot < 0) break;
      h = h.slice(dot + 1);
    }
    for (const rule of store.generic) if (restMatches(rule, req)) win = better(rule, win);
    return win;
  }

  // Every rule of one store (buildStore) that matches a request, not only the
  // winner, in id order. For rules that do more than block or allow: the
  // response rewrites of firefox/src/responses.js give their conditions to
  // buildStore with a block action and keep their own data by rule id.
  // request: as for evaluate (no frames: an inherited allowAllRequests is the
  // caller's question). site: as deps.site of createEngine.
  function matchAll(store, request, site) {
    const host = hostOf(request && request.url);
    if (!store || !host) return [];
    const req = {
      url: request.url,
      host,
      type: request.type,
      method: String(request.method || "get").toLowerCase(),
      initiator: request.initiator ? String(request.initiator).toLowerCase() : null,
      third: undefined,
      site: typeof site === "function" ? site : lastTwoLabels,
    };
    const out = new Set();
    let h = host;
    for (;;) {
      const hit = store.byHost.get(h);
      if (hit !== undefined) {
        for (const rule of Array.isArray(hit) ? hit : [hit]) if (restMatches(rule, req)) out.add(rule);
      }
      const dot = h.indexOf(".");
      if (dot < 0) break;
      h = h.slice(dot + 1);
    }
    for (const rule of store.generic) if (restMatches(rule, req)) out.add(rule);
    return Array.from(out).sort((a, b) => a.id - b.id);
  }

  // deps.site(host): the registrable domain of a host ("same site" for
  // domainType). Default: the last two labels.
  function createEngine(deps) {
    const site = deps && typeof deps.site === "function" ? deps.site : lastTwoLabels;
    const stores = new Map(); // name -> store
    let docCache = new Map(); // document chain key -> inherited allowAllRequests rule, or null

    function setRules(name, rawRules) {
      if (rawRules === null || rawRules === undefined) stores.delete(name);
      else stores.set(name, buildStore(rawRules));
      docCache = new Map();
    }

    function best(req) {
      let win = null;
      for (const store of stores.values()) win = bestInStore(store, req, win);
      return win;
    }

    // frames: the documents above the request, the top document first, as
    // URLs. The last one is the document that sends the request. Returns the
    // strongest allowAllRequests rule that one of them carries.
    function inherited(frames) {
      if (!frames || !frames.length) return null;
      const key = frames.join("\n");
      if (docCache.has(key)) return docCache.get(key);
      let out = null;
      let parent = "";
      for (let i = 0; i < frames.length; i++) {
        const host = hostOf(frames[i]);
        if (!host) continue;
        const docReq = { url: frames[i], host, type: i === 0 ? "main_frame" : "sub_frame", method: "get", initiator: parent || null, third: undefined, site };
        const top = best(docReq);
        if (top && top.action === "allowAllRequests" && (!out || top.priority > out.priority)) out = top;
        if (top && top.action === "block") break; // that frame does not load
        parent = host;
      }
      if (docCache.size >= DOC_CACHE_MAX) docCache = new Map();
      docCache.set(key, out);
      return out;
    }

    // request: { url, type (declarativeNetRequest type), method?, initiator?
    // (host, or null for a typed address), frames? }.
    // Returns { action: "block" | "allow" | "none", rule: { id, priority, action } | null }.
    function evaluate(request) {
      const host = hostOf(request.url);
      if (!host) return { action: "none", rule: null };
      const initiator = request.initiator ? String(request.initiator).toLowerCase() : null;
      const req = {
        url: request.url,
        host,
        type: request.type,
        method: String(request.method || "get").toLowerCase(),
        initiator,
        third: undefined, // a request with no initiator (a typed address) counts as third-party
        site,
      };
      let win = best(req);
      const up = inherited(request.frames);
      if (up) win = better(up, win);
      if (!win) return { action: "none", rule: null };
      return { action: win.action === "block" ? "block" : "allow", rule: { id: win.id, priority: win.priority, action: win.action } };
    }

    function stats() {
      const out = { stores: {}, applied: 0, skipped: 0, hosts: 0 };
      for (const [name, s] of stores) {
        out.stores[name] = { applied: s.applied, skipped: s.skipped, hosts: s.hosts };
        out.applied += s.applied;
        out.skipped += s.skipped;
        out.hosts += s.hosts;
      }
      return out;
    }

    return { setRules, evaluate, stats, has: (name) => stores.has(name) };
  }

  root.GeckoFxEngine = Object.freeze({ createEngine, compileRule, buildStore, matchAll, hostOf, hostIn, resourceType, urlFilterSource, TYPE_MAP });
})(typeof self !== "undefined" ? self : globalThis);
