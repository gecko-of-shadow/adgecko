// Script control of the Firefox build (firefox/src/scripts.js) in the model of
// a Firefox background page (fixtures/fake-firefox.js), with the real worker,
// the real filter lists, the real known-service list and the real same-owner
// groups. The questions: does each mode block what docs/firefox.md section 9
// says and nothing more, do the lists, the master switch, "Allow this site"
// and the stream sites come first, and do the user's choices and a NoScript
// backup work. UNVERIFIED in a real Firefox.
import corpus from "./fixtures/dnr-corpus.json" with { type: "json" };
import owners from "../firefox/rules/script-owners.json" with { type: "json" };
import services from "../firefox/rules/script-allow.json" with { type: "json" };
import { USER_CONTENT, cleanGroups } from "../scripts/sync-firefox-owners.mjs";
import { loadFirefoxBackground, ORIGIN, settle } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const blocked = (r) => !!(r && r.cancel === true);
const PAGE = "https://news.example/article";
const script = (url, extra) => Object.assign({ url, type: "script", originUrl: PAGE, documentUrl: PAGE }, extra);
const frame = (url, extra) => Object.assign({ url, type: "sub_frame", originUrl: PAGE, documentUrl: PAGE, frameAncestors: [{ url: PAGE, frameId: 0 }] }, extra);
const PANEL = { id: "@adgecko.test", url: ORIGIN + "/fx/scripts.html" };

async function load(fxScripts, extra = {}) {
  const local = Object.assign({ settings: { v: 2, enabled: true, features: {} }, siteOverrides: {} }, extra.local || {});
  if (fxScripts) local.fxScripts = fxScripts;
  const w = loadFirefoxBackground(Object.assign({}, extra, { local }));
  await w.platform.ready;
  await w.scripts.ready;
  await settle();
  return w;
}

const cspOf = (r) => {
  const h = r && r.answer && r.answer.responseHeaders;
  return Array.isArray(h) ? h.filter((x) => /^content-security-policy$/i.test(x.name)).map((x) => x.value) : [];
};

Deno.test("firefox scripts: the data files load; the known services are HTTPS hosts with a group, strict keeps only captcha, payment and sign-in", async () => {
  const w = await load(null);
  const s = w.scripts.status();
  assert(s.ready && !s.error, JSON.stringify(s));
  assert(s.services === services.entries.length && s.services >= 30, "services: " + s.services);
  assert(s.owners === owners.groups.length && s.owners > 400, "owner groups: " + s.owners);
  for (const e of services.entries) {
    assert(/^[a-z0-9.-]+\.[a-z]{2,}$/.test(e.host) && typeof e.group === "string", "entry: " + JSON.stringify(e));
    if (e.modes.includes("strict")) assert(["captcha", "payment", "sign-in"].includes(e.group), "strict only for captcha, payment, sign-in: " + e.host);
    for (const p of e.paths || []) assert(p.startsWith("/"), "path: " + p);
  }
  for (const h of ["cdn.jsdelivr.net", "unpkg.com"]) assert(services.entries.find((e) => e.host === h).modes.join() === "balanced", h + ": anyone can publish there, never strict");
  const bad = ["googleusercontent.com", "github.io", "cloudfront.net", "amazonaws.com", "googleapis.com", "google.com", "stripe.com", "paypal.com"];
  for (const e of services.entries) assert(!bad.includes(e.host), "a shared or whole-company host: " + e.host);
  for (const g of owners.groups) for (const d of g) assert(!owners.removed_user_content.includes(d), "user-content host in a group: " + d);
  for (const g of owners.groups) {
    for (const d of g) {
      assert(!USER_CONTENT.some((u) => d === u || d.endsWith("." + u)), "multi-tenant or tracker host in script-owners.json: " + d);
    }
  }
  const forbidden = ["raw.githubusercontent.com", "avatars3.githubusercontent.com", "storage.googleapis.com", "aliyuncs.com", "bcebos.com", "amazonaws.cn", "parastorage.com", "wixstatic.com", "omtrdc.net", "cloudflareinsights.com"];
  const allOwners = new Set(owners.groups.flat());
  for (const h of forbidden) assert(!allOwners.has(h), "forbidden host still in script-owners.json: " + h);
  const cleaned = cleanGroups([["github.com", "raw.githubusercontent.com", "githubassets.com"]]);
  assert(JSON.stringify(cleaned.groups) === JSON.stringify([["github.com", "githubassets.com"]]) && cleaned.removed.includes("raw.githubusercontent.com"), "cleanGroups drops subdomains of USER_CONTENT: " + JSON.stringify(cleaned));
  assert(w.pageButton && w.api.pageAction, "the address-bar button exists");
});

