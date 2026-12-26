#!/usr/bin/env node
// Measures what the Firefox build costs a running Firefox: does a part of the
// browser stop answering after the add-on is installed, and for how long?
// Optional, not in CI. No package to install: Node 22.4 or later and a
// Firefox 148 or later (the same needs as scripts/firefox-smoke.mjs).
//
//   node scripts/build-firefox.mjs
//   node scripts/firefox-freeze-probe.mjs [--dir dist/firefox | --xpi FILE]
//        [--tabs 12] [--frames 4] [--watch 90] [--blob 8] [--no-lists] [--headful]
//
// What it does. A new profile (deleted at the end) opens --tabs pages of a
// local server, each of its own site and with --frames frames of other hosts,
// so the add-on's content scripts run in (tabs x (frames + 1)) documents.
// Then it installs the add-on, as a user does with the browser in use, and
// watches for --watch seconds. Unlike the smoke script, the list hosts are
// reachable: the first list refresh runs for real (--no-lists refuses them,
// to compare). With --blob N it then writes N MB to storage.local under a
// test key, two times, to measure what one large storage write costs every
// open document (storage.onChanged goes to each of them).
//
// What it measures, once a second:
//   ui        the longest stop of Firefox's own window (the main process):
//             a timer of 50 ms in the browser window, how late it fired
//   page      the same in each test page (the page's process)
//   ping      how long a small request of a test page took (each request
//             passes the add-on's blocking listener)
//   bg        how long the background page took to answer a status message
//   mem, cpu  memory and processor time of all Firefox processes
// Prints one JSON object: the worst values per phase and the timeline.
// A measurement, not a check: exit 0 when it ran, 2 when it could not.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const num = (name, d) => { const v = Number(opt(name)); return Number.isFinite(v) && v >= 0 && opt(name) !== null ? v : d; };
const XPI = opt("--xpi") ? path.resolve(opt("--xpi")) : null;
const DIR = path.resolve(opt("--dir") || path.join(ROOT, "dist/firefox"));
const TABS = num("--tabs", 12);
const FRAMES = num("--frames", 4);
const WATCH = num("--watch", 90);
const BLOB_MB = num("--blob", 0);
const NO_LISTS = args.includes("--no-lists");
const NO_ADDON = args.includes("--no-addon");
const HEADFUL = args.includes("--headful");
const ADDON_ID = opt("--id") || "@adgecko.gecko-of-shadow";
const LIST_HOSTS = ["pgl.yoyo.org", "malware-filter.gitlab.io", "easylist.to", "ublockorigin.github.io", "easylist-downloads.adblockplus.org", "secure.fanboy.co.nz", "raw.githubusercontent.com", "filters.adtidy.org"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(code, message) {
  console.log(JSON.stringify({ ok: false, error: message }, null, 2));
  process.exit(code);
}

function findFirefox() {
  const fromEnv = process.env.FIREFOX_PATH;
  if (fromEnv) return fs.existsSync(fromEnv) ? fromEnv : null;
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const local = process.env.LOCALAPPDATA || "";
  const guesses = [
    path.join(pf, "Mozilla Firefox", "firefox.exe"),
    path.join(pf86, "Mozilla Firefox", "firefox.exe"),
    local && path.join(local, "Mozilla Firefox", "firefox.exe"),
    "/Applications/Firefox.app/Contents/MacOS/firefox",
    "/usr/bin/firefox",
    "/usr/bin/firefox-esr",
    "/snap/bin/firefox",
  ].filter(Boolean);
  return guesses.find((p) => fs.existsSync(p)) || null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

// The test page: a timer that notes how late it fires (the page's main
// thread was busy that long), and a small request twice a second.
const MONITOR = `
window.__lag = { max: 0, over: [], pingMax: 0, pings: [], n: 0 };
(() => {
  const L = window.__lag; let last = performance.now();
  setInterval(() => { const now = performance.now(); const late = now - last - 50; L.n++; if (late > L.max) L.max = late; if (late > 150) L.over.push([Date.now(), Math.round(late)]); last = now; }, 50);
  let i = 0; let busy = false;
  setInterval(() => { if (busy) return; busy = true; const t = performance.now(); fetch("/ping?" + (i++), { cache: "no-store" }).then((r) => r.text()).catch(() => null).then(() => { const ms = performance.now() - t; busy = false; if (ms > L.pingMax) L.pingMax = ms; if (ms > 250) L.pings.push([Date.now(), Math.round(ms)]); }); }, 500);
})();`;

function startServer(port) {
  const frames = (n) => Array.from({ length: FRAMES }, (_, k) => `<iframe src="http://f${k}.frames.example:${port}/frame?t=${n}" width="80" height="40"></iframe>`).join("\n");
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/ping") { res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" }); return res.end("ok"); }
    if (url.pathname === "/frame") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(`<!doctype html><meta charset="utf-8"><title>frame</title><p>frame ${url.search}</p><div class="ad-banner">x</div>`); }
    if (url.pathname === "/proxy.pac") { res.writeHead(200, { "Content-Type": "application/x-ns-proxy-autoconfig" }); return res.end("function FindProxyForURL(u, h) { return 'DIRECT'; }"); }
    res.writeHead(200, { "Content-Type": "text/html" });
    const n = url.searchParams.get("n") || "0";
    res.end(`<!doctype html><meta charset="utf-8"><title>probe ${n}</title><h1>probe page ${n}</h1>
${Array.from({ length: 200 }, (_, i) => `<p class="row r${i}">paragraph ${i} of a page with some text in it</p>`).join("")}
${frames(n)}
<script>${MONITOR}</script>`);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

