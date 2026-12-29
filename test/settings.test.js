// Block H: feature registry, settings / siteOverrides storage, migration,
// per-site switches, the worker's derived state, and the stream-site safety net.
import "../src/settings/features.js";
import "../src/general/filter-options.js";
import "../src/threat/psl.js";
import "../src/general/never-block-captcha.js";
import "../src/threat/protected-hosts.js";
import "../src/threat/compile.js";
import manifest from "../manifest.json" with { type: "json" };
import general from "../src/rules/general-network.json" with { type: "json" };
import uboYoutube from "../src/rules/ubo-youtube-network.json" with { type: "json" };
import threat from "../src/rules/threat-network.json" with { type: "json" };
import { evaluate } from "./fixtures/dnr-matcher.js";
import { loadWorker, settle, EXT } from "./fixtures/fake-chrome-worker.js";
function assert(c, l) { if (!c) throw new Error(l); }
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const F = globalThis.GeckoFeatures;
const SRC = new URL("../src/", import.meta.url);
const read = (p) => Deno.readTextFileSync(new URL(p, SRC));

Deno.test("registry: the 15 features, each with layer, default, apply mode and per-site flag", () => {
  assert(eq(F.IDS, ["network", "threatTier", "threatFeed", "cosmetic", "twitchPlayer", "twitchDisplay", "youtubeScriptlets", "youtubeWatchdog", "youtubeCosmetic", "kick", "guardClipboard", "guardPopups", "fakeReplies", "adblockWalls", "guardMiners"]), F.IDS.join());
  for (const f of F.FEATURES) {
    assert(["dnr", "isolated", "main"].includes(f.layer) && typeof f.default === "boolean" && ["live", "next-load", "always"].includes(f.apply) && typeof f.perSite === "boolean", f.id);
    assert(Array.isArray(f.sites) && f.sites.length && typeof f.label === "string" && f.label, f.id + " sites/label");
  }
  // Owner decision D-3: the vendored Twitch swap and uBO scriptlets are always on.
  assert(F.byId("twitchPlayer").apply === "always" && F.byId("youtubeScriptlets").apply === "always", "vendored always on");
  assert(F.byId("guardPopups").default === true && F.byId("guardClipboard").default === true, "guard defaults (D-4; pop-up guard on since 0.3.15)");
});

// Pop-up guard on by default (0.3.15, owner decision 2026-12-08). The settings
// page saved version 1 settings whole, so a stored false there is a copy of
// the old default and the new default applies; a version 2 false is a choice.
Deno.test("pop-up guard default: on for new installs and for version 1 settings; a version 2 off and any on are kept", () => {
  assert(F.defaultSettings().v === 2 && F.defaultSettings().features.guardPopups === true, "new install");
  const v1 = F.normalizeSettings({ v: 1, enabled: true, features: { guardPopups: false, guardClipboard: false, cosmetic: false } });
  assert(v1.features.guardPopups === true, "v1 stored default is not a choice");
  assert(v1.features.guardClipboard === false && v1.features.cosmetic === false && v1.v === 2, "other v1 switches are kept: " + JSON.stringify(v1));
  assert(F.normalizeSettings({ enabled: true, features: { guardPopups: false } }).features.guardPopups === true, "no version counts as version 1");
  assert(F.normalizeSettings({ v: 1, enabled: true, features: { guardPopups: true } }).features.guardPopups === true, "v1 on stays on");
  assert(F.normalizeSettings({ v: 2, enabled: true, features: { guardPopups: false } }).features.guardPopups === false, "v2 off is the visitor's choice");
  assert(F.resolve({ v: 1, enabled: true, features: { guardPopups: false } }, {}, "news.example").guardPopups === true, "resolved on an ordinary site");
  assert(F.resolve(null, { "news.example": { features: { guardPopups: false } } }, "news.example").guardPopups === false, "Allow pop-ups on this site");
  assert(F.resolve(null, { "news.example": { enabled: false } }, "news.example").guardPopups === false, "Allow this site turns it off");
});

Deno.test("registry is consistent with the manifest content scripts", () => {
  const files = new Set(manifest.content_scripts.flatMap((c) => c.js));
  for (const f of F.FEATURES) for (const s of f.scripts || []) assert(files.has(s), f.id + " script not in manifest: " + s);
  const owned = [...files].filter((p) => !p.startsWith("src/vendor/"));
  const infra = ["src/settings/features.js", "src/settings/flags.js", "src/general/cosmetic-parse.js"];
  for (const p of owned) assert(infra.includes(p) || F.FEATURES.some((f) => (f.scripts || []).includes(p)), "content script without a feature: " + p);
  // The registry loads before every owned ISOLATED script that reads it.
  for (const cs of manifest.content_scripts) {
    if (cs.world === "MAIN") continue;
    const i = cs.js.indexOf("src/settings/features.js");
    for (const p of ["src/cosmetic.js", "src/twitch-directory-ads.js", "src/settings/flags.js"]) {
      if (cs.js.includes(p)) assert(i >= 0 && i < cs.js.indexOf(p), "features.js must come before " + p);
    }
  }
  assert(manifest.options_ui && manifest.options_ui.page === "src/settings.html", "settings page wired");
});

