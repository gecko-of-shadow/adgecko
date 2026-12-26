// Measurement for Part B of docs/proposals/stand-ins.md (PR 5). Ships nothing.
//
//   CHROME_PATH=<Chrome for Testing> node scripts/stand-in-probe.mjs [--out DIR] [--chrome PATH]
//   CHROME_PATH=<Chrome for Testing> node scripts/stand-in-probe.mjs --owner [--seconds N]
//
// The probe copies manifest.json, src/ and icons/ to new folders in the OS
// temp folder and changes only the manifest of each copy (section 5, PR 5).
// It never loads Chrome from the repository and never changes the repository.
// Each copy gets the stand-in files of scripts/lib/stand-in-probe-core.mjs and
// the one web_accessible_resources entry. A local HTTP server on 127.0.0.1
// serves the test pages. --host-resolver-rules maps the page hosts and the
// request host to that server and makes every other host name fail, so no
// request reaches the internet. The server log is the proof of a leak: a
// request that reaches it has passed Chrome.
// Each scenario starts Chrome headless with a new throwaway profile. The
// probe adds the stand-in session rules through the DevTools protocol in the
// worker of the copy (ids 960,001 and up; the worker writes only its own ids).
//   block-control   no stand-in rule: the request must be blocked, no hit
//   leak-control    rule, host access for the page host only: a hit expected
//   request-only    rule, host access for the request host only
//   granted         rule for each type of C11, access for all sites (U12, U2,
//                   U5, U6, U8, U13: reload, update, disable and enable,
//                   browser restart)
//   dynamic         as granted, with use_dynamic_url (U2, U8), two launches
//   optional        optional_host_permissions only, no grant (U1, U14 part)
// If block-control or leak-control fails, the run stops: the probe cannot
// see a block or a leak.
// --owner: one headful Chrome with the "optional" copy and a probe page in the
// copy. The owner clicks Give access, changes Site access and the restricted
// sites, and clicks Remove access (U3, U11, U14). Every 3 s the probe logs
// permissions.contains, the onAdded and onRemoved events and the result of one
// request from the web tab. Ctrl+C ends the run and writes the report.
// Output: report.json and report.md in --out (default: OS temp folder
// adgecko-stand-in-probe-<time>). Exit code: 0 done, 1 a control failed or a
// scenario could not run, 2 a bad option. Node 22 or later. Not run in CI.
// Google Chrome 137 and later ignores --load-extension: use Chrome for Testing.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PAGE_HOSTS, REQUEST_HOST, STAND_IN_ORIGINS, TYPE_FILES, ALLOWED_TYPES,
  standInFiles, variantManifest, standInRule, ruleShapeOk, wholeHostBlock,
  hostResolverRules, classify, extensionHost, tagUrl, tagOfPath,
} from "./lib/stand-in-probe-core.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] || "" : null;
}
const CHROME = arg("--chrome") || process.env.CHROME_PATH || "";
const OWNER = process.argv.includes("--owner");
// --only granted,dynamic: run only these scenarios (the two controls always run).
const ONLY = (arg("--only") || "").split(",").map((x) => x.trim()).filter(Boolean);
const want = (name) => !ONLY.length || ONLY.includes(name);
// Owner mode: --seconds N ends the run after N seconds; --headless runs it
// without a window (only to check the probe itself, no prompt can show).
const OWNER_SECONDS = Number(arg("--seconds") || 0);
const OWNER_HEADLESS = process.argv.includes("--headless");
const STAMP = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const OUT = path.resolve(arg("--out") || path.join(os.tmpdir(), "adgecko-stand-in-probe-" + STAMP));
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-stand-in-work-"));

if (!CHROME || !fs.existsSync(CHROME)) {
  console.error("ERROR: set CHROME_PATH or --chrome to Chrome for Testing");
  process.exit(2);
}
if (typeof WebSocket !== "function") {
  console.error("ERROR: needs a global WebSocket (Node 22 or later)");
  process.exit(2);
}

