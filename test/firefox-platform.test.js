// The Firefox platform layer (firefox/src/platform.js) with the real shared
// worker on top of it, in a model of a Firefox background page
// (fixtures/fake-firefox.js). The questions: do the worker's rule writes reach
// the matcher, do the master switch and "Allow this site" work as in Chrome,
// and does a broken start let requests through.
import corpus from "./fixtures/dnr-corpus.json" with { type: "json" };
import threat from "../src/rules/threat-network.json" with { type: "json" };
import general from "../src/rules/general-network.json" with { type: "json" };
import { loadFirefoxBackground, ORIGIN, settle, until } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const AD = corpus.cases.find((c) => c.expect === "block" && c.type === "image");
const THREAT_HOST = threat[0].condition.requestDomains[0];
const LISTS_ON = { settings: { v: 1, enabled: true, features: {} }, siteOverrides: {} };
const page = (host, extra) => Object.assign({ url: AD.url, type: "image", originUrl: "https://" + host + "/page", documentUrl: "https://" + host + "/page" }, extra);
const blocked = (r) => !!(r && r.cancel === true);

Deno.test("firefox platform: the start gives the worker its two missing interfaces and one blocking listener", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON) });
  assert(typeof w.root.importScripts === "function", "importScripts exists");
  assert(w.api.declarativeNetRequest === w.platform.facade, "chrome.declarativeNetRequest is the facade");
  assert(w.requestListeners.length === 1, "one listener");
  const l = w.requestListeners[0];
  assert(JSON.stringify(l.filter) === '{"urls":["<all_urls>"]}' && JSON.stringify(l.extra) === '["blocking"]', "all URLs, blocking");
  await settle();
  const s = await w.send({ source: "adgecko-fx", type: "status" });
  assert(s && s.ok && s.ready && s.facade && !s.error, JSON.stringify(s && { ready: s.ready, facade: s.facade, error: s.error }));
  assert(s.rules.skipped === 0, "skipped rules: " + s.rules.skipped);
  assert(s.rules.stores["static:general"].applied === general.length, "the general ruleset is loaded");
  assert(s.rules.stores["static:threat"].applied === threat.length, "the threat ruleset is loaded");
  assert(s.rulesets.every((r) => r.on), "all rulesets on: " + JSON.stringify(s.rulesets));
});

Deno.test("firefox platform: a request before the rules are loaded waits for them and is then decided", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON), worker: false });
  assert(w.platform.status().ready === false, "not ready at the first moment");
  const r = w.request(page("news.example"));
  assert(r && typeof r.then === "function", "the answer is a promise");
  assert(blocked(await r), "blocked after the load");
});

Deno.test("firefox platform: ad host blocked on a page, passed for the add-on, the browser and a stream-site frame; threat host blocked as a page", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON) });
  await settle();
  assert(blocked(await w.request(page("news.example"))), "an ordinary page: blocked");
  assert(!blocked(await w.request(page("news.example", { url: "https://news.example/logo.png" }))), "the page's own image: not blocked");
  assert(!blocked(await w.request({ url: AD.url, type: "xmlhttprequest", originUrl: ORIGIN + "/_generated_background_page.html", documentUrl: ORIGIN + "/_generated_background_page.html", tabId: -1 })), "a request of the add-on itself");
  assert(!blocked(await w.request({ url: AD.url, type: "other", tabId: -1 })), "a request with no page behind it");
  const inPlayer = { url: AD.url, type: "image", originUrl: "https://www.youtube.com/embed/x", documentUrl: "https://www.youtube.com/embed/x", frameId: 7, frameAncestors: [{ url: "https://news.example/page", frameId: 0 }] };
  assert(!blocked(await w.request(inPlayer)), "inside a YouTube frame: the stream-site rule passes it");
  assert(blocked(await w.request({ url: "https://" + THREAT_HOST + "/", type: "main_frame" })), "a typed threat address: blocked");
  assert(!blocked(await w.request({ url: "https://example.org/", type: "main_frame" })), "an ordinary navigation");
  const s = w.platform.status();
  assert(s.blocked === 2 && s.seen === 7, "counters: " + s.blocked + " of " + s.seen);
});