Deno.test("the stream-site list exists in exactly one place: manifest exclude_matches are generated from it", () => {
  const cosmetic = manifest.content_scripts.find((c) => c.js.includes("src/cosmetic.js"));
  assert(eq([...cosmetic.exclude_matches].sort(), F.streamExcludeMatches().sort()), "cosmetic exclude_matches != registry");
  // The former copies now ask the registry.
  for (const [file, src] of [["general-settings.js", read("general-settings.js")], ["popup.js", read("popup.js")], ["cosmetic.js", read("cosmetic.js")], ["general/cosmetic-parse.js", read("general/cosmetic-parse.js")], ["settings/flags.js", read("settings/flags.js")], ["settings.js", read("settings.js")]]) {
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    for (const d of ["twitch.tv", "youtube.com", "kick.com", "kickusercontent.com", "googlevideo.com"]) {
      assert(!code.includes(d) && !code.includes(d.replace(/\./g, "\\.")), file + " still lists " + d);
    }
  }
  for (const d of ["twitch.tv", "ttvnw.net", "youtube.com", "youtu.be", "googlevideo.com", "kick.com", "kickusercontent.com"]) assert(F.isStreamHost("a." + d) && F.isStreamHost(d), d);
  assert(!F.isStreamHost("nottwitch.tv") && !F.isStreamHost("twitch.tv.evil.example") && !F.isStreamHost(""), "lookalikes");
});

Deno.test("migration from generalEnabled / generalAllowedOrigins is complete and idempotent", () => {
  const m = F.migrateLegacy({ generalEnabled: false, generalAllowedOrigins: ["https://news.example", "http://shop.example:8080", "https://www.youtube.com", "not a url"] });
  assert(m.settings.features.network === false && m.settings.enabled === true, JSON.stringify(m.settings));
  assert(eq(m.siteOverrides, { "news.example": { enabled: false }, "shop.example": { enabled: false } }), JSON.stringify(m.siteOverrides));
  assert(F.migrateLegacy({ settings: m.settings, generalEnabled: true }) === null, "already migrated: untouched");
  const fresh = F.migrateLegacy({});
  assert(fresh.settings.features.network === true && eq(fresh.siteOverrides, {}), "fresh install");
  for (const f of F.FEATURES) assert(fresh.settings.features[f.id] === f.default, "default " + f.id);
});

Deno.test("per-site overrides: site switch, per-feature override, parent domains, master switch, always-on and unavailable features", () => {
  const settings = { v: 2, enabled: true, features: { cosmetic: true, network: true, guardPopups: false } };
  const overrides = { "example.com": { enabled: false }, "news.example": { features: { cosmetic: false } } };
  const off = F.resolve(settings, overrides, "www.example.com");
  assert(!off.network && !off.cosmetic && off.threatTier && off.twitchPlayer && off.youtubeScriptlets, "site off: per-site features off, threat + vendored stay " + JSON.stringify(off));
  const news = F.resolve(settings, overrides, "news.example");
  assert(news.network && !news.cosmetic, "one feature off " + JSON.stringify(news));
  const other = F.resolve(settings, overrides, "other.example");
  assert(other.network && other.cosmetic && !other.guardPopups && !other.guardMiners, "defaults elsewhere");
  const master = F.resolve({ enabled: false }, {}, "other.example");
  assert(Object.entries(master).every(([id, on]) => (F.byId(id).apply === "always" ? on : !on)), "master off " + JSON.stringify(master));
  assert(F.resolve({ features: { twitchPlayer: false } }, {}, "www.twitch.tv").twitchPlayer === true, "always-on cannot be switched off");
  assert(eq(F.normalizeOverrides({ "A.Example.": { enabled: false, features: { threatTier: false, cosmetic: false, bogus: true } } }), { "a.example": { enabled: false, features: { cosmetic: false } } }), "only per-site features stored");
});

Deno.test("the site switch on a stream site turns our own helpers off there (vendored ones and the threat tier stay on)", () => {
  const s = { v: 1, enabled: true, features: {} };
  const o = { "www.youtube.com": { enabled: false }, "kick.com": { enabled: false }, "twitch.tv": { enabled: false } };
  const yt = F.resolve(s, o, "www.youtube.com");
  assert(!yt.youtubeWatchdog && !yt.youtubeCosmetic && yt.youtubeScriptlets && yt.threatTier, JSON.stringify(yt));
  assert(!F.resolve(s, o, "kick.com").kick && F.resolve(s, {}, "kick.com").kick, "kick");
  const tw = F.resolve(s, o, "www.twitch.tv");
  assert(!tw.twitchDisplay && tw.twitchPlayer, "twitch: display off, vendored swap stays");
  // One helper off on one site via the popup's feature list.
  assert(!F.resolve(s, { "www.youtube.com": { features: { youtubeWatchdog: false } } }, "www.youtube.com").youtubeWatchdog, "per-feature on a stream site");
  for (const id of ["twitchDisplay", "youtubeWatchdog", "youtubeCosmetic", "kick"]) assert(F.byId(id).perSite, id + " per-site");
});

// README and docs/allow-a-page.md say exactly this.
Deno.test("the site switch on an ordinary site stops the lists, the box hiding and the pop-up guard, not the threat tier or the ClickFix guard", () => {
  const off = F.resolve({ v: 1, enabled: true, features: { guardPopups: true } }, { "news.example": { enabled: false } }, "news.example");
  assert(!off.network && !off.cosmetic && !off.guardPopups, JSON.stringify(off));
  assert(off.threatTier && off.threatFeed, "malware rules stay on: " + JSON.stringify(off));
  assert(off.guardClipboard === true, "ClickFix guard stays on: " + JSON.stringify(off));
});

Deno.test("Allow keeps the ClickFix guard on, but only Allow: the other switches still turn it off", () => {
  const allow = { "news.example": { enabled: false } };
  const on = { v: 1, enabled: true, features: {} };
  assert(F.resolve(on, allow, "sub.news.example").guardClipboard === true, "a subdomain follows its parent's Allow");
  assert(F.resolve({ ...on, enabled: false }, allow, "news.example").guardClipboard === false, "the master switch still wins");
  assert(F.resolve({ ...on, features: { guardClipboard: false } }, allow, "news.example").guardClipboard === false, "the global switch still wins");
  const fixed = { "news.example": { enabled: false, features: { guardClipboard: false } } };
  assert(F.resolve(on, fixed, "news.example").guardClipboard === false, "Fix this site, kept, then Allow: the guard stays off as chosen");
  assert(F.resolve(on, { "news.example": { features: { guardClipboard: false } } }, "news.example").guardClipboard === false, "Fix this site alone");
  assert(F.FEATURES.filter((f) => f.keepOnAllow).map((f) => f.id).join() === "guardClipboard", "the clipboard guard is the only feature Allow keeps");
});