Deno.test("firefox scripts: off by default; nothing changes until a mode is picked", async () => {
  const w = await load(null);
  assert(w.scripts.status().mode === "off", "default mode off");
  assert(!blocked(await w.request(script("https://cdn.unknown-widgets.example/w.js"))), "a third-party script runs");
  assert(!blocked(await w.request(frame("https://comments.example/embed"))), "a third-party frame loads");
  const r = await w.respond({ url: PAGE, type: "main_frame" }, "");
  assert(cspOf(r).length === 0, "no policy header");
});

Deno.test("firefox scripts: balanced runs the site's own, same-owner and known-service scripts, and blocks other sites' scripts and frames", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  await w.request({ url: PAGE, type: "main_frame" });
  assert(!blocked(await w.request(script("https://static.news.example/app.js"))), "own site");
  assert(blocked(await w.request(script("https://cdn.unknown-widgets.example/w.js"))), "another site's script");
  assert(blocked(await w.request(frame("https://comments.example/embed"))), "another site's frame");
  assert(!blocked(await w.request(frame("https://www.news.example/inner"))), "a frame of the same site");
  assert(!blocked(await w.request(script("https://js.stripe.com/v3/"))), "known service: Stripe");
  assert(blocked(await w.request(script("http://js.stripe.com/v3/"))), "a known service over http is not known");
  assert(!blocked(await w.request(script("https://www.google.com/recaptcha/api.js"))), "known service by path: reCAPTCHA");
  assert(blocked(await w.request(script("https://www.google.com/other.js"))), "the same host outside the path");
  assert(!blocked(await w.request(script("https://cdn.jsdelivr.net/npm/x@1/x.js"))), "library CDN in balanced");
  assert(!blocked(await w.request(frame("https://www.youtube.com/embed/abc"))), "YouTube embed");
  // Same owner: x.com and twimg.com (Privacy Badger's groups).
  const X = "https://x.com/home";
  assert(!blocked(await w.request(script("https://abs.twimg.com/main.js", { originUrl: X, documentUrl: X, tabId: 2 }))), "same owner");
  // A script inside an allowed frame is judged against the frame's own site.
  const V = "https://player.vimeo.com/video/1";
  assert(!blocked(await w.request(frame(V))), "Vimeo player frame: known service");
  const inFrame = { originUrl: V, documentUrl: V, frameAncestors: [{ url: PAGE, frameId: 0 }] };
  assert(!blocked(await w.request(script("https://player.vimeo.com/p.js", inFrame))), "the frame's own script");
  assert(!blocked(await w.request(script("https://f.vimeocdn.com/p.js", inFrame))), "the frame owner's CDN");
  assert(blocked(await w.request(script("https://cdn.unknown-widgets.example/w.js", inFrame))), "a stranger inside the frame");
  const r = await w.respond({ url: PAGE, type: "main_frame" }, "");
  assert(cspOf(r).length === 0, "no policy header in balanced");
  const v = await w.send({ source: "adgecko-fx", type: "scripts-view", tabId: 1, url: PAGE }, PANEL);
  const item = v.items.find((i) => i.host === "cdn.unknown-widgets.example" && i.doc === "news.example");
  assert(item && item.block && item.reason === "blocked" && item.site === "unknown-widgets.example", "the panel lists it: " + JSON.stringify(item));
  const cdn = v.items.find((i) => i.host === "cdn.jsdelivr.net");
  assert(cdn && cdn.reason === "service" && cdn.group === "library", "reason service: " + JSON.stringify(cdn));
  assert(/blocked/.test(w.pageButton.title[1]) && /scripts-blocked\.svg$/.test(w.pageButton.icon[1]), "the address-bar button: " + w.pageButton.title[1]);
});

