// The Firefox response rewriter (firefox/src/responses.js) and its rule file
// (firefox/rules/youtube-responses.json, made by scripts/sync-firefox-youtube.mjs),
// in the model of a Firefox background page (fixtures/fake-firefox.js) with
// the real shared worker. The questions: does the YouTube player data lose
// its ad entries on the way, does everything else pass byte for byte, and do
// the master switch and the limits work.
import file from "../firefox/rules/youtube-responses.json" with { type: "json" };
import meta from "../src/vendor/ubo-youtube-meta.json" with { type: "json" };
import { loadFirefoxBackground, settle, until } from "./fixtures/fake-firefox.js";
import { collect, splitOptions, toRule } from "../scripts/sync-firefox-youtube.mjs";

function assert(c, l) { if (!c) throw new Error(l); }
const ON = { settings: { v: 1, enabled: true, features: {} }, siteOverrides: {} };
const PLAYER = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
const GET_WATCH = "https://www.youtube.com/youtubei/v1/get_watch?prettyPrint=false";
const FROM_YT = { originUrl: "https://www.youtube.com/watch?v=abc", documentUrl: "https://www.youtube.com/watch?v=abc" };
const BODY = '{"responseContext":{},"playabilityStatus":{"status":"OK"},"adPlacements":[{"adPlacementRenderer":{}}],"adSlots":[{"adSlotRenderer":{}}],"videoDetails":{"videoId":"abc","title":"adPlacements in a title"}}';

async function ready(opts) {
  const w = loadFirefoxBackground(Object.assign({ local: structuredClone(ON) }, opts));
  await settle();
  await w.responses.ready;
  return w;
}

Deno.test("firefox responses: the rule file is uBO's Firefox-only YouTube replace= filters, at the Chrome sync's uBO release", () => {
  assert(file.rules.length >= 8, "rules: " + file.rules.length);
  assert(file.ublock_tag === meta.ublock_tag && file.ublock_commit === meta.ublock_commit, "same uBO release as the Chrome sync: " + file.ublock_tag + " " + file.ublock_commit);
  assert(/^[0-9a-f]{40}$/.test(file.uassets_commit) && /Z$/.test(file.generated_at_utc), "provenance");
  const urls = new Set(file.rules.map((r) => r.condition.urlFilter));
  for (const u of ["||www.youtube.com/youtubei/v1/player?", "||youtube.com/youtubei/v1/get_watch?"]) assert(urls.has(u), "has " + u);
  for (const r of file.rules) {
    assert(/replace=\//.test(r.filter) && r.filter.startsWith("||"), "from a replace= network filter: " + r.filter);
    assert(r.condition.domainType === "firstParty" && JSON.stringify(r.condition.resourceTypes) === '["xmlhttprequest"]', "1p xhr: " + r.filter);
    assert(["adPlacements", "adSlots"].includes(r.replace.pattern) && r.replace.replacement === "no_ads" && r.replace.flags === "", "uBO's parse of the value (quotes taken off): " + JSON.stringify(r.replace));
  }
  assert(file.skipped.every((s) => typeof s.why === "string" && s.why), "each skipped line says why");
});

Deno.test("firefox responses: every rule compiles and lies inside the listener filter", async () => {
  const w = await ready();
  const s = w.responses.status();
  assert(s.ready && s.listening && s.rules === file.rules.length && s.skipped === 0 && !s.error, JSON.stringify(s));
  const raw = file.rules.map((r) => ({ id: r.id, condition: r.condition }));
  assert(w.responses.covered(raw), "covered");
  assert(!w.responses.covered([{ id: 1, condition: { requestDomains: ["example.com"], resourceTypes: ["xmlhttprequest"] } }]), "another host is not covered");
  assert(!w.responses.covered([{ id: 1, condition: { requestDomains: ["www.youtube.com"], resourceTypes: ["image"] } }]), "another type is not covered");
  // The first header listener is the rewriter's; the script control adds one
  // for documents (firefox/src/scripts.js).
  const l = w.headerListeners[0];
  assert(w.headerListeners.length === 2 && JSON.stringify(l.extra) === '["blocking","responseHeaders"]', "one blocking listener with headers for the rewrites");
  assert(JSON.stringify(w.headerListeners[1].filter.types) === '["main_frame","sub_frame"]', "the other one is for documents only");
  assert(l.filter.urls.includes("*://*.youtube.com/*") && !l.filter.urls.includes("<all_urls>"), "YouTube hosts only: " + l.filter.urls);
});

Deno.test("firefox responses: the player data loses its ad entries; the rest of the body stays", async () => {
  const w = await ready();
  const r = await w.respond(Object.assign({ url: PLAYER }, FROM_YT), BODY);
  assert(r.filtered && r.closed, "filtered and closed");
  const out = JSON.parse(r.body);
  assert(!("adPlacements" in out) && !("adSlots" in out), "no ad keys: " + r.body.slice(0, 160));
  assert(out.videoDetails.title === "adPlacements in a title", "only the first match of each rule, as uBO: the title is kept");
  assert(out.videoDetails.videoId === "abc" && out.playabilityStatus.status === "OK", "the rest is the same");
  const g = await w.respond(Object.assign({ url: GET_WATCH }, FROM_YT), BODY);
  assert(g.filtered && !g.body.includes('"adPlacements"'), "get_watch too");
  assert(w.responses.status().rewritten === 2, "counted: " + JSON.stringify(w.responses.status()));
});

Deno.test("firefox responses: a body in many pieces, cut inside the word, is rewritten as one", async () => {
  const w = await ready();
  const at = BODY.indexOf("adPlace") + 3;
  const r = await w.respond(Object.assign({ url: PLAYER }, FROM_YT), [BODY.slice(0, at), BODY.slice(at, at + 5), BODY.slice(at + 5)]);
  assert(r.filtered && !r.body.includes('"adPlacements"') && r.body.includes('"no_ads"'), r.body.slice(0, 120));
});

Deno.test("firefox responses: other URLs, other sites, other types and other answers are not touched", async () => {
  const w = await ready();
  const cases = [
    ["another YouTube path", { url: "https://www.youtube.com/youtubei/v1/next?x=1" }],
    ["another host", { url: "https://www.example.com/youtubei/v1/player?x=1" }],
    ["a third-party page asks", { url: PLAYER, originUrl: "https://news.example/", documentUrl: "https://news.example/" }],
    ["status 404", { url: PLAYER, statusCode: 404 }],
    ["a download", { url: PLAYER, responseHeaders: [{ name: "Content-Type", value: "application/json" }, { name: "Content-Disposition", value: "attachment; filename=x.json" }] }],
    ["another charset", { url: PLAYER, responseHeaders: [{ name: "Content-Type", value: "application/json; charset=iso-8859-1" }] }],
    ["a picture", { url: PLAYER, responseHeaders: [{ name: "Content-Type", value: "image/png" }] }],
    ["a PUT", { url: PLAYER, method: "PUT" }],
  ];
  for (const [label, d] of cases) {
    const r = await w.respond(Object.assign({}, FROM_YT, d), BODY);
    assert(!r.filtered && r.body === BODY, label + ": " + JSON.stringify({ filtered: r.filtered }));
  }
  assert(w.responses.status().rewritten === 0, "nothing rewritten");
});

Deno.test("firefox responses: a body that no rule changes goes back byte for byte, broken UTF-8 included", async () => {
  const w = await ready();
  const bytes = new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0xfe, 0xc3, 0x22, 0x7d]); // {"a":"<bad bytes>"}
  const r = await w.respond(Object.assign({ url: PLAYER }, FROM_YT), [bytes]);
  assert(r.filtered && r.closed, "filtered");
  assert(r.bytes.length === bytes.length && r.bytes.every((b, i) => b === bytes[i]), "same bytes");
  assert(w.responses.status().unchanged === 1, "counted as unchanged");
});