Deno.test("Allow on a stream site resolves exactly as it did before the ClickFix change", () => {
  const s = { v: 1, enabled: true, features: {} };
  for (const host of ["www.youtube.com", "kick.com", "www.twitch.tv"]) {
    const got = F.resolve(s, { [host]: { enabled: false } }, host);
    for (const f of F.FEATURES) {
      if (f.apply === "always" || f.available === false || !f.perSite) continue;
      assert(got[f.id] === false, host + " " + f.id + " is off under Allow");
    }
  }
});

Deno.test("legacy mirror: lists switch and allowed origins come from settings, never a stream site", () => {
  const m = F.legacyMirror({ enabled: true, features: { network: true } }, { "news.example": { enabled: false }, "www.youtube.com": { enabled: false }, "kick.com": { features: { network: false } }, "shop.example": { features: { network: false } }, "blog.example": { features: { cosmetic: false } } });
  assert(m.generalEnabled === true && eq(m.generalAllowedOrigins, ["http://news.example", "http://shop.example", "https://news.example", "https://shop.example"]), JSON.stringify(m));
  assert(F.legacyMirror({ enabled: false, features: {} }, {}).generalEnabled === false, "master off = lists off");
});

async function worker(store) {
  const w = loadWorker({ store });
  await settle(250);
  return w;
}

Deno.test("worker: the toolbar shows the working icon while list blocking is on, the off icon otherwise", async () => {
  const shown = async (settings) => {
    const w = await worker({ settings });
    return w.iconCalls.at(-1).path;
  };
  const on = await shown({ v: 1, enabled: true, features: {} });
  assert(on[16] === "../icons/icon16-working.png" && on[48] === "../icons/icon48-working.png" && on[128] === "../icons/icon128-working.png", JSON.stringify(on));
  for (const settings of [{ v: 1, enabled: false, features: {} }, { v: 1, enabled: true, features: { network: false } }]) {
    const off = await shown(settings);
    assert(off[16] === "../icons/icon16-off.png" && off[48] === "../icons/icon48-off.png" && off[128] === "../icons/icon128-off.png", JSON.stringify(off));
  }
});

// Disable then enable fires neither onStartup nor onInstalled and Chrome puts the
// manifest icon back, so every worker start repaints it. No event is fired here.
Deno.test("worker: a plain worker start repaints the toolbar icon from storage", async () => {
  for (const [enabled, file] of [[false, "off"], [true, "working"]]) {
    const w = await worker({ settings: { v: 1, enabled: true, features: { network: enabled } }, generalEnabled: enabled });
    const path = w.iconCalls.at(-1)?.path;
    assert(path && path[16] === `../icons/icon16-${file}.png`, JSON.stringify(w.iconCalls));
  }
});

Deno.test("worker: migrates the old keys at start and derives the old keys back from new settings", async () => {
  const w = await worker({ generalEnabled: true, generalAllowedOrigins: ["https://news.example"] });
  assert(w.store.settings && w.store.siteOverrides && w.store.siteOverrides["news.example"].enabled === false, JSON.stringify(w.store.siteOverrides));
  assert(eq(w.store.generalAllowedOrigins, ["http://news.example", "https://news.example"]), "mirror " + JSON.stringify(w.store.generalAllowedOrigins));
  await new Promise((r) => w.chrome.storage.local.set({ siteOverrides: { "shop.example": { enabled: false } } }, r));
  // The allow rules wait their turn in the worker's DNR queue (behind the
  // override and lists work of applyGeneralState): wait for them, not a fixed time.
  const allowHosts = () => w.dnr.dynamic.filter((r) => r.priority === 10000).map((r) => r.condition.initiatorDomains[0]);
  const until = Date.now() + 10000;
  while (!(allowHosts().includes("shop.example") && !allowHosts().includes("news.example")) && Date.now() < until) await settle(10);
  assert(eq(w.store.generalAllowedOrigins, ["http://shop.example", "https://shop.example"]), JSON.stringify(w.store.generalAllowedOrigins));
  const allows = allowHosts();
  assert(allows.includes("shop.example") && !allows.includes("news.example"), "allow rules follow: " + allows);
  await new Promise((r) => w.chrome.storage.local.set({ settings: { v: 1, enabled: true, features: { network: false } } }, r));
  const until2 = Date.now() + 10000;
  while (!(w.store.generalEnabled === false && !w.dnr.staticOn) && Date.now() < until2) await settle(10);
  assert(w.store.generalEnabled === false && !w.dnr.staticOn, "lists switch follows settings");
});