Deno.test("firefox scripts: the filter lists come first; an allow never lifts a list block", async () => {
  const ad = corpus.cases.find((c) => c.expect === "block" && c.type === "script");
  assert(ad, "a script case that the lists block");
  const host = new URL(ad.url).hostname;
  const w = await load({ v: 1, mode: "balanced", allowEverywhere: [host] });
  const page = ad.initiator || "https://news.example";
  const r = await w.request(script(ad.url, { originUrl: page + "/", documentUrl: page + "/" }));
  assert(blocked(r), "the list block holds");
  const v = await w.send({ source: "adgecko-fx", type: "scripts-view", tabId: 1, url: page + "/" }, PANEL);
  assert(v.items.some((i) => i.host === host && i.reason === "list"), "logged as a list block: " + JSON.stringify(v.items));
});

Deno.test("firefox scripts: strict blocks the site's own and inline scripts, keeps captcha and payment, and trusting the site switches to balanced", async () => {
  const w = await load({ v: 1, mode: "strict" });
  assert(blocked(await w.request(script("https://news.example/app.js"))), "own script blocked");
  assert(blocked(await w.request(script("https://cdn.jsdelivr.net/npm/x@1/x.js"))), "library CDN blocked in strict");
  assert(!blocked(await w.request(script("https://challenges.cloudflare.com/turnstile/v0/api.js"))), "captcha runs");
  assert(!blocked(await w.request(frame("https://js.stripe.com/v3/elements-inner.html"))), "payment frame loads");
  const r = await w.respond({ url: PAGE, type: "main_frame" }, "");
  assert(JSON.stringify(cspOf(r)) === JSON.stringify(["script-src 'none'"]), "policy header: " + JSON.stringify(cspOf(r)));
  const own = r.answer.responseHeaders.filter((h) => /^content-type$/i.test(h.name));
  assert(own.length === 1, "the response's own headers stay");
  const fr = await w.respond({ url: "https://js.stripe.com/v3/elements-inner.html", type: "sub_frame", frameId: 7, parentFrameId: 0, frameAncestors: [{ url: PAGE, frameId: 0 }], documentUrl: PAGE }, "");
  assert(cspOf(fr).length === 0, "an allowed service frame keeps its scripts");
  const tabPage = { id: "@adgecko.test", url: PAGE, tab: { id: 1, url: PAGE }, frameId: 0 };
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, tabPage)).scriptsOff === true, "fx/noscript.js shows <noscript>");
  // Audit of 0.3.28, MEDIUM-04: only a document that got the policy header.
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, { ...tabPage, frameId: 3 })).scriptsOff === false, "another frame got no header: no");
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, { ...tabPage, url: PAGE + "?other" })).scriptsOff === false, "another document in the frame: no");
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, { ...tabPage, url: PAGE + "#part" })).scriptsOff === true, "the same document with a #part: yes");
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, { id: tabPage.id, url: PAGE, tab: tabPage.tab })).scriptsOff === false, "no frame id: no");
  const res = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "site-mode", site: "news.example", mode: "balanced" }, tabId: 1, url: PAGE }, PANEL);
  assert(res.ok && res.view.mode === "balanced" && res.view.siteMode === "balanced", JSON.stringify(res));
  await settle();
  assert(!blocked(await w.request(script("https://news.example/app.js"))), "own script runs after trust");
  assert(cspOf(await w.respond({ url: PAGE, type: "main_frame" }, "")).length === 0, "no policy header after trust");
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, tabPage)).scriptsOff === false, "no <noscript> after trust");
  assert(blocked(await w.request(script("https://news.example/app.js", { originUrl: "https://other.example/", documentUrl: "https://other.example/" }))), "trusting news.example is for its own pages, not for its scripts on other sites");
  assert(blocked(await w.request(script("https://other.example/app.js", { originUrl: "https://other.example/", documentUrl: "https://other.example/" }))), "other sites stay strict");
});

