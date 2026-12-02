// PR 5 of docs/proposals/stand-ins.md: the pure parts of the measurement
// script scripts/stand-in-probe.mjs. The probe must judge a request right
// ("leaked" wins over everything), build only rules in the shape of controls
// C10 and C11, change only the manifest of its copy, and use a request host
// that the packed `general` ruleset blocks as a whole host. The probe itself
// needs Chrome and is not run here.
import {
  ALLOWED_TYPES, FORBIDDEN_TYPES, PAGE_HOSTS, REQUEST_HOST, STAND_IN_ID_BASE, STAND_IN_ORIGINS,
  STAND_IN_PRIORITY, TYPE_FILES, classify, extensionHost, hostResolverRules, ruleShapeOk,
  standInFiles, standInRule, tagOfPath, tagUrl, variantManifest, wholeHostBlock,
} from "../scripts/lib/stand-in-probe-core.mjs";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const readJson = (p) => JSON.parse(Deno.readTextFileSync(new URL("../" + p, import.meta.url)));

Deno.test("classify: a server hit is a leak, whatever the page saw", () => {
  const r1 = classify({ serverHits: 1, finalUrl: "chrome-extension://abc/src/stand-ins/noop.json" });
  assert(r1 === "leaked", "hit plus extension response: " + r1);
  const r2 = classify({ serverHits: 0, finalUrl: "chrome-extension://abc/src/stand-ins/noop.json" });
  assert(r2 === "served", "extension response: " + r2);
  const r3 = classify({ errorText: "net::ERR_BLOCKED_BY_CLIENT" });
  assert(r3 === "blocked", "blocked: " + r3);
  const r4 = classify({ errorText: "net::ERR_FAILED" });
  assert(r4 === "failed", "other error: " + r4);
  const r5 = classify({});
  assert(r5 === "no-request", "nothing: " + r5);
});

Deno.test("standInRule: every type of the allow-list passes the shape check", () => {
  ALLOWED_TYPES.forEach((t, i) => {
    const r = standInRule(i + 1, t);
    assert(ruleShapeOk(r), "shape of " + t + ": " + JSON.stringify(r));
    assert(r.id === STAND_IN_ID_BASE + i + 1, "id of " + t + ": " + r.id);
    assert(r.priority === STAND_IN_PRIORITY && STAND_IN_PRIORITY === 1000, "priority " + r.priority);
  });
  assert(1 < STAND_IN_PRIORITY && STAND_IN_PRIORITY < 10000, "priority between the list block and Allow this site");
});

Deno.test("ruleShapeOk: refuses targets and types outside C10 and C11", () => {
  const good = standInRule(1, "xmlhttprequest");
  const bad = (f) => { const r = JSON.parse(JSON.stringify(good)); f(r); return r; };
  const cases = {
    url: bad((r) => { r.action.redirect = { url: "https://x.example/" }; }),
    extra: bad((r) => { r.action.redirect.transform = {}; }),
    dotdot: bad((r) => { r.action.redirect.extensionPath = "/src/stand-ins/../popup.html"; }),
    unknown: bad((r) => { r.action.redirect.extensionPath = "/src/stand-ins/other.json"; }),
    noDomains: bad((r) => { delete r.condition.requestDomains; }),
    noTypes: bad((r) => { delete r.condition.resourceTypes; }),
    priority: bad((r) => { r.priority = 1; }),
    id: bad((r) => { r.id = 700001; }),
    block: bad((r) => { r.action = { type: "block" }; }),
  };
  for (const t of FORBIDDEN_TYPES) cases["type-" + t] = bad((r) => { r.condition.resourceTypes = [t]; });
  for (const [k, r] of Object.entries(cases)) assert(!ruleShapeOk(r), "accepted: " + k);
  let threw = false;
  try { standInRule(1, "main_frame"); } catch { threw = true; }
  assert(threw, "standInRule must refuse main_frame");
});

