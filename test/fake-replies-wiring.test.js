// Part A of docs/proposals/stand-ins.md (section 2.8): the wiring of the fake
// replies. The manifest lists src/guards/fake-replies.js only in the guards
// entry; src/settings/flags.js sends "fakeReplies" true only when the
// fakeReplies and network features both resolve true for the page and no
// ancestor frame is a stream site; "Allow
// this site" and the general switch give false; the script starts with the
// switch off and takes it only from the private port.
// Owner decisions 26 to 29 of 2026-12-01: the gate change and the wiring are
// applied. The behaviour in Chrome is UNVERIFIED on the owner's PC.
import "../src/settings/features.js";
import manifest from "../manifest.json" with { type: "json" };
import flagsSource from "../src/settings/flags.js" with { type: "text" };
import src from "../src/guards/fake-replies.js" with { type: "text" };
function assert(c, l) { if (!c) throw new Error(l); }
const F = globalThis.GeckoFeatures;
const FILE = "src/guards/fake-replies.js";
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const read = (p) => Deno.readTextFileSync(new URL("../" + p, import.meta.url));

Deno.test({ name: "fake-replies wiring: the manifest lists the file only in the guards entry", fn: () => {
  const entries = manifest.content_scripts.filter((c) => c.js.includes(FILE));
  assert(entries.length === 1, "entries: " + entries.length);
  const e = entries[0];
  assert(e.js.includes("src/guards/clipboard.js") && e.js.includes("src/guards/popups.js"), "not the guards entry");
  assert(JSON.stringify(e.js) === JSON.stringify(["src/guards/clipboard.js", "src/guards/popups.js", FILE]), "guards js list: " + e.js.join());
  assert(e.world === "MAIN" && e.run_at === "document_start" && e.all_frames === true && e.match_about_blank === true && e.match_origin_as_fallback === true, "entry shape");
  assert(JSON.stringify([...e.exclude_matches].sort()) === JSON.stringify(F.streamExcludeMatches().sort()), "stream sites excluded");
  assert(!manifest.web_accessible_resources, "no web-accessible resources");
  const gate = read("scripts/release-gate.sh");
  assert(gate.includes("  src/guards/fake-replies.js\n") && gate.includes("src/guards/(clipboard|popups|fake-replies)\\.js") && gate.includes('"src/guards/popups.js", "src/guards/fake-replies.js"]'), "gate change of decision 26");
} });

Deno.test({ name: "fake-replies wiring: the feature entry (on by default, per site, no keepOnAllow) and not in the FIXABLE lists", fn: () => {
  const f = F.byId("fakeReplies");
  assert(f && f.default === true && f.layer === "main" && f.apply === "live" && f.perSite === true && !f.keepOnAllow, JSON.stringify(f));
  assert(JSON.stringify(f.sites) === '["ordinary"]' && JSON.stringify(f.scripts) === JSON.stringify([FILE]), JSON.stringify(f));
  for (const p of ["src/popup.js", "src/settings.js"]) {
    const m = /const FIXABLE = (\[[^\]]*\]);/.exec(read(p));
    assert(m && !JSON.parse(m[1]).includes("fakeReplies"), p + " FIXABLE (owner decision 28)");
  }
  assert(/PAGE_FLAGS = \[[^\]]*"fakeReplies"/.test(flagsSource), "PAGE_FLAGS");
} });

// flags.js with a fake chrome; returns the last flags message for one frame.
async function flagsFor(store, loc, win = null) {
  const chrome = { runtime: { lastError: undefined, onMessage: { addListener() {} } }, storage: { local: { get(_k, cb) { cb(structuredClone(store)); } }, onChanged: { addListener() {} } } };
  const w = win || new EventTarget();
  if (!win) w.top = w;
  let port = null;
  w.addEventListener("gk-p1", (e) => { port = port || e.ports[0]; }, true);
  new Function("chrome", "window", "location", "globalThis", flagsSource)(chrome, w, loc, globalThis);
  const got = [];
  port.onmessage = (m) => got.push(m.data);
  await tick();
  port.close();
  return got.at(-1).f;
}

