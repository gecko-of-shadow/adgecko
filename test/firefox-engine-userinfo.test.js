// Audit of 0.3.28, HIGH-02: a user name in a URL must not change what the
// Firefox matcher (firefox/src/engine.js) answers. Before the fix, the "||"
// anchor could start inside the userinfo part, so
// "https://allowed.example@ads.example/x.js" matched the allow rule
// "||allowed.example^", and that allow won over the block of ads.example.
// Chrome anchors "||" to the real host; the Firefox build reads the same rule
// objects and must give the same answer.
import "../firefox/src/engine.js";
import general from "../src/rules/general-network.json" with { type: "json" };
import threat from "../src/rules/threat-network.json" with { type: "json" };
import { evaluate as reference, stripUserinfo } from "./fixtures/dnr-matcher.js";

function assert(c, l) { if (!c) throw new Error(l); }
const E = globalThis.GeckoFxEngine;

const RULES = [
  { id: 1, priority: 1, action: { type: "block" }, condition: { requestDomains: ["ads.example"] } },
  { id: 2, priority: 1, action: { type: "allow" }, condition: { urlFilter: "||allowed.example^" } },
  { id: 3, priority: 1, action: { type: "block" }, condition: { urlFilter: "||tracker.example/pixel" } },
];

function engineOf(rules) {
  const e = E.createEngine();
  e.setRules("static:test", rules);
  return e;
}

const req = (url, type = "script") => ({ url, type, method: "get", initiator: "site.example" });

Deno.test("firefox engine: a host in the user name does not pick an allow rule (HIGH-02)", () => {
  const engine = engineOf(RULES);
  const cases = [
    ["https://allowed.example@ads.example/x.js", "block"],
    ["https://allowed.example:secret@ads.example/x.js", "block"],
    ["https://allowed.example%2f@ads.example/x.js", "block"],
    ["https://www.allowed.example@ads.example/x.js", "block"],
    ["https://ads.example/x.js", "block"],
    ["https://allowed.example/a.js", "allow"],
    ["https://user:pw@allowed.example/a.js", "allow"],
    ["https://ads.example@allowed.example/a.js", "allow"],
  ];
  for (const [url, want] of cases) {
    const got = engine.evaluate(req(url)).action;
    assert(got === want, `${url}: engine ${got}, want ${want}`);
    const ref = reference(RULES, req(url)).action;
    assert(ref === want, `${url}: reference ${ref}, want ${want}`);
  }
});

Deno.test("firefox engine: a block named in the user name does not block another host (HIGH-02)", () => {
  const engine = engineOf(RULES);
  const url = "https://tracker.example@cdn.example/pixel.gif";
  assert(engine.evaluate(req(url, "image")).action === "none", "engine blocked " + url);
  assert(reference(RULES, req(url, "image")).action === "none", "reference blocked " + url);
  assert(engine.evaluate(req("https://tracker.example/pixel.gif", "image")).action === "block", "the real host must stay blocked");
});

Deno.test("firefox engine: a document URL with a user name does not pass an allowAllRequests rule down (HIGH-02)", () => {
  const rules = [
    { id: 1, priority: 1, action: { type: "block" }, condition: { requestDomains: ["ads.example"] } },
    { id: 2, priority: 2, action: { type: "allowAllRequests" }, condition: { urlFilter: "||trusted.example^", resourceTypes: ["main_frame"] } },
  ];
  const engine = engineOf(rules);
  const through = engine.evaluate({ ...req("https://ads.example/x.js"), frames: ["https://trusted.example@evil.example/"] });
  assert(through.action === "block", "allowAllRequests passed down from a user name: " + through.action);
  const real = engine.evaluate({ ...req("https://ads.example/x.js"), frames: ["https://trusted.example/"] });
  assert(real.action === "allow", "the real trusted page must still allow: " + real.action);
});

Deno.test("firefox engine: response rewrites (matchAll) ignore the user name too (HIGH-02)", () => {
  const store = E.buildStore([{ id: 7, priority: 1, action: { type: "block" }, condition: { urlFilter: "||allowed.example^" } }]);
  assert(E.matchAll(store, req("https://allowed.example@ads.example/x.js")).length === 0, "matchAll matched the user name");
  assert(E.matchAll(store, req("https://allowed.example/x.js")).length === 1, "matchAll must still match the host");
});