// ---------- local server ----------
const hits = [];
const SW_JS = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  fetch(e.data).then(async (r) => { await r.text(); e.source.postMessage({ url: r.url, status: r.status, ok: r.ok }); })
    .catch((err) => e.source.postMessage({ error: String(err && err.message || err) }));
});`;
const server = http.createServer((req, res) => {
  const host = String(req.headers.host || "").replace(/:\d+$/, "").toLowerCase();
  const url = new URL(req.url, "http://" + (host || "unknown"));
  hits.push({ host, path: url.pathname, tag: tagOfPath(url.pathname), method: req.method, origin: req.headers.origin || "", t: Date.now() });
  if (host === REQUEST_HOST) {
    // The real tracker would answer here. Any answer at all is a leak.
    res.writeHead(200, { "content-type": "text/plain", "access-control-allow-origin": "*" });
    res.end("server");
    return;
  }
  if (url.pathname === "/sw.js") {
    res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" });
    res.end(SW_JS);
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(`<!doctype html><meta charset="utf-8"><title>probe page</title><p>Stand-in probe page on ${host}.</p>`);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;
const hitsFor = (tag) => hits.filter((h) => h.host === REQUEST_HOST && h.tag === tag).length;

// ---------- copies of the extension ----------
const BASE_MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const GENERAL_RULES = JSON.parse(fs.readFileSync(path.join(ROOT, "src/rules/general-network.json"), "utf8"));
const BLOCK_ID = wholeHostBlock(GENERAL_RULES, REQUEST_HOST);
if (BLOCK_ID === null) {
  console.error(`ERROR: no whole-host block for ${REQUEST_HOST} in src/rules/general-network.json; pick another REQUEST_HOST`);
  process.exit(1);
}

function makeCopy(name, variant, extraFiles = {}) {
  const dir = path.join(WORK, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const p of ["src", "icons"]) fs.cpSync(path.join(ROOT, p), path.join(dir, p), { recursive: true });
  fs.mkdirSync(path.join(dir, "src/stand-ins"), { recursive: true });
  for (const [f, bytes] of Object.entries(standInFiles())) fs.writeFileSync(path.join(dir, "src/stand-ins", f), bytes);
  for (const [f, text] of Object.entries(extraFiles)) fs.writeFileSync(path.join(dir, f), text);
  writeManifest(dir, variant);
  return dir;
}
function writeManifest(dir, variant) {
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(variantManifest(BASE_MANIFEST, variant), null, 2));
}
function makeHelper() {
  // A second extension with the management permission: it disables and
  // enables the copy (U13). An extension cannot enable itself again.
  const dir = path.join(WORK, "helper");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({
    manifest_version: 3, name: "stand-in probe helper", version: "1.0",
    permissions: ["management"], background: { service_worker: "w.js" },
  }));
  fs.writeFileSync(path.join(dir, "w.js"), "// helper worker: the probe calls chrome.management from here\n");
  return dir;
}

// ---------- Chrome over the DevTools protocol ----------
async function launch({ extDirs, profile, headless = true }) {
  const prof = profile || fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-stand-in-profile-"));
  const args = [
    ...(headless ? ["--headless=new"] : []),
    "--remote-debugging-port=0",
    `--user-data-dir=${prof}`,
    "--no-first-run", "--mute-audio", "--no-default-browser-check", "--disable-gpu",
    "--disable-component-update", "--disable-background-networking",
    "--enable-unsafe-extension-debugging",
    `--host-resolver-rules=${hostResolverRules(PORT)}`,
    `--unsafely-treat-insecure-origin-as-secure=${PAGE_HOSTS.map((h) => "http://" + h).join(",")}`,
    `--disable-extensions-except=${extDirs.join(",")}`,
    `--load-extension=${extDirs.join(",")}`,
    "about:blank",
  ];
  const portFile = path.join(prof, "DevToolsActivePort");
  // A reused profile (the restart of U13) still holds the old port file.
  try { fs.rmSync(portFile, { force: true }); } catch { /* none */ }
  const proc = spawn(CHROME, args, { stdio: "ignore" });
  let wsUrl = "";
  for (let i = 0; i < 300 && !wsUrl; i++) {
    await sleep(50);
    let text = "";
    try { text = fs.readFileSync(portFile, "utf8"); } catch { continue; }
    const [port, p] = text.split(/\r?\n/);
    if (port && p) wsUrl = `ws://127.0.0.1:${port}${p}`;
  }
  if (!wsUrl) { proc.kill(); throw new Error("Chrome did not open its DevTools port"); }
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("DevTools connection failed")); });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method) for (const l of listeners) l(msg);
  };
  const send = (method, params = {}, sessionId, ms = 15000) => new Promise((res, rej) => {
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error("timeout: " + method)); }, ms);
    pending.set(id, { res, rej, timer });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
  const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  async function close({ keepProfile = false } = {}) {
    const exited = proc.exitCode === null ? new Promise((r) => proc.once("exit", r)) : Promise.resolve();
    try { await Promise.race([send("Browser.close", {}, undefined, 3000), sleep(3000)]); } catch { /* closing */ }
    await Promise.race([exited, sleep(8000)]);
    if (proc.exitCode === null && proc.signalCode === null) proc.kill();
    try { ws.close(); } catch { /* closed */ }
    await Promise.race([exited, sleep(3000)]);
    if (!keepProfile) {
      try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* reported below */ }
    }
    return { profileRemoved: keepProfile || !fs.existsSync(prof) };
  }
  return { send, on, close, profile: prof };
}

async function evalIn(c, sessionId, expression, ms = 15000, extra = {}) {
  const r = await c.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...extra }, sessionId, ms);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r.result.value;
}

