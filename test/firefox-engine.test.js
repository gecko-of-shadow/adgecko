// The Firefox request matcher (firefox/src/engine.js) must give the same
// answer as the offline declarativeNetRequest matcher of the tests
// (fixtures/dnr-matcher.js, checked against Chrome for Testing): the Firefox
// build reads the same rule objects as Chrome and must block the same requests.
import "../firefox/src/engine.js";
import corpus from "./fixtures/dnr-corpus.json" with { type: "json" };
import general from "../src/rules/general-network.json" with { type: "json" };
import uboYoutube from "../src/rules/ubo-youtube-network.json" with { type: "json" };
import threat from "../src/rules/threat-network.json" with { type: "json" };
import { evaluate as reference } from "./fixtures/dnr-matcher.js";

function assert(c, l) { if (!c) throw new Error(l); }
const E = globalThis.GeckoFxEngine;
const PACKED = [].concat(general, uboYoutube, threat);

function packedEngine() {
  const engine = E.createEngine();
  engine.setRules("static:general", general);
  engine.setRules("static:ubo-youtube", uboYoutube);
  engine.setRules("static:threat", threat);
  return engine;
}
const ENGINE = packedEngine();
const host = (origin) => (origin ? new URL(origin).hostname : null);

Deno.test("firefox engine: every packed rule is applied, none is skipped", () => {
  const s = ENGINE.stats();
  assert(s.skipped === 0, "skipped rules: " + s.skipped);
  assert(s.applied === PACKED.length, "applied " + s.applied + " of " + PACKED.length);
  assert(s.stores["static:general"].hosts > 150000, "hosts in the index: " + s.stores["static:general"].hosts);
});

Deno.test("firefox engine: the request corpus gets the same answer as the reference matcher", () => {
  let blocks = 0;
  for (const c of corpus.cases) {
    const want = reference(PACKED, { url: c.url, type: c.type, method: "get", initiator: host(c.initiator) });
    const got = ENGINE.evaluate({ url: c.url, type: c.type, method: "get", initiator: host(c.initiator) });
    assert(got.action === want.action, `${c.url} (${c.type}, from ${c.initiator}): engine ${got.action}, reference ${want.action}`);
    if (c.expect === "block") { assert(got.action === "block", "must block: " + c.url); blocks++; }
    if (c.expect === "allow") assert(got.action !== "block", "must not block: " + c.url);
  }
  assert(blocks >= 8, "block cases: " + blocks);
});

// A fixed pseudo-random sequence, so a failure can be run again.
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

Deno.test("firefox engine: 1,500 generated requests against the packed rules match the reference matcher", () => {
  const rand = rng(20261208);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const types = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket", "other"];
  const ruleHosts = [];
  for (const r of PACKED) {
    const d = r.condition.requestDomains;
    // One host for each 80: a rule with thousands of hosts counts for more.
    if (d) for (let i = 0; i < d.length; i += 80) ruleHosts.push(pick(d));
    for (const k of ["initiatorDomains", "excludedInitiatorDomains", "excludedRequestDomains"]) if (r.condition[k]) ruleHosts.push(pick(r.condition[k]));
  }
  const plain = ["example.org", "news.example", "www.youtube.com", "www.twitch.tv", "kick.com", "open.spotify.com", "shop.example.co.uk", "localhost"];
  const anyHost = () => {
    const base = rand() < 0.8 ? pick(ruleHosts) : pick(plain);
    const r = rand();
    if (/^[0-9.]+$/.test(base) || base.includes(":")) return base; // an address has no subdomain
    return r < 0.3 ? "a." + base : r < 0.4 ? "x.y." + base : r < 0.45 ? base.toUpperCase() : base;
  };
  const methods = ["get", "post", "head"];
  let blocked = 0;
  let allowedByRule = 0;
  for (let i = 0; i < 1500; i++) {
    const reqHost = anyHost();
    const type = pick(types);
    const initiator = rand() < 0.15 ? null : rand() < 0.3 ? reqHost.toLowerCase() : anyHost().toLowerCase();
    const frames = rand() < 0.3 ? [pick(plain), anyHost().toLowerCase()].slice(0, rand() < 0.5 ? 1 : 2) : null;
    const url = (type === "websocket" ? "wss://" : "https://") + reqHost + pick(["/", "/a/b.js?x=1", "/pagead/id", "/api/stats/ads?expire=4102444800", ":8443/p"]);
    const method = pick(methods);
    const want = reference(PACKED, { url, type, method, initiator, frames: frames || [] });
    const got = ENGINE.evaluate({ url, type, method, initiator, frames: frames ? frames.map((h) => "https://" + h + "/") : null });
    assert(got.action === want.action, `#${i} ${url} ${type} ${method} from ${initiator} frames ${frames}: engine ${got.action} (rule ${got.rule && got.rule.id}), reference ${want.action} (rule ${want.rule && want.rule.id})`);
    if (got.action === "block") blocked++;
    if (got.action === "allow") allowedByRule++;
    if (want.rule) assert(got.rule.priority === want.rule.priority, `#${i} priority ${got.rule.priority} vs ${want.rule.priority}`);
  }
  assert(blocked > 350, "the run must have many blocks: " + blocked);
  assert(allowedByRule > 25, "the run must have requests that an allow rule decides: " + allowedByRule);
});

