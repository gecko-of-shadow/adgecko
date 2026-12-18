// Probe for the report "the Chrome window freezes until Alt+Tab" (issue 83).
//
//   node scripts/chrome-freeze-probe.mjs --chrome <Chrome for Testing>
//       [--dir <extension folder>] [--no-ext] [--sites URL,URL] [--rounds N]
//       [--hold MS] [--out FILE]
//
// Opens two visible Chrome windows with a throwaway profile, loads one site
// in each, and then moves the windows the way a person does: side by side,
// swapped, one over the other, minimized and back, maximized. After each
// move it reads, for each window:
//   frames   animation frames in one second (0 = the page draws nothing)
//   visible  document.visibilityState
//   answer   ms until the page answered a trivial script (-1 = no answer in
//            3 s: the page's main thread is stuck)
//   click    did a click at the middle of the page reach the page
// A window that is on the screen and not minimized, and has 0 frames, or
// "hidden", or no answer, is a STALL line. Run it once with the extension
// and once with --no-ext and compare.
// The GPU stays on (the report is about drawing). Live network is used.
// Nothing is written but the report (--out) and a profile in the OS temp
// folder, removed at the end. Node 22 or later. Not run in CI.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};
const CHROME = opt("chrome", process.env.CHROME_PATH || "");
const NO_EXT = argv.includes("--no-ext");
const DIR = path.resolve(opt("dir", ROOT));
const SITES = opt("sites", "https://www.twitch.tv/directory,https://www.youtube.com/watch?v=jNQXAC9IVRw").split(",");
const ROUNDS = Number(opt("rounds", "3"));
const HOLD = Number(opt("hold", "2500"));
const OUT = opt("out", "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!CHROME || !fs.existsSync(CHROME)) {
  console.error("Chrome for Testing not found: give --chrome PATH or set CHROME_PATH");
  process.exit(2);
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-freeze-"));
const args = [
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
  "--mute-audio", "--autoplay-policy=no-user-gesture-required", "--window-size=1200,800",
];
if (!NO_EXT) args.push(`--disable-extensions-except=${DIR}`, `--load-extension=${DIR}`);
if (process.platform === "linux") args.push("--no-sandbox");
const proc = spawn(CHROME, [...args, "about:blank"], { stdio: "ignore" });

let wsUrl = "";
for (let i = 0; i < 300 && !wsUrl; i++) {
  await sleep(50);
  try {
    const [port, p] = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split(/\r?\n/);
    if (port && p) wsUrl = `ws://127.0.0.1:${port}${p}`;
  } catch {
    // not written yet
  }
}
if (!wsUrl) {
  proc.kill();
  console.error("Chrome did not open its DevTools port");
  process.exit(1);
}
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = () => rej(new Error("DevTools connection failed"));
});
let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error.message));
    else p.res(m.result);
  }
};
const send = (method, params = {}, sessionId, ms = 15000) => Promise.race([
  new Promise((res, rej) => {
    const id = nextId++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  }),
  sleep(ms).then(() => { throw new Error("timeout " + method); }),
]);

// In each page: a frame counter and a click counter, from the first moment.
const COUNTER = `(() => {
  if (window.__gkProbe) return;
  const s = window.__gkProbe = { frames: 0, clicks: 0 };
  const tick = () => { s.frames++; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.addEventListener("pointerdown", () => { s.clicks++; }, true);
})();`;

const wins = [];
for (const url of SITES.slice(0, 2)) {
  const { targetId } = await send("Target.createTarget", { url: "about:blank", newWindow: true });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: COUNTER }, sessionId);
  const { windowId } = await send("Browser.getWindowForTarget", { targetId });
  wins.push({ url, targetId, sessionId, windowId });
}
// The extension's worker fills its rules first.
if (!NO_EXT) await sleep(8000);
for (const w of wins) await send("Page.navigate", { url: w.url }, w.sessionId).catch(() => {});
await sleep(12000);

const evalIn = async (w, expression, ms = 3000) => {
  const t0 = Date.now();
  try {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true }, w.sessionId, ms);
    return { ms: Date.now() - t0, value: r && r.result ? r.result.value : undefined };
  } catch {
    return { ms: -1, value: undefined };
  }
};

