// Quick win 7 (research 2026-12-06): the Spotify drift alarm names a missing
// marker, finds them all in a file that has them, and picks only the
// web-player bundles from the page. The live fetch is not run here.
import { MARKERS, checkMarkers, bundleUrls } from "../scripts/lib/spotify-markers.mjs";
function assert(c, l) { if (!c) throw new Error(l); }
const ALL = MARKERS.map((m) => m.text).join(" ");

Deno.test("spotify drift: all markers present gives nothing missing, in one file or spread over two", () => {
  assert(checkMarkers([ALL]).missing.length === 0, "one file");
  const half = Math.ceil(MARKERS.length / 2);
  const a = MARKERS.slice(0, half).map((m) => m.text).join(" "), b = MARKERS.slice(half).map((m) => m.text).join(" ");
  assert(checkMarkers([a, b]).missing.length === 0, "two files");
});

Deno.test("spotify drift: a removed marker is reported by name; an empty bundle misses all", () => {
  const without = ALL.replace("ad-countdown-timer", "ad-timer");
  const { missing } = checkMarkers([without]);
  assert(missing.length === 1 && missing[0].id === "ad-countdown", "only the countdown: " + missing.map((m) => m.id));
  assert(checkMarkers([""]).missing.length === MARKERS.length, "empty");
  const lookalike = ALL.replace('"ad-link"', '"download-link"');
  assert(checkMarkers([lookalike]).missing.map((m) => m.id).join() === "ad-link", "download-link is not ad-link");
});

Deno.test("spotify drift: only web-player bundles are taken from the page, relative ones resolved", () => {
  const html = `<script src="https://www.google.com/recaptcha/enterprise.js?render=x"></script>
<script defer="" src="https://open.spotifycdn.com/cdn/js/gtm.96d60fd6.js"></script>
<script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.f0cf2538.js"></script>
<script src="/cdn/build/web-player/vendor~web-player.ecf94d8a.js"></script>
<script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.f0cf2538.js"></script>`;
  const u = bundleUrls(html);
  assert(u.length === 2, "two bundles, deduplicated: " + u);
  assert(u[1] === "https://open.spotify.com/cdn/build/web-player/vendor~web-player.ecf94d8a.js", "relative resolved: " + u[1]);
});
