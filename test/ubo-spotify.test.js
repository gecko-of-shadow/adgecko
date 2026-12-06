// The uBO Spotify port (audio ads in the web player): generated bundle
// behaviour against made-up player replies, the switch, provenance, wiring.
// UNVERIFIED: all of this in Chrome with a signed-in Spotify page. The replies
// in test/fixtures/ubo-spotify-run.mjs are invented from the shape that the
// uAssets filters name.
import manifest from "../manifest.json" with { type: "json" };
import meta from "../src/vendor/ubo-spotify-meta.json" with { type: "json" };
import ytMeta from "../src/vendor/ubo-youtube-meta.json" with { type: "json" };
import "../src/settings/features.js";
import { loadWorker, settle } from "./fixtures/fake-chrome-worker.js";
function assert(c, l) { if (!c) throw new Error(l); }
const ROOT = new URL("../", import.meta.url);
const read = (rel) => Deno.readTextFile(new URL(rel, ROOT));
const F = globalThis.GeckoFeatures;
const BUNDLE = "src/vendor/ubo-spotify.js";
const entry = manifest.content_scripts.find((c) => (c.js || []).includes(BUNDLE)) || null;
// HELD until the owner approves the gate change (docs/proposals/gate-spotify.patch)
// and the wiring (docs/proposals/spotify-wiring.patch): no manifest entry loads
// the bundle before that. The wiring tests below start by themselves when the
// manifest names the bundle.
const WIRED = entry !== null;

let cached = null;
function runBundle() {
  cached = cached || (async () => {
    const out = await new Deno.Command(Deno.execPath(), {
      args: ["run", "--no-lock", "-A", "--location", "https://open.spotify.com/", new URL("./fixtures/ubo-spotify-run.mjs", import.meta.url).pathname],
      stdout: "piped", stderr: "piped",
    }).output();
    const text = new TextDecoder().decode(out.stdout).trim().split("\n").pop();
    try { return JSON.parse(text); } catch { throw new Error("fixture gave no result: " + new TextDecoder().decode(out.stderr).slice(0, 2000)); }
  })();
  return cached;
}
const isClip = (s) => typeof s === "string" && s.startsWith("data:video/mp4;base64,") && s.length > 1000;

Deno.test("Spotify bundle: an ad entry of the playback state gets the silent clip, the song entry stays", async () => {
  const r = await runBundle();
  assert(isClip(r.on.adUrl), "ad file_url is the clip: " + String(r.on.adUrl).slice(0, 60));
  assert(r.on.adFileId === 1, "ad file_id set: " + r.on.adFileId);
  assert(r.on.adName === "Advert" && r.on.stateRest.state_index === 0, "other fields of the reply kept");
  assert(JSON.stringify(r.on.song) === JSON.stringify(r.off.song) && r.on.song.manifest.file_ids_mp4[0].file_id === "musicfile1", "song entry untouched");
  assert(r.on.status[0] === 200 && r.on.status[1] === true, "status of the edited reply kept");
});

Deno.test("Spotify bundle: the ad file address is replaced, a music file address and other replies are not", async () => {
  const r = await runBundle();
  assert(r.on.adCdn.length === 1 && isClip(r.on.adCdn[0]), "ad cdnurl is the clip");
  assert(r.on.adFileRest.join() === "CDN,adfile1", "other fields of the file reply kept");
  assert(r.on.music.cdnurl.join() === "https://audio.example.invalid/music-1", "music file (the /v2/ path) untouched: " + r.on.music.cdnurl);
  assert(r.on.other.cdnurl.join() === "https://audio.example.invalid/other", "a reply of another path with a cdnurl key untouched");
});

Deno.test("Spotify bundle: only the clip passes a page https check; other regular expressions work as before", async () => {
  const r = await runBundle();
  assert(r.on.clipPassesHttpsCheck === true, "clip address passes");
  assert(r.on.otherDataFailsHttpsCheck === false, "another data: address still fails");
  assert(r.on.httpsStillPasses === true && r.on.plainRegexWorks === true, "ordinary tests unchanged");
  assert(r.toStringNative === true, "the patched functions still print as native code");
});

Deno.test("Spotify bundle: installs once, touches only fetch and RegExp.prototype.test, asks for one flag port", async () => {
  const r = await runBundle();
  assert(r.marker === true, "marker set");
  assert(r.globalsTouched.join() === "fetch,test", "globals touched: " + r.globalsTouched);
  assert(r.asked === 1, "a second injection stops at the marker (port requests: " + r.asked + ")");
  assert(r.fetchCalls === 25, "each page fetch reaches the network one time: " + r.fetchCalls);
});