// CONCERNS M3: the lists switch and the per-site allows follow `settings` and
// `siteOverrides` (legacyMirror). The generalEnabled / generalAllowedOrigins
// mirrors stay only as the change signal: a stale mirror value changes no
// rule. (A failed mirror write: test/storage-quota.test.js, since 0.3.29
// the worker then updates the rules itself.)
Deno.test("worker: a stale mirror changes no rule; the rules follow settings and siteOverrides", async () => {
  const APPLY = { source: "adgecko-general", type: "applyGeneralState" };
  const set = (w, patch) => new Promise((r) => w.chrome.storage.local.set(patch, r));
  const allows = (w) => w.dnr.dynamic.filter((r) => r.priority === 10000).map((r) => r.condition.initiatorDomains[0]).sort();
  const icon = (w) => w.iconCalls.at(-1).path[16];
  const on = await worker({ settings: { v: 1, enabled: true, features: {} }, siteOverrides: { "news.example": { enabled: false } } });
  // The allow rules wait behind the override and lists work in the DNR queue.
  const until = Date.now() + 10000;
  while (!eq(allows(on), ["news.example"]) && Date.now() < until) await settle(10);
  assert(on.dnr.staticOn && eq(allows(on), ["news.example"]), "precondition: " + allows(on));
  await set(on, { generalEnabled: false, generalAllowedOrigins: ["https://stale.example"] });
  await on.send(APPLY);
  await settle(250);
  assert(on.dnr.staticOn && icon(on) === "../icons/icon16-working.png", "lists stay on: settings say on");
  assert(eq(allows(on), ["news.example"]), "allows follow siteOverrides: " + allows(on));

  const off = await worker({ settings: { v: 1, enabled: true, features: { network: false } } });
  assert(!off.dnr.staticOn, "precondition: lists off");
  await set(off, { generalEnabled: true });
  await off.send(APPLY);
  await settle(250);
  assert(!off.dnr.staticOn && icon(off) === "../icons/icon16-off.png", "lists stay off: settings say off");

  // A store with only the old keys (an upgrade from 0.2.x): the old key
  // decides before the migration, the migrated settings after it.
  const legacy = loadWorker({ store: { generalEnabled: false } });
  const first = await legacy.send(APPLY);
  assert(first && first.enabled === false, "lists off at once: " + JSON.stringify(first));
  await settle(250);
  assert(!legacy.dnr.staticOn && legacy.store.settings.features.network === false, "migrated with the lists off");
});

// CONCERNS M3: each one-time migration names the version that added it and
// the condition for its deletion. Which old versions may still upgrade (the
// cut-off) is an owner decision; the comment names only the condition.
Deno.test("each migration names the version that added it and when it can go", () => {
  const SITES = [
    ["general-background.js", "async function migrateSettings(", "0.3.0", "0.2.21"],
    ["settings/features.js", "function migrateLegacy(", "0.3.0", "0.2.21"],
    ["general-background.js", "async function migrateListStorage(", "0.3.0", "0.2.21"],
    ["general-background.js", "function cosmeticIndexOf(", "0.3.5", "0.3.4"],
    ["general-background.js", "if (meta && Array.isArray(meta.keys)) {", "0.3.5", "0.3.4"],
    ["general/update.js", "const RETIRED_LISTS = ", "0.3.0", "0.2.21"],
    ["general/update.js", "async function dropRetiredCosmetic(", "0.3.5", "0.3.4"],
  ];
  const comment = (src, anchor) => {
    const at = src.indexOf(anchor);
    assert(at > 0 && src.indexOf(anchor, at + 1) === -1, "one " + anchor);
    return src.slice(0, at).split("\n").slice(-6).join(" ").replace(/\s*\/\/\s*/g, " ");
  };
  for (const [file, anchor, added, oldest] of SITES) {
    const c = comment(read(file), anchor);
    assert(c.includes("Migration, added in " + added) && c.includes("upgrades from " + oldest + " or older are no longer supported"), file + " " + anchor + ": " + c);
  }
  const p = comment(read("general/update.js"), "const PARSER_VERSION = ");
  assert(p.includes("Not a one-time migration: keep it.") && p.includes("fetch and parse every list again"), "PARSER_VERSION: " + p);
});

Deno.test("worker: threatTier off disables the threat ruleset and removes refreshed threat rules; threatFeed off pauses the feed", async () => {
  const w = await worker({ settings: { v: 1, enabled: true, features: {} } });
  w.dnr.dynamic.push({ id: 600000, priority: 2000010, action: { type: "block" }, condition: { requestDomains: ["t.example"] } });
  assert(w.dnr.threatOn === true, "on by default");
  await new Promise((r) => w.chrome.storage.local.set({ settings: { v: 1, enabled: true, features: { threatTier: false, threatFeed: false } } }, r));
  await settle(300);
  assert(w.dnr.threatOn === false && !w.dnr.dynamic.some((r) => r.id === 600000), "threat tier off");
  assert(w.store.feedPaused === true, "feed paused");
  await new Promise((r) => w.chrome.storage.local.set({ settings: { v: 1, enabled: true, features: {} } }, r));
  await settle(300);
  assert(w.dnr.threatOn === true && w.store.feedPaused === false, "back on");
});

// Owner decision 3, Option A (2026-11-27): the static `ubo-youtube` ruleset
// follows the master switch only. The lists switch and a per-site Allow leave it.
const names = (o) => (o.enableRulesetIds || []).concat(o.disableRulesetIds || []);
const uboCalls = (w) => w.dnr.rulesetCalls.filter((o) => names(o).includes("ubo-youtube"));
const setSettings = (w, items) => new Promise((r) => w.chrome.storage.local.set(items, r));
// Waits until the condition holds (at most 8 s), not for a fixed time: the
// worker sync runs behind the packed ruleset load, and a fixed 300 ms failed
// on a loaded PC. Returns the last value of the condition.
async function until(cond, ms = 8000) {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await settle(25);
  return cond();
}
// Waits until the worker made no ruleset call for 500 ms (at most 8 s): the
// start sync and the install event each write the ubo-youtube ruleset.
async function quiet(w) {
  const end = Date.now() + 8000;
  let n = -1;
  while (n !== w.dnr.rulesetCalls.length && Date.now() < end) {
    n = w.dnr.rulesetCalls.length;
    await settle(500);
  }
}

Deno.test("worker: the master switch turns the ubo-youtube ruleset off and on again", async () => {
  const w = await worker({ settings: { v: 1, enabled: true, features: {} } });
  assert(w.dnr.uboYoutubeOn === true, "on at start");
  await setSettings(w, { settings: { v: 1, enabled: false, features: {} } });
  assert(await until(() => w.dnr.uboYoutubeOn === false), "master off disables ubo-youtube");
  assert(uboCalls(w).every((o) => names(o).length === 1), "a ubo-youtube call names no other ruleset");
  await setSettings(w, { settings: { v: 1, enabled: true, features: {} } });
  assert(await until(() => w.dnr.uboYoutubeOn === true), "master on enables ubo-youtube again");
});

