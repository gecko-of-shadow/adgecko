// The first 250 ms of the uBO Spotify bundle, before the spotifyAds flag is
// known (research 2026-12-06, commit bd0c24c). One scenario per process, as
// argv[0]: "on" / "off" (the flag arrives over the private port 20 ms after
// load), "none" (no port: fail-open after 250 ms). Prints what a page fetch
// started at load and the page's own https check saw. Same shim and made-up
// replies as test/fixtures/ubo-spotify-run.mjs; used by
// test/ubo-spotify-prelude.test.js.
import "./memory-storage.mjs";
globalThis.window = globalThis;
globalThis.self = globalThis;
globalThis.document = {
  readyState: "loading", currentScript: null,
  addEventListener() {}, removeEventListener() {},
  querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
  createElement: () => ({ style: {} }), documentElement: {}, head: null,
};
const natives = { fetch: null, test: RegExp.prototype.test };
const STATE = "https://spclient.example.invalid/track-playback/v1/devices/d1/state";
const AD_FILE = "https://spclient.example.invalid/storage-resolve/files/audio/interactive/adfile1?version=10000000&product=0&platform=39&alt=json";
const MUSIC_FILE = "https://spclient.example.invalid/storage-resolve/v2/files/audio/interactive/11/musicfile1?version=10000000&product=9&platform=39&alt=json";
const OTHER = "https://spclient.example.invalid/metadata/4/track/t1";
const serve = () => ({
  [STATE]: {
    state_machine: {
      tracks: [
        { metadata: { uri: "spotify:track:t1", name: "Song" }, manifest: { file_ids_mp4: [{ file_id: "musicfile1", bitrate: 128000 }] } },
        { metadata: { uri: "spotify:ad:a1", name: "Advert" }, manifest: { file_urls_mp3: [{ file_id: null, file_url: "https://ads.example.invalid/a1.mp3", bitrate: 160000 }] } },
      ],
    },
    updated_state_ref: { state_index: 0 },
  },
  [AD_FILE]: { cdnurl: ["https://audio.example.invalid/ad-1", "https://audio.example.invalid/ad-2"], result: "CDN", fileid: "adfile1" },
  [MUSIC_FILE]: { cdnurl: ["https://audio.example.invalid/music-1"], result: "CDN", fileid: "musicfile1" },
  [OTHER]: { cdnurl: ["https://audio.example.invalid/other"], name: "Song" },
});
let fetchCalls = 0;
globalThis.fetch = async (input) => {
  fetchCalls++;
  const url = typeof input === "string" ? input : input.url;
  return new Response(JSON.stringify(serve()[url] || {}), { status: 200, headers: { "content-type": "application/json" } });
};
natives.fetch = globalThis.fetch;
const mode = Deno.args[0];
const src = await Deno.readTextFile(new URL("../../src/vendor/ubo-spotify.js", import.meta.url));
const t0 = performance.now();
(0, eval)(src);
const httpsCheck = () => /^https:\/\//.test("data:video/mp4;base64,AAAA");
const out = { mode };
// Sync hooks pass through while the flag is unknown.
out.checkAtLoad = httpsCheck();
// A fetch started at load waits for the flag.
let settledAt = -1;
const early = fetch(STATE).then(async (r) => { settledAt = performance.now() - t0; return r.json(); });
out.fetchIsPromise = early instanceof Promise;
if (mode === "on" || mode === "off") {
  await new Promise((r) => setTimeout(r, 20));
  out.checkBeforeFlag = httpsCheck();
  const channel = new MessageChannel();
  globalThis.dispatchEvent(new MessageEvent("gk-p1", { ports: [channel.port1] }));
  channel.port2.postMessage({ f: { spotifyAds: mode === "on" } });
}
const state = await early;
out.settledAt = Math.round(settledAt);
out.earlyAdUrl = state.state_machine.tracks[1].manifest.file_urls_mp3[0].file_url;
out.checkAfterFlag = httpsCheck();
// The 250 ms fail-open must not overrule a flag that already came.
await new Promise((r) => setTimeout(r, 300));
out.lateAdUrl = (await (await fetch(STATE)).json()).state_machine.tracks[1].manifest.file_urls_mp3[0].file_url;
out.checkLate = httpsCheck();
out.fetchCalls = fetchCalls;
console.log(JSON.stringify(out));
Deno.exit(0);
