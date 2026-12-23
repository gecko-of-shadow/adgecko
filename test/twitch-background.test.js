// A stream that stops in a background tab (docs/journal.md, 2026-12-23). Twitch's player starts
// a stream only in a tab that is on the screen: `attemptPlay` sends "play" only when the page is
// not hidden. The model below has that rule, and the message "play" that Twitch sends itself for
// the keyboard's Play key, which works in a hidden tab too.
import prelude from "../src/twitch-vendor-prelude.js" with { type: "text" };

function assert(c, l) { if (!c) throw new Error(l); }
const BLOB = "blob:https://www.twitch.tv/11111111-2222-3333-4444-555555555555";

function tab({ broken = {}, online = true } = {}) {
  const s = { t: 1000000, hidden: false, online, reloads: [], plays: [], logs: [], timers: new Map(), listeners: {}, ids: 0 };
  const fire = (type, target) => { for (const fn of s.listeners[type] || []) fn({ type, target }); };
  const video = { tagName: "VIDEO", srcObject: {}, src: "", paused: true, ended: false, readyState: 0, currentTime: 0, clientWidth: 700, isConnected: true, ahead: 0, dataset: {},
    hasAttribute: () => false, buffered: { get length() { return video.ahead > 0 ? 1 : 0; }, end: () => video.currentTime + video.ahead } };
  const run = () => { Object.assign(video, { paused: false, readyState: 4, ahead: 2 }); fire("playing", video); };
  const core = { isLoaded: false, paused: true, postMessage(what) { s.plays.push(s.t); if (what !== "play" || !this.isLoaded || broken.play) return; if (s.online) run(); else s.fail(); } };
  // Twitch's own player: it loads anywhere, it starts only on the screen.
  s.load = () => { if (!s.online) return; core.isLoaded = true; if (!core.paused && !s.hidden) run(); };
  s.drop = () => { core.isLoaded = false; const was = !video.paused; Object.assign(video, { paused: true, readyState: 0, currentTime: 0, ahead: 0 }); if (was) fire("pause", video); fire("emptied", video); };
  s.pauseByViewer = () => { core.paused = true; Object.assign(video, { paused: true, readyState: 1, currentTime: 0, ahead: 0 }); fire("pause", video); };
  // The vendored script's pause and play: Twitch refuses the play in a hidden tab.
  s.nudge = () => { s.pauseByViewer(); core.paused = false; if (!s.hidden) run(); };
  // Measured: an error sets the flag, and some seconds later its number shows in the player.
  s.fail = () => { s.drop(); core.isLoaded = true; core.paused = true; s.shows = s.t + 3000; };
  core.play = () => { core.paused = false; s.shows = 0; };
  const player = { core, getHTMLVideoElement: () => video };
  const root = { __reactContainer$x: { child: { stateNode: { setPlayerActive() {}, props: { mediaPlayerInstance: { playerInstance: player } } }, child: null, sibling: null }, sibling: null } };
  const document = {
    get hidden() { return s.hidden; },
    addEventListener(type, fn) { (s.listeners[type] ||= []).push(fn); },
    querySelector: (q) => (q === "#root" ? (broken.root && s.hidden ? null : root) : q === ".tas-adblock-overlay" ? s.notice || null : q.includes("video-player") ? { textContent: (s.title || "") + (s.shows && s.t >= s.shows ? "Network error. (Error #2000)" : "") } : null),
    querySelectorAll: (q) => (q === "video" ? [video] : []),
    getElementsByTagName: () => [video],
  };
  class XMLHttpRequest { open() {} overrideMimeType() {} send() {} get status() { return 200; } get responseText() { return "function hookWorkerFetch() {}"; } }
  const win = {
    Worker: class { }, Blob: class { }, URL: { createObjectURL: () => "blob:x", revokeObjectURL() {} }, XMLHttpRequest, document,
    BroadcastChannel: class { postMessage() {} }, location: { pathname: "/streamer" }, Date: { now: () => s.t }, console: { log: (x) => s.logs.push(x) }, setTimeout: () => 0,
    setInterval(fn, ms) { s.timers.set(++s.ids, { fn, ms, due: s.t + ms }); return s.ids; }, clearInterval(id) { s.timers.delete(id); },
    reloadTwitchPlayer: () => { s.reloads.push(s.t); if (broken.reload) throw new Error("no"); if (core.paused) { s.refused = (s.refused || 0) + 1; return; } s.drop(); s.later = s.t + 1500; },
  };
  win.top = win;
  new Function("localStorage", "window", prelude)({ getItem: () => null, setItem() {}, removeItem() {} }, win);
  new win.Worker(BLOB);
  s.wait = (seconds) => {
    for (const end = s.t + seconds * 1000; s.t < end;) {
      s.t += 500;
      if (s.later && s.t >= s.later) { s.later = 0; s.load(); }
      if (!video.paused) video.currentTime += 0.5;
      for (const x of [...s.timers.values()]) if (s.t >= x.due) { x.due = s.t + x.ms; x.fn(); }
    }
  };
  s.hide = (on) => { s.hidden = on; fire("visibilitychange", document); if (!on && core.isLoaded && !core.paused && video.paused) run(); };
  s.start = () => { core.paused = false; s.load(); s.wait(5); };
  return Object.assign(s, { video, core, fire, win });
}
const runs = (s) => !s.video.paused && s.video.readyState >= 3;