Deno.test("variantManifest: changes only the copy, with one exact web-accessible entry", () => {
  const base = readJson("manifest.json");
  const before = JSON.stringify(base);
  const m = variantManifest(base, { optionalAll: true, dynamicUrl: true, version: "9.9.9" });
  assert(JSON.stringify(base) === before, "the input manifest changed");
  assert(JSON.stringify(m.optional_host_permissions) === JSON.stringify(STAND_IN_ORIGINS), "optional hosts " + JSON.stringify(m.optional_host_permissions));
  assert(m.web_accessible_resources.length === 1, "one entry: " + m.web_accessible_resources.length);
  const e = m.web_accessible_resources[0];
  assert(e.use_dynamic_url === true, "use_dynamic_url " + e.use_dynamic_url);
  assert(JSON.stringify(e.matches) === '["<all_urls>"]', "matches " + JSON.stringify(e.matches));
  assert(e.resources.every((r) => /^src\/stand-ins\/noop\.[a-z]+$/.test(r)), "exact names: " + e.resources.join(" "));
  assert(m.version === "9.9.9", "version " + m.version);
  assert(JSON.stringify(m.host_permissions) === JSON.stringify(base.host_permissions), "host permissions changed without hosts");
  const g = variantManifest(base, { hosts: ["http://news.example/*"], war: false });
  assert(g.host_permissions.at(-1) === "http://news.example/*", "extra host " + g.host_permissions.at(-1));
  assert(!("web_accessible_resources" in g) && !("optional_host_permissions" in g), "war:false adds nothing else");
  assert(!("web_accessible_resources" in base) && !("optional_host_permissions" in base), "the repository manifest has neither key");
});

Deno.test("standInFiles: one file for each type, all small", () => {
  const files = standInFiles();
  for (const f of Object.values(TYPE_FILES)) assert(f in files, "missing " + f);
  const gif = files["noop.gif"];
  assert(String.fromCharCode(...gif.slice(0, 6)) === "GIF89a", "gif header");
  const wav = files["noop.wav"];
  assert(String.fromCharCode(...wav.slice(0, 4)) === "RIFF" && String.fromCharCode(...wav.slice(8, 12)) === "WAVE", "wav header");
  for (const [f, b] of Object.entries(files)) assert(b.length < 2048, f + " is " + b.length + " bytes");
});

Deno.test("wholeHostBlock: the request host of the probe is blocked as a whole host by general", () => {
  const rules = readJson("src/rules/general-network.json");
  const id = wholeHostBlock(rules, REQUEST_HOST);
  assert(id !== null, REQUEST_HOST + " has no whole-host block in general-network.json");
  // brightline.tv has a block with conditions (types, third party): not whole-host.
  const fake = [{ id: 1, action: { type: "block" }, condition: { requestDomains: ["a.example"], excludedResourceTypes: ["xmlhttprequest"] } }];
  assert(wholeHostBlock(fake, "x.a.example") === null, "a block with conditions counted");
  assert(wholeHostBlock([{ id: 2, action: { type: "block" }, condition: { requestDomains: ["a.example"] } }], "xa.example") === null, "xa.example is not under a.example");
  assert(wholeHostBlock([{ id: 3, action: { type: "block" }, condition: { requestDomains: ["a.example"] } }], "x.a.example") === 3, "subdomain not found");
});

Deno.test("hostResolverRules: probe hosts go to loopback, every other host fails", () => {
  const s = hostResolverRules(8123);
  for (const h of [...PAGE_HOSTS, REQUEST_HOST]) assert(s.includes(`MAP ${h} 127.0.0.1:8123`), "missing " + h + ": " + s);
  assert(s.endsWith("MAP * ~NOTFOUND"), "catch-all last: " + s);
  let threw = false;
  try { hostResolverRules(0); } catch { threw = true; }
  assert(threw, "port 0 accepted");
});

Deno.test("tags and extension hosts round-trip", () => {
  const u = tagUrl("image", "granted-image");
  assert(u === `http://${REQUEST_HOST}/sa/granted-image/noop.gif`, u);
  assert(tagOfPath(new URL(u).pathname) === "granted-image", "tag " + tagOfPath(new URL(u).pathname));
  assert(tagOfPath("/other") === "", "no tag");
  assert(extensionHost("chrome-extension://abcdef/src/x") === "abcdef", "id");
  assert(extensionHost("https://abcdef/") === "", "not an extension address");
});