Deno.test("firefox engine: only the user name is taken off, never a part of the path or query", () => {
  const cases = [
    ["https://a:b@c.example/x", "https://c.example/x"],
    ["https://a@c.example/", "https://c.example/"],
    ["wss://a%40b@c.example/s", "wss://c.example/s"],
    ["https://cdn.example/u/@x/a.js", "https://cdn.example/u/@x/a.js"],
    ["https://cdn.example/?mail=a@b.example", "https://cdn.example/?mail=a@b.example"],
    ["https://cdn.example/#a@b", "https://cdn.example/#a@b"],
    ["https://cdn.example/a.js", "https://cdn.example/a.js"],
  ];
  for (const [url, want] of cases) assert(stripUserinfo(url) === want, `${url} -> ${stripUserinfo(url)}, want ${want}`);
  // An "@" in the path or the query still matches a filter that names it.
  const rules = [{ id: 1, priority: 1, action: { type: "block" }, condition: { urlFilter: "/u/@x/" } }];
  assert(engineOf(rules).evaluate(req("https://cdn.example/u/@x/a.js")).action === "block", "a filter with '@' in the path must still match");
});

// The real lists: put the host of each shipped "||host^" allow rule in front
// of a blocked host as a user name. The answer must stay the one for the
// blocked host alone.
Deno.test("firefox engine: with the shipped rules, a user name never changes the answer", () => {
  const packed = [].concat(general, threat);
  const engine = engineOf(packed);
  const allows = []; // [host, resource type]
  for (const r of general) {
    const f = r.condition && r.condition.urlFilter;
    if (r.action.type !== "allow" || !f || r.condition.initiatorDomains) continue;
    const m = /^\|\|([a-z0-9.-]+\.[a-z]+)[\^/]/.exec(f);
    if (m) allows.push([m[1], (r.condition.resourceTypes || ["script"])[0]]);
  }
  const blockHosts = [];
  for (const r of threat) {
    if (r.action.type === "block" && r.condition.requestDomains) blockHosts.push(...r.condition.requestDomains.slice(0, 40 - blockHosts.length));
    if (blockHosts.length >= 40) break;
  }
  assert(allows.length >= 20, "allow hosts found: " + allows.length);
  assert(blockHosts.length >= 20, "block hosts found: " + blockHosts.length);
  let checked = 0;
  const step = Math.max(1, Math.floor(allows.length / 300));
  for (let i = 0; i < allows.length; i += step) {
    const [a, type] = allows[i];
    const b = blockHosts[i % blockHosts.length];
    const plain = engine.evaluate(req("https://" + b + "/ad.js", type)).action;
    const url = "https://" + a + "@" + b + "/ad.js";
    const got = engine.evaluate(req(url, type)).action;
    assert(got === plain, `${url} (${type}): ${got}, without the user name ${plain}`);
    const ref = reference(packed, req(url, type)).action;
    assert(ref === plain, `${url}: reference ${ref}, without the user name ${plain}`);
    checked++;
  }
  assert(checked >= 20, "checked " + checked);
});

Deno.test("firefox engine: double-@ and backslash-@ userinfo cannot defeat a priority-2M threat block", () => {
  const rules = [
    { id: 1, priority: 2000000, action: { type: "block" }, condition: { requestDomains: ["ads.example"] } },
    { id: 2, priority: 1, action: { type: "allow" }, condition: { urlFilter: "||allowed.example^" } },
    { id: 3, priority: 2000000, action: { type: "allow" }, condition: { urlFilter: "||allowed.example^" } },
  ];
  const engine = engineOf(rules);
  const store = E.buildStore([rules[1]]);
  const userInfo = (...parts) => "https://" + parts.join("@") + "/x.js";
  const hostCases = [
    [userInfo("x", "allowed.example", "ads.example"), "ads.example"],
    [userInfo("a", "b", "ads.example:8443"), "ads.example"],
    ["https://ads.example\\@allowed.example/x.js", "ads.example"],
    [userInfo("ads.example\\foo", "allowed.example"), "ads.example"],
    [userInfo("x", "allowed.example\\", "ads.example"), "allowed.example"],
    [userInfo("x", "allowed.example", "ads.example."), "ads.example"],
    ["https://user@host\\path", "host"],
    ["https://foo@[::1]:8080/x", "[::1]"],
    ["https://ads.example\\.allowed.example/x.js", "ads.example"],
  ];
  for (const [url, wantHost] of hostCases) {
    assert(E.hostOf(url) === wantHost, `hostOf(${url}): got ${E.hostOf(url)}, want ${wantHost}`);
  }
  const blockCases = [
    userInfo("x", "allowed.example", "ads.example"),
    "https://ads.example\\@allowed.example/x.js",
    "https://ads.example\\.allowed.example/x.js",
  ];
  for (const url of blockCases) {
    const res = engine.evaluate(req(url));
    assert(res.action === "block" && res.rule && res.rule.id === 1, `${url}: got ${JSON.stringify(res)}, want block rule 1`);
    assert(E.matchAll(store, req(url)).length === 0, `matchAll should not match allowed.example in ${url}`);
  }
});