Deno.test("background: a network stop: the stream is loaded again and plays, still in the background", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(20);
  s.online = false;
  // Measured: the player pauses with nothing in hand, and throws the video away some seconds later.
  Object.assign(s.video, { paused: true, readyState: 2, ahead: 0 }); s.fire("pause", s.video); s.wait(5); s.drop();
  s.wait(8);
  assert(!runs(s), "nothing to play without a network");
  s.online = true;
  s.wait(20);
  assert(runs(s) && s.hidden, "plays in the background: " + JSON.stringify([s.reloads.length, s.plays.length]));
  const n = s.reloads.length + s.plays.length;
  s.wait(120);
  assert(runs(s) && s.reloads.length + s.plays.length === n, "left alone once it plays");
});

Deno.test("background: a reload of the player after an ad break (healthy pause, then the video is thrown away at once): started without another reload", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(10);
  s.drop(); s.later = s.t + 1500;
  s.wait(8);
  assert(runs(s), "plays");
  assert(s.reloads.length === 0 && s.plays.length === 1, "one message, no reload: " + s.plays.length + ", " + s.reloads.length);
});

Deno.test("background: a pause by the viewer stays a pause, also when Twitch throws the video away later", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(10);
  s.pauseByViewer(); s.wait(30); s.drop(); s.wait(120);
  assert(!runs(s) && !s.reloads.length && !s.plays.length, "not touched");
});

Deno.test("background: a stream that was paused, or had not started, when the tab was left is not started", () => {
  for (const before of ["paused", "not started"]) {
    const s = tab();
    if (before === "paused") { s.start(); s.pauseByViewer(); s.wait(5); }
    s.hide(true);
    if (before === "not started") { s.core.paused = false; s.load(); }
    s.drop(); s.wait(120);
    assert(!runs(s) && !s.reloads.length && !s.plays.length, before + ": not touched");
  }
});

Deno.test("background: on the screen nothing is done, and coming back ends the tries", () => {
  const s = tab();
  s.start(); s.drop(); s.wait(60);
  assert(!s.reloads.length && !s.plays.length && s.timers.size <= 2, "on the screen: Twitch and the stream script act themselves");
  const b = tab();
  b.start(); b.hide(true); b.wait(5); b.online = false; b.drop(); b.wait(10); b.hide(false);
  const n = b.reloads.length;
  b.wait(120);
  assert(b.reloads.length === n, "no try after the return");
});

Deno.test("background: a stream that is over: few tries, farther and farther apart, then none", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5); s.online = false; s.drop();
  s.wait(1800);
  assert(s.reloads.length >= 4 && s.reloads.length <= 10, "tries in 30 minutes: " + s.reloads.length);
  assert(s.reloads.every((t, i, a) => i < 2 || t - a[i - 1] >= a[i - 1] - a[i - 2] - 1000), "farther apart");
});

Deno.test("background: Twitch renamed something, or a reload fails: no error, no endless tries", () => {
  for (const broken of [{ root: true }, { reload: true }, { play: true }]) {
    const s = tab({ broken });
    s.start(); s.hide(true); s.wait(5); s.drop();
    s.wait(1800);
    assert(s.reloads.length <= 10 && s.plays.length <= 60, JSON.stringify(broken) + ": " + s.reloads.length + " reloads, " + s.plays.length + " messages");
  }
});