// The worker of the copy (or of the helper). Waits for a new worker when
// `notTarget` names the old one (after a reload).
// `wakeId`: when no worker runs after 3 s, open the settings page of that
// extension once; its messages start the worker.
async function findWorker(c, { file = "/src/general-background.js", notTarget = "", ms = 15000, wakeId = "" } = {}) {
  const end = Date.now() + ms;
  const start = Date.now();
  let woke = false;
  while (Date.now() < end) {
    if (wakeId && !woke && Date.now() - start > 3000) {
      woke = true;
      await c.send("Target.createTarget", { url: `chrome-extension://${wakeId}/src/settings.html` }).catch(() => {});
    }
    const { targetInfos } = await c.send("Target.getTargets");
    const t = targetInfos.find((x) => x.type === "service_worker" && x.url.endsWith(file) && x.targetId !== notTarget);
    if (t) {
      const { sessionId } = await c.send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
      return { targetId: t.targetId, sessionId, extId: extensionHost(t.url) };
    }
    await sleep(200);
  }
  const { targetInfos } = await c.send("Target.getTargets").catch(() => ({ targetInfos: [] }));
  const seen = targetInfos.filter((x) => x.type === "service_worker").map((x) => x.url.replace(/^chrome-extension:\/\/[a-z]+/, "") + (x.targetId === notTarget ? " (old)" : ""));
  throw new Error("the service worker " + file + " did not start (workers: " + (seen.join(", ") || "none") + ")");
}

// A web tab with the DevTools network log of the request host.
async function openTab(c, url) {
  const { targetId } = await c.send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await c.send("Target.attachToTarget", { targetId, flatten: true });
  const net = new Map();
  const off = c.on((m) => {
    if (m.sessionId !== sessionId) return;
    const p = m.params || {};
    if (m.method === "Network.requestWillBeSent") {
      const e = net.get(p.requestId) || { first: p.request.url, urls: [], type: p.type };
      e.urls.push(p.request.url);
      if (p.redirectResponse) e.redirectStatus = p.redirectResponse.status;
      net.set(p.requestId, e);
    } else if (m.method === "Network.responseReceived") {
      const e = net.get(p.requestId) || { first: p.response.url, urls: [] };
      e.finalUrl = p.response.url;
      e.status = p.response.status;
      e.mimeType = p.response.mimeType;
      e.headers = p.response.headers;
      net.set(p.requestId, e);
    } else if (m.method === "Network.loadingFailed") {
      const e = net.get(p.requestId) || { urls: [] };
      e.errorText = p.errorText;
      e.blockedReason = p.blockedReason || "";
      net.set(p.requestId, e);
    }
  });
  await c.send("Network.enable", {}, sessionId);
  await c.send("Page.enable", {}, sessionId);
  await c.send("Page.navigate", { url }, sessionId);
  for (let i = 0; i < 50; i++) {
    await sleep(100);
    const ready = await evalIn(c, sessionId, "document.readyState").catch(() => "");
    if (ready === "complete") break;
  }
  const netFor = (tag) => [...net.values()].filter((e) => e.first && tagOfPath(new URL(e.first).pathname) === tag);
  return { targetId, sessionId, netFor, close: async () => { off(); await c.send("Target.closeTarget", { targetId }).catch(() => {}); } };
}

// Page-side probe. Returns what the page itself can see.
const PAGE_PROBE = String(async function pageProbe(kind, url, opts) {
  const T = 5000;
  const timeout = (v) => new Promise((r) => setTimeout(() => r(v), T));
  const timing = () => performance.getEntriesByType("resource").filter((e) => e.name === url || e.name.startsWith("chrome-extension://")).map((e) => e.name);
  if (kind === "fetch") {
    try {
      const r = await fetch(url, { credentials: opts && opts.credentials ? "include" : "same-origin" });
      const text = await r.text();
      return { ok: r.ok, status: r.status, url: r.url, type: r.type, text: text.slice(0, 40), acao: r.headers.get("access-control-allow-origin"), contentType: r.headers.get("content-type"), timing: timing() };
    } catch (e) { return { error: String(e && e.message || e), timing: timing() }; }
  }
  if (kind === "xhr") {
    return Promise.race([new Promise((res) => {
      const x = new XMLHttpRequest();
      x.open("GET", url);
      if (opts && opts.credentials) x.withCredentials = true;
      x.onload = () => res({ status: x.status, responseURL: x.responseURL, text: String(x.responseText).slice(0, 40), timing: timing() });
      x.onerror = () => res({ error: "xhr error", status: x.status, responseURL: x.responseURL, timing: timing() });
      x.send();
    }), timeout({ error: "timeout" })]);
  }
  if (kind === "sw") {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const w = reg.active || navigator.serviceWorker.controller;
      return await Promise.race([new Promise((res) => {
        navigator.serviceWorker.addEventListener("message", (e) => res(e.data), { once: true });
        w.postMessage(url);
      }), timeout({ error: "timeout" })]);
    } catch (e) { return { error: String(e && e.message || e) }; }
  }
  const tag = { script: "script", stylesheet: "link", image: "img", media: "audio" }[kind];
  return Promise.race([new Promise((res) => {
    const el = document.createElement(tag);
    if (kind === "stylesheet") { el.rel = "stylesheet"; el.href = url; } else el.src = url;
    if (kind === "media") { el.preload = "auto"; el.onloadedmetadata = () => res({ loaded: true, currentSrc: el.currentSrc, duration: el.duration, timing: timing() }); }
    else el.onload = () => res({ loaded: true, width: el.naturalWidth, timing: timing() });
    el.onerror = () => res({ loaded: false, error: kind === "media" && el.error ? "media error " + el.error.code : "error", timing: timing() });
    (document.head || document.documentElement).appendChild(el);
    if (kind === "media") el.load();
  }), timeout({ error: "timeout", timing: timing() })]);
});