Deno.test({
  name: "fake-replies wiring: flags.js sends true only when fakeReplies and network are both on; Allow this site and the general switch give false",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const loc = { hostname: "edition.cnn.com", origin: "https://edition.cnn.com" };
    const s = (features = {}, enabled = true) => ({ v: 1, enabled, features });
    const cases = [
      [{ settings: s(), siteOverrides: {} }, true, "defaults"],
      [{}, true, "nothing stored"],
      [{ settings: s({ fakeReplies: false }), siteOverrides: {} }, false, "switch off"],
      [{ settings: s({ network: false }), siteOverrides: {} }, false, "network off"],
      [{ settings: s({}, false), siteOverrides: {} }, false, "general switch off"],
      [{ settings: s(), siteOverrides: { "edition.cnn.com": { enabled: false } } }, false, "Allow this site"],
      [{ settings: s(), siteOverrides: { "cnn.com": { enabled: false } } }, false, "Allow on the parent domain"],
      [{ settings: s(), siteOverrides: { "cnn.com": { features: { network: false } } } }, false, "network off for the site"],
      [{ settings: s(), siteOverrides: { "edition.cnn.com": { features: { fakeReplies: false } } } }, false, "feature off for the site"],
      [{ settings: s({ fakeReplies: false }), siteOverrides: { "edition.cnn.com": { features: { fakeReplies: true } } } }, true, "feature on for the site"],
      [{ settings: s(), siteOverrides: { "edition.cnn.com": { features: { cosmetic: false, guardClipboard: false, guardPopups: false } } } }, true, "Fix this site leaves it on"],
    ];
    for (const [store, want, label] of cases) {
      const f = await flagsFor(store, loc);
      assert(f.fakeReplies === want, label + ": " + JSON.stringify(f));
    }
    // A blank frame of an allowed site: its creator's switches apply.
    const blank = Object.assign(new EventTarget(), { origin: "https://www.cnn.com" });
    blank.top = {};
    const fb = await flagsFor({ settings: s(), siteOverrides: { "cnn.com": { enabled: false } } }, { hostname: "", origin: "null", ancestorOrigins: ["https://www.cnn.com"] }, blank);
    assert(fb.fakeReplies === false, "blank frame of an allowed site: " + JSON.stringify(fb));
    // The same blank frame of a site that is not allowed: on.
    const blank2 = Object.assign(new EventTarget(), { origin: "https://www.cnn.com" });
    blank2.top = {};
    const fb2 = await flagsFor({ settings: s(), siteOverrides: {} }, { hostname: "", origin: "null", ancestorOrigins: ["https://www.cnn.com"] }, blank2);
    assert(fb2.fakeReplies === true, "blank frame of cnn.com: " + JSON.stringify(fb2));
  },
});

// Packed rule 1 (allowAllRequests on the YouTube and Kick frames) allows every
// request in the frames below them. A cnn.com frame there must get no fake
// reply: the network does not block its requests.
Deno.test({
  name: "fake-replies wiring: flags.js sends false in a frame under a stream site or under an ancestor it cannot read",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const store = { settings: { v: 1, enabled: true, features: {} }, siteOverrides: {} };
    const frame = async (ancestorOrigins) => {
      const w = new EventTarget();
      w.top = {};
      w.origin = "https://edition.cnn.com";
      const loc = { hostname: "edition.cnn.com", origin: "https://edition.cnn.com" };
      if (ancestorOrigins !== undefined) loc.ancestorOrigins = ancestorOrigins;
      return (await flagsFor(store, loc, w)).fakeReplies;
    };
    assert((await frame(["https://example.org"])) === true, "under an ordinary site");
    assert((await frame(["https://www.cnn.com", "https://news.example"])) === true, "two ordinary ancestors");
    for (const a of [["https://www.youtube.com"], ["https://example.org", "https://www.youtube.com"], ["https://kick.com"], ["https://music.youtube.com"], ["https://www.youtube-nocookie.com"], ["https://www.twitch.tv"]]) {
      assert((await frame(a)) === false, "under " + a.join(" > "));
    }
    assert((await frame(["null"])) === false, "opaque ancestor");
    assert((await frame(undefined)) === false, "no ancestorOrigins");
    // Every packed allowAllRequests rule names stream sites only, so this
    // check covers each of them (a new rule needs a new check here).
    const general = JSON.parse(read("src/rules/general-network.json"));
    const aar = general.filter((r) => r.action.type === "allowAllRequests");
    assert(aar.length >= 1, "rule 1 is gone: update this test");
    for (const r of aar) {
      const c = r.condition;
      assert(Array.isArray(c.requestDomains) && c.requestDomains.length && c.requestDomains.every((d) => F.isStreamHost(d)), "allowAllRequests rule " + r.id + " is not limited to stream sites");
      assert(!c.initiatorDomains && !c.urlFilter && !c.regexFilter, "allowAllRequests rule " + r.id + " has other conditions");
    }
  },
});

