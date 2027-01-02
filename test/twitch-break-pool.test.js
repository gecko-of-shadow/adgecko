// The break pool of src/twitch-vendor-prelude.js.
//
// Measured on 2026-12-08 with raw playlist requests in about 15 real ad breaks
// (docs/twitch-ad-breaks-2026-12.md): Twitch switches a break on for the whole
// channel. A stream session that is already playing gets an ad pod, and a
// session that is opened during the break gets its own pod. But a session that
// was opened and read BEFORE the break, and then left alone, answers its first
// read during the break with a clean, current playlist. That read starts its
// pod: the next read has ads. So a pool of prepared sessions, each read one
// time in the break, covers a break with the real live stream. On a channel
// with prerolls a new session starts with its own ad; after that ad it is
// clean, and from then on it is such a prepared session.
//
// Measured on 2026-12-21, for a first visit (no session prepared yet): Twitch's
// own recording of the running stream had no ad on 29 of 41 channels whose new
// sessions started with one. 10 had no recording, 2 only one for subscribers
// (status 403). The recording and the live playlist count the same seconds of
// the stream, and the recording ends 4 to 13 s behind the live one. Twitch's ad is
// 30.235 s long and a live segment 2 s: after the ad the live playlist tells each
// time 0.235 s too late (`odd` below).
//
// The class `Twitch` below is a model of exactly these rules. The tests run
// the worker part of the prelude against the model, with a player that asks
// for its playlist each 2 s, as Twitch's player does.
import prelude from "../src/twitch-vendor-prelude.js" with { type: "text" };
import vendor from "../src/vendor/vaft.user.js" with { type: "text" };
import { setImmediate } from "node:timers";

function assert(c, l) { if (!c) throw new Error(l || "assertion failed"); }

const GQL = "https://gql.twitch.tv/gql";
const USHER = "https://usher.ttvnw.net/api/v2/channel/hls/";
const WEAVER = "https://video-weaver.example-pop.hls.live-video.net/v1/playlist/";
const EDGE = "https://video-edge-o2q4s6.pop01.abs.hls.ttvnw.net/v1/segment/";
const VOD = "https://usher.ttvnw.net/vod/";
const RECORDING = "https://vod-secure.example.net/recording/";
const T0 = Date.UTC(2026, 11, 8, 4, 0, 0);
const UPTIME = 3600;        // seconds the stream runs at T0
const MARKS = /stitched-ad|twitch-stitched|EXT-X-CUE-OUT|,Amazon/;

function storage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, removeItem: (k) => { map.delete(k); } };
}

// ---- the page: a window with Worker, Blob, URL and a synchronous XMLHttpRequest ----
function page({ ls = storage(), blobs = {}, extra = {} } = {}) {
  const created = [];
  class NativeWorker { constructor(url, options) { this.url = url; this.options = options; created.push(this); } }
  class Blob { constructor(parts, options) { this.text = parts.join(""); this.type = options && options.type; } }
  const made = new Map();
  const revoked = [];
  const later = [];
  const URLx = { createObjectURL(b) { const u = "blob:https://www.twitch.tv/gk-" + (made.size + 1); made.set(u, b); return u; }, revokeObjectURL(u) { revoked.push(u); } };
  // As in the browser: status and responseText are getters of the prototype.
  class XMLHttpRequest {
    open(method, url, isAsync) { this.method = method; this.url = url; this.isAsync = isAsync; }
    overrideMimeType() {}
    send() { if (!(this.url in blobs)) throw new Error("NetworkError"); this._status = 200; this._text = blobs[this.url]; }
    get status() { return this._status || 0; }
    get responseText() { return this._text || ""; }
  }
  const win = { Worker: NativeWorker, Blob, URL: URLx, XMLHttpRequest, setTimeout: (fn, ms) => { later.push({ fn, ms }); return later.length; }, ...extra };
  win.top = win;
  new Function("localStorage", "window", prelude)(ls, win);
  return { win, NativeWorker, created, made, ls, revoked, later };
}

const PLAYER_BLOB = "blob:https://www.twitch.tv/11111111-2222-3333-4444-555555555555";
const VENDOR_WORKER_TEXT = "/* vendored worker code */ function hookWorkerFetch() {}\n/* Twitch worker code */";

// The worker part, cut out of the blob the prelude builds for the player's worker.
function workerPart() {
  const p = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT } });
  new p.win.Worker(PLAYER_BLOB, { name: "x" });
  const text = p.made.get(p.created[0].url).text;
  const at = text.indexOf(VENDOR_WORKER_TEXT);
  assert(at > 0, "the vendored worker text follows our part");
  return text.slice(0, at);
}

// ---- a model of Twitch, with the rules measured in real breaks ----
class Twitch {
  constructor(o = {}) {
    this.o = { channel: "streamer", pod: 180, window: 180, oneShot: true, poolOffset: 0, keys: ["1080p60", "720p60", "audio_only"], ...o };
    this.now = T0;
    this.sessions = new Map();
    this.requests = [];
    this.tokens = 0;
    this.breakAt = null;
    this.down = new Set();
    this.silent = new Set();
  }
  startBreak() { this.breakAt = this.now; }
  inWindow(t = this.now) { return this.breakAt != null && t >= this.breakAt && t < this.breakAt + this.o.window * 1000; }
  // The ad pods of a session. `more`: [pause, length] of pods that follow the first one
  // of a break. `told`: the length that Twitch tells for a break, when it is not the real one.
  podsOf(s) {
    if (!s.pod) return [];
    const pods = [s.pod];
    if (s.second) pods.push(s.second);
    if (s.roll === "MIDROLL") for (const [pause, length] of this.o.more || []) pods.push([pods.at(-1)[1] + pause * 1000, pods.at(-1)[1] + (pause + length) * 1000]);
    return pods;
  }

  fetch(input, init) {
    const url = typeof input === "string" ? input : input.url;
    const row = { t: this.now, url, init, kind: "other" };
    this.requests.push(row);
    // An address that never answers: only the caller's own time limit ends the request.
    for (const d of this.silent) if (url.startsWith(d)) return new Promise((_, no) => init && init.signal && init.signal.addEventListener("abort", () => no(init.signal.reason)));
    for (const d of this.down) if (url.startsWith(d)) return Promise.reject(new TypeError("Failed to fetch"));
    if (url === GQL) {
      row.kind = "token";
      const body = JSON.parse(init.body);
      row.body = body;
      // A question that is no token request: about the recording of the running stream.
      if (body.operationName !== "PlaybackAccessToken") {
        if (body.variables && body.variables.logins) {
          row.kind = "channels";
          const about = (login) => ({ live: true, recording: false, restricted: false, ...(this.o.channels || {})[login] });
          return Promise.resolve(Response.json({ data: { users: body.variables.logins.map((login) => {
            const c = about(login);
            return c.missing ? null : { login, stream: c.live ? { archiveVideo: c.recording ? { id: c.restricted ? "2400000003" : "2400000002" } : null } : null };
          }) } }));
        }
        // The tokens of recordings: only they tell which one is for subscribers.
        if (body.query.includes("videoPlaybackAccessToken")) {
          row.kind = "recording tokens";
          return Promise.resolve(Response.json({ data: Object.fromEntries([...body.query.matchAll(/(v\d+):videoPlaybackAccessToken\(id:"(\d+)"/g)].map((m) => [m[1], { value: JSON.stringify({ chansub: { restricted_bitrates: m[2] === "2400000003" ? ["chunked", "720p60", "audio_only"] : [] } }) }])) }));
        }
        row.kind = "recording id";
        return Promise.resolve(Response.json({ data: { user: { stream: { archiveVideo: this.o.recording ? { id: "2400000001" } : null } } } }));
      }
      if (body.variables.isVod) {
        row.kind = "recording token";
        return Promise.resolve(Response.json({ data: { videoPlaybackAccessToken: { value: JSON.stringify({ vod_id: body.variables.vodID }), signature: "vodsig" } } }));
      }
      return Promise.resolve(Response.json({ data: { streamPlaybackAccessToken: { value: JSON.stringify({ channel: body.variables.login, n: ++this.tokens, viewer: !!(init.headers && init.headers.Authorization) }), signature: "sig" + this.tokens } } }));
    }
    if (url.startsWith(USHER)) {
      row.kind = "master";
      const u = new URL(url);
      const token = JSON.parse(u.searchParams.get("token"));
      const refused = ((this.o.channels || {})[token.channel] || {}).status;
      if (refused) return Promise.resolve(new Response("[]", { status: refused }));
      const id = "s" + (this.sessions.size + 1);
      // fast_bread=true asks for low latency: then the playlist hints at the next two segments.
      const s = { id, token, born: this.now, reads: 0, pod: null, main: !!token.viewer, offset: token.viewer ? 0 : this.o.poolOffset, fast: u.searchParams.get("fast_bread") === "true" };
      this.sessions.set(id, s);
      row.session = s;
      let text = "#EXTM3U\n#EXT-X-TWITCH-INFO:NODE=\"x\"\n";
      // The master playlist as Twitch sends it since the v2 API: the rendition is named by
      // STABLE-VARIANT-ID, and one name can come two times with two codecs. `old: true` gives
      // the form of the v1 API (VIDEO="chunked").
      for (const k of this.o.keys) {
        const [name, codec = "avc1.4D401F"] = k.split("~");
        const size = name === "1080p60" ? "1920x1080" : name === "720p60" ? "1280x720" : name === "160p30" ? "284x160" : "";
        if (this.o.old) {
          text += '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="' + name + '",NAME="' + name + '",AUTOSELECT=YES,DEFAULT=YES\n';
          text += '#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=' + (size || "0x0") + ',CODECS="' + codec + ',mp4a.40.2",VIDEO="' + name + '",FRAME-RATE=60.000\n';
        } else {
          text += "#EXT-X-STREAM-INF:BANDWIDTH=1000," + (size ? "RESOLUTION=" + size + "," : "") + 'CODECS="' + (size ? codec + "," : "") + 'mp4a.40.2"' + (size ? ",FRAME-RATE=60.000" : "") + ',STABLE-VARIANT-ID="' + name + '",IVS-NAME="' + name + '",IVS-VARIANT-SOURCE="transcode"\n';
        }
        text += WEAVER + id + "_" + k + ".m3u8\n";
      }
      return Promise.resolve(new Response(text, { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } }));
    }
    if (url.startsWith(VOD)) {
      row.kind = "recording master";
      if (this.o.recording === "subscribers") return Promise.resolve(new Response("[]", { status: 403 }));
      let text = "#EXTM3U\n";
      for (const [name, size] of this.o.recordingSizes || [["chunked", "1920x1080"], ["720p60", "1280x720"]]) {
        text += '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="' + name + '",NAME="' + name + '",AUTOSELECT=YES,DEFAULT=YES\n';
        text += '#EXT-X-STREAM-INF:BANDWIDTH=1000,CODECS="avc1.4D401F,mp4a.40.2",RESOLUTION=' + size + ',VIDEO="' + name + '",FRAME-RATE=60.000\n';
        text += RECORDING + size + "/index-dvr.m3u8\n";
      }
      return Promise.resolve(new Response(text, { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } }));
    }
    if (url.startsWith(RECORDING)) {
      row.kind = "recording";
      return Promise.resolve(new Response(this.recorded(), { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } }));
    }
    if (url.startsWith(WEAVER)) {
      row.kind = "playlist";
      const [id, key] = url.slice(WEAVER.length).replace(/\.m3u8$/, "").split("_");
      const s = this.sessions.get(id);
      if (!s) return Promise.resolve(new Response("gone", { status: 404 }));
      row.session = s;
      row.key = key;
      const t = this.now;
      // A channel with prerolls: each new session starts with its own ad.
      // `viewerOnly` (measured 2026-12-22): only the page's own player gets the start ad.
      if (this.o.preroll && s.reads === 0 && !(this.o.viewerOnly && !s.token.viewer) && !((this.o.channels || {})[s.token.channel] || {}).free) { s.pod = [t, t + this.o.preroll * 1000]; s.roll = "PREROLL"; s.live = t + this.o.preroll * 1000; }
      if (this.inWindow(t) && !s.pod && s.windowOf !== this.breakAt) {
        s.windowOf = this.breakAt;
        s.roll = "MIDROLL";
        if (s.reads >= 1 && s.lastRead > this.breakAt - 10000) s.pod = [this.breakAt, this.breakAt + this.o.pod * 1000]; // it was playing
        else if (s.reads >= 1 && this.o.oneShot) s.pod = [t + 1, t + this.o.pod * 1000];                               // prepared and left alone: this read is clean
        else s.pod = [t, t + this.o.pod * 1000];                                                                       // new in the break
      }
      // `through: "at once"`: the ads of the break also reach a session that still lists its first ad.
      if (this.o.through === "at once" && s.pod && !s.second && this.inWindow(t) && t >= s.pod[1] && s.windowOf !== this.breakAt) {
        s.windowOf = this.breakAt;
        s.second = [s.lastRead > this.breakAt - 10000 ? this.breakAt : t + 1, this.breakAt + this.o.pod * 1000];
      }
      if (s.pod && t >= this.podsOf(s).at(-1)[1] + 30000) {
        s.passed = (s.passed || 0) + this.podsOf(s).reduce((sum, q) => sum + Math.ceil((q[1] - q[0]) / 30000), 0);
        s.second = null;
        s.pod = null;
        // `through`: a break began while the last ad was listed, no clean playlist in between.
        if (this.o.through && this.inWindow(t) && s.windowOf !== this.breakAt) {
          s.windowOf = this.breakAt;
          s.roll = "MIDROLL";
          // Left alone since then: clean once (measured 2026-12-22, 6 of 6 sessions).
          s.pod = [s.lastRead > this.breakAt - 10000 ? this.breakAt : t + 1, this.breakAt + this.o.pod * 1000];
        }
      }
      s.reads++;
      s.lastRead = t;
      row.reads = s.reads;
      let text = this.playlist(s, key, t);
      // `ended`: sessions that Twitch has closed, with the mark for the end of a stream.
      if (this.ended && this.ended(s)) text += "#EXT-X-ENDLIST\n";
      row.ads = MARKS.test(text);
      return Promise.resolve(new Response(text, { status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" } }));
    }
    return Promise.resolve(new Response("ok", { status: 200 }));
  }
  // The recording: from the start of the stream, segments of 10 s, the last one complete.
  recorded() {
    // `recordingEnds`: it gets nothing new after this time.
    const whole = Math.floor((UPTIME + (Math.min(this.now, T0 + (this.o.recordingEnds ?? Infinity) * 1000) - T0) / 1000 + 2 - 4 - (this.o.recordingLate || 0)) / 10);
    const mp4 = this.o.recordingFormat === "fmp4";
    let out = "#EXTM3U\n#EXT-X-VERSION:" + (mp4 ? 6 : 3) + "\n#EXT-X-TARGETDURATION:10\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-TWITCH-ELAPSED-SECS:0.000\n#EXT-X-TWITCH-TOTAL-SECS:" + whole * 10 + ".000\n";
    if (mp4) out += '#EXT-X-MAP:URI="init-0.mp4"\n';
    for (let i = 0; i < whole; i++) out += "#EXTINF:10.000,\n" + i + (mp4 ? ".mp4" : ".ts") + "\n";
    return out;
  }
  // 15 segments of 2 s up to the live edge. Segment i covers T0 + 2 s * i.
  playlist(s, key, t) {
    const edge = Math.floor((t - T0) / 2000) + 5000;
    // `fresh` (measured 2026-12-22): a session that starts with an ad counts from 0 and lists
    // nothing older than its start; TOTAL-SECS counts the two hinted segments too.
    const start = this.o.fresh && s.live ? Math.floor((s.born - T0) / 2000) + 5000 : null;
    const first = start === null ? edge - 14 : Math.max(start, edge - 14);
    const count = start === null ? s.offset : s.offset - start;
    const hinted = this.o.fresh && this.o.prefetch && s.fast ? 4 : 0;
    const adAt = (i) => { const at = T0 + (i - 5000) * 2000; return this.podsOf(s).some((q) => at >= q[0] && at < q[1]); };
    const late = (i) => (this.o.odd && s.live && T0 + (i - 5000) * 2000 >= s.live ? this.o.odd * (s.token.viewer ? 1 : this.o.podsBefore || 1) : 0);
    // `extra` (measured 2026-12-24, 14 of 14 breaks): an ad has more segments than the live
    // video of the same time. 30.235 s are 15 of 2 s and one of 0.235 s: one number more for
    // each ad, 9 more on a channel with live segments of 4.2 s. Only the session with the ad counts them.
    const extra = this.o.extra || 0;
    const endsAd = (i) => { const at = T0 + (i - 5000) * 2000; return this.podsOf(s).some((q) => at >= q[0] && at < q[1] && (at + 2000 >= q[1] || Math.floor((at - q[0]) / 30000) !== Math.floor((at + 2000 - q[0]) / 30000))); };
    let before = s.passed || 0;
    if (s.pod) for (let i = Math.floor((s.pod[0] - T0) / 2000) + 5000; i < first; i++) if (endsAd(i)) before++;
    let out = "#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:" + (first + count + before * extra) + "\n";
    // Measured 2026-12-22 (45 of 45 numbers in both sessions, 12 of 12 files compared the
    // same): this number is the segment's own, the same in every session. It stands before
    // the first live segment, also behind an ad.
    if (!adAt(first)) out += "#EXT-X-TWITCH-LIVE-SEQUENCE:" + first + "\n";
    out += "#EXT-X-TWITCH-ELAPSED-SECS:" + (UPTIME + (first - 5000) * 2 + late(first)).toFixed(3) + "\n#EXT-X-TWITCH-TOTAL-SECS:" + (UPTIME + (edge + 1 - 5000) * 2 + late(edge) + hinted).toFixed(3) + "\n";
    out += '#EXT-X-DATERANGE:ID="playlist-session-1",CLASS="twitch-session",START-DATE="' + new Date(t).toISOString() + '",END-ON-NEXT=YES\n';
    for (const q of this.podsOf(s).filter((x) => t >= x[0])) {
      const real = Math.round((q[1] - q[0]) / 1000);
      const ads = Math.ceil(real / 30);
      // `claim`: the playlist tells a shorter pod than Twitch then plays.
      const length = (s.roll === "PREROLL" ? this.o.claim : this.o.told) || real;
      for (let a = 0; a < ads; a++) {
        const start = q[0] + a * 30000;
        if (start + 30000 < T0 + (first - 5000) * 2000 || start > t) continue;
        out += '#EXT-X-DATERANGE:ID="stitched-ad-' + Math.floor(start / 1000) + '-3023500",CLASS="twitch-stitched-ad",START-DATE="' + new Date(start).toISOString() + '",DURATION=' + (30 + (this.o.odd || 0)).toFixed(3) + ',X-TV-TWITCH-AD-POD-LENGTH="' + ads + '",X-TV-TWITCH-AD-POD-POSITION="' + a + '",X-TV-TWITCH-AD-POD-FILLED-DURATION="' + length + '",X-TV-TWITCH-AD-ROLL-TYPE="' + (s.roll || "MIDROLL") + '"\n';
      }
    }
    out += '#EXT-X-MAP:URI="' + EDGE + s.id + "_" + key + '_init.mp4"\n';
    for (let i = first; i <= edge; i++) {
      if (i > first && !adAt(i) && adAt(i - 1)) out += "#EXT-X-DISCONTINUITY\n#EXT-X-TWITCH-LIVE-SEQUENCE:" + i + "\n";
      // `clock`: the wall clock of the player's session against the others (measured: up to 2 s).
      out += "#EXT-X-PROGRAM-DATE-TIME:" + new Date(T0 + (i - 5000) * 2000 + late(i) * 1000 + (s.token.viewer ? this.o.clock || 0 : 0)).toISOString() + "\n";
      out += adAt(i) ? "#EXTINF:2.000,Amazon|4033124785\n" + EDGE + s.id + "_ad_" + i + ".mp4\n" : "#EXTINF:2.000,live\n" + EDGE + s.id + "_" + key + "_" + i + ".mp4\n";
      if (extra && endsAd(i)) for (let e = 0; e < extra; e++) out += "#EXT-X-PROGRAM-DATE-TIME:" + new Date(T0 + (i - 4999) * 2000 + late(i) * 1000).toISOString() + "\n#EXTINF:" + (0.235 / extra).toFixed(3) + ",Amazon|4033124785\n" + EDGE + s.id + "_ad_" + i + "_" + e + ".mp4\n";
    }
    // Hints at the next two segments (low latency). A segment file is the same for every
    // session (only the session's playlist gets ad segments), so a hint in a clean playlist
    // points at the live segment, also when this read starts the session's pod.
    if (this.o.prefetch && s.fast) {
      const running = this.podsOf(s).some((q) => q[0] <= t && t < q[1]);
      for (const i of [edge + 1, edge + 2]) out += "#EXT-X-TWITCH-PREFETCH:" + EDGE + s.id + (running && adAt(i) ? "_ad_" + i : "_" + key + "_" + i) + ".mp4\n";
    }
    return out;
  }
}

// ---- the worker: our part runs first, then the page's player asks through fetch ----
function worker(twitch, part = workerPart(), Channel) {
  const logs = [];
  const told = [];
  class BroadcastChannel { constructor(name) { this.name = name; } postMessage(data) { told.push({ name: this.name, data, t: twitch.now }); } }
  const self = {
    fetch(input, init) { return twitch.fetch(input, init); },
    Date: { now: () => twitch.now },
    console: { log: (...a) => logs.push(a.join(" ")) },
    BroadcastChannel: Channel || BroadcastChannel,
  };
  const native = self.fetch;
  new Function("self", part)(self);
  return { self, native, logs, told };
}

const flush = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); }; // not setTimeout: 15 ms each on Windows

// The player: master with the viewer's token, then one playlist request each 2 s.
async function player(twitch, w, { key = "1080p60", token: more = {} } = {}) {
  const token = JSON.stringify({ channel: twitch.o.channel, n: 0, viewer: true, ...more });
  const masterUrl = USHER + twitch.o.channel + ".m3u8?acmb=e30%3D&allow_source=true&allow_audio_only=true&cdm=wv&fast_bread=true&p=3141592&play_session_id=abcdef0123456789&player_backend=mediaplayer&playlist_include_framerate=true&reassignments_supported=true&sig=viewersig&supported_codecs=av1,h265,h264&transcode_mode=cbr_v1&token=" + encodeURIComponent(token);
  const master = await (await w.self.fetch(masterUrl)).text();
  const lines = master.split("\n");
  const urls = {};
  for (let i = 0; i < lines.length; i++) if (lines[i].startsWith("#EXT-X-STREAM-INF")) urls[lines[i + 1].slice(lines[i + 1].indexOf("_") + 1, -5)] = lines[i + 1];
  const p = { masterUrl, urls, key, opened: twitch.now, texts: [], seen: new Map(), lastNew: twitch.now, longestWait: 0, problems: [], last: -1, hints: [] };
  p.poll = async (seconds = 2) => {
    for (let s = 0; s < seconds; s += 2) {
      twitch.now += 2000;
      let fresh = 0;
      // A low-latency player fetches the hinted segments as soon as they exist (measured
      // 2026-12-22: through the worker's `fetch`, before it asks for the next playlist).
      for (const h of p.hints) {
        if (h.seq === p.last + 1 && twitch.now >= h.at) { w.self.fetch(h.url); p.seen.set(h.seq, { title: h.url.includes("_ad_") ? "Amazon" : "live", url: h.url, length: 2, at: twitch.now }); p.last = h.seq; fresh++; }
      }
      p.hints = [];
      const response = await w.self.fetch(p.urls[p.key]);
      const text = await response.text();
      p.status = response.status;
      p.texts.push(text);
      p.text = text;
      let seq = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)[1]);
      let title = "";
      let length = 0;
      let time = null;
      let cut = false;
      for (const l of text.split("\n")) {
        if (l.startsWith("#EXT-X-TWITCH-PREFETCH:")) {
          const n = seq + p.hints.length;
          p.hints.push({ seq: n, url: l.slice(23), at: T0 + (n - 5000) * 2000 });
          continue;
        }
        if (l.startsWith("#EXT-X-PROGRAM-DATE-TIME:")) time = Date.parse(l.slice(25));
        else if (l.trim() === "#EXT-X-DISCONTINUITY") cut = true;
        else if (l.startsWith("#EXTINF:")) { title = l.slice(l.indexOf(",") + 1); length = parseFloat(l.slice(8)); }
        else if (l && !l.startsWith("#")) {
          if (!p.seen.has(seq)) {
            if (p.last >= 0 && seq > p.last + 1) p.problems.push("gap before segment " + seq + " at +" + (twitch.now - T0) / 1000 + " s");
            if (seq > p.last) { p.seen.set(seq, { title, url: l, length, time, cut, at: twitch.now }); p.last = seq; fresh++; }
          }
          seq++;
          cut = false;
        }
      }
      if (fresh) { p.longestWait = Math.max(p.longestWait, twitch.now - p.lastNew); p.lastNew = twitch.now; }
      await flush();
    }
  };
  return p;
}

