// Runs the generated uBO Spotify bundle (src/vendor/ubo-spotify.js) under a
// minimal open.spotify.com shim and prints what the ported filters did to
// made-up player replies. Used by test/ubo-spotify.test.js. The replies are
// invented from the shape the uAssets filters name; no real Spotify data.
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
let asked = 0;
globalThis.addEventListener("gk-r1", () => { asked++; });

const src = await Deno.readTextFile(new URL("../../src/vendor/ubo-spotify.js", import.meta.url));
(0, eval)(src);
(0, eval)(src); // a second injection must not stack a second set of proxies

const get = async (url) => (await fetch(url)).json();
const snapshot = async () => {
  const state = await get(STATE);
  const [song, ad] = state.state_machine.tracks;
  const adFile = await get(AD_FILE);
  const res = await fetch(AD_FILE);
  return {
    song,
    adUrl: ad.manifest.file_urls_mp3[0].file_url,
    adFileId: ad.manifest.file_urls_mp3[0].file_id,
    adName: ad.metadata.name,
    stateRest: state.updated_state_ref,
    adCdn: adFile.cdnurl,
    adFileRest: [adFile.result, adFile.fileid],
    music: await get(MUSIC_FILE),
    other: await get(OTHER),
    status: [res.status, res.ok],
    // Spotify's own "is this an https address" checks:
    clipPassesHttpsCheck: /^https:\/\//.test("data:video/mp4;base64,AAAA"),
    otherDataFailsHttpsCheck: /^https:\/\//.test("data:audio/mpeg;base64,AAAA"),
    httpsStillPasses: /^https:\/\//.test("https://audio.example.invalid/x"),
    plainRegexWorks: /^a+$/.test("aaa") && !/^a+$/.test("ab"),
  };
};
const tick = () => new Promise((r) => setTimeout(r, 20));

const out = { asked };
out.marker = globalThis[Symbol.for("gk.us")] === true;
out.globalsTouched = Object.entries({ fetch: globalThis.fetch, test: RegExp.prototype.test }).filter(([k, v]) => v !== natives[k]).map(([k]) => k);
out.toStringNative = /\[native code\]/.test(Function.prototype.toString.call(RegExp.prototype.test));
out.on = await snapshot();

// The flag channel, as src/settings/flags.js runs it: one private port.
const channel = new MessageChannel();
globalThis.dispatchEvent(new MessageEvent("gk-p1", { ports: [channel.port1] }));
// A forged window message must not switch anything.
globalThis.dispatchEvent(new MessageEvent("message", { data: { f: { spotifyAds: false } } }));
await tick();
out.afterForgedMessage = (await snapshot()).adUrl.startsWith("data:");
channel.port2.postMessage({ f: { spotifyAds: false } });
await tick();
out.off = await snapshot();
channel.port2.postMessage({ f: { kick: false } }); // a message without this flag changes nothing
await tick();
out.stillOff = !(await snapshot()).adUrl.startsWith("data:");
channel.port2.postMessage({ f: { spotifyAds: true } });
await tick();
out.onAgain = await snapshot();
channel.port2.close();
out.fetchCalls = fetchCalls;
console.log(JSON.stringify(out));
Deno.exit(0);
