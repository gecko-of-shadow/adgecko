// Does a first visit to a Twitch channel start at once when Twitch opens it with an ad?
//
//   CHROME_PATH=<Chrome for Testing> node scripts/twitch-start-probe.mjs
//       [--case recording|prepared|directory] [--dir <extension folder>] [--channels 1]
//       [--seconds 75] [--seen 100] [--out DIR] [--chrome PATH] [--headful]
//
// For each channel two browsers with new throwaway profiles start side by side,
// both with the extension (--dir, default the repository root): one opens a live
// channel whose new sessions start with an ad at that moment, the control opens a
// channel without one. Not signed in. The channels are found with Twitch's own
// playlist requests, as a player makes them.
//   --case recording  the channel has an ad-free recording of the running stream
//   --case prepared   the channel has none; a session is opened about 100 s before
//                     and put in the extension's list of kept sessions, so this
//                     shows what such a session gives, not how it gets there
//   --case directory  the channel has none; its card is in view on its category
//                     page for --seen seconds, then it is clicked. Times count
//                     from the click. The control is clicked in the same way.
// PASS needs all of: first picture at most 1 s after the control, no stall of
// 0.5 s, no "Blocking ads" notice, no Twitch ad text, no jump back, full size.
// The rules are in scripts/lib/twitch-start-verdict.mjs. INVALID: the extension
// did not run in a page. BLOCKED: no channel in an ad, the page got none, or the
// control got one. Such a visit is tried again with other channels, 3 times.
// The run writes report.json and screenshots to --out (default: OS temp folder).
// Exit code: 0 every channel PASS; 1 a FAIL; 2 nothing proven, or a bad option;
// 130 stopped by Ctrl+C. Node 22 or later. Live network. Not run in CI. Google
// Chrome 137 and later ignores --load-extension: use Chrome for Testing.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome } from "./lib/chrome-shot.mjs";
import { exitCode, judge } from "./lib/twitch-start-verdict.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] || "" : null;
}
const CHROME = arg("--chrome") || process.env.CHROME_PATH || "";
const DIR = path.resolve(arg("--dir") || ROOT);
const CASE = arg("--case") ?? "recording";
const CHANNELS = Number(arg("--channels") ?? "1");
const SECONDS = Number(arg("--seconds") ?? "75");
const OUT = path.resolve(arg("--out") || path.join(os.tmpdir(), "adgecko-twitch-start-" + new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)));
const HEADFUL = process.argv.includes("--headful");
const SEARCH_MS = 180000;
const TRIES = 3;
const PREPARED_AGE_MS = 95000;
const SEEN_MS = Number(arg("--seen") ?? "100") * 1000; // --case directory: the card is on the screen this long before the click
const SHOTS = [6, 10, 20, 30, 45, 70];
const GAMES = ["League of Legends", "Just Chatting", "World of Warcraft", "VALORANT", "Counter-Strike", "Fortnite", "Minecraft", "Marvel Rivals", "Overwatch 2", "Apex Legends", "Dota 2", "Rust"];