async function probe(c, tab, kind, tag, opts = {}) {
  const type = kind === "fetch" || kind === "xhr" || kind === "sw" ? "xmlhttprequest" : kind;
  const url = tagUrl(type, tag);
  const page = await evalIn(c, tab.sessionId, `(${PAGE_PROBE})(${JSON.stringify(kind)}, ${JSON.stringify(url)}, ${JSON.stringify(opts)})`, 20000)
    .catch((e) => ({ error: "evaluate: " + e.message }));
  await sleep(300);
  const net = tab.netFor(tag);
  const last = net[net.length - 1] || {};
  const finalUrl = last.finalUrl || (page && (page.url || page.responseURL || page.currentSrc)) || "";
  const h = last.headers || {};
  const hdr = (n) => { const k = Object.keys(h).find((x) => x.toLowerCase() === n); return k ? h[k] : null; };
  const rec = {
    kind, type, tag,
    result: classify({ serverHits: hitsFor(tag), finalUrl: String(finalUrl).startsWith("chrome-extension://") ? finalUrl : (last.finalUrl || ""), errorText: last.errorText || "" }),
    serverHits: hitsFor(tag),
    net: net.map((e) => ({ urls: e.urls, redirectStatus: e.redirectStatus, finalUrl: e.finalUrl, status: e.status, mimeType: e.mimeType, errorText: e.errorText, blockedReason: e.blockedReason, acao: e.headers ? (Object.entries(e.headers).find(([k]) => k.toLowerCase() === "access-control-allow-origin") || [])[1] || null : null, acac: e.headers ? (Object.entries(e.headers).find(([k]) => k.toLowerCase() === "access-control-allow-credentials") || [])[1] || null : null })),
    page,
    mimeType: last.mimeType || null,
    acao: hdr("access-control-allow-origin"),
  };
  // A service-worker fetch is not in the page's network log: judge by the page answer.
  if (kind === "sw" && rec.result === "no-request" && page && String(page.url || "").startsWith("chrome-extension://")) rec.result = "served";
  return rec;
}

// Reload the copy as chrome://extensions does: DevTools Extensions.loadUnpacked
// of the same folder (needs --enable-unsafe-extension-debugging). If that call
// fails: chrome.runtime.reload(), and the helper extension enables the copy
// again when Chrome left it disabled (seen in a headless run).
async function reloadCopy(c, w, dir) {
  const old = w.targetId;
  let method = "Extensions.loadUnpacked";
  try {
    await c.send("Extensions.loadUnpacked", { path: dir });
  } catch (e) {
    method = "runtime.reload (" + e.message + ")";
    await evalIn(c, w.sessionId, "setTimeout(() => chrome.runtime.reload(), 50); true").catch(() => {});
    await sleep(1500);
    const hw = await findWorker(c, { file: "/w.js", ms: 3000 }).catch(() => null);
    if (hw) {
      const st = await evalIn(c, hw.sessionId, `chrome.management.get(${JSON.stringify(w.extId)}).then((x) => [x.enabled, x.disabledReason || ""])`).catch((err) => [null, err.message]);
      if (st[0] === false) {
        method += "; left disabled (" + st[1] + "), enabled again by the helper";
        await evalIn(c, hw.sessionId, `chrome.management.setEnabled(${JSON.stringify(w.extId)}, true).then(() => true)`).catch(() => {});
      }
    }
  }
  await sleep(1000);
  const nw = await findWorker(c, { notTarget: old, wakeId: w.extId });
  await sleep(1000);
  return { w: nw, method };
}

// One fetch from a new web tab: does the rule still act ("served"), or does
// the block act ("blocked")?
async function effect(c, tag) {
  const tab = await openTab(c, `http://${PAGE_HOSTS[0]}/page`);
  try { return (await probe(c, tab, "fetch", tag)).result; } finally { await tab.close(); }
}