Deno.test({
  name: "fake-replies wiring: the script starts with the switch off and takes it only from the flags.js port",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const store = { settings: { v: 1, enabled: true, features: {} }, siteOverrides: {} };
    const changed = [];
    const chrome = { runtime: { lastError: undefined, onMessage: { addListener() {} } }, storage: { local: { get(_k, cb) { cb(structuredClone(store)); } }, onChanged: { addListener(f) { changed.push(f); } } } };
    const calls = [];
    const win = new EventTarget();
    win.top = win;
    win.fetch = (u) => { calls.push(String(u)); return "native"; };
    const loc = { hostname: "www.cnn.com", origin: "https://www.cnn.com", href: "https://www.cnn.com/" };
    const doc = { baseURI: "https://www.cnn.com/" };
    const URLA = "https://cdn-media.brightline.tv/config/v3/1018.json";
    // Chromium order (review 2026-11-16): the page-world script runs first and
    // asks for a port that nobody answers yet.
    new Function("window", "document", "location", src)(win, doc, loc);
    assert(win.fetch(URLA) === "native" && calls.length === 1, "switch must start off");
    // A forged window message changes nothing.
    win.dispatchEvent(new MessageEvent("message", { data: { f: { fakeReplies: true } }, source: win }));
    win.dispatchEvent(new MessageEvent("gk-p1", { ports: [] }));
    assert(win.fetch(URLA) === "native" && calls.length === 2, "forged message switched it on");
    // flags.js hands out its port at document_start; the storage read follows.
    new Function("chrome", "window", "location", "globalThis", flagsSource)(chrome, win, loc, globalThis);
    await tick();
    const r = await win.fetch(URLA);
    assert(calls.length === 2 && r instanceof Response && r.status === 200, "flag on did not reach the script: " + calls.length);
    // Allow this site arrives over the same port: calls go native again.
    store.siteOverrides = { "cnn.com": { enabled: false } };
    changed[0]({ siteOverrides: { newValue: store.siteOverrides } }, "local");
    await tick();
    assert(win.fetch(URLA) === "native" && calls.length === 3, "Allow this site did not reach the script");
  },
});

