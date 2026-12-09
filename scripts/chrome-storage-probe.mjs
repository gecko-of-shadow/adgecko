// Measure where the Chrome build keeps its downloaded filter lists, and what a
// list refresh costs the open pages.
//
//   CHROME_PATH=<Chrome for Testing> node scripts/chrome-storage-probe.mjs
//       --old <folder of an older build> [--new <folder, default: this repository>]
//       [--pages 12] [--wait-ms 180000] [--chrome PATH] [--no-sandbox]
//
// What it does, in one browser with one new throwaway profile:
//   1. Copies the older build to a work folder, loads it as an unpacked
//      extension, opens --pages test pages (served from this computer, each
//      with 3 frames, so the content scripts run in 4 documents a page) and
//      lets the real first list refresh run.
//   2. Reads chrome.storage.local (bytes in all, bytes of the "listData:" keys)
//      and the longest stop of a 10 ms timer in the pages.
//   3. Puts the newer build into the same work folder and reloads the
//      extension as the extensions page does: the same extension id and the
//      same stored data, as an update gives. Waits for the one-time move of
//      the lists.
//   4. Reads storage.local again and the lists in the database
//      ("adgecko-lists"), runs a second list refresh, and reads the longest
//      stop of the pages for the move and for that refresh.
//
// Output: one line for each number. Exit code 0 when the run ended, 2 when the
// tool did not get a result. It asserts nothing: it is a measuring tool.
// Needs the network (the public list hosts). Node 22 or later. Not run in CI.
// Google Chrome 137 and later ignores --load-extension: use Chrome for Testing.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome } from "./lib/chrome-shot.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.exitCode = 2;

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] || "" : null;
}
const CHROME = arg("--chrome") || process.env.CHROME_PATH || "";
const OLD_DIR = arg("--old") ? path.resolve(arg("--old")) : "";
const NEW_DIR = path.resolve(arg("--new") || ROOT);
const PAGES = Number(arg("--pages") ?? "12");
const WAIT_MS = Number(arg("--wait-ms") ?? "180000");
// For a container where the browser runs as root.
const BASE_ARGS = process.argv.includes("--no-sandbox") ? ["--no-sandbox"] : [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Only what the extension loads: no .git, no tools, no tests.
const COPY = ["manifest.json", "src", "icons", "LICENSE"];
function putBuild(from, to) {
  for (const name of COPY) {
    const target = path.join(to, name);
    fs.rmSync(target, { recursive: true, force: true });
    if (fs.existsSync(path.join(from, name))) fs.cpSync(path.join(from, name), target, { recursive: true });
  }
}

// A page with 3 frames. Each document notes the longest stop of a 10 ms timer.
const FRAME = `<!doctype html><meta charset="utf-8"><title>f</title><p>frame</p>`;
const PAGE = `<!doctype html><meta charset="utf-8"><title>probe</title><p>probe page</p>
<iframe src="/frame?1"></iframe><iframe src="/frame?2"></iframe><iframe src="/frame?3"></iframe>
<script>
  window.__gap = 0;
  let last = performance.now();
  setInterval(() => { const now = performance.now(); if (now - last > window.__gap) window.__gap = now - last; last = now; }, 10);
</script>`;

const SW_STATE = `(async () => {
  if (typeof chrome !== "object" || !chrome.storage) return null;
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith("listData:"));
  const out = {
    version: chrome.runtime.getManifest().version,
    status: all.generalListStatus || "",
    total: await chrome.storage.local.getBytesInUse(null),
    listKeys: keys.length,
    listBytes: keys.length ? await chrome.storage.local.getBytesInUse(keys) : 0,
    dynamic: (await chrome.declarativeNetRequest.getDynamicRules()).length,
    db: null,
    largest: [],
  };
  const groups = new Map();
  for (const [k, v] of Object.entries(all)) {
    const g = k.replace(/[:.].*$/, "");
    groups.set(g, (groups.get(g) || 0) + k.length + JSON.stringify(v).length);
  }
  out.largest = Array.from(groups).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([g, n]) => g + " " + n);
  const names = (await indexedDB.databases()).map((d) => d.name);
  if (names.includes("adgecko-lists")) {
    out.db = await new Promise((res) => {
      const open = indexedDB.open("adgecko-lists");
      open.onerror = () => res({ error: String(open.error) });
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("kv")) { db.close(); res({ lists: 0, chars: 0 }); return; }
        const tx = db.transaction("kv", "readonly");
        let lists = 0;
        let chars = 0;
        const cur = tx.objectStore("kv").openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (!c) return;
          lists++;
          chars += JSON.stringify(c.value).length;
          c.continue();
        };
        tx.oncomplete = () => { db.close(); res({ lists, chars }); };
        tx.onerror = () => { db.close(); res({ error: String(tx.error) }); };
      };
    });
  }
  return out;
})()`;

let browser = null;
let server = null;
let work = "";
async function cleanUp() {
  const b = browser;
  browser = null;
  if (b) await b.closeClean().catch(() => {});
  if (server) server.close();
  if (work) try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* the browser may still hold a file */ }
}