Deno.test("firefox scripts: the user's allows and blocks, for the site, the tab and everywhere", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  const W = "https://cdn.unknown-widgets.example/w.js";
  const change = (c, tabId = 1) => w.send({ source: "adgecko-fx", type: "scripts-change", change: c, tabId, url: PAGE }, PANEL);
  assert(blocked(await w.request(script(W))), "blocked first");
  assert((await change({ op: "allow", scope: "tab", site: "news.example", host: "cdn.unknown-widgets.example", tabId: 1 })).ok, "tab allow");
  assert(!blocked(await w.request(script(W))), "runs in tab 1");
  assert(blocked(await w.request(script(W, { tabId: 2 }))), "not in tab 2");
  w.removeTab(1);
  await settle();
  assert(blocked(await w.request(script(W))), "the tab allow ends with the tab");
  assert((await change({ op: "allow", site: "news.example", host: "cdn.unknown-widgets.example" })).ok, "site allow");
  await settle();
  assert(!blocked(await w.request(script(W))), "runs on news.example");
  assert(!blocked(await w.request(script("https://other.unknown-widgets.example/x.js"))), "an allow is for the site of the host");
  assert(blocked(await w.request(script(W, { originUrl: "https://other.example/", documentUrl: "https://other.example/" }))), "not on another site");
  assert(w.local.fxScripts.sites["news.example"].allow.join() === "unknown-widgets.example", "stored: " + JSON.stringify(w.local.fxScripts));
  assert((await change({ op: "block", site: "news.example", host: "static.news.example" })).ok, "site block");
  await settle();
  assert(blocked(await w.request(script("https://static.news.example/app.js"))), "a block beats own site");
  assert((await change({ op: "forget", site: "news.example", host: "unknown-widgets.example" })).ok, "forget");
  await settle();
  assert(blocked(await w.request(script(W))), "blocked again after forget");
  assert((await change({ op: "allow", scope: "everywhere", host: "cdn.unknown-widgets.example" })).ok, "allow everywhere");
  await settle();
  assert(!blocked(await w.request(script(W, { originUrl: "https://other.example/", documentUrl: "https://other.example/" }))), "runs everywhere");
  const fromPage = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "default-mode", mode: "off" } }, { id: "@adgecko.test", url: PAGE, tab: { id: 1, url: PAGE } });
  assert(fromPage === undefined && w.local.fxScripts.mode === "balanced", "a web page cannot change the rules");
  const bad = await change({ op: "default-mode", mode: "everything" });
  assert(bad && bad.ok === false && /unknown mode/.test(bad.error), "an unknown mode is refused");
});

Deno.test("firefox scripts: the master switch, Allow this site and the stream sites switch script control off", async () => {
  const off = await load({ v: 1, mode: "strict" }, { local: { settings: { v: 2, enabled: false, features: {} } } });
  assert(!blocked(await off.request(script("https://news.example/app.js"))), "master switch off");
  assert(cspOf(await off.respond({ url: PAGE, type: "main_frame" }, "")).length === 0, "no policy header with the master switch off");
  const allowed = await load({ v: 1, mode: "strict" }, { local: { siteOverrides: { "news.example": { enabled: false } } } });
  assert(!blocked(await allowed.request(script("https://cdn.unknown-widgets.example/w.js"))), "Allow this site");
  assert(blocked(await allowed.request(script("https://other.example/a.js", { originUrl: "https://other.example/", documentUrl: "https://other.example/" }))), "only that site");
  const w = await load({ v: 1, mode: "strict" });
  const T = "https://www.twitch.tv/somechannel";
  assert(!blocked(await w.request(script("https://cdn.unknown-widgets.example/w.js", { originUrl: T, documentUrl: T }))), "Twitch page: not controlled");
  assert(cspOf(await w.respond({ url: T, type: "main_frame" }, "")).length === 0, "no policy header on Twitch");
  const v = await w.send({ source: "adgecko-fx", type: "scripts-view", tabId: 1, url: T }, PANEL);
  assert(v.why === "stream", "the panel says why: " + v.why);
});

Deno.test("firefox scripts: a NoScript backup becomes allows and blocks everywhere", async () => {
  const w = await load({ v: 1, mode: "strict" });
  const backup = {
    policy: {
      sites: {
        trusted: ["§:trusted.example", "https://cdn.trusted2.example", "plain.example", "[System+Principal]"],
        untrusted: ["bad.example"],
        custom: { "§:custom.example": { capabilities: ["script", "frame"] }, "§:noscript-only.example": { capabilities: ["frame"] } },
      },
    },
  };
  const res = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "import-noscript", text: JSON.stringify(backup) } }, PANEL);
  assert(res.ok, JSON.stringify(res));
  const r = res.config.importResult;
  assert(r.allow === 4 && r.block === 1 && r.skipped === 2 && r.added === 5, "summary: " + JSON.stringify(r));
  const cfg = w.local.fxScripts;
  assert(JSON.stringify(cfg.allowEverywhere.slice().sort()) === JSON.stringify(["cdn.trusted2.example", "custom.example", "plain.example", "trusted.example"]), JSON.stringify(cfg));
  assert(JSON.stringify(cfg.blockEverywhere) === '["bad.example"]', "untrusted");
  await settle();
  assert(!blocked(await w.request(script("https://cdn.trusted2.example/lib.js"))), "a trusted host runs on any page, also in strict");
  const T = "https://trusted.example/";
  assert(cspOf(await w.respond({ url: T, type: "main_frame" }, "")).length === 0, "a trusted site's own page runs its inline scripts");
  assert(!blocked(await w.request(script("https://trusted.example/app.js", { originUrl: T, documentUrl: T }))), "and its own scripts");
  assert(blocked(await w.request(script("https://bad.example/x.js"))), "untrusted is blocked");
  const again = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "import-noscript", text: JSON.stringify(backup) } }, PANEL);
  assert(again.ok && again.config.importResult.added === 0, "a second import adds nothing");
  const broken = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "import-noscript", text: "not json" } }, PANEL);
  assert(broken.ok === false && /NoScript/.test(broken.error), "a file that is not a backup is refused");
});