Deno.test({ name: "fake-replies wiring: no new storage key, no extension API, no page global and no ping in the script", fn: () => {
  const code = src.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert(!/\b(chrome|browser)\.[A-Za-z_]/.test(code), "extension API in the script");
  assert(!/postMessage\(/.test(code) && !/localStorage|sessionStorage|indexedDB|document\.cookie/.test(code), "the script sends or stores something");
  assert(!/https?:\/\/[^\s"'`]+/.test(code), "an address in a code line (gate address scan)");
  assert(!/setAttribute\(|\.dataset\b|Symbol\.for\(/.test(code), "a marker on page objects");
  assert(/const PORT_EVENT = "gk-p1"/.test(src) && /new Event\("gk-r1"\)/.test(src) && /window\.removeEventListener\(PORT_EVENT, take, true\)/.test(src), "flag port idiom");
  const gk = F.FEATURES.map((f) => f.id);
  assert(gk.indexOf("fakeReplies") === gk.indexOf("guardPopups") + 1, "registry order");
} });

Deno.test({
  name: "fake-replies wiring: flags.js sends the user's allowed domains as fakeSkip, and a list change is loaded again",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const loc = { hostname: "edition.cnn.com", origin: "https://edition.cnn.com" };
    const settings = { v: 1, enabled: true, features: {} };
    let f = await flagsFor({ settings, siteOverrides: {} }, loc);
    assert(f.fakeReplies === true && !("fakeSkip" in f), "no list: " + JSON.stringify(f));
    // Only the overlap with the table hosts goes to the page, never the list.
    f = await flagsFor({ settings, siteOverrides: {}, threatAllowDomains: ["shop.example.com", 7, "Bad Host", "media.brightline.tv", "xbrightline.tv"] }, loc);
    assert(f.fakeReplies === true && !("fakeSkip" in f), "no overlap, nothing sent: " + JSON.stringify(f));
    f = await flagsFor({ settings, siteOverrides: {}, threatAllowDomains: ["shop.example.com", "brightline.tv"] }, loc);
    assert(JSON.stringify(f.fakeSkip) === '["cdn-media.brightline.tv","events.brightline.tv","services.brightline.tv"]', "a parent domain gives the table hosts: " + JSON.stringify(f));
    f = await flagsFor({ settings, siteOverrides: {}, threatAllowDomains: ["x.events.brightline.tv", "events.brightline.tv", "bank.example.com"] }, loc);
    assert(JSON.stringify(f.fakeSkip) === '["x.events.brightline.tv","events.brightline.tv"]', "a name below a table host, and the host: " + JSON.stringify(f));
    assert(!JSON.stringify(f).includes("example.com"), "an unrelated allowed domain reached the page");
    // The host block of flags.js equals the request hosts of the table.
    const table = JSON.parse(src.slice(src.indexOf("/*FAKE-REPLY-TABLE-START*/") + 26, src.indexOf("/*FAKE-REPLY-TABLE-END*/")));
    const hosts = [...new Set(Object.values(table).flat())].sort();
    assert(flagsSource.includes("/*FAKE-REPLY-HOSTS-START*/" + JSON.stringify(hosts) + "/*FAKE-REPLY-HOSTS-END*/"), "the host block of flags.js is stale: run scripts/build-fake-replies.mjs");
    // Switch off: the list is not sent.
    f = await flagsFor({ settings: { v: 1, enabled: true, features: { fakeReplies: false } }, siteOverrides: {}, threatAllowDomains: ["brightline.tv"] }, loc);
    assert(f.fakeReplies === false && !("fakeSkip" in f), "off: " + JSON.stringify(f));
    // Review of 0.3.8: the worker makes a DNR allow rule for the first 1000
    // distinct domains only (THREAT_ALLOW_MAX, buildUserAllowRules). A table
    // host allowed after that is still blocked, so it keeps its fake reply;
    // before, it lost the fake reply and the cnn.com loop came back. A long
    // list does not turn the fake replies off.
    const filler = Array.from({ length: 1000 }, (_, i) => "d" + i + ".example.com");
    f = await flagsFor({ settings, siteOverrides: {}, threatAllowDomains: filler.concat("brightline.tv") }, loc);
    assert(f.fakeReplies === true && !("fakeSkip" in f), "the 1001st domain has no allow rule, so no skip: " + JSON.stringify(f));
    // Duplicates count once, as in buildUserAllowRules: the 1000th distinct domain is skipped.
    const dup = filler.slice(0, 999).concat(filler.slice(0, 500), "brightline.tv");
    f = await flagsFor({ settings, siteOverrides: {}, threatAllowDomains: dup }, loc);
    assert(f.fakeSkip && f.fakeSkip.length === 3, "the 1000th distinct domain has an allow rule, so it is skipped: " + JSON.stringify(f));
    const many = Array.from({ length: 2001 }, (_, i) => "d" + i + ".example.com");
    f = await flagsFor({ settings, siteOverrides: {}, threatAllowDomains: many }, loc);
    assert(f.fakeReplies === true, "a long list keeps the fake replies on: " + JSON.stringify(f.fakeReplies));
    // flags.js and the worker use the same cap.
    const cap = (re, text) => { const m = re.exec(text); return m ? Number(m[1]) : NaN; };
    const own = cap(/const MAX_ALLOW = (\d+);/, flagsSource);
    const worker = cap(/const THREAT_ALLOW_MAX = (\d+);/, read("src/general-background.js"));
    assert(own === worker && own > 0, "MAX_ALLOW of flags.js (" + own + ") equals THREAT_ALLOW_MAX of the worker (" + worker + ")");
    assert(/!changes\[ALLOW_KEY\][^\n]*\) return;/.test(flagsSource) && /KEYS\.concat\(ALLOW_KEY\b/.test(flagsSource), "a change of the allow list loads the flags again");
    // The script takes the list from the port message.
    assert(/skipHosts: \(\) => skip/.test(src) && /\["fakeSkip"\]\) \? f\.fakeSkip : null;/.test(src), "the script reads fakeSkip");
  },
});