// ---------- Twitch, as a signed-out player asks it ----------
const CLIENT = "kimne78kx3ncx6brgo4mv6wki5h1ko";
const TOKEN_QUERY = "ed230aa1e33e07eebb8928504583da78a5173989fadfb1ac94be06a04f3cdbe9";
const hasAds = (t) => /stitched-ad/.test(t) || /#EXTINF:[^\n]*,(?!live)[^\n]*Amazon/i.test(t);
const gql = async (body) => (await fetch("https://gql.twitch.tv/gql", { method: "POST", headers: { "Client-ID": CLIENT }, body: JSON.stringify(body) })).json();
async function accessToken(login, vod = "") {
  const j = await gql({ operationName: "PlaybackAccessToken", variables: { isLive: !vod, login: vod ? "" : login, isVod: !!vod, vodID: vod, playerType: vod ? "site" : "popout", platform: "web" }, extensions: { persistedQuery: { version: 1, sha256Hash: TOKEN_QUERY } } });
  return vod ? j.data.videoPlaybackAccessToken : j.data.streamPlaybackAccessToken;
}
function withToken(address, token, type) {
  const u = new URL(address);
  for (const [k, v] of Object.entries({ allow_source: "true", fast_bread: "true", player_type: type, platform: "web", supported_codecs: "h264", sig: token.signature, token: token.value })) u.searchParams.set(k, v);
  return u;
}
async function text(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("status " + r.status);
  return r.text();
}
// The qualities of a master playlist, named as src/twitch-vendor-prelude.js names them.
function qualities(master) {
  const out = [];
  const lines = master.split("\n");
  for (let i = 0; i < lines.length - 1; i++) {
    if (!lines[i].startsWith("#EXT-X-STREAM-INF")) continue;
    const name = /STABLE-VARIANT-ID="([^"]+)"/.exec(lines[i]) || /VIDEO="([^"]+)"/.exec(lines[i]) || /RESOLUTION=([^,]+)/.exec(lines[i]);
    const codec = /CODECS="([a-z0-9]+)/.exec(lines[i]);
    if (name) out.push([name[1] + " " + (codec ? codec[1] : ""), lines[i + 1].trim()]);
  }
  return out;
}
// As `popout`, the type that the vendored script gives the player: at times Twitch gives
// the ad to its own type (`site`) only (measured 2026-12-22), and the case does not occur.
// A new session, read one time on each quality. "ad", "clean", or null when it does not play.
async function openSession(login) {
  try {
    const urls = qualities(await text(withToken("https://usher.ttvnw.net/api/v2/channel/hls/" + login + ".m3u8", await accessToken(login), "popout")));
    const reads = await Promise.all(urls.map((u) => text(u[1])));
    return { login, urls, at: Date.now(), state: reads.some(hasAds) ? "ad" : "clean" };
  } catch {
    return null;
  }
}
async function isClean(session) {
  const reads = await Promise.all(session.urls.map((u) => text(u[1]).catch(() => "")));
  return reads.every((t) => t.includes("#EXTINF") && !hasAds(t));
}
// Null: not known (a failed request), so the channel is not used for a case.
async function hasCleanRecording(login) {
  try {
    const j = await gql({ query: `query{user(login:"${login}"){stream{archiveVideo{id}}}}` });
    if (!j.data?.user?.stream || j.errors) return null;
    const id = j.data.user.stream.archiveVideo?.id;
    if (!id) return false;
    const [first] = qualities(await text(withToken("https://usher.ttvnw.net/vod/" + id + ".m3u8", await accessToken("", id), "site")));
    return !hasAds(await text(first[1]));
  } catch (e) {
    return /\b403\b/.test(e.message) ? false : null; // 403: for subscribers only
  }
}
async function liveChannels() {
  const lists = await Promise.all(GAMES.map((g) => gql({ query: `query{game(name:"${g}"){streams(first:28){edges{node{broadcaster{login}}}}}}` }).catch(() => ({}))));
  const all = new Set(lists.flatMap((j) => (j.data?.game?.streams?.edges || []).map((e) => e.node?.broadcaster?.login)).filter(Boolean));
  return [...all].map((c) => [Math.random(), c]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
}
// --case directory: channels without a usable recording whose new sessions start with an ad, with their category.
async function findCards(used) {
  const end = Date.now() + SEARCH_MS;
  let control = null;
  let found = null;
  for (const game of [...GAMES].sort(() => Math.random() - 0.5)) {
    if (Date.now() > end || (found && control)) break;
    const j = await gql({ query: `query{game(name:"${game}"){slug streams(first:20){edges{node{broadcaster{login}}}}}}` }).catch(() => ({}));
    const slug = j.data?.game?.slug;
    const logins = (j.data?.game?.streams?.edges || []).map((e) => e.node?.broadcaster?.login).filter((c) => c && !used.has(c));
    if (!slug) continue;
    for (let i = 0; i < logins.length && !(found && control); i += 5) {
      for (const s of (await Promise.all(logins.slice(i, i + 5).map(openSession))).filter(Boolean)) {
        if (s.state === "ad" && !found && (await hasCleanRecording(s.login)) === false) found = { login: s.login, slug };
        if (s.state === "clean" && !control) {
          const more = await Promise.all([1, 2, 3, 4].map(() => openSession(s.login)));
          if (more.every((x) => x && x.state === "clean")) control = { login: s.login, slug };
        }
      }
    }
  }
  return found && control ? { login: found.login, slug: found.slug, control: control.login, controlSlug: control.slug } : null;
}
// One channel for the case and one ad-free channel for the control. Null: none found in time.
async function findChannels(used) {
  const end = Date.now() + SEARCH_MS;
  let control = null;
  const kept = [];
  const list = (await liveChannels()).filter((c) => !used.has(c));
  for (let i = 0; i < list.length && Date.now() < end; i += 8) {
    const group = (await Promise.all(list.slice(i, i + 8).map(openSession))).filter(Boolean);
    for (const s of control ? [] : group.filter((x) => x.state === "clean")) {
      // Twitch does not give each new session an ad: ask some more times.
      const more = await Promise.all([1, 2, 3, 4].map(() => openSession(s.login)));
      if (more.every((x) => x && x.state === "clean")) { control = s; break; }
    }
    for (const s of group.filter((x) => x.state === "ad")) {
      if ((await hasCleanRecording(s.login)) !== (CASE === "recording")) continue;
      kept.push(s);
    }
    if (CASE === "recording" && kept.length && control) return { login: kept[0].login, control: control.login };
    if (kept.length >= 5 && control) break;
  }
  if (CASE === "recording" || !kept.length || !control) return null;
  await sleep(Math.max(0, kept.at(-1).at + PREPARED_AGE_MS - Date.now()));
  for (const s of kept) {
    const now = await openSession(s.login);
    if (now && now.state === "ad" && await isClean(s)) return { login: s.login, control: control.login, session: s };
  }
  return null;
}

// ---------- the page ----------
const LOOK = `(() => {
  if (top !== self) return;
  const looks = window.__looks = [];
  setInterval(() => {
    const videos = [...document.querySelectorAll("video")].filter((v) => !v.src || v.src.startsWith("blob:"));
    const v = videos.sort((a, b) => b.clientWidth - a.clientWidth)[0];
    const notice = document.querySelector(".tas-adblock-overlay");
    const box = document.querySelector(".video-player__container");
    const a = v && v.getBoundingClientRect(), b = box && box.getBoundingClientRect();
    looks.push({
      t: Math.round(performance.now() - (window.__clicked || 0)),
      time: v ? Number(v.currentTime.toFixed(2)) : -1,
      ahead: v && v.buffered.length ? Number((v.buffered.end(v.buffered.length - 1) - v.currentTime).toFixed(1)) : 0,
      frames: v ? v.getVideoPlaybackQuality().totalVideoFrames : 0,
      notice: !!notice && notice.style.display !== "none",
      adText: !!document.querySelector('[data-a-target="video-ad-label"],[data-a-target="video-ad-countdown"]'),
      box: a && b && b.width && b.height ? Number(Math.min(a.width / b.width, a.height / b.height).toFixed(3)) : 0,
    });
  }, 100);
})()`;

// src/twitch-vendor-prelude.js writes this key in each Twitch page: it shows that the extension runs.
const RUNS_KEY = "twitchAdSolutions_updateCheck";
const browsers = new Set();
async function openPage(tries = 4) {
  const chrome = await openChrome(CHROME, [
    `--disable-extensions-except=${DIR}`,
    `--load-extension=${DIR}`,
    "--autoplay-policy=no-user-gesture-required",
    "--mute-audio",
  ], { headless: !HEADFUL, profilePrefix: "adgecko-twitch-start-" });
  browsers.add(chrome);
  const page = await chrome.newPage({ width: 1280, height: 800 });
  const logs = [];
  // The requests that the extension's page part sends for the channels in view, and their answers.
  const asked = new Map();
  // Each playlist that Twitch gave the player's worker: what a visit that failed was given.
  const lists = [];
  const open = new Map();
  chrome.on((m) => {
    if (m.method === "Network.responseReceived" && /\/v1\/playlist\//.test(m.params.response.url) && m.sessionId !== page.sessionId) {
      const row = { t: Date.now(), session: createHash("sha1").update(m.params.response.url).digest("hex").slice(0, 6), status: m.params.response.status };
      lists.push(row);
      open.set(m.params.requestId, row);
    }
    if (m.method === "Network.loadingFinished" && open.has(m.params.requestId)) {
      const row = open.get(m.params.requestId);
      open.delete(m.params.requestId);
      chrome.send("Network.getResponseBody", { requestId: m.params.requestId }, m.sessionId).then(({ body: raw, base64Encoded }) => {
        const body = base64Encoded ? Buffer.from(raw, "base64").toString() : raw;
        const titles = [...body.matchAll(/^#EXTINF:[\d.]+,(.*)$/gm)].map((x) => x[1].trim());
        Object.assign(row, {
          seq: Number((/^#EXT-X-MEDIA-SEQUENCE:(\d+)/m.exec(body) || [])[1]),
          live: Number((/^#EXT-X-TWITCH-LIVE-SEQUENCE:(\d+)/m.exec(body) || [])[1]) || null,
          segments: titles.length,
          ads: titles.filter((x) => x !== "live").length,
          listed: body.includes("stitched-ad"),
          ended: body.includes("#EXT-X-ENDLIST"),
        });
      }).catch(() => {});
    }
    if (m.method === "Network.requestWillBeSent" && (m.params.initiator?.stack?.callFrames || []).some((f) => f.url.endsWith("/twitch-vendor-prelude.js"))) asked.set(m.params.requestId, { t: Date.now(), host: new URL(m.params.request.url).hostname, status: 0 });
    if (m.method === "Network.responseReceived" && asked.has(m.params.requestId)) asked.get(m.params.requestId).status = m.params.response.status;
    // The player's worker writes the extension's lines about ads.
    if (m.method === "Target.attachedToTarget") for (const domain of ["Runtime.enable", "Network.enable"]) chrome.send(domain, {}, m.params.sessionId).catch(() => {});
    if (m.method !== "Runtime.consoleAPICalled") return;
    const line = m.params.args.map((a) => a.value ?? "").join(" ");
    // Also the line in which Twitch's player tells why it stops.
    if (/\[Adgecko\]|\[AD DEBUG\]|playback|MediaPlayer|Error[A-Z]/.test(line)) logs.push(line.slice(0, 300));
  });
  const send = (method, params) => chrome.send(method, params, page.sessionId);
  await send("Runtime.enable");
  await send("Network.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  let runs = false;
  for (let i = 0; i < 4 && !runs; i++) {
    const loaded = chrome.waitEvent("Page.loadEventFired", page.sessionId, 20000);
    await send("Page.navigate", { url: "https://www.twitch.tv/robots.txt" });
    await loaded;
    runs = await evaluate(`localStorage.getItem("${RUNS_KEY}")`) === "false";
    if (!runs) await sleep(500);
  }
  // Now and then a new browser starts without the extension and stays so: take another one.
  if (!runs && tries > 1) {
    await close({ chrome });
    return openPage(tries - 1);
  }
  return { chrome, send, evaluate, logs, asked, lists };
}
async function close(p) {
  browsers.delete(p.chrome);
  await p.chrome.closeClean().catch(() => {});
}

// The channel's card on its category page, in view. False: Twitch does not show it there.
async function showCard(p, login, slug) {
  await p.send("Page.navigate", { url: "https://www.twitch.tv/directory/category/" + slug + "?sort=VIEWER_COUNT" });
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    const there = await p.evaluate(`(() => {
      const card = document.querySelector('article a[href="/${login}" i]');
      if (card) { card.closest("article").scrollIntoView({ block: "center" }); return true; }
      const last = [...document.querySelectorAll("article")].at(-1);
      if (last) last.scrollIntoView();
      return false;
    })()`);
    if (there) return true;
  }
  return false;
}

async function visit(found) {
  const pages = await Promise.all([openPage(), openPage()]);
  const logins = [found.login, found.control];
  let prepared = null;
  try {
    if (found.session) {
      const kept = JSON.stringify({ [found.login]: { at: found.session.at, urls: found.session.urls } });
      await pages[0].evaluate(`localStorage.setItem("gk.twitch.warm", ${JSON.stringify(kept)})`);
    }
    await Promise.all(pages.map(async (p, i) => {
      await p.evaluate(`localStorage.removeItem("${RUNS_KEY}")`);
      await p.send("Page.addScriptToEvaluateOnNewDocument", { source: LOOK });
      if (!found.slug) await p.send("Page.navigate", { url: "https://www.twitch.tv/" + logins[i] });
    }));
    if (found.slug) {
      const seen = await Promise.all(pages.map((p, i) => showCard(p, logins[i], [found.slug, found.controlSlug][i])));
      if (!seen.every(Boolean)) return { missing: "Twitch does not show the card of " + logins.filter((_, i) => !seen[i]).join(" and ") };
      await sleep(SEEN_MS);
      // The case needs an ad at the click, and the control none.
      const [now, free] = await Promise.all(logins.map(openSession));
      if (!now || now.state !== "ad" || !free || free.state !== "clean") return { missing: "at the click new sessions are: case " + (now && now.state) + ", control " + (free && free.state) };
      prepared = await pages[0].evaluate(`Object.prototype.hasOwnProperty.call(JSON.parse(localStorage.getItem("gk.twitch.warm") || "{}"), ${JSON.stringify(found.login.toLowerCase())})`);
      await Promise.all(pages.map((p, i) => p.evaluate(`(() => { window.__clicked = performance.now(); window.__looks.length = 0; document.querySelector('article a[href="/${logins[i]}" i]').click(); })()`)));
    }
    const start = Date.now();
    for (const s of [...SHOTS.filter((x) => x < SECONDS), SECONDS]) {
      await sleep(Math.max(0, start + s * 1000 - Date.now()));
      const { data } = await pages[0].send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(OUT, `${found.login}-${s}s.png`), Buffer.from(data, "base64"));
      // No ad at the start: the visit proves nothing, so the time is for another channel.
      if (CASE === "recording" && s >= 10 && !pages[0].logs.some((l) => l.includes("ad break on " + found.login) || l.includes("Ad detected"))) return { missing: "Twitch gave this page no ad" };
    }
    const [run, control] = await Promise.all(pages.map(async (p, i) => ({
      login: logins[i],
      samples: await p.evaluate("window.__looks || []") || [],
      extension: await p.evaluate(`localStorage.getItem("${RUNS_KEY}")`) === "false",
      adBreak: p.logs.some((l) => l.includes("ad break on " + logins[i]) || l.includes("Ad detected")),
      kept: p.logs.some((l) => /a kept stream is shown|a new stream without an ad is shown/.test(l)),
      logs: p.logs,
      lists: p.lists.map((l) => ({ ...l, t: l.t - start })),
      asked: [...p.asked.values()].filter((a) => a.host),
    })));
    return { run: { ...run, prepared }, control };
  } finally {
    await Promise.all(pages.map(close));
  }
}

async function main() {
  if (!CHROME || !fs.existsSync(CHROME)) throw new Error("set CHROME_PATH or --chrome to Chrome for Testing");
  if (!fs.existsSync(path.join(DIR, "manifest.json"))) throw new Error("no manifest.json in --dir");
  if (!["recording", "prepared", "directory"].includes(CASE)) throw new Error("--case takes recording, prepared or directory");
  if (!(Number.isInteger(CHANNELS) && CHANNELS > 0) || !(SECONDS >= 10)) throw new Error("--channels takes a whole number from 1, --seconds a number from 10");
  fs.mkdirSync(OUT, { recursive: true });
  const version = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8")).version;
  console.log(`Adgecko ${version}, case ${CASE}`);
  const used = new Set();
  const results = [];
  // A visit that proves nothing (INVALID, BLOCKED) is printed, kept in the report and tried again.
  let proven = 0;
  for (let n = 0; n < CHANNELS * TRIES && proven < CHANNELS; n++) {
    let r = { verdict: "BLOCKED", reasons: ["no channel for this case found in an ad"] };
    let found = null;
    try {
      found = CASE === "directory" ? await findCards(used) : await findChannels(used);
      if (found) {
        used.add(found.login).add(found.control);
        const { run, control, missing } = await visit(found);
        if (missing) r = { login: found.login, verdict: "BLOCKED", reasons: [missing] };
        else r = { login: found.login, controlLogin: found.control, ...judge({ ...run, wanted: CASE === "directory" || CASE === "prepared" }, control), prepared: run.prepared, asked: run.asked, lists: run.lists, controlLists: control.lists, controlAsked: control.asked, logs: run.logs, controlLogs: control.logs, samples: run.samples, controlSamples: control.samples };
      }
    } catch (e) {
      // One broken visit ends neither the run nor an earlier FAIL.
      r = { login: found && found.login, verdict: "BLOCKED", reasons: ["error: " + ((e && e.message) || e)] };
    }
    results.push(r);
    if (r.verdict === "PASS" || r.verdict === "FAIL") proven++;
    fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify({ version, case: CASE, results }, null, 1));
    const sent = [...(r.asked || []), ...(r.controlAsked || [])];
    if (CASE === "directory" && sent.length) console.log(`  requests for channels in view: ${r.asked.length} and ${r.controlAsked.length} (control); refused or failed: ${sent.filter((a) => a.status !== 200).length}`);
    console.log(`${r.verdict}  ${r.login || "-"}  ${r.prepared === false ? "(no stream was prepared) " : ""}${r.reasons.join("; ") || `first picture after ${(r.measured.firstPicture / 1000).toFixed(1)} s, control ${(r.control.firstPicture / 1000).toFixed(1)} s`}`);
  }
  console.log("report: " + path.join(OUT, "report.json"));
  return exitCode(results.map((r) => r.verdict), CHANNELS);
}

const closeAll = () => Promise.all([...browsers].map((c) => c.closeClean().catch(() => {})));
for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
  process.once(sig, async () => {
    await closeAll();
    process.exit(130);
  });
}
let code = 2;
try {
  code = await main();
} catch (e) {
  console.error("ERROR: " + ((e && e.message) || e));
} finally {
  await closeAll();
}
process.exit(code);