Deno.test("worker: the lists switch and a per-site Allow leave the ubo-youtube ruleset unchanged", async () => {
  const w = await worker({ settings: { v: 1, enabled: true, features: {} } });
  await quiet(w);
  const before = uboCalls(w).length;
  await setSettings(w, { settings: { v: 1, enabled: true, features: { network: false } } });
  // The sync that would change ubo-youtube runs before the general ruleset
  // goes off, so the wait for that also covers it; then a short fixed wait.
  assert(await until(() => w.dnr.staticOn === false), "code fact: lists off disables the general ruleset");
  await settle(300);
  assert(w.dnr.uboYoutubeOn === true && uboCalls(w).length === before, "lists off: ubo-youtube unchanged");
  await setSettings(w, { settings: { v: 1, enabled: true, features: {} }, siteOverrides: { "news.example": { enabled: false }, "www.youtube.com": { enabled: false } } });
  assert(await until(() => (w.store.generalAllowedOrigins || []).includes("https://news.example") && w.dnr.staticOn === true), "code fact: the Allow is in place");
  await settle(300);
  assert(w.dnr.uboYoutubeOn === true && uboCalls(w).length === before, "per-site Allow: ubo-youtube unchanged");
});

Deno.test("worker: start-up, install, update and browser start with the master switch off disable ubo-youtube again", async () => {
  const OFF = { settings: { v: 1, enabled: false, features: {} } };
  const w = await worker(OFF);
  assert(await until(() => w.dnr.uboYoutubeOn === false), "worker start with master off");
  await quiet(w);
  // Chrome can put a static ruleset back to its manifest default on an update.
  for (const [what, fire] of [["update", () => w.install({ reason: "update" })], ["install", () => w.install({ reason: "install" })], ["browser start", () => w.startup()]]) {
    w.dnr.uboYoutubeOn = true;
    fire();
    assert(await until(() => w.dnr.uboYoutubeOn === false), what + ": ubo-youtube disabled again");
    await quiet(w);
  }
});

Deno.test("worker: a failed ubo-youtube switch logs a warning and is tried again at the next sync", async () => {
  let fail = true;
  const w = loadWorker({
    store: { settings: { v: 1, enabled: true, features: {} } },
    captureWarnings: true,
    rulesetError: (o) => (fail && names(o).includes("ubo-youtube") && (o.disableRulesetIds || []).includes("ubo-youtube") ? "Internal error" : null),
  });
  await settle(250);
  await setSettings(w, { settings: { v: 1, enabled: false, features: {} } });
  assert(await until(() => w.warnings.some((m) => /ubo-youtube/.test(m) && /Internal error/.test(m))), "warning: " + w.warnings.join(" | "));
  assert(w.dnr.uboYoutubeOn === true, "the failed call changed nothing");
  fail = false;
  await setSettings(w, { settings: { v: 1, enabled: false, features: { cosmetic: false } } });
  assert(await until(() => w.dnr.uboYoutubeOn === false), "the next sync tries again");
});

