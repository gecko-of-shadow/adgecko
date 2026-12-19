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
  // Authority ends at the first "/", "\", "?", or "#" (WHATWG special schemes),
  // and userinfo runs through the last "@" inside the authority.
  const AUTHORITY_RE = /^(?:https?|wss?):\/\/([^/?#\\]*)/i;
  function hostOf(url) {
    if (typeof url !== "string") return "";
    const m = AUTHORITY_RE.exec(url);
    if (!m) return "";
    const auth = m[1];
    const at = auth.lastIndexOf("@");
    const hostport = at >= 0 ? auth.slice(at + 1) : auth;
    if (!hostport) return "";
    if (hostport.startsWith("[")) {
      const end = hostport.indexOf("]");
      return end >= 0 ? hostport.slice(0, end + 1).toLowerCase() : "";
    }
    const colon = hostport.indexOf(":");
    let h = (colon >= 0 ? hostport.slice(0, colon) : hostport).toLowerCase();
    while (h.endsWith(".")) h = h.slice(0, -1);
    return h;
  }

  // The URL that urlFilter and regexFilter test: without a user name and
  // password ("https://allowed.example@ads.example/x" -> "https://ads.example/x").
  // In Chrome a "||" filter matches the host only, and Chrome refuses a
  // request for a page part with a user name in its URL; here the whole URL
  // is tested, so "||allowed.example^" matched the user name in front of an
  // ad host, and its allow rule won over the block of that host (audit of
  // 0.3.28, HIGH-02; test/firefox-engine-userinfo.test.js). Greedy matching
  // up to "/", "?", "#", or "\" strips through the last "@" in the authority.
  const USERINFO_RE = /^([a-z][a-z0-9+.-]*:\/\/)[^/?#\\]*@/i;
  function matchUrl(url) {
    return typeof url === "string" && url.includes("@") ? url.replace(USERINFO_RE, "$1") : url;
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
    // "||": the scheme, then subdomains (no "/", "\", "?", "#" or "@" in them), then the filter.
    if (s.startsWith("||")) { prefix = "^[a-z][a-z0-9+.-]*://(?:[^/?#@\\\\]*\\.)?"; s = s.slice(2); }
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

  // Tokens: runs of ASCII letters and digits, lower case. Since 0.3.17 the
  // general ruleset has about 16,000 urlFilter rules with no requestDomains;
  // testing each one's expression for each request took about 3.6 ms a
  // request. So such a rule is indexed by one token of its filter that every
  // matching URL must contain as a whole token, and a request tests only the
  // rules of the tokens of its URL (uBlock Origin does the same).
  // A token of the filter qualifies only when both of its ends are fixed:
  // a literal character that is not a letter or digit, a "^" separator, an
  // anchor ("|", "||") or the end anchor. Next to "*", or at an open end of
  // the filter, the URL could continue the token, so it does not qualify.
  // A rule with no such token is tested for each request, as before.
  const TOKEN_RE = /[A-Za-z0-9]+/g;
  const COMMON_TOKENS = new Set(["http", "https", "ws", "wss", "www", "com", "net", "org", "js", "html", "php", "jpg", "png", "gif"]);

  function urlFilterToken(filter) {
    if (typeof filter !== "string") return null;
    let s = filter;
    let openLeft = true;
    let openRight = true;
    if (s.startsWith("||")) { s = s.slice(2); openLeft = false; }
    else if (s.startsWith("|")) { s = s.slice(1); openLeft = false; }
    if (s.endsWith("|")) { s = s.slice(0, -1); openRight = false; }
    let best = null;
    let bestScore = -1;
    TOKEN_RE.lastIndex = 0;
    for (let m; (m = TOKEN_RE.exec(s));) {
      const start = m.index;
      const end = start + m[0].length;
      if (start === 0 ? openLeft : s[start - 1] === "*") continue;
      if (end === s.length ? openRight : s[end] === "*") continue;
      const token = m[0].toLowerCase();
      const score = (COMMON_TOKENS.has(token) ? 0 : 100) + Math.min(token.length, 50);
      if (score > bestScore) { best = token; bestScore = score; }
    }
    return best;
  }

  // The tokens of a URL, as urlFilterToken counts them.
  function urlTokens(url) {
    const out = new Set();
    TOKEN_RE.lastIndex = 0;
    for (let m; (m = TOKEN_RE.exec(url));) out.add(m[0].toLowerCase());
    return out;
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
      token: typeof c.urlFilter === "string" ? urlFilterToken(c.urlFilter) : null,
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
    const byToken = new Map(); // URL token -> rule, or an array of rules (no requestDomains)
    const generic = []; // rules with no requestDomains and no token
    let applied = 0;
    let skipped = 0;
    const add = (map, key, rule) => {
      const had = map.get(key);
      if (had === undefined) map.set(key, rule);
      else if (Array.isArray(had)) { if (had[had.length - 1] !== rule) had.push(rule); }
      else if (had !== rule) map.set(key, [had, rule]);
    };
    for (const raw of Array.isArray(rawRules) ? rawRules : []) {
      const rule = compileRule(raw);
      if (!rule) { skipped++; continue; }
      applied++;
      if (!rule.domains) {
        if (rule.token) add(byToken, rule.token, rule);
        else generic.push(rule);
        continue;
      }
      for (const d of rule.domains) {
        if (typeof d !== "string" || !d) continue;
        add(byHost, d.toLowerCase(), rule);
      }
      rule.domains = true; // the index holds the hosts now
    }
    return { byHost, byToken, generic, applied, skipped, hosts: byHost.size, tokens: byToken.size };
  }

  // Calls fn(rule) for each rule of a store that the request could match:
  // the rules of its host and parent domains, of its URL tokens, and the rest.
  function eachCandidate(store, req, fn) {
    let h = req.host;
    for (;;) {
      const hit = store.byHost.get(h);
      if (hit !== undefined) {
        if (Array.isArray(hit)) for (const rule of hit) fn(rule);
        else fn(hit);
      }
      const dot = h.indexOf(".");
      if (dot < 0) break;
      h = h.slice(dot + 1);
    }
    if (store.byToken.size) {
      if (!req.tokens) req.tokens = urlTokens(req.url);
      for (const t of req.tokens) {
        const hit = store.byToken.get(t);
        if (hit === undefined) continue;
        if (Array.isArray(hit)) for (const rule of hit) fn(rule);
        else fn(hit);
      }
    }
    for (const rule of store.generic) fn(rule);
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
    eachCandidate(store, req, (rule) => { if (restMatches(rule, req)) win = better(rule, win); });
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
      url: matchUrl(request.url),
      host,
      type: request.type,
      method: String(request.method || "get").toLowerCase(),
      initiator: request.initiator ? String(request.initiator).toLowerCase() : null,
      third: undefined,
      tokens: null,
      site: typeof site === "function" ? site : lastTwoLabels,
    };
    const out = new Set();
    eachCandidate(store, req, (rule) => { if (restMatches(rule, req)) out.add(rule); });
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
        const docReq = { url: matchUrl(frames[i]), host, type: i === 0 ? "main_frame" : "sub_frame", method: "get", initiator: parent || null, third: undefined, tokens: null, site };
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
        url: matchUrl(request.url),
        host,
        type: request.type,
        method: String(request.method || "get").toLowerCase(),
        initiator,
        third: undefined, // a request with no initiator (a typed address) counts as third-party
        tokens: null, // the URL tokens, worked out for the first store that has a token index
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
        out.stores[name] = { applied: s.applied, skipped: s.skipped, hosts: s.hosts, tokens: s.tokens, untokened: s.generic.length };
        out.applied += s.applied;
        out.skipped += s.skipped;
        out.hosts += s.hosts;
      }
      return out;
    }

    return { setRules, evaluate, stats, has: (name) => stores.has(name) };
  }

  root.GeckoFxEngine = Object.freeze({ createEngine, compileRule, buildStore, matchAll, hostOf, hostIn, resourceType, urlFilterSource, urlFilterToken, urlTokens, TYPE_MAP });
})(typeof self !== "undefined" ? self : globalThis);