const adSegments = (p) => [...p.seen.values()].filter((s) => s.title.includes("Amazon") || s.url.includes("_ad_")).length;
// What the viewer sees: the seconds of the stream each segment shows, and the stops of the picture.
function watched(p) {
  const parts = [];
  let end = null;
  let stopped = 0;
  for (const s of p.seen.values()) {
    const rec = /\/recording\/(\d+x\d+)\/(\d+)\.(?:ts|mp4)$/.exec(s.url);
    const live = /_(\d+p\d+)_(\d+)\.mp4$/.exec(s.url);
    const from = rec ? Number(rec[2]) * 10 : live ? UPTIME + (Number(live[2]) - 5000) * 2 : null;
    parts.push({ from, to: from === null ? null : from + s.length, source: rec ? "recording" : live ? "live" : "ad", quality: (rec || live || [])[1], at: s.at });
    if (end !== null && s.at > end) { stopped += s.at - end; end = s.at; }
    end = (end === null ? s.at : end) + s.length * 1000;
  }
  // Seconds of the stream that are shown again (minus) or left out (plus) at each change.
  const jumps = parts.slice(1).map((x, i) => x.from - parts[i].to).filter((x) => x !== 0);
  return { parts, stopped, jumps };
}
// The same for a viewer at the live edge, who has only `hand` seconds of video at the start:
// the stops of the picture, and the holes in the segments' times that no mark announces.
function atTheEdge(p, hand = 6) {
  const stops = [];
  const holes = [];
  let end = null;
  let time = null;
  for (const s of p.seen.values()) {
    if (end === null || s.at === p.seen.values().next().value.at) end = s.at + hand * 1000;
    else {
      if (s.at > end) { stops.push([(end - T0) / 1000, (s.at - end) / 1000]); end = s.at; }
      end += s.length * 1000;
    }
    if (s.time != null && time != null && !s.cut && Math.abs(s.time - time) > 500) holes.push(((s.time - time) / 1000).toFixed(1) + " s before " + s.url.split("/").at(-1));
    time = (s.time ?? time) === null ? null : (s.time ?? time) + s.length * 1000;
  }
  return { stops, stopped: stops.reduce((sum, x) => sum + x[1], 0), holes };
}
const STARTS = { preroll: 30, odd: 0.235, fresh: true, prefetch: true };
const recordingRequests = (twitch, kind) => twitch.requests.filter((r) => r.kind === kind).length;
const poolSessions = (twitch) => [...twitch.sessions.values()].filter((s) => !s.token.viewer);

Deno.test("worker hook: the player's worker gets our part in front of the vendored code; other workers stay as they are", () => {
  const other = "blob:https://www.twitch.tv/99999999-0000-0000-0000-000000000000";
  const p = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT, [other]: "/* some other worker */" } });
  assert(p.win.Worker !== p.NativeWorker && Object.getPrototypeOf(p.win.Worker) === p.NativeWorker, "one class on top of the browser's Worker");
  const options = { name: "x" };
  const made = new p.win.Worker(PLAYER_BLOB, options);
  assert(made instanceof p.NativeWorker && made.options === options, "a real worker, with the caller's options");
  assert(made.url !== PLAYER_BLOB && made.url.startsWith("blob:"), "the player's worker starts from our blob");
  const blob = p.made.get(made.url);
  assert(blob.text.endsWith(VENDOR_WORKER_TEXT) && blob.text.length > VENDOR_WORKER_TEXT.length + 500, "our part comes first, the vendored text follows unchanged");
  assert(blob.type === "text/javascript", "a script blob");
  // A worker without the vendored code, a script URL and an unreadable URL: untouched.
  for (const url of [other, "https://static.twitchcdn.net/assets/worker.min.js", "blob:https://www.twitch.tv/unknown"]) {
    const w = new p.win.Worker(url);
    assert(w.url === url, "untouched: " + url);
  }
  assert(p.made.size === 1, "one blob made");
});

Deno.test("worker hook: the vendored script keeps our class under its own (its conflict check does not remove it)", () => {
  const p = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT } });
  const start = vendor.indexOf("    const workerStringConflicts = [");
  const end = vendor.indexOf("    // Replace window.Worker to intercept Twitch's video worker", start);
  assert(start !== -1 && end > start, "vendor slice for the Worker checks");
  const api = new Function("console", vendor.slice(start, end) + "\nreturn { getCleanWorker, isValidWorker, getWorkersForReinsert, workerStringConflicts };")({ log() {} });
  assert(api.workerStringConflicts.includes("twitch"), "the vendored conflict list");
  assert(api.isValidWorker(p.win.Worker), "our class has no conflict string");
  assert(api.getCleanWorker(p.win.Worker) === p.win.Worker, "our class stays the base of the vendored Worker class");
  assert(api.getWorkersForReinsert(p.win.Worker).length === 0, "nothing to reinsert");
  // The vendored class then calls super(itsBlobUrl, options): that is the call our class changes.
  assert(vendor.includes("const newWorker = class Worker extends cleanWorker {") && vendor.includes("const alreadyHooked = prefetchedWorkerJs.includes('hookWorkerFetch');"), "the vendored hook as tested");
});

Deno.test("worker hook: the page cannot switch the pool off; of the page's storage it reads only the kept sessions (audit 0.3.28 MEDIUM-02)", () => {
  const ls = storage({ "gk.twitch.breakPool": "off" });
  const reads = [];
  const get = ls.getItem;
  ls.getItem = (k) => { reads.push(k); return get(k); };
  const p = page({ ls, blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT } });
  assert(p.win.Worker !== p.NativeWorker, "the old page switch no longer turns the pool off");
  new p.win.Worker(PLAYER_BLOB);
  assert(p.made.get(p.created[0].url).text.includes("hookWorkerFetch"), "the worker gets the pool");
  // The one key read: the player's sessions of earlier pages (data, no switch), at the worker's start.
  assert(reads.length === 1 && reads[0] === "gk.twitch.warm", "keys read from the page's storage: " + reads.join());
  assert(ls.map.get("twitchAdSolutions_updateCheck") === "false", "the vendored update check stays off");
  assert(!/gk\.twitch\.breakPool/.test(prelude.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n")), "no page switch in the code");
});

Deno.test("worker hook: built-ins the page replaces after the start neither see the pool's text nor stop it (audit 0.3.28 MEDIUM-02)", () => {
  const p = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT } });
  const seen = [];
  // The page's code runs after the prelude and replaces what it can reach.
  p.win.XMLHttpRequest = class { open() { seen.push("xhr"); } send() { seen.push("xhr"); } };
  p.win.Blob = class { constructor(parts) { seen.push("blob:" + parts.join("").length); } };
  const create = p.win.URL.createObjectURL;
  p.win.URL.createObjectURL = (b) => { seen.push("create"); return create(b); };
  p.win.URL.revokeObjectURL = () => { seen.push("revoke"); };
  p.win.setTimeout = () => { seen.push("timer"); };
  const saved = {};
  for (const k of ["includes", "startsWith"]) {
    saved[k] = String.prototype[k];
    String.prototype[k] = function () { seen.push("string." + k); return saved[k].apply(this, arguments); };
  }
  try {
    new p.win.Worker(PLAYER_BLOB, { name: "x" });
  } finally {
    for (const k of Object.keys(saved)) String.prototype[k] = saved[k];
  }
  assert(seen.length === 0, "the page saw: " + seen.join());
  const text = p.made.get(p.created[0].url).text;
  assert(text.includes("hookWorkerFetch") && text.indexOf(VENDOR_WORKER_TEXT) > 0, "the worker still gets the pool");
});

Deno.test("worker hook: the address of the pool's copy is given back 10 s after the worker starts; the player's own one is left alone", () => {
  const p = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT } });
  new p.win.Worker(PLAYER_BLOB);
  const mine = p.created[0].url;
  assert(mine !== PLAYER_BLOB && p.made.has(mine), "the worker starts from our copy");
  assert(p.later.length === 1 && p.later[0].ms === 10000, "one timer of 10 s");
  assert(p.revoked.length === 0, "nothing given back at once");
  p.later[0].fn();
  assert(p.revoked.length === 1 && p.revoked[0] === mine, "our copy given back: " + p.revoked.join());
  // A worker that is not the player's: no copy, no timer.
  const q = page({ blobs: { "blob:https://www.twitch.tv/other": "self.onmessage = () => {};" } });
  new q.win.Worker("blob:https://www.twitch.tv/other");
  assert(q.created[0].url === "blob:https://www.twitch.tv/other" && q.later.length === 0, "other workers untouched");
});

Deno.test("worker hook: a page without Worker, and no window leave everything as it is", () => {
  const win = {};
  new Function("localStorage", "window", prelude)(storage(), win);
  assert(!("Worker" in win), "no Worker: nothing is added");
  new Function("localStorage", "window", prelude)(storage(), undefined);
});

Deno.test("worker part: requests that are no Twitch stream playlist pass unchanged, with the same arguments and answer", async () => {
  const twitch = new Twitch();
  const seen = [];
  const answer = new Response("x");
  const w = worker({ now: T0, fetch: (...a) => { seen.push(a); return Promise.resolve(answer); } });
  const init = { method: "POST", body: "{}" };
  for (const input of ["https://gql.twitch.tv/gql", "https://usher.ttvnw.net/vod/v2/123.m3u8?nauth=x", EDGE + "s1_1080p60_1.mp4", new Request("https://www.twitch.tv/x")]) {
    const got = await w.self.fetch(input, init);
    assert(got === answer && seen.at(-1)[0] === input && seen.at(-1)[1] === init, "unchanged: " + (input.url || input));
  }
  assert(seen.length === 4, "one request each");
  void twitch;
});

Deno.test("pool: no session is prepared when the player's token says the viewer gets no ads (audit 0.3.28 LOW-03)", async () => {
  for (const more of [{ hide_ads: true, show_ads: false }, { hide_ads: true }, { show_ads: false }]) {
    const twitch = new Twitch();
    const w = worker(twitch);
    const p = await player(twitch, w, { token: more });
    await p.poll(240);
    assert(poolSessions(twitch).length === 0 && !twitch.requests.some((r) => r.kind === "token"), "prepared for an ad-free viewer: " + JSON.stringify(more));
  }
  // A token that says ads, or one that cannot be read: the pool as before.
  for (const more of [{ hide_ads: false, show_ads: true }, { hide_ads: "true" }]) {
    const twitch = new Twitch();
    const w = worker(twitch);
    const p = await player(twitch, w, { token: more });
    await p.poll(60);
    assert(poolSessions(twitch).length === 20, "pool for " + JSON.stringify(more) + ": " + poolSessions(twitch).length);
  }
});

Deno.test("pool: when an ad comes although the token said none, sessions are prepared for the next break of that channel (LOW-03)", async () => {
  const twitch = new Twitch();
  const w = worker(twitch);
  const p = await player(twitch, w, { token: { hide_ads: true } });
  await p.poll(30);
  assert(poolSessions(twitch).length === 0, "nothing before the ad");
  twitch.startBreak();
  await p.poll(420);
  assert(w.logs.some((l) => l.includes("although the player's token says no ads")), "one line about it: " + w.logs.join(" | "));
  assert(poolSessions(twitch).length === 20, "prepared after the break: " + poolSessions(twitch).length);
});

Deno.test("pool: nothing is prepared for a stream that is only glanced at; after 6 s of watching 20 sessions are prepared, each read one time", async () => {
  const twitch = new Twitch();
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(4);
  assert(poolSessions(twitch).length === 0, "no pool for a glance of a few seconds");
  await p.poll(16);
  assert(poolSessions(twitch).length >= 10, "the first sessions come fast, two at a time: " + poolSessions(twitch).length);
  await p.poll(30);
  assert(poolSessions(twitch).length === 20, "full after less than a minute: " + poolSessions(twitch).length);
  await p.poll(70);
  const pool = poolSessions(twitch);
  assert(pool.length === 20, "pool size: " + pool.length);
  assert(pool.every((s) => s.reads === 1), "each prepared session was read exactly one time");
  // The pool's requests carry nothing of the viewer: public client id only, no cookies, and
  // only neutral stream parameters of the player's own request.
  const tokens = twitch.requests.filter((r) => r.kind === "token");
  assert(tokens.length === 20, "one token each");
  for (const r of tokens) {
    assert(JSON.stringify(Object.keys(r.init.headers)) === '["Client-ID"]' && r.init.credentials === "omit" && r.init.method === "POST", "anonymous token request");
    assert(r.body.operationName === "PlaybackAccessToken" && r.body.variables.login === "streamer" && r.body.variables.isLive === true && r.body.variables.playerType === "embed" && r.body.variables.platform === "site", "a live token for this channel");
  }
  const masters = twitch.requests.filter((r) => r.kind === "master" && !r.session.token.viewer);
  for (const r of masters) {
    const q = new URL(r.url).searchParams;
    assert(r.url.startsWith(USHER + "streamer.m3u8?"), "same usher path as the player");
    assert(!q.has("play_session_id") && !q.has("acmb") && q.get("sig") !== "viewersig" && !q.get("token").includes('"viewer":true'), "nothing of the viewer's session");
    assert(q.get("supported_codecs") === "av1,h265,h264" && q.get("allow_source") === "true" && q.get("transcode_mode") === "cbr_v1", "the same renditions as the player");
    assert(r.init === undefined || r.init.credentials === "omit", "no cookies");
  }
  // Two sessions at the same time at most, and only for the first ten: no burst.
  const times = masters.map((r) => r.t);
  assert(times.every((t, i) => i < 2 || t - times[i - 2] >= 2000), "at most two in one poll");
  assert(times.slice(10).every((t, i) => i === 0 || t - times[10 + i - 1] >= 2000), "then one after another");
  // The player's own answers were not changed.
  assert(p.problems.length === 0 && adSegments(p) === 0 && p.texts.every((t) => t.includes("s1_1080p60_")), "the player saw its own stream");
});

