// Twitch playlist harness (review 2026-11-16, WP-25): runs the vendored
// stripAdSegments on the m3u8 fixtures. The vendor file is frozen and is not
// changed: the functions are cut out of its text with indexOf slices (as
// swap.test.js does) and run with the worker globals of declareOptions.
// processM3U8 of vaft is not run here: it is about 1,000 lines and needs the
// network, timers and the player worker.
import source from "../src/vendor/vaft.user.js" with { type: "text" };
import stitchedAd from "./fixtures/twitch-stitched-ad.m3u8" with { type: "text" };
import midrollCue from "./fixtures/twitch-midroll-cue.m3u8" with { type: "text" };
import mafAd from "./fixtures/twitch-maf-ad.m3u8" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l || "assertion failed"); }

function slice(startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert(start !== -1 && end > start, "vendor slice " + startMarker + " .. " + endMarker);
  return source.slice(start, end);
}

// declareOptions(scope) gives the worker globals (AdSignifiers, AdSegmentCache,
// ...). The playlist functions run with those globals as parameters.
const DECLARE = slice("function declareOptions(scope)", "    // Drops streams the player has left");
const PLAYLIST = slice("    function hasAdTags(", "    // Spoof ad completion") +
  slice("    function getMatchedAdSignifiers(", "    // AlignBackupSequence helpers");
const GLOBALS = [
  "AdSignifiers", "KnownNonAdSignifiers", "AdSegmentURLPatterns", "TwitchAdUrlRewriteRegex", "UriAttributeRegex",
  "AdSegmentCache", "AllSegmentsAreAdSegments", "RecoverySegmentsMaxAgeMs",
];

function worker() {
  const scope = {};
  new Function(DECLARE + "\nreturn declareOptions;")()(scope);
  for (const g of GLOBALS) assert(g in scope, "declareOptions no longer sets " + g);
  // The vendored code writes "[AD DEBUG]" lines; the test keeps them out of the output.
  const quiet = { log() {}, warn() {}, error() {} };
  const make = new Function(...GLOBALS, "console", PLAYLIST + "\nreturn { stripAdSegments, hasAdTags, getMatchedAdSignifiers };");
  const fns = make(...GLOBALS.map((g) => scope[g]), quiet);
  return { scope, ...fns };
}
const streamInfo = () => ({ NumStrippedAdSegments: 0, IsStrippingAdSegments: false });
const segments = (m3u8, live) => {
  const lines = m3u8.replace(/\r/g, "").split("\n");
  const out = [];
  // By host, not by the ",live" tag the vendor code reads: the redacted
  // fixtures put ad segments on ads.example and stream segments on video.example.
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].startsWith("#EXTINF") && lines[i + 1].startsWith(live ? "https://video.example/" : "https://ads.example/")) out.push(lines[i + 1]);
  }
  return out;
};

function checkStrip(m3u8, label) {
  const w = worker();
  assert(w.scope.AdSignifiers[0] === "stitched-ad", "first ad signifier from the vendor text");
  assert(w.hasAdTags(m3u8), label + ": the playlist has an ad tag");
  const info = streamInfo();
  const out = w.stripAdSegments(m3u8, false, info);
  const ads = segments(m3u8, false);
  const live = segments(m3u8, true);
  assert(ads.length === 2 && live.length === 2, label + ": fixture has 2 ad and 2 live segments");
  // An ad segment URL in AdSegmentCache is answered with a blank video by the
  // worker fetch hook (hookWorkerFetch), so the player never shows it.
  for (const url of ads) assert(w.scope.AdSegmentCache.has(url), label + ": ad segment is not stripped: " + url);
  for (const url of live) assert(!w.scope.AdSegmentCache.has(url), label + ": live segment was stripped: " + url);
  assert(info.NumStrippedAdSegments === 2 && info.IsStrippingAdSegments === true, label + ": stream info counts 2 stripped segments");
  for (const url of live) assert(out.includes(url), label + ": live segment kept in the playlist");
  // The live segments are kept for the case that a later poll has ads only.
  assert(info.RecoverySegments.length === 2 && info.RecoverySegments.every((s) => live.includes(s.url)), label + ": live segments cached for recovery");
  return { w, info, out };
}

Deno.test("stripAdSegments: stitched-ad fixture, the 2 ad segments are stripped and the 2 live ones kept", () => {
  checkStrip(stitchedAd, "stitched-ad");
});

Deno.test("stripAdSegments: midroll cue fixture, the 2 ad segments are stripped and the 2 live ones kept", () => {
  const { w } = checkStrip(midrollCue, "midroll");
  assert(w.getMatchedAdSignifiers(midrollCue).includes("EXT-X-CUE-OUT"), "the cue-out tag is an ad signifier");
});

Deno.test("stripAdSegments: prefetch lines are cleared while ads are stripped, and the ad tracking URLs are replaced", () => {
  const w = worker();
  const info = streamInfo();
  const m3u8 = stitchedAd.replace("#EXTM3U\n", '#EXTM3U\n#EXT-X-DATERANGE:ID="x",X-TV-TWITCH-AD-URL="https://ads.example/click",X-TV-TWITCH-AD-CLICK-TRACKING-URL="https://ads.example/track"\n') +
    "#EXT-X-TWITCH-PREFETCH:https://video.example/redacted/prefetch-1.ts\n";
  const out = w.stripAdSegments(m3u8, false, info);
  assert(!out.includes("#EXT-X-TWITCH-PREFETCH:"), "prefetch cleared during ads");
  // video-swap-new 1.55 left these two addresses in the playlist. vaft stores
  // the changed line, so the player overlay gets twitch.tv in their place.
  assert(!out.includes("ads.example/click") && !out.includes("ads.example/track"), "tracking URLs are gone");
  assert(out.includes('X-TV-TWITCH-AD-URL="https://twitch.tv"') && out.includes('X-TV-TWITCH-AD-CLICK-TRACKING-URL="https://twitch.tv"'), "tracking URLs point at twitch.tv");
});

Deno.test("stripAdSegments: a playlist with ads only, both ad segments are stripped and the all-stripped poll is counted", () => {
  const w = worker();
  const info = streamInfo();
  const adsOnly = stitchedAd.split("\n").filter((l, i, all) => !(l.startsWith("#EXTINF") && l.includes(",live")) && !(i > 0 && all[i - 1].startsWith("#EXTINF") && all[i - 1].includes(",live"))).join("\n");
  assert(segments(adsOnly, true).length === 0 && segments(adsOnly, false).length === 2, "fixture cut to ads only");
  w.stripAdSegments(adsOnly, false, info);
  for (const url of segments(adsOnly, false)) assert(w.scope.AdSegmentCache.has(url), "ad segment stripped: " + url);
  assert(info.ConsecutiveAllStrippedPolls === 1 && typeof info.FreezeStartedAt === "number", "the all-stripped poll is counted");
});

Deno.test("stripAdSegments: the all-live maf fixture strips no segment", () => {
  const w = worker();
  const info = streamInfo();
  const out = w.stripAdSegments(mafAd, false, info);
  for (const url of segments(mafAd, true)) assert(!w.scope.AdSegmentCache.has(url) && out.includes(url), "live segment kept: " + url);
  assert(info.NumStrippedAdSegments === 0, "no stripped segment is counted");
});
