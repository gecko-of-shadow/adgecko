// Twitch, MAIN world, document_start, all frames. Listed in manifest.json right
// before src/vendor/vaft.user.js, so it runs first. It does two things.
//
// 1. No update check. The vendored script reads its options from the page's
//    localStorage. Without this option it asks raw.githubusercontent.com for a
//    small version file, at most one time a day, and writes the answer to the
//    console. Adgecko gets a new vendored script only with a new release, and
//    on Twitch it sends no request to a host that Twitch does not use itself
//    (docs/permissions-and-privacy.md). If the page has no storage, the
//    vendored script cannot read the option, and its update check then stops
//    before the request.
//
// 2. The break pool (docs/twitch-ad-breaks-2026-12.md). Twitch switches an ad
//    break on for the whole channel: the playing stream session gets ads, and
//    each session that is opened during the break gets ads too. So the
//    vendored script finds no clean stream and can only show a frozen picture.
//    But a session that was opened and read BEFORE the break, and then left
//    alone, answers its next read during the break with a clean, current
//    playlist. `pool` below keeps 20 such sessions ready while a stream is
//    watched, and during a break it answers the player's playlist requests
//    from them, one session after the other. The vendored script then sees a
//    stream without ads. On a channel where each new session starts with an
//    ad of its own, a session is read a second time after that ad, and is
//    ready then.
//
//    The pool runs in the player's worker, under the vendored code: the
//    vendored script gives the worker its own start text, and `window.Worker`
//    is wrapped here to put `pool` in front of that text. The frozen vendored
//    file is not changed. The pool's requests go to Twitch only: its token
//    comes from gql.twitch.tv with Twitch's public web client id and without
//    cookies or account, and the playlists come from the hosts of the
//    player's own stream. If anything fails, the player's own answer passes
//    unchanged and the vendored script works as before.
//
//    Switch for the owner: localStorage "gk.twitch.breakPool" = "off".
//
// No global is added.
(() => {
  let on = true;
  try {
    if (localStorage.getItem("twitchAdSolutions_updateCheck") !== "false") {
      localStorage.setItem("twitchAdSolutions_updateCheck", "false");
    }
    localStorage.removeItem("twitchAdSolutions_updateCheckCache");
    on = localStorage.getItem("gk.twitch.breakPool") !== "off";
  } catch {
    // storage is blocked for this page
  }

  // Runs in the worker, before the vendored worker code. It takes the place
  // of `fetch` there, so the vendored code and the player ask through it.
  function pool(self) {
    const CLIENT = "kimne78kx3ncx6brgo4mv6wki5h1ko"; // the public id of the Twitch web player
    const GQL = "https://gql.twitch.tv/gql";
    const HOST = "usher.ttvnw.net";
    // The ad markers of the vendored script (scope.AdSignifiers).
    const MARKS = ["stitched-ad", "EXT-X-CUE-OUT", "twitch-stitched", 'EXT-X-DATERANGE:CLASS="twitch-maf-ad"', 'EXT-X-DATERANGE:CLASS="twitch-trigger"'];
    // Stream parameters of the player's own request that say which renditions
    // it wants. Nothing that names the viewer or the viewer's session is copied.
    const KEEP = ["platform", "allow_source", "allow_audio_only", "playlist_include_framerate", "supported_codecs", "transcode_mode", "multigroup_video", "cdm", "player_backend", "reassignments_supported", "fast_bread"];
    const SIZE = 20;          // prepared sessions
    const WATCH = 3;          // clean playlist requests (about 6 s) before the first session is prepared
    const EARLY = 10;         // up to this many sessions, two are prepared at the same time
    const RECENT = 12000;     // a session read this short a time before the break counts as playing: not used
    const TTL = 480000;       // a prepared session is replaced after 8 minutes
    const TAIL = 32000;       // Twitch lists the ad markers about 30 s longer than the ads
    const GAP_MIN = 6000;     // shortest time between two reads from the pool
    const GAP_MAX = 26000;    // a playlist holds 30 s: a later read would leave a hole
    const QUIET = 60000;      // no new session for this time after a break or a session that kept its ads
    const AFTER = 10000;      // a session that starts with an ad is read again this long after that ad
    const BACKOFF = 30000;    // and for this time after a failed request, doubled each time, up to TTL
    const KNOWN = 400;        // playlist addresses kept

    const native = self.fetch;
    const now = () => self.Date.now();
    const say = (text) => { try { self.console.log("[Adgecko] " + text); } catch { /* no console */ } };
    const hasAds = (text) => MARKS.some((m) => text.includes(m));
    const get = (url) => native.call(self, url, { credentials: "omit" });

    let channel = null;       // login name of the watched channel
    let base = "";            // the player's master playlist address without its query
    let query = "";           // the copied stream parameters
    let known = new Map();    // playlist address of the player -> rendition
    let ready = [];           // prepared sessions: { born, urls: rendition -> address, used, again }
    let clean = 0;            // clean playlist requests of the player
    let busy = 0;             // sessions being prepared or read a second time now
    let told = false;         // the console line for a full pool was written
    let proven = false;       // on this channel a session that started with an ad was clean at its second read
    let hold = 0;             // no session is prepared before this time
    let fails = 0;            // failed tries in a row
    let anchor = null;        // numbers and times of the player's last clean playlist
    let ads = null;           // the running break
    let gone = new Set();     // the ids of the ads of the last break
    let goneEnd = 0;          // the end of the last break's pod, as Twitch told it
    let turn = 0;             // changes with the channel: a late answer for the old one is dropped

    // rendition -> playlist address, from a master playlist. A rendition is
    // its name and its video codec: "1080p60 avc1", "1080p60 hev1", "audio_only mp4a".
    // The name is STABLE-VARIANT-ID in Twitch's v2 API and VIDEO in the v1 API.
    function renditions(text) {
      const out = new Map();
      const lines = text.split("\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (!lines[i].startsWith("#EXT-X-STREAM-INF")) continue;
        const name = /STABLE-VARIANT-ID="([^"]+)"/.exec(lines[i]) || /VIDEO="([^"]+)"/.exec(lines[i]) || /RESOLUTION=([^,]+)/.exec(lines[i]);
        const codec = /CODECS="([a-z0-9]+)/.exec(lines[i]);
        const url = lines[i + 1].trim();
        if (name && url && !url.startsWith("#")) out.set(name[1] + " " + (codec ? codec[1] : ""), url);
      }
      return out;
    }

    // First number, first time, last time and time per segment of a playlist.
    function shape(text) {
      const seq = /^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(text);
      const times = text.match(/^#EXT-X-PROGRAM-DATE-TIME:.+$/gm);
      if (!seq || !times || times.length < 2) return null;
      const first = Date.parse(times[0].slice(25).trim());
      const last = Date.parse(times[times.length - 1].slice(25).trim());
      const step = (last - first) / (times.length - 1);
      if (!(step > 0)) return null;
      return { seq: Number(seq[1]), first, last, step };
    }

    // The ids of the ads that a playlist lists.
    function adIds(text) {
      return text.split("\n")
        .filter((l) => l.startsWith("#EXT-X-DATERANGE") && l.includes("stitched-ad"))
        .map((l) => (/DATERANGE:ID="([^"]+)"/.exec(l) || [])[1])
        .filter(Boolean);
    }

    // Time from this playlist's newest segment to the end of the break, from
    // the first ad the playlist lists. Twitch tells the length of the pod.
    function rest(text) {
      const line = text.split("\n").find((l) => l.startsWith("#EXT-X-DATERANGE") && l.includes("stitched-ad"));
      const edge = shape(text);
      if (line && edge) {
        const start = Date.parse((/START-DATE="([^"]+)"/.exec(line) || [])[1]);
        const filled = Number((/POD-FILLED-DURATION="?([\d.]+)/.exec(line) || [])[1]);
        const length = Number((/POD-LENGTH="?(\d+)/.exec(line) || [])[1]);
        const position = Number((/POD-POSITION="?(\d+)/.exec(line) || [])[1]);
        const left = start + (filled * 1000 * (length - position)) / length - edge.last;
        if (left > 0 && left < 600000) return left + TAIL;
      }
      return 180000 + TAIL;
    }

    // A playlist of a prepared session, made to follow the player's own one: the
    // player's segment numbers if this session counts in another way. Its hints at
    // the next two segments stay (low latency): a segment file is the same for each
    // session, so they bring the player 4 s of live video more before the next read.
    function fit(text) {
      let out = text;
      const mine = shape(out);
      if (anchor && mine) {
        const shift = anchor.seq + Math.round((mine.first - anchor.first) / anchor.step) - mine.seq;
        if (Math.abs(shift) > 2) out = out.replace(/^(#EXT-X-(?:MEDIA|TWITCH-LIVE)-SEQUENCE:)(\d+)/gm, (all, tag, n) => tag + (Number(n) + shift));
      }
      return out;
    }

    // The player's master playlist: which channel, which renditions.
    function learn(url, text) {
      const name = /\/channel\/hls\/([^/]+)\.m3u8$/.exec(url.pathname);
      if (!name) return;
      const login = name[1].toLowerCase();
      if (login !== channel) {
        channel = login;
        known = new Map();
        ready = [];
        told = false;
        proven = false;
        clean = 0;
        hold = 0;
        fails = 0;
        anchor = null;
        ads = null;
        gone = new Set();
        goneEnd = 0;
        turn++;
      }
      base = url.origin + url.pathname;
      query = KEEP.filter((k) => url.searchParams.has(k)).map((k) => k + "=" + encodeURIComponent(url.searchParams.get(k))).join("&");
      if (known.size > KNOWN) known = new Map();
      for (const [rendition, address] of renditions(text)) known.set(address, rendition);
    }

    // A session can be used when it is not spent and does not wait for its second read.
    const free = (rendition) => (s) => !s.used && !s.again && (!rendition || s.urls.has(rendition));

    const afterFail = () => now() + Math.min(TTL, BACKOFF * 2 ** fails++);

    function full() {
      if (told || ready.filter(free()).length < SIZE) return;
      told = true;
      say("ready for the next ad break of " + channel + ": " + SIZE + " prepared streams");
    }

    // One new session: token without account, master playlist, one read.
    async function prepare() {
      busy++;
      const mine = turn;
      try {
        const body = {
          operationName: "PlaybackAccessToken",
          variables: { isLive: true, login: channel, isVod: false, vodID: "", playerType: "embed", platform: "site" },
          extensions: { persistedQuery: { version: 1, sha256Hash: "ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9" } },
        };
        const answer = await native.call(self, GQL, { method: "POST", headers: { "Client-ID": CLIENT }, body: JSON.stringify(body), credentials: "omit" });
        const token = (await answer.json()).data.streamPlaybackAccessToken;
        const master = await get(base + "?" + query + (query ? "&" : "") + "p=" + Math.floor(Math.random() * 9999999) + "&sig=" + token.signature + "&token=" + encodeURIComponent(token.value));
        if (master.status !== 200) throw new Error("master");
        const urls = renditions(await master.text());
        if (!urls.size) throw new Error("renditions");
        const read = await get(urls.values().next().value);
        if (read.status !== 200) throw new Error("playlist");
        const text = await read.text();
        if (mine !== turn || ads) return; // another channel now, or a break began in between
        // An ad right at the start: the channel has prerolls. The session is kept
        // and read again after its ad. Until that has worked one time on this
        // channel, it is the only one.
        const again = hasAds(text) ? now() + rest(text) + AFTER : 0;
        ready.push({ born: now(), urls, used: false, again });
        fails = 0;
        if (again && !proven) hold = again;
        full();
      } catch {
        if (mine === turn) hold = afterFail();
      } finally {
        busy--;
      }
    }

    // The second read of a session that started with an ad.
    async function reread(session) {
      busy++;
      const mine = turn;
      const drop = () => { ready = ready.filter((s) => s !== session); };
      try {
        const read = await get(session.urls.values().next().value);
        if (read.status !== 200) throw new Error("playlist");
        const text = await read.text();
        if (mine !== turn || ads) return;
        if (hasAds(text)) {
          drop();
          proven = false;
          hold = now() + QUIET;
          return;
        }
        session.again = 0;
        session.born = now();
        proven = true;
        full();
      } catch {
        if (mine === turn) {
          drop();
          hold = afterFail();
        }
      } finally {
        busy--;
      }
    }

    // A clean playlist of the player: remember it, end a break, keep the pool full.
    function onClean(text) {
      const t = now();
      if (ads) {
        say("ad break over after " + Math.round((t - ads.at) / 1000) + " s: " + (ads.reads ? "live stream shown from " + ads.reads + " prepared streams" : "no prepared stream was used"));
        gone = ads.ids;
        goneEnd = ads.end;
        ads = null;
        ready = [];
        told = false;
        hold = t + QUIET;
      }
      anchor = shape(text) || anchor;
      clean++;
      ready = ready.filter((s) => t - s.born < TTL);
      if (clean < WATCH || busy) return;
      const due = ready.find((s) => s.again && t >= s.again);
      if (due) {
        reread(due);
        return;
      }
      if (t < hold || ready.length >= SIZE) return;
      // Two at a time while the pool is small, once a session of this channel was clean at once.
      const two = ready.length + 2 <= EARLY && ready.some((s) => !s.again);
      prepare();
      if (two) prepare();
    }

    // A session for this break: not spent, and not read in the last seconds before it.
    const usable = (rendition) => (s) => free(rendition)(s) && s.born < ads.at - RECENT;

    // Time to wait between two reads, so that the unused sessions last to the end.
    function gap(t, rendition) {
      const left = ready.filter(usable(rendition)).length;
      if (!left || t >= ads.end) return GAP_MAX;
      return Math.min(GAP_MAX, Math.max(GAP_MIN, (ads.end - t) / left));
    }

    // The next unused session, read one time. Null: nothing to show from the pool.
    async function take(rendition) {
      for (let tries = 0; tries < 2; tries++) {
        const session = ready.find(usable(rendition));
        if (!session) return null;
        session.used = true;
        let text;
        try {
          const read = await get(session.urls.get(rendition));
          if (read.status !== 200) return null;
          text = await read.text();
        } catch {
          return null;
        }
        if (!ads) return null;
        if (!hasAds(text)) {
          ads.bad = 0;
          ads.reads++;
          const shown = { text: fit(text), at: now() };
          ads.shown.set(rendition, shown);
          return shown.text;
        }
        ads.bad++;
        say("a prepared stream has ads on its first read");
        if (ads.bad >= 2) {
          ads.off = true;
          say("prepared streams have ads in this break: the stream script handles it as before");
          return null;
        }
      }
      return null;
    }

    // An ad playlist of the player. Answer: the text to show, or null for the player's own.
    async function onAds(rendition, text) {
      const t = now();
      const ids = adIds(text);
      if (!ads) {
        // The break that just ended, still listed by the player's session while the vendored
        // script plays a clean backup: its ads, or a later ad of its pod. No new break.
        if (ids.length && (t < goneEnd || ids.every((id) => gone.has(id)))) {
          for (const id of ids) gone.add(id);
          return null;
        }
        ads = { at: t, end: t + rest(text), shown: new Map(), waiting: new Map(), reads: 0, bad: 0, off: false, ids: new Set() };
        say("ad break on " + channel + ", about " + Math.round((ads.end - t - TAIL) / 1000) + " s of ads: " + ready.filter(usable()).length + " prepared streams");
      }
      const mine = ads;
      for (const id of ids) mine.ids.add(id);
      if (mine.off) return null;
      const shown = mine.shown.get(rendition);
      if (shown && t - shown.at < gap(t, rendition)) return shown.text;
      if (!mine.waiting.has(rendition)) {
        mine.waiting.set(rendition, take(rendition).finally(() => { mine.waiting.delete(rendition); }));
      }
      const fresh = await mine.waiting.get(rendition);
      if (fresh != null) return fresh;
      // Nothing new: the last playlist still fits while its segments reach the live edge.
      return shown && !mine.off && now() - shown.at < GAP_MAX ? shown.text : null;
    }

    async function master(url, args) {
      const response = await native.apply(self, args);
      try {
        if (response.status === 200) learn(url, await response.clone().text());
      } catch { /* the player gets its answer anyway */ }
      return response;
    }

    async function media(rendition, args) {
      const response = await native.apply(self, args);
      let out = null;
      try {
        if (response.status !== 200) return response;
        const text = await response.clone().text();
        if (hasAds(text)) out = await onAds(rendition, text);
        else onClean(text);
      } catch { /* the player gets its answer anyway */ }
      return out == null ? response : new Response(out, { status: 200, headers: { "Content-Type": "application/vnd.apple.mpegurl" } });
    }

    self.fetch = function (input) {
      if (typeof input === "string") {
        const rendition = known.get(input);
        if (rendition !== undefined) return media(rendition, arguments);
        if (input.includes("/channel/hls/")) {
          let url = null;
          try { url = new URL(input); } catch { /* not an address */ }
          if (url && url.hostname === HOST) return master(url, arguments);
        }
      }
      return native.apply(self, arguments);
    };
  }

  // The vendored script starts the player's worker from a text of its own
  // (it holds the function hookWorkerFetch). That call ends here: the worker
  // gets the same text with `pool` in front. Any other worker is not touched.
  if (!on || typeof window === "undefined" || !window || typeof window.Worker !== "function") return;
  const Native = window.Worker;
  const part = "(" + pool.toString() + ")(self);\n";
  const withPool = (url) => {
    try {
      if (typeof url !== "string" || !url.startsWith("blob:")) return url;
      const request = new window.XMLHttpRequest();
      request.open("GET", url, false);
      request.overrideMimeType("text/javascript");
      request.send();
      const text = request.responseText;
      if (request.status !== 200 || typeof text !== "string" || !text.includes("hookWorkerFetch")) return url;
      return window.URL.createObjectURL(new window.Blob([part, text], { type: "text/javascript" }));
    } catch {
      return url;
    }
  };
  window.Worker = class Worker extends Native {
    constructor(url, options) {
      super(withPool(url), options);
    }
  };
})();