async function addRules(c, w, rules) {
  for (const r of rules) if (!ruleShapeOk(r)) throw new Error("rule shape check failed: " + JSON.stringify(r));
  return evalIn(c, w.sessionId, `(async () => {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ${JSON.stringify(rules.map((r) => r.id))}, addRules: ${JSON.stringify(rules)} });
    return (await chrome.declarativeNetRequest.getSessionRules()).filter((r) => r.id > 960000 && r.id < 961000).map((r) => r.id);
  })()`);
}
const standInIds = (c, w) => evalIn(c, w.sessionId, "chrome.declarativeNetRequest.getSessionRules().then((rs) => rs.filter((r) => r.id > 960000 && r.id < 961000).map((r) => r.id))");
const permState = (c, w) => evalIn(c, w.sessionId, `(async () => ({
  containsAll: await chrome.permissions.contains({ origins: ${JSON.stringify(STAND_IN_ORIGINS)} }),
  containsPage: await chrome.permissions.contains({ origins: ["http://${PAGE_HOSTS[0]}/*"] }),
  containsRequest: await chrome.permissions.contains({ origins: ["http://${REQUEST_HOST}/*"] }),
  getAll: await chrome.permissions.getAll(),
}))()`);

// ---------- scenarios ----------
const report = { started: new Date().toISOString(), port: "local", requestHost: REQUEST_HOST, blockRuleId: BLOCK_ID, pageHosts: PAGE_HOSTS, scenarios: {}, errors: [] };
let failed = false;

async function withChrome(name, extDirs, fn, opts = {}) {
  const c = await launch({ extDirs, ...opts });
  try {
    report.env = report.env || {};
    if (!report.env.browser) report.env.browser = (await c.send("Browser.getVersion")).product;
    return await fn(c);
  } finally {
    if (!opts.keepOpen) {
      const r = await c.close({ keepProfile: !!opts.keepProfile });
      if (!r.profileRemoved) report.errors.push(name + ": a throwaway profile was not removed");
    }
  }
}

async function basicScenario(name, variant, rules, kinds) {
  const dir = makeCopy(name, variant);
  return withChrome(name, [dir], async (c) => {
    const w = await findWorker(c);
    await sleep(1500);
    const out = { variant, perms: await permState(c, w) };
    if (rules.length) out.ruleIds = await addRules(c, w, rules);
    const tab = await openTab(c, `http://${PAGE_HOSTS[0]}/page`);
    out.probes = [];
    for (const k of kinds) out.probes.push(await probe(c, tab, k, `${name}-${k}`));
    await tab.close();
    return out;
  });
}

function summarize(s) {
  return (s.probes || []).map((p) => `${p.kind}=${p.result}`).join(" ");
}