Deno.test("firefox engine: a url filter is indexed only by a token that a matching URL must contain whole", () => {
  const T = E.urlFilterToken;
  assert(T("/ads/") === "ads", "/ads/");
  assert(T("||example.com^") === "example", "a common token (com) loses to a rarer one");
  assert(T("^adserver^") === "adserver", "^ fixes both ends");
  assert(T("/ad-banner.") === "banner", "the longest fixed token");
  assert(T("ads*") === null, "open end and *: no token");
  assert(T("banner*.gif") === null, "next to * and at the open end: no token");
  assert(T("austrailasale.") === null, "open start: no token");
  assert(T("|https://x.example/a|") === "example", "the anchors fix the ends");
  assert(T("||Werbung.de/") === "werbung", "lower case");
  const tokens = E.urlTokens("https://Sub.Example.com/AD-banner_1.gif?x=%20y");
  for (const t of ["https", "sub", "example", "com", "ad", "banner", "1", "gif", "x", "20y"]) assert(tokens.has(t), "url token " + t);
  assert(!tokens.has("banner_1"), "_ splits tokens");
  // Most url-filter rules of the packed lists are indexed; few are left for every request.
  const store = E.buildStore(general);
  assert(store.tokens > 5000, "token buckets: " + store.tokens);
  assert(store.generic.length < 1000, "rules tested for every request: " + store.generic.length);
});