Deno.test("worker: siteInfo answers the popup; the settings page may message the worker, content scripts may not", async () => {
  const w = await worker({ settings: { v: 1, enabled: true, features: {} }, siteOverrides: { "news.example": { features: { cosmetic: false } } } });
  const info = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://news.example" });
  assert(info.ok && info.host === "news.example" && !info.stream && info.siteEnabled, JSON.stringify(info));
  const cos = info.features.find((f) => f.id === "cosmetic");
  assert(cos && cos.on === false && cos.site === false && cos.perSite, JSON.stringify(cos));
  assert(!info.features.some((f) => f.id === "kick" || f.id === "youtubeWatchdog"), "only features for this site");
  const yt = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://www.youtube.com" });
  assert(yt.stream && yt.features.some((f) => f.id === "youtubeWatchdog") && !yt.features.some((f) => f.id === "cosmetic"), JSON.stringify(yt.features.map((f) => f.id)));
  assert(yt.limited === false, "our scripts run on www.youtube.com");
  // YouTube-family hosts where no script of ours runs: only the network tiers
  // are listed, so the popup offers no switch that would do nothing.
  // YouTube Music and YouTube Kids (the owner's choice of 2026-12-07): the uBlock Origin page-world bundle
  // runs in the top frame, and nothing else of the YouTube layer. The popup lists the
  // vendored scriptlets (no switch) next to the network tiers.
  for (const host of ["music.youtube.com", "www.youtubekids.com"]) {
    const mk = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://" + host });
    assert(mk.stream && mk.limited === false, host + " is not limited");
    assert(eq(mk.features.map((f) => f.id), ["threatTier", "threatFeed", "youtubeScriptlets"]), host + ": " + mk.features.map((f) => f.id));
    const exact = manifest.content_scripts.filter((c) => c.matches.includes("*://" + host + "/*") && (c.js || []).some((j) => /youtube/.test(j)));
    assert(exact.length === 1 && exact[0].world === "MAIN" && exact[0].all_frames === false && eq(exact[0].js, ["src/vendor/ubo-youtube.js"]) && !exact[0].css, host + ": one top-frame entry with the bundle only");
  }
  for (const host of ["studio.youtube.com", "tv.youtube.com", "www.youtube-nocookie.com"]) {
    const lim = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://" + host });
    assert(lim.stream && lim.limited === true, host + " limited");
    assert(eq(lim.features.map((f) => f.id), ["threatTier", "threatFeed"]), host + ": " + lim.features.map((f) => f.id));
    assert(lim.features[0].on === true, "threat tier applies there");
    // The top frame there has the script that tells the popup which page it is, and no page-world script.
    const hit = (p) => { const m = /^\*:\/\/([^/]+)\//.exec(p); return !!m && (m[1].startsWith("*.") ? host === m[1].slice(2) || host.endsWith(m[1].slice(1)) : host === m[1]); };
    const here = manifest.content_scripts.filter((c) => c.matches.some(hit) && !(c.exclude_matches || []).some(hit));
    assert(here.some((c) => c.js.includes("src/settings/flags.js") && c.all_frames === false), host + ": flags.js answers the popup");
    // Since 0.3.12 the uBlock Origin scriptlets also run in embedded players: only /embed/ paths, in every frame.
    const embedOnly = (c) => c.matches.every((p) => /^\*:\/\/[^/]+\/embed\/\*$/.test(p));
    assert(!here.some((c) => c.world === "MAIN" && !embedOnly(c)), host + ": no page-world script outside embedded players");
    assert(here.filter(embedOnly).every((c) => c.all_frames === true && c.js.every((j) => j.startsWith("src/vendor/ubo-youtube"))), host + ": embed entries carry only the uBlock Origin layer");
  }
  for (const [host, id] of [["m.youtube.com", "youtubeWatchdog"], ["clips.twitch.tv", "twitchDisplay"], ["kick.com", "kick"], ["files.kick.com", "kick"]]) {
    const full = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://" + host });
    assert(full.limited === false && full.features.some((f) => f.id === id), host + " keeps " + id);
  }
  const ordinary = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://news.example" });
  assert(ordinary.limited === false && ["network", "cosmetic", "guardClipboard", "guardPopups"].every((id) => ordinary.features.some((f) => f.id === id)), "ordinary sites unchanged");
  const page = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://news.example" }, { id: EXT, tab: { id: 3 }, url: "chrome-extension://" + EXT + "/src/settings.html" });
  assert(page && page.ok, "settings page tab accepted");
  const cs = await w.send({ source: "adgecko-general", type: "revertLists" }, { id: EXT, tab: { id: 3 }, url: "https://evil.example/src/settings.html" });
  assert(cs === undefined, "content script refused");
});

// Review 2026-11-16 WP-09 item 3: the popup tests use hand-made siteInfo
// fakes. This test asks the real worker about a subdomain whose parent has
// the override, so a wrong worker overrideHost is caught.
Deno.test("worker: siteInfo on a subdomain names the parent override (overrideHost, siteEnabled, feature fields)", async () => {
  const w = await worker({ settings: { v: 1, enabled: true, features: {} }, siteOverrides: { "example.com": { enabled: false, features: { cosmetic: false } } } });
  const info = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://shop.example.com" });
  assert(info.ok && info.host === "shop.example.com", JSON.stringify(info));
  assert(info.overrideHost === "example.com", "overrideHost: " + info.overrideHost);
  assert(info.siteEnabled === false, "siteEnabled: " + info.siteEnabled);
  assert(info.features.length > 0 && info.features.every((f) => "global" in f && "on" in f && "site" in f), "feature fields: " + JSON.stringify(info.features[0]));
  const cos = info.features.find((f) => f.id === "cosmetic");
  assert(cos && cos.site === false && cos.global === true, "parent feature entry: " + JSON.stringify(cos));
  // A host with no entry on itself or a parent: overrideHost is the host.
  const other = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://shop.example.net" });
  assert(other.overrideHost === "shop.example.net" && other.siteEnabled === true, JSON.stringify({ o: other.overrideHost, e: other.siteEnabled }));
  assert(other.features.find((f) => f.id === "cosmetic").site === null, "no per-site value without an entry");
});

Deno.test("safety net: no switch state removes a stream site's allows or blocks its hosts on its own pages", async () => {
  const STREAM = ["www.twitch.tv", "usher.ttvnw.net", "video-edge-x.abc.hls.ttvnw.net", "static-cdn.jtvnw.net", "www.youtube.com", "rr1---sn-x.googlevideo.com", "i.ytimg.com", "yt3.ggpht.com", "youtubei.googleapis.com", "kick.com", "files.kick.com", "cdn.kickusercontent.com", "x.live-video.net"];
  const pages = { youtube: ["www.youtube.com"], embed: ["news.example", "www.youtube-nocookie.com"], kick: ["kick.com"], twitch: ["www.twitch.tv"] };
  const states = [
    { settings: { v: 1, enabled: true, features: {} } },
    { settings: { v: 1, enabled: true, features: { network: false } } },
    { settings: { v: 1, enabled: false, features: {} } },
    { settings: { v: 1, enabled: true, features: { threatTier: false } } },
    { settings: { v: 1, enabled: true, features: {} }, siteOverrides: { "www.youtube.com": { enabled: false }, "kick.com": { enabled: false }, "twitch.tv": { enabled: false }, "googlevideo.com": { features: { network: false } } } },
  ];
  for (const st of states) {
    const w = await worker(Object.assign({}, st));
    await w.send({ source: "adgecko-general", type: "applyGeneralState" });
    await settle(200);
    const rules = (w.dnr.staticOn ? general : []).concat(w.dnr.uboYoutubeOn ? uboYoutube : [], w.dnr.threatOn ? threat : [], w.dnr.dynamic, w.dnr.session);
    assert(!w.dnr.dynamic.some((r) => r.priority === 10000 && F.isStreamHost(r.condition.initiatorDomains[0])), "allow-page rule for a stream host");
    for (const h of STREAM) for (const [name, frames] of Object.entries(pages)) for (const type of ["script", "xmlhttprequest", "media", "sub_frame", "image", "websocket"]) {
      const v = evaluate(rules, { url: "https://" + h + "/x", type, frames });
      assert(v.action !== "block", `${JSON.stringify(st)}: ${h} ${type} on ${name} blocked by ${v.rule && v.rule.id}`);
    }
  }
});

// Security review M-1: flags travel over a private MessagePort that flags.js
// hands each page-world script at document_start (synchronous events), never
// over window.postMessage. Real EventTarget / MessageChannel / MessageEvent.
Deno.test({
  name: "flag port: flags.js hands each page-world script its own private port; no window channel, no late probe",
  sanitizeOps: false,
  sanitizeResources: false,
  fn: async () => {
    const src = read("settings/flags.js");
    const listeners = {};
    const store = { settings: { v: 1, enabled: true, features: { youtubeWatchdog: false } }, siteOverrides: { "www.youtube.com": { enabled: false } } };
    const changed = [];
    const chrome = {
      runtime: { lastError: undefined, onMessage: { addListener(f) { listeners.msg = f; } } },
      storage: { local: { get(_k, cb) { cb(structuredClone(store)); } }, onChanged: { addListener(f) { changed.push(f); } } },
    };
    const win = new EventTarget();
    win.top = win;
    const posted = [];
    win.postMessage = (...a) => posted.push(a);
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const open = [];
    const watch = (port, into) => { open.push(port); port.onmessage = (m) => into.push(m.data); };

    // A page-world script injected BEFORE flags.js (youtube.js / kick.js come
    // first in the manifest): it listens, flags.js hands it a port at once.
    let earlyPort = null;
    win.addEventListener("gk-p1", (e) => { if (!earlyPort) earlyPort = e.ports[0]; }, true);
    new Function("chrome", "window", "location", "globalThis", src)(chrome, win, { hostname: "www.youtube.com", origin: "https://www.youtube.com" }, globalThis);
    assert(earlyPort instanceof MessagePort, "early script got a port synchronously");
    // A page-world script injected AFTER flags.js (the guards) asks synchronously.
    let latePort = null;
    win.addEventListener("gk-p1", (e) => { if (!latePort) latePort = e.ports[0]; }, true);
    win.dispatchEvent(new Event("gk-r1"));
    assert(latePort instanceof MessagePort && latePort !== earlyPort, "late script got its own port synchronously");
    const early = [], late = [];
    watch(earlyPort, early);
    watch(latePort, late);
    await tick();
    // Site switch for www.youtube.com is off: every per-site helper is off there.
    // ytTiming: the YouTube start-time switch (top YouTube frame only), off by default.
    const off = { f: { youtubeWatchdog: false, youtubeCosmetic: false, kick: false, guardClipboard: false, guardPopups: false, fakeReplies: false, ytTiming: false } };
    assert(eq(early[0], off) && eq(late[0], off), JSON.stringify([early, late]));

    // After document_start (first task) a page script asking gets no port.
    let pagePort = null;
    win.addEventListener("gk-p1", (e) => { pagePort = e.ports[0]; });
    win.dispatchEvent(new Event("gk-r1"));
    assert(pagePort === null, "late request answered: the page could read the settings");
    // The old window channel is gone: a "?" probe or forged flags do nothing.
    win.dispatchEvent(new MessageEvent("message", { data: { "gk-f1": "?" }, source: win }));
    win.dispatchEvent(new MessageEvent("message", { data: { "gk-f1": { guardClipboard: false } }, source: win }));
    assert(posted.length === 0, "flags.js never uses window.postMessage");

    // Live update over the same ports.
    store.siteOverrides = {};
    changed[0]({ siteOverrides: { newValue: {} } }, "local");
    await tick();
    // fakeReplies: on by default (owner decision 27), with the network feature on.
    const on = { f: { youtubeWatchdog: false, youtubeCosmetic: true, kick: true, guardClipboard: true, guardPopups: true, fakeReplies: true, ytTiming: false } };
    assert(eq(early.at(-1), on) && eq(late.at(-1), on), JSON.stringify([early, late]));

    let origin = null;
    listeners.msg({ type: "pageOrigin" }, {}, (r) => { origin = r.origin; });
    assert(origin === "https://www.youtube.com", "answers the popup on stream sites");
    for (const p of open) p.close();

    // Every page-world consumer takes the port and never listens to window
    // messages or posts the old probe.
    for (const f of ["youtube.js", "kick.js", "guards/clipboard.js", "guards/popups.js", "guards/fake-replies.js"]) {
      const s = read(f);
      assert(s.includes('const PORT_EVENT = "gk-p1"') && s.includes('new Event("gk-r1")'), f + " takes the flag port");
      assert(/window\.removeEventListener\(PORT_EVENT, take, true\)/.test(s), f + " stops listening after the first port");
      assert(!s.includes("gk-f1") && !/window\.postMessage\(/.test(s), f + " still uses the window channel");
    }
    assert(!/window\.postMessage\(|addEventListener\("message"/.test(src), "flags.js window channel");
    const yt = read("youtube.js");
    assert(/FLAGS\[id\] !== false/.test(yt), "youtube.js fails open");
    for (const v of ["src/vendor/vaft.user.js", "src/vendor/ubo-youtube.js", "src/vendor/ubo-youtube-isolated.js"]) {
      const t = Deno.readTextFileSync(new URL("../" + v, import.meta.url));
      assert(!t.includes("gk-p1") && !t.includes("gk-f1"), "no flag checks in vendored " + v);
    }
    // Every frame a page-world consumer runs in also gets flags.js.
    // src/twitch-vendor-prelude.js is no consumer: it sets one option of the
    // vendored Twitch script and must run whenever that script runs. The
    // vendored script has no switch (twitchPlayer, apply "always"), so the
    // prelude takes no flag either (test/twitch-vendor-prelude.test.js).
    const noFlagFile = (j) => j.startsWith("src/vendor/") || j === "src/twitch-vendor-prelude.js";
    const prelude = read("twitch-vendor-prelude.js");
    // Three listeners: on the document, for the tab being hidden or shown and for a video that
    // starts (since 2026-12-27), and on the player's own
    // worker (quietLabel, since 2026-12-23). A message of the page is never listened to.
    const tabListener = 'doc.addEventListener("visibilitychange", ', videoListener = 'doc.addEventListener("playing", ', workerListener = 'worker.addEventListener("message", ';
    assert(prelude.split(tabListener).length === 2, "one listener for the tab");
    assert(prelude.split(videoListener).length === 2, "one listener for the video");
    assert(prelude.split(workerListener).length === 2 && prelude.includes("if (mine !== null) quietLabel(window, this);"), "one listener for the player's worker");
    assert(!prelude.includes("gk-p1") && !prelude.includes("gk-f1") && !/window\.postMessage\(|addEventListener\(|(?:window|win|self|doc)\.onmessage/.test(prelude.replace(tabListener, "").replace(videoListener, "").replace(workerListener, "")), "the Twitch prelude takes no flag and listens to no page message (only to its own worker, test/twitch-vendor-prelude.test.js)");
    const flagFrames = manifest.content_scripts.filter((c) => c.js.includes("src/settings/flags.js"));
    for (const cs of manifest.content_scripts.filter((c) => c.world === "MAIN" && c.js.some((j) => !noFlagFile(j)))) {
      const covering = flagFrames.filter((fl) => cs.matches.every((m) => fl.matches.includes(m)));
      assert(covering.length && covering.every((fl) => (!cs.all_frames || fl.all_frames) && (!cs.match_about_blank || fl.match_about_blank) && (!cs.match_origin_as_fallback || fl.match_origin_as_fallback)) &&
        covering.every((fl) => JSON.stringify((fl.exclude_matches || []).slice().sort()) === JSON.stringify((cs.exclude_matches || []).slice().sort())),
        "flags.js does not run in every frame of " + cs.js.join());
    }
  },
});

// Security review L-16: the youtubeCosmetic switch covers every DOM sweep in
// youtube.js (observer, start of watchDom, yt-navigate-finish), not one path.
Deno.test("youtubeCosmetic gates every DOM ad sweep and toast removal in youtube.js", () => {
  const yt = read("youtube.js");
  const calls = (re) => [...yt.matchAll(re)].length;
  assert(calls(/^\s*removeDomAds\(\);/gm) === 1 && calls(/^\s*api\.removeInterruptionsToast\(\);/gm) === 1, "direct sweep calls outside cosmeticSweep");
  assert(/function cosmeticSweep\(\) \{\s*if \(typeof flagOn === "function" && !flagOn\("youtubeCosmetic"\)\) return;\s*removeDomAds\(\);\s*api\.removeInterruptionsToast\(\);/.test(yt), "cosmeticSweep checks the switch first");
  assert(calls(/cosmeticSweep\(\);/g) === 3, "observer, watchDom start and navigation use it");
  assert(/function injectHomeFeedCss\(\) \{[\s\S]{0,800}?!flagOn\("youtubeCosmetic"\)/.test(yt), "home feed CSS gated too");
});

// Security review L-6: the stream-host copies must not drift. The registry is
// the one list; the threat tier's protected hosts and the list tier's
// never-block hosts may add Google hosts the players load, but name no
// Twitch/YouTube/Kick host the registry lacks, and cover every registry host.
Deno.test("stream hosts: registry, threat protected hosts and list never-block hosts agree", () => {
  const PH = globalThis.GeckoProtectedHosts;
  const update = read("general/update.js");
  const neverBlock = JSON.parse("[" + /const NEVER_BLOCK_SUFFIXES = \[([\s\S]*?)\];/.exec(update)[1].replace(/,\s*$/, "") + "]");
  const google = (h) => /(^|\.)(google\.com|googleapis\.com|gstatic\.com)$/.test(h);
  for (const h of PH.SUFFIX.filter((x) => !google(x))) assert(F.isStreamHost(h), "protected host not in STREAM_SITES: " + h);
  for (const h of neverBlock.filter((x) => !google(x))) assert(F.isStreamHost(h), "never-block host not in STREAM_SITES: " + h);
  for (const h of F.STREAM_SITES) {
    assert(PH.protectedReason(h) !== null && PH.protectedReason("cdn." + h) !== null, "threat tier could block " + h);
    assert(neverBlock.some((s) => h === s || h.endsWith("." + s)), "list tier could block " + h);
  }
  for (const h of ["ext-twitch.tv", "twitchcdn.com", "live-video.net", "kick-streamer.com"]) {
    assert(manifest.content_scripts.filter((c) => c.exclude_matches).every((c) => c.exclude_matches.includes("*://*." + h + "/*")), h + " excluded from ordinary-site scripts");
  }
});

Deno.test("stream hosts: the packer's never-block list covers every registry host (L-6)", () => {
  const packer = Deno.readTextFileSync(new URL("../scripts/pack-filter-lists.py", import.meta.url));
  const block = /NEVER_BLOCK_SUFFIXES = \(([\s\S]*?)\n\)/.exec(packer)[1];
  const hosts = [...block.matchAll(/"([a-z0-9.-]+)"/g)].map((m) => m[1]);
  for (const h of F.STREAM_SITES) assert(hosts.some((s) => h === s || h.endsWith("." + s)), "packer could block " + h);
});

Deno.test("per-site switches apply on a single-label host (localhost) and never through a bare TLD", () => {
  const o = { localhost: { enabled: false, features: { cosmetic: false } }, com: { enabled: false } };
  const own = F.overrideFor(F.normalizeOverrides(o), "localhost");
  assert(own && own.host === "localhost", "localhost finds its own override");
  const r = F.resolve(F.defaultSettings(), o, "localhost");
  assert(r.cosmetic === false && r.network === false, "the site switch counts on localhost");
  assert(r.guardClipboard === true, "keepOnAllow still holds");
  assert(F.overrideFor(F.normalizeOverrides(o), "example.com") === null, "a TLD entry is not a parent of example.com");
  assert(F.resolve(F.defaultSettings(), o, "example.com").cosmetic === true, "example.com untouched");
});