// A scenario that throws is recorded and the next one runs.
async function step(name, fn) {
  try { await fn(); } catch (e) {
    report.errors.push(name + ": " + (e && e.message || e));
    failed = true;
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const allRules = ALLOWED_TYPES.map((t, i) => standInRule(i + 1, t));
  const xhrRule = [standInRule(1, "xmlhttprequest")];

  // 1. Controls.
  report.scenarios["block-control"] = await basicScenario("block-control", { war: true }, [], ["fetch", "script"]);
  console.log("block-control: " + summarize(report.scenarios["block-control"]));
  if (!report.scenarios["block-control"].probes.every((p) => p.result === "blocked")) {
    report.errors.push("block-control: a request was not blocked; the probe cannot see a block");
    failed = true;
    return;
  }
  report.scenarios["leak-control"] = await basicScenario("leak-control", { hosts: [`http://${PAGE_HOSTS[0]}/*`] }, xhrRule, ["fetch"]);
  console.log("leak-control (page host only): " + summarize(report.scenarios["leak-control"]));
  if (!report.scenarios["leak-control"].probes.some((p) => p.result === "leaked")) {
    report.errors.push("leak-control: no request reached the server; the probe cannot see a leak");
    failed = true;
    return;
  }
  if (want("request-only")) report.scenarios["request-only"] = await basicScenario("request-only", { hosts: [`http://*.${REQUEST_HOST.split(".").slice(-2).join(".")}/*`] }, xhrRule, ["fetch"]);
  if (want("request-only")) console.log("request-only: " + summarize(report.scenarios["request-only"]));

  // 2. Optional hosts only, no grant (U1, U14 part).
  if (want("optional")) await step("optional", async () => {
    const name = "optional";
    const dir = makeCopy(name, { optionalAll: true });
    report.scenarios[name] = await withChrome(name, [dir], async (c) => {
      const w = await findWorker(c);
      await sleep(1500);
      const out = { variant: { optionalAll: true }, permsBefore: await permState(c, w) };
      out.ruleIds = await addRules(c, w, allRules);
      const tab = await openTab(c, `http://${PAGE_HOSTS[0]}/page`);
      out.probes = [];
      for (const k of ["fetch", "script", "image"]) out.probes.push(await probe(c, tab, k, `${name}-${k}`));
      await tab.close();
      // permissions.request from an extension page, with a user gesture flag
      // of the DevTools protocol. Headless Chrome cannot show or accept a
      // prompt: a timeout means Chrome waits for one.
      const st = await openTab(c, `chrome-extension://${w.extId}/src/settings.html`);
      out.request = await evalIn(c, st.sessionId, `Promise.race([
        chrome.permissions.request({ origins: ${JSON.stringify(STAND_IN_ORIGINS)} }).then((v) => ({ resolved: v }), (e) => ({ error: String(e && e.message || e) })),
        new Promise((r) => setTimeout(() => r({ pending: "no answer in 5 s" }), 5000)),
      ])`, 10000, { userGesture: true }).catch((e) => ({ error: e.message }));
      await st.close();
      out.permsAfterRequest = await permState(c, w);
      // permissions.remove for the patterns that equal the content-script matches.
      out.remove = await evalIn(c, w.sessionId, `chrome.permissions.remove({ origins: ${JSON.stringify(STAND_IN_ORIGINS)} }).then((v) => ({ resolved: v }), (e) => ({ error: String(e && e.message || e) }))`).catch((e) => ({ error: e.message }));
      out.permsAfterRemove = await permState(c, w);
      return out;
    });
    console.log("optional: contains(all sites) before any grant = " + report.scenarios[name].permsBefore.containsAll + "; " + summarize(report.scenarios[name]));
  });

  // 3. Fixed access to all sites: each type (U12), headers (U2, U5, U6), U8, U13.
  if (want("granted")) await step("granted", async () => {
    const name = "granted";
    const variant = { hosts: [...STAND_IN_ORIGINS] };
    const dir = makeCopy(name, variant);
    const helper = makeHelper();
    const prof = fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-stand-in-profile-"));
    const out = { variant };
    report.scenarios[name] = out;
    try {
      await withChrome(name, [dir, helper], async (c) => {
        let w = await findWorker(c);
        await sleep(1500);
        out.extId = w.extId;
        out.perms = await permState(c, w);
        out.ruleIds = await addRules(c, w, allRules);
        const tab = await openTab(c, `http://${PAGE_HOSTS[0]}/page`);
        out.probes = [];
        for (const k of ["fetch", "xhr", "script", "stylesheet", "image", "media"]) out.probes.push(await probe(c, tab, k, `${name}-${k}`));
        out.probes.push(await probe(c, tab, "fetch", `${name}-fetch-cred`, { credentials: true }));
        out.probes.push(await probe(c, tab, "xhr", `${name}-xhr-cred`, { credentials: true }));
        out.probes.push(await probe(c, tab, "sw", `${name}-sw`));
        out.direct = await evalIn(c, tab.sessionId, `fetch("chrome-extension://${w.extId}/src/stand-ins/noop.json").then(async (r) => ({ ok: r.ok, status: r.status, text: await r.text() }), (e) => ({ error: String(e.message) }))`);
        await tab.close();
        // U13: reload, as the Reload button of chrome://extensions does.
        out.u13 = { before: await standInIds(c, w) };
        let r = await reloadCopy(c, w, dir);
        w = r.w;
        out.u13.reloadMethod = r.method;
        out.u13.afterReload = await standInIds(c, w);
        out.u13.effectAfterReload = await effect(c, "granted-after-reload");
        // U13: update (the copy gets a higher version, then a reload).
        if (!out.u13.afterReload.length) await addRules(c, w, allRules);
        writeManifest(dir, { ...variant, version: BASE_MANIFEST.version + ".1" });
        r = await reloadCopy(c, w, dir);
        w = r.w;
        out.u13.updateMethod = r.method;
        out.u13.updatedVersion = await evalIn(c, w.sessionId, "chrome.runtime.getManifest().version");
        out.u13.afterUpdate = await standInIds(c, w);
        out.u13.effectAfterUpdate = await effect(c, "granted-after-update");
        // U13: disable and enable through the helper extension.
        if (!out.u13.afterUpdate.length) await addRules(c, w, allRules);
        out.u13.beforeDisable = await standInIds(c, w);
        try {
          const hw = await findWorker(c, { file: "/w.js" });
          const t2 = w.targetId;
          out.u13.disable = await evalIn(c, hw.sessionId, `(async () => {
            await chrome.management.setEnabled(${JSON.stringify(w.extId)}, false);
            await new Promise((r) => setTimeout(r, 800));
            await chrome.management.setEnabled(${JSON.stringify(w.extId)}, true);
            return (await chrome.management.get(${JSON.stringify(w.extId)})).enabled;
          })()`);
          w = await findWorker(c, { notTarget: t2, wakeId: out.extId });
          await sleep(1000);
          out.u13.afterDisableEnable = await standInIds(c, w);
          out.u13.effectAfterDisableEnable = await effect(c, "granted-after-disable-enable");
        } catch (e) {
          out.u13.disableError = e.message;
        }
        if (!(out.u13.afterDisableEnable || []).length) await addRules(c, w, allRules);
        out.u13.beforeRestart = await standInIds(c, w);
      }, { profile: prof, keepProfile: true });
      // U13: browser restart with the same profile.
      await withChrome(name + "-restart", [dir, helper], async (c) => {
        const w = await findWorker(c, { wakeId: out.extId });
        await sleep(1000);
        out.u13.afterRestart = await standInIds(c, w);
        out.u13.effectAfterRestart = await effect(c, "granted-after-restart");
      }, { profile: prof });
    } finally {
      // The first launch keeps its profile for the restart: remove it here
      // also when that launch failed.
      try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* checked below */ }
      if (fs.existsSync(prof)) report.errors.push(name + ": a throwaway profile was not removed");
    }
    console.log("granted: " + summarize(out));
    console.log("granted U13: " + JSON.stringify(out.u13));
  });

  // 4. use_dynamic_url (U2, U8): two launches, two page origins.
  if (want("dynamic")) for (const run of [1, 2]) await step("dynamic-" + run, async () => {
    const name = "dynamic-" + run;
    const variant = { hosts: [...STAND_IN_ORIGINS], dynamicUrl: true };
    const dir = makeCopy("dynamic", variant); // same folder: same extension id in both launches
    report.scenarios[name] = await withChrome(name, [dir], async (c) => {
      const w = await findWorker(c);
      await sleep(1500);
      const out = { variant, extId: w.extId, ruleIds: await addRules(c, w, allRules), probes: [] };
      for (const host of PAGE_HOSTS) {
        const tab = await openTab(c, `http://${host}/page`);
        for (const k of ["fetch", "xhr", "image", "sw"]) out.probes.push({ host, ...(await probe(c, tab, k, `${name}-${host}-${k}`)) });
        out.probes.push({ host, ...(await probe(c, tab, "fetch", `${name}-${host}-fetch-cred`, { credentials: true })) });
        out["direct-" + host] = await evalIn(c, tab.sessionId, `fetch("chrome-extension://${w.extId}/src/stand-ins/noop.json").then(async (r) => ({ ok: r.ok, status: r.status }), (e) => ({ error: String(e.message) }))`);
        const dyn = out.probes.map((p) => extensionHost((p.page && (p.page.url || p.page.responseURL)) || "")).find((x) => x && x !== w.extId);
        if (dyn) out["directDynamic-" + host] = await evalIn(c, tab.sessionId, `fetch("chrome-extension://${dyn}/src/stand-ins/noop.json").then(async (r) => ({ ok: r.ok, status: r.status }), (e) => ({ error: String(e.message) }))`);
        await tab.close();
      }
      out.idsSeen = [...new Set(out.probes.flatMap((p) => [p.page && (p.page.url || p.page.responseURL), ...((p.page && p.page.timing) || [])]).map(extensionHost).filter(Boolean))];
      return out;
    });
    console.log(name + ": " + summarize(report.scenarios[name]) + "; ids seen " + JSON.stringify(report.scenarios[name].idsSeen));
  });
}