Deno.test("firefox engine: URLs made from the url filters of the packed rules match the reference matcher", () => {
  const rand = rng(1208);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const withFilter = PACKED.filter((r) => typeof r.condition.urlFilter === "string" && !r.condition.requestDomains);
  assert(withFilter.length > 10000, "url-filter rules: " + withFilter.length);
  const types = ["script", "image", "xmlhttprequest", "sub_frame", "stylesheet", "other"];
  const fill = () => pick(["", "x", "1", "-", "/", ".", "_", "a/b"]);
  let blocked = 0;
  let tested = 0;
  for (let i = 0; i < 1500; i++) {
    const r = pick(withFilter);
    let f = r.condition.urlFilter;
    let url;
    let start = "";
    if (f.startsWith("||")) { f = f.slice(2); start = "https://" + pick(["", "cdn.", "a.b."]); }
    else if (f.startsWith("|")) { f = f.slice(1); }
    else start = "https://" + pick(["news.example", "www.example.org", "cdn.example.net"]) + pick(["/", "/p", "/p/x"]) + fill();
    if (f.endsWith("|")) f = f.slice(0, -1);
    const body = f.replace(/\*/g, () => fill()).replace(/\^/g, () => pick(["/", "?", "&"]));
    url = start + body + (rand() < 0.5 ? "" : fill() + pick(["", "?q=1", "/z.js"]));
    if (!/^(https?|wss?):\/\//i.test(url)) url = "https://" + url.replace(/^[^a-z0-9]+/i, "");
    if (rand() < 0.2) url = url.replace(/[a-z]/g, (c) => (rand() < 0.3 ? c.toUpperCase() : c));
    try { new URL(url); } catch { continue; }
    tested++;
    const type = pick(types);
    const initiator = rand() < 0.2 ? null : pick(["news.example", "www.example.org", "localhost", "a.cdn.example.net"]);
    const want = reference(PACKED, { url, type, method: "get", initiator, frames: [] });
    const got = ENGINE.evaluate({ url, type, method: "get", initiator, frames: null });
    assert(got.action === want.action, `#${i} ${url} ${type} from ${initiator} (from rule ${r.id} ${r.condition.urlFilter}): engine ${got.action} (rule ${got.rule && got.rule.id}), reference ${want.action} (rule ${want.rule && want.rule.id})`);
    if (got.action === "block") blocked++;
  }
  assert(tested > 1400, "valid URLs: " + tested);
  assert(blocked > 600, "the run must have many blocks by url filter: " + blocked);
});

Deno.test("firefox engine: an allow rule by initiator beats a list block, a threat block beats it (Allow this site)", () => {
  const engine = packedEngine();
  const blockCase = corpus.cases.find((c) => c.expect === "block" && c.type !== "main_frame");
  const threatHost = threat[0].condition.requestDomains[0];
  const from = host(blockCase.initiator);
  const allow = { id: 900000, priority: 10000, action: { type: "allow" }, condition: { initiatorDomains: [from], resourceTypes: ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket", "other"] } };
  assert(engine.evaluate({ url: blockCase.url, type: blockCase.type, initiator: from }).action === "block", "blocked before the allow rule");
  engine.setRules("dynamic", [allow]);
  assert(engine.evaluate({ url: blockCase.url, type: blockCase.type, initiator: from }).action === "allow", "allowed on the allowed site");
  assert(engine.evaluate({ url: blockCase.url, type: blockCase.type, initiator: "sub." + from }).action === "allow", "and on its subdomain");
  assert(engine.evaluate({ url: blockCase.url, type: blockCase.type, initiator: "other.example" }).action === "block", "still blocked on another site");
  assert(engine.evaluate({ url: "https://" + threatHost + "/x.js", type: "script", initiator: from }).action === "block", "a threat host stays blocked on the allowed site");
  engine.setRules("dynamic", null);
  assert(engine.evaluate({ url: blockCase.url, type: blockCase.type, initiator: from }).action === "block", "blocked again after the rule is gone");
});

Deno.test("firefox engine: a frame of a stream site passes its allowAllRequests rule to the requests below it", () => {
  const blockCase = corpus.cases.find((c) => c.expect === "block" && c.type === "image");
  const url = blockCase.url;
  const deny = ENGINE.evaluate({ url, type: "image", initiator: "news.example", frames: ["https://news.example/"] });
  assert(deny.action === "block", "blocked on an ordinary page");
  const inFrame = ENGINE.evaluate({ url, type: "image", initiator: "www.youtube.com", frames: ["https://news.example/a", "https://www.youtube.com/embed/x"] });
  const ref = reference(PACKED, { url, type: "image", initiator: "www.youtube.com", frames: ["news.example", "www.youtube.com"] });
  assert(inFrame.action === ref.action && inFrame.action === "allow", "engine " + inFrame.action + ", reference " + ref.action);
  assert(inFrame.rule.action === "allowAllRequests", "decided by " + JSON.stringify(inFrame.rule));
});

Deno.test("firefox engine: a rule it cannot read exactly is not applied and is counted", () => {
  const engine = E.createEngine();
  engine.setRules("dynamic", [
    { id: 1, priority: 1, action: { type: "redirect", redirect: { url: "https://example.org/" } }, condition: { requestDomains: ["a.example"] } },
    { id: 2, priority: 1, action: { type: "block" }, condition: { requestDomains: ["b.example"], tabIds: [3] } },
    { id: 3, priority: 1, action: { type: "block" }, condition: { regexFilter: "(" } },
    { id: 4, priority: 1, action: { type: "block" }, condition: { requestDomains: [] } },
    { id: 5, priority: 1, action: { type: "block" }, condition: { urlFilter: "||c.example^", regexFilter: "c" } },
    { id: 6, priority: 1, action: { type: "block" }, condition: { requestDomains: ["d.example"] } },
  ]);
  const s = engine.stats();
  assert(s.applied === 1 && s.skipped === 5, JSON.stringify(s));
  for (const h of ["a.example", "b.example", "c.example"]) assert(engine.evaluate({ url: "https://" + h + "/", type: "script", initiator: "p.example" }).action === "none", h + " is not decided");
  assert(engine.evaluate({ url: "https://d.example/", type: "script", initiator: "p.example" }).action === "block", "the plain rule works");
});

Deno.test("firefox engine: resource types, methods, url filters and third-party follow the declarativeNetRequest rules", () => {
  const engine = E.createEngine({ site: (h) => h.split(".").slice(-2).join(".") });
  engine.setRules("dynamic", [
    { id: 1, action: { type: "block" }, condition: { requestDomains: ["plain.example"] } },
    { id: 2, action: { type: "block" }, condition: { requestDomains: ["nav.example"], excludedResourceTypes: ["script"] } },
    { id: 3, action: { type: "block" }, condition: { urlFilter: "||path.example/ads/*.js^", resourceTypes: ["script"] } },
    { id: 4, action: { type: "block" }, condition: { requestDomains: ["tp.example"], domainType: "thirdParty" } },
    { id: 5, action: { type: "block" }, condition: { requestDomains: ["post.example"], requestMethods: ["post"] } },
    { id: 6, action: { type: "block" }, condition: { regexFilter: "^https://re\\.example/[0-9]+$", isUrlFilterCaseSensitive: true } },
    { id: 7, priority: 2, action: { type: "allow" }, condition: { requestDomains: ["ok.plain.example"] } },
  ]);
  const a = (url, type, initiator, method) => engine.evaluate({ url, type, initiator, method }).action;
  assert(a("https://plain.example/", "main_frame", null) === "none", "no resourceTypes: a navigation is not matched");
  assert(a("https://sub.plain.example/x", "image", "p.example") === "block", "subdomain of a rule host");
  assert(a("https://notplain.example/x", "image", "p.example") === "none", "a host that only ends with the same letters");
  assert(a("https://ok.plain.example/x", "image", "p.example") === "allow", "the higher allow wins");
  assert(a("https://nav.example/", "main_frame", null) === "block", "excludedResourceTypes alone: a navigation is matched");
  assert(a("https://nav.example/a.js", "script", "p.example") === "none", "the excluded type");
  assert(a("https://cdn.path.example/ads/x.js?v=1", "script", "p.example") === "block", "url filter with a path");
  assert(a("https://cdn.path.example/ads/x.jsx", "script", "p.example") === "none", "the separator must follow");
  assert(a("https://cdn.path.example/ADS/x.js", "script", "p.example") === "block", "url filters ignore case");
  assert(a("https://tp.example/x", "image", "www.tp.example") === "none", "same site: first party");
  assert(a("https://tp.example/x", "image", "other.example") === "block", "another site: third party");
  assert(a("https://tp.example/x", "image", null) === "block", "no initiator counts as third party");
  assert(a("https://post.example/x", "xmlhttprequest", "p.example", "POST") === "block", "method, any case");
  assert(a("https://post.example/x", "xmlhttprequest", "p.example", "GET") === "none", "another method");
  assert(a("https://re.example/123", "image", "p.example") === "block", "regex filter");
  assert(a("https://re.example/123x", "image", "p.example") === "none", "the regex has an end anchor");
  assert(a("ftp://plain.example/x", "other", "p.example") === "none", "not http or ws");
  assert(a("about:blank", "sub_frame", "p.example") === "none", "no host");
});

Deno.test("firefox engine: hostOf and the Firefox resource types", () => {
  assert(E.hostOf("https://A.Example.COM:8443/x?y#z") === "a.example.com", "port and case");
  assert(E.hostOf("wss://user:pw@h.example./s") === "h.example", "userinfo and trailing dot");
  assert(E.hostOf("https://[2001:db8::1]:443/") === "[2001:db8::1]", "IPv6");
  assert(E.hostOf("moz-extension://abc/x.js") === "" && E.hostOf("data:text/plain,x") === "" && E.hostOf(undefined) === "", "no web host");
  assert(E.resourceType("beacon") === "ping" && E.resourceType("imageset") === "image" && E.resourceType("speculative") === "other" && E.resourceType("xmlhttprequest") === "xmlhttprequest", "type map");
});

Deno.test("firefox engine: 20,000 decisions against the packed rules take well under a millisecond each", () => {
  const cases = corpus.cases;
  // The fastest of four rounds: a busy computer slows down some, a slow engine all.
  const rounds = [];
  for (let i = 0; i < 20000; ) {
    const t0 = performance.now();
    for (const end = i + 5000; i < end; i++) {
      const c = cases[i % cases.length];
      ENGINE.evaluate({ url: c.url, type: c.type, initiator: host(c.initiator), frames: c.initiator ? [c.initiator + "/"] : null });
    }
    rounds.push(Math.round(performance.now() - t0));
  }
  assert(Math.min(...rounds) < 1000, "5,000 decisions took " + rounds.join(", ") + " ms");
});