Deno.test("background: an ad video beside the player is not taken for the stream", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5);
  const ad = { tagName: "VIDEO", src: "https://ads.example/x.mp4", srcObject: null, paused: true, readyState: 0, currentTime: 0, buffered: { length: 0 } };
  s.fire("pause", ad); s.fire("emptied", ad); s.wait(30);
  assert(!s.reloads.length && !s.plays.length && runs(s), "nothing done");
});

Deno.test("background: the stream script's own pause and play after an ad break: the stream goes on", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5);
  s.nudge(); s.wait(8);
  assert(runs(s) && s.plays.length === 1 && !s.reloads.length, "one message is enough");
});

Deno.test("background: the viewer pauses while the stream is being brought back: the tries end", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5); s.online = false; s.drop(); s.wait(30);
  s.core.paused = true;
  const n = s.reloads.length;
  s.online = true; s.wait(600);
  assert(!runs(s) && s.reloads.length === n && !s.plays.length, "not started");
});

Deno.test("background: another channel in the same tab (a raid) and the end of a recorded video are not started", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5);
  s.win.location.pathname = "/other"; s.drop(); s.load(); s.wait(60);
  assert(!runs(s) && !s.plays.length && !s.reloads.length, "raid");
  const v = tab();
  v.start(); v.hide(true); v.wait(5);
  v.video.ended = true; v.video.paused = true; v.wait(5); v.video.ended = false; v.drop(); v.wait(60);
  assert(!runs(v) && !v.plays.length && !v.reloads.length, "end");
});

Deno.test("background: no reload while the stream script waits for the end of an ad break", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5);
  s.notice = { style: { display: "block" } }; s.drop(); s.wait(100);
  assert(!s.reloads.length, "it would only start another ad");
  s.notice.style.display = "none"; s.wait(20);
  assert(runs(s), "after the break it plays again");
});

Deno.test("background: a stream that stops again and again is not loaded without end", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5);
  for (let i = 0; i < 400; i++) { if (runs(s)) s.drop(); s.wait(6); }
  assert(s.reloads.length <= 7, "reloads: " + s.reloads.length);
});

Deno.test("background: a reload that replaces the video element: the new one is started", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5);
  Object.assign(s.video, { paused: true, readyState: 0, ahead: 0 });
  s.core.isLoaded = true;
  s.wait(10);
  assert(s.plays.length >= 1 && runs(s), "started");
});

Deno.test("background: a network error sets the player's pause flag itself: the stream is brought back, the viewer's pause is not", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(10); s.online = false; s.fail(); s.wait(15);
  assert(!runs(s), "no network yet");
  s.online = true; s.wait(40);
  assert(runs(s) && s.hidden, "plays again: " + s.plays.length + " messages, " + s.reloads.length + " reloads");
  const v = tab();
  v.start(); v.hide(true); v.wait(10); v.pauseByViewer(); v.wait(600);
  assert(!runs(v) && !v.plays.length && !v.reloads.length, "a pause without an error number");
});

Deno.test("background: a number like #2000 in the title of the stream is no error: the viewer's pause stays", () => {
  for (const [title, shownAtPause] of [["Road to sub #2000", false], ["Road to sub #2000", true], ["Day (Error #1000) again", false]]) {
    const s = tab();
    if (!shownAtPause) s.title = title;
    s.start(); s.hide(true); s.wait(10); s.title = title; s.pauseByViewer(); s.wait(600);
    assert(!runs(s) && !s.plays.length && !s.reloads.length, title + ": not started");
  }
});

Deno.test("background: a stream that starts and stops at once, still loaded: the messages end", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5);
  for (let i = 0; i < 600; i++) { if (runs(s)) s.nudge(); s.wait(3); }
  assert(s.plays.length <= 24, "messages in 30 minutes: " + s.plays.length);
});

Deno.test("background: a long network error: the stream script does not refuse the reload", () => {
  const s = tab();
  s.start(); s.hide(true); s.wait(5); s.online = false; s.fail(); s.wait(90);
  assert(s.reloads.length >= 1 && !s.refused, s.reloads.length + " reloads, refused " + (s.refused || 0));
  s.online = true; s.wait(60);
  assert(runs(s), "plays when the network is back");
});