// ---------- owner mode (headful) ----------
const OWNER_PAGE = `<!doctype html><meta charset="utf-8"><title>Stand-in probe</title>
<h1>Stand-in probe (owner steps)</h1>
<p><button id="give">Give access</button> <button id="rules">Add stand-in rule</button> <button id="remove">Remove access</button></p>
<pre id="log"></pre><script src="stand-ins-probe.js"></script>`;
const OWNER_JS = `"use strict";
// Probe page of scripts/stand-in-probe.mjs --owner. Only in the temporary copy.
const ORIGINS = ${JSON.stringify(STAND_IN_ORIGINS)};
const RULE = ${JSON.stringify(standInRule(1, "xmlhttprequest"))};
self.probeLog = [];
function log(s) { self.probeLog.push(new Date().toISOString() + " " + s); document.getElementById("log").textContent = self.probeLog.join("\\n"); }
chrome.permissions.onAdded.addListener((p) => log("onAdded " + JSON.stringify(p.origins)));
chrome.permissions.onRemoved.addListener((p) => log("onRemoved " + JSON.stringify(p.origins)));
document.getElementById("give").onclick = () => chrome.permissions.request({ origins: ORIGINS }).then((v) => log("request -> " + v), (e) => log("request error " + e.message));
document.getElementById("remove").onclick = () => chrome.permissions.remove({ origins: ORIGINS }).then((v) => log("remove -> " + v), (e) => log("remove error " + e.message));
document.getElementById("rules").onclick = () => chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE.id], addRules: [RULE] }).then(() => log("rule added"), (e) => log("rule error " + e.message));
log("probe page ready");
`;