async function sample(w, state) {
  const a = await evalIn(w, "(window.__gkProbe||{}).frames");
  await sleep(1000);
  const b = await evalIn(w, "JSON.stringify({f:(window.__gkProbe||{}).frames,c:(window.__gkProbe||{}).clicks,v:document.visibilityState,w:innerWidth,h:innerHeight})");
  let info = {};
  try { info = JSON.parse(b.value); } catch { /* no answer */ }
  let click = null;
  if (b.ms >= 0 && info.w && state !== "minimized") {
    const x = Math.round(info.w / 2);
    const y = Math.round(info.h / 2);
    // Press without release: no link is followed and no button runs.
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, w.sessionId, 3000).catch(() => {});
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 }, w.sessionId, 3000).catch(() => {});
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 }, w.sessionId, 3000).catch(() => {});
    const c = await evalIn(w, "(window.__gkProbe||{}).clicks");
    click = typeof c.value === "number" && typeof info.c === "number" ? c.value > info.c : null;
  }
  const frames = typeof a.value === "number" && typeof info.f === "number" ? info.f - a.value : null;
  const stall = state !== "minimized" && (b.ms < 0 || frames === 0 || info.v === "hidden");
  return { frames, visible: info.v || null, answer: b.ms, click, stall };
}

const screen = await evalIn(wins[0], "JSON.stringify({w:screen.availWidth,h:screen.availHeight,x:screen.availLeft||0,y:screen.availTop||0})");
let S = { w: 1600, h: 900, x: 0, y: 0 };
try { S = JSON.parse(screen.value); } catch { /* default */ }
const half = Math.floor(S.w / 2);
const bounds = (w, b) => send("Browser.setWindowBounds", { windowId: w.windowId, bounds: b }).catch((e) => ({ error: String(e.message) }));
const place = async (w, b) => {
  await bounds(w, { windowState: "normal" });
  await bounds(w, b);
};
const L = { left: S.x, top: S.y, width: half, height: S.h };
const R = { left: S.x + half, top: S.y, width: S.w - half, height: S.h };
const steps = [
  ["side by side", async () => { await place(wins[0], L); await place(wins[1], R); }, ["normal", "normal"]],
  ["swapped", async () => { await place(wins[0], R); await place(wins[1], L); }, ["normal", "normal"]],
  ["second over first", async () => { await place(wins[0], L); await place(wins[1], L); }, ["covered", "normal"]],
  ["side by side again", async () => { await place(wins[0], L); await place(wins[1], R); }, ["normal", "normal"]],
  ["first minimized", async () => { await bounds(wins[0], { windowState: "minimized" }); }, ["minimized", "normal"]],
  ["first back", async () => { await bounds(wins[0], { windowState: "normal" }); await place(wins[0], L); }, ["normal", "normal"]],
  ["first maximized", async () => { await bounds(wins[0], { windowState: "maximized" }); }, ["normal", "covered"]],
  ["quick resizes", async () => {
    for (let i = 0; i < 12; i++) {
      await bounds(wins[0], { windowState: "normal" });
      await bounds(wins[0], { left: S.x, top: S.y, width: half - i * 40, height: S.h - i * 20 });
      await bounds(wins[1], { left: S.x + half - i * 40, top: S.y, width: S.w - half + i * 40, height: S.h });
      await sleep(60);
    }
    await place(wins[0], L);
    await place(wins[1], R);
  }, ["normal", "normal"]],
];

const lines = [];
let stalls = 0;
for (let round = 1; round <= ROUNDS; round++) {
  for (const [name, act, states] of steps) {
    await act();
    await sleep(HOLD);
    for (let i = 0; i < wins.length; i++) {
      // A window under another one may be told it is hidden: that is not a stall.
      const r = await sample(wins[i], states[i]);
      if (states[i] === "covered") r.stall = r.answer < 0;
      if (r.stall) stalls++;
      const line = { round, step: name, window: i + 1, site: (() => { try { return new URL(wins[i].url).hostname || wins[i].url.slice(0, 20); } catch { return ""; } })(), state: states[i], ...r };
      lines.push(line);
      console.log((r.stall ? "STALL " : "ok    ") + JSON.stringify(line));
    }
  }
}

let version = "";
try { version = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8")).version; } catch { /* unknown */ }
const browser = await send("Browser.getVersion").catch(() => ({}));
const report = { extension: NO_EXT ? null : version, chrome: browser.product || "", sites: SITES, rounds: ROUNDS, stalls, lines };
if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log(`RESULT extension=${NO_EXT ? "none" : version} stalls=${stalls} of ${lines.length} samples`);

await Promise.race([send("Browser.close").catch(() => {}), sleep(3000)]);
await sleep(1500);
if (proc.exitCode === null) proc.kill();
await sleep(500);
try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Chrome may still hold a file */ }
try { ws.close(); } catch { /* closed */ }
process.exit(0);