// Owner's answer of 2026-12-09: "add option to import. imports might be messy with no clear structure."
Deno.test("firefox scripts: a messy NoScript file is read as far as it goes; what is skipped is named, and an import can be undone", async () => {
  const w = await load({ v: 1, mode: "balanced", allowEverywhere: ["mine.example"], blockEverywhere: ["nope.example"] });
  const imp = async (text) => w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "import-noscript", text } }, PANEL);
  // A byte order mark, the site lists somewhere else than policy.sites, odd entries.
  const messy = "\uFEFF" + JSON.stringify({
    sync: { other: 1, policy: { sites: {
      trusted: ["*.wild.example", "https://port.example:8443/path", "about:blank", "file:///c:/x", "moz-extension://abc", "localhost", "user@mail.example", 42, "mine.example", "nope.example", "IDN.Example"],
      untrusted: ["§:evil.example", "evil.example"],
      custom: { "§:noscripts.example": { capabilities: ["frame"] }, "§:withscripts.example": { capabilities: ["script"] } },
      temp: ["§:temp.example"],
    } } },
  });
  const res = await imp(messy);
  assert(res.ok, JSON.stringify(res));
  const r = res.config.importResult;
  assert(r.format === "noscript", r.format);
  assert(JSON.stringify(r.addedAllow) === JSON.stringify(["wild.example", "port.example", "idn.example", "withscripts.example"]), "allowed: " + JSON.stringify(r.addedAllow));
  assert(JSON.stringify(r.addedBlock) === '["evil.example"]', "blocked: " + JSON.stringify(r.addedBlock));
  assert(r.block === 2 && r.unchanged === 1 && r.kept === 1 && r.added === 5, "evil.example twice in the file counts once, mine.example is there already, nope.example keeps the owner's block: " + JSON.stringify(r));
  const why = Object.fromEntries(r.skippedSamples.map((x) => [x.entry, x.why]));
  for (const e of ["about:blank", "file:///c:/x", "moz-extension://abc", "localhost", "user@mail.example", "42"]) assert(why[e] === "not a website" || (e === "42" && why[e] === "not text"), e + ": " + why[e]);
  assert(/without scripts/.test(why["§:noscripts.example"]) && /temporary/.test(why["§:temp.example"]) && r.skipped === 8, JSON.stringify(r.skippedSamples));
  const cfg = w.local.fxScripts;
  assert(cfg.allowEverywhere.includes("port.example") && cfg.blockEverywhere.includes("nope.example") && !cfg.allowEverywhere.includes("nope.example"), JSON.stringify(cfg));
  // Undo takes away what this import added, and nothing that was there before.
  const undo = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "undo-import", allow: r.addedAllow, block: r.addedBlock } }, PANEL);
  assert(undo.ok, JSON.stringify(undo));
  assert(JSON.stringify(w.local.fxScripts.allowEverywhere) === '["mine.example"]' && JSON.stringify(w.local.fxScripts.blockEverywhere) === '["nope.example"]', "back as before: " + JSON.stringify(w.local.fxScripts));

  // A plain list: comments, a section for blocked sites, commas, a name=value line.
  const list = "# my sites\ngood.example, https://www.good2.example/ 192.0.2.7\ncapability.policy.maonoscript.sites=pref.example pref2.example\nnoscript.version=11.4\n\n[UNTRUSTED]\nbad.example bad2.example\nallowed:\nlate.example\n";
  const l = (await imp(list)).config.importResult;
  assert(l.format === "list", l.format);
  assert(JSON.stringify(l.addedAllow) === JSON.stringify(["good.example", "www.good2.example", "192.0.2.7", "pref.example", "pref2.example", "late.example"]), JSON.stringify(l.addedAllow));
  assert(JSON.stringify(l.addedBlock) === JSON.stringify(["bad.example", "bad2.example"]), JSON.stringify(l.addedBlock));
  assert(l.skipped === 1 && l.skippedSamples[0].entry === "11.4", "a version number is no site: " + JSON.stringify(l.skippedSamples));
  // A JSON array of sites is a trusted list.
  const a = (await imp(JSON.stringify(["arr.example", "nonsense"]))).config.importResult;
  assert(JSON.stringify(a.addedAllow) === '["arr.example"]' && a.skipped === 1, JSON.stringify(a));

  // Refused, and nothing changes: a cut-off backup, JSON without site lists, text without a site, a huge file.
  const before = JSON.stringify(w.local.fxScripts);
  for (const [text, want] of [
    ['{"policy":{"sites":{"trusted":["x.example"', /damaged or cut off/],
    ['{"policy":{"DEFAULT":{"capabilities":[]}}}', /no NoScript site list/],
    ["hello there\nnothing here", /no sites found/],
    ["a.example\n".repeat(300000), /too large/],
  ]) {
    const bad = await imp(text);
    assert(bad.ok === false && want.test(bad.error), String(bad.error));
  }
  assert(JSON.stringify(w.local.fxScripts) === before, "a refused import changes nothing");
});