Deno.test("firefox platform: the frame chain is top document first, and a frame's own navigation uses its parents", async () => {
  const w = loadFirefoxBackground({ worker: false });
  const chain = w.platform.frameChain;
  assert(JSON.stringify(chain({ type: "image", documentUrl: "https://a.example/" })) === '["https://a.example/"]', "top frame");
  const nested = { type: "script", documentUrl: "https://c.example/", frameAncestors: [{ url: "https://b.example/" }, { url: "https://a.example/" }] };
  assert(JSON.stringify(chain(nested)) === '["https://a.example/","https://b.example/","https://c.example/"]', "nested: " + JSON.stringify(chain(nested)));
  const nav = { type: "sub_frame", documentUrl: "https://b.example/", frameAncestors: [{ url: "https://b.example/" }, { url: "https://a.example/" }] };
  assert(JSON.stringify(chain(nav)) === '["https://a.example/","https://b.example/"]', "frame navigation: " + JSON.stringify(chain(nav)));
  await settle(50);
});

Deno.test("firefox platform: Allow this site passes the site's requests and nothing else", async () => {
  const local = structuredClone(LISTS_ON);
  const w = loadFirefoxBackground({ local });
  await settle();
  assert(blocked(await w.request(page("news.example"))), "blocked before");
  await w.api.storage.local.set({ siteOverrides: { "news.example": { enabled: false } } });
  await settle();
  await until(() => /news\.example/.test(local.fxDynamicRules || ""), "the worker stores the allow rule");
  assert(!blocked(await w.request(page("news.example"))), "passed on the allowed site");
  assert(blocked(await w.request(page("other.example"))), "still blocked on another site");
  assert(blocked(await w.request(page("news.example", { url: "https://" + THREAT_HOST + "/x.js", type: "script" }))), "a threat host stays blocked on the allowed site");
  const stored = JSON.parse(local.fxDynamicRules);
  assert(stored.some((r) => r.action.type === "allow" && (r.condition.initiatorDomains || []).includes("news.example")), "the allow rule is in storage");
  await w.api.storage.local.set({ siteOverrides: {} });
  await settle();
  await until(() => !/news\.example/.test(local.fxDynamicRules || ""), "the worker removes the allow rule");
  assert(blocked(await w.request(page("news.example"))), "blocked again after the allow is removed");
});

Deno.test("firefox platform: the master switch off stops every block, and on brings them back", async () => {
  const local = { settings: { v: 1, enabled: false, features: {} }, siteOverrides: {} };
  const w = loadFirefoxBackground({ local });
  await settle();
  await until(() => w.platform.rulesetEnabled("general") === false && w.platform.rulesetEnabled("threat") === false, "the worker switches the rulesets off");
  assert(!blocked(await w.request(page("news.example"))), "ad host passes with the master switch off");
  assert(!blocked(await w.request({ url: "https://" + THREAT_HOST + "/", type: "main_frame" })), "threat host passes with the master switch off");
  assert(local.fxRulesets && local.fxRulesets.general === false && local.fxRulesets.threat === false, "ruleset state stored: " + JSON.stringify(local.fxRulesets));
  await w.api.storage.local.set({ settings: { v: 1, enabled: true, features: {} } });
  await settle();
  await until(() => w.platform.rulesetEnabled("general") === true && w.platform.rulesetEnabled("threat") === true, "the worker switches the rulesets on");
  assert(blocked(await w.request(page("news.example"))), "ad host blocked with the master switch on");
  assert(blocked(await w.request({ url: "https://" + THREAT_HOST + "/", type: "main_frame" })), "threat host blocked with the master switch on");
});