async function run() {
  if (!CHROME || !fs.existsSync(CHROME)) throw new Error("set CHROME_PATH or --chrome to Chrome for Testing");
  if (!OLD_DIR || !fs.existsSync(path.join(OLD_DIR, "manifest.json"))) throw new Error("--old needs the folder of an older build (with manifest.json)");
  if (!fs.existsSync(path.join(NEW_DIR, "manifest.json"))) throw new Error("no manifest.json in --new");
  if (!(PAGES >= 0) || !(WAIT_MS > 0)) throw new Error("--pages and --wait-ms take numbers");

  work = fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-storage-probe-"));
  putBuild(OLD_DIR, work);

  server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    res.end(req.url.startsWith("/frame") ? FRAME : PAGE);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://127.0.0.1:" + server.address().port;

  // The real user agent without the headless name (one list host refuses it).
  browser = await openChrome(CHROME, BASE_ARGS, { profilePrefix: "adgecko-storage-ua-" });
  const version = await browser.send("Browser.getVersion");
  await browser.closeClean().catch(() => {});
  let send = null;
  let session = null;
  let pages = [];
  // Starts the browser with the work folder as the extension and opens the pages.
  async function start() {
    browser = await openChrome(CHROME, [
      ...BASE_ARGS,
      `--disable-extensions-except=${work}`,
      `--load-extension=${work}`,
      `--user-agent=${version.userAgent.replace(/HeadlessChrome/g, "Chrome")}`,
      // A page in the background must keep its timer, or the stop is not seen.
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
    ], { profilePrefix: "adgecko-storage-probe-profile-" });
    send = browser.send;
    session = null;
    pages = [];
    for (let i = 0; i < PAGES; i++) {
      const { targetId } = await send("Target.createTarget", { url: origin + "/page?" + i });
      pages.push((await send("Target.attachToTarget", { targetId, flatten: true })).sessionId);
    }
  }
  console.log("browser: " + version.product);
  await start();

  async function attach() {
    for (let i = 0; i < 200; i++) {
      const { targetInfos } = await send("Target.getTargets");
      const t = targetInfos.find((x) => x.type === "service_worker" && x.url.endsWith("/src/general-background.js"));
      if (t) return (await send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
      await sleep(150);
    }
    throw new Error("the service worker did not start (use Chrome for Testing)");
  }
  async function swEval(expression) {
    let last;
    for (let i = 0; i < 4; i++) {
      try {
        if (!session) session = await attach();
        const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
        if (r.exceptionDetails) throw new Error("error in the service worker: " + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
        return r.result.value;
      } catch (e) {
        last = e;
        session = null;
        await sleep(700);
      }
    }
    throw last;
  }

  // The longest stop in any page since the last call; the count starts again.
  async function longestStop() {
    let max = 0;
    for (const s of pages) {
      const r = await send("Runtime.evaluate", { expression: "(() => { const g = window.__gap || 0; window.__gap = 0; return g; })()", returnByValue: true }, s).catch(() => null);
      if (r && r.result && r.result.value > max) max = r.result.value;
    }
    return Math.round(max);
  }
  // Waits until the list status is written and two reads 3 s apart agree.
  async function atRest(want) {
    const end = Date.now() + WAIT_MS;
    let before = null;
    for (;;) {
      const s = await swEval(SW_STATE);
      const ready = !!s && !!s.status && want(s);
      const same = before && before.total === s.total && before.dynamic === s.dynamic && before.status === s.status && JSON.stringify(before.db) === JSON.stringify(s.db);
      if (ready && same) return s;
      before = ready ? s : null;
      if (Date.now() >= end) throw new Error("no rest within --wait-ms; last state: " + JSON.stringify(s));
      await sleep(3000);
    }
  }
  const line = (label, s) => console.log(`${label}: version ${s.version}; storage.local ${s.total} bytes in all, ${s.listBytes} bytes in ${s.listKeys} list keys; database ${s.db ? (s.db.error ? "error " + s.db.error : s.db.lists + " lists, " + s.db.chars + " characters") : "none"}; dynamic rules ${s.dynamic}; largest key groups of storage.local (characters): ${s.largest.join(", ")}`);

  await sleep(1500);
  await longestStop();
  const first = await atRest((s) => s.dynamic > 100);
  line("older build after its first refresh", first);
  console.log("  list status: " + first.status);
  console.log(`  longest stop of a page (${PAGES} pages, 4 documents each) in the first refresh: ${await longestStop()} ms`);

  // The update: the newer files in the same folder (so the same extension id
  // and the same stored data), then the reload of the extensions page. A new
  // start of the browser alone is not enough: the browser keeps the worker
  // script that it registered.
  const id = await swEval("chrome.runtime.id");
  putBuild(NEW_DIR, work);
  const ext = await send("Target.createTarget", { url: "chrome://extensions/" });
  const extSession = (await send("Target.attachToTarget", { targetId: ext.targetId, flatten: true })).sessionId;
  await sleep(1500);
  // Without developer mode the browser switches a reloaded unpacked extension off.
  await send("Runtime.evaluate", { expression: `chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }).then(() => "ok", (e) => "failed: " + e)`, awaitPromise: true, returnByValue: true }, extSession);
  await sleep(500);
  const reloaded = await send("Runtime.evaluate", { expression: `chrome.developerPrivate.reload(${JSON.stringify(id)}, { failQuietly: true }).then(() => "ok", (e) => "failed: " + e)`, awaitPromise: true, returnByValue: true }, extSession);
  if (!reloaded.result || reloaded.result.value !== "ok") throw new Error("the extension did not reload: " + JSON.stringify(reloaded.result || reloaded.exceptionDetails));
  session = null;
  await sleep(1500);
  // A reloaded worker starts with its first event: a page of the extension sends one.
  await send("Target.createTarget", { url: "chrome-extension://" + id + "/src/popup.html" }).catch(() => {});
  if (process.argv.includes("--debug")) {
    await sleep(3000);
    const info = await send("Runtime.evaluate", { expression: `chrome.developerPrivate.getExtensionInfo(${JSON.stringify(id)}).then((i) => JSON.stringify({ state: i.state, version: i.version, location: i.location, manifestErrors: i.manifestErrors, runtimeErrors: i.runtimeErrors, views: i.views, disableReasons: i.disableReasons }))`, awaitPromise: true, returnByValue: true }, extSession);
    console.log("  extension: " + JSON.stringify(info.result && info.result.value));
    console.log("  targets: " + (await send("Target.getTargets")).targetInfos.map((x) => x.type + " " + x.url).join(" | "));
  }
  const moved = await atRest((s) => s.version !== first.version || OLD_DIR === NEW_DIR);
  line("newer build after its start", moved);
  if (process.argv.includes("--debug")) console.log("  store: " + await swEval(`(async () => JSON.stringify({ has: typeof GeneralListStore, made: !!LIST_STORE_MADE, status: LIST_STORE_MADE && LIST_STORE_MADE.status ? LIST_STORE_MADE.status() : null, usable: LIST_STORE_MADE ? await LIST_STORE_MADE.usable() : null, after: LIST_STORE_MADE && LIST_STORE_MADE.status ? LIST_STORE_MADE.status() : null, bytes: await chrome.storage.local.getBytesInUse(["listData:hagezi_pro_mini"]), names: GU.SOURCES.map((s) => s.name) }))()`));
  console.log("  longest stop of a page while the lists moved: " + (await longestStop()) + " ms");

  const t0 = Date.now();
  const res = await swEval(`updateLists(Date.now()).then((r) => JSON.stringify(r || null).slice(0, 300))`);
  const after = await atRest(() => true);
  line("newer build after a second refresh", after);
  console.log("  refresh answer: " + res);
  console.log("  list status: " + after.status);
  console.log(`  longest stop of a page in that refresh: ${await longestStop()} ms (refresh and rest: ${Math.round((Date.now() - t0) / 1000)} s)`);
  return 0;
}

for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
  process.once(sig, async () => {
    await cleanUp();
    process.exit(130);
  });
}
let code = 2;
try {
  code = await run();
} catch (e) {
  console.error("ERROR: " + ((e && e.message) || e));
} finally {
  await cleanUp();
}
process.exit(code);