class Bidi {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.waiting = new Map();
    ws.addEventListener("message", (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      const w = m.id !== undefined ? this.waiting.get(m.id) : null;
      if (!w) return;
      this.waiting.delete(m.id);
      if (m.type === "error" || m.error) w.reject(new Error((m.error || "error") + ": " + (m.message || "")));
      else w.resolve(m.result);
    });
  }
  send(method, params, timeoutMs = 60000) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error(method + ": no answer in " + timeoutMs + " ms")); }, timeoutMs);
      this.waiting.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async json(context, expression, timeoutMs = 60000) {
    const r = await this.send("script.evaluate", { expression: `(async () => JSON.stringify(await (${expression})))()`, target: { context }, awaitPromise: true, resultOwnership: "none" }, timeoutMs);
    if (r.type !== "success") throw new Error("script failed: " + JSON.stringify(r.exceptionDetails && r.exceptionDetails.text));
    return r.result && r.result.type === "string" ? JSON.parse(r.result.value) : undefined;
  }
  async chromeContext() {
    if (this.chrome) return this.chrome;
    const tree = await this.send("browsingContext.getTree", { "moz:scope": "chrome" });
    const top = tree.contexts && tree.contexts[0];
    if (!top) throw new Error("no Firefox window in the chrome scope");
    this.chrome = top.context;
    return this.chrome;
  }
  async chromeJson(expression, timeoutMs = 60000) {
    return this.json(await this.chromeContext(), expression, timeoutMs);
  }
}

async function connect(port, child) {
  const end = Date.now() + 60000;
  let last = "";
  while (Date.now() < end) {
    if (child.exitCode !== null) throw new Error("Firefox ended with code " + child.exitCode);
    try {
      const ws = new WebSocket("ws://127.0.0.1:" + port + "/session");
      await new Promise((resolve, reject) => { ws.addEventListener("open", resolve, { once: true }); ws.addEventListener("error", () => reject(new Error("not open yet")), { once: true }); });
      return new Bidi(ws);
    } catch (e) { last = e.message; }
    await sleep(500);
  }
  throw new Error("no WebDriver BiDi connection: " + last);
}