Deno.test("firefox scripts: an import stops at the list size and says how many did not fit", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  const sites = Array.from({ length: 510 }, (_, i) => "s" + i + ".example");
  const res = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "import-noscript", text: JSON.stringify({ policy: { sites: { trusted: sites } } }) } }, PANEL);
  const r = res.config.importResult;
  assert(r.added === 500 && r.full === 10 && r.max === 500 && w.local.fxScripts.allowEverywhere.length === 500, JSON.stringify({ added: r.added, full: r.full }));
});

Deno.test("firefox scripts: stored settings are cleaned, and a missing data file leaves script control working", async () => {
  const w = await load({
    v: 1, mode: "everything",
    sites: { "news.example": { mode: "strict", allow: ["ok.example", "<script>", "a..b", "localhost"] }, "<bad>": { mode: "off" }, "empty.example": {} },
    allowEverywhere: ["fine.example", 42],
  });
  const c = w.scripts.normalize(w.local.fxScripts);
  assert(c.mode === "off", "an unknown mode becomes off");
  assert(JSON.stringify(c.sites) === '{"news.example":{"mode":"strict","allow":["ok.example"]}}', "cleaned: " + JSON.stringify(c.sites));
  assert(JSON.stringify(c.allowEverywhere) === '["fine.example"]', "everywhere cleaned");
  const missing = await load({ v: 1, mode: "balanced" }, { failFetch: (p) => p === "fx/rules/script-allow.json" });
  const s = missing.scripts.status();
  assert(s.ready && s.services === 0 && /known services/.test(s.error), "the error is named: " + s.error);
  assert(!blocked(await missing.request(script("https://news.example/app.js"))), "own site still runs");
  assert(blocked(await missing.request(script("https://js.stripe.com/v3/"))), "without the list a service is blocked (balanced, not fail-open for others)");
});

Deno.test("firefox scripts: a request before the settings are read waits for them", async () => {
  const w = loadFirefoxBackground({ local: { settings: { v: 2, enabled: true, features: {} }, siteOverrides: {}, fxScripts: { v: 1, mode: "balanced" } } });
  assert(w.scripts.status().ready === false, "not ready at the first moment");
  const r = w.request(script("https://cdn.unknown-widgets.example/w.js"));
  assert(r && typeof r.then === "function", "a promise");
  assert(blocked(await r), "decided after the load");
});