Deno.test("Spotify bundle: the flag spotifyAds=false over the private port passes every call through; true starts it again", async () => {
  const r = await runBundle();
  assert(r.afterForgedMessage === true, "a window message with the flag switches nothing");
  assert(r.off.adUrl === "https://ads.example.invalid/a1.mp3" && r.off.adFileId === null, "off: playback state untouched");
  assert(r.off.adCdn.length === 2 && r.off.adCdn[0] === "https://audio.example.invalid/ad-1", "off: ad file reply untouched");
  assert(r.off.clipPassesHttpsCheck === false, "off: the https check is the page's own again");
  assert(r.stillOff === true, "a port message without this flag changes nothing");
  assert(isClip(r.onAgain.adUrl) && isClip(r.onAgain.adCdn[0]) && r.onAgain.clipPassesHttpsCheck === true, "on again");
});

Deno.test("Spotify bundle: generated, pinned to the repository's one uBO commit, with the switch patch in place", async () => {
  const js = await read(BUNDLE);
  const lines = js.split("\n");
  assert(lines[0] === "// GENERATED by scripts/sync-ubo-spotify.mjs. Do not edit by hand.", "line 1 names the generator");
  assert(meta.ublock_tag === ytMeta.ublock_tag && meta.ublock_commit === ytMeta.ublock_commit, "same uBO tag and commit as the YouTube port");
  assert(lines[1].includes("uBlock Origin " + meta.ublock_tag + " (gorhill/uBlock@" + meta.ublock_commit + ")"), "banner names the uBO commit");
  assert(lines[2].includes("uBlockOrigin/uAssets@" + meta.uassets_commit + " "), "banner names the uAssets commit");
  assert(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(meta.generated_at_utc), "meta has a UTC time");
  assert(meta.hosts.join() === "open.spotify.com" && meta.scriptlet_calls["open.spotify.com"] === meta.ported.scriptlets.length, "one call for each ported filter");
  assert(meta.ported.scriptlets.length >= 1 && meta.ported.scriptlets.every((l) => l.startsWith("open.spotify.com##+js(")), "only open.spotify.com scriptlet filters");
  assert(meta.scriptlets.every((n) => /^trusted-(json-edit-fetch-response|replace-argument)\.js$/.test(n)), "a new scriptlet kind needs a review of this test and of the fixture: " + meta.scriptlets);
  assert(meta.skipped.length === 0, "skipped filters need a look: " + JSON.stringify(meta.skipped));
  // The switch: without this guard in uBO's proxy helper the flag does nothing.
  assert(js.includes("if ( gkLive.on === false ) { return gkApply(target, thisArg, args); }"), "switch guard in proxyApplyFn");
  assert((js.match(/new Proxy\(fn, proxyDetails\)/g) || []).length === 1, "one proxy helper; every hook goes through it");
  const sync = await read("scripts/sync-ubo-spotify.mjs");
  assert(/unmatchedPatchErrors\(/.test(sync) && /no scriptlet filter for /.test(sync), "the generator stops when the patch or the filters are gone");
});

Deno.test("Spotify bundle: page-world rules (one IIFE, neutral ids, no page-writable options, no extension API)", async () => {
  const js = await read(BUNDLE);
  const body = js.split("\n").filter((l) => !l.startsWith("//")).join("\n").trim();
  assert(body.startsWith("(function() {") && body.endsWith("})();"), "one IIFE");
  assert(!/adgecko|gecko/i.test(js.replace(/^\s*\/\/.*$/gm, "")), "no product name outside comments");
  for (const id of js.match(/Symbol\.for\("([^"]+)"\)/g) || []) assert(id === 'Symbol.for("gk.us")', "marker id " + id);
  assert(!/localStorage|sessionStorage/.test(js), "no page-writable storage");
  assert(!/\bchrome\.|\bbrowser\./.test(js), "no extension API");
  assert(!/\beval\(|new Function\(|\.innerHTML\s*=|document\.write\(/.test(js), "no dangerous API");
  assert(!/window\.postMessage|window\.addEventListener\("message"/.test(js), "flags do not come from window messages");
  // The only console use is uBO's own logger object; it writes nothing unless
  // uBO's log channel is set, which this bundle never does.
  assert((js.match(/console\./g) || []).length === (js.match(/'log': console\.log\.bind\(console\)/g) || []).length, "no direct console output");
  const bytes = new TextEncoder().encode(js).length;
  assert(bytes < 120000, "bundle size " + bytes);
});

Deno.test("Spotify drift check: the weekly workflow runs the sync with limited grants and judges the shipped file", async () => {
  const wf = await read(".github/workflows/ubo-youtube-drift.yml");
  const run = wf.split("\n").find((l) => /deno run .*scripts\/sync-ubo-spotify\.mjs/.test(l)) || "";
  assert(run, "the workflow runs scripts/sync-ubo-spotify.mjs");
  assert(!/(^|\s)-A(\s|$)|--allow-all/.test(run), "no blanket grant");
  assert(/--allow-write=src\/vendor,"\$TMPDIR"/.test(run), "write only to src/vendor and the temp dir: " + run);
  assert(/--allow-net=raw\.githubusercontent\.com/.test(run) && /--allow-run=git/.test(run), "net and run grants named");
  assert(/git diff --exit-code [^\n]*-- src\/vendor\/ubo-spotify\.js/.test(wf), "the shipped file is judged");
});

// ---- wiring (held; see WIRED above) ----
Deno.test({ name: "Spotify wiring: one MAIN-world entry, top frame of open.spotify.com only", ignore: !WIRED, fn() {
  assert(manifest.content_scripts.filter((c) => (c.js || []).includes(BUNDLE)).length === 1, "one entry");
  assert(JSON.stringify(entry.matches) === JSON.stringify(["*://open.spotify.com/*"]), "matches " + entry.matches);
  assert(JSON.stringify(entry.js) === JSON.stringify([BUNDLE]), "js");
  assert(entry.world === "MAIN" && entry.run_at === "document_start" && entry.all_frames === false, "world, run_at, frames");
  assert(!("exclude_matches" in entry) && !("match_about_blank" in entry), "no other key");
} });

Deno.test({ name: "Spotify wiring: feature spotifyAds is on by default, per site, and follows the master switch and Allow this site", ignore: !WIRED, fn() {
  const f = F.FEATURES.find((x) => x.id === "spotifyAds");
  assert(f && f.default === true && f.apply === "live" && f.perSite === true && f.layer === "main", "registry entry " + JSON.stringify(f));
  assert(JSON.stringify(f.scripts) === JSON.stringify([BUNDLE]), "scripts");
  const s = F.defaultSettings();
  assert(F.resolve(s, {}, "open.spotify.com").spotifyAds === true, "default on");
  assert(F.resolve({ ...s, enabled: false }, {}, "open.spotify.com").spotifyAds === false, "master switch off");
  assert(F.resolve({ ...s, features: { ...s.features, spotifyAds: false } }, {}, "open.spotify.com").spotifyAds === false, "global switch off");
  assert(F.resolve(s, { "open.spotify.com": { enabled: false } }, "open.spotify.com").spotifyAds === false, "Allow this site turns it off");
  assert(F.resolve(s, { "open.spotify.com": { features: { spotifyAds: false } } }, "open.spotify.com").spotifyAds === false, "per-site switch");
} });

Deno.test({ name: "Spotify wiring: flags.js sends the flag, and its content script runs in the frame of the bundle", ignore: !WIRED, async fn() {
  const flags = await read("src/settings/flags.js");
  const list = /const PAGE_FLAGS = \[([^\]]*)\]/.exec(flags);
  assert(list && /"spotifyAds"/.test(list[1]), "PAGE_FLAGS has spotifyAds");
  const flagEntries = manifest.content_scripts.filter((c) => (c.js || []).includes("src/settings/flags.js") && (c.matches || []).includes("https://*/*"));
  assert(flagEntries.length === 1 && !F.isStreamHost("open.spotify.com"), "open.spotify.com is an ordinary site, so the ordinary-site flags entry covers it");
} });

Deno.test({ name: "Spotify wiring: the popup's siteInfo lists the switch on open.spotify.com only", ignore: !WIRED, async fn() {
  const w = loadWorker({ store: { settings: { v: 1, enabled: true, features: {} }, siteOverrides: {} } });
  await settle(150);
  const ids = async (origin) => (await w.send({ source: "adgecko-general", type: "siteInfo", origin })).features.map((f) => f.id);
  const player = await w.send({ source: "adgecko-general", type: "siteInfo", origin: "https://open.spotify.com" });
  const f = player.features.find((x) => x.id === "spotifyAds");
  assert(f && f.on === true && f.perSite === true && f.apply === "live", "listed and on: " + JSON.stringify(f));
  assert(player.stream === false && player.features.some((x) => x.id === "network"), "an ordinary site: the lists apply too");
  for (const origin of ["https://www.spotify.com", "https://accounts.spotify.com", "https://open.spotify.com.example", "https://news.example"]) {
    assert(!(await ids(origin)).includes("spotifyAds"), "not listed on " + origin);
  }
} });

Deno.test({ name: "Spotify wiring: the gate lists the bundle (shipped, no extension API)", ignore: !WIRED, async fn() {
  const gate = await read("scripts/release-gate.sh");
  assert(/^  src\/vendor\/ubo-spotify\.js$/m.test(gate), "REQUIRED");
  assert(new RegExp(/^ALLOWED_RE='(.*)'$/m.exec(gate)[1]).test(BUNDLE), "ALLOWED_RE");
  assert(/playback = \[[^\]]*"src\/vendor\/ubo-spotify\.js"/.test(gate), "no-extension-API list");
} });