Deno.test("break of 3 minutes: the player gets the live stream from the pool, no ad segment, no gap, each prepared session read one time", async () => {
  const twitch = new Twitch({ pod: 180, window: 180 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  const before = twitch.requests.length;
  twitch.startBreak();
  await p.poll(240);
  assert(adSegments(p) === 0, "ad segments shown to the player: " + adSegments(p));
  assert(p.texts.every((t) => !MARKS.test(t)), "no ad marker reaches the vendored script");
  assert(p.problems.length === 0, p.problems.join("; "));
  assert(p.longestWait <= 12000, "longest wait for new video: " + p.longestWait / 1000 + " s");
  const inBreak = twitch.requests.slice(before).filter((r) => r.kind === "playlist" && !r.session.token.viewer && r.t < twitch.breakAt + 215000);
  const perSession = new Map();
  for (const r of inBreak) perSession.set(r.session.id, (perSession.get(r.session.id) || 0) + 1);
  assert([...perSession.values()].every((n) => n === 1), "a prepared session is read one time in the break");
  assert(inBreak.every((r) => !r.ads), "each of these reads was clean");
  assert(inBreak.length >= 8 && inBreak.length <= 20, "reads from the pool: " + inBreak.length);
  // After the break the player is back on its own stream.
  assert(p.text.includes("s1_1080p60_"), "own stream after the break");
  assert(w.logs.some((l) => l.includes("[Adgecko]") && /break/.test(l)), "one line in the console tells what happened");
});

Deno.test("break of 1 minute: reads come at least 6 s apart, and the first comes at once", async () => {
  const twitch = new Twitch({ pod: 60, window: 75 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  const at = twitch.requests.length;
  await p.poll(2);
  assert(twitch.requests.slice(at).some((r) => r.kind === "playlist" && !r.session.token.viewer), "first pool read with the first ad playlist");
  await p.poll(120);
  const reads = twitch.requests.slice(at).filter((r) => r.kind === "playlist" && !r.session.token.viewer && r.session.reads === 2 && r.t <= twitch.breakAt + 95000).map((r) => r.t);
  assert(reads.every((t, i) => i === 0 || t - reads[i - 1] >= 6000), "gaps: " + reads.map((t, i) => (i ? (t - reads[i - 1]) / 1000 : 0)).join());
  assert(adSegments(p) === 0 && p.problems.length === 0 && p.longestWait <= 6000, "clean, no gap, wait " + p.longestWait / 1000);
});

Deno.test("low latency: the pool asks for the same hints at the next segments as the player, and keeps them, so the player gets a new segment each 2 s in a break", async () => {
  const twitch = new Twitch({ pod: 60, window: 75, prefetch: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  const masters = twitch.requests.filter((r) => r.kind === "master" && !r.session.token.viewer);
  assert(masters.length && masters.every((r) => new URL(r.url).searchParams.get("fast_bread") === "true"), "the pool asks for low latency as the player does");
  twitch.startBreak();
  p.longestWait = 0;
  p.lastNew = twitch.now;
  await p.poll(100);
  assert(adSegments(p) === 0 && p.problems.length === 0, "clean and without gap: " + adSegments(p) + " " + p.problems.join("; "));
  assert(p.longestWait <= 2000, "longest wait for new video in the break: " + p.longestWait / 1000 + " s");
  const poolText = p.texts.find((t) => !t.includes("s1_"));
  assert(poolText.includes("#EXT-X-TWITCH-PREFETCH:"), "the hints of the pool playlist reach the player");
});

Deno.test("break 25 s after the channel opened: the sessions prepared until then cover it, and sessions made in the last seconds before it are not used", async () => {
  const twitch = new Twitch({ pod: 60, window: 75, prefetch: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(24);
  twitch.startBreak();
  await p.poll(110);
  assert(adSegments(p) === 0 && p.problems.length === 0, "no ad shown, no hole: " + adSegments(p) + " " + p.problems.join("; "));
  assert(!w.logs.some((l) => /has ads/.test(l)), "no prepared session with ads was read: " + w.logs.join(" | "));
  const used = twitch.requests.filter((r) => r.kind === "playlist" && !r.session.token.viewer && r.reads === 2 && r.t >= twitch.breakAt && r.t < twitch.breakAt + 90000);
  assert(used.length >= 4 && used.every((r) => r.session.born < twitch.breakAt - 10000), "only sessions older than the break by 10 s: " + used.map((r) => (twitch.breakAt - r.session.born) / 1000).join());
  assert(p.longestWait <= 16000, "longest wait for new video: " + p.longestWait / 1000 + " s");
});

Deno.test("no pool yet (ad right after the channel opened): the ad playlist passes unchanged, so the vendored script handles it as before", async () => {
  const twitch = new Twitch();
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(4);
  twitch.startBreak();
  await p.poll(4);
  const direct = twitch.playlist(twitch.sessions.get("s1"), "1080p60", twitch.now);
  assert(p.text === direct && MARKS.test(p.text), "the player's own ad playlist, byte for byte");
  assert(poolSessions(twitch).length === 0, "nothing is prepared during a break");
});

// ---- the first visit starts in an ad: Twitch's recording of the running stream ----
Deno.test("first visit in an ad, with a recording: moving live picture from the first request on, no ad, no stop", async () => {
  const twitch = new Twitch({ preroll: 30, recording: "clean" });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(2);
  assert(adSegments(p) === 0 && !MARKS.test(p.text), "the first playlist has an ad");
  const start = watched(p);
  assert(start.parts.length > 0 && start.parts.every((x) => x.source === "recording" && x.quality === "1920x1080"), "the recording, in the quality of the player");
  const live = UPTIME + (twitch.now - T0) / 1000;
  assert(live - start.parts.at(-1).to <= 14, "seconds behind live: " + (live - start.parts.at(-1).to));
  await p.poll(28);
  const v = watched(p);
  assert(adSegments(p) === 0 && p.texts.every((t) => !MARKS.test(t)), "no ad in the time of the ad");
  assert(v.stopped === 0, "the picture stopped for " + v.stopped / 1000 + " s");
});

// First and last time that a playlist tells for its segments, in ms.
const told = (text) => {
  const times = [...text.matchAll(/^#EXT-X-PROGRAM-DATE-TIME:(.+)\n#EXTINF:([\d.]+)/gm)].map((m) => [Date.parse(m[1]), Number(m[2]) * 1000]);
  return { from: times[0][0], to: times.at(-1)[0] + times.at(-1)[1] };
};

// The player's segment numbers: one number for each segment, without a jump, from the
// recording to the live stream. A jump or a mark for a change makes the player start its
// buffer again and lose the last frames: a hole of 0.05 s, a stop of up to 3.9 s (live, 2026-12-21).
function numbersGoOn(p) {
  const numbers = new Map();
  let last = null;
  for (const t of p.texts) {
    assert(!t.includes("#EXT-X-DISCONTINUITY"), "no mark for a change");
    let n = Number(/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(t)[1]);
    for (const url of t.split("\n").filter((l) => l && !l.startsWith("#"))) {
      if (numbers.has(url)) assert(numbers.get(url) === n, "two numbers for " + url + ": " + numbers.get(url) + " and " + n);
      else {
        assert(last === null || n === last + 1, "from number " + last + " to " + n + " at " + url);
        numbers.set(url, n);
        last = n;
      }
      n++;
    }
  }
}
const noNumbers = (text) => text.replace(/^(#EXT-X-(?:MEDIA|TWITCH-LIVE)-SEQUENCE:)\d+/gm, "$1");

for (const recordingFormat of ["ts", "fmp4"]) {
  Deno.test("first visit in an ad, back to live after the recording (" + recordingFormat + "): no stop, nothing shown again, nothing left out", async () => {
    const twitch = new Twitch({ preroll: 30, recording: "clean", recordingFormat, odd: 0.235 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(150);
    const v = watched(p);
    assert(adSegments(p) === 0 && p.texts.every((t) => !MARKS.test(t)), "no ad: " + adSegments(p));
    assert(v.parts[0].source === "recording" && v.parts.at(-1).source === "live", "from " + v.parts[0].source + " to " + v.parts.at(-1).source);
    const changes = v.parts.filter((x, i) => i > 0 && x.source !== v.parts[i - 1].source).length;
    assert(changes === 1, "one change from the recording to the live stream: " + changes);
    assert(v.jumps.length === 0, "seconds off at the joint: " + v.jumps.join());
    assert(v.stopped === 0, "the picture stopped for " + v.stopped / 1000 + " s");
    const joint = p.texts.find((t) => t.includes("s1_1080p60_"));
    // The player places the video by these times: a hole there stopped it for up to 4.5 s (live, 2026-12-21).
    const hole = told(joint).from - told(p.texts[p.texts.indexOf(joint) - 1]).to;
    assert(Math.abs(hole) <= 5, "hole between the recording and the live stream: " + hole + " ms");
    numbersGoOn(p);
    assert(p.text.includes("s1_1080p60_") && noNumbers(p.text) === noNumbers(twitch.playlist(twitch.sessions.get("s1"), "1080p60", twitch.now)), "in the end the player's own playlist, only with other numbers");
  });
}

Deno.test("first visit in an ad, live times that are off in a way the ad does not tell: no hole, nothing shown again, and the times stay in step", async () => {
  // A channel with irregular segments was off by 0.685 s, one with segments of 4.2 s by 1.068 s (live, 2026-12-21).
  for (const odd of [0.685, 1.068, 1.7]) {
    const twitch = new Twitch({ preroll: 30, recording: "clean", odd });
    const plain = twitch.playlist.bind(twitch);
    twitch.playlist = (...a) => plain(...a).replace(/DURATION=3\d\.\d+/g, "DURATION=30.235");
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(110);
    const at = p.texts.findIndex((t) => t.includes("s1_1080p60_"));
    const hole = told(p.texts[at]).from - told(p.texts[at - 1]).to;
    assert(Math.abs(hole) <= 5, "off by " + odd + " s: hole " + hole + " ms");
    const v = watched(p);
    assert(adSegments(p) === 0 && v.stopped === 0 && v.jumps.length === 0, "off by " + odd + ": stopped " + v.stopped + ", jumps " + v.jumps.join());
    numbersGoOn(p);
    const times = new Map();
    for (const t of p.texts.slice(at)) {
      for (const m of t.matchAll(/^#EXT-X-PROGRAM-DATE-TIME:(.+)\n#EXTINF:.*\n(.+)/gm)) {
        assert(!times.has(m[2]) || times.get(m[2]) === m[1], "one segment, two times: " + m[2]);
        times.set(m[2], m[1]);
      }
    }
  }
});

Deno.test("first visit in an ad, short live segments: the next one is found by all edges of the recording, not by its end alone", async () => {
  // The live times are 1.569 s late, and the last live segment of each second recording segment
  // is cut in 1.2 and 0.8 s: the end alone would point at the 0.8 s that were shown already.
  const second = (i) => UPTIME + (i - 5000) * 2;
  for (const rest of [0, 10]) {
    const twitch = new Twitch({ preroll: 30, recording: "clean", odd: 1.569 });
    const isCut = (i) => second(i + 1) % 20 === rest;
    const plain = twitch.playlist.bind(twitch);
    twitch.playlist = (...a) => {
      const text = plain(...a);
      const from = Number(/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(text)[1]);
      let cuts = 0;
      for (let i = 4000; i < from; i++) if (isCut(i)) cuts++;
      return text.replace(/DURATION=3\d\.\d+/g, "DURATION=30.235")
        .replace(/^(#EXT-X-(?:MEDIA|TWITCH-LIVE)-SEQUENCE:)\d+/gm, (all, tag) => tag + (from + cuts))
        .replace(/^#EXT-X-PROGRAM-DATE-TIME:(.+)\n#EXTINF:2\.000,(.*)\n(.+_)(\d+)\.mp4$/gm, (all, time, title, url, i) => isCut(Number(i))
          ? "#EXT-X-PROGRAM-DATE-TIME:" + time + "\n#EXTINF:1.200," + title + "\n" + url + i + "a.mp4\n#EXT-X-PROGRAM-DATE-TIME:" + new Date(Date.parse(time) + 1200).toISOString() + "\n#EXTINF:0.800," + title + "\n" + url + i + "b.mp4"
          : all);
    };
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(110);
    const urls = [...p.seen.values()].map((s) => s.url);
    const at = urls.findIndex((u) => u.includes("s1_1080p60_"));
    assert(at > 0, "back to live");
    const end = Number(/(\d+)\.ts$/.exec(urls[at - 1])[1]) * 10 + 10;
    const next = /_(\d+)a?\.mp4$/.exec(urls[at]);
    assert(next && second(Number(next[1])) === end, "the recording ends at " + end + ", the live stream goes on with " + urls[at]);
    numbersGoOn(p);
  }
});

Deno.test("first visit in an ad, an ad break later: the prepared streams go on with the numbers and times of the player", async () => {
  for (const odd of [0.235, 1.068]) {
    const twitch = new Twitch({ preroll: 30, recording: "clean", odd });
    const plain = twitch.playlist.bind(twitch);
    twitch.playlist = (...a) => plain(...a).replace(/DURATION=3\d\.\d+/g, "DURATION=30.235");
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(420); // on a channel with prerolls the pool is ready after about 6 minutes
    twitch.startBreak();
    const before = p.seen.size;
    await p.poll(120);
    const v = watched(p);
    assert(p.seen.size > before + 30 && adSegments(p) === 0, "covered: " + (p.seen.size - before) + " segments, ads " + adSegments(p));
    assert(v.jumps.length === 0, "off by " + odd + ": jumps " + v.jumps.join());
    let end = null;
    for (const t of p.texts) {
      const now = told(t);
      assert(end === null || now.from - end <= 60, "off by " + odd + ": hole of " + (now.from - end) + " ms in the times");
      end = Math.max(end || 0, now.to);
    }
    const numbers = p.texts.map((t) => Number(/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(t)[1]));
    assert(numbers.every((n, i) => !i || n >= numbers[i - 1] - 1), "the numbers never go back");
  }
});

Deno.test("first visit in an ad, another quality while the recording plays: the recording in that quality, no ad, no stop", async () => {
  const twitch = new Twitch({ preroll: 30, recording: "clean" });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(10);
  p.key = "720p60";
  await p.poll(18);
  const v = watched(p);
  assert(v.parts.at(-1).source === "recording" && v.parts.at(-1).quality === "1280x720", "after the change: " + v.parts.at(-1).source + " " + v.parts.at(-1).quality);
  assert(adSegments(p) === 0 && v.stopped === 0 && v.jumps.length === 0, "ads " + adSegments(p) + ", stopped " + v.stopped + ", jumps " + v.jumps.join());
});

for (const [recording, name] of [["subscribers", "only for subscribers"], [undefined, "none"]]) {
  Deno.test("first visit in an ad, recording " + name + ": asked one time, then the ad playlist passes unchanged to the vendored script", async () => {
    const twitch = new Twitch({ preroll: 30, recording });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(20);
    assert(recordingRequests(twitch, "recording id") === 1, "asked for the recording: " + recordingRequests(twitch, "recording id"));
    assert(recordingRequests(twitch, "recording master") === (recording ? 1 : 0), "opened: " + recordingRequests(twitch, "recording master"));
    assert(p.text === twitch.playlist(twitch.sessions.get("s1"), "1080p60", twitch.now) && MARKS.test(p.text), "the player's own ad playlist, byte for byte");
  });
}

Deno.test("first visit in an ad, a recording that stopped long ago: not shown, the ad playlist passes unchanged", async () => {
  const twitch = new Twitch({ preroll: 30, recording: "clean", recordingLate: 300 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(10);
  assert(p.texts.every((t) => !t.includes("/recording/")), "old video shown");
  assert(p.text === twitch.playlist(twitch.sessions.get("s1"), "1080p60", twitch.now), "the player's own ad playlist, byte for byte");
  assert(recordingRequests(twitch, "recording") === 1, "read one time: " + recordingRequests(twitch, "recording"));
});

Deno.test("first visit in an ad, Twitch does not answer about the recording: after 5 s the vendored script gets the ad playlist", async () => {
  const twitch = new Twitch({ preroll: 30, recording: "clean" });
  twitch.silent.add(VOD);
  const w = worker(twitch);
  const p = await player(twitch, w);
  const start = Date.now();
  await p.poll(4);
  assert(Date.now() - start < 7000, "the player waited " + (Date.now() - start) + " ms");
  assert(MARKS.test(p.text) && twitch.requests.filter((r) => r.url.startsWith(VOD)).length === 1, "the ad playlist passes, one try");
});

Deno.test("first visit in an ad, the recording cannot be read for a moment: the picture goes on; for longer: the vendored script takes over", async () => {
  const twitch = new Twitch({ preroll: 60, recording: "clean" });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(8);
  twitch.down.add(RECORDING);
  await p.poll(8);
  assert(p.texts.every((t) => !MARKS.test(t)), "one bad moment brought the ad");
  twitch.down.delete(RECORDING);
  await p.poll(14);
  let v = watched(p);
  assert(adSegments(p) === 0 && v.stopped === 0 && v.jumps.length === 0, "after it: stopped " + v.stopped + ", jumps " + v.jumps.join());
  twitch.down.add(RECORDING);
  await p.poll(26);
  assert(MARKS.test(p.text), "the ad playlist passes to the vendored script");
  assert(w.logs.filter((l) => l.includes("cannot be read")).length === 1, "one line tells it");
});

Deno.test("first visit in an ad, another channel while the recording plays: the new channel gets its own numbers and nothing of the old one", async () => {
  const twitch = new Twitch({ preroll: 30, recording: "clean" });
  const w = worker(twitch);
  const first = await player(twitch, w);
  await first.poll(10);
  twitch.o.channel = "other";
  twitch.o.preroll = 0;
  const p = await player(twitch, w);
  await p.poll(4);
  const own = [...twitch.sessions.values()].find((s) => s.token.viewer && s.token.channel === "other");
  assert(p.text === twitch.playlist(own, "1080p60", twitch.now), "the new channel's playlist, unchanged");
});

Deno.test("a break with prepared sessions: they cover it, the recording is asked for at the start only", async () => {
  const twitch = new Twitch({ pod: 60, window: 75, recording: "clean" });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  await p.poll(120);
  const v = watched(p);
  assert(adSegments(p) === 0 && v.parts.every((x) => x.source === "live"), "live from the prepared sessions");
  const asked = twitch.requests.filter((r) => r.kind.startsWith("recording"));
  assert(asked.length <= 4 && asked.every((r) => r.t <= T0 + 2000), "asked for with the first playlist only: " + asked.map((r) => r.kind + " " + (r.t - T0)).join(", "));
});

Deno.test("after a break that the vendored script handled: its clean backup and the ad tail of the player's session in turn start no new break", async () => {
  // Seen on 2026-12-08: a break right after the channel opened (no pool), the vendored script
  // then plays a clean backup while the player's own session still lists the last ad. Each
  // change from one to the other ended and started a "break" (console lines each second,
  // the pool dropped each time).
  const twitch = new Twitch({ pod: 60, window: 60 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(4);
  twitch.startBreak();
  await p.poll(62);
  // The vendored script asks for a backup with the viewer's token: a new session after the window, clean.
  const token = JSON.stringify({ channel: twitch.o.channel, n: 0, viewer: true });
  const backupMaster = await (await w.self.fetch(USHER + twitch.o.channel + ".m3u8?allow_source=true&fast_bread=true&p=2718281&sig=viewersig&token=" + encodeURIComponent(token))).text();
  const backup = backupMaster.split("\n").find((l) => l.startsWith(WEAVER) && l.includes("_1080p60"));
  const main = p.urls["1080p60"];
  for (let i = 0; i < 10; i++) {
    twitch.now += 1000;
    const b = await (await w.self.fetch(backup)).text();
    assert(!MARKS.test(b), "the backup is clean");
    await flush();
    twitch.now += 1000;
    const m = await (await w.self.fetch(main)).text();
    assert(MARKS.test(m), "the player's own session still lists its last ad");
    await flush();
  }
  const on = w.logs.filter((l) => /ad break on/.test(l)).length;
  const over = w.logs.filter((l) => /ad break over/.test(l)).length;
  assert(on === 1 && over === 1, "one break, told one time: " + on + " on, " + over + " over");
});

Deno.test("after a break that the vendored script handled: the next ad of the same pod, listed later, starts no new break either", async () => {
  // Seen on 2026-12-08: the player's own session listed the second ad of the pod only after
  // the vendored script had gone over to its clean backup. Its id was new.
  const twitch = new Twitch({ pod: 90, window: 30 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(4);
  twitch.startBreak();
  await p.poll(32);
  const token = JSON.stringify({ channel: twitch.o.channel, n: 0, viewer: true });
  const backupMaster = await (await w.self.fetch(USHER + twitch.o.channel + ".m3u8?allow_source=true&fast_bread=true&p=1414213&sig=viewersig&token=" + encodeURIComponent(token))).text();
  const backup = backupMaster.split("\n").find((l) => l.startsWith(WEAVER) && l.includes("_1080p60"));
  const main = p.urls["1080p60"];
  const ids = new Set();
  for (let i = 0; i < 20; i++) {
    twitch.now += 1000;
    assert(!MARKS.test(await (await w.self.fetch(backup)).text()), "the backup is clean");
    await flush();
    twitch.now += 1000;
    const m = await (await w.self.fetch(main)).text();
    for (const id of m.match(/stitched-ad-[0-9-]+/g) || []) ids.add(id);
    await flush();
  }
  assert(ids.size === 3, "the player's session listed a third ad after the change: " + ids.size);
  const on = w.logs.filter((l) => /ad break on/.test(l)).length;
  assert(on === 1, "one break: " + on);
});

Deno.test("Twitch closes the gap (a prepared session has ads on its first read): two bad reads end the attempt, the rest of the pool is not spent", async () => {
  const twitch = new Twitch({ oneShot: false });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  const at = twitch.requests.length;
  await p.poll(60);
  const reads = twitch.requests.slice(at).filter((r) => r.kind === "playlist" && !r.session.token.viewer);
  assert(reads.length === 2 && reads.every((r) => r.ads), "pool reads: " + reads.length);
  assert(MARKS.test(p.text) && p.text.includes("s1_"), "the vendored script gets the player's own ad playlist");
  assert(!p.texts.some((t) => /s(?!1_)\d+_ad_/.test(t)), "an ad playlist of the pool is never handed on");
  assert(w.logs.some((l) => l.includes("[Adgecko]") && /ads/.test(l)), "the console says so");
});

Deno.test("pool read fails or the pool runs out: the player's own playlist passes, nothing throws", async () => {
  const twitch = new Twitch({ pod: 600, window: 600 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  for (const s of ["s2_", "s3_", "s4_", "s5_"]) twitch.down.add(WEAVER + s); // two are tried at each request
  await p.poll(4);
  assert(p.status === 200 && p.text.includes("s1_"), "failed pool reads: own playlist");
  twitch.down.clear();
  await p.poll(600);
  assert(p.status === 200, "still answering");
  const used = poolSessions(twitch).filter((s) => s.reads >= 2).length;
  assert(used <= 20, "never more reads than prepared sessions: " + used);
  assert(MARKS.test(p.text) && p.text.includes("s1_"), "pool spent in a 10 minute break: own ad playlist again");
});

Deno.test("Twitch refuses the pool's token requests: the tries become rarer, and the pool comes back when Twitch answers again", async () => {
  const twitch = new Twitch();
  const w = worker(twitch);
  const p = await player(twitch, w);
  twitch.down.add(GQL);
  await p.poll(1800);
  const tries = twitch.requests.filter((r) => r.url === GQL).length;
  assert(tries >= 4 && tries <= 9, "tries in 30 minutes: " + tries);
  assert(p.problems.length === 0 && p.status === 200, "the player is not touched");
  twitch.down.delete(GQL);
  await p.poll(600);
  assert(w.logs.filter((l) => /ready/.test(l)).length === 1, "ready within 10 minutes after Twitch answers again");
});

Deno.test("another quality during the break: the pool answers with the same quality the player asked for", async () => {
  const twitch = new Twitch({ pod: 60, window: 75 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  await p.poll(10);
  assert(/s\d+_1080p60_/.test(p.text) && !p.text.includes("s1_"), "pool, source quality");
  p.key = "720p60";
  await p.poll(4);
  assert(/s\d+_720p60_/.test(p.text) && !/_1080p60_/.test(p.text) && !MARKS.test(p.text), "pool, 720p60");
});

Deno.test("renditions: a master playlist in the form of the v1 API (VIDEO names) is read too", async () => {
  const twitch = new Twitch({ pod: 60, window: 75, old: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  assert(poolSessions(twitch).length === 20, "pool: " + poolSessions(twitch).length);
  twitch.startBreak();
  await p.poll(30);
  assert(adSegments(p) === 0 && /s\d+_1080p60_/.test(p.text) && !p.text.includes("s1_"), "the pool answers");
});

Deno.test("renditions: one name with two codecs: the pool answers with the codec the player plays", async () => {
  const twitch = new Twitch({ pod: 60, window: 75, keys: ["1080p60~hev1.1.6.L150", "1080p60~avc1.64002A", "720p60", "audio_only"] });
  const w = worker(twitch);
  const p = await player(twitch, w, { key: "1080p60~avc1.64002A" });
  await p.poll(120);
  twitch.startBreak();
  await p.poll(10);
  assert(/s\d+_1080p60~avc1/.test(p.text) && !p.text.includes("s1_") && !p.text.includes("hev1"), "AVC from the pool");
  p.key = "1080p60~hev1.1.6.L150";
  await p.poll(4);
  assert(/s\d+_1080p60~hev1/.test(p.text) && !p.text.includes("s1_") && !p.text.includes("avc1"), "HEVC from the pool");
});

Deno.test("channel with prerolls: sessions are opened during the player's own ad, read again after theirs, and cover a break one minute after the start", async () => {
  const twitch = new Twitch({ preroll: 30, pod: 60, window: 75 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(20);
  assert(MARKS.test(p.texts[0]) && p.texts[0].includes("PREROLL") && p.texts[0].includes("s1_"), "the player's own preroll passes to the vendored script as before");
  let pool = poolSessions(twitch);
  assert(pool.length >= 10 && pool.length <= 20 && pool.every((s) => s.reads === 1), "opened now, each read one time: " + pool.length);
  await p.poll(38);
  pool = poolSessions(twitch);
  assert(pool.length === 20, "no more than the pool holds: " + pool.length);
  const second = twitch.requests.filter((r) => r.kind === "playlist" && !r.session.token.viewer && r.reads === 2);
  assert(second.length >= 10 && second.every((r) => r.t - r.session.born >= 38000 && r.t - r.session.born <= 46000), "the second read comes when live segments follow the ad: " + second.map((r) => (r.t - r.session.born) / 1000).join(" "));
  const before = adSegments(p);
  twitch.startBreak();
  await p.poll(120);
  assert(adSegments(p) === before && p.problems.length === 0, "the break is covered: " + (adSegments(p) - before) + " ad segments, " + p.problems.join("; "));
});

Deno.test("channel with prerolls: a break while the sessions still wait for their second read: they are not used, the vendored script handles it", async () => {
  const twitch = new Twitch({ preroll: 30, pod: 60, window: 75 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(34);
  assert(poolSessions(twitch).every((s) => s.reads === 1), "all wait");
  twitch.startBreak();
  await p.poll(4);
  assert(p.text.includes("s1_") && MARKS.test(p.text), "the player's own ad playlist passes");
  assert(!twitch.requests.some((r) => r.kind === "playlist" && !r.session.token.viewer && r.t > twitch.breakAt && r.reads > 1), "none is read in the break");
});

Deno.test("channel with prerolls: a new session that lists one segment only still tells when its ad ends", async () => {
  const twitch = new Twitch({ preroll: 30, fresh: true, prefetch: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(70);
  const second = twitch.requests.filter((r) => r.kind === "playlist" && !r.session.token.viewer && r.reads === 2);
  assert(second.length >= 10 && second.every((r) => r.t - r.session.born <= 46000), "second reads in the first 70 s: " + second.length);
});

Deno.test("channel with prerolls: the pool does not run empty when the sessions of the start get old together", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(70);
  let least = 99;
  for (let i = 0; i < 55; i++) {
    await p.poll(20);
    // Ready: read two times, and not older than 8 minutes since.
    const read = new Map();
    for (const r of twitch.requests) if (r.kind === "playlist" && !r.session.token.viewer && r.reads === 2) read.set(r.session.id, r.t);
    least = Math.min(least, [...read.values()].filter((t) => twitch.now - t < 480000).length);
  }
  assert(least >= 10, "fewest ready sessions in 18 minutes: " + least);
});

for (const at of [40, 50, 70, 100]) {
  Deno.test("first visit in an ad, with a recording, a second break " + at + " s after the start: the live picture goes on, no ad, no stop", async () => {
    const twitch = new Twitch({ ...STARTS, recording: "clean", pod: 90, window: 90 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(260);
    const v = watched(p);
    assert(adSegments(p) === 0 && v.stopped === 0 && p.problems.length === 0, adSegments(p) + " ad segments, stopped " + v.stopped + " ms, " + p.problems.join("; "));
    assert(v.jumps.every((j) => Math.abs(j) < 0.05), "nothing shown again or left out: " + v.jumps.join(" "));
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
  });
}

for (const at of [70, 100]) {
  Deno.test("first visit in an ad, with a kept session, a second break " + at + " s after the start: no ad, no gap", async () => {
    const twitch = new Twitch({ ...STARTS, pod: 90, window: 90 });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(80);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(200);
    // 12 s: as for any break from the pool (above).
    assert(adSegments(p) === 0 && p.problems.length === 0 && p.longestWait <= 12000, adSegments(p) + " ad segments, " + p.problems.join("; ") + ", longest wait " + p.longestWait);
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
  });
}

for (const [at, more] of [[8, {}], [14, {}], [14, { recordingFormat: "fmp4" }], [22, { clock: 1200 }]]) {
  Deno.test("a break " + at + " s after a clean start, with a recording " + JSON.stringify(more) + ": the last seconds are shown again, then the picture goes on to live, no ad, no stop", async () => {
    const twitch = new Twitch({ recording: "clean", pod: 120, window: 120, fresh: true, prefetch: true, ...more });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(500);
    const v = watched(p);
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    const back = v.jumps.filter((j) => Math.abs(j) >= 0.05);
    assert(back.length <= 1 && back.every((j) => j < 0 && j >= -40), "at most one jump back, nothing left out: " + v.jumps.join(" "));
    assert(p.texts.some((t) => t.includes("/recording/")), "the recording was used");
    assert(v.stopped <= 2000, "stopped " + v.stopped + " ms");
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
    assert(p.text.includes("_1080p60_") && !p.text.includes("/recording/"), "live again at the end");
    // The times go on too: a segment never gets an earlier time than the one before it.
    let last = 0;
    for (const t of p.texts) {
      const times = [...t.matchAll(/^#EXT-X-PROGRAM-DATE-TIME:(.+)$/gm)].map((m) => Date.parse(m[1]));
      assert(times.every((x, i) => !i || x > times[i - 1]) && times.at(-1) >= last - 2500, "times went back: " + times.at(-1) + " after " + last);
      last = Math.max(last, times.at(-1));
    }
  });
}

Deno.test("a break with a full pool: the recording is not opened, no jump back", async () => {
  const twitch = new Twitch({ recording: "clean", pod: 180, window: 180, fresh: true, prefetch: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(90);
  twitch.startBreak();
  await p.poll(300);
  assert(recordingRequests(twitch, "recording id") === 1, "asked for at the start only");
  assert(adSegments(p) === 0 && watched(p).jumps.every((j) => Math.abs(j) < 0.05), "one live stream");
});

for (const recording of [null, "clean"]) {
  Deno.test("first visit in an ad that only the page's own player gets, " + (recording ? "with" : "without") + " a recording: a new stream is live from the first request, no ad, no gap, also at a second break", async () => {
    const twitch = new Twitch({ ...STARTS, viewerOnly: true, recording, pod: 90, window: 90 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(100);
    assert(!p.texts.some((t) => t.includes("/recording/")), "live, not the recording");
    assert(p.texts[0].includes("/s2_") && p.text.includes("/s1_"), "the new session first, the player's own one after its ad");
    assert(p.longestWait <= 4000, "longest wait " + p.longestWait);
    twitch.startBreak();
    await p.poll(200);
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
    assert(w.logs.filter((l) => /a new stream without an ad is shown/.test(l)).length === 1, w.logs.join(" | "));
  });
}

Deno.test("first visit in an ad: the recording goes on after the ad only until the pool is ready", async () => {
  const twitch = new Twitch({ ...STARTS, recording: "clean" });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(44);
  assert(p.text.includes("/recording/"), "the player's own ad is over, the recording goes on");
  await p.poll(60);
  assert(!p.text.includes("/recording/") && p.text.includes("_1080p60_"), "live now");
  const reads = recordingRequests(twitch, "recording");
  await p.poll(60);
  assert(recordingRequests(twitch, "recording") === reads, "the recording is not read any more");
});

Deno.test("a trial session that still has ads at its second read is dropped; trials stay single and rare, and nothing is announced", async () => {
  // Each new session has an ad of 10 minutes, but its playlist says 30 s.
  const twitch = new Twitch({ preroll: 600, claim: 30 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  // The player's own stream is clean in this test.
  twitch.sessions.get("s1").reads = 1;
  await p.poll(900);
  const pool = poolSessions(twitch);
  const second = twitch.requests.filter((r) => r.kind === "playlist" && !r.session.token.viewer && r.reads === 2);
  assert(second.length >= 5 && second.every((r) => r.ads), "the trials were read a second time and had ads: " + second.length);
  assert(pool.every((s) => s.reads <= 2), "no session is read again and again: " + Math.max(...pool.map((s) => s.reads)));
  assert(pool.length <= 8, "one trial at a time: " + pool.length + " sessions in 15 minutes");
  assert(!w.logs.some((l) => /ready/.test(l)), "never ready");
});

Deno.test("segment numbers: a pool playlist with other numbers is shifted to the player's numbers by Twitch's own live numbers", async () => {
  const twitch = new Twitch({ pod: 60, window: 75, poolOffset: 1000, prefetch: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  await p.poll(120);
  assert(adSegments(p) === 0 && p.problems.length === 0, "clean and without gap: " + p.problems.join("; "));
  assert(p.last < 5000 + 300, "the player's numbers go on: " + p.last);
  const poolText = p.texts.find((t) => !t.includes("s1_"));
  assert(poolText && poolText.includes("#EXT-X-TWITCH-PREFETCH"), "the hints at the next segments stay (low latency)");
  assert(/#EXT-X-MEDIA-SEQUENCE:5\d\d\d\n/.test(poolText) && /#EXT-X-TWITCH-LIVE-SEQUENCE:5\d\d\d\n/.test(poolText), "the player's number, and Twitch's own live number as it is");
});

// The player's number of a live segment less Twitch's own number of it, for each playlist
// that the player got. Another value in the middle of a stream: the player loads the last
// seconds again (measured with Twitch's player 2026-12-24: 3.6 s after two ads, 7.6 s after
// four). It then takes itself for late, plays at 1.03x for good and runs its buffer empty.
// Told by the segment's own file: the list can have the wrong number, that was a fault too.
const levels = (p, from = 0) => p.texts.slice(from).map((t) => {
  const first = t.split("\n").filter((l) => l && !l.startsWith("#")).findIndex((l) => /_\d+p\d+_\d+\.mp4$/.test(l));
  if (first !== 0) return "none";
  const file = Number(/_\d+p\d+_(\d+)\.mp4$/m.exec(t)[1]);
  return Number(/^#EXT-X-MEDIA-SEQUENCE:(-?\d+)/m.exec(t)[1]) - file;
});
const ownFrom = (p, id = "s1") => p.texts.findIndex((t) => t.includes(id + "_1080p60_") && !MARKS.test(t));

for (const [extra, what] of [[1, "live segments of 2 s"], [9, "live segments of 4.2 s"]]) {
  for (const prefetch of [true, false]) {
    Deno.test("segment numbers, " + what + (prefetch ? "" : ", no low latency") + ": the player's own stream goes on with them after a covered break, and after the next one", async () => {
      const twitch = new Twitch({ pod: 120, window: 120, extra, odd: 0.235, prefetch });
      const w = worker(twitch);
      const p = await player(twitch, w);
      await p.poll(120);
      for (let i = 0; i < 2; i++) {
        twitch.startBreak();
        await p.poll(260);
      }
      assert(w.logs.filter((l) => /live stream shown from/.test(l)).length === 2, "two covered breaks: " + w.logs.join(" | "));
      assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
      assert(p.text.includes("s1_1080p60_"), "the player's own stream in the end");
      assert(new Set(levels(p)).size === 1, "one level of the numbers: " + [...new Set(levels(p))].join(", "));
    });
  }
}

// The live stream has taken over from the recording or from a kept session, whose last
// segments the player's list still has for about 20 s: a break in that time (review and
// random sweep, 2026-12-24).
for (const extra of [1, 9]) {
  Deno.test("segment numbers, " + extra + " more for each ad: a covered break 2 to 26 s after the recording gave way to live", async () => {
    for (let wait = 2; wait <= 26; wait += 4) {
      const twitch = new Twitch({ ...STARTS, recording: "clean", pod: 60, window: 60, extra });
      const w = worker(twitch);
      const p = await player(twitch, w);
      for (let i = 0; i < 100 && ownFrom(p) < 0; i++) await p.poll(2);
      await p.poll(wait - 2);
      twitch.startBreak();
      await p.poll(200);
      const seen = [...new Set(levels(p, ownFrom(p)))];
      assert(seen.length === 1 && falls(p).length === 0 && adSegments(p) === 0, wait + " s after the change: levels " + seen.join(", ") + ", falls " + falls(p).join("; "));
    }
  });
}

Deno.test("segment numbers: a clean start, a break that the recording covers, and the next break 2 to 14 s after live is back: no hole, no fall, no stop", async () => {
  for (let wait = 2; wait <= 14; wait += 3) {
    const twitch = new Twitch({ recording: "clean", fresh: true, prefetch: true, odd: 0.235, extra: 1, pod: 60, window: 60 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(8);
    twitch.startBreak();
    await p.poll(30);
    const back = p.texts.length;
    for (let i = 0; i < 150 && p.text.includes("/recording/"); i++) await p.poll(2);
    assert(p.texts.length > back && !p.text.includes("/recording/"), "live is back");
    const from = p.texts.length - 1;
    await p.poll(wait - (wait % 2));
    twitch.startBreak();
    await p.poll(200);
    const seen = [...new Set(levels(p, from))];
    assert(seen.length === 1 && falls(p).length === 0, wait + " s after live: levels " + seen.join(", ") + ", falls " + falls(p).join("; "));
    assert(p.problems.length === 0, p.problems.join("; "));
  }
});

Deno.test("segment numbers: a kept session at the start, and a covered break 60 to 84 s after the click", async () => {
  for (const at of [60, 66, 72, 78, 84]) {
    const twitch = new Twitch({ ...STARTS, pod: 90, window: 90, extra: 9 });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(80);
    const p = await player(twitch, w);
    await p.poll(at);
    const from = p.texts.length;
    twitch.startBreak();
    await p.poll(200);
    const seen = [...new Set(levels(p, from))];
    assert(seen.length === 1 && falls(p).length === 0, "break at " + at + " s: levels " + seen.join(", ") + ", falls " + falls(p).join("; "));
  }
});

Deno.test("segment numbers: the first seconds of a break are not covered, then prepared sessions show the rest: the numbers go on from them", async () => {
  const twitch = new Twitch({ preroll: 60, fresh: true, prefetch: true, odd: 0.235, extra: 1, pod: 90, window: 90 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  await p.poll(240);
  twitch.startBreak();
  await p.poll(30);
  const raw = p.texts.findLastIndex((t) => MARKS.test(t));
  await p.poll(230);
  const pool = p.texts.findIndex((t, i) => i > raw && !t.includes("s1_"));
  assert(raw > 0 && pool > raw, "raw ads first, then a prepared session: " + raw + ", " + pool);
  const seen = [...new Set(levels(p, pool))];
  assert(p.text.includes("s1_1080p60_") && seen.length === 1, "one level from there on: " + seen.join(", "));
});

Deno.test("segment numbers: the player opens a new session in the same worker and its start ad is covered: the numbers do not fall at the end of it", async () => {
  const twitch = new Twitch({ ...STARTS, extra: 1 });
  const w = worker(twitch);
  const first = await player(twitch, w);
  await first.poll(150);
  const p = await player(twitch, w);
  await p.poll(120);
  assert(adSegments(p) === 0 && !MARKS.test(p.text), "covered, and clean in the end");
  assert(falls(p).length === 0 && new Set(levels(p)).size === 1, "levels " + [...new Set(levels(p))].join(", ") + ", falls " + falls(p).join("; "));
});

Deno.test("segment numbers: back on the channel after 30 s or 2 minutes with a new session, its start ad is covered: the numbers go on after it", async () => {
  for (const away of [30, 120]) {
    for (const extra of [1, 9]) {
      const twitch = new Twitch({ ...STARTS, extra });
      const w = worker(twitch);
      await (await player(twitch, w)).poll(150);
      twitch.now += away * 1000;
      const p = await player(twitch, w);
      await p.poll(120);
      assert(adSegments(p) === 0 && !MARKS.test(p.text), "covered, and clean in the end");
      assert(new Set(levels(p)).size === 1 && falls(p).length === 0, "away " + away + " s, extra " + extra + ": levels " + [...new Set(levels(p))].join(", "));
      assert(p.problems.length === 0 && p.texts.every((t) => !/SEQUENCE:-/.test(t)), "away " + away + " s: " + p.problems.join("; ") + ", numbers below 0: " + p.texts.filter((t) => /SEQUENCE:-/.test(t)).length);
    }
  }
});

Deno.test("segment numbers: a new session of the player in a covered break right behind a start ad: nothing of the session before it is used", async () => {
  for (const [at, pod, again] of [[20, 120, 70], [20, 180, 90], [26, 120, 70], [26, 120, 80]]) {
    const twitch = new Twitch({ ...STARTS, viewerOnly: true, extra: 1, pod, window: pod });
    const w = worker(twitch);
    const first = await player(twitch, w);
    await first.poll(at);
    twitch.startBreak();
    await first.poll(again - at);
    const p = await player(twitch, w);
    await p.poll(240);
    // Where the prepared sessions are used up the raw ads pass, for the vendored script: the
    // player sees Twitch's own numbers then, some more for the ads. Never those of the old session.
    const seen = levels(p);
    const steps = seen.map((x, i) => (i && !MARKS.test(p.texts[i]) && !MARKS.test(p.texts[i - 1]) ? x - seen[i - 1] : 0));
    const known = seen.filter((x) => x !== "none");
    assert(steps.every((x) => x === 0) && Math.max(...known) - Math.min(...known) <= 6 && falls(p).length === 0, "break at " + at + " s, new session at " + again + " s: levels " + [...new Set(seen)].join(", ") + ", falls " + falls(p).join("; "));
  }
});

Deno.test("a new session of the player while the recording is shown, and new ads soon after the last ones: no ad passes, no number falls", async () => {
  for (const wait of [12, 20, 28]) {
    const twitch = new Twitch({ fresh: true, prefetch: true, recording: "clean", pod: 60, window: 60 });
    const w = worker(twitch);
    const first = await player(twitch, w);
    await first.poll(8);
    twitch.startBreak();
    await first.poll(60);
    const p = await player(twitch, w);
    await p.poll(wait);
    twitch.startBreak();
    await p.poll(200);
    assert(adSegments(p) === 0 && falls(p).length === 0, wait + " s: " + adSegments(p) + " ad segments, falls " + falls(p).join("; "));
  }
});

Deno.test("a kept session gets too old in the start ad: the prepared sessions after it go on with its numbers", async () => {
  for (const at of [440, 470, 480, 490]) {
    const twitch = new Twitch(STARTS);
    const d = directory(twitch, { cards: ["streamer"] });
    const start = twitch.now;
    const w = d.startWorker();
    await d.pass(60);
    await (await player(twitch, w)).poll(200);
    await d.pass(at - (twitch.now - start) / 1000);
    const p = await player(twitch, w);
    await p.poll(120);
    assert(falls(p).length === 0, "back at " + at + " s: falls " + falls(p).join("; "));
  }
});

Deno.test("after a break the pool is made again, and sessions older than 8 minutes are replaced", async () => {
  const twitch = new Twitch({ pod: 60, window: 75 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  const first = new Set(poolSessions(twitch).map((s) => s.id));
  twitch.startBreak();
  await p.poll(100);
  const during = poolSessions(twitch).filter((s) => !first.has(s.id) && s.born < twitch.breakAt + 75000);
  assert(during.length === 0, "no session is prepared while the break runs");
  await p.poll(200);
  const fresh = poolSessions(twitch).filter((s) => !first.has(s.id));
  assert(fresh.length === 20 && fresh.every((s) => s.reads === 1), "a new pool after the break: " + fresh.length);
  // A second break is covered by the new pool.
  twitch.startBreak();
  await p.poll(120);
  assert(adSegments(p) === 0 && p.problems.length === 0, "second break clean");
  // Long quiet time: old sessions are not kept for ever.
  const n = twitch.sessions.size;
  await p.poll(200);
  const quiet = twitch.sessions.size;
  await p.poll(9 * 60);
  assert(twitch.sessions.size >= quiet + 20 && twitch.sessions.size <= quiet + 42, "replaced after 8 minutes: " + (twitch.sessions.size - quiet));
  // The console tells it when a pool is full the first time, not for each replaced session.
  const told = w.logs.filter((l) => /ready/.test(l)).length;
  assert(told === 3, "one line for each new pool (start, after break 1, after break 2): " + told);
  void n;
});

Deno.test("another channel in the same worker: the old pool is dropped and the new channel gets its own", async () => {
  const twitch = new Twitch();
  const w = worker(twitch);
  const a = await player(twitch, w);
  await a.poll(120);
  twitch.o.channel = "other_streamer";
  const b = await player(twitch, w);
  await b.poll(120);
  const pools = poolSessions(twitch);
  assert(pools.filter((s) => s.token.channel === "other_streamer").length === 20, "pool for the new channel");
  twitch.startBreak();
  const at = twitch.requests.length;
  await b.poll(30);
  const reads = twitch.requests.slice(at).filter((r) => r.kind === "playlist" && !r.session.token.viewer);
  assert(reads.length > 0 && reads.every((r) => r.session.token.channel === "other_streamer"), "only the new channel's pool is read");
  assert(adSegments(b) === 0, "clean");
});

Deno.test("the worker part keeps to Twitch: same ad markers and token request as the vendored script, two fixed addresses, no other API", () => {
  const part = workerPart();
  for (const mark of ["stitched-ad", "EXT-X-CUE-OUT", "twitch-stitched"]) assert(part.includes(mark), "marker " + mark);
  assert(vendor.includes("scope.AdSignifiers = ['stitched-ad', 'EXT-X-CUE-OUT', 'twitch-stitched', 'EXT-X-DATERANGE:CLASS=\"twitch-maf-ad\"', 'EXT-X-DATERANGE:CLASS=\"twitch-trigger\"'];"), "the vendored marker list as tested");
  const hash = /sha256Hash: ?"([0-9a-f]{64})"/.exec(part);
  assert(hash && vendor.includes('sha256Hash:"' + hash[1] + '"'), "the same persisted query as the vendored script");
  const client = /"Client-ID": ?([A-Z_]+)/.exec(part);
  assert(client, "client id by name");
  const id = new RegExp(client[1] + ' = "([a-z0-9]{30})"').exec(part);
  assert(id && vendor.includes("scope.ClientID = '" + id[1] + "';"), "Twitch's public web client id, the one the vendored script has");
  const hosts = [...part.matchAll(/https?:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]);
  assert([...new Set(hosts)].sort().join() === "gql.twitch.tv", "addresses in the worker part: " + hosts.join());
  assert(part.includes('"usher.ttvnw.net"'), "the playlist host is checked by name");
  assert(!/XMLHttpRequest|sendBeacon|WebSocket|importScripts|\beval\s*\(|new Function|addEventListener|localStorage|indexedDB|\bchrome\.|\bbrowser\./.test(part), "no other API");
  // One message, on the page's own channel: that a covered break ended (catch-up, below).
  // Messages, on the page's own channel only: that a covered break ended (catch-up, below), and the
  // player's clean session for the next page of the channel (kept sessions, below).
  assert((part.match(/postMessage\(/g) || []).length === 1 && part.includes("page.postMessage(data);") && part.includes("new self.BroadcastChannel(tag)"), "one place that sends, to the page's channel only");
  assert((part.match(/\btell\(\{/g) || []).length === 11 && part.includes("tell({ beat: 1 })") && part.includes("tell({ ads: 0 })") && part.includes("tell({ covered: true, at: ads.at, channel })") && part.includes("tell({ behind: true, near: ") && part.includes("tell({ warm: { channel, at: t, urls } })") && part.includes("tell({ turbo })"), "six kinds of message");
  assert(!/Authorization|Device-Id|Client-Integrity|credentials: ?"include"/.test(part), "no identity header");
});

// ---- after a break the pool covered: back to the usual distance from live ----
//
// Measured on 2026-12-09 in real breaks (docs/twitch-ad-breaks-2026-12.md,
// section 7): after a break the pool covered, the player plays about 7 s
// behind the newest video it has, instead of the usual 1 to 2 s, and Twitch's
// player does not catch up by itself. Audio and video stay in step. The page
// part plays the video a little faster (1.1x, as the vendored script does after
// its own reloads) until the usual distance is back. A screen that cannot show 1.1x
// gets one jump instead (below).

const tagOf = (part) => (/\)\(self, "(gk-twitch-[a-z0-9]+)", /.exec(part) || [])[1];
const covered = (w) => w.told.filter((m) => m.data && m.data.covered);

Deno.test("after a break the pool covered, the worker part tells the page one time, on the page's own channel", async () => {
  const twitch = new Twitch({ pod: 180, window: 180 });
  const part = workerPart();
  const w = worker(twitch, part);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  const at = twitch.now;
  await p.poll(240);
  assert(adSegments(p) === 0, "the pool covered the break");
  assert(covered(w).length === 1, "messages: " + covered(w).length);
  const m = covered(w)[0];
  assert(tagOf(part) && m.name === tagOf(part), "on the channel named in the part: " + m.name);
  assert(JSON.stringify(Object.keys(m.data).sort()) === '["at","channel","covered"]' && m.data.covered === true && m.data.channel === "streamer", "only that a covered break ended, when it began, and the channel");
  assert(m.data.at >= at && m.data.at <= at + 4000, "when the break began");
  assert(m.t >= twitch.breakAt + 180000, "sent when the player's own stream is clean again");
  // Two pages have two names: a message never reaches another tab.
  assert(tagOf(workerPart()) !== tagOf(part), "a new name for each page");
});

Deno.test("after a break the vendored script handled, the page is not told (the vendored script reloads the player itself)", async () => {
  // No pool yet: an ad right after the channel opened.
  const early = new Twitch({ pod: 60, window: 60 });
  const w1 = worker(early);
  const p1 = await player(early, w1);
  await p1.poll(4);
  early.startBreak();
  await p1.poll(150);
  assert(covered(w1).length === 0, "no pool, no message");
  // Twitch closes the gap: the pool stops after two bad reads.
  const closed = new Twitch({ oneShot: false, pod: 60, window: 60 });
  const w2 = worker(closed);
  const p2 = await player(closed, w2);
  await p2.poll(120);
  closed.startBreak();
  await p2.poll(150);
  assert(w2.logs.some((l) => /stream script handles it/.test(l)), "the pool stopped");
  assert(covered(w2).length === 0, "pool stopped, no message");
});

// The player's <video>: like the browser's, its speed is a getter and setter on the prototype.
class Video {
  constructor(end) { this.paused = false; this.readyState = 4; this.end = end; this.rate = 1; this.current = 100; this.seeks = []; }
  get playbackRate() { return this.rate; }
  set playbackRate(x) { this.rate = x; }
  get currentTime() { return this.current; }
  set currentTime(x) { this.seeks.push(x); this.current = x; }
  closest(s) { return s === ".persistent-player" && this.small ? {} : null; }
  get buffered() { return { length: 1, start: () => this.start || 0, end: () => this.end }; }
  // Frames that came, and those of them that the screen did not show.
  getVideoPlaybackQuality() { return { totalVideoFrames: this.frames || 0, droppedVideoFrames: this.dropped || 0 }; }
}

// A page with the player's video. Each simulated second the video plays
// `playbackRate` seconds and the stream grows 1 s; the page's timers run.
// `twitch: true`: Twitch's player puts the speed back to 1x whenever it is
// not 1x, as measured on 2026-12-09.
// `hz`: how many pictures a second the screen shows; the stream has 60.
function stage({ usual = 1.2, twitch = false, path = "/streamer", hz = 240 } = {}) {
  let t = T0;
  const timers = [];
  const channels = [];
  const logs = [];
  class BroadcastChannel { constructor(name) { this.name = name; channels.push(this); } postMessage() {} }
  const v = new Video(100 + usual);
  const box = { want: 1, hz }; // the speed Twitch's player wants
  const place = { pathname: path };
  const more = []; // other videos of the page
  const extra = {
    BroadcastChannel,
    document: { querySelectorAll: (s) => (s === "video" ? [v, ...more] : []) },
    location: place,
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    Date: { now: () => t },
    console: { log: (...a) => logs.push(a.join(" ")) },
  };
  const pg = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT }, extra });
  new pg.win.Worker(PLAYER_BLOB);
  const run = (seconds) => {
    for (let i = 0; i < seconds; i++) {
      t += 1000;
      if (!v.paused && v.readyState >= 3) {
        v.current += v.rate;
        v.frames = (v.frames || 0) + Math.round(60 * v.rate);
        v.dropped = (v.dropped || 0) + Math.max(0, Math.round(60 * v.rate) - box.hz);
      }
      v.end += 1;
      for (const x of timers) x.fn();
      if (twitch && v.playbackRate !== box.want) v.playbackRate = box.want;
    }
  };
  const ahead = () => v.end - v.current;
  const tell = (data) => { for (const c of channels) if (typeof c.onmessage === "function") c.onmessage({ data }); };
  // A break of `seconds` that the pool covered, after which the video is `behind` s behind the newest video.
  const coveredBreak = (seconds, behind) => {
    const at = t;
    run(seconds);
    v.end = v.current + behind;
    tell({ covered: true, at, channel: "streamer" });
  };
  return { v, box, place, more, run, ahead, tell, coveredBreak, logs, seeks: v.seeks, channels, timers, pg, now: () => t };
}

Deno.test("catch-up: 7 s further behind after a covered break: 1.1x until the usual distance is back, then 1x; no seek, one line each way", () => {
  const s = stage({ usual: 1.2 });
  // Two listeners on the page's one channel: the catch-up, and the kept sessions (below).
  assert(s.channels.length === 2 && s.timers.length === 1 && s.timers[0].ms === 1000, "two listeners and one timer of 1 s, made with the player's worker");
  assert(s.channels.every((c) => c.name === tagOf(s.pg.made.get(s.pg.created[0].url).text)), "the page listens on the name its worker part uses");
  s.run(120);
  s.coveredBreak(200, 8.2);
  s.run(5);
  assert(s.v.playbackRate === 1, "the player first comes back to its own stream");
  s.run(2);
  assert(s.v.playbackRate === 1.1, "then a little faster: " + s.v.playbackRate);
  let longest = 0;
  for (let i = 0; i < 90 && s.v.playbackRate !== 1; i++) { s.run(1); longest = i + 1; }
  assert(s.v.playbackRate === 1, "normal speed again");
  assert(longest >= 55 && longest <= 70, "about 1 minute at 1.1x for 7 s: " + longest);
  // The usual distance (taken as at least 1.5 s) plus 0.5 s, so the player keeps some video in hand.
  assert(s.ahead() >= 1.9 && s.ahead() <= 2.1, "back to the usual distance plus a little: " + s.ahead().toFixed(2));
  assert(s.seeks.length === 0, "never a seek");
  assert(s.logs.length === 2 && s.logs.every((l) => l.startsWith("[Adgecko] ")), s.logs.join(" | "));
  s.run(300);
  assert(s.v.playbackRate === 1 && s.logs.length === 2, "nothing more until the next covered break");
});

Deno.test("catch-up: close to the usual distance after the break: nothing changes", () => {
  const s = stage({ usual: 1.2 });
  s.run(120);
  s.coveredBreak(150, 2.9);
  s.run(60);
  assert(s.v.playbackRate === 1 && s.logs.length === 0, "1.7 s more is no reason to speed up");
});

Deno.test("catch-up: low latency off (usual distance 6 s): it keeps that distance and goes no closer", () => {
  const near = stage({ usual: 6 });
  near.run(120);
  near.coveredBreak(150, 7.5);
  near.run(60);
  assert(near.v.playbackRate === 1 && near.logs.length === 0, "7.5 s is close to the usual 6 s");
  const far = stage({ usual: 6 });
  far.run(120);
  far.coveredBreak(150, 12);
  far.run(8);
  assert(far.v.playbackRate === 1.1, "12 s is far: faster");
  far.run(80);
  assert(far.v.playbackRate === 1 && far.ahead() >= 6.3 && far.ahead() <= 6.7, "stops at the usual distance: " + far.ahead().toFixed(2));
});

Deno.test("catch-up: Twitch's player puts the speed back at once (measured): the video still plays at 1.1x, and Twitch gets its own speed back at the end", () => {
  const s = stage({ twitch: true });
  s.run(120);
  s.coveredBreak(150, 9);
  s.run(8);
  assert(s.v.rate === 1.1, "held at 1.1x: " + s.v.rate);
  assert(Object.getOwnPropertyDescriptor(s.v, "playbackRate"), "a speed property on this video only, while it runs");
  s.run(10);
  assert(s.v.rate === 1.1, "still 1.1x after Twitch asked for 1x ten times");
  s.box.want = 1.03; // Twitch's own slower catch-up, asked for during ours
  for (let i = 0; i < 90 && Object.getOwnPropertyDescriptor(s.v, "playbackRate"); i++) s.run(1);
  assert(!Object.getOwnPropertyDescriptor(s.v, "playbackRate"), "the property is gone again");
  assert(s.v.rate === 1.03, "at the end Twitch has the speed it asked for last: " + s.v.rate);
  assert(s.ahead() >= 1.9 && s.ahead() <= 2.1, "caught up: " + s.ahead().toFixed(2));
  assert(Object.getOwnPropertyDescriptor(Video.prototype, "playbackRate").set, "the video's own speed setter is not changed");
});

Deno.test("catch-up: a speed chosen on purpose is left alone, and a speed set past the hold ends it without a change", () => {
  for (const rate of [0.5, 1.5, 2]) {
    const s = stage();
    s.run(120);
    s.coveredBreak(150, 9);
    s.v.rate = rate;
    s.run(60);
    assert(s.v.rate === rate && s.logs.length === 0 && !Object.getOwnPropertyDescriptor(s.v, "playbackRate"), "not touched: " + rate);
  }
  const past = stage();
  past.run(120);
  past.coveredBreak(150, 9);
  past.run(10);
  Object.getOwnPropertyDescriptor(Video.prototype, "playbackRate").set.call(past.v, 1.25);
  past.run(3);
  assert(past.v.rate === 1.25 && !Object.getOwnPropertyDescriptor(past.v, "playbackRate"), "1.25 stays, the hold is gone");
});

Deno.test("catch-up: a speed the viewer picks in the player's menu during the catch-up applies at once and ends it", () => {
  for (const pick of [0.5, 0.75, 1.25, 1.5, 2]) {
    const s = stage({ twitch: true });
    s.run(120);
    s.coveredBreak(150, 9);
    s.run(8);
    assert(s.v.rate === 1.1, "running at 1.1x");
    // The menu: Twitch's player sets the speed and from then on wants it.
    s.box.want = pick;
    s.v.playbackRate = pick;
    assert(s.v.rate === pick, "the picked speed plays at once: " + pick + " -> " + s.v.rate);
    assert(!Object.getOwnPropertyDescriptor(s.v, "playbackRate"), "the hold is gone: " + pick);
    s.run(30);
    assert(s.v.rate === pick, "and it stays: " + pick + " -> " + s.v.rate);
    assert(s.logs.length === 2 && /speed/.test(s.logs[1]), "one line says why it stopped: " + s.logs[1]);
  }
});

Deno.test("catch-up: it ends when another channel or a video is opened", () => {
  for (const [path, goes] of [["/other_streamer", false], ["/videos/2400000009", false], ["/directory", true], ["/streamer/about", true]]) {
    const s = stage();
    s.run(90);
    s.coveredBreak(60, 16);
    s.run(8);
    s.place.pathname = path;
    s.v.end = s.v.current + 27;
    s.run(3);
    assert((s.v.playbackRate === 1.1) === goes, path + ": " + s.v.playbackRate);
  }
});

Deno.test("catch-up: a pause, a stall or the time limit end it at once, at normal speed", () => {
  const paused = stage();
  paused.run(120);
  paused.coveredBreak(150, 9);
  paused.run(10);
  paused.v.paused = true;
  paused.run(1);
  assert(paused.v.playbackRate === 1, "pause: normal speed");
  paused.v.paused = false;
  paused.run(60);
  assert(paused.v.playbackRate === 1, "and it does not start again by itself");
  const stall = stage();
  stall.run(120);
  stall.coveredBreak(150, 9);
  stall.run(10);
  stall.v.readyState = 2;
  stall.run(1);
  assert(stall.v.playbackRate === 1, "stall: normal speed");
  const endless = stage();
  endless.run(120);
  endless.coveredBreak(150, 9);
  endless.run(8);
  assert(endless.v.playbackRate === 1.1, "running");
  for (let i = 0; i < 200; i++) { endless.v.end += 0.1; endless.run(1); } // the stream grows as fast as it is played
  assert(endless.v.playbackRate === 1, "never more than 2 minutes at 1.1x");
  const gone = stage();
  gone.run(120);
  gone.coveredBreak(150, 9);
  gone.run(8);
  Object.defineProperty(gone.v, "buffered", { get: () => ({ length: 0 }) });
  gone.run(1);
  assert(gone.v.playbackRate === 1, "no buffer left: normal speed");
});

Deno.test("catch-up: a break right after opening (no usual distance known yet) and messages of another shape change nothing", () => {
  const s = stage();
  s.run(3);
  s.coveredBreak(150, 9);
  s.run(30);
  assert(s.v.playbackRate === 1 && s.logs.length === 0, "no known distance: nothing");
  const m = stage();
  m.run(120);
  m.v.end += 7;
  for (const data of [null, "covered", { covered: "yes", at: 1 }, { covered: true }, { covered: true, at: "x" }]) m.tell(data);
  m.run(30);
  assert(m.v.playbackRate === 1 && m.logs.length === 0, "ignored");
});

// ---- after the recording: back to live too (2026-12-24) ----
//
// The recording ends 20 to 32 s behind live, and the live stream goes on right behind it, so
// nothing is left out. Until 0.3.33 the player stayed that far behind for the whole visit.

const behind = (w) => w.told.filter((m) => m.data && m.data.behind);

for (const [prefetch, near] of [[true, 3], [false, 6]]) {
  Deno.test("after a start on the recording, the page is told one time when the live stream has taken over, with the distance to go to: " + near + " s", async () => {
    const twitch = new Twitch({ ...STARTS, prefetch, recording: "clean" });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(30);
    assert(p.text.includes("/recording/") && behind(w).length === 0, "not while the recording is shown: it needs the distance");
    await p.poll(300);
    assert(p.text.includes("s1_1080p60_"), "live now");
    assert(behind(w).length === 1, "messages: " + behind(w).length);
    const live = p.texts.findIndex((t) => t.includes("s1_1080p60_"));
    assert(p.texts.slice(live).every((t) => !t.includes("/recording/")), "no way back to the recording after the message");
    assert(JSON.stringify(behind(w)[0].data) === JSON.stringify({ behind: true, near, channel: "streamer" }), "what it says: " + JSON.stringify(behind(w)[0].data));
    assert(covered(w).length === 0, "and no covered break");
  });
}

Deno.test("after a break in the first seconds that the recording covered, the page is told too; without a recording it is not", async () => {
  for (const [recording, count] of [["clean", 1], [null, 0]]) {
    const twitch = new Twitch({ recording, pod: 60, window: 60, fresh: true, prefetch: true });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(8);
    twitch.startBreak();
    await p.poll(300);
    assert(behind(w).length === count, "recording " + recording + ": " + behind(w).length + " messages");
  }
});

Deno.test("back to live after the recording: 27 s behind, 1.1x until the told distance, no seek, also longer than 2 minutes and against Twitch's own speed", () => {
  const s = stage({ usual: 27, twitch: true });
  s.run(40);
  s.tell({ behind: true, near: 3, channel: "streamer" });
  s.run(7);
  assert(s.v.rate === 1.1, "a little faster: " + s.v.rate);
  let seconds = 0;
  while (Object.getOwnPropertyDescriptor(s.v, "playbackRate") && seconds < 600) { s.run(1); seconds++; }
  assert(seconds >= 220 && seconds <= 250, "24 s at 0.1 s each second: " + seconds);
  assert(s.v.rate === 1 && s.ahead() >= 2.9 && s.ahead() <= 3.1, "normal speed, " + s.ahead().toFixed(2) + " s behind the newest video");
  assert(s.seeks.length === 0, "never a seek");
  assert(s.logs.length === 2 && /behind live after the recording than usual/.test(s.logs[0]), s.logs.join(" | "));
});

Deno.test("back to live after the recording: a pause, a speed the viewer picks and the time limit end it; close to live nothing changes", () => {
  const start = () => { const s = stage({ usual: 27 }); s.run(5); s.tell({ behind: true, near: 3, channel: "streamer" }); s.run(8); assert(s.v.playbackRate === 1.1, "running"); return s; };
  const paused = start();
  paused.v.paused = true;
  paused.run(1);
  assert(paused.v.playbackRate === 1, "pause: normal speed");
  const picked = start();
  picked.v.playbackRate = 1.5;
  picked.run(5);
  assert(picked.v.playbackRate === 1.5, "the viewer's speed stays");
  const endless = start();
  for (let i = 0; i < 420; i++) { endless.v.end += 0.1; endless.run(1); }
  assert(endless.v.playbackRate === 1, "never more than 6 minutes");
  const close = stage({ usual: 4 });
  close.run(5);
  close.tell({ behind: true, near: 3, channel: "streamer" });
  close.run(30);
  assert(close.v.playbackRate === 1 && close.logs.length === 0, "1 s more is no reason");
  const odd = stage({ usual: 27 });
  odd.run(5);
  for (const data of [{ behind: true }, { behind: true, near: "3", channel: "streamer" }, { behind: true, near: 0, channel: "streamer" }, { behind: 1, near: 3, channel: "streamer" }, { behind: true, near: 3 }]) odd.tell(data);
  odd.run(30);
  assert(odd.v.playbackRate === 1 && odd.logs.length === 0, "messages of another shape are ignored");
});

Deno.test("back to live after the recording: a pause or a stall only interrupts it, also when it comes at the first look", () => {
  const faster = (s) => Object.getOwnPropertyDescriptor(s.v, "playbackRate") !== undefined;
  const stop = { pause: (v, on) => { v.paused = on; }, stall: (v, on) => { v.readyState = on ? 1 : 4; } };
  for (const [what, set] of Object.entries(stop)) {
    for (const [when, wait] of [["at the first look", 3], ["in the run", 30]]) {
      const s = stage({ usual: 27 });
      s.run(5);
      s.tell({ behind: true, near: 3, channel: "streamer" });
      s.run(wait);
      set(s.v, true);
      s.run(5);
      assert(!faster(s) && s.v.playbackRate === 1, what + " " + when + ": normal speed");
      s.v.end = s.v.current + 25; // Twitch loads again where it was
      set(s.v, false);
      s.run(12);
      assert(faster(s), what + " " + when + ": it goes on");
      s.run(330);
      assert(!faster(s) && s.ahead() <= 3.1, what + " " + when + ": back to live, " + s.ahead().toFixed(1));
    }
  }
  const live = stage({ usual: 27 });
  live.run(5);
  live.tell({ behind: true, near: 3, channel: "streamer" });
  live.run(30);
  live.v.paused = true;
  live.run(20);
  live.v.end = live.v.current + 2; // the viewer's pause and play: Twitch starts at live
  live.v.paused = false;
  live.run(60);
  assert(!faster(live) && live.ahead() > 1.9, "nothing to do then");
});

Deno.test("back to live after the recording: an ad break in the run ends it, and the catch-up after the break goes to the usual distance, not to the one of before the break", () => {
  const s = stage({ usual: 27 });
  s.run(5);
  s.tell({ behind: true, near: 3, channel: "streamer" });
  s.run(40);
  const at = s.now();
  s.run(30);
  s.v.end = s.v.current + 2.8; // just before a prepared session brings its 10 s
  s.run(1);
  assert(s.v.playbackRate === 1, "near live for a moment");
  s.v.end = s.v.current + 16;
  s.run(120);
  s.tell({ covered: true, at });
  s.run(8);
  assert(s.v.playbackRate === 1.1, "faster again");
  s.run(200);
  assert(s.v.playbackRate === 1 && s.ahead() <= 3.1, "back to live: " + s.ahead().toFixed(1));
});

Deno.test("back to live after the recording: once it is done, a later covered break goes back to the distance from before that break", () => {
  const s = stage({ usual: 27 });
  s.run(5);
  s.tell({ behind: true, near: 3, channel: "streamer" });
  s.run(400);
  assert(s.v.playbackRate === 1 && s.ahead() <= 3.1, "back to live");
  s.v.end = s.v.current + 6; // the viewer switched low latency off
  s.run(600);
  s.coveredBreak(60, 13);
  s.run(200);
  assert(s.v.playbackRate === 1 && s.ahead() >= 6.3 && s.ahead() <= 6.7, "the usual 6 s: " + s.ahead().toFixed(1));
  assert(/6\.5 s farther behind live than before the ad break/.test(s.logs.at(-2)), s.logs.at(-2));
});

Deno.test("back to live after the recording: an ad break in the run and then a stall: it still goes on", () => {
  const s = stage({ usual: 27 });
  s.run(5);
  s.tell({ behind: true, near: 3, channel: "streamer" });
  s.run(40);
  const at = s.now();
  s.v.end = s.v.current + 2.8;
  s.run(1);
  s.v.end = s.v.current + 20;
  s.run(120);
  s.tell({ covered: true, at });
  s.run(8);
  s.v.readyState = 1;
  s.run(1);
  s.v.readyState = 4;
  s.run(300);
  assert(s.v.playbackRate === 1 && s.ahead() <= 3.1, "back to live: " + s.ahead().toFixed(1));
});

Deno.test("back to live after the recording: the small player is closed on the home page, and the page's own video plays: it keeps its speed", () => {
  const s = stage({ usual: 27 });
  s.run(5);
  s.tell({ behind: true, near: 3, channel: "streamer" });
  s.run(20);
  s.place.pathname = "/";
  s.v.small = true;
  s.run(5);
  const other = new Video(109);
  s.more.push(other);
  s.v.paused = true;
  s.run(60);
  assert(other.playbackRate === 1 && s.v.playbackRate === 1, "speeds: " + other.playbackRate + ", " + s.v.playbackRate);
});

Deno.test("back to live after the recording: not for another channel or a video opened meanwhile, but for the same stream in the small player", () => {
  for (const [path, goes] of [["/videos/2400000009", false], ["/other_streamer", false], ["/other_streamer/about", false], ["/directory", true], ["/directory/following", true], ["/", true], ["/search", true], ["/settings/profile", true], ["/streamer/about", true], ["/Streamer/", true], ["/popout/streamer/player", true]]) {
    for (const wait of [2, 20]) {
      const s = stage({ usual: 27, path: "/streamer" });
      s.run(5);
      s.tell({ behind: true, near: 3, channel: "streamer" });
      s.run(wait);
      s.place.pathname = path;
      s.v.small = !path.toLowerCase().includes("streamer");
      s.run(15);
      assert((s.v.playbackRate === 1.1) === goes, path + " after " + wait + " s: " + s.v.playbackRate);
    }
  }
});

// ---- a screen that cannot show 1.1x (measured 2026-12-27) ----
//
// At 60 pictures a second the screen has no room for the 66 of 1.1x: about one in
// eleven is left out, 6 times a second, for as long as it runs. In Twitch's real
// player one jump within the loaded video holds the picture for about 65 ms.

Deno.test("catch-up on a screen of 60 Hz: 1.1x leaves pictures out, so one jump brings the usual distance back", () => {
  for (const hz of [59, 60]) for (const [name, start, target] of [
    ["after a break", (s) => { s.run(120); s.coveredBreak(200, 8.2); }, 2],
    ["after the recording", (s) => { s.v.end = s.v.current + 27; s.run(5); s.tell({ behind: true, near: 3, channel: "streamer" }); }, 3],
  ]) {
    const s = stage({ twitch: true, hz });
    start(s);
    let faster = 0;
    for (let i = 0; i < 60; i++) { s.run(1); if (s.v.rate === 1.1) faster++; }
    const label = name + " at " + hz + " Hz: ";
    assert(s.seeks.length === 1, label + "one jump: " + s.seeks.length);
    assert(faster <= 3, label + "seconds at 1.1x: " + faster);
    assert(s.v.rate === 1 && !Object.getOwnPropertyDescriptor(s.v, "playbackRate"), label + "normal speed");
    assert(Math.abs(s.ahead() - target) < 0.05, label + s.ahead().toFixed(2) + " s behind the newest video");
    assert(s.logs.length === 2 && /jump/.test(s.logs[1]), label + s.logs.join(" | "));
    // The next break of this page: the jump at once.
    s.coveredBreak(100, 12);
    faster = 0;
    for (let i = 0; i < 60; i++) { s.run(1); if (s.v.rate === 1.1) faster++; }
    assert(s.seeks.length === 2 && faster === 0 && s.ahead() < 4, label + "next break: " + s.seeks.length + " jumps, " + faster + " s at 1.1x, " + s.ahead().toFixed(2));
  }
});

Deno.test("catch-up on a screen of 60 Hz: no jump in an ad break, where the player needs its distance; after the break one jump", () => {
  // In a break a prepared session brings 10 s of video at once, and then nothing for 10 s.
  for (const shown of [0, 40, 44, 48]) for (const known of [false, true]) {
    const s = stage({ usual: 27, twitch: true, hz: 60 });
    if (known) { // this page jumped before
      s.run(5);
      s.tell({ behind: true, near: 3, channel: "streamer" });
      s.run(20);
      assert(s.seeks.length === 1, "known");
      s.v.end = s.v.current + 27;
    }
    const before = s.seeks.length;
    s.pg.win.document.hidden = shown > 0;
    s.run(5);
    s.tell({ behind: true, near: 3, channel: "streamer" });
    s.run(shown ? (known ? 3 : 30) : 3);
    const at = s.now();
    s.tell({ ads: at + 60000 });
    let stood = 0;
    for (let i = 0; i < 60; i++) {
      if (i === shown) s.pg.win.document.hidden = false;
      s.v.end -= 1; // run() lets the stream grow each second
      if (i % 10 === 0) s.v.end += 10;
      s.v.readyState = s.ahead() > 0.5 ? 4 : 2;
      if (s.v.readyState < 3) stood++;
      s.run(1);
    }
    const label = "shown at " + shown + (known ? ", known" : "") + ": ";
    assert(s.seeks.length === before && stood === 0, label + (s.seeks.length - before) + " jumps in the break, " + stood + " s of standstill");
    s.v.readyState = 4;
    s.v.end = s.v.current + 14;
    s.tell({ covered: true, at, channel: "streamer" });
    s.tell({ ads: 0 });
    s.run(5);
    assert(s.seeks.length === before, label + "not before the player is on its own stream again");
    s.run(12);
    assert(s.seeks.length === before + 1 && s.ahead() < 3.1 && s.v.rate === 1, label + "after it: " + (s.seeks.length - before) + " jumps, " + s.ahead().toFixed(1));
  }
  // The word that the break is over never comes (another player took over): not for good.
  const lost = stage({ usual: 27, hz: 60 });
  lost.tell({ ads: lost.now() + 30000 });
  lost.run(200);
  lost.tell({ behind: true, near: 3, channel: "streamer" });
  lost.run(12);
  assert(lost.seeks.length === 1, "a break of 30 s does not hold it back after 200 s");
});

Deno.test("the worker part tells the page when a break begins and when it is over", async () => {
  const twitch = new Twitch({ pod: 60, window: 60 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  twitch.startBreak();
  await p.poll(120);
  const ads = w.told.filter((m) => m.data && "ads" in m.data);
  assert(ads.length === 2 && ads[0].data.ads > ads[0].t && ads[1].data.ads === 0 && ads[1].t - ads[0].t >= 50000, JSON.stringify(ads));
});

Deno.test("catch-up: no jump when the screen shows 1.1x, for one bad second, in a hidden tab, or outside the loaded video", () => {
  const start = (more) => { const s = stage(more); s.run(120); s.coveredBreak(200, 8.2); s.run(7); assert(s.v.rate === 1.1, "running"); return s; };
  const fast = start({ hz: 75 });
  fast.run(90);
  assert(fast.seeks.length === 0 && fast.v.rate === 1, "75 Hz");
  const once = start();
  for (let i = 0; i < 5; i++) { once.v.dropped += 20; once.run(2); }
  once.run(90);
  assert(once.seeks.length === 0, "single bad seconds");
  const hidden = start({ hz: 60 });
  hidden.pg.win.document.hidden = true;
  hidden.run(20);
  assert(hidden.seeks.length === 0 && hidden.v.rate === 1.1, "hidden: nobody sees it");
  hidden.pg.win.document.hidden = false;
  hidden.run(4);
  assert(hidden.seeks.length === 1 && hidden.v.rate === 1, "and seen again: one jump");
  const gap = start({ hz: 60 });
  gap.v.start = gap.v.end + 100; // the place to go to is not loaded
  gap.run(10);
  assert(gap.seeks.length === 0 && gap.v.rate === 1.1, "not loaded: 1.1x goes on");
  const old = start({ hz: 60 });
  old.v.getVideoPlaybackQuality = undefined;
  old.run(90);
  assert(old.seeks.length === 0 && old.v.rate === 1, "a browser that does not count them: 1.1x as before");
});

Deno.test("catch-up: without BroadcastChannel, timers or a document the page part does nothing more than before", () => {
  const p = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT } });
  const made = new p.win.Worker(PLAYER_BLOB);
  assert(made.url.startsWith("blob:") && p.made.get(made.url).text.endsWith(VENDOR_WORKER_TEXT), "the pool is still put in");
});

// ---- a reload of a channel with prerolls: the stream of the last page ----
//
// Measured on 2026-12-16 (docs/twitch-ad-breaks-2026-12.md, section 10): on a
// channel with prerolls each new session starts with an ad of 30 s, on every
// player type. A reload makes a new session, so the wait starts again. The
// player's session of the page before is past its ad, and its reads are
// clean. The worker part tells the page that session; the page keeps it under
// "gk.twitch.warm" and gives it to the next player's worker.

// A page whose channel listeners get the worker part's messages, with the model's clock.
function linkedPage(twitch, ls) {
  const listeners = [];
  class BroadcastChannel { constructor(name) { this.name = name; listeners.push(this); } postMessage() {} }
  const pg = page({ ls, blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT }, extra: { BroadcastChannel, Date: { now: () => twitch.now } } });
  new pg.win.Worker(PLAYER_BLOB);
  const text = pg.made.get(pg.created[0].url).text;
  const part = text.slice(0, text.indexOf(VENDOR_WORKER_TEXT));
  const w = worker(twitch, part);
  // The worker's messages reach the page's listeners of the same name.
  w.deliver = () => {
    for (const m of w.told.splice(0)) for (const c of listeners) if (c.name === m.name && typeof c.onmessage === "function") c.onmessage({ data: m.data });
  };
  return { pg, part, w };
}

Deno.test("reload on a channel with prerolls: the new page shows the last page's session from its first request, no ad, no gap, and moves to its own stream after its ad", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const ls = storage();
  const one = linkedPage(twitch, ls);
  const p1 = await player(twitch, one.w);
  await p1.poll(90); // its own ad, and the 30 s its marker stays listed
  one.w.deliver();
  const kept = JSON.parse(ls.getItem("gk.twitch.warm"));
  assert(kept && kept.streamer && kept.streamer.urls.length === 3 && kept.streamer.urls.every(([, u]) => u.includes("/s1_")), "the player's own session is kept: " + ls.getItem("gk.twitch.warm"));
  // The reload, 20 s later.
  twitch.now += 20000;
  const two = linkedPage(twitch, ls);
  assert(/"streamer":\{"at":\d+,"urls":/.test(two.part), "the new worker gets the kept session in its start text");
  const p2 = await player(twitch, two.w);
  const own = [...twitch.sessions.values()].at(-1);
  assert(own.token.viewer, "the new page has a session of its own");
  await p2.poll(80);
  assert(twitch.requests.find((r) => r.kind === "playlist" && r.session === own).ads, "Twitch gave the new session its own preroll");
  assert(adSegments(p2) === 0 && p2.problems.length === 0, "no ad and no gap: " + adSegments(p2) + " ad segments, " + p2.problems.join("; "));
  assert(p2.texts[0].includes("/s1_") && p2.longestWait <= 4000, "the first answer is the last page's session, and video keeps coming: longest wait " + p2.longestWait + " ms");
  assert(p2.text.includes("/" + own.id + "_"), "after its ad the player gets its own stream again");
  assert(two.w.logs.filter((l) => /a kept stream is shown/.test(l)).length === 1, "one console line: " + two.w.logs.join(" | "));
  assert(covered(two.w).length === 0, "no catch-up after the start (the player started on that session)");
});

Deno.test("reload on a channel with prerolls: without a kept session, or with an old, foreign or broken one, the ad passes to the vendored script as before", async () => {
  const good = (t) => ({ streamer: { at: t, urls: [["1080p60 avc1", WEAVER + "s1_1080p60.m3u8"]] } });
  const cases = {
    none: () => null,
    old: (t) => good(t - 9 * 60000),
    future: (t) => good(t + 60000),
    otherChannel: (t) => ({ another: good(t).streamer }),
    otherHost: (t) => ({ streamer: { at: t, urls: [["1080p60 avc1", "https://evil.example/s1_1080p60.m3u8"]] } }),
    http: (t) => ({ streamer: { at: t, urls: [["1080p60 avc1", WEAVER.replace("https:", "http:") + "s1_1080p60.m3u8"]] } }),
    notJson: () => "{not json",
    array: () => [1, 2],
  };
  for (const [name, make] of Object.entries(cases)) {
    const twitch = new Twitch({ preroll: 30 });
    // A finished session s1 that would be clean.
    twitch.sessions.set("s1", { id: "s1", token: { viewer: true }, born: twitch.now - 600000, reads: 5, pod: null, main: true, offset: 0 });
    const value = make(twitch.now);
    const ls = storage(value == null ? {} : { "gk.twitch.warm": typeof value === "string" ? value : JSON.stringify(value) });
    const { w } = linkedPage(twitch, ls);
    const p = await player(twitch, w);
    await p.poll(6);
    assert(MARKS.test(p.texts[0]) && !p.texts.some((t) => t.includes("/s1_")), name + ": the player's own ad playlist passes");
    assert(!twitch.requests.some((r) => r.url.includes("/s1_")), name + ": the kept address is not read");
  }
});

Deno.test("kept sessions: the page keeps at most 16 channels for 8 minutes, the newest first; the worker tells it at most once a minute, never for an ad-free viewer", async () => {
  const twitch = new Twitch();
  const ls = storage();
  const { w } = linkedPage(twitch, ls);
  const p = await player(twitch, w);
  await p.poll(180);
  const warm = w.told.filter((m) => m.data && m.data.warm);
  assert(warm.length === 3 && warm[1].t - warm[0].t >= 60000, "once a minute: " + warm.map((m) => m.t - T0).join());
  w.deliver();
  // 18 more channels in 6 minutes: only the 16 newest stay; then all are 8 minutes old.
  const listeners = linkedPage(twitch, ls);
  for (let i = 0; i < 18; i++) {
    twitch.now += 20000;
    listeners.w.told.push({ name: tagOf(listeners.part), data: { warm: { channel: "c" + i, at: twitch.now, urls: [["720p60 avc1", WEAVER + "x_720p60.m3u8"]] } } });
    listeners.w.deliver();
  }
  const kept = Object.keys(JSON.parse(ls.getItem("gk.twitch.warm")));
  assert(kept.length === 16 && kept.includes("c17") && !kept.includes("streamer") && !kept.includes("c0") && !kept.includes("c1"), "the 16 newest: " + kept.join());
  twitch.now += 8 * 60000;
  const late = linkedPage(twitch, ls);
  assert(/, \{\}\);\n$/.test(late.part), "all too old: the next worker gets none");
  // An ad-free viewer: no session is kept.
  const free = new Twitch();
  const f = linkedPage(free, storage());
  const fp = await player(free, f.w, { token: { hide_ads: true } });
  await fp.poll(120);
  assert(!f.w.told.some((m) => m.data && m.data.warm), "nothing told for an ad-free viewer");
});

Deno.test("kept sessions: a disabled storage getter still gives the player a working pool", () => {
  const p = page({ blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT } });
  const host = { ...p.win, Worker: p.NativeWorker };
  // In a sandboxed document even looking up localStorage can throw.
  new Function("window", "with (window) {\n" + prelude + "\n}")(Object.defineProperty(host, "localStorage", {
    get() { throw new Error("storage disabled"); },
  }));
  const worker = new host.Worker(PLAYER_BLOB);
  assert(p.made.get(worker.url)?.text.includes("function pool("), "blocked storage must not disable the pool");
});

Deno.test("kept sessions: remove expired addresses on access and after the last clean update", () => {
  const twitch = new Twitch();
  const key = "gk.twitch.warm";
  const urls = [["720p60 avc1", WEAVER + "x_720p60.m3u8"]];
  const ls = storage({ [key]: JSON.stringify({
    stale: { at: twitch.now - 480000, urls }, good: { at: twitch.now, urls },
  }), unrelated: "keep" });
  const { pg, part, w } = linkedPage(twitch, ls);
  assert(Object.keys(JSON.parse(ls.getItem(key))).join() === "good", "stale address still persisted");
  twitch.now += 60000;
  w.told.push({ name: tagOf(part), data: { warm: { channel: "good", at: twitch.now, urls } } });
  w.deliver();
  const first = pg.later.find((t) => t.ms === 480000);
  assert(first, "expiry timer missing");
  twitch.now += 420000;
  first.fn();
  assert(JSON.parse(ls.getItem(key)).good.at === twitch.now - 420000, "newer session removed by old timer");
  twitch.now += 60000;
  for (const t of pg.later.slice()) if (t.ms >= 60000) t.fn();
  assert(ls.getItem(key) === null && ls.getItem("unrelated") === "keep", "expiry should remove only playlist storage");
});

// ---- the channels the viewer can see: a session is prepared before the click ----
//
// Measured on 2026-12-21 (docs/twitch-ad-breaks-2026-12.md, section 12): of 110
// channels 31 started each new session with an ad. A session that had its ad and
// was then left alone was clean at its next read on 30 of 30 channels, and Twitch
// keeps one worker for all channels opened inside the page.

// A Twitch page with links, its timers, and one bus for the messages of the page and its worker.
function directory(twitch, { cards = [], sidebar = [], path = "/directory/category/game", host = "www.twitch.tv", ls = storage(), extra = {} } = {}) {
  const open = [];
  class BroadcastChannel {
    constructor(name) { this.name = name; open.push(this); }
    postMessage(data) { for (const c of open) if (c !== this && c.name === this.name && typeof c.onmessage === "function") c.onmessage({ data: structuredClone(data) }); }
  }
  const view = { cards, sidebar, below: new Set() };
  const link = (name) => ({
    getAttribute: () => "/" + name,
    getBoundingClientRect: () => (view.below.has(name) ? { top: 900, bottom: 940, left: 0, right: 200, width: 200, height: 40 } : { top: 100, bottom: 140, left: 0, right: 200, width: 200, height: 40 }),
  });
  const timers = [];
  const document = {
    hidden: false,
    querySelectorAll: (q) => (q === "video" ? [] : q.startsWith("article") ? view.cards.map(link) : q.includes("side-nav-bar") ? view.sidebar.map(link) : []),
  };
  const seen = [];
  const pg = page({ ls, blobs: { [PLAYER_BLOB]: VENDOR_WORKER_TEXT }, extra: {
    BroadcastChannel, document, innerWidth: 1280, innerHeight: 800, location: { hostname: host, pathname: path }, AbortSignal,
    Date: { now: () => twitch.now }, console: { log() {} },
    setInterval: (fn, ms) => { timers.push({ fn, ms, due: twitch.now + ms }); return timers.length; },
    fetch: (url, init) => { seen.push({ url, init, t: twitch.now }); return twitch.fetch(url, init); },
    ...extra,
  } });
  const d = { pg, ls, view, document, seen, win: pg.win };
  d.pass = async (secondsToPass) => {
    for (let i = 0; i < secondsToPass; i++) {
      twitch.now += 1000;
      for (const t of timers) if (twitch.now >= t.due) { t.due = twitch.now + Math.max(t.ms, d.slowest || 0); t.fn(); }
      for (let k = 0; k < 12; k++) await new Promise((ok) => setImmediate(ok));
    }
  };
  d.startWorker = () => {
    new pg.win.Worker(PLAYER_BLOB);
    const text = pg.made.get(pg.created.at(-1).url).text;
    return worker(twitch, text.slice(0, text.indexOf(VENDOR_WORKER_TEXT)), BroadcastChannel);
  };
  d.kept = () => JSON.parse(ls.getItem("gk.twitch.warm") || "{}");
  d.tried = () => d.seen.filter((r) => r.url === GQL && JSON.parse(r.init.body).operationName === "PlaybackAccessToken").map((r) => JSON.parse(r.init.body).variables.login);
  return d;
}

Deno.test("seen channels: a card in view for 80 s, then a click with the worker of the page running since before: the live stream from the first request, no ad, no stop", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(80);
  assert(d.seen.length === 4, "one question, one token, one master playlist, one read: " + d.seen.length);
  assert(d.seen.every((r) => r.init.credentials === "omit" && !/Authorization|Device|Integrity/i.test(JSON.stringify(r.init.headers || {}))), "without account");
  const p = await player(twitch, w);
  await p.poll(90);
  assert(adSegments(p) === 0 && p.problems.length === 0 && p.longestWait <= 4000, adSegments(p) + " ad segments, " + p.problems.join("; ") + ", longest wait " + p.longestWait);
  assert(p.texts[0].includes("/s1_") && !p.text.includes("/s1_"), "the prepared session first, the player's own one after its ad");
  assert(recordingRequests(twitch, "recording id") === 0, "no recording needed");
});

Deno.test("seen channels: a click before the prepared session is past its ad changes nothing for the vendored script", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(30);
  const p = await player(twitch, w);
  await p.poll(4);
  assert(MARKS.test(p.texts[0]) && !p.texts.some((t) => t.includes("/s1_")), "the ad playlist passes");
});

Deno.test("seen channels: only live channels without a recording for everyone are tried, each once in 8 minutes", async () => {
  const twitch = new Twitch({ preroll: 30, channels: { offline: { live: false }, gone: { missing: true }, recorded: { recording: true }, members: { recording: true, restricted: true }, noad: { free: true } } });
  const d = directory(twitch, { cards: ["Recorded", "members", "offline", "directory"], sidebar: ["noad", "gone", "members"] });
  await d.pass(300);
  assert(d.tried().sort().join() === "members,noad", "tried: " + d.tried().join());
  assert(d.seen.filter((r) => r.url === GQL && JSON.parse(r.init.body).variables?.logins).length === 1, "one question for all of them");
  assert(Object.keys(d.kept()).join() === "members", "only a session that had its ad is kept");
  await d.pass(400);
  assert(d.tried().filter((c) => c === "noad").length === 2, "after 8 minutes a channel without an ad is looked at again");
});

Deno.test("seen channels: a link must be in view at three looks; a hidden tab, another host, a frame and the open channel prepare nothing", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["below", "passing"] });
  d.view.below.add("below");
  await d.pass(2);
  d.view.cards = ["below"];
  await d.pass(30);
  assert(d.seen.length === 0, "nothing asked for a link out of view or scrolled past");
  d.view.below.clear();
  d.document.hidden = true;
  await d.pass(30);
  assert(d.seen.length === 0, "nothing in a hidden tab");
  d.document.hidden = false;
  await d.pass(12);
  assert(d.tried().join() === "below", "in view now: " + d.tried().join());
  const other = directory(twitch, { cards: ["x1"], host: "player.twitch.tv" });
  await other.pass(30);
  const watching = directory(twitch, { sidebar: ["streamer"], path: "/streamer" });
  await watching.pass(30);
  assert(other.seen.length === 0 && watching.seen.length === 0, "another host, and the channel that is open");
});

Deno.test("seen channels: at most 20 channels are tried in 8 minutes, also when the links change all the time", async () => {
  const twitch = new Twitch({ preroll: 30, channels: Object.fromEntries(Array.from({ length: 200 }, (_, i) => ["c" + i, { free: true }])) });
  const d = directory(twitch);
  for (let i = 0; i < 40; i++) {
    d.view.cards = Array.from({ length: 5 }, (_, k) => "c" + (i * 5 + k));
    await d.pass(9);
  }
  assert(d.tried().length === 20, "tries: " + d.tried().length);
  assert(d.seen.length <= 120, "requests in 6 minutes: " + d.seen.length);
});

Deno.test("seen channels: with 8 prepared channels in view no ninth is prepared, so none pushes out another", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: Array.from({ length: 12 }, (_, i) => "c" + i) });
  await d.pass(200);
  assert(d.tried().length === 8 && Object.keys(d.kept()).length === 8, d.tried().length + " tried");
});

Deno.test("seen channels: a viewer with Turbo: the worker says so and nothing more is prepared; an ad channel later starts it again", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { sidebar: ["c1"], path: "/streamer" });
  const w = d.startWorker();
  await player(twitch, w, { token: { hide_ads: true, turbo: true } });
  await d.pass(60);
  assert(d.seen.length === 0, "requests for a viewer with Turbo: " + d.seen.length);
  twitch.o.channel = "other_streamer";
  await player(twitch, w);
  await d.pass(20);
  assert(d.tried().join() === "c1", "this channel has ads for the viewer: " + d.tried().join());
});

Deno.test("seen channels: a kept session in view is renewed by one read after 6 minutes; one that has ads or is gone is dropped", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["c1"] });
  await d.pass(80);
  const first = d.kept().c1;
  await d.pass(400);
  const second = d.kept().c1;
  assert(second && second.at > first.at && second.urls[0][1] === first.urls[0][1] && d.seen.length === 5, "the same session, a new time, one read: " + d.seen.length);
  await d.pass(800);
  assert(d.kept().c1.urls[0][1] === first.urls[0][1] && twitch.now - d.kept().c1.at < 480000, "still kept after 20 minutes in view");
  twitch.sessions.delete("s1");
  twitch.sessions.set("dead", {}); // the next session gets a new name
  await d.pass(364);
  assert(d.kept().c1 === undefined || d.kept().c1.urls[0][1] !== first.urls[0][1], "a dead session is not kept");
});

// Measured on 2027-01-01 (docs/twitch-ad-breaks-2026-12.md, section 16): a session that is left
// alone for 12 minutes or more gets an ad again, one that is read each 5 to 8 minutes does not.
Deno.test("seen channels: a channel out of view stays ready for an hour, then its session is let go", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["c1"] });
  await d.pass(80);
  const first = d.kept().c1.urls[0][1];
  d.view.cards = [];
  await d.pass(3000);
  assert(d.kept().c1 && d.kept().c1.urls[0][1] === first && d.tried().length === 1, "the same session after 50 minutes out of view");
  assert(d.seen.length <= 4 + 9, "one read each 6 minutes: " + d.seen.length);
  await d.pass(1200);
  const asked = d.seen.length;
  assert(!d.kept().c1, "not kept for more than about an hour");
  await d.pass(600);
  assert(d.seen.length === asked, "nothing more is asked about it");
});

Deno.test("seen channels: in a hidden tab, where a timer runs once a minute, all 8 channels stay ready and no new one is prepared", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: Array.from({ length: 8 }, (_, i) => "c" + i) });
  await d.pass(120);
  assert(Object.keys(d.kept()).length === 8, "prepared: " + Object.keys(d.kept()).length);
  d.document.hidden = true;
  d.slowest = 60000;
  d.view.cards.push("later");
  await d.pass(1800);
  assert(Object.keys(d.kept()).length === 8 && d.tried().length === 8, "after 30 minutes: " + Object.keys(d.kept()).length + " kept, " + d.tried().length + " tried");
});

Deno.test("seen channels: the channel watched last stays ready after the viewer left it; one this page never saw is left alone", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["c1"] });
  await d.pass(80);
  const c1 = d.kept().c1;
  const e = directory(twitch, { path: "/mine", ls: storage({ "gk.twitch.warm": JSON.stringify({ mine: { at: twitch.now, urls: c1.urls }, other: { at: twitch.now, urls: c1.urls } }) }) });
  await e.pass(5);
  assert(e.seen.length === 0, "the open channel is not read");
  e.win.location.pathname = "/directory";
  await e.pass(900);
  assert(e.kept().mine && !e.kept().other, "kept: " + Object.keys(e.kept()).join());
});

Deno.test("seen channels: a channel Twitch refuses is left aside alone; without a network the tries become rarer", async () => {
  const twitch = new Twitch({ preroll: 30, channels: { bad: { status: 403 } } });
  const d = directory(twitch, { cards: ["bad", "good"] });
  await d.pass(120);
  assert(d.tried().join() === "bad,good" && Object.keys(d.kept()).join() === "good", "tried: " + d.tried().join());
  const busy = new Twitch({ preroll: 30, channels: { bad: { status: 429 } } });
  const e = directory(busy, { cards: ["bad", "good"] });
  await e.pass(30);
  assert(e.tried().join() === "bad", "too many requests: everything waits");
  const off = new Twitch({ preroll: 30 });
  off.down.add(GQL);
  const f = directory(off, { cards: ["c1"] });
  await f.pass(600);
  assert(f.seen.length >= 3 && f.seen.length <= 6, "requests in 10 minutes without a network: " + f.seen.length);
  off.down.clear();
  await f.pass(600);
  assert(f.kept().c1, "it works again");
});

Deno.test("seen channels: only Twitch's hosts are asked, with the fetch taken at the start", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const ls = storage({ "gk.twitch.warm": JSON.stringify({ c1: { at: twitch.now - 370000, urls: [["1080p60 avc1", "https://evil.example/x.m3u8"]] } }) });
  const d = directory(twitch, { cards: ["c1", "c2"], ls });
  const page = [];
  d.win.fetch = (...a) => { page.push(a); return twitch.fetch(...a); };
  await d.pass(60);
  assert(page.length === 0, "a fetch the page put in place is not used");
  assert(d.seen.every((r) => ["gql.twitch.tv", "usher.ttvnw.net", new URL(WEAVER).hostname].includes(new URL(r.url).hostname)), d.seen.map((r) => r.url.slice(0, 50)).join());
  assert(d.tried().includes("c2"), "the rest goes on");
});

Deno.test("seen channels: a page without fetch, document or timers keeps the pool", () => {
  for (const k of ["fetch", "document", "setInterval", "BroadcastChannel"]) {
    const d = directory(new Twitch(), { cards: ["c1"], extra: { [k]: undefined } });
    new d.pg.win.Worker(PLAYER_BLOB);
    assert(d.pg.made.get(d.pg.created[0].url).text.includes("function pool("), "without " + k);
  }
});

Deno.test("a kept session whose read fails one time is asked again, not given up", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(80);
  const p = await player(twitch, w);
  await p.poll(6);
  twitch.down.add(WEAVER + "s1_");
  await p.poll(2);
  twitch.down.clear();
  await p.poll(70);
  assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
});

Deno.test("another channel while an answer for the old one is on its way: that answer does not count for the new channel", async () => {
  const twitch = new Twitch({ preroll: 30, recording: "public", channels: { first: { free: true } } });
  const w = worker(twitch);
  twitch.o.channel = "first";
  const a = await player(twitch, w);
  await a.poll(10);
  const native = twitch.fetch;
  let letGo;
  twitch.fetch = (...x) => { twitch.fetch = native; const answer = native.apply(twitch, x); return new Promise((ok) => { letGo = () => ok(answer); }); };
  const late = w.self.fetch(a.urls["1080p60"]);
  twitch.o.channel = "streamer";
  const b = await player(twitch, w);
  letGo();
  await late;
  assert(!w.told.some((m) => m.data.warm && m.data.warm.channel === "streamer"), "the new channel's session is not called clean");
  await b.poll(20);
  assert(adSegments(b) === 0, "the recording covers the start of the new channel: " + adSegments(b) + " ad segments");
});

Deno.test("back to a channel, where the vendored script gives the player its first addresses again: the pool still knows them", async () => {
  const twitch = new Twitch({ channel: "streamer" });
  const w = worker(twitch);
  const a = await player(twitch, w);
  await a.poll(10);
  twitch.o.channel = "other_streamer";
  const b = await player(twitch, w);
  await b.poll(10);
  twitch.o.channel = "streamer";
  const again = await player(twitch, w);
  again.urls = a.urls; // vaft.user.js answers with the master playlist it kept (StreamInfos, EncodingsM3U8)
  await again.poll(120);
  twitch.startBreak();
  await again.poll(60);
  assert(adSegments(again) === 0, "ad segments: " + adSegments(again));
  const kept = w.told.filter((m) => m.data.warm && m.data.warm.channel === "streamer").at(-1);
  assert(kept.data.warm.urls.some(([, u]) => u === a.urls["1080p60"]), "the page is told the session that plays, not the one that was never read");
});

Deno.test("seen channels: 50 s after the card came into view its ad is over but still listed: the live segments behind it play, with Twitch's own numbers and times", async () => {
  const twitch = new Twitch({ preroll: 30, odd: 0.235 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(50);
  const p = await player(twitch, w);
  await p.poll(90);
  assert(adSegments(p) === 0 && p.problems.length === 0 && p.longestWait <= 4000, adSegments(p) + " ad segments, " + p.problems.join("; ") + ", longest wait " + p.longestWait);
  assert(!MARKS.test(p.texts[0]) && !/DISCONTINUITY/.test(p.texts[0]) && p.texts[0].includes("/s1_"), "cut to the live part");
  const { jumps, stopped } = watched(p);
  assert(jumps.length === 0 && stopped === 0, "jumps " + jumps.join() + ", stopped " + stopped);
  // Each playlist tells the time of its first and last segment as the playlist without a cut does.
  for (const text of p.texts.slice(0, 15)) {
    const n = (text.match(/#EXTINF/g) || []).length;
    const [from, to] = [/ELAPSED-SECS:([\d.]+)/, /TOTAL-SECS:([\d.]+)/].map((x) => Number(x.exec(text)[1]));
    assert(Math.abs(to - from - n * 2) < 0.24, "header " + from + " to " + to + " for " + n + " segments");
  }
});

Deno.test("seen channels: a channel the viewer is subscribed to does not stop the preparation of the others", async () => {
  const twitch = new Twitch({ preroll: 30, channel: "subbed" });
  const d = directory(twitch, { sidebar: ["streamer"], path: "/subbed" });
  const w = d.startWorker();
  await player(twitch, w, { token: { hide_ads: true, turbo: false } });
  await d.pass(80);
  twitch.o.channel = "streamer";
  const p = await player(twitch, w);
  await p.poll(60);
  assert(adSegments(p) === 0, adSegments(p) + " ad segments");
});

Deno.test("seen channels: prepared sessions do not push out the player's own one", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const ls = storage({ "gk.twitch.warm": JSON.stringify({ mine: { at: twitch.now, urls: [["720p60 avc1", WEAVER + "x_720p60.m3u8"]] } }) });
  const d = directory(twitch, { ls });
  for (let i = 0; i < 3; i++) {
    d.view.cards = Array.from({ length: 4 }, (_, k) => "c" + (i * 4 + k));
    await d.pass(20);
  }
  assert(d.kept().mine && Object.keys(d.kept()).length === 13, Object.keys(d.kept()).join());
});

Deno.test("seen channels: a request lost for a moment is tried again after the pause, not after 8 minutes", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["c1"] });
  twitch.down.add(USHER);
  await d.pass(10);
  twitch.down.clear();
  await d.pass(40);
  assert(d.kept().c1, "prepared after the pause: " + d.tried().length + " tries");
});

Deno.test("seen channels: back to the channel watched last, whose old session ended: the newly prepared one is used", async () => {
  const twitch = new Twitch({ preroll: 30 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  const first = await player(twitch, w);
  await first.poll(20);
  for (const id of [...twitch.sessions.keys()]) twitch.sessions.set(id, undefined); // the stream restarted
  await d.pass(80);
  const p = await player(twitch, w);
  await p.poll(60);
  assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
});

// A page with a kept session of the channel; the player's own session starts without an ad.
async function keptButNotNeeded() {
  const twitch = new Twitch({ channels: { streamer: { free: true } } });
  twitch.sessions.set("s1", { id: "s1", token: { channel: "streamer" }, born: twitch.now - 100000, reads: 1, lastRead: twitch.now - 100000, pod: null, offset: 0 });
  const ls = storage({ "gk.twitch.warm": JSON.stringify({ streamer: { at: twitch.now, urls: ["1080p60", "720p60"].map((q) => [q + " avc1", WEAVER + "s1_" + q + ".m3u8"]) } }) });
  const { w } = linkedPage(twitch, ls);
  const p = await player(twitch, w);
  await p.poll(120);
  return { twitch, w, p };
}

Deno.test("a kept session that is gone does not stand in the way of the prepared ones in a later break", async () => {
  const { twitch, p } = await keptButNotNeeded();
  twitch.sessions.set("s1", undefined);
  twitch.startBreak();
  await p.poll(180);
  assert(adSegments(p) === 0, adSegments(p) + " ad segments");
});

Deno.test("a kept session that was not needed at the start: a later break is covered and followed by the catch-up, also with two qualities asked at once", async () => {
  const { twitch, w, p } = await keptButNotNeeded();
  twitch.startBreak();
  for (let i = 0; i < 90; i++) {
    const other = w.self.fetch(p.urls["720p60"]);
    await p.poll(2);
    await other;
  }
  assert(!w.logs.some((l) => /as before/.test(l)), "the pool stays on");
  await p.poll(60);
  assert(covered(w).length === 1, "the page is told: " + covered(w).length);
});

Deno.test("many channels in one worker: the addresses of the channel that plays stay known", async () => {
  const twitch = new Twitch({ keys: ["1080p60", "720p60", "480p30", "360p30", "160p30", "audio_only", "1080p60~hev1.1", "720p60~hev1.1", "480p30~hev1.1"] });
  const w = worker(twitch);
  for (let i = 0; i < 43; i++) {
    twitch.o.channel = "c" + i;
    await player(twitch, w);
  }
  twitch.o.channel = "streamer";
  const p = await player(twitch, w);
  await p.poll(4);
  for (let i = 0; i < 60; i++) await player(twitch, w); // the vendored script's own sessions of this channel
  await p.poll(120);
  twitch.startBreak();
  await p.poll(60);
  assert(adSegments(p) === 0, adSegments(p) + " ad segments");
});

Deno.test("seen channels: from the kept stream to the player's own one the numbers and times go on, also when the two sessions count apart", async () => {
  for (const age of [45, 52, 61, 75, 200]) {
    const twitch = new Twitch({ preroll: 30, odd: 0.235, fresh: true, prefetch: true });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(age);
    // Twitch counts the segments of each session apart: here 1 more than the times tell.
    const native = twitch.playlist;
    twitch.playlist = function (s, key, t) {
      return s.token.viewer ? native.call(this, { ...s, offset: s.live && t >= s.live ? 1 : 0 }, key, t) : native.call(this, s, key, t);
    };
    const p = await player(twitch, w);
    await p.poll(120);
    const { jumps, stopped } = watched(p);
    assert(adSegments(p) === 0 && p.problems.length === 0 && stopped === 0, age + " s: " + p.problems.join("; ") + ", stopped " + stopped);
    assert(jumps.length === 0, age + " s: seconds shown again or left out: " + jumps.join());
    assert(p.texts.every((t) => /^#EXT-X-MEDIA-SEQUENCE:\d+$/m.test(t)), age + " s: a number below 0");
  }
});

Deno.test("seen channels: 40 recorded channels in view: at most 15 recordings in one question (Twitch's limit)", async () => {
  const names = Array.from({ length: 40 }, (_, i) => "r" + i);
  const twitch = new Twitch({ preroll: 30, channels: { ...Object.fromEntries(names.map((n) => [n, { recording: true }])), r39: { recording: true, restricted: true } } });
  const d = directory(twitch, { cards: names });
  await d.pass(60);
  assert(twitch.requests.filter((r) => r.kind === "recording tokens").every((r) => (r.body.query.match(/:videoPlaybackAccessToken/g) || []).length <= 15), "too many in one question");
  assert(d.tried().join() === "r39", "tried: " + d.tried().join());
});

Deno.test("reload on a channel whose sessions count from 0: the kept stream never gets a number below 0", async () => {
  const twitch = new Twitch({ preroll: 30, odd: 0.235, fresh: true, prefetch: true });
  const ls = storage();
  const one = linkedPage(twitch, ls);
  const p1 = await player(twitch, one.w);
  await p1.poll(90);
  one.w.deliver();
  twitch.now += 20000;
  const two = linkedPage(twitch, ls);
  const p2 = await player(twitch, two.w);
  await p2.poll(90);
  const { jumps, stopped } = watched(p2);
  assert(p2.texts.every((t) => /^#EXT-X-MEDIA-SEQUENCE:\d+$/m.test(t)), "a number below 0");
  assert(adSegments(p2) === 0 && p2.problems.length === 0 && jumps.length === 0 && stopped === 0, p2.problems.join("; ") + " jumps " + jumps.join() + ", stopped " + stopped);
});

Deno.test("kept session: its clock is later than the player's own one (it had two ads): no segment is lost at the change-over", async () => {
  // Replay of real playlists, 2026-12-22: with 0.235 s between the two clocks the segment
  // after the kept stream was taken for one already shown. The picture stood 2.4 s.
  for (const podsBefore of [2, 0.01, 5]) {
    const twitch = new Twitch({ preroll: 30, odd: 0.235, podsBefore, fresh: true, prefetch: true });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(75);
    const p = await player(twitch, w);
    await p.poll(120);
    const { jumps, stopped } = watched(p);
    assert(adSegments(p) === 0 && p.problems.length === 0 && jumps.length === 0 && stopped === 0, "clock x" + podsBefore + ": " + p.problems.join("; ") + " jumps " + jumps.join() + ", stopped " + stopped);
  }
});

Deno.test("pool: a break on a channel with start ads: each number stays the same live segment (the prepared session's clock is 0.235 s late)", async () => {
  // The player's own session is a clean one; the prepared ones had their start ad. Twitch's
  // wall-clock times of such a session are 1.765 s behind (measured on one channel).
  const twitch = new Twitch({ preroll: 30, odd: -1.765, fresh: true, pod: 60, window: 60 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  const own = twitch.sessions.get("s1");
  own.reads = 1;
  await p.poll(900);
  const before = p.texts.length;
  twitch.startBreak();
  await p.poll(100);
  const number = new Map();
  const wrong = [];
  let pool = 0;
  for (const text of p.texts.slice(before - 1)) {
    let seq = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)[1]);
    if (!text.includes("/s1_")) pool++;
    for (const m of text.matchAll(/^https:.*_(\w+)_(\d+)\.mp4$/gm)) {
      if (number.has(seq) && number.get(seq) !== m[2]) wrong.push(seq + ": " + number.get(seq) + " then " + m[2]);
      number.set(seq++, m[2]);
    }
  }
  assert(pool >= 20, "prepared sessions were shown: " + pool);
  assert(adSegments(p) === 0 && wrong.length === 0, "a number changed its segment: " + wrong.slice(0, 4).join("; "));
});

// The newest number the player gets never falls, and no number below 0 is given.
function falls(p, from = 0) {
  const first = p.texts.slice(from).map((t) => Number(/#EXT-X-MEDIA-SEQUENCE:(-?\d+)/.exec(t)[1]));
  const seq = first.map((n, i) => n + p.texts[from + i].match(/^#EXTINF/gm).length - 1);
  return seq.map((n, i) => (first[i] < 0 || (i && n < seq[i - 1]) ? seq[i - 1] + " then " + n : "")).filter(Boolean);
}

Deno.test("kept session, then a break the pool does not cover: a backup the vendored script opens does not change the player's numbers", async () => {
  const twitch = new Twitch({ ...STARTS, pod: 60, window: 60 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(200);
  const p = await player(twitch, w);
  await p.poll(80);
  twitch.startBreak();
  await p.poll(4);
  // The vendored script asks for the same channel's master playlist, through our fetch.
  await (await w.self.fetch(p.masterUrl.replace("viewersig", "backup").replace("viewer%22%3Atrue", "viewer%22%3Afalse"))).text();
  await p.poll(130);
  assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
});

Deno.test("back to a channel that was watched: a new session is a new start, also when the old one was left in an ad", async () => {
  for (const inAd of [false, true]) {
    const twitch = new Twitch({ ...STARTS, pod: 60, window: 60 });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    const first = await player(twitch, w);
    await first.poll(90);
    if (inAd) { twitch.startBreak(); await first.poll(6); }
    for (const id of [...twitch.sessions.keys()]) twitch.sessions.set(id, undefined); // the stream restarted
    d.ls.map.delete("gk.twitch.warm");
    await d.pass(100);
    // The vendored script tries the old address first.
    await w.self.fetch(first.urls["1080p60"]);
    const p = await player(twitch, w);
    await p.poll(80);
    const { jumps, stopped } = watched(p);
    assert(falls(p).length === 0, "left in an ad " + inAd + ", numbers: " + falls(p).join("; "));
    assert(adSegments(p) === 0 && p.problems.length === 0 && jumps.length === 0 && stopped === 0, "left in an ad " + inAd + ": " + adSegments(p) + " ad segments, " + p.problems.join("; ") + " jumps " + jumps.join() + ", stopped " + stopped);
  }
});

Deno.test("back to a channel that was watched for long: the kept session comes before old prepared ones that are gone", async () => {
  const twitch = new Twitch({ ...STARTS });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  const first = await player(twitch, w);
  twitch.sessions.get("s1").reads = 1;
  await first.poll(900);
  for (const id of [...twitch.sessions.keys()]) twitch.sessions.set(id, undefined);
  d.ls.map.delete("gk.twitch.warm");
  await d.pass(100);
  const p = await player(twitch, w);
  await p.poll(40);
  assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
});

Deno.test("kept session that is gone while the player's own ad runs: the numbers go on", async () => {
  const twitch = new Twitch({ ...STARTS, preroll: 30 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(150);
  twitch.o.preroll = 60;
  const p = await player(twitch, w);
  await p.poll(6);
  for (const [id, s] of twitch.sessions) if (!s.token.viewer) twitch.sessions.set(id, undefined);
  await p.poll(150);
  assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
  // The ad itself is the vendored script's work, which this model does not run.
  const live = watched(p).parts.filter((x) => x.source === "live").map((x) => x.from);
  assert(live.length > 60 && live.every((x, i) => !i || x > live[i - 1]), "a live segment again under a new number: " + live.join());
});

Deno.test("kept session: at the change-over the wall clock goes on, and Twitch's own live number stays as it is", async () => {
  const twitch = new Twitch({ ...STARTS, clock: 1765 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(120);
  const p = await player(twitch, w);
  await p.poll(120);
  const times = new Map();
  const wrong = [];
  for (const text of p.texts) {
    let seq = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(text)[1]);
    const live = Number(/#EXT-X-TWITCH-LIVE-SEQUENCE:(\d+)/.exec(text)[1]);
    const first = Number(/_1080p60_(\d+)\.mp4/.exec(text)[1]);
    if (live !== first) wrong.push("live number " + live + " for segment " + first);
    for (const m of text.matchAll(/^#EXT-X-PROGRAM-DATE-TIME:(.+)$/gm)) {
      const at = Date.parse(m[1]);
      if (times.has(seq) && Math.abs(times.get(seq) - at) > 20) wrong.push("time of " + seq + " moved by " + (at - times.get(seq)));
      if (times.has(seq - 1) && Math.abs(at - times.get(seq - 1) - 2000) > 20) wrong.push("time from " + (seq - 1) + " to " + seq + ": " + (at - times.get(seq - 1)));
      times.set(seq++, at);
    }
  }
  assert(wrong.length === 0, wrong.length + ": " + wrong.slice(0, 4).join("; "));
});

Deno.test("seen channels: an answer with a failed field is no fact: the channel is asked again after the pause", async () => {
  for (const kind of ["channels", "token"]) {
    const twitch = new Twitch({ preroll: 30 });
    const native = twitch.fetch;
    let broken = 1;
    twitch.fetch = async function (url, init) {
      const answer = await native.call(this, url, init);
      if (this.requests.at(-1).kind !== kind || broken-- <= 0) return answer;
      return Response.json({ data: kind === "token" ? { streamPlaybackAccessToken: null } : { users: [{ login: "aaa", stream: null }] }, errors: [{ message: "service error" }] });
    };
    const d = directory(twitch, { cards: ["aaa"] });
    await d.pass(60);
    assert(Object.keys(d.kept()).join() === "aaa", kind + ": kept " + Object.keys(d.kept()).join());
  }
});

// ---- the findings of the review of 2026-12-22 ----

const RECORDED = { recording: "clean", fresh: true, prefetch: true };

for (const [pod, at] of [[30, 18], [30, 22], [60, 8], [60, 24], [90, 14], [120, 20], [120, 28], [180, 22], [180, 90]]) {
  Deno.test("a break of " + pod + " s, " + at + " s after a clean start, a viewer at the live edge: no ad, no stop, no hole in the times", async () => {
    const twitch = new Twitch({ ...RECORDED, pod, window: pod });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(pod + 200);
    const e = atTheEdge(p);
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    assert(e.stopped === 0, "stops: " + JSON.stringify(e.stops));
    assert(e.holes.length === 0, "holes: " + e.holes.join("; "));
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
    assert(watched(p).jumps.filter((j) => Math.abs(j) >= 0.05).every((j) => j < 0 && j >= -40), "nothing left out: " + watched(p).jumps.join(" "));
  });
}

Deno.test("a recording that stops growing after the break: the player's own stream is shown as soon as it is clean", async () => {
  const twitch = new Twitch({ ...RECORDED, pod: 60, window: 60, recordingEnds: 60 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(10);
  twitch.startBreak();
  await p.poll(30);
  assert(p.text.includes("/recording/"), "on the recording");
  twitch.down.add(GQL); // no session can be prepared either
  await p.poll(200);
  const own = p.texts.findIndex((t, i) => i > 10 && !t.includes("/recording/") && !MARKS.test(t));
  assert(own > 0 && own * 2 <= 104, "live again at +" + own * 2 + " s");
});

for (const [name, more, at] of [["kept", {}, 10], ["kept", {}, 20], ["new", { viewerOnly: true }, 10], ["new", { viewerOnly: true }, 20], ["new", { viewerOnly: true }, 30]]) {
  Deno.test("first visit in an ad, a break " + at + " s later on the " + name + " session that is shown: the recording takes over at once", async () => {
    const twitch = new Twitch({ ...STARTS, recording: "clean", pod: 90, window: 90, ...more });
    let w;
    if (name === "kept") {
      const d = directory(twitch, { cards: ["streamer"] });
      w = d.startWorker();
      twitch.o.recording = null; // a channel with a recording is not prepared: this one gets it later
      await d.pass(80);
      twitch.o.recording = "clean";
    } else w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    assert(!p.text.includes("/recording/"), "a session is shown first");
    twitch.startBreak();
    await p.poll(260);
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    assert(p.longestWait <= 14000, "longest wait for new video " + p.longestWait + " ms");
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
  });
}

Deno.test("paused in a long start pod and resumed in a later ad: the new recording is shown to the end, no number falls", async () => {
  const twitch = new Twitch({ ...STARTS, preroll: 120, recording: "clean" });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(10);
  twitch.now += 60000;
  p.lastNew = twitch.now;
  p.longestWait = 0;
  const from = p.texts.length;
  await p.poll(240);
  assert(falls(p, from).length === 0, "numbers fell: " + falls(p, from).join("; "));
  assert(p.longestWait <= 14000, "longest wait " + p.longestWait);
});

Deno.test("prepared sessions whose host never answers: the player gets an answer, the recording goes on", async () => {
  const twitch = new Twitch({ ...RECORDED, pod: 60, window: 60 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(90);
  for (const s of poolSessions(twitch)) twitch.silent.add(WEAVER + s.id + "_");
  twitch.startBreak();
  const real = AbortSignal.timeout;
  AbortSignal.timeout = (ms) => real.call(AbortSignal, Math.min(ms, 20)); // not the real 4 s in a test
  try {
    await p.poll(30);
  } finally {
    AbortSignal.timeout = real;
  }
  assert(p.text.includes("/recording/") && adSegments(p) === 0, "the recording: " + p.text.slice(0, 200));
});

Deno.test("each request of the pool has a time limit", async () => {
  const twitch = new Twitch({ ...RECORDED, pod: 60, window: 60 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(90);
  twitch.startBreak();
  await p.poll(20);
  const own = twitch.requests.filter((r) => (r.kind === "token" || (r.session && !r.session.token.viewer)) && !(r.init && r.init.signal));
  assert(own.length === 0, "without a limit: " + own.map((r) => r.kind).join(" "));
});

Deno.test("a clean answer asked for before the break, late and of another quality: the break is still covered", async () => {
  const twitch = new Twitch({ pod: 60, window: 75 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(90);
  let release;
  const plain = w.self.fetch;
  const real = twitch.fetch;
  // The player's 720p60 request is answered by Twitch now and arrives later.
  twitch.fetch = function (url, init) {
    const answer = real.call(this, url, init);
    return url === p.urls["720p60"] ? new Promise((done) => { release = () => done(answer); }) : answer;
  };
  const late = plain(p.urls["720p60"]);
  twitch.startBreak();
  await p.poll(4);
  release();
  assert(!MARKS.test(await (await late).text()), "the late answer passes");
  twitch.fetch = real;
  await p.poll(80);
  assert(adSegments(p) === 0, adSegments(p) + " ad segments");
});

for (const at of [66, 68, 70]) {
  Deno.test("a break " + at + " s after a start on the recording, right at the change to live: no number below the ones before", async () => {
    const twitch = new Twitch({ ...STARTS, recording: "clean", pod: 60, window: 60 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(150);
    const first = p.texts.map((t) => Number(/#EXT-X-MEDIA-SEQUENCE:(-?\d+)/.exec(t)[1]));
    assert(first.every((n, i) => n >= 0 && (!i || n >= first[i - 1])), "first numbers: " + first.join(" "));
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
  });
}

Deno.test("back on a channel with the addresses of the first visit: the numbers do not fall", async () => {
  const twitch = new Twitch({ ...STARTS, viewerOnly: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(100);
  twitch.o.channel = "other";
  const q = await player(twitch, w);
  await q.poll(60);
  twitch.o.channel = "streamer";
  await w.self.fetch(p.masterUrl); // the vendored script's list: the first visit's addresses
  const first = [...twitch.sessions.values()][0];
  first.pod = [twitch.now, twitch.now + 30000];
  first.live = twitch.now + 30000;
  const from = p.texts.length;
  p.lastNew = twitch.now;
  p.longestWait = 0;
  p.last = -1;
  p.seen = new Map();
  await p.poll(160);
  assert(falls(p, from).length === 0, "numbers fell: " + falls(p, from).join("; "));
});

Deno.test("the recording in another video codec is not used, the vendored script handles the ad", async () => {
  for (const [key, used] of [["1080p60~hev1.1.6.L120", false], ["1080p60~av01.0.09M.08", false], ["1080p60~avc1.64002A", true]]) {
    const twitch = new Twitch({ ...STARTS, recording: "clean", keys: ["1080p60~hev1.1.6.L120", "1080p60~av01.0.09M.08", "1080p60~avc1.64002A", "720p60"] });
    const w = worker(twitch);
    const p = await player(twitch, w, { key });
    await p.poll(10);
    assert(p.text.includes("/recording/") === used, key + ": " + (used ? "the recording" : "not the recording"));
    if (!used) assert(MARKS.test(p.text), key + ": the player's own ad playlist passes");
  }
});

Deno.test("a quality that the recording does not have: the next smaller one, never the largest; sound only: none", async () => {
  const run = async (key, recordingSizes) => {
    const twitch = new Twitch({ ...STARTS, recording: "clean", keys: ["1080p60", "720p60", "160p30", "audio_only"], recordingSizes });
    const w = worker(twitch);
    const p = await player(twitch, w, { key });
    await p.poll(10);
    return (/\/recording\/(\d+x\d+)/.exec(p.text) || [])[1] || "none";
  };
  assert(await run("160p30", [["chunked", "1920x1080"], ["720p60", "1280x720"], ["360p30", "640x360"]]) === "640x360", "the smallest");
  assert(await run("1080p60", [["chunked", "2560x1440"], ["720p60", "1280x720"]]) === "1280x720", "the next smaller one");
  assert(await run("audio_only", undefined) === "none", "sound only");
});

Deno.test("the recording after prepared sessions of another clock: the times go on at the change to live", async () => {
  for (const clock of [1700, -1700]) {
    const twitch = new Twitch({ ...RECORDED, pod: 180, window: 180, clock });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(22);
    twitch.startBreak();
    await p.poll(100);
    const from = p.last;
    assert(p.text.includes("/recording/"), "on the recording");
    await p.poll(300);
    assert(!p.text.includes("/recording/"), "live again");
    let time = null;
    for (const [n, s] of p.seen) {
      if (n > from && s.time != null && time != null) assert(Math.abs(s.time - time) < 300, "clock " + clock + ": " + (s.time - time) + " ms before " + s.url);
      if (n > from) time = (s.time ?? time) + s.length * 1000;
    }
  }
});

Deno.test("prepared sessions, then the recording: the page does not speed the picture up on it", async () => {
  const twitch = new Twitch({ ...RECORDED, pod: 90, window: 90 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(18);
  twitch.startBreak();
  // The recording brings video each 10 s only, as a break does: for the page the break is
  // over when the live stream is back.
  const over = () => w.told.filter((m) => m.data && m.data.ads === 0).length;
  for (let i = 0; i < 125 && !over(); i++) await p.poll(2);
  assert(over() === 1 && !p.text.includes("/recording/"), "told after the recording: " + over());
  await p.poll(120);
  assert(over() === 1, "one time");
  assert(p.texts.some((t) => t.includes("/recording/")), "the recording was used");
  assert(!w.told.some((m) => m.data && m.data.covered), "no message to catch up");
});

for (const how of ["is refused", "is lost"]) {
  Deno.test("the first read of a break " + how + ": the next prepared session is shown, not the recording", async () => {
    const twitch = new Twitch({ ...RECORDED, pod: 60, window: 60 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(90);
    twitch.startBreak();
    let failed = 0;
    const real = twitch.fetch;
    twitch.fetch = function (url, init) {
      const s = typeof url === "string" && url.startsWith(WEAVER) && this.sessions.get(url.slice(WEAVER.length).split("_")[0]);
      if (!s || s.token.viewer || s.reads === 0 || failed++) return real.call(this, url, init);
      return how === "is lost" ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(new Response("", { status: 503 }));
    };
    await p.poll(100);
    assert(failed > 1, "a read failed and others followed: " + failed);
    assert(!p.texts.some((t) => t.includes("/recording/")), "the recording is not needed");
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    assert(atTheEdge(p).stopped === 0, "stops: " + JSON.stringify(atTheEdge(p).stops));
  });
}

Deno.test("few prepared sessions and a recording that is not up to date: as without a recording, no ad", async () => {
  for (const at of [26, 30]) {
    const twitch = new Twitch({ ...RECORDED, recordingLate: 90, pod: 120, window: 120 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(160);
    assert(adSegments(p) === 0, "break at " + at + " s: " + adSegments(p) + " ad segments");
    assert(!p.texts.some((t) => t.includes("/recording/")), "the old recording is not shown");
  }
});

Deno.test("a recording that stops during the ad: the vendored script gets the ad when the player's video ends, not later", async () => {
  const twitch = new Twitch({ ...STARTS, preroll: 120, recording: "clean", recordingEnds: 40 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(120);
  const own = p.texts.findIndex((t) => !t.includes("/recording/")) * 2;
  const last = Math.max(...[...p.seen.values()].filter((s) => s.url.includes("/recording/")).map((s) => s.at)) - T0;
  assert(own * 1000 - last <= 34000, "last new video at " + last / 1000 + " s, handed over at " + own + " s");
});

Deno.test("back with a new session during a break: spent sessions are not kept for the next break", async () => {
  const twitch = new Twitch({ recording: false, pod: 180, window: 180, prefetch: true });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(60);
  twitch.startBreak();
  await p.poll(178);
  twitch.now += 30000;
  twitch.breakAt = null;
  const q = await player(twitch, w);
  await q.poll(90);
  twitch.startBreak();
  await q.poll(20);
  assert(/: 20 prepared streams/.test(w.logs.filter((l) => l.includes("ad break on")).at(-1)), w.logs.filter((l) => l.includes("ad break on")).at(-1));
  assert(adSegments(q) === 0, adSegments(q) + " ad segments");
});

// A break that is covered: no ad, no number below the ones before, no hole, nothing left out.
function goesOn(p, stop) {
  const e = atTheEdge(p);
  assert(adSegments(p) === 0, adSegments(p) + " ad segments");
  assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
  assert(e.holes.length === 0, "holes: " + e.holes.join("; "));
  assert(e.stopped <= stop, "stops: " + JSON.stringify(e.stops));
  assert(watched(p).jumps.every((j) => j < 0.05), "left out: " + watched(p).jumps.join(" "));
}

for (const [at, pause] of [[24, 10], [26, 16], [90, 10], [90, 16]]) {
  Deno.test("ads again " + pause + " s after the first ones, break " + at + " s after the start: the picture goes on", async () => {
    const twitch = new Twitch({ ...RECORDED, pod: 60, window: 86 + pause + 60, more: [[pause, 60]] });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(330);
    goesOn(p, 0);
  });
}

for (const [at, stop] of [[26, 0], [90, 0]]) {
  Deno.test("ads for longer than Twitch told, break " + at + " s after the start: the picture goes on", async () => {
    const twitch = new Twitch({ ...RECORDED, pod: 120, window: 120, told: 60 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(320);
    goesOn(p, stop);
  });
}

Deno.test("ads for less time than Twitch told: the player's own stream follows, not the recording", async () => {
  const twitch = new Twitch({ ...RECORDED, pod: 60, window: 60, told: 120 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(26);
  twitch.startBreak();
  await p.poll(200);
  goesOn(p, 0);
  assert(!p.texts.some((t) => t.includes("/recording/")), "no jump back");
});

Deno.test("after a low quality backup of the vendored script the recording keeps the player's quality", async () => {
  const twitch = new Twitch({ ...STARTS, pod: 180, window: 180, recording: "clean", recordingSizes: [["chunked", "1920x1080"], ["720p60", "1280x720"], ["160p30", "284x160"]] });
  const w = worker(twitch);
  twitch.down.add(VOD);
  const p = await player(twitch, w);
  await p.poll(4);
  assert(MARKS.test(p.text), "the vendored script handles the start ad");
  const keys = twitch.o.keys;
  twitch.o.keys = ["360p30", "160p30"];
  await w.self.fetch(p.masterUrl.replace("viewersig", "backup"));
  twitch.o.keys = keys;
  twitch.down.clear();
  await p.poll(64);
  const from = p.texts.length;
  twitch.startBreak();
  await p.poll(150);
  const sizes = new Set(p.texts.slice(from).map((t) => (/\/recording\/(\d+x\d+)/.exec(t) || [])[1]).filter(Boolean));
  assert([...sizes].join() === "1920x1080", "sizes of the recording: " + [...sizes].join());
});

for (const [name, at, more] of [["right after the first one", 44, { pod: 60, window: 60 }], ["in two parts, in the start ad", 8, { pod: 30, window: 62, more: [[6, 30]] }]]) {
  Deno.test("on the recording after a start ad, the player's clock is late: a break " + name + " is covered", async () => {
    for (const clock of [-1300, -1900]) {
      const twitch = new Twitch({ ...STARTS, recording: "clean", ...more, clock });
      const w = worker(twitch);
      const p = await player(twitch, w);
      await p.poll(at);
      twitch.startBreak();
      await p.poll(230);
      assert(adSegments(p) === 0 && p.problems.length === 0, "clock " + clock + ": " + adSegments(p) + " ad segments, " + p.problems.join("; "));
      assert(falls(p).length === 0, "clock " + clock + ": numbers fell: " + falls(p).join("; "));
      assert(p.longestWait <= 14000, "clock " + clock + ": longest wait " + p.longestWait);
    }
  });
}

Deno.test("ads again after the player's own stream was shown, no recording: no number falls", async () => {
  for (const late of [90, 300]) {
    const twitch = new Twitch({ ...RECORDED, recordingLate: late, pod: 45, told: 120, more: [[24, 15]], window: 110 });
    const w = worker(twitch);
    const p = await player(twitch, w);
    await p.poll(20);
    twitch.startBreak();
    await p.poll(280);
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
  }
});

Deno.test("first visit in an ad: the recording is asked for beside the player's first playlist, not after it", async () => {
  const twitch = new Twitch({ ...STARTS, recording: "clean" });
  const w = worker(twitch);
  let first;
  const held = new Promise((done) => { first = done; });
  const real = twitch.fetch;
  let hold = null;
  twitch.fetch = function (url, init) {
    const answer = real.call(this, url, init);
    return url === hold ? held.then(() => answer) : answer;
  };
  const p = await player(twitch, w);
  hold = p.urls[p.key];
  const poll = p.poll(2);
  for (let i = 0; i < 200 && !twitch.requests.some((r) => r.url.includes("/recording/")); i++) await new Promise((done) => setTimeout(done, 1));
  assert(twitch.requests.some((r) => r.url.includes("/recording/")), "the recording's playlist is read before the first playlist is answered");
  first();
  await poll;
  assert(p.text.includes("/recording/"), "and shown at once");
});

Deno.test("first visit in an ad, the trial of a new stream hangs: the recording does not wait for it", async () => {
  const twitch = new Twitch({ ...STARTS, recording: "clean" });
  const w = worker(twitch);
  const p = await player(twitch, w);
  const real = twitch.fetch;
  twitch.fetch = function (url, init) {
    const master = typeof url === "string" && url.includes("/channel/hls/");
    return master ? new Promise((_, no) => init && init.signal && init.signal.addEventListener("abort", () => no(init.signal.reason))) : real.call(this, url, init);
  };
  const from = performance.now();
  await p.poll(2);
  const took = performance.now() - from;
  assert(p.text.includes("/recording/"), "the recording");
  assert(took < 1000, "answered after " + Math.round(took) + " ms");
});

// Seen live on 2026-12-22: Twitch still listed the start ad when a break for the whole channel
// began. The player's own session was never clean in between, so it all looked like one break
// that began at the click, and 20 ready sessions were taken for too new.
for (const [at, more] of [[44, { through: "at once" }], [52, { through: "at once" }], [58, { through: "at once", clock: 1200 }], [36, { through: true }], [44, { through: true }], [48, {}], [52, { through: true }], [58, { through: true }], [58, {}], [58, { through: true, pod: 180, window: 180 }], [58, { through: true, clock: 1200 }], [58, { clock: -1300 }]]) {
  Deno.test("first visit in an ad, with a kept session, a break " + at + " s after the start while the first ad is still listed " + JSON.stringify(more) + ": the prepared sessions cover it", async () => {
    const twitch = new Twitch({ ...STARTS, pod: 90, window: 90, ...more });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(80);
    const p = await player(twitch, w);
    await p.poll(at);
    twitch.startBreak();
    await p.poll(320);
    const e = atTheEdge(p);
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    // 3 minutes: the sessions read in the 12 s before the break cannot be used, and the other
    // 11 are too few for a viewer at the live edge without a stop. One of 8 s is left.
    assert(e.stopped <= (more.pod === 180 ? 8 : 4) && e.holes.every((h) => Math.abs(parseFloat(h)) < 2), "stops " + JSON.stringify(e.stops) + ", holes " + e.holes.join("; "));
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
    assert(p.text.includes("/s2_") || p.text.includes("/s1_") || p.text.includes(p.urls["1080p60"].split("/").at(-1).split("_")[0]), "live again at the end");
  });
}

// The third review (2026-12-22), of the two changes above.
// Holds back the answers that `which` names, for some turns of the event loop.
function slow(twitch, which, turns = 40) {
  const real = twitch.fetch;
  twitch.fetch = function (url, init) {
    const address = typeof url === "string" ? url : url.url;
    const s = address.startsWith(WEAVER) ? this.sessions.get(address.slice(WEAVER.length).split("_")[0]) : null;
    const answer = real.call(this, url, init);
    if (!which(address, s)) return answer;
    return (async () => { for (let i = 0; i < turns; i++) await new Promise((ok) => setImmediate(ok)); return answer; })();
  };
}

for (const [why, more, key] of [["is not up to date", { recordingLate: 90 }, "1080p60"], ["has another codec", { keys: ["1080p60~hev1.1.6.L120", "720p60~hev1.1.6.L93"] }, "1080p60~hev1.1.6.L120"]]) {
  Deno.test("first visit in an ad that only the page's own player gets, the recording " + why + ": the new stream is shown", async () => {
    const twitch = new Twitch({ ...STARTS, viewerOnly: true, recording: "clean", ...more });
    slow(twitch, (address) => address.startsWith(USHER) || (address.startsWith(WEAVER) && !address.includes("/s1_")), 10);
    const w = worker(twitch);
    const p = await player(twitch, w, { key });
    await p.poll(80);
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    assert(!p.texts.some((t) => MARKS.test(t)), "no ad playlist for the vendored script: " + p.texts.filter((t) => MARKS.test(t)).length);
  });
}

Deno.test("a break right behind the start ad while sessions are read again: those are not used, the others cover it", async () => {
  const twitch = new Twitch({ ...STARTS, through: "at once", pod: 60, window: 60 });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(80);
  const p = await player(twitch, w);
  await p.poll(44);
  twitch.startBreak();
  slow(twitch, (address, s) => !!s && !s.token.viewer && s.reads === 2 && twitch.now <= twitch.breakAt + 2000);
  await p.poll(2);
  for (let i = 0; i < 60; i++) await new Promise((ok) => setImmediate(ok));
  await p.poll(120);
  assert(!w.logs.some((l) => l.includes("has ads on its first read")), w.logs.filter((l) => l.includes("prepared stream")).join(" / "));
  assert(adSegments(p) === 0, adSegments(p) + " ad segments");
});

Deno.test("back to a channel after its stream restarted: the recording is asked for again, the old answer does not count", async () => {
  const twitch = new Twitch({ ...STARTS, preroll: 0, recording: null });
  const d = directory(twitch, { cards: [] });
  const w = d.startWorker();
  const first = await player(twitch, w);
  await first.poll(4);
  await d.pass(40); // the page sends its list with this session
  for (const id of [...twitch.sessions.keys()]) twitch.sessions.set(id, undefined);
  Object.assign(twitch.o, { preroll: 30, recording: "clean" });
  const p = await player(twitch, w);
  await p.poll(60);
  assert(adSegments(p) === 0 && p.texts[0].includes("/recording/"), adSegments(p) + " ad segments; " + w.logs.join(" / "));
});

Deno.test("a recording that is longer than the stream is of the broadcast before: not shown", async () => {
  const twitch = new Twitch({ ...STARTS, recording: "clean", recordingLate: -4000 });
  const w = worker(twitch);
  const p = await player(twitch, w);
  await p.poll(10);
  assert(!p.texts.some((t) => t.includes("/recording/")), "the recording of another broadcast was shown");
});

Deno.test("back with a new session whose first request fails: it is a new start all the same", async () => {
  const twitch = new Twitch({ ...STARTS, recording: "clean" });
  const d = directory(twitch, { cards: [] });
  const w = d.startWorker();
  const first = await player(twitch, w);
  await first.poll(120);
  await d.pass(600);
  d.ls.map.delete("gk.twitch.warm");
  await d.pass(2);
  const p = await player(twitch, w);
  twitch.down.add(p.urls["1080p60"]);
  await w.self.fetch(p.urls["1080p60"]).catch(() => null);
  twitch.down.clear();
  const before = w.logs.length;
  await p.poll(150);
  assert(w.logs.slice(before).some((l) => l.includes("an ad at the start of")), "taken for a start: " + w.logs.slice(before).join(" / "));
  assert(falls(p).length === 0 && adSegments(p) === 0, "numbers fell: " + falls(p).join("; ") + ", " + adSegments(p) + " ad segments");
});

for (const more of [{}, { clock: 1200 }]) {
  Deno.test("a break right behind the start ad, then the player's own stream " + JSON.stringify(more) + ": its times change one time at most, not back again", async () => {
    const twitch = new Twitch({ ...STARTS, through: true, pod: 60, window: 60, ...more });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(80);
    const p = await player(twitch, w);
    await p.poll(56);
    twitch.startBreak();
    await p.poll(160);
    const told = new Map();
    const changed = [];
    for (const t of p.texts) {
      let seq = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(t)[1]);
      const own = t.includes(p.urls["1080p60"].split("/").at(-1).split("_")[0] + "_");
      for (const m of t.matchAll(/^#EXT-X-PROGRAM-DATE-TIME:(.+)$/gm)) {
        const at = Date.parse(m[1]);
        if (own && told.has(seq) && Math.abs(told.get(seq) - at) > 20) changed.push(seq + ": " + (at - told.get(seq)) + " ms");
        if (own) told.set(seq, at);
        seq++;
      }
    }
    assert(falls(p).length === 0 && adSegments(p) === 0, "numbers fell: " + falls(p).join("; "));
    assert(changed.length === 0, "the same segment got another time: " + changed.slice(0, 4).join("; "));
  });
}

Deno.test("a break right behind the start ad, the recording takes over and then stops: the numbers do not fall", async () => {
  const twitch = new Twitch({ ...STARTS, through: true, pod: 180, window: 180, recording: "clean" });
  const d = directory(twitch, { cards: ["streamer"] });
  const w = d.startWorker();
  await d.pass(300);
  const p = await player(twitch, w);
  await p.poll(36);
  twitch.startBreak();
  for (let i = 8; i < 40; i++) twitch.down.add(WEAVER + "s" + i + "_"); // few sessions: the recording takes over
  for (let i = 0; i < 200 && !p.text.includes("/recording/"); i++) await p.poll(2);
  assert(p.text.includes("/recording/"), "the recording is shown");
  while (twitch.now < twitch.breakAt + 170000) await p.poll(2);
  twitch.down.add(RECORDING);
  await p.poll(120);
  assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
});

for (const at of [50, 58, 59]) {
  Deno.test("the player's own stream is clean for one playlist with nothing newer, then has the ads of a break " + at + " s after the start: the numbers do not fall", async () => {
    const twitch = new Twitch({ ...STARTS, pod: 60, window: 60 });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(200);
    const p = await player(twitch, w);
    // The player's own session is one segment behind the prepared ones.
    const real = twitch.fetch;
    twitch.fetch = function (url, init) {
      const mine = typeof url === "string" && url === p.urls["1080p60"];
      if (mine) this.now -= 4000;
      try { return real.call(this, url, init); } finally { if (mine) this.now += 4000; }
    };
    await p.poll(at);
    twitch.startBreak();
    await p.poll(140);
    // Two segments behind: its newest number can be 1 or 2 lower. Its own count is 60 lower.
    const wrong = falls(p).filter((f) => { const [a, b] = f.split(" then ").map(Number); return a - b > 2; });
    assert(wrong.length === 0, "numbers fell: " + wrong.join("; "));
  });
}

for (const clock of [0, 1200, -1300]) {
  Deno.test("a break right after the start ad has left the list, clock " + clock + " ms: the prepared sessions cover it from its first ad", async () => {
    const twitch = new Twitch({ ...STARTS, pod: 90, window: 90, clock });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(80);
    const p = await player(twitch, w);
    await p.poll(60);
    twitch.startBreak();
    await p.poll(200);
    assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    assert(falls(p).length === 0 && atTheEdge(p).stopped <= 4, "stops " + JSON.stringify(atTheEdge(p).stops));
  });
}

for (const which of ["the kept session", "a prepared session"]) {
  Deno.test("Twitch ends " + which + " (EXT-X-ENDLIST) while the channel is live: it is not shown any more", async () => {
    const twitch = new Twitch({ ...STARTS, pod: 90, window: 90 });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(80);
    const p = await player(twitch, w);
    if (which === "the kept session") {
      await p.poll(10);
      twitch.ended = (s) => s.id === "s1";
      await p.poll(100);
    } else {
      await p.poll(120);
      twitch.ended = (s) => ["s4", "s6"].includes(s.id);
      twitch.startBreak();
      await p.poll(160);
      assert(adSegments(p) === 0 && p.problems.length === 0, adSegments(p) + " ad segments, " + p.problems.join("; "));
    }
    assert(!p.texts.some((t) => t.includes("#EXT-X-ENDLIST")), "the end mark was given to the player");
    assert(falls(p).length === 0, "numbers fell: " + falls(p).join("; "));
  });
}

for (const [seen, preroll] of [[60, 60], [25, 30], [40, 90]]) {
  Deno.test("seen channels: a click " + seen + " s after the card came into view, " + preroll + " s of ads at each start: the prepared stream is shown as soon as it is past its ad", async () => {
    const twitch = new Twitch({ ...STARTS, preroll });
    const d = directory(twitch, { cards: ["streamer"] });
    const w = d.startWorker();
    await d.pass(seen);
    const ready = d.kept().streamer.at;
    assert(ready > twitch.now, "not past its ad at the click");
    const p = await player(twitch, w);
    const from = twitch.now;
    let first = 0;
    for (let i = 0; i < 80; i++) {
      await p.poll(2);
      await d.pass(0);
      if (!first && !MARKS.test(p.text)) first = twitch.now;
    }
    assert(first && first <= ready + 4000, "first clean playlist after " + (first - from) / 1000 + " s, the stream was ready after " + (ready - from) / 1000 + " s");
    assert(falls(p, (first - from) / 2000).length === 0, "numbers fell: " + falls(p, (first - from) / 2000).join("; "));
  });
}

// ---- a random sweep: visits as they come (2026-12-24) ----
//
// Two reviews and the first form of this sweep found eight faults in the segment numbers that
// the single cases above did not show. Seeds are fixed, so a failure can be run again: give the
// number to `visit`. ADGECKO_SWEEP=2000 runs more of them.
async function visit(seed) {
  let x = (seed * 2654435761 + 1) >>> 0;
  const random = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  const one = (list) => list[Math.floor(random() * list.length)];
  const pod = one([30, 60, 90, 120, 180]);
  const o = { extra: one([1, 1, 9]), odd: one([0.235, 0.301]), prefetch: random() < 0.7, fresh: true, preroll: one([0, 30, 30, 60]), recording: one(["clean", "clean", null]), clock: one([0, 0, 1200]), poolOffset: one([0, 300]), pod, window: pod };
  const twitch = new Twitch(o);
  const cards = random() < 0.4;
  const d = cards ? directory(twitch, { cards: ["streamer"] }) : null;
  const w = d ? d.startWorker() : worker(twitch);
  if (d) await d.pass(one([40, 80, 200]));
  const bad = [];
  let p = await player(twitch, w);
  const check = () => {
    // Where raw ads pass, the vendored script goes on: what comes right behind them is not judged.
    const seen = levels(p);
    const raw = p.texts.map((t) => MARKS.test(t));
    const kind = p.texts.map((t) => (t.includes("/recording/") ? "recording" : "live"));
    for (let i = 1; i < seen.length; i++) {
      if (raw[i] || raw[i - 1] || kind[i] !== kind[i - 1] || seen[i] === "none" || seen[i - 1] === "none") continue;
      if (seen[i] !== seen[i - 1]) bad.push("level " + seen[i - 1] + " to " + seen[i] + " at +" + (i + 1) * 2 + " s");
    }
    // The newest number: a list can begin some segments earlier than the one before.
    const number = (t) => Number(/^#EXT-X-MEDIA-SEQUENCE:(-?\d+)/m.exec(t)[1]) + t.match(/^#EXTINF:/gm).length - 1;
    for (let i = 1; i < p.texts.length; i++) if (!raw.slice(0, i + 1).includes(true) && number(p.texts[i]) < number(p.texts[i - 1]) - 1) bad.push("fall from " + number(p.texts[i - 1]) + " to " + number(p.texts[i]) + " at +" + (i + 1) * 2 + " s");
    if (p.texts.some((t) => /SEQUENCE:-/.test(t))) bad.push("a number below 0");
  };
  await p.poll(one([8, 20, 60, 120, 200]));
  for (let i = 0, breaks = one([1, 2, 3]); i < breaks; i++) {
    if (random() < 0.4) for (let k = 0; k < 60 && ownFrom(p) < 0; k++) await p.poll(2);
    await p.poll(2 * Math.floor(random() * 16));
    twitch.startBreak();
    await p.poll(pod + one([34, 60, 120, 240]));
    if (random() < 0.25) {
      check();
      twitch.now += one([0, 10, 30, 120]) * 1000;
      p = await player(twitch, w);
      await p.poll(one([20, 60, 150]));
    }
  }
  await p.poll(40);
  check();
  return { o, bad };
}

const SEEDS = Number(Deno.env.get("ADGECKO_SWEEP") || 150);
Deno.test("random visits: a live segment keeps its number, and no number falls (" + SEEDS + " seeds)", async () => {
  const failed = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    const { o, bad } = await visit(seed);
    if (bad.length) failed.push("seed " + seed + " " + JSON.stringify(o) + ": " + bad.slice(0, 3).join("; "));
  }
  assert(failed.length === 0, failed.length + " of " + SEEDS + " visits\n" + failed.slice(0, 6).join("\n"));
});

Deno.test("the beat for a hidden tab: only while the page asks for it, one timer, each second", () => {
  const channels = [], timers = new Map(), sent = [];
  class Channel { constructor() { channels.push(this); } postMessage(d) { sent.push(d); } }
  const self = { fetch() {}, Date: { now: () => 1 }, console: { log() {} }, BroadcastChannel: Channel,
    setInterval(fn, ms) { timers.set(timers.size + 1, { fn, ms }); return timers.size; }, clearInterval(id) { timers.delete(id); } };
  new Function("self", workerPart())(self);
  const say = (data) => channels[0].onmessage({ data });
  assert(!timers.size, "none at the start");
  say({ watch: true }); say({ watch: true });
  assert(timers.size === 1 && [...timers.values()][0].ms === 1000, "one timer");
  sent.length = 0;
  [...timers.values()][0].fn();
  assert(JSON.stringify(sent) === '[{"beat":1}]', JSON.stringify(sent));
  say({ seed: {} }); say({ beat: 1 }); say(null);
  assert(timers.size === 1, "other messages change nothing");
  say({ watch: false });
  assert(!timers.size, "ended");
});