// Audit of 0.3.28, MEDIUM-04: a page that never got the policy header (served
// by a service worker from its cache, so webRequest saw no response; or
// strict was chosen after it loaded) gets no <noscript> content: it could
// hold scripts that would run there.
Deno.test("firefox scripts: <noscript> is shown only in a document that got the policy header", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  const tabPage = { id: "@adgecko.test", url: PAGE, tab: { id: 1, url: PAGE }, frameId: 0 };
  assert(cspOf(await w.respond({ url: PAGE, type: "main_frame" }, "")).length === 0, "balanced: no header");
  const res = await w.send({ source: "adgecko-fx", type: "scripts-change", change: { op: "default-mode", mode: "strict" } }, PANEL);
  assert(res.ok, JSON.stringify(res));
  await settle();
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, tabPage)).scriptsOff === false, "strict now, but this document has no header: no");
  assert(JSON.stringify(cspOf(await w.respond({ url: PAGE, type: "main_frame" }, ""))) === JSON.stringify(["script-src 'none'"]), "a reload gets the header");
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, tabPage)).scriptsOff === true, "then yes");
  w.scripts.onTabRemoved(1);
  assert((await w.send({ source: "adgecko-fx", type: "scripts-noscript" }, tabPage)).scriptsOff === false, "a closed tab forgets it");
});

Deno.test("firefox scripts: balanced mode uses ownerSite for own and same-owner checks while keeping multi-tenant sites isolated", async () => {
  const savedDesc = Object.getOwnPropertyDescriptor(globalThis, "GeckoPublicSuffix");
  const base = globalThis.GeckoPublicSuffix;
  const serviceSet = new Set(base.DATA.servicePlatforms);
  const ownerDomain = (h) => {
    const clean = base.normalize(h);
    const labels = clean.split(".");
    if (labels.length < 2) return clean;
    for (let i = 1; i < labels.length; i++) {
      const rest = labels.slice(i).join(".");
      if (base.isPublicSuffix(rest) || (base.DATA.platforms.includes(rest) && !serviceSet.has(rest))) {
        return labels.slice(i - 1).join(".");
      }
    }
    return labels.slice(-2).join(".");
  };
  try {
    globalThis.GeckoPublicSuffix = Object.assign({}, base, { ownerDomain });
    const w = await load({ v: 1, mode: "balanced" });
    const pairs = [
      ["www.reddit.com", "redditstatic.com"],
      ["www.facebook.com", "static.xx.fbcdn.net"],
      ["www.instagram.com", "cdninstagram.com"],
      ["www.amazon.com", "ssl-images-amazon.com"],
      ["outlook.office.com", "office.net"],
      ["www.github.com", "githubassets.com"],
      ["www.x.com", "twimg.com"],
      ["www.apple.com", "cdn-apple.com"],
      ["www.dropbox.com", "dropboxstatic.com"],
      ["en.wikipedia.org", "wikimedia.org"],
      ["www.gitlab.com", "gitlab-static.net"],
    ];
    for (const [docHost, reqHost] of pairs) {
      const p = `https://${docHost}/`;
      assert(!blocked(await w.request(script(`https://${reqHost}/app.js`, { originUrl: p, documentUrl: p, tabId: 9 }))), `${docHost} -> ${reqHost} same owner`);
    }
    // Same single-service owner subdomain counts as own.
    const rp = "https://www.reddit.com/";
    assert(!blocked(await w.request(script("https://old.reddit.com/app.js", { originUrl: rp, documentUrl: rp, tabId: 9 }))), "www.reddit.com -> old.reddit.com own");
    // Multi-tenant hosts stay isolated.
    const gp = "https://a.github.io/";
    assert(blocked(await w.request(script("https://b.github.io/app.js", { originUrl: gp, documentUrl: gp, tabId: 9 }))), "a.github.io -> b.github.io stays blocked");
  } finally {
    if (savedDesc) Object.defineProperty(globalThis, "GeckoPublicSuffix", savedDesc);
    else delete globalThis.GeckoPublicSuffix;
  }
});

Deno.test("firefox scripts: top-level blob:http(s) doc/worker does not bypass balanced or strict script control", async () => {
  const w = await load({ v: 1, mode: "balanced" });
  const blobDoc = "blob:https://news.example/550e8400-e29b-41d4-a716-446655440000";
  assert(blocked(await w.request({ url: "https://cdn.unknown-widgets.example/w.js", type: "script", originUrl: blobDoc, documentUrl: blobDoc, frameAncestors: [] })), "third-party script blocked from blob:https");
  assert(!blocked(await w.request({ url: "https://static.news.example/app.js", type: "script", originUrl: blobDoc, documentUrl: blobDoc, frameAncestors: [] })), "own script allowed from blob:https");
});