Deno.test("firefox platform: a new background page starts with the stored rules and ruleset state", async () => {
  const local = structuredClone(LISTS_ON);
  local.siteOverrides = { "news.example": { enabled: false } };
  const session = {};
  const first = loadFirefoxBackground({ local, session });
  await settle();
  await until(() => /news\.example/.test(local.fxDynamicRules || ""), "the worker stores the allow rule");
  assert(!blocked(await first.request(page("news.example"))), "allowed in the first page");
  // The page unloads; the next one has only the storage. No worker here, so
  // the answer can come from the stored rules alone.
  const second = loadFirefoxBackground({ local, session, worker: false });
  assert(!blocked(await second.request(page("news.example"))), "allowed in the second page, from storage");
  assert(blocked(await second.request(page("other.example"))), "and the lists still block");
  const off = loadFirefoxBackground({ local: { fxRulesets: { general: false } }, worker: false });
  assert(!blocked(await off.request(page("news.example"))), "a stored 'general off' holds");
  assert(blocked(await off.request({ url: "https://" + THREAT_HOST + "/", type: "main_frame" })), "the threat ruleset is on by default");
});

Deno.test("firefox platform: the rule interface answers callbacks and promises, and session rules stay out of local storage", async () => {
  const local = {};
  const session = {};
  const w = loadFirefoxBackground({ local, session, worker: false });
  const dnr = w.api.declarativeNetRequest;
  const rule = { id: 700001, priority: 2000010, action: { type: "block" }, condition: { requestDomains: ["feed-bad.example"], resourceTypes: ["main_frame", "script"] } };
  await new Promise((resolve) => dnr.updateSessionRules({ addRules: [rule] }, () => { assert(w.api.runtime.lastError === undefined, "no lastError"); resolve(); }));
  assert((await dnr.getSessionRules()).length === 1, "promise form");
  assert(Array.isArray(session.fxSessionRules) && session.fxSessionRules.length === 1 && !("fxSessionRules" in local), "kept in the session area only");
  assert(blocked(await w.request({ url: "https://feed-bad.example/", type: "main_frame" })), "the session rule blocks");
  await dnr.updateDynamicRules({ addRules: [{ id: 950000, priority: 2000020, action: { type: "allow" }, condition: { requestDomains: ["feed-bad.example"] } }] });
  assert(blocked(await w.request({ url: "https://feed-bad.example/", type: "main_frame" })), "an allow with no resource types does not reach a navigation");
  assert(!blocked(await w.request({ url: "https://feed-bad.example/a.js", type: "script", originUrl: "https://p.example/", documentUrl: "https://p.example/" })), "the higher allow wins for a script");
  await dnr.updateDynamicRules({ removeRuleIds: [950000, 12345] });
  const got = await new Promise((resolve) => dnr.getDynamicRules(resolve));
  assert(Array.isArray(got) && got.length === 0, "removed; a missing id is ignored");
  assert((await dnr.getEnabledRulesets()).join() === "general,ubo-youtube,threat", "enabled rulesets");
  await dnr.updateEnabledRulesets({ disableRulesetIds: ["general", "no-such-set"] });
  assert((await dnr.getEnabledRulesets()).join() === "ubo-youtube,threat" && !("no-such-set" in local.fxRulesets), "an unknown ruleset id is ignored");
});

Deno.test("firefox platform: when the rule files cannot be read, requests pass and the status says why", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON), worker: false, failFetch: (p) => p.startsWith("src/rules/") });
  assert(!blocked(await w.request(page("news.example"))), "not blocked");
  const s = w.platform.status();
  assert(s.ready === true && typeof s.error === "string" && s.error.includes("ruleset"), "status: " + JSON.stringify({ ready: s.ready, error: s.error }));
  assert(w.warnings.some((x) => x.includes("adgecko: ruleset")), "a warning names the ruleset");
  const none = loadFirefoxBackground({ worker: false, failFetch: () => true });
  assert(!blocked(await none.request({ url: "https://" + THREAT_HOST + "/", type: "main_frame" })), "no rules at all: the navigation passes");
});

Deno.test("firefox platform: a listener that throws lets the request through", async () => {
  const w = loadFirefoxBackground({ worker: false });
  await settle(50);
  const r = w.requestListeners[0].fn(null);
  assert(r && !r.cancel, "no cancel for a broken call");
});

Deno.test("firefox platform: with the all-websites permission the toolbar button keeps its normal panel and no warning", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON) });
  await settle();
  const s = await w.send({ source: "adgecko-fx", type: "status" });
  assert(s.hostAccess === true, "status: " + s.hostAccess);
  assert(JSON.stringify(w.permissionChecks[0]) === '{"origins":["<all_urls>"]}', "asked Firefox for all URLs: " + JSON.stringify(w.permissionChecks[0]));
  assert(w.button.popup === "src/popup.html" && w.button.text === "", "button: " + JSON.stringify({ popup: w.button.popup, text: w.button.text }));
});