Deno.test("firefox responses: a body over 10 MB passes unchanged and the filter lets go", async () => {
  const w = await ready();
  const MB = new Uint8Array(1024 * 1024).fill(0x20);
  const head = new TextEncoder().encode('{"adPlacements":[]}');
  const parts = [head].concat(Array.from({ length: 11 }, () => MB));
  const r = await w.respond(Object.assign({ url: PLAYER }, FROM_YT), parts);
  assert(r.filtered && r.disconnected && !r.closed, "disconnected");
  assert(r.bytes.length === head.length + 11 * MB.length, "all bytes: " + r.bytes.length);
  assert(new TextDecoder().decode(r.bytes.slice(0, head.length)) === '{"adPlacements":[]}', "the head unchanged");
  assert(w.responses.status().passed === 1, "counted as passed");
});

Deno.test("firefox responses: the master switch off stops the rewrites, Allow this site on YouTube does not (as the ubo-youtube rules in Chrome)", async () => {
  const local = structuredClone(ON);
  const w = await ready({ local });
  await w.api.storage.local.set({ siteOverrides: { "www.youtube.com": { enabled: false }, "youtube.com": { enabled: false } } });
  await settle();
  let r = await w.respond(Object.assign({ url: PLAYER }, FROM_YT), BODY);
  assert(r.filtered && !r.body.includes('"adPlacements"'), "rewritten with Allow this site on YouTube");
  await w.api.storage.local.set({ settings: { v: 1, enabled: false, features: {} } });
  await settle();
  await until(() => w.platform.rulesetEnabled("ubo-youtube") === false, "the worker switches the ruleset off");
  r = await w.respond(Object.assign({ url: PLAYER }, FROM_YT), BODY);
  assert(!r.filtered && r.body === BODY, "not touched with the master switch off");
  await w.api.storage.local.set({ settings: { v: 1, enabled: true, features: {} } });
  await settle();
  await until(() => w.platform.rulesetEnabled("ubo-youtube") === true, "the worker switches the ruleset on");
  r = await w.respond(Object.assign({ url: PLAYER }, FROM_YT), BODY);
  assert(r.filtered && !r.body.includes('"adPlacements"'), "rewritten again with the master switch on");
});