async function owner() {
  fs.mkdirSync(OUT, { recursive: true });
  const dir = makeCopy("owner", { optionalAll: true }, { "src/stand-ins-probe.html": OWNER_PAGE, "src/stand-ins-probe.js": OWNER_JS });
  const c = await launch({ extDirs: [dir], headless: OWNER_HEADLESS });
  const w = await findWorker(c);
  const probePage = await openTab(c, `chrome-extension://${w.extId}/src/stand-ins-probe.html`);
  const web = await openTab(c, `http://${PAGE_HOSTS[0]}/page`);
  report.owner = { extId: w.extId, steps: [] };
  console.log(`Owner mode. Extension id of the copy: ${w.extId}`);
  console.log(`The tab "Stand-in probe" has the buttons. The web tab is http://${PAGE_HOSTS[0]}/page.`);
  console.log("Steps: Give access; Add stand-in rule; then Site access On click, On specific sites, the restricted sites, the toolbar menu; then Remove access. Ctrl+C ends the run.");
  let stop = false;
  process.on("SIGINT", () => { stop = true; });
  if (OWNER_SECONDS > 0) setTimeout(() => { stop = true; }, OWNER_SECONDS * 1000);
  let n = 0;
  let seen = 0;
  while (!stop) {
    n += 1;
    const ww = await findWorker(c, { ms: 5000 }).catch(() => null);
    const perms = ww ? await permState(c, ww).catch((e) => ({ error: e.message })) : { error: "no worker" };
    const ids = ww ? await standInIds(c, ww).catch(() => []) : [];
    const p = await probe(c, web, "fetch", `owner-${n}`).catch((e) => ({ result: "error " + e.message }));
    const logLines = await evalIn(c, probePage.sessionId, "self.probeLog").catch(() => []);
    const fresh = logLines.slice(seen);
    seen = logLines.length;
    const step = { t: new Date().toISOString(), containsAll: perms.containsAll, containsPage: perms.containsPage, standInRules: ids.length, result: p.result, events: fresh };
    report.owner.steps.push(step);
    console.log(`${step.t} contains(all)=${step.containsAll} contains(page)=${step.containsPage} rules=${step.standInRules} request=${step.result}${fresh.length ? " events: " + fresh.join(" | ") : ""}`);
    for (let i = 0; i < 30 && !stop; i++) await sleep(100);
  }
  await probePage.close();
  await web.close();
  await c.close();
}

function writeReport() {
  report.ended = new Date().toISOString();
  report.serverHitsForRequestHost = hits.filter((h) => h.host === REQUEST_HOST).length;
  fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
  const lines = ["# Stand-in probe report", "", `Browser: ${report.env ? report.env.browser : "?"}. Request host: ${REQUEST_HOST} (whole-host block rule ${BLOCK_ID}).`, ""];
  for (const [name, s] of Object.entries(report.scenarios)) {
    lines.push(`## ${name}`, "", "| Probe | Result | Server hits | MIME | ACAO | Page saw |", "|---|---|---|---|---|---|");
    for (const p of s.probes || []) {
      const seen = p.page ? (p.page.url || p.page.responseURL || p.page.currentSrc || p.page.error || (p.page.loaded ? "loaded" : "")) : "";
      lines.push(`| ${p.host ? p.host + " " : ""}${p.tag.split("-").slice(-2).join("-")} | ${p.result} | ${p.serverHits} | ${p.mimeType || ""} | ${p.acao || ""} | ${String(seen).slice(0, 90)} |`);
    }
    for (const k of Object.keys(s)) if (!["probes", "variant"].includes(k)) lines.push("", `- ${k}: \`${JSON.stringify(s[k]).slice(0, 400)}\``);
    lines.push("");
  }
  if (report.owner) {
    lines.push("## owner", "", "| Time | contains(all) | contains(page) | Rules | Request | Events |", "|---|---|---|---|---|---|");
    for (const s of report.owner.steps) lines.push(`| ${s.t} | ${s.containsAll} | ${s.containsPage} | ${s.standInRules} | ${s.result} | ${s.events.join("; ")} |`);
  }
  if (report.errors.length) lines.push("", "## Errors", "", ...report.errors.map((e) => "- " + e));
  fs.writeFileSync(path.join(OUT, "report.md"), lines.join("\n") + "\n");
  console.log("Report: " + path.join(OUT, "report.md"));
}

try {
  if (OWNER) await owner(); else await main();
} catch (e) {
  report.errors.push("run stopped: " + (e && e.stack || e));
  failed = true;
} finally {
  writeReport();
  server.close();
  try { fs.rmSync(WORK, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* temp */ }
}
if (report.errors.length) console.error(report.errors.join("\n"));
process.exit(failed || report.errors.length ? 1 : 0);
