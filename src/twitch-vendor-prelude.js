// Twitch, MAIN world, document_start, all frames. Listed in manifest.json right
// before src/vendor/vaft.user.js, so it runs first. It does five things.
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
// 3. A stream that is past its ad, for the next page of the same channel.
//    On a channel with prerolls each new stream session starts with an ad of
//    its own (measured 2026-12-16: 30 s on each player type). A reload of the
//    page, or the channel opened again in a new tab, makes a new session, so
//    the ad, and the wait for it, starts again. The player's own session of
//    the page before is past its ad, and a read of it is clean. So the worker
//    part tells the page, at most once a minute, the playlist addresses of the
//    player's clean session; the page keeps them under the key
//    "gk.twitch.warm" (8 minutes, 16 channels). The next player's worker gets
//    them in its start text and answers an ad playlist at the start from that
//    session, read again at each request of the player, as long as it stays
//    clean. Only addresses of Twitch's own playlist hosts are used. What the
//    page writes under the key can at most give the player another Twitch
//    playlist or none: it cannot switch the pool off.
//
//    A first visit in an ad has no such session (measured 2026-12-21: more than
//    30 s black). Then the worker part shows Twitch's own recording of the
//    running stream: it had no ad on 29 of 41 such channels, counts the same
//    seconds of the stream as the live playlist, and is 4 to 13 s behind it.
//    When the player's own playlist is clean, it takes over where the recording
//    ended, with the segment numbers and times going on, so the player sees one
//    stream. Without a recording the vendored script handles the ad as before.
//
//    The recording also stands in for a break that the pool cannot cover: one
//    in the first seconds after a clean start, or one that is longer than the
//    prepared sessions last. The player is at the live edge then, so the last
//    20 to 30 s are shown a second time, and the picture goes on. And at a
//    start with an ad one new session is opened at the same time: at times
//    Twitch gives the start ad to the page's own player type only (measured
//    2026-12-22), and that session is live at once.
//
// 4. The channels the viewer can see (`prepareSeen` in the page part). For a
//    channel without a recording a session is opened while its link is in
//    view, and is kept as in 3. A click on it then shows the live stream at
//    once (measured 2026-12-22: 2 s; without it 33 to 35 s). One worker plays
//    all channels opened in the page, so the page also sends it the list.
//
//    The pool has no switch in the page. Until 0.3.29 the page's localStorage
//    key "gk.twitch.breakPool" = "off" turned it off, and any script of the
//    page could write that key (audit of 0.3.28, MEDIUM-02).
//
// 5. No label (`quietLabel` in the page part). While the vendored script keeps
//    an ad away, it writes "Blocking ads" in a corner of the player. Adgecko
//    works without a word (the owner, 2026-12-23), so that label is not
//    visible. One case is still told, in plain words: Twitch has only ads, so
//    the picture stays black for a while.
//
// No global is added. The page built-ins that the worker hook needs are taken
// here, at document_start, before any script of the page runs: a page that
// replaces them later neither sees the pool's text nor stops it.
(() => {
  try {
    localStorage.setItem("twitchAdSolutions_updateCheck", "false");
    localStorage.removeItem("twitchAdSolutions_updateCheckCache");
  } catch {
    // storage is blocked for this page
  }

  // Runs in the worker, before the vendored worker code. It takes the place
  // of `fetch` there, so the vendored code and the player ask through it.
  function pool(self, tag, warm) {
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
    const DUE = 3;            // up to this many are read again at the same time
    const RENEW = 120000;     // such a session gets its successor this long before it is replaced
    const BACKOFF = 30000;    // and for this time after a failed request, doubled each time, up to TTL
    const KNOWN = 400;        // playlist addresses kept
    const WARM_EVERY = 60000; // the page is told the player's clean session at most this often
    const OPEN_LIMIT = 5000;  // the recording must be open after this time, or the vendored script handles the ad
    const NEW_LIMIT = 1500;   // a new session at a start ad must be read after this time, or the recording is shown
    const RECORD_EVERY = 4000; // the recording gets a new segment each 10 s: it is read at most this often
    const GET_LIMIT = 4000;   // a playlist without an answer after this time counts as failed
    const GAP_SPARE = 10000;  // longest time between two reads from the pool while the recording stands by
    const RECORD_STUCK = 15000; // no new segment for this time: the recording is not used after the ad
    const RECORD_START = 3;   // segments of the recording the player starts with (30 s)
    const RECORD_BACK = 2;    // and when it goes back to the recording from the live stream (20 s)
    const RECORD_LAST = 20000; // after a failed read its last playlist is used for this time
    const RECORD_LATE = 60;   // a recording that ends this many seconds before the live stream is not the running one
    const AWAY = 20000;       // no request of the player for this time in an ad: it left the channel
    const LIVE_LEFT = 4;      // live segments (8 s) behind a finished ad that are enough to play
    const WARM_HOSTS = [".ttvnw.net", ".live-video.net"]; // Twitch's playlist hosts

    const native = self.fetch;
    const now = () => self.Date.now();
    const say = (text) => { try { self.console.log("[Adgecko] " + text); } catch { /* no console */ } };
    const hasAds = (text) => MARKS.some((m) => text.includes(m));
    const get = (url) => native.call(self, url, { credentials: "omit", signal: AbortSignal.timeout(GET_LIMIT) });

    let channel = null;       // login name of the watched channel
    let base = "";            // the player's master playlist address without its query
    let query = "";           // the copied stream parameters
    const known = new Map();    // playlist address of the player -> { login, rendition, all }, of each channel in this worker
    let ready = [];           // prepared sessions: { born, urls: rendition -> address, used, again }
    let clean = 0;            // clean playlist requests of the player
    let busy = 0;             // sessions being prepared or read a second time now
    let told = false;         // the console line for a full pool was written
    let proven = false;       // on this channel a session that started with an ad was clean at its second read
    let starts = false;       // the player's own session started with an ad: so do the prepared ones
    let soon = null;          // the recording asked for with the player's first playlist (`openEarly`)
    let taped = null;         // the recording the player is on, also after its ad, until the pool is ready (`stay`)
    let hold = 0;             // no session is prepared before this time
    let fails = 0;            // failed tries in a row
    let anchor = null;        // numbers and times of the player's last clean playlist
    let latest = "";          // the player's last clean playlist
    const hints = new Map();  // address of a hinted segment that the player got -> it asked for it
    let ads = null;           // the running break
    let gone = new Set();     // the ids of the ads of the last break
    let goneEnd = 0;          // the end of the last break's pod, as Twitch told it
    let turn = 0;             // changes with the channel: a late answer for the old one is dropped
    let page = null;          // the page's channel (catchUp below)
    let adFree = false;       // the player's own token says this viewer gets no ads (Turbo, a subscription)
    let turbo = false;        // the same token says Turbo: no ads on any channel, the page prepares none
    let adsSeen = false;      // an ad came on this channel anyway: the token is not trusted then
    let current = new Map();  // rendition -> address, from the player's newest master playlist
    let played = null;        // the same of the session that was asked for last
    let warmAt = 0;           // the page was last told the player's clean session then
    let warmSaid = false;     // the console line for a session of an earlier page was written
    const sizes = new Map();  // rendition -> resolution, from all master playlists of this channel
    let joint = null;         // the recording as the player last got it: { edges, end, shift, next, text, time, rec }, a kept session's end also with `live`, Twitch's number of the segment after it; null: nothing to join
    let heard = 0;            // Twitch last answered a playlist request of the player then

    // The player's token (a JSON text in the master playlist's address) says
    // whether Twitch shows this viewer ads. With "hide_ads": true or
    // "show_ads": false no session is prepared (audit of 0.3.28, LOW-03):
    // about 60 requests each 8 minutes saved. Only these two fields and
    // "turbo" are read, and nothing of the token leaves the worker. On any doubt: false, and the
    // pool works as before.
    function tokenSaysAdFree(url) {
      try {
        const t = JSON.parse(url.searchParams.get("token") || "");
        turbo = !!t && t.turbo === true;
        return !!t && typeof t === "object" && (t.hide_ads === true || t.show_ads === false);
      } catch {
        return false;
      }
    }

    // rendition -> playlist address, from a master playlist. A rendition is
    // its name and its video codec: "1080p60 avc1", "1080p60 hev1", "audio_only mp4a".
    // The name is STABLE-VARIANT-ID in Twitch's v2 API and VIDEO in the v1 API.
    function variants(text) {
      const out = [];
      const lines = text.split("\n");
      for (let i = 0; i < lines.length - 1; i++) {
        if (!lines[i].startsWith("#EXT-X-STREAM-INF")) continue;
        const size = (/RESOLUTION=([^,]+)/.exec(lines[i]) || [])[1] || "";
        const name = (/STABLE-VARIANT-ID="([^"]+)"/.exec(lines[i]) || /VIDEO="([^"]+)"/.exec(lines[i]) || [])[1] || size;
        const codec = /CODECS="([a-z0-9]+)/.exec(lines[i]);
        const url = lines[i + 1].trim();
        if (name && url && !url.startsWith("#")) out.push({ rendition: name + " " + (codec ? codec[1] : ""), size, url });
      }
      return out;
    }
    const renditions = (text) => new Map(variants(text).map((v) => [v.rendition, v.url]));

    // First number, first time, last time and time per segment of a playlist.
    function shape(text) {
      const seq = /^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(text);
      const times = text.match(/^#EXT-X-PROGRAM-DATE-TIME:.+$/gm);
      if (!seq || !times || times.length < 2) return null;
      const first = Date.parse(times[0].slice(25).trim());
      const last = Date.parse(times[times.length - 1].slice(25).trim());
      const step = (last - first) / (times.length - 1);
      if (!(step > 0)) return null;
      // Twitch's own number of the first segment, the same in every session (measured
      // 2026-12-22). Null: the list starts with an ad, or it has no such number.
      const live = /^#EXT-X-TWITCH-LIVE-SEQUENCE:(\d+)/m.exec(text.slice(0, text.search(/^#EXTINF:/m)));
      return { seq: Number(seq[1]), first, last, step, live: live ? Number(live[1]) : null };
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
      // By the last time alone: also a list of one segment tells it.
      const edge = Date.parse((text.match(/^#EXT-X-PROGRAM-DATE-TIME:.+$/gm) || []).slice(-1).join("").slice(25).trim());
      if (line && edge) {
        const start = Date.parse((/START-DATE="([^"]+)"/.exec(line) || [])[1]);
        const filled = Number((/POD-FILLED-DURATION="?([\d.]+)/.exec(line) || [])[1]);
        const length = Number((/POD-LENGTH="?(\d+)/.exec(line) || [])[1]);
        const position = Number((/POD-POSITION="?(\d+)/.exec(line) || [])[1]);
        const left = start + (filled * 1000 * (length - position)) / length - edge;
        if (left > 0 && left < 600000) return left + TAIL;
      }
      return 180000 + TAIL;
    }

    // A playlist of a prepared session, made to follow the player's own one: the
    // player's segment numbers if this session counts in another way. Its hints at
    // the next two segments stay (low latency): a segment file is the same for each
    // session, so they bring the player 4 s of live video more before the next read.
    // A kept session is read many times: its first shift stays (segments of odd lengths
    // would change it). At the start it keeps its own numbers: the player has none yet,
    // and a session with an ad at its start counts from 0, so older segments would get
    // numbers below 0 (measured 2026-12-22: the player then lost a segment). `join` puts
    // the player's own session behind it.
    function fit(text, session) {
      let out = text;
      const mine = shape(out);
      if (anchor && mine) {
        // By Twitch's own segment numbers. The times can be off by the ads a session had
        // (0.235 s for each), and rounding then took the segment next to the right one.
        const exact = (clean || anchor.given) && anchor.live !== null && mine.live !== null;
        let shift = session.shift;
        if (exact) shift = anchor.seq + mine.live - anchor.live - mine.seq;
        else if (shift === undefined) {
          shift = session.warm && !clean ? 0 : anchor.seq + Math.round((mine.first - anchor.first) / anchor.step) - mine.seq;
          // The player's new session counts from 0 at its start ad, this list begins before that.
          if (!clean && mine.seq + shift < 0) {
            anchor.seq -= mine.seq + shift;
            shift = -mine.seq;
          }
        }
        if (session.warm) session.shift = shift;
        // At a start too: Twitch's own number stays as it is, the next lists count by it.
        if (exact || (!clean && mine.live !== null)) out = shift ? out.replace(/^(#EXT-X-MEDIA-SEQUENCE:)(\d+)/m, (all, tag, n) => tag + (Number(n) + shift)) : out;
        else if (Math.abs(shift) > 2) out = out.replace(/^(#EXT-X-(?:MEDIA|TWITCH-LIVE)-SEQUENCE:)(\d+)/gm, (all, tag, n) => tag + (Number(n) + shift));
      }
      return out;
    }

    // Twitch lists an ad for about 30 s after its end, with the live segments behind it.
    // The same playlist from its first live segment on: with the number and the time Twitch
    // itself gives that segment once the ad is off the list (measured 2026-12-22). Without
    // LIVE_LEFT live segments behind the last ad the text stays as it is.
    function pastAd(text) {
      if (!hasAds(text)) return text;
      const lines = text.split("\n");
      const isAd = (l) => l.startsWith("#EXTINF") && !/,live\s*$/.test(l);
      let from = 0;
      lines.forEach((l, i) => { if (isAd(l)) from = i; });
      while (from < lines.length && (!lines[from] || lines[from].startsWith("#"))) from++;
      const before = lines.slice(0, from + 1);
      const after = lines.slice(from + 1).filter((l) => l && !l.startsWith("#EXT-X-DATERANGE") && l.trim() !== "#EXT-X-DISCONTINUITY");
      if (after.filter((l) => l.startsWith("#EXTINF")).length < LIVE_LEFT) return text;
      const cut = before.filter((l) => l.startsWith("#EXTINF"));
      const time = cut.reduce((sum, l) => sum + parseFloat(l.slice(8)), 0);
      // The first live segment behind the ad brings its own number.
      const numbered = after.some((l) => l.startsWith("#EXT-X-TWITCH-LIVE-SEQUENCE:"));
      const head = before
        .filter((l) => !(numbered && l.startsWith("#EXT-X-TWITCH-LIVE-SEQUENCE:")))
        .filter((l) => /^#(?:EXTM3U|EXT-X-(?:VERSION|TARGETDURATION|MEDIA-SEQUENCE|TWITCH-))/.test(l))
        .map((l) => l
          .replace(/^(#EXT-X-(?:MEDIA|TWITCH-LIVE)-SEQUENCE:)(\d+)/, (all, tag, n) => tag + (Number(n) + cut.length))
          .replace(/^(#EXT-X-TWITCH-ELAPSED-SECS:)([\d.]+)/, (all, tag, n) => tag + (Number(n) + time).toFixed(3)));
      const map = before.filter((l) => l.startsWith("#EXT-X-MAP")).slice(-1);
      return [...head, ...map, ...after, ""].join("\n");
    }

    // The player's master playlist: which channel, which renditions.
    function learn(url, text) {
      const name = /\/channel\/hls\/([^/]+)\.m3u8$/.exec(url.pathname);
      if (!name) return;
      const login = name[1].toLowerCase();
      if (login !== channel) {
        channel = login;
        ready = [];
        told = false;
        proven = false;
        starts = false;
        soon = null;
        taped = null;
        clean = 0;
        hold = 0;
        fails = 0;
        anchor = null;
        latest = "";
        for (const k of known.values()) k.all.step = null;
        ads = null;
        gone = new Set();
        goneEnd = 0;
        adsSeen = false;
        warmAt = 0;
        warmSaid = false;
        joint = null;
        sizes.clear();
        turn++;
      }
      adFree = tokenSaysAdFree(url) && !adsSeen;
      tell({ turbo: turbo && adFree });
      base = url.origin + url.pathname;
      query = KEEP.filter((k) => url.searchParams.has(k)).map((k) => k + "=" + encodeURIComponent(url.searchParams.get(k))).join("&");
      current = renditions(text);
      // A backup of the vendored script lists low qualities only: the player's own stay known.
      for (const v of variants(text)) sizes.set(v.rendition, v.size);
      for (const [rendition, address] of current) known.set(address, { login, rendition, all: current });
      // The oldest addresses go, never those of the session that plays.
      for (const [address, k] of known) {
        if (known.size <= KNOWN) break;
        if (k.all !== played && k.all !== current) known.delete(address);
      }
    }

    // A playlist address of Twitch's own hosts, nothing else.
    function twitchPlaylist(address) {
      try {
        const u = new URL(address);
        return u.protocol === "https:" && !u.username && !u.password && !u.port && u.pathname.endsWith(".m3u8") && WARM_HOSTS.some((h) => u.hostname.endsWith(h));
      } catch {
        return false;
      }
    }

    // The kept session of this channel, past its own ad: the player's of an earlier
    // page, or one the page prepared. Looked up when an ad comes, behind the pool's sessions.
    function seed() {
      try {
        const entry = warm && typeof warm === "object" && Object.prototype.hasOwnProperty.call(warm, channel) ? warm[channel] : null;
        if (!entry || typeof entry.at !== "number" || !Array.isArray(entry.urls)) return;
        const t = now();
        if (!(entry.at <= t && t - entry.at < TTL)) return;
        const urls = new Map();
        for (const pair of entry.urls.slice(0, 16)) {
          if (Array.isArray(pair) && typeof pair[0] === "string" && pair[0].length <= 60 && typeof pair[1] === "string" && pair[1].length <= 2000 && twitchPlaylist(pair[1])) urls.set(pair[0], pair[1]);
        }
        // Not the player's own session, which has the ad now, and none that is here already.
        const here = (u) => known.has(u) || ready.some((s) => [...s.urls.values()].includes(u));
        if (!urls.size || [...urls.values()].some(here)) return;
        const kept = { born: entry.at, urls, used: false, again: 0, warm: true };
        // At a start before the pool's own ones: these can be from a visit long ago.
        if (clean) ready.push(kept);
        else ready.unshift(kept);
      } catch { /* no such session then */ }
    }

    function tell(data) {
      try {
        page = page || new self.BroadcastChannel(tag);
        page.postMessage(data);
      } catch { /* the page is not told */ }
    }

    // A session can be used when it is not spent and does not wait for its second read. In a
    // break in the middle of a stream that read is left out: it would use the session up, and
    // one that was read only at its opening is clean too once its own ad is over (16 of 16,
    // measured 2026-12-22).
    const free = (rendition) => (s) => !s.used && (!s.again || (!!ads && !ads.start && now() >= s.again)) && (!rendition || s.urls.has(rendition));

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
        const answer = await native.call(self, GQL, { method: "POST", headers: { "Client-ID": CLIENT }, body: JSON.stringify(body), credentials: "omit", signal: AbortSignal.timeout(OPEN_LIMIT) });
        const token = (await answer.json()).data.streamPlaybackAccessToken;
        const master = await get(base + "?" + query + (query ? "&" : "") + "p=" + Math.floor(Math.random() * 9999999) + "&sig=" + token.signature + "&token=" + encodeURIComponent(token.value));
        if (master.status !== 200) throw new Error("master");
        const urls = renditions(await master.text());
        if (!urls.size) throw new Error("renditions");
        const read = await get(urls.values().next().value);
        if (read.status !== 200) throw new Error("playlist");
        const text = await read.text();
        if (mine !== turn || (ads && !ads.start)) return; // another channel now, or a break began in between
        // An ad right at the start: the channel has prerolls. The session is kept
        // and read again after its ad. Until that has worked one time on this
        // channel, it is the only one. Where the player's own session started with an
        // ad, all are opened at once, and read again when enough live segments follow
        // the ad, also while Twitch still lists it.
        const again = hasAds(text) ? now() + rest(text) + AFTER - (starts ? TAIL : 0) : 0;
        const session = { born: now(), urls, used: false, again, ad: !!again, late: !starts };
        ready.push(session);
        fails = 0;
        if (again && !proven && !starts) hold = again;
        full();
        return session;
      } catch {
        if (mine === turn) hold = afterFail();
      } finally {
        busy--;
      }
      return null;
    }

    // At a start with an ad: a new session without account. Mostly it has an ad too, but
    // at times Twitch gives only the page's own player type one (measured 2026-12-22: for
    // some minutes 23 of 60 channels for that type, 0 of 60 for each other one). Without an
    // ad it plays from here on as a kept session does, until the player's own ad is over.
    async function newStream(mine) {
      const session = await prepare();
      if (!session || session.again || ads !== mine || clean || taped) return;
      session.warm = true;
      session.fresh = true;
      ready = [session, ...ready.filter((s) => s !== session)];
    }

    // The second read of a session that started with an ad.
    async function reread(session) {
      busy++;
      const mine = turn;
      const drop = () => { ready = ready.filter((s) => s !== session); };
      session.again = Infinity; // not for a break while it is read
      try {
        const read = await get(session.urls.values().next().value);
        if (read.status !== 200) throw new Error("playlist");
        const text = pastAd(await read.text());
        if (mine !== turn || (ads && !ads.start)) {
          drop(); // a break began meanwhile: this was its one clean read
          return;
        }
        if (hasAds(text)) {
          // Too few live segments behind the ad yet: once more when Twitch no longer lists it.
          if (!session.late) {
            session.late = true;
            session.again = now() + TAIL;
            return;
          }
          drop();
          proven = false;
          starts = false;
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
        say("ad break over after " + Math.round((t - ads.at) / 1000) + " s: " + (joint && joint.live == null ? "the recording of the running stream was shown" : ads.reads ? "live stream shown from " + ads.reads + " prepared streams" : "no prepared stream was used"));
        // The page catches up to the usual distance from live. After a break the
        // vendored script handled, it reloads the player itself: no message then.
        // Not on the recording: it brings video each 10 s only, the player needs its distance
        // there. `backToLive` tells the page when the live stream has taken over.
        // On the recording the player still gets video each 10 s only (`stay` tells the end).
        tell({ ads: taped ? t + TTL : 0 });
        if (ads.reads && !ads.off && !ads.warm && !taped) tell({ covered: true, at: ads.at, channel });
        gone = ads.ids;
        // After a start that a kept session covered, ads that come now are of a new break: the
        // vendored script played no backup. Also after `nextBreak`: the player's own session
        // can still get the ads of that break.
        goneEnd = ads.next || (ads.start && ads.reads) ? 0 : ads.end;
        // The sessions prepared during the player's own ad had an ad of their own: they
        // are for the next break. After any other break the pool is made again.
        if (ads.start) ready = ready.filter((s) => !s.used && (s.warm || s.born >= ads.at));
        else if (ads.next) ready = ready.filter((s) => !s.used);
        else {
          ready = [];
          told = false;
          hold = t + QUIET;
        }
        ads = null;
      }
      anchor = shape(text) || anchor;
      latest = text;
      hinted(text);
      clean++;
      ready = ready.filter((s) => t - s.born < TTL);
      // This session is past any ad of its start: the next page of this channel may use it.
      if (!adFree && current.size && t - warmAt >= WARM_EVERY) {
        warmAt = t;
        const urls = [...current].filter(([, address]) => twitchPlaylist(address));
        if (urls.length) tell({ warm: { channel, at: t, urls } });
      }
      if (clean >= WATCH || starts) fill(t);
    }

    // The next sessions of the pool, at a request of the player.
    function fill(t) {
      if (adFree || busy) return;
      const due = ready.filter((s) => s.again && t >= s.again).slice(0, DUE);
      if (due.length) {
        due.forEach(reread);
        return;
      }
      // Sessions with an ad at their start need a minute: the next ones are opened before
      // the old ones go, or a break in that minute would find none.
      if (t < hold || ready.filter((s) => !s.ad || s.again || t - s.born < TTL - RENEW).length >= SIZE) return;
      // Two at a time while the pool is small, once a session of this channel was clean
      // at once, or when all of them start with an ad.
      const two = ready.length + 2 <= EARLY && (starts || ready.some((s) => !s.again));
      prepare();
      if (two) prepare();
    }

    // A session for this break: not spent, and not read in the last seconds before it.
    // A session of an earlier page is the player's own one: it was read to the end of that page.
    const usable = (rendition, start = ads && ads.at) => (s) => free(rendition)(s) && (s.warm ? now() - s.born < TTL : s.born < start - RECENT);

    // The time that the sessions must cover: to the end of the ads and a little more. Twitch
    // lists the ads longer, but the player's own stream can be shown without them by then
    // (`pastAd`). At a start, where a kept session is shown, to the end of that list.
    const lasts = () => (clean ? ads.end - TAIL + AFTER : ads.end);

    // Time to wait between two reads, so that the unused sessions last to the end. Twitch can
    // play ads longer than it told: they are read at the shortest distance then.
    function gap(t, rendition) {
      const left = ready.filter(usable(rendition)).length;
      if (!left) return GAP_MAX;
      return Math.min(ads.spare && !ads.spare.off ? GAP_SPARE : GAP_MAX, Math.max(GAP_MIN, (lasts() - t) / left));
    }

    // Too few sessions for this break: a player at the live edge has only a few seconds in
    // hand, so reads that are far apart stop the picture. The recording is opened at the
    // start of the break then. The sessions are read close together, and it takes over
    // when they are spent. Without a recording that is up to date they are spread over the
    // break as before.
    function standBy(mine, rendition, t) {
      const left = ready.filter(usable(rendition)).length;
      if (!left || (lasts() - t) / left <= (left < SIZE - 2 ? 10000 : 14000)) return;
      mine.recording = openRecording();
      const live = seconds(latest);
      mine.recording.then(async (rec) => {
        const pick = !rec.off && live && choose(rec, rendition);
        if (pick && upToDate(await recorded(pick), live)) mine.spare = rec;
      }).catch(() => { /* it cannot be read: the sessions are spread */ });
    }

    // The kept session that is shown since the start gets an ad: a break for the whole channel
    // began, while Twitch still lists the ad that the player's own session started with (seen
    // live 2026-12-22). From here on it is a break as in the middle of a stream: the sessions
    // prepared since the start are older than it, and the player's numbers are the ones of
    // the kept session.
    function nextBreak(text) {
      const mine = shape(ads.last);
      if (!mine || mine.live === null) return false;
      const t = now();
      clean = 1;
      anchor = mine;
      latest = ads.last;
      ads.start = false;
      ads.next = true;
      ads.at = t;
      ads.end = t + rest(text);
      tell({ ads: ads.end });
      say("a new ad break on " + channel + " right after the start: " + ready.filter(usable()).length + " prepared streams");
      return true;
    }

    // The next unused session, read one time. Null: nothing to show from the pool.
    async function take(rendition) {
      const failed = new Set();
      const own = turn;
      for (let tries = 0; tries < 2; tries++) {
        if (!ads || own !== turn) return null; // it ended during a read that failed
        const session = ready.find((s) => !failed.has(s) && usable(rendition)(s));
        if (!session) return null;
        session.used = !session.warm;
        let text;
        try {
          const read = await get(session.urls.get(rendition));
          if (read.status !== 200) {
            session.used = true;
            say("a " + (session.warm ? "kept" : "prepared") + " stream is gone (status " + read.status + ")");
            continue; // the next one
          }
          text = await read.text();
          // Twitch has closed this session: it gets nothing new. The next one goes on. (The mark
          // alone does not stop Twitch's player, tried on a live channel 2026-12-22.)
          if (text.includes("#EXT-X-ENDLIST")) {
            session.used = true;
            say("a " + (session.warm ? "kept" : "prepared") + " stream was closed by Twitch");
            continue;
          }
          if (session.warm || session.ad) text = pastAd(text);
        } catch {
          failed.add(session); // no network for a moment: a kept one is asked again at the player's next request
          continue;
        }
        if (!ads || own !== turn) return null;
        if (!hasAds(text)) {
          ads.bad = 0;
          ads.reads++;
          ads.raw = false; // the player sees the numbers of the prepared sessions again
          // A session of an earlier page is past its ad and stays clean: it is read
          // again at each request of the player, as the player read it on that page.
          if (session.warm) {
            if (!clean) ads.warm = true;
            if (!warmSaid) {
              warmSaid = true;
              say("an ad at the start of " + channel + (session.fresh ? ": a new stream without an ad is shown" : ": a kept stream is shown, it is past its ad"));
            }
          }
          // Right behind a kept session: its last list has the player's numbers.
          if (!clean && !session.warm && ads.warm && ads.last && !(anchor && anchor.given)) {
            anchor = shape(ads.last) || anchor;
            if (anchor) anchor.given = true;
          }
          const shown = { text: fit(text, session), at: now(), warm: !!session.warm };
          // At a start ad the player's own list tells no live number: the first list that it
          // was given does, and the next ones count from there.
          if (!clean && !session.warm && !(anchor && anchor.given)) {
            anchor = shape(shown.text) || anchor;
            if (anchor) anchor.given = true;
          }
          ads.shown.set(rendition, shown);
          ads.last = shown.text;
          hinted(shown.text);
          // The player's own session goes on where this one ends, as after a recording.
          // Its end is counted from the segments: Twitch's total also has the hinted ones.
          const at = (session.warm && !clean) || ads.next ? seconds(shown.text) : null;
          const last = at && shape(shown.text);
          if (last) {
            const lengths = shown.text.match(/^#EXTINF:[\d.]+/gm).map((l) => parseFloat(l.slice(8)));
            const end = at.from + lengths.reduce((sum, x) => sum + x, 0);
            if (!(joint && joint.end > end)) joint = { edges: [end], end, shift: 0, next: last.seq + lengths.length, text: shown.text, live: last.live === null ? null : last.live + lengths.length, time: last.last + lengths.at(-1) * 1000, rec: null };
          }
          return shown.text;
        }
        if (session.warm && session.used) continue; // another quality saw this ad at the same moment
        session.used = true;
        if (session.warm && !clean && ads.reads && nextBreak(text)) {
          tries = -1; // the sessions of this break are asked now
          continue;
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

    // ---- a first visit in an ad: Twitch's recording of the running stream ----

    // First and last second of the stream that a live playlist tells.
    function seconds(text) {
      const from = /^#EXT-X-TWITCH-ELAPSED-SECS:([\d.]+)/m.exec(text);
      const to = /^#EXT-X-TWITCH-TOTAL-SECS:([\d.]+)/m.exec(text);
      return from && to ? { from: Number(from[1]), to: Number(to[1]) } : null;
    }

    // After an ad pod the live playlist counts from the end of the pod, but its first
    // segment is the one that was running then. Twitch's live segments are 2 s long and
    // its ads 30.235 s: the live playlist then tells each time 0.235 s too late
    // (measured 2026-12-21, by the time stamps in the video files of 6 channels). The
    // recording gets the same times, or a hole of 0.235 s between the two stops the player.
    // On a channel with segments of other lengths it is off by more: `join` finds the rest.
    function podShift(text) {
      const line = text.split("\n").find((l) => l.startsWith("#EXT-X-DATERANGE") && l.includes("stitched-ad"));
      const one = Number((/[:,]DURATION="?([\d.]+)/.exec(line || "") || [])[1]);
      const ads = Number((/POD-LENGTH="?(\d+)/.exec(line || "") || [])[1]) || 1;
      return one > 0 ? (one * ads) % 2 : 0;
    }

    // Opens the recording: its id, a token without account, its master playlist. `off`: none to show.
    async function openRecording() {
      const t = now();
      const limit = { credentials: "omit", signal: AbortSignal.timeout(OPEN_LIMIT) };
      const ask = async (body) => (await (await native.call(self, GQL, { method: "POST", headers: { "Client-ID": CLIENT }, body: JSON.stringify(body), ...limit })).json()).data;
      try {
        const stream = (await ask({ query: "query($login:String!){user(login:$login){stream{archiveVideo{id}}}}", variables: { login: channel } })).user.stream;
        const id = stream && stream.archiveVideo && stream.archiveVideo.id;
        if (!/^\d+$/.test(id || "")) throw new Error("the channel has none");
        const token = (await ask({
          operationName: "PlaybackAccessToken",
          variables: { isLive: false, login: "", isVod: true, vodID: id, playerType: "site", platform: "web" },
          extensions: { persistedQuery: { version: 1, sha256Hash: "ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9" } },
        })).videoPlaybackAccessToken;
        const codecs = new URLSearchParams(query).get("supported_codecs") || "h264";
        const answer = await native.call(self, "https://" + HOST + "/vod/" + id + ".m3u8?allow_source=true&allow_audio_only=true&player_type=site&supported_codecs=" + encodeURIComponent(codecs) + "&sig=" + token.signature + "&token=" + encodeURIComponent(token.value), limit);
        if (answer.status !== 200) throw new Error(answer.status === 403 ? "for subscribers only" : "status " + answer.status);
        const list = variants(await answer.text());
        if (!list.length) throw new Error("no qualities");
        const note = "the recording of the running stream is shown (opened in " + (now() - t) + " ms)";
        return { note, at: t, list, first: null, shown: new Map() };
      } catch (e) {
        return { note: "no recording to show (" + (e && e.message) + "), the stream script handles it", off: true };
      }
    }

    // At the first playlist of the player on a channel nobody knows yet whether it has an ad.
    // The recording takes four requests, one after the other (0.5 s, measured 2026-12-22).
    // They start with the player's own request, so an ad at the start costs no time.
    // `back`: a new start on this channel, which `newStart` sees only at the answer.
    function openEarly(rendition, back) {
      if (back) soon = null; // the recording of the visit before
      if (adFree || (!back && (soon || clean || ads))) return;
      // A kept session of this channel is quicker: `onAds` asks it first.
      if (ready.some(usable(rendition, 0)) || (warm && Object.prototype.hasOwnProperty.call(warm, channel))) return;
      soon = openRecording().then((rec) => {
        const pick = !rec.off && choose(rec, rendition);
        if (pick) {
          rec.read = { url: pick.url, at: now(), list: recorded(pick) };
          rec.read.list.catch(() => { /* `readRecording` sees it */ });
        }
        return rec;
      });
    }

    // The hinted segments of a playlist that goes to the player. It asks for them through
    // `fetch` here (measured 2026-12-22, on 2 channels: each of them, at most 2 s after it was
    // listed), and it has them then under the next numbers.
    function hinted(text) {
      for (const m of text.matchAll(/^#EXT-X-TWITCH-PREFETCH:(.+)$/gm)) if (!hints.has(m[1].trim())) hints.set(m[1].trim(), false);
      for (const address of hints.keys()) {
        if (hints.size <= 40) break;
        hints.delete(address);
      }
    }

    // How many segments from number `next` on the player has from `text`, its last clean
    // playlist: listed ones (Twitch can put an ad in the place of one it showed as live just
    // before) and hinted ones.
    function taken(text, next) {
      let number = Number((/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(text) || [])[1]) + (text.match(/^#EXTINF:/gm) || []).length;
      let free = Math.max(next, number || 0);
      for (const m of text.matchAll(/^#EXT-X-TWITCH-PREFETCH:(.+)$/gm)) {
        if (number === free) {
          if (!hints.get(m[1].trim())) break;
          free++;
        }
        number++;
      }
      return free - next;
    }

    // The quality of the recording for a rendition of the player. Never another video codec:
    // the player would have to change its decoder without a mark. Without the same size, the
    // next smaller one, or the smallest. A size that is not known: the first, the source.
    // Undefined: none fits.
    function choose(rec, rendition) {
      const family = (r) => (r.split(" ")[1] || "").replace(/^hvc1$/, "hev1").replace(/^avc3$/, "avc1");
      const height = (size) => Number((size || "").split("x")[1]) || 0;
      const list = rec.list.filter((v) => !family(rendition) || !family(v.rendition) || family(v.rendition) === family(rendition));
      const size = sizes.get(rendition);
      return list.find((v) => height(size) && v.size === size) ||
        list.find((v) => v.rendition.split(" ")[0] === rendition.split(" ")[0]) ||
        (height(size) ? list.filter((v) => height(v.size) <= height(size)).sort((a, b) => height(b.size) - height(a.size))[0] : null) ||
        (height(size) ? [...list].sort((a, b) => height(a.size) - height(b.size))[0] : list[0]);
    }

    // Where the recording stands in the player's numbers and times. `text`: the player's ad
    // playlist at a start. With `step` the last playlist that the player has shown from the
    // live stream, or its ad playlist: the recording goes on behind its last live segment.
    function place(rec, text, step) {
      const live = seconds(text);
      const numbers = {
        seq: Number((/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(text) || [])[1]),
        first: Date.parse((/^#EXT-X-PROGRAM-DATE-TIME:(.+)$/m.exec(text) || [])[1]),
      };
      if (!live || !(numbers.seq >= 0) || !numbers.first) {
        rec.off = true;
        rec.note = "no recording to show (the live playlist does not tell its time), the stream script handles it";
        return;
      }
      // `zero`: the time of the stream's second 0. `back`: the last second shown live.
      Object.assign(rec, { live, seq: numbers.seq, shift: podShift(text), zero: numbers.first - live.from * 1000, back: null });
      if (!step) return;
      rec.back = live.from;
      let length = 2;
      for (const l of text.match(/^#EXTINF:.*$/gm)) {
        if (!/,live\s*$/.test(l)) break;
        rec.seq++;
        length = parseFloat(l.slice(8));
        rec.back += length;
      }
      // The hinted segments behind it that the player has already.
      const more = taken(hasAds(text) ? latest : text, rec.seq);
      rec.seq += more;
      rec.back += more * length;
      rec.seq -= step.ahead + step.apart;
      rec.late = step.late;
      rec.zero -= (step.clock - step.late) * 1000;
      rec.note = "the last seconds are shown again from the recording, it goes on through the ads";
    }

    // The segments of the recording in one quality, and where it ends.
    async function recorded(pick) {
      const answer = await native.call(self, pick.url, { credentials: "omit", signal: AbortSignal.timeout(OPEN_LIMIT) });
      if (answer.status !== 200) throw new Error("status " + answer.status);
      const segments = [];
      let at = 0;
      let length = 0;
      let map = "";
      let cut = false;
      for (const line of (await answer.text()).split("\n")) {
        if (line.startsWith("#EXTINF:")) length = parseFloat(line.slice(8));
        else if (line.startsWith("#EXT-X-DISCONTINUITY") && !line.startsWith("#EXT-X-DISCONTINUITY-")) cut = true;
        else if (line.startsWith("#EXT-X-MAP:")) map = new URL((/URI="([^"]+)"/.exec(line) || [])[1], pick.url).href;
        else if (line.trim() && !line.startsWith("#")) {
          segments.push({ at, length, map, cut, url: new URL(line.trim(), pick.url).href });
          at += length;
          cut = false;
        }
      }
      return { segments, at };
    }

    // Also not one that is longer than the stream: it is of a broadcast before this one.
    const upToDate = ({ segments, at }, live) => segments.length >= RECORD_START && Math.abs(live.to - at) <= RECORD_LATE;

    // The newest segments of the recording, as a live playlist that follows the player's numbers.
    async function readRecording(rec, rendition) {
      const old = rec.shown.get(rendition);
      if (old && now() - old.at < RECORD_EVERY) return old.text;
      const pick = choose(rec, rendition);
      if (!pick) throw new Error("not in this quality");
      const first = rec.read && rec.read.url === pick.url && now() - rec.read.at < RECORD_EVERY ? rec.read.list : null;
      rec.read = null;
      const { segments, at } = await (first || recorded(pick));
      if (!(at <= rec.end)) {
        rec.end = at;
        rec.grew = now();
      }
      // The player has no more than 30 s in hand: a recording that stands still that long is over.
      if (now() - rec.grew > RECORD_STUCK * 2) throw new Error("it does not go on");
      if (rec.first === null) {
        if (!upToDate({ segments, at }, rec.live)) throw new Error("it is not up to date");
        rec.first = segments.length - RECORD_START;
        if (rec.back !== null) {
          // Nothing is left out: from the segment with the last second shown, or an earlier one.
          const last = segments.findLastIndex((s) => s.at <= rec.back);
          rec.first = Math.max(0, Math.min(segments.length - RECORD_BACK, last));
          rec.shift = rec.back - rec.late - segments[rec.first].at;
        }
      }
      // The change from the live stream to the recording, as Twitch marks the one to an ad.
      if (rec.back !== null && segments[rec.first]) segments[rec.first].cut = true;
      const from = Math.max(rec.first, segments.length - RECORD_START - 1);
      const part = segments.slice(from);
      if (!part.length) throw new Error("it became shorter");
      const seq = rec.seq + from - rec.first;
      let out = "#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-TARGETDURATION:" + Math.ceil(Math.max(...part.map((s) => s.length))) + "\n#EXT-X-MEDIA-SEQUENCE:" + seq + "\n#EXT-X-TWITCH-LIVE-SEQUENCE:" + seq + "\n#EXT-X-TWITCH-ELAPSED-SECS:" + (part[0].at + rec.shift).toFixed(3) + "\n#EXT-X-TWITCH-TOTAL-SECS:" + (at + rec.shift).toFixed(3) + "\n";
      let shownMap = "";
      for (const s of part) {
        if (s.cut) out += "#EXT-X-DISCONTINUITY\n";
        if (s.map !== shownMap) out += '#EXT-X-MAP:URI="' + s.map + '"\n';
        shownMap = s.map;
        out += "#EXT-X-PROGRAM-DATE-TIME:" + new Date(rec.zero + (s.at + rec.shift) * 1000).toISOString() + "\n#EXTINF:" + s.length.toFixed(3) + ",live\n" + s.url + "\n";
      }
      rec.shown.set(rendition, { at: now(), text: out });
      return { text: out, edges: [...part.map((s) => s.at), at], end: at, next: seq + part.length, time: rec.zero + (at + rec.shift) * 1000 };
    }

    async function fromRecording(mine, rendition, text, step) {
      const own = turn;
      mine.recording = mine.recording || openRecording();
      const rec = await mine.recording;
      if (own !== turn) return null;
      if (!mine.noted) {
        mine.noted = true;
        if (!rec.off) place(rec, text, step);
        say((mine.start ? "an ad at the start of " : "an ad on ") + channel + ": " + rec.note);
      }
      if (!rec.off && !taped) taped = rec;
      return tape(rec, rendition);
    }

    // The recording goes on after the player's own ad, until enough sessions are ready
    // for the next break. The player is 20 to 31 s behind live on it, and a second break in
    // the first minutes is not seen. Null: the live stream takes over (`backToLive`).
    async function stay(rendition) {
      if (!taped) return null;
      const t = now();
      const enough = ready.filter((s) => free()(s) && !s.warm && s.born < t - RECENT).length >= EARLY;
      if (enough || taped.off || !joint || joint.live != null || t - taped.at > TTL || t - taped.grew > RECORD_STUCK) {
        taped = null;
        tell({ ads: 0 });
        return null;
      }
      return tape(taped, rendition);
    }

    async function tape(rec, rendition) {
      if (rec.off) return null;
      const own = turn;
      try {
        const read = await readRecording(rec, rendition);
        if (typeof read === "string") return read;
        if (own === turn && !(joint && joint.rec === rec && joint.end >= read.end)) joint = { ...read, rec, shift: rec.shift, back: rec.back !== null };
        return read.text;
      } catch (e) {
        // One failed read: the last playlist still fits while the player has its segments.
        const old = rec.shown.get(rendition);
        const stands = now() - rec.grew > RECORD_STUCK * 2;
        if (old && !stands && now() - old.at < RECORD_LAST) return old.text;
        rec.off = true;
        // At a start it was never shown: the new stream can still be, when it is ready.
        if (taped === rec && !clean && !rec.shown.size) taped = null;
        say("the recording of " + channel + " cannot be read (" + (e && e.message) + "): the stream script handles the ad");
        return null;
      }
    }

    // The player's own clean playlist after the recording, without the segments the
    // recording already showed. Both are cut from the same files' clock (measured
    // 2026-12-21), so the player must see one stream that goes on: a mark for a change
    // (EXT-X-DISCONTINUITY) or a jump in the segment numbers makes it start its buffer
    // again, and that left holes of 0.05 to 1.2 s where the picture could stop.
    // Null: the playlist passes as it is.
    function join(text, step) {
      const live = joint ? seconds(text) : null;
      const first = Number((/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(text) || [])[1]);
      if (!live || !(first >= 0)) { joint = null; return inStep(text, step); }
      // The player has seen this stream already (`asPlayers`): the same numbers and times again.
      if (joint.own) {
        goOn(text, step);
        joint = null;
        return inStep(text, step);
      }
      const parts = text.split(/(?=^#EXT-X-PROGRAM-DATE-TIME:)/m).slice(1);
      const starts = [live.from];
      for (const part of parts) starts.push(starts.at(-1) + (parseFloat((/^#EXTINF:([\d.]+)/m.exec(part) || [])[1]) || 0));
      // After a kept session: by Twitch's own segment numbers. The recording has none.
      const mine = joint.live != null ? shape(text) : null;
      step.exact = !!mine && mine.live !== null;
      const skip = step.exact ? joint.live - mine.live : nextSegment(starts);
      if (step.exact) step.ahead = first + skip - joint.next; // also when an ad comes next
      if (step.exact || skip > 0 || joint.back) step.apart = 0;
      // The live stream has nothing newer yet.
      if (skip >= parts.length) return joint.text;
      // Found before, and the next segment is off the list now, after a break: it stays.
      if (joint.back && joint.at && skip <= 0) { joint = null; return inStep(text, step); }
      if (skip > 0 || joint.back) step.ahead = first + skip - joint.next;
      if (skip > 0 || (step.exact && skip === 0) || joint.back) {
        joint.at = starts[skip];
        const limit = joint.back ? RECORD_LATE * 2 : 10;
        const near = (off) => (Math.abs(off) > 0.02 && Math.abs(off) < limit ? off : 0);
        step.late = near(starts[skip] - joint.end - joint.shift);
        step.clock = joint.time ? near((Date.parse(parts[skip].slice(25, parts[skip].indexOf("\n"))) - joint.time) / 1000) : step.late;
      }
      if (skip <= 0) { joint = null; return inStep(text, step); }
      const cut = without(text, skip);
      return inStep(cut, step) || cut;
    }

    // A live playlist without its first `count` segments.
    function without(text, count) {
      const parts = text.split(/(?=^#EXT-X-PROGRAM-DATE-TIME:)/m);
      const head = parts.shift();
      if (!(count > 0) || count >= parts.length) return text;
      const time = parts.slice(0, count).reduce((sum, p) => sum + (parseFloat((/^#EXTINF:([\d.]+)/m.exec(p) || [])[1]) || 0), 0);
      return head
        .replace(/^#EXT-X-DISCONTINUITY\n/gm, "")
        .replace(/^(#EXT-X-(?:MEDIA|TWITCH-LIVE)-SEQUENCE:)(\d+)/gm, (all, tag, n) => tag + (Number(n) + count))
        .replace(/^(#EXT-X-TWITCH-ELAPSED-SECS:)([\d.]+)/m, (all, tag, n) => tag + (Number(n) + time).toFixed(3)) + parts.slice(count).join("");
    }

    // The live segment that starts where the recording ends. Each segment of the recording
    // is made of whole live segments, and the live times are late by one amount: it is the
    // smallest one that puts all edges of the recording on edges of live segments. Found
    // one time (`joint.at`): later playlists no longer have the older edges.
    function nextSegment(starts) {
      const near = (x) => starts.some((s) => Math.abs(s - x) < 0.05);
      const after = starts.findIndex((s) => s >= (joint.at || joint.end) - 0.05);
      if (after === -1) return starts.length;
      if (joint.at) return after;
      for (let i = after; i < starts.length && starts[i] - joint.end < 10; i++) {
        const by = starts[i] - joint.end;
        if (joint.edges.every((e) => e + by < starts[0] - 0.05 || near(e + by))) return i;
      }
      return after;
    }

    // What is taken from the times and numbers of one session of the player, so that they
    // go on from the recording or the kept session shown before it. It belongs to the
    // session (its addresses `all`): a backup that the vendored script opens has its own.
    //   late   seconds, of Twitch's stream clock; clock: of the wall clock
    //   ahead  segment numbers; exact: Twitch's own live number is right as it is
    //   apart  more segment numbers, Twitch's own live number stays: see `keepLevel`
    //   level  the player's number of a live segment less Twitch's own number of it
    function stepOf(all) {
      if (!all.step) all.step = { late: 0, clock: 0, ahead: 0, apart: 0, exact: false, level: null };
      return all.step;
    }

    // The player's own session counts the segments of its ads, the prepared sessions shown in
    // that time count the live ones: 16 for 15 in 30 s, and 16 for 7 on a channel with live
    // segments of 4.2 s (measured 2026-12-24). With the numbers as they are the player loaded
    // up to 12 s again, took itself for late, played at 1.03x for good and ran its buffer
    // empty. So a live segment keeps the number it had for the player before the break.
    function keepLevel(text, step) {
      const mine = shape(text);
      if (mine && mine.live !== null && step.level !== null) step.apart = mine.seq - step.ahead - mine.live - step.level;
    }
    function learnLevel(text, step) {
      const mine = shape(text);
      if (mine && mine.live !== null) step.level = mine.seq - step.ahead - step.apart - mine.live;
    }

    // The live stream goes on behind the recording now, 20 to 32 s behind live. The page
    // plays a little faster until the distance of a usual start is back: 1.5 segments with
    // low latency (the list has hints at the next ones then), 3 without.
    function backToLive(text) {
      const mine = shape(text);
      if (mine) tell({ behind: true, near: Math.round(mine.step / 100) / 10 * (text.includes("#EXT-X-TWITCH-PREFETCH:") ? 1.5 : 3), channel });
    }

    // Null: nothing to change.
    function inStep(text, step) {
      const { late, clock, ahead, exact, apart = 0 } = step;
      if (!late && !clock && !ahead && !apart) return null;
      return text
        .replace(/^(#EXT-X-MEDIA-SEQUENCE:)(\d+)/gm, (all, tag, n) => tag + (Number(n) - ahead - apart))
        .replace(/^(#EXT-X-TWITCH-LIVE-SEQUENCE:)(\d+)/gm, (all, tag, n) => tag + (Number(n) - (exact ? 0 : ahead)))
        .replace(/^(#EXT-X-PROGRAM-DATE-TIME:)(.+)$/gm, (all, tag, time) => tag + new Date(Date.parse(time) - clock * 1000).toISOString())
        .replace(/^(#EXT-X-TWITCH-(?:ELAPSED|TOTAL)-SECS:)([\d.]+)/gm, (all, tag, n) => tag + (Number(n) - late).toFixed(3));
    }

    // The kept session is gone while the player's own ad still runs: the numbers of the
    // player's session go on from the last kept playlist, for whatever is shown now.
    function goOn(text, step) {
      const mine = shape(text);
      if (!mine) return;
      const live = joint.live == null ? null : /^#EXT-X-TWITCH-LIVE-SEQUENCE:(\d+)/m.exec(text); // the recording has none
      const next = live
        ? mine.seq + (text.slice(0, live.index).match(/^#EXTINF:/gm) || []).length + joint.live - Number(live[1])
        : mine.seq + Math.round((joint.time - mine.first) / mine.step);
      step.ahead = next - joint.next;
      step.apart = 0;
      step.exact = true;
    }

    // An ad playlist of the player. Answer: the text to show, or null for the player's own.
    async function onAds(rendition, text, step) {
      const t = now();
      const ids = adIds(text);
      if (adFree) say("an ad on " + channel + " although the player's token says no ads: sessions are prepared from now on");
      if (adFree) tell({ turbo: false });
      adFree = false;
      adsSeen = true;
      // The player left in an ad and comes back to the same session in another one.
      if (ads && t - ads.asked > AWAY && !ids.some((id) => ads.ids.has(id))) {
        ads = null;
        joint = null;
        taped = null;
      }
      if (!ads) {
        // The break that just ended, still listed by the player's session while the vendored
        // script plays a clean backup: its ads, or a later ad of its pod. No new break.
        // On the recording no backup plays: an ad that is new there begins a break, also when
        // Twitch's clocks (they differ by up to 2 s) put it before the end of the last one.
        const old = ids.every((id) => gone.has(id));
        if (ids.length && (old || (t < goneEnd && !taped))) {
          for (const id of ids) gone.add(id);
          return taped ? tape(taped, rendition) : null;
        }
        seed();
        if (!clean) starts = true;
        ads = { start: !clean, at: t, asked: t, end: t + rest(text), shown: new Map(), waiting: new Map(), reads: 0, asks: 0, bad: 0, off: false, spare: null, own: false, warm: false, ids: new Set(), recording: null };
        tell({ ads: ads.end });
        say("ad break on " + channel + ", about " + Math.round((ads.end - t - TAIL) / 1000) + " s of ads: " + ready.filter(usable()).length + " prepared streams");
      }
      const mine = ads;
      mine.asked = t;
      for (const id of ids) mine.ids.add(id);
      // No clean playlist of the player yet (an ad at the start): its numbers come from this one.
      if (!anchor) anchor = shape(text);
      // The kept session of this channel can still have been in its own ad at the click.
      if (mine.start && !clean && !mine.reads) seed();
      // The new session and the recording are opened at the same time, and the first one that
      // can be shown is shown. Without a recording that can, the new session is waited for.
      if (mine.start && !clean && !mine.reads && !mine.trial && !ready.some(usable(rendition))) {
        mine.trial = newStream(mine);
        mine.recording = soon || openRecording();
        const live = seconds(text);
        const recording = mine.recording.then(async (rec) => {
          const pick = !rec.off && choose(rec, rendition);
          if (pick && !rec.read) {
            rec.read = { url: pick.url, at: now(), list: recorded(pick) };
            rec.read.list.catch(() => { /* `readRecording` sees it */ });
          }
          const list = pick ? await rec.read.list.catch(() => null) : null;
          if (!list || !live || !upToDate(list, live)) await mine.trial;
        });
        await Promise.race([recording, mine.trial, new Promise((done) => setTimeout(done, NEW_LIMIT))]);
        if (ads !== mine) return null;
      } else if (mine.start) fill(t);
      // The player is on the recording still: this break is not in it.
      if (taped && clean) {
        const old = await tape(taped, rendition);
        if (old != null) return old;
        taped = null;
        mine.off = true;
      }
      if (clean && !mine.asks++ && !mine.off) standBy(mine, rendition, t);
      const shown = taped ? null : await fromPool(mine, rendition, t);
      if (shown != null && !spent(mine, rendition, t)) return shown;
      // The sessions are spent. When the ads are over and only still listed: the player's own
      // stream, without them. That can be before the end that Twitch told.
      if (clean && mine.reads && !taped) {
        let own = pastAd(text);
        if (!hasAds(own)) {
          if (mine.next && joint) {
            own = asPlayers(own);
            joint.own = true;
          } else if (!mine.raw) {
            keepLevel(own, step);
            anchor = shape(own) || anchor; // a prepared session after it counts from here
          }
          // More ads can follow in this break: the recording goes on behind this playlist then.
          mine.last = own;
          mine.own = true;
          hinted(own);
          return own;
        }
        // Some seconds more: what the last session brought reaches that far.
        const end = mine.end - TAIL;
        if (shown != null && !mine.own && t >= end && t < end + AFTER && end - mine.shown.get(rendition).at <= GAP_MIN) return shown;
      }
      // No prepared session helps: the recording. When the player has shown the live stream
      // already (a break in its first seconds, or one that is longer than the prepared
      // sessions last), the last 20 to 30 s are shown again: the picture goes on, where it
      // would stand still for the rest of the break.
      const again = await fromRecording(mine, rendition, mine.last || text, clean || mine.reads ? step : null);
      if (again != null) return again;
      if (shown != null && !mine.own) return shown; // it is older than the player's own stream
      if (!clean && !mine.reads) return null;
      // Right behind the start ad the next session can be some seconds from the end of its own
      // ad. The player gets the last playlist again until then: the break is not given up.
      if (mine.next && !mine.off && ready.some((s) => !s.used && s.again > t && s.again - t < GAP_SPARE)) return mine.last;
      // The vendored script shows something else now.
      if (joint && joint.live != null) {
        goOn(text, step);
        mine.off = true;
      }
      joint = null;
      mine.raw = true; // the player sees the numbers of its own session from here on
      return null;
    }

    // In a break right behind the start ad the player's own session was never clean: its
    // numbers are not the player's yet. `step` stays as it is, because the prepared sessions
    // of this break have the player's numbers already.
    function asPlayers(text) {
      const to = { late: 0, clock: 0, ahead: 0 };
      goOn(text, to);
      return inStep(text, to) || text;
    }

    // The last prepared session is read, and the player soon needs more.
    function spent(mine, rendition, t) {
      const last = mine.shown.get(rendition);
      return !!last && !last.warm && t - last.at >= GAP_MIN && !ready.some(usable(rendition));
    }

    // The live stream from the prepared sessions. Null: nothing to show from them.
    async function fromPool(mine, rendition, t) {
      if (mine.off) return null;
      const shown = mine.shown.get(rendition);
      // The player asks each 2 s: at the request nearest to that time, not at the one after it.
      if (shown && !shown.warm && t - shown.at < gap(t, rendition) - 1000) return shown.text;
      if (!mine.waiting.has(rendition)) {
        mine.waiting.set(rendition, take(rendition).finally(() => { mine.waiting.delete(rendition); }));
      }
      const fresh = await mine.waiting.get(rendition);
      if (fresh != null) return fresh;
      // Nothing new: the last playlist still fits while its segments reach the live edge.
      // A kept session is read at each request, so the player has all of its last playlist:
      // it helps only while the session can be asked again.
      const again = !!shown && (!shown.warm || ready.some((s) => s.warm && usable(rendition)(s)));
      return again && !mine.off && now() - shown.at < GAP_MAX ? shown.text : null;
    }

    async function master(url, args) {
      const response = await native.apply(self, args);
      try {
        if (response.status === 200) learn(url, await response.clone().text());
      } catch { /* the player gets its answer anyway */ }
      return response;
    }

    // The player comes back to the channel with a new session: nothing of the old one counts.
    function newStart() {
      clean = 0;
      anchor = null;
      latest = "";
      ads = null;
      joint = null;
      taped = null;
      gone = new Set();
      goneEnd = 0;
      warmSaid = false;
      ready = ready.filter((s) => !s.used && now() - s.born < TTL);
    }

    async function media({ rendition, all }, args) {
      // The vendored script gives a player that comes back to a channel the addresses
      // of the first visit: the session that plays is the one asked for here.
      current = all;
      const other = all !== played;
      if (other) {
        played = all;
        // Kept until an answer has used it: the first request can fail.
        all.back = now() - heard > AWAY;
        for (const address of all.values()) { // the newest ones now
          const k = known.get(address);
          known.delete(address);
          known.set(address, k);
        }
      }
      const own = turn;
      const asked = now();
      openEarly(rendition, other && all.back);
      const response = await native.apply(self, args);
      let out = null;
      try {
        if (response.status !== 200) return response;
        const text = await response.clone().text();
        if (own !== turn) return response; // a late answer for the channel before
        if (all.back) {
          all.back = false;
          newStart();
          all.step = null;
        }
        const step = stepOf(all);
        heard = now();
        // What was shown to the session before this one says nothing about its numbers.
        const moved = !!joint && !!joint.of && joint.of !== all;
        if (moved) joint = null;
        if (hasAds(text)) {
          out = await onAds(rendition, text, step);
          if (joint && !joint.of) joint.of = all;
          // A session that starts with an ad goes on from the numbers of what is shown for it.
          if (out != null && !taped && !joint && step.level === null && !hasAds(out)) learnLevel(out, step);
          // The recording has the player's numbers and times already.
          if (!(taped && out != null)) {
            // Right after the change from the recording to live: not from before that change,
            // the recording used fewer numbers for that time.
            if (out != null && joint && joint.at && joint.live == null) out = without(out, joint.next + step.ahead + step.apart - Number((/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(out) || [])[1]));
            out = inStep(out == null ? text : out, step) || out;
          }
        } else if (ads && asked < ads.at) {
          // Asked for before the break began, answered after another quality's ads: no end of the break.
          out = ads.next && joint ? asPlayers(text) : inStep(text, step);
        } else {
          const covered = !!ads && ads.reads > 0 && !ads.off && !ads.raw && !taped && (!joint || (joint.done && !ads.next));
          onClean(text);
          if (moved) goneEnd = 0; // ads that come now are new ones for this session
          if (covered) {
            joint = null;
            keepLevel(text, step);
          }
          out = await stay(rendition);
          if (own !== turn) return response;
          if (joint && !joint.of) joint.of = all;
          const after = joint;
          if (out == null) out = join(text, step);
          // The player's own stream is shown. What was shown before it can stay in its list for
          // some 20 s more (`joint`), and a break can begin in that time.
          if (!taped && !(after && out === after.text)) {
            learnLevel(text, step);
            if (after && !after.done && after.live == null) backToLive(text);
            if (after) after.done = true;
          }
        }
      } catch { /* the player gets its answer anyway */ }
      return out == null ? response : new Response(out, { status: 200, headers: { "Content-Type": "application/vnd.apple.mpegurl" } });
    }

    self.fetch = function (input) {
      const href = typeof input === "string"
        ? input
        : (input && typeof input.url === "string" ? input.url : (input && typeof input.href === "string" ? input.href : ""));
      if (href) {
        if (hints.has(href)) hints.set(href, true);
        const asked = known.get(href);
        if (asked && asked.login === channel) return media(asked, arguments);
        if (href.includes("/channel/hls/")) {
          let url = null;
          try { url = new URL(href); } catch { /* not an address */ }
          if (url && url.hostname === HOST) return master(url, arguments);
        }
      }
      return native.apply(self, arguments);
    };

    // The page's newest list of kept sessions: one worker plays all channels opened in
    // the page, so its start text gets old. `seed` checks each entry as before. The
    // message sent here asks the page for the list.
    try {
      page = new self.BroadcastChannel(tag);
      let beat = null;
      page.onmessage = (event) => {
        const data = event && event.data;
        const list = data && data.seed;
        if (list && typeof list === "object") warm = list;
        // The page is hidden and looks after its stream (keepPlaying). The browser holds back
        // the timers of a hidden page, but not the ones of a worker: this one wakes it.
        if (!data || typeof data.watch !== "boolean") return;
        if (beat !== null) self.clearInterval(beat);
        beat = data.watch ? self.setInterval(() => tell({ beat: 1 }), 1000) : null;
      };
    } catch { /* the list of the start text stays */ }
    tell({ turbo });
  }

  // The page part's only way to the console (the worker part has its own).
  function sayIn(win) {
    const say = (text) => { try { win.console.log("[Adgecko] " + text); } catch { /* no console */ } };
    return say;
  }

  // 3. After a break the pool covered (measured 2026-12-09, docs/twitch-ad-breaks-2026-12.md,
  //    section 9), the player plays about 7 s behind the newest video it has,
  //    not the usual 1 to 2 s: in the break each prepared session brings video
  //    for about 10 s, and the player needs that much in hand. Twitch's player
  //    does not catch up by itself, and it puts any other speed straight back
  //    to its own. Audio and video stay in step. The worker part says when such
  //    a break ended; then the player's video plays at 1.1x, as the vendored
  //    script does after its own reloads, until the distance it had before the
  //    break is back. While it runs, a speed that Twitch's
  //    player asks for is kept aside and given to it at the end; a speed the
  //    viewer picks in the player's menu plays at once and ends it. A pause, a
  //    stall and a limit of 2 minutes end it at once.
  //    After Twitch's recording the player is 20 to 32 s behind live. Until
  //    0.3.33 it stayed there for the whole visit. The worker part says when the
  //    live stream has taken over and how close a usual start is; then the same
  //    1.1x brings it back, for 6 minutes at most.
  //    A screen of 60 Hz has no room for a 60 fps stream at 1.1x: about one picture in
  //    eleven is left out, 6 times a second (measured 2026-12-27; none at 240 Hz). When
  //    that shows for two seconds, one jump inside the loaded video does the rest: in
  //    Twitch's player it holds the picture for about 65 ms and loads nothing. Not in an
  //    ad break: a prepared session brings video each 10 s only, so the player needs its
  //    distance there. The worker part tells when a break begins and when it is over.
  function catchUp(win, name) {
    const RATE = 1.1;         // a little faster
    const WAIT = 6000;        // the player is back on its own stream by then
    const LIMIT = 120000;     // at most 2 minutes faster: 12 s of video
    const LONG = 360000;      // after the recording at most 6 minutes: 36 s
    const SPARE = 1.5;        // less than this much farther behind than before: nothing to do
    const LEAST = 1.5;        // the usual distance is taken as at least this
    const KEEP = 600000;      // the distances of the last 10 minutes, one each second
    const ROUGH = 0.05;       // more pictures than this left out in a second: it stutters
    try {
      if (typeof win.BroadcastChannel !== "function" || typeof win.setInterval !== "function" || !win.document) return;
      const clock = win.Date || Date;
      const say = sayIn(win);
      const ahead = (v) => (v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0);
      const playing = () => {
        const small = near && !here(); // the stream goes on in the small player: no other video of that page
        for (const v of win.document.querySelectorAll("video")) if (!v.paused && v.readyState >= 3 && v.buffered.length && (!small || (v.closest && v.closest(".persistent-player")))) return v;
        return null;
      };
      // The browser's own speed property of the video, from its prototype.
      const speedOf = (v) => {
        for (let o = Object.getPrototypeOf(v); o; o = Object.getPrototypeOf(o)) {
          const d = Object.getOwnPropertyDescriptor(o, "playbackRate");
          if (d) return d.get && d.set ? d : null;
        }
        return null;
      };
      // The page of the channel that the worker part named (also its other tabs and a player
      // window), or a page of Twitch itself, where the stream goes on in the small player.
      const parts = () => (win.location ? String(win.location.pathname).toLowerCase().split("/").filter(Boolean) : []);
      const here = () => parts().includes(whose);
      const elsewhere = () => !here() && !["", "directory", "search", "settings", "drops", "inventory", "subscriptions", "wallet", "friends", "prime", "turbo"].includes(parts()[0] || "");
      let seen = [];          // { t, a }: how far behind the newest video the player played
      let at = 0;             // start of the covered break that just ended
      let due = 0;            // look then
      let near = 0;           // after the recording: the distance to go to, told by the worker part
      let until = 0;          // and the end of trying
      let told = 0;           // the last `near`
      let done = 0;           // when it was reached
      let whose = "";         // the channel of the last message
      let job = null;         // { v, speed, target, end, wanted, shown, rough } while faster
      let jumps = false;      // this screen stutters at 1.1x: jump
      let calm = 0;           // but not before this time: a break is on
      const channel = new win.BroadcastChannel(name);
      channel.onmessage = (event) => {
        const d = event && event.data;
        if (d && typeof d.ads === "number") calm = d.ads ? d.ads + LIMIT : clock.now() + WAIT; // LIMIT: when the end is never told
        else if (d && d.covered === true && typeof d.at === "number") {
          at = d.at;
          due = clock.now() + WAIT;
          if (typeof d.channel === "string") whose = d.channel;
          // The break began on the way back from the recording, and the distance is short for a
          // moment in a break, before a prepared session brings its video: the way goes on.
          if (told && (near || done >= at)) {
            near = told;
            until = due + LONG;
          }
        } else if (d && d.behind === true && typeof d.near === "number" && d.near > 0 && typeof d.channel === "string") {
          near = told = d.near;
          whose = d.channel;
          due = clock.now() + WAIT;
          until = due + LONG;
        }
      };
      const finish = (restore) => {
        const { v, speed, wanted } = job;
        job = null;
        try {
          delete v.playbackRate;
          if (restore) speed.set.call(v, typeof wanted === "number" && wanted > 0 && Math.abs(wanted - RATE) > 0.001 ? wanted : 1);
        } catch { /* the video is gone */ }
      };
      // The pictures so far, and those that the screen left out. A hidden tab shows none.
      const pictures = (v) => {
        if (win.document.hidden || typeof v.getVideoPlaybackQuality !== "function") return null;
        const q = v.getVideoPlaybackQuality();
        return { all: q.totalVideoFrames, lost: q.droppedVideoFrames };
      };
      const stutters = (v) => {
        const was = job.shown;
        const is = job.shown = pictures(v);
        const rough = was && is && is.lost - was.lost > (is.all - was.all) * ROUGH;
        job.rough = rough ? job.rough + 1 : 0;
        return job.rough >= 2;
      };
      // To `target` seconds behind the newest video, if that place is loaded.
      const jump = (v, target) => {
        if (clock.now() < calm) return false;
        const last = v.buffered.length - 1;
        const from = v.currentTime;
        const to = last < 0 ? 0 : v.buffered.end(last) - target;
        if (!(to > from && to >= v.buffered.start(last))) return false;
        v.currentTime = to;
        say("the screen cannot show " + RATE + "x smoothly: one jump of " + (to - from).toFixed(1) + " s, " + target.toFixed(1) + " s behind the newest video");
        return true;
      };
      const begin = (v, t) => {
        const before = seen.filter((s) => s.t >= at - 60000 && s.t <= at - 2000).map((s) => s.a).sort((a, b) => a - b);
        seen = [];
        const speed = v && speedOf(v);
        if (!speed || (!near && before.length < 5) || Object.prototype.hasOwnProperty.call(v, "playbackRate")) return;
        const rate = speed.get.call(v);
        if (!(rate >= 1 && rate < RATE)) { // a speed someone chose on purpose
          near = told = 0;
          return;
        }
        const target = near || Math.max(before[before.length >> 1], LEAST) + 0.5;
        const behind = ahead(v) - target;
        if (behind < SPARE) {
          if (near) done = t;
          near = 0;
          return;
        }
        if (jumps && jump(v, target)) {
          if (near) done = t;
          near = 0;
          return;
        }
        job = { v, speed, target, end: near ? until : t + LIMIT, wanted: rate, shown: pictures(v), rough: 0 };
        const mine = job;
        Object.defineProperty(v, "playbackRate", {
          configurable: true,
          get() { return speed.get.call(this); },
          set(x) {
            // 1x and Twitch's own small speed-up (below 1.1x) are the player
            // putting its speed back: kept for the end. Any other speed is
            // the viewer's pick in the player's menu (0.25x to 2x): it plays
            // at once and the catch-up ends. Until 0.3.28 the pick waited for
            // the end of the catch-up, up to 2 minutes.
            if (job === mine && typeof x === "number" && x > 0 && !(x >= 1 && x < RATE) && Math.abs(x - RATE) > 0.001) {
              job = null;
              near = told = 0;
              try { delete this.playbackRate; } catch { /* stays ours for this video */ }
              speed.set.call(this, x);
              say("a speed of " + x + "x was picked: the catch-up ends");
              return;
            }
            mine.wanted = x;
          },
        });
        speed.set.call(v, RATE);
        say("the stream is " + behind.toFixed(1) + " s farther behind live " + (near ? "after the recording than usual" : "than before the ad break") + ": playing at " + RATE + "x until it is back");
      };
      const step = (t) => {
        const { v, speed } = job;
        if (Math.abs(speed.get.call(v) - RATE) > 0.001) { // set past us: leave it
          near = told = 0;
          return finish(false);
        }
        if (v.paused || v.readyState < 3 || ahead(v) <= job.target || t >= job.end) {
          // After the recording a pause or a stall only interrupts it.
          if (near && (v.paused || v.readyState < 3)) due = t + WAIT;
          else if (near) {
            done = t;
            near = 0;
          }
          finish(true);
          say("back at normal speed, " + ahead(v).toFixed(1) + " s behind the newest video");
          return;
        }
        if (stutters(v)) jumps = true;
        if (jumps && jump(v, job.target)) {
          if (near) done = t;
          near = 0;
          finish(true);
        }
      };
      win.setInterval(() => {
        try {
          const t = clock.now();
          if ((near || job) && whose && elsewhere()) {
            near = told = due = 0;
            if (job) return finish(true);
          }
          if (job) return step(t);
          const v = playing();
          if (due && t >= due) {
            if (near && t >= until) near = 0;
            due = !v && near ? t + WAIT : 0;
            if (!v && near) return;
            return begin(v, t);
          }
          if (v && speedOf(v) && speedOf(v).get.call(v) === 1) {
            seen.push({ t, a: ahead(v) });
            while (seen.length && seen[0].t < t - KEEP) seen.shift();
          }
        } catch {
          if (job) finish(true);
        }
      }, 1000);
    } catch {
      // no catch-up: the stream plays as before
    }
  }

  // 3. The page keeps the player's clean session of each channel (see the head
  //    of this file) under one key of its storage, and gives the kept ones to
  //    the next player's worker. Only this shape is kept: a channel name, a
  //    time, and pairs of a rendition and an address. The worker part checks
  //    each address again before it reads one.
  const WARM_KEY = "gk.twitch.warm";
  const WARM_TTL = 480000;    // as the pool's TTL
  const WARM_CHANNELS = 16;
  const WARM_AHEAD = 300000;  // a prepared session's time is the end of its ad, at most this far ahead
  // A denied storage getter must not prevent the ordinary pool from starting.
  let warmStore;
  try { warmStore = localStorage; } catch { /* no saved sessions */ }
  const parse = JSON.parse;
  const stringify = JSON.stringify;
  let expiryPending = false;
  function warmList(update) {
    const out = Object.create(null);
    if (!warmStore) return out;
    try {
      const raw = warmStore.getItem(WARM_KEY);
      let all;
      try { all = parse(raw || "{}"); } catch { /* replace a broken cache */ }
      if (!all || typeof all !== "object" || Array.isArray(all)) all = {};
      const t = (window.Date || Date).now();
      if (update && /^[a-z0-9_]{1,40}$/.test(update.channel) && update.channel !== "__proto__") {
        const old = all[update.channel];
        if (!old || !(old.at > update.at && old.at <= t)) all[update.channel] = update;
      }
      const keys = Object.keys(all)
        .filter((c) => /^[a-z0-9_]{1,40}$/.test(c) && c !== "__proto__" && all[c] && typeof all[c].at === "number" && all[c].at - t <= WARM_AHEAD && t - all[c].at < WARM_TTL && Array.isArray(all[c].urls))
        // A time ahead (a session still in its ad) ranks as now, not before a session that plays.
        .sort((a, b) => Math.min(all[b].at, t) - Math.min(all[a].at, t));
      let oldest = t;
      let count = 0;
      for (const c of keys) {
        const urls = all[c].urls.filter((u) => Array.isArray(u) && u.length === 2 && typeof u[0] === "string" && typeof u[1] === "string" && u[0].length <= 60 && u[1].length <= 2000).slice(0, 16);
        if (!urls.length) continue;
        out[c] = { at: all[c].at, urls };
        oldest = all[c].at;
        if (++count === WARM_CHANNELS) break;
      }
      // Re-read at expiry so that another tab's newer session survives.
      // If every tab closes, prune on the next player start instead.
      if (count && !expiryPending && typeof own.later === "function") {
        own.apply(own.later, window, [() => { expiryPending = false; warmList(); }, oldest + WARM_TTL - t]);
        expiryPending = true;
      }
      if (!count) {
        if (raw !== null) warmStore.removeItem(WARM_KEY);
      } else {
        const value = stringify(out);
        if (value !== raw) warmStore.setItem(WARM_KEY, value);
      }
    } catch { /* storage is blocked or full */ }
    return out;
  }
  function keepWarm(win, name) {
    try {
      if (!warmStore || typeof win.BroadcastChannel !== "function") return;
      const channel = new win.BroadcastChannel(name);
      channel.onmessage = (event) => {
        const w = event && event.data && event.data.warm;
        if (!w || typeof w.channel !== "string" || typeof w.at !== "number" || !Array.isArray(w.urls)) return;
        warmList(w);
      };
    } catch { /* nothing is kept */ }
  }

  // 5. A stream that stops in a background tab (measured 2026-12-23, TODO.md, "Twitch pauses
  //    after Alt+Tab"). Twitch's player starts a stream only in a tab that is on the screen.
  //    So a stream that stops in the background stays stopped until the viewer comes back:
  //    after a failed request, after a reload that the vendored script does at the end of an
  //    ad break, and after its pause and play when no new picture is drawn (Chrome draws none
  //    in the background). For the keyboard's Play key the player starts there too: it sends
  //    "play" to its worker itself. The same message is sent here, after a reload where the
  //    player has nothing loaded. The player's own flag `paused` tells what is wanted: a
  //    pause by the viewer sets it, and then nothing is done. An error sets it too, some
  //    seconds before Twitch shows its number in the player ("#2000"): then the player is
  //    asked to play, as the Play key does.
  //    A video can also stand still without a pause (nothing in hand, a hole, a stuck player),
  //    and a tab can be left while its stream loads: both are kept too (2026-12-27).
  //    The page's own timer is not enough: Chrome stops the timers of a hidden page that makes
  //    no sound and has used much time, for minutes (measured 2026-12-27: not one in 200 s).
  //    That is the case just when a stream has stopped. So the worker part sends a beat each
  //    second while the tab is hidden, and a look follows each of them.
  function keepPlaying(win, name) {
    const LOOK = 1000;
    const FIRST = 2000;       // Twitch or the vendored script can still act themselves
    const LOAD = 10000;       // time to load, before the first reload and after each
    const WAITS = [0, 10000, 20000, 40000, 80000, 160000, 300000]; // more before each reload
    const PLAYS = 3;          // messages for one loaded stream
    const STEADY = 60000;     // it played this long: the next stop is a new one
    const ERROR = /(?:Error|Fehler|Erreur)\s*#[1-4]000\b|\([^()#]{2,30}#[1-4]000\s*\)/i; // "(Error #2000)", not a number in a title
    const TOLD = 8000;        // an error that comes at once shows its number within this time (measured: 3 s)
    const HOLE = 60;          // seconds: a hole after a wait for the network is not longer
    const STILL = 4000;       // it stands still this long without a pause: no short wait for video
    const SENT = 24;          // messages in SPAN: more, and it starts and stops without end
    const SPAN = 600000;
    try {
      const doc = win.document;
      if (!doc || typeof doc.addEventListener !== "function" || typeof doc.querySelector !== "function" || typeof win.setInterval !== "function" || typeof win.clearInterval !== "function") return;
      const now = () => (win.Date || Date).now();
      const say = sayIn(win);
      const runs = (v) => !v.paused && !v.ended && v.readyState >= 2;
      let timer = null;
      let where = null;       // the page's path while its stream is kept, null: nothing to keep
      let since = 0;          // it plays since then, 0: it does not
      let lost = 0;           // it stands still since then
      let due = 0;            // the next message, not before
      let load = 0;           // the next reload, not before
      let plays = 0;
      let reloads = 0;
      let sent = [];          // when the last messages went
      let asked = 0;          // the flag says paused since then, 0: it does not
      let calm = false;       // the stream played until the flag was set
      let final = false;      // it is a pause by the viewer
      let looked = 0;         // the last look
      let place = -1;         // where the video was at the last look
      let moved = 0;          // when it moved last
      let played = null;      // the page's path when a video last started to play
      let noise = false;      // such a text was there while the stream played: it is no error

      // The player object of Twitch's page, as the vendored script finds it.
      const find = () => {
        const root = doc.querySelector("#root");
        if (!root) return null;
        const old = root._reactRootContainer && root._reactRootContainer._internalRoot;
        const key = Object.keys(root).find((k) => k.startsWith("__reactContainer") || k.startsWith("__reactFiber"));
        const stack = [old ? old.current : key ? root[key] : null];
        for (let n = 0; stack.length && n < 100000; n++) {
          const node = stack.pop();
          if (!node) continue;
          const at = node.stateNode;
          if (at && at.setPlayerActive && at.props && at.props.mediaPlayerInstance) {
            const player = at.props.mediaPlayerInstance.playerInstance || at.props.mediaPlayerInstance;
            const video = typeof player.getHTMLVideoElement === "function" ? player.getHTMLVideoElement() : null;
            return video && player.core && typeof player.core.postMessage === "function" ? { core: player.core, video } : null;
          }
          stack.push(node.sibling, node.child);
        }
        return null;
      };
      const failed = () => {
        const box = doc.querySelector('[data-a-target="video-player"]') || doc.querySelector(".video-player");
        return !!box && ERROR.test(box.textContent || "");
      };
      const path = () => (win.location ? win.location.pathname : "");
      const look = () => {
        if (where === null) return;
        const t = now();
        if (t >= looked && t - looked < LOOK * 0.9) return; // the timer and each worker wake it
        const last = looked;
        looked = t;
        const player = find();
        if (!player) return; // the page builds it anew: the next look
        const { core, video } = player;
        // Another channel or video, or the end of a recorded one.
        if (path() !== where || video.ended) {
          where = null;
          return;
        }
        // Paused: by the viewer, or by an error. A stream that had stopped before the flag was
        // set has an error: its number can show late (measured: 3 to 40 s), and when the network
        // is back Twitch's player itself wants to play again, but starts nothing in a hidden
        // tab. Nothing is done before one of them says so. One that played until then was
        // paused by the viewer, unless the number shows soon: it stays so until it plays again.
        const flag = core.paused !== false;
        if (flag && !asked) {
          asked = t;
          calm = !lost && moved >= last;
          final = false;
        }
        // Final only after a look at that time found no number: looks can come late.
        if (asked && final) {
          if (flag || !runs(video)) return;
        } else if (flag && (noise || !failed())) {
          final = calm && t - asked >= TOLD;
          return;
        }
        asked = 0;
        const still = video.currentTime === place;
        place = video.currentTime;
        if (!still) moved = t;
        // One look without a move is no stop yet, and a stop is over only when it moves.
        if (runs(video) && (!still || (!lost && t - moved < STILL))) {
          if (lost) say("the stream plays again in the background");
          lost = 0;
          since = since || t;
          noise = failed();
          if (t - since >= STEADY) reloads = 0;
          return;
        }
        since = 0;
        if (!lost) {
          // A hole in the loaded video, as after a wait for the network: on behind it.
          for (let i = 0; !video.paused && i < video.buffered.length; i++) {
            const next = video.buffered.start(i);
            if (next <= video.currentTime) {
              if (video.buffered.end(i) > video.currentTime + 0.5) break; // no hole: video is there
              continue;
            }
            if (next - video.currentTime > HOLE) break;
            say("the stream stood still at a hole of " + (next - video.currentTime).toFixed(1) + " s in the background: it goes on behind it");
            video.currentTime = next + 0.1;
            break;
          }
          lost = t;
          due = t + FIRST;
          load = t + LOAD + (WAITS[reloads] || 0);
          plays = 0;
          return;
        }
        if (!core.isLoaded) plays = 0; // something loads it: a new stream, new messages
        if (core.isLoaded && plays < PLAYS) {
          if (t < due) return;
          sent = sent.filter((x) => t - x < SPAN);
          if (sent.length >= SENT) {
            where = null; // it starts and stops again and again
            return;
          }
          sent.push(t);
          plays++;
          due = t + 3000;
          load = Math.max(load, t + LOAD);
          if (core.paused !== false) core.play();
          core.postMessage("play");
          return;
        }
        // The vendored script shows its notice: it waits for the end of an ad break, a reload would only start another ad.
        const notice = doc.querySelector(".tas-adblock-overlay");
        if (t < load || (notice && notice.style && notice.style.display !== "none")) return;
        if (reloads >= WAITS.length || typeof win.reloadTwitchPlayer !== "function") {
          where = null; // the stream is over, or Twitch changed something: as before
          return;
        }
        reloads++;
        plays = 0;
        load = t + LOAD + (WAITS[reloads] || 0);
        say("the stream stopped in the background: it is loaded again (try " + reloads + ")");
        if (core.paused !== false) core.play(); // after an error; the vendored script reloads no paused player
        // The vendored script reloads no player that looks healthy, and it does not look whether
        // the video moves. For this one call the video says that it is over.
        try {
          if (runs(video)) Object.defineProperty(video, "ended", { configurable: true, value: true });
          win.reloadTwitchPlayer();
        } finally {
          if (video.ended === true) delete video.ended;
        }
      };
      const wake = () => { try { look(); } catch { /* the next look tries again */ } };
      let channel = null;
      const watch = (on) => { try { if (channel) channel.postMessage({ watch: on }); } catch { /* the timer only */ } };
      try {
        channel = new win.BroadcastChannel(name);
        channel.onmessage = (event) => {
          const d = event && event.data;
          if (!d) return;
          if (where === null) {
            if (d.beat) watch(false);
            return;
          }
          if (d.beat) wake();
          else if (typeof d.turbo === "boolean") watch(true); // a worker that has just started
        };
      } catch { /* the timer only */ }
      doc.addEventListener("playing", () => { played = path(); }, true);
      doc.addEventListener("visibilitychange", () => {
        try {
          if (timer !== null) win.clearInterval(timer);
          if (timer !== null) watch(false);
          timer = null;
          where = null;
          if (!doc.hidden) return;
          const player = find();
          // Paused or never started: it stays so. Between two loads, or while it waits for video
          // (the player's own flag still says "play"), it is kept.
          if (!player || player.video.ended || (!runs(player.video) && (player.core.paused !== false || played !== path()))) return;
          where = path();
          since = lost = reloads = asked = 0;
          sent = [];
          place = -1;
          moved = now();
          noise = failed();
          looked = 0;
          timer = win.setInterval(wake, LOOK);
          watch(true);
        } catch { /* the stream waits for the viewer, as before */ }
      }, true);
    } catch { /* the stream waits for the viewer, as before */ }
  }

  // 4. The channels the viewer can see (measured 2026-12-21, docs/twitch-ad-breaks-2026-12.md,
  //    section 12). A channel without a recording has nothing to show when it opens with
  //    an ad. So while its link is in view, one session is opened without account and read
  //    one time. If that read has an ad, the session is kept with the time when it is past
  //    the ad. If not, the channel has no ad at its start and nothing is kept. One channel
  //    at a time, only in the visible tab, at most TRIES in 8 minutes for each page.
  //    Left alone for 12 minutes, a session gets an ad again. Read each 5 to 8 minutes it
  //    stays clean (section 16). So a channel that was in view, or was watched, is read on
  //    for an hour, also in a hidden tab.
  function prepareSeen(win, name) {
    const LOOK = 1000;        // a link must be in view at three looks
    const ROOM = 8;           // channels in view with a kept session: then no more are prepared
    const TRIES = 20;
    const RENEW = 360000;     // a kept session is read again after 6 minutes
    const STAY = 3600000;     // for this long after its channel was in view or watched
    const AFTER = 11000;      // enough live segments follow the ad then (pastAd in the worker part)
    const PAUSE = 30000;      // after a failed request, doubled each time, up to 8 minutes
    const LIMIT = 10000;      // a request without an answer ends after this time
    const GQL = "https://gql.twitch.tv/gql";
    const HEADERS = { "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko" };
    const PLAYLIST = /^https:\/\/[a-z0-9.-]+\.(?:ttvnw\.net|live-video\.net)\/[^?#\s]+\.m3u8$/;
    const ADS = ["stitched-ad", "EXT-X-CUE-OUT", "twitch-stitched", 'EXT-X-DATERANGE:CLASS="twitch-maf-ad"', 'EXT-X-DATERANGE:CLASS="twitch-trigger"'];
    try {
      if (win.top !== win || !win.location || win.location.hostname !== "www.twitch.tv") return;
      const { fetch: request, document: doc, AbortSignal: signal } = win;
      if (typeof request !== "function" || typeof win.setInterval !== "function" || !doc || !signal) return;
      const now = () => (win.Date || Date).now();
      const ask = async (url, more) => {
        const answer = await own.apply(request, win, [url, { credentials: "omit", signal: signal.timeout(LIMIT), ...more }]);
        if (answer.status === 200) return answer;
        // 403, 404: this channel only. Anything else: Twitch or the network, everything waits.
        throw Object.assign(new Error("status " + answer.status), { one: answer.status === 403 || answer.status === 404 });
      };
      const gql = async (body) => (await ask(GQL, { method: "POST", headers: HEADERS, body: stringify(body) })).json();
      const channel = new win.BroadcastChannel(name);
      let turbo = false;      // the player's token says Turbo: this viewer gets no ads
      let handed = "";        // the list the worker has
      let last = [];          // the names in view at the last look
      let before = [];        // and at the one before
      let tries = [];         // when a session was opened
      let hold = 0;
      let fails = 0;
      let busy = false;
      const met = new Map();   // name -> when it was in view or watched, in this page
      const facts = new Map(); // name -> { need, until }: nothing more is asked about it before `until`
      channel.onmessage = (event) => {
        const d = event && event.data;
        if (!d || typeof d.turbo !== "boolean") return;
        turbo = d.turbo;
        handed = "";
      };

      const inView = (links) => {
        const names = [];
        for (const a of links) {
          const m = /^\/([a-z0-9_]{1,40})$/i.exec(a.getAttribute("href") || "");
          const box = a.getBoundingClientRect();
          if (m && box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < win.innerHeight && box.left < win.innerWidth) names.push(m[1].toLowerCase());
        }
        return names;
      };

      // Which of these are live and have no recording that everyone can see?
      const learnFacts = async (names) => {
        const { data: { users }, errors } = await gql({ query: "query($logins:[String!]!){users(logins:$logins){login stream{archiveVideo{id}}}}", variables: { logins: names } });
        const until = now() + WARM_TTL;
        // A field that Twitch could not answer is null, as one that has no value.
        const failed = errors && errors.length ? names.filter((n) => !users.some((u) => u && u.login === n && u.stream)) : [];
        const live = users.filter((u) => u && u.stream && names.includes(u.login));
        const recorded = live.filter((u) => u.stream.archiveVideo && /^\d+$/.test(u.stream.archiveVideo.id));
        const need = live.filter((u) => !recorded.includes(u));
        if (recorded.length) {
          // Only the recording's token tells that it is for subscribers (measured 2026-12-22).
          const { data: tokens } = await gql({ query: "query{" + recorded.map((u, i) => "v" + i + ':videoPlaybackAccessToken(id:"' + u.stream.archiveVideo.id + '",params:{platform:"web",playerBackend:"mediaplayer",playerType:"site"}){value}').join(" ") + "}" });
          recorded.forEach((u, i) => {
            const token = tokens["v" + i] ? parse(tokens["v" + i].value) : null;
            if (!token || (token.chansub && token.chansub.restricted_bitrates && token.chansub.restricted_bitrates.length)) need.push(u);
          });
        }
        for (const n of names) facts.set(n, { need: false, until: failed.includes(n) ? now() + PAUSE : until });
        for (const u of need) facts.set(u.login, { need: true, until: 0 });
      };

      const hasAd = (text) => ADS.some((m) => text.includes(m));
      const read = async (url) => {
        if (!PLAYLIST.test(url)) throw Object.assign(new Error("address"), { one: true });
        return (await ask(url)).text();
      };

      // One session as the player opens it, and one read.
      const open = async (login) => {
        tries.push(now());
        const { data, errors } = await gql({
          operationName: "PlaybackAccessToken",
          variables: { isLive: true, login, isVod: false, vodID: "", playerType: "popout", platform: "web" },
          extensions: { persistedQuery: { version: 1, sha256Hash: "ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9" } },
        });
        const token = data.streamPlaybackAccessToken;
        if (!token && errors && errors.length) facts.set(login, { need: false, until: now() + PAUSE });
        if (!token) throw Object.assign(new Error("token"), { one: true });
        const master = await (await ask("https://usher.ttvnw.net/api/v2/channel/hls/" + login + ".m3u8?platform=web&allow_source=true&allow_audio_only=true&playlist_include_framerate=true&supported_codecs=av1,h265,h264&transcode_mode=cbr_v1&cdm=wv&player_backend=mediaplayer&reassignments_supported=true&fast_bread=true&p=" + Math.floor(Math.random() * 9999999) + "&sig=" + token.signature + "&token=" + encodeURIComponent(token.value))).text();
        // The same names as `variants` in the worker part.
        const urls = [];
        const lines = master.split("\n");
        for (let i = 0; i < lines.length - 1; i++) {
          const id = /^#EXT-X-STREAM-INF.*STABLE-VARIANT-ID="([^"]+)"/.exec(lines[i]);
          const codec = /CODECS="([a-z0-9]+)/.exec(lines[i]);
          if (id && PLAYLIST.test(lines[i + 1].trim())) urls.push([id[1] + " " + (codec ? codec[1] : ""), lines[i + 1].trim()]);
        }
        if (!urls.length) throw Object.assign(new Error("qualities"), { one: true });
        const text = await read(urls[0][1]);
        if (!hasAd(text)) return;
        const pod = Number((/POD-FILLED-DURATION="?([\d.]+)/.exec(text) || [])[1]) * 1000;
        warmList({ channel: login, at: now() + Math.min(WARM_AHEAD, (pod > 0 ? pod : 180000) + AFTER), urls });
      };

      // Still past its ad: kept for 8 minutes more. If not: dropped.
      const renew = async (login, entry) => {
        let good = false;
        try {
          const text = await read(entry.urls[0][1]);
          good = text.includes("#EXTINF") && !hasAd(text);
        } catch (e) {
          if (!e.one) throw e;
        }
        warmList({ channel: login, at: now(), urls: good ? entry.urls : [] });
      };

      const look = async () => {
        const list = warmList();
        const text = stringify(list);
        if (text !== handed) {
          handed = text;
          channel.postMessage({ seed: list });
        }
        const t = now();
        if (turbo) {
          last = [];
          before = [];
          return;
        }
        const watched = win.location.pathname.split("/")[1].toLowerCase();
        const seen = doc.hidden ? [] : [...new Set([
          ...inView(doc.querySelectorAll('article a[href^="/"]')),
          ...inView(doc.querySelectorAll('[data-a-target="side-nav-bar"] a[href^="/"]')),
        ])].filter((n) => n !== watched && n !== "directory");
        const names = seen.filter((n) => last.includes(n) && before.includes(n));
        before = doc.hidden ? [] : last;
        last = seen;
        for (const n of [...names, watched]) met.set(n, t);
        for (const [n, at] of met) if (t - at >= STAY) met.delete(n);
        if (busy || t < hold) return;
        busy = true;
        let login = "";
        try {
          tries = tries.filter((x) => t - x < WARM_TTL);
          for (const [n, f] of facts) if (!f.need && t >= f.until) facts.delete(n);
          const old = Object.keys(list).filter((n) => n !== watched && met.has(n) && t - list[n].at >= RENEW);
          const unknown = names.filter((n) => !facts.has(n)).slice(0, 15);
          if (old.length) {
            // All that are due: in a hidden tab the next look can be a minute away.
            for (const n of old) await renew(n, list[n]);
          } else if (unknown.length) {
            await learnFacts(unknown);
          } else if (tries.length < TRIES && names.filter((n) => list[n]).length < ROOM) {
            login = names.find((n) => !list[n] && facts.get(n).need) || "";
            if (!login) return;
            facts.set(login, { need: false, until: t + WARM_TTL });
            await open(login);
          }
          fails = 0;
        } catch (e) {
          if (login && e && e.one) return;
          if (facts.has(login)) facts.set(login, { need: true, until: 0 }); // tried again after the pause
          hold = now() + Math.min(WARM_TTL, PAUSE * 2 ** fails++);
        } finally {
          busy = false;
        }
      };
      win.setInterval(() => { look().catch(() => { /* the next look tries again */ }); }, LOOK);
    } catch { /* nothing is prepared: the page is as before */ }
  }

  // 5. The label of the vendored script. Its worker says when an ad is kept away, and the
  //    vendored script then makes the label and writes its text. Only `visibility` and the
  //    one text are changed here: `display` stays as the vendored script sets it, because
  //    keepPlaying reads there that an ad break is on.
  function quietLabel(win, worker) {
    const settle = (event) => {
      try {
        const said = event && event.data;
        if (!said || said.key !== "UpdateAdBlockBanner") return;
        const black = said.allBackupsAdLaden === true;
        for (const label of win.document.querySelectorAll(".tas-adblock-overlay")) {
          label.style.visibility = black ? "" : "hidden";
          if (black) label.querySelector("p").textContent = "Only ads from Twitch right now. The stream comes back on its own.";
        }
      } catch { /* the label of the vendored script stays as it is */ }
    };
    // The vendored script listens first (in its own constructor, which runs now).
    Promise.resolve().then(() => worker.addEventListener("message", settle)).catch(() => { /* no worker that speaks */ });
  }

  // The vendored script starts the player's worker from a text of its own
  // (it holds the function hookWorkerFetch). That call ends here: the worker
  // gets the same text with `pool` in front. Any other worker is not touched.
  if (typeof window === "undefined" || !window || typeof window.Worker !== "function") return;
  const Native = window.Worker;
  // Taken now (see the head of this file). Without one of them the hook is
  // not set and the vendored script works as before.
  let own;
  try {
    const apply = Reflect.apply;
    const XHR = window.XMLHttpRequest;
    const xp = XHR.prototype;
    const getter = (o, k) => { const d = Object.getOwnPropertyDescriptor(o, k); return d && d.get; };
    own = {
      apply,
      XHR,
      open: xp.open,
      send: xp.send,
      mime: xp.overrideMimeType,
      status: getter(xp, "status"),
      text: getter(xp, "responseText"),
      Blob: window.Blob,
      create: window.URL.createObjectURL,
      revoke: window.URL.revokeObjectURL,
      URL: window.URL,
      later: window.setTimeout,
      startsWith: String.prototype.startsWith,
      includes: String.prototype.includes,
    };
    for (const k of ["XHR", "open", "send", "mime", "status", "text", "Blob", "create", "startsWith", "includes"]) {
      if (typeof own[k] !== "function") return;
    }
  } catch {
    return;
  }
  // A new name for each page, so a message never reaches another tab.
  const tag = "gk-twitch-" + Math.random().toString(36).slice(2, 12);
  const poolText = "(" + pool.toString() + ")(self, " + JSON.stringify(tag) + ", ";
  // The worker has read its start text well before this: then the address of
  // our copy is given back, so the page cannot read it later.
  const KEEP_URL = 10000;
  let listening = false;
  const withPool = (url) => {
    const { apply } = own;
    try {
      const href = typeof url === "string" ? url : (url && typeof url.href === "string" ? url.href : "");
      if (!href || !apply(own.startsWith, href, ["blob:"])) return null;
      const request = new own.XHR();
      apply(own.open, request, ["GET", href, false]);
      apply(own.mime, request, ["text/javascript"]);
      apply(own.send, request, []);
      const text = apply(own.text, request, []);
      if (apply(own.status, request, []) !== 200 || typeof text !== "string" || !apply(own.includes, text, ["hookWorkerFetch"])) return null;
      if (!listening) {
        listening = true;
        catchUp(window, tag);
        keepWarm(window, tag);
        keepPlaying(window, tag);
      }
      // JSON of plain data only; "<" is escaped so the text cannot end a script.
      const warm = stringify(warmList()).replace(/</g, "\\u003c");
      return apply(own.create, own.URL, [new own.Blob([poolText + warm + ");\n", text], { type: "text/javascript" })]);
    } catch {
      return null;
    }
  };
  window.Worker = class Worker extends Native {
    constructor(url, options) {
      const mine = withPool(url);
      super(mine === null ? url : mine, options);
      if (mine !== null) quietLabel(window, this);
      if (mine !== null && typeof own.later === "function" && typeof own.revoke === "function") {
        try {
          own.apply(own.later, window, [() => { try { own.apply(own.revoke, own.URL, [mine]); } catch { /* stays until the page ends */ } }, KEEP_URL]);
        } catch { /* stays until the page ends */ }
      }
    }
  };
  prepareSeen(window, tag);
})();