Deno.test("firefox platform: without the all-websites permission the button warns and its panel asks for it; when it comes back the normal panel is back", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON), hostAccess: false });
  await settle();
  let s = await w.send({ source: "adgecko-fx", type: "status" });
  assert(s.hostAccess === false && s.ready === true, "status: " + JSON.stringify({ hostAccess: s.hostAccess, ready: s.ready }));
  assert(w.button.popup === "fx/access.html" && w.button.text === "!", "warning on the button: " + JSON.stringify({ popup: w.button.popup, text: w.button.text }));
  // The user allows it (the panel's button, or the Add-ons page).
  w.setHostAccess(true);
  await settle(50);
  s = await w.send({ source: "adgecko-fx", type: "status" });
  assert(s.hostAccess === true, "status after the grant: " + s.hostAccess);
  assert(w.button.popup === "src/popup.html" && w.button.text === "", "normal button after the grant: " + JSON.stringify({ popup: w.button.popup, text: w.button.text }));
  // Switched off again on the Add-ons page.
  w.setHostAccess(false);
  await settle(50);
  assert(w.button.popup === "fx/access.html" && w.button.text === "!", "warning after the removal");
  // The panel's own message makes the background page look again.
  w.setHostAccess(true);
  s = await w.send({ source: "adgecko-fx", type: "access" });
  assert(s.hostAccess === true && w.button.popup === "src/popup.html", "the panel's message: " + JSON.stringify({ hostAccess: s.hostAccess, popup: w.button.popup }));
});

Deno.test("firefox platform: a new background page takes away the warning an older one left, and a Firefox without the permission call changes nothing", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON), worker: false });
  await settle(50);
  // Every check sets the panel, so a warning of an earlier page does not stay.
  assert(w.button.popup === "src/popup.html", "the panel is set at the start: " + w.button.popup);
  delete w.api.permissions.contains;
  assert((await w.platform.checkAccess()) === true, "no call: the last answer stays");
  w.api.permissions.contains = () => Promise.reject(new Error("no"));
  assert((await w.platform.checkAccess()) === true && /permission check/.test(w.platform.status().error), "a failed check is noted and changes nothing");
});

Deno.test("firefox platform: a ruleset in parts loads as one, and the worker's fetch of the Chrome path gets the whole array", async () => {
  const { splitRules } = await import("../scripts/build-firefox.mjs");
  const { rulesetList } = await import("../scripts/build-firefox.mjs");
  const manifest = JSON.parse(Deno.readTextFileSync(new URL("../manifest.json", import.meta.url)));
  const list = rulesetList(manifest);
  const parts = splitRules(general, 1024 * 1024);
  const files = {};
  const g = list.find((r) => r.id === "general");
  g.parts = parts.map((text, i) => {
    const p = "fx/rules/parts/general." + (i + 1) + ".json";
    files[p] = text;
    return p;
  });
  // The Chrome path is not in the package: a read of it would fail.
  const w = loadFirefoxBackground({ local: structuredClone(LISTS_ON), rulesetList: list, files, failFetch: (p) => p === g.path });
  await settle();
  const s = await w.send({ source: "adgecko-fx", type: "status" });
  assert(parts.length > 3 && s.ready && !s.error, "parts " + parts.length + ", error " + s.error);
  assert(s.rules.stores["static:general"].applied === general.length, "every rule of the parts is loaded");
  assert(blocked(await w.request(page("news.example"))), "the lists block from the parts");
  const res = await w.root.fetch(ORIGIN + "/" + g.path);
  const rules = await res.json();
  assert(res.ok && rules.length === general.length && rules[0].id === general[0].id && rules[rules.length - 1].id === general[general.length - 1].id, "the whole array for the worker");
  const other = await w.root.fetch(ORIGIN + "/src/rules/threat-network.json");
  assert((await other.json()).length === threat.length, "another file goes to the browser's fetch");
});