async function main() {
  if (typeof WebSocket !== "function") fail(2, "Node 22.4 or later is needed");
  if (!NO_ADDON && !XPI && !fs.existsSync(path.join(DIR, "manifest.json"))) fail(2, "no build in " + DIR + ": run node scripts/build-firefox.mjs first, or give --xpi FILE");
  if (XPI && !fs.existsSync(XPI)) fail(2, "no file " + XPI);
  const firefox = findFirefox();
  if (!firefox) fail(2, "no Firefox found: set FIREFOX_PATH to the firefox binary");
  const port = await freePort();
  const bidiPort = await freePort();
  const server = await startServer(port);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-fx-probe-"));
  const tabHosts = Array.from({ length: TABS }, (_, i) => `p${i}.example`);
  const frameHosts = Array.from({ length: FRAMES }, (_, k) => `f${k}.frames.example`);
  const prefs = {
    "network.dns.localDomains": tabHosts.concat(frameHosts, NO_LISTS ? LIST_HOSTS : []).join(","),
    "network.dns.disableIPv6": true,
    "dom.security.https_first": false,
    "dom.security.https_only_mode": false,
    "browser.shell.checkDefaultBrowser": false,
    "media.volume_scale": "0.0", // no sound on the PC; a page cannot see it
    "browser.aboutwelcome.enabled": false,
    "browser.startup.homepage_override.mstone": "ignore",
    "datareporting.policy.dataSubmissionEnabled": false,
    "toolkit.telemetry.reportingpolicy.firstRun": false,
    "app.update.disabledForTesting": true,
    "extensions.update.enabled": false,
    "browser.tabs.unloadOnLowMemory": false,
    // The timers of the test pages must fire in background tabs too.
    "dom.min_background_timeout_value": 50,
    "dom.min_background_timeout_value_without_budget_throttling": 50,
    "dom.timeout.enable_budget_timer_throttling": false,
    "dom.timeout.throttling_delay": -1,
    "extensions.background.idle.timeout": 30000,
    "xpinstall.signatures.required": true,
  };
  fs.writeFileSync(path.join(profile, "user.js"), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n") + "\n");
  const ffArgs = ["--no-remote", "--profile", profile, "--remote-debugging-port", String(bidiPort), "--remote-allow-system-access"].concat(HEADFUL ? [] : ["--headless"]);
  const child = spawn(firefox, ffArgs, { stdio: ["ignore", "ignore", "pipe"], env: Object.assign({}, process.env, { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" }) });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-20000); });
  const out = { ok: false, firefox: null, addon: null, options: { tabs: TABS, frames: FRAMES, documents: TABS * (FRAMES + 1), watch: WATCH, blobMB: BLOB_MB, lists: !NO_LISTS, source: NO_ADDON ? "none" : XPI ? "xpi" : "dir" }, phases: {}, timeline: [], notes: {} };
  let bidi = null;
  try {
    bidi = await connect(bidiPort, child);
    const session = await bidi.send("session.new", { capabilities: {} });
    out.firefox = session.capabilities && session.capabilities.browserVersion;
    const tabs = [];
    for (let i = 0; i < TABS; i++) {
      const { context } = await bidi.send("browsingContext.create", { type: "tab" });
      await bidi.send("browsingContext.navigate", { context, url: `http://${tabHosts[i]}:${port}/?n=${i}`, wait: "complete" }, 45000);
      tabs.push(context);
    }
    // The timer in Firefox's own window (the main process).
    out.notes.uiMonitor = await bidi.chromeJson(`(() => {
      const w = Services.wm.getMostRecentWindow("navigator:browser") || window;
      const L = w.__probeUi = { max: 0, over: [], n: 0 };
      let last = w.performance.now();
      w.setInterval(() => { const now = w.performance.now(); const late = now - last - 50; L.n++; if (late > L.max) L.max = late; if (late > 150) L.over.push([Date.now(), Math.round(late)]); last = now; }, 50);
      return "on";
    })()`).catch((e) => "error: " + e.message.slice(0, 200));

    const t0 = Date.now();
    let phase = "before";
    let ext = null;
    let cpuLast = null;
    const phaseStat = () => ({ seconds: 0, uiMaxMs: 0, pageMaxMs: 0, pingMaxMs: 0, bgMaxMs: 0, bgNoAnswer: 0, memPeakMB: 0, cpuSeconds: 0, uiStops: [], pageStops: 0, slowPings: 0 });
    const sample = async () => {
      const st = out.phases[phase] || (out.phases[phase] = phaseStat());
      const row = { t: Math.round((Date.now() - t0) / 100) / 10, phase };
      const ui = await bidi.chromeJson(`(() => { const w = Services.wm.getMostRecentWindow("navigator:browser") || window; const L = w.__probeUi; const r = { max: Math.round(L.max), over: L.over.splice(0) }; L.max = 0; return r; })()`, 30000).catch((e) => ({ error: e.message.slice(0, 80) }));
      row.ui = ui.error ? ui.error : ui.max;
      if (!ui.error) { st.uiMaxMs = Math.max(st.uiMaxMs, ui.max); for (const o of ui.over) st.uiStops.push(o[1]); }
      const proc = await bidi.chromeJson(`ChromeUtils.requestProcInfo().then((p) => { const kids = p.children || []; const by = {}; let mem = p.memory || 0; let cpu = p.cpuTime || 0; by.parent = Math.round((p.cpuTime || 0) / 1e6); for (const c of kids) { mem += c.memory || 0; cpu += c.cpuTime || 0; by[c.type] = (by[c.type] || 0) + Math.round((c.cpuTime || 0) / 1e6); } return { memMB: Math.round(mem / 1048576), cpuMs: Math.round(cpu / 1e6), by, procs: kids.length + 1 }; })`, 30000).catch((e) => ({ error: e.message.slice(0, 80) }));
      if (!proc.error) {
        row.memMB = proc.memMB; row.procs = proc.procs;
        st.memPeakMB = Math.max(st.memPeakMB, proc.memMB);
        if (cpuLast) { row.cpu = {}; for (const k of Object.keys(proc.by)) { const d = proc.by[k] - (cpuLast.by[k] || 0); if (d > 20) row.cpu[k] = d; } st.cpuSeconds += (proc.cpuMs - cpuLast.cpuMs) / 1000; }
        cpuLast = proc;
      }
      // The test pages: the worst of all tabs since the last sample.
      const pages = await Promise.all(tabs.map((c) => bidi.json(c, `(() => { const L = window.__lag; const r = { max: Math.round(L.max), over: L.over.length, ping: Math.round(L.pingMax), pings: L.pings.length }; L.max = 0; L.pingMax = 0; L.over.length = 0; L.pings.length = 0; return r; })()`, 30000).catch(() => null)));
      const got = pages.filter(Boolean);
      row.page = got.length ? Math.max(...got.map((p) => p.max)) : null;
      row.ping = got.length ? Math.max(...got.map((p) => p.ping)) : null;
      row.silentTabs = pages.length - got.length;
      if (got.length) { st.pageMaxMs = Math.max(st.pageMaxMs, row.page); st.pingMaxMs = Math.max(st.pingMaxMs, row.ping); st.pageStops += got.reduce((a, p) => a + p.over, 0); st.slowPings += got.reduce((a, p) => a + p.pings, 0); }
      if (ext) {
        const a = Date.now();
        const s = await Promise.race([bidi.json(ext, `browser.runtime.sendMessage({ source: "adgecko-fx", type: "status" }).then((s) => s && ({ ready: s.ready, dynamic: s.dynamic, seen: s.seen, blocked: s.blocked, loadMs: s.loadMs, upMs: s.upMs, error: s.error, hosts: s.rules && s.rules.hosts }))`, 30000).catch(() => null), sleep(8000).then(() => null)]);
        row.bg = s ? Date.now() - a : "no answer";
        if (s) { row.dynamic = s.dynamic; row.hosts = s.hosts; st.bgMaxMs = Math.max(st.bgMaxMs, row.bg); out.notes.lastStatus = s; } else st.bgNoAnswer++;
      }
      st.seconds++;
      out.timeline.push(row);
    };
    const run = async (name, seconds) => { phase = name; for (let i = 0; i < seconds; i++) { const a = Date.now(); await sample(); await sleep(Math.max(0, 1000 - (Date.now() - a))); } };

    await run("before", 6);
    if (!NO_ADDON) {
      const a = Date.now();
      const data = XPI ? { type: "archivePath", path: XPI } : { type: "path", path: DIR };
      out.notes.install = await bidi.send("webExtension.install", { extensionData: data }, 120000).catch((e) => "error: " + e.message.slice(0, 300));
      out.notes.installMs = Date.now() - a;
      const info = await bidi.chromeJson(`(() => { const p = WebExtensionPolicy.getByID(${JSON.stringify(ADDON_ID)}); return p ? { url: p.getURL("src/settings.html"), version: p.extension && p.extension.version } : null; })()`).catch(() => null);
      out.addon = info && info.version;
      // An add-on page, to ask the background page for its status.
      if (info && info.url) {
        try {
          await bidi.chromeJson(`(() => { const w = Services.wm.getMostRecentWindow("navigator:browser"); w.gBrowser.addTab(${JSON.stringify(info.url)}, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); return "opened"; })()`);
          for (let i = 0; i < 40 && !ext; i++) {
            const tree = await bidi.send("browsingContext.getTree", {}).catch(() => ({ contexts: [] }));
            const hit = (tree.contexts || []).find((c) => c.url === info.url);
            if (hit) ext = hit.context; else await sleep(250);
          }
        } catch (e) { out.notes.extPage = "error: " + e.message.slice(0, 200); }
      }
      await run("after-install", WATCH);
      if (ext) {
        out.notes.storage = await bidi.json(ext, `browser.storage.local.get(null).then((o) => { const e = Object.entries(o).map(([k, v]) => [k, JSON.stringify(v).length]); e.sort((a, b) => b[1] - a[1]); return { keys: e.length, bytes: e.reduce((a, x) => a + x[1], 0), top: e.slice(0, 8).map(([k, n]) => [k.slice(0, 40), n]) }; })`, 60000).catch((e) => "error: " + e.message.slice(0, 200));
      }
      if (BLOB_MB > 0 && ext) {
        const write = (tag) => bidi.json(ext, `browser.storage.local.set({ probeBlob: ${JSON.stringify(tag)} + "x".repeat(${Math.round(BLOB_MB * 1048576)}) }).then(() => true)`, 120000).catch((e) => "error: " + e.message.slice(0, 200));
        phase = "blob-write-1";
        let a = Date.now();
        const w1 = write("a");
        await run("blob-write-1", 10);
        out.notes.blob1 = { result: await w1, ms: Date.now() - a };
        a = Date.now();
        const w2 = write("b");
        await run("blob-write-2", 10);
        out.notes.blob2 = { result: await w2, ms: Date.now() - a };
        await bidi.json(ext, `browser.storage.local.remove("probeBlob").then(() => true)`, 60000).catch(() => null);
        await run("blob-removed", 6);
      }
    } else {
      await run("no-addon", WATCH);
    }
    for (const st of Object.values(out.phases)) { st.cpuSeconds = Math.round(st.cpuSeconds * 10) / 10; st.uiStops = st.uiStops.slice(0, 40); }
    out.ok = true;
  } catch (e) {
    out.error = String(e && e.message || e).slice(0, 600);
  } finally {
    out.notes.firefoxWarnings = stderr.split(/\r?\n/).filter((l) => /terminated by timeout|out of memory|unresponsive|hang/i.test(l)).slice(0, 20);
    try { if (bidi) await bidi.send("browser.close", {}, 8000).catch(() => null); } catch { /* closing */ }
    await sleep(1500);
    try { child.kill(); } catch { /* gone */ }
    server.close();
    await sleep(1000);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* a locked file stays in the temp folder */ }
  }
  console.log(JSON.stringify(out));
  process.exit(out.ok ? 0 : 2);
}

main();