Deno.test("firefox responses: a response right after the start waits for the rule file; a bad rule is skipped; a failing rewrite gives the original", async () => {
  const w = loadFirefoxBackground({ local: structuredClone(ON) });
  const first = w.respond(Object.assign({ url: PLAYER }, FROM_YT), BODY);
  const r = await first;
  assert(r.filtered && !r.body.includes('"adPlacements"'), "rewritten after the wait");

  const bad = { rules: [
    { id: 1, condition: { requestDomains: ["www.youtube.com"], urlFilter: "||www.youtube.com/youtubei/v1/player?", resourceTypes: ["xmlhttprequest"] }, replace: { pattern: "(", flags: "", replacement: "" } },
    { id: 2, condition: { requestDomains: ["www.youtube.com"], bogus: true }, replace: { pattern: "a", flags: "", replacement: "b" } },
    { id: 3, condition: { requestDomains: ["www.youtube.com"], urlFilter: "||www.youtube.com/youtubei/v1/player?", resourceTypes: ["xmlhttprequest"] }, replace: { pattern: "adSlots", flags: "", replacement: "no_ads" } },
  ] };
  const w2 = loadFirefoxBackground({ local: structuredClone(ON), responseRules: bad });
  await settle();
  await w2.responses.ready;
  const s = w2.responses.status();
  assert(s.rules === 1 && s.skipped === 2, "one good rule, two skipped: " + JSON.stringify(s));
  const r2 = await w2.respond(Object.assign({ url: PLAYER }, FROM_YT), BODY);
  assert(r2.filtered && !r2.body.includes('"adSlots"') && r2.body.includes('"adPlacements"'), "the good rule works alone");

  // A replacement that throws inside String.replace: the original goes out.
  const list = [{ id: 9, re: /a/, get replacement() { throw new Error("boom"); } }];
  let threw = false;
  try { w2.responses.rewriteText("abc", list); } catch { threw = true; }
  assert(threw, "the model replacement throws");
  w2.responses.filterBody("x1", list);
  const f = w2.streams[w2.streams.length - 1];
  f.ondata({ data: new TextEncoder().encode("abc").buffer });
  f.onstop({});
  assert(f.closed && new TextDecoder().decode(f.written[0]) === "abc", "the original bytes, and the stream is closed");
  assert(/rewrite: boom/.test(w2.responses.status().error), "the error is in the status: " + w2.responses.status().error);
});

Deno.test("firefox responses: the generator's parser keeps the shapes it knows and names the rest", () => {
  const parse = (v) => {
    const m = /^\/(.*?)\/(.*)\/([a-z]*)$/.exec(v);
    return m ? { re: new RegExp(m[1], m[3]), replacement: m[2] } : undefined;
  };
  assert(JSON.stringify(splitOptions("xhr,1p,replace=/a\\,b/c/")) === '["xhr","1p","replace=/a\\\\,b/c/"]', "escaped comma stays: " + JSON.stringify(splitOptions("xhr,1p,replace=/a\\,b/c/")));
  const ok = toRule("||www.youtube.com/youtubei/v1/player?$xhr,1p,replace=/x/y/", parse);
  assert(ok.rule && ok.rule.condition.urlFilter === "||www.youtube.com/youtubei/v1/player?" && ok.rule.condition.requestDomains[0] === "www.youtube.com", JSON.stringify(ok));
  const why = (l) => toRule(l, parse).why || "";
  assert(/exception/.test(why("@@||www.youtube.com/x$replace=/a/b/")), "exception");
  assert(/not a YouTube host/.test(why("||example.com/x$xhr,replace=/a/b/")), "other host");
  assert(/option/.test(why("||www.youtube.com/x$xhr,important,replace=/a/b/")), "unknown option");
  assert(/json/.test(why("||www.youtube.com/x$xhr,replace=json:.a")), "json form");
  assert(/domain= entry/.test(why("||www.youtube.com/x$xhr,domain=example.*,replace=/a/b/")), "entity domain");
  const c = collect({ filters: "! comment\n||www.youtube.com/a$xhr,replace=/a/b/\n||www.youtube.com/a$xhr,replace=/a/b/\nwww.youtube.com##^script:has-text(x)\n||ads.example^" }, parse);
  assert(c.rules.length === 1 && c.rules[0].id === 1 && c.skipped.length === 1 && /HTML filtering/.test(c.skipped[0].why), JSON.stringify(c));
});
