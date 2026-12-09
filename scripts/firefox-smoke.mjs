#!/usr/bin/env node
// Loads the Firefox build in a real Firefox and checks that it works.
// Optional, not in CI (the CI machine has no Firefox). No package to install:
// Node 22.4 or later (built-in WebSocket) and a Firefox 148 or later. Firefox
// gets system access (MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1), which lets WebDriver open add-on pages.
//
//   node scripts/build-firefox.mjs
//   FIREFOX_PATH=<firefox binary> node scripts/firefox-smoke.mjs [--dir dist/firefox] [--headful] [--idle]
//
// No internet is used: a new profile sends the test host names to a local
// server on this machine, and every other host (the list hosts, Firefox's own
// update and settings servers) to a local proxy that refuses it at once, so
// the first list refresh fails fast and the packed rules stay. (A refused
// https connection to port 443 of this machine took about 2 s on Windows, one
// list after the other; the busy refresh kept the background page from going
// idle.) The profile is deleted at the end.
//
// The script drives Firefox with WebDriver BiDi: it installs the build as a
// temporary add-on, opens a test page and an add-on page, and asks the
// background page for its status. Checks:
//   start        the background page is ready, the rule interface is in place,
//                every packed rule is applied, Firefox gives the add-on the
//                requests of all websites
//   block        an image from a packed ad host does not reach the server;
//                the page's own image does
//   threat       a navigation to a packed threat host does not reach the server
//   hide         a leftover ad box (#AD_300) is hidden by the content script
//   frame-hide   the same box in a frame of another site is hidden too: the
//                frame knows its top site (location.ancestorOrigins)
//   page-world   the Twitch page script runs in the page (its version marker)
//   allow-site   with "Allow this site" on the test site, the ad image loads
//   master       with the master switch off, the ad image loads; on: blocked
//   response     a YouTube player reply (local server, http://youtube.com
//                through a local proxy so the URL has no port, where no
//                YouTube page script runs) reaches the page without
//                "adPlacements", and the add-on counts the rewrite; with the
//                master switch off it is unchanged
//   scripts-off / scripts-balanced / scripts-strict
//                script control (firefox/src/scripts.js) on a test page with
//                its own script, a script of another site and an inline
//                script: off runs all three; balanced stops the other site's
//                script (it never reaches the server); strict stops all
//                three and shows the page's <noscript> content
//   --idle       with every test tab closed, the background page unloads when
//                idle, and the first request after that is still decided
//                (prints the rule load time)
// Prints one JSON object. Exit 0 when every check passed, 1 when one failed,
// 2 when the script could not run (no Firefox, no build).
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
const DIR = path.resolve(opt("--dir") || path.join(ROOT, "dist/firefox"));
const HEADFUL = args.includes("--headful");
const IDLE = args.includes("--idle");
const POPUPS = args.includes("--popups");
const UUID = "5a1f6f3e-7c1d-4b7e-9d55-0a6b6c2e1f00";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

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
    path.join(pf, "Firefox Developer Edition", "firefox.exe"),
    path.join(pf, "Firefox Nightly", "firefox.exe"),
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

// ---- the local server: every test host name ends here -----------------------
const seen = []; // { host, path }
const refused = []; // hosts of refused https connections (CONNECT)
function startServer(port, pageHost, adHost, known, frameHost, widgetHost) {
  const page = (n) => `<!doctype html><meta charset="utf-8"><title>smoke ${n}</title>
<div id="AD_300" style="width:30px;height:30px">box</div>
<img id="own" src="/own.png?n=${n}"><img id="ad" src="http://${adHost}:${port}/pixel.png?n=${n}">
<iframe id="fr" src="http://${frameHost}:${port}/frame?n=${n}" width="60" height="60"></iframe>
<script>
window.__r = { own: null, ad: null };
for (const id of ["own", "ad"]) {
  const el = document.getElementById(id);
  const set = (v) => { if (window.__r[id] === null) window.__r[id] = v; };
  if (el.complete) set(el.naturalWidth > 0 ? "load" : "error");
  el.addEventListener("load", () => set("load"));
  el.addEventListener("error", () => set("error"));
}
</script>`;
  const server = http.createServer((req, res) => {
    // youtube.com comes through the proxy of the PAC file below (a full URL
    // in the request line), so that its URLs have no port: the response rules
    // match "||youtube.com/youtubei/...", and a port would break that.
    if (/^https?:\/\//i.test(req.url)) { const u = new URL(req.url); req.url = u.pathname + u.search; }
    const host = String(req.headers.host || "").replace(/:\d+$/, "").toLowerCase();
    if (host === "127.0.0.1" && req.url === "/proxy.pac") {
      res.writeHead(200, { "Content-Type": "application/x-ns-proxy-autoconfig" });
      // Direct: this server and the test hosts (their URLs carry the port).
      // Through the proxy: youtube.com (no port) and every other host.
      const direct = JSON.stringify(["127.0.0.1", "localhost"].concat([...known].filter((h) => h !== "youtube.com")));
      res.end(`function FindProxyForURL(url, host) { return ${direct}.indexOf(host) >= 0 ? "DIRECT" : "PROXY 127.0.0.1:${port}"; }`);
      return;
    }
    seen.push({ host, path: req.url });
    if (!known.has(host)) { // a list host or a Firefox server over http: fails fast
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not here");
      return;
    }
    if (req.url.endsWith(".png") || req.url.includes(".png?")) {
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
      res.end(PNG);
      return;
    }
    const n = new URL(req.url, "http://x").searchParams.get("n") || "0";
    // One head per answer (a second writeHead throws in Node).
    const html = () => res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    if (req.url.startsWith("/youtubei/")) {
      res.writeHead(200, { "Content-Type": "application/json; charset=UTF-8", "Cache-Control": "no-store" });
      res.end('{"playabilityStatus":{"status":"OK"},"adPlacements":[{"x":1}],"adSlots":[{"y":2}],"videoDetails":{"videoId":"smoke"}}');
      return;
    }
    if (req.url.endsWith(".js") || req.url.includes(".js?")) {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      res.end(req.url.startsWith("/w.js") ? "window.__widget = 1;" : "window.__own = 1;");
      return;
    }
    if (req.url.startsWith("/scripts")) {
      html();
      res.end(`<!doctype html><meta charset="utf-8"><title>scripts ${n}</title>
<body><p>scripts</p>
<script src="/own.js?n=${n}"></script><script src="http://${widgetHost}:${port}/w.js?n=${n}"></script>
<script>window.__inline = 1;</script><noscript><p id="ns">no script</p></noscript>`);
      return;
    }
    if (req.url.startsWith("/landing")) {
      html();
      res.end(`<!doctype html><meta charset="utf-8"><title>landing ${host}</title><p>landing</p>`);
      return;
    }
    if (req.url.startsWith("/pop")) {
      // A page that opens another site the ways pop-up and pop-under scripts
      // do (m), in the top page (/pop) or in a frame of another site (/popframe).
      const q = new URL(req.url, "http://x").searchParams;
      const dest = JSON.stringify(`http://${q.get("d") || "plain.example"}:${port}/landing?n=${n}`);
      const mode = JSON.stringify(q.get("m") || "none");
      const inFrame = req.url.startsWith("/popframe");
      html();
      res.end(`<!doctype html><meta charset="utf-8"><title>pop ${n}</title>
<style>body{margin:0}#plain{width:320px;height:100px;background:#ddd}a,button{display:block;margin:6px 0;width:320px;height:24px}iframe{display:block;border:0}</style>
<div id="plain">plain content</div>
${inFrame ? "" : `<a id="lnk" href="/landing?n=${n}&own=1">a link of this site</a>
<button id="btn" type="button">a button</button>
<a id="blank" href=${dest} target="_blank">a link to another site, new tab</a>
<a id="other" href=${dest}>a link to another site</a>
<iframe id="sub" src="http://${frameHost}:${port}/popframe?m=${q.get("fm") || "none"}&d=${q.get("d") || "plain.example"}&n=${n}" width="320" height="100"></iframe>`}
<script>
const DEST = ${dest};
window.__pop = [];
const note = (how, w) => window.__pop.push({ how, opened: w === undefined ? null : !!w });
const openers = {
  open: () => note("open", window.open(DEST)),
  anchor: () => { const a = document.createElement("a"); a.href = DEST; a.target = "_blank"; document.body.appendChild(a); a.click(); a.remove(); note("anchor"); },
  frame: () => { const f = document.createElement("iframe"); f.style.display = "none"; document.body.appendChild(f); try { note("frame", f.contentWindow.open(DEST)); } catch (e) { note("frame-error " + e.name); } },
  form: () => { const fm = document.createElement("form"); fm.action = DEST; fm.target = "_blank"; fm.method = "get"; document.body.appendChild(fm); fm.submit(); fm.remove(); note("form"); },
  two: () => { note("open1", window.open(DEST)); note("open2", window.open(DEST + "&second=1")); },
};
if (openers[${mode}]) document.addEventListener("click", () => openers[${mode}](), true);
</script>`);
      return;
    }
    if (req.url.startsWith("/frame")) {
      html();
      res.end(`<!doctype html><meta charset="utf-8"><title>frame ${n}</title><div id="AD_300" style="width:30px;height:30px">box</div>`);
      return;
    }
    html();
    res.end(page(n));
  });
  // https through the proxy (a CONNECT): refused at once, never tunnelled.
  server.on("connect", (req, socket) => {
    refused.push(String(req.url).replace(/:443$/, ""));
    socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n");
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
const reached = (host, sincePos) => seen.slice(sincePos).some((r) => r.host === host);

// ---- WebDriver BiDi, the small part that the script needs ---------------------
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
  // Runs an expression in a tab and gives its JSON value back.
  async json(context, expression) {
    const r = await this.send("script.evaluate", { expression: `(async () => JSON.stringify(await (${expression})))()`, target: { context }, awaitPromise: true, resultOwnership: "none" });
    if (r.type !== "success") throw new Error("script failed: " + JSON.stringify(r.exceptionDetails && r.exceptionDetails.text));
    return r.result && r.result.type === "string" ? JSON.parse(r.result.value) : undefined;
  }
  async open(url) {
    const { context } = await this.send("browsingContext.create", { type: "tab" });
    if (url) await this.go(context, url);
    return context;
  }
  go(context, url) {
    return this.send("browsingContext.navigate", { context, url, wait: "complete" }, 45000);
  }
  // An add-on page (moz-extension:). Firefox 153 and later let WebDriver load
  // one only with system access (MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1, set at the start below), and
  // send no navigation events for it. Two ways, each written to `notes`:
  //  1. browsingContext.navigate without a wait, then the page is asked until
  //     it is loaded;
  //  2. with system access, Firefox's own window opens the page in a new tab
  //     (as the add-on manager does), found again with browsingContext.getTree.
  // The page URL comes from the add-on itself (WebExtensionPolicy), so a wrong
  // UUID shows in `notes` and does not leave a blank tab.
  async chromeEval(expression) {
    const tree = await this.send("browsingContext.getTree", { "moz:scope": "chrome" });
    const top = tree.contexts && tree.contexts[0];
    if (!top) throw new Error("no Firefox window in the chrome scope");
    const r = await this.send("script.evaluate", { expression, target: { context: top.context }, awaitPromise: true, resultOwnership: "none" });
    if (r.type !== "success") throw new Error("chrome script failed: " + JSON.stringify(r.exceptionDetails && r.exceptionDetails.text));
    return r.result && "value" in r.result ? r.result.value : null;
  }
  async pageLoaded(context, url, ms) {
    const end = Date.now() + ms;
    let last = "";
    while (Date.now() < end) {
      const r = await this.send("script.evaluate", { expression: "location.href + ' ' + document.readyState", target: { context }, awaitPromise: false, resultOwnership: "none" }).catch((e) => ({ error: e.message }));
      last = r && r.result ? r.result.value : (r && r.error) || "";
      if (typeof last === "string" && last.startsWith(url + " ") && last.endsWith(" complete")) return { ok: true, last };
      await sleep(250);
    }
    return { ok: false, last: String(last).slice(0, 200) };
  }
  async openExtensionPage(addonId, pagePath, notes) {
    let url = "moz-extension://" + UUID + "/" + pagePath;
    try {
      const real = await this.chromeEval(`(() => { const p = WebExtensionPolicy.getByID(${JSON.stringify(addonId)}); return p ? p.getURL(${JSON.stringify(pagePath)}) : "no policy"; })()`);
      notes.policyUrl = real;
      if (typeof real === "string" && real.startsWith("moz-extension://")) url = real;
    } catch (e) { notes.policyUrl = "error: " + e.message.slice(0, 200); }
    const { context } = await this.send("browsingContext.create", { type: "tab" });
    try {
      notes.navigate = await this.send("browsingContext.navigate", { context, url, wait: "none" }, 15000);
    } catch (e) { notes.navigate = "error: " + e.message.slice(0, 200); }
    const a = await this.pageLoaded(context, url, 8000);
    notes.navigateLoaded = a;
    if (a.ok) return context;
    await this.send("browsingContext.close", { context }).catch(() => null);
    try {
      notes.chromeTab = await this.chromeEval(`(() => { const w = Services.wm.getMostRecentWindow("navigator:browser"); const principal = Services.scriptSecurityManager.getSystemPrincipal(); const tab = w.gBrowser.addTab(${JSON.stringify(url)}, { triggeringPrincipal: principal }); w.gBrowser.selectedTab = tab; return "opened"; })()`);
    } catch (e) { notes.chromeTab = "error: " + e.message.slice(0, 200); }
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      const tree = await this.send("browsingContext.getTree", {}).catch(() => ({ contexts: [] }));
      const hit = (tree.contexts || []).find((c) => c.url === url);
      if (hit) {
        const b = await this.pageLoaded(hit.context, url, 10000);
        notes.chromeTabLoaded = b;
        if (b.ok) return hit.context;
      }
      await sleep(250);
    }
    throw new Error("add-on page did not load: " + url + " (" + JSON.stringify(notes).slice(0, 600) + ")");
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

// ---- the pop-up probe (--popups): what opens, and what the add-on sees ----------
// Diagnostics, not checks: each case loads a page that opens another site one
// way, clicks with a real (trusted) click where the case needs one, and writes
// down the new tabs, whether the destination was reached, and what the
// add-on's background could see of it (tabs.onCreated, the page requests).
async function popupProbe({ bidi, ext, port, pageHost, popHost, landHost, frameHost, visitN }) {
  const res = { popHost, landHost, cases: [] };
  const tops = async () => ((await bidi.send("browsingContext.getTree", { maxDepth: 0 })).contexts || []).map((c) => ({ context: c.context, url: c.url }));
  // What the background can see: a second, passive listener in the add-on page.
  await bidi.json(ext, `(() => { const log = window.__popLog = []; const t0 = Date.now();
    browser.tabs.onCreated.addListener((t) => log.push({ at: Date.now() - t0, ev: "created", id: t.id, opener: t.openerTabId === undefined ? null : t.openerTabId, url: t.url || null, active: t.active }));
    browser.tabs.onUpdated.addListener((id, c) => { if (c.url) log.push({ at: Date.now() - t0, ev: "url", id, url: c.url }); });
    browser.tabs.onRemoved.addListener((id) => log.push({ at: Date.now() - t0, ev: "removed", id }));
    browser.webRequest.onBeforeRequest.addListener((d) => { log.push({ at: Date.now() - t0, ev: "request", id: d.tabId, url: d.url, origin: d.originUrl || null, doc: d.documentUrl || null }); }, { urls: ["<all_urls>"], types: ["main_frame"] });
    browser.webRequest.onErrorOccurred.addListener((d) => { log.push({ at: Date.now() - t0, ev: "error", id: d.tabId, url: d.url, error: d.error }); }, { urls: ["<all_urls>"], types: ["main_frame"] });
    return true; })()`).catch((e) => { res.logError = String(e.message).slice(0, 200); });
  const takeLog = () => bidi.json(ext, `(() => { const l = window.__popLog || []; const out = l.slice(0, 40); l.length = 0; return out; })()`).catch((e) => "error: " + String(e.message).slice(0, 120));
  const clickAt = async (context, selector, button = 0) => {
    const r = await bidi.json(context, `(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }; })()`);
    await bidi.send("input.performActions", { context, actions: [{ type: "pointer", id: "mouse", parameters: { pointerType: "mouse" }, actions: [{ type: "pointerMove", x: r.x, y: r.y, origin: "viewport" }, { type: "pointerDown", button }, { type: "pause", duration: 40 }, { type: "pointerUp", button }] }] });
    await bidi.send("input.releaseActions", { context }).catch(() => null);
  };
  const guardState = (context) => bidi.json(context, `(() => { const f = document.createElement("iframe"); f.style.display = "none"; document.documentElement.appendChild(f); const fw = f.contentWindow; const r = { own: Object.prototype.hasOwnProperty.call(window, "open"), sameAsProto: window.open === Window.prototype.open, freshOwn: Object.prototype.hasOwnProperty.call(fw, "open"), freshSameAsProto: fw.open === fw.Window.prototype.open, activation: !!(navigator.userActivation && navigator.userActivation.isActive) }; f.remove(); return r; })()`).catch((e) => ({ error: String(e.message).slice(0, 160) }));
  // One case: page mode m (frame mode fm), destination host, what to click
  // (or an expression to run with no click), and its name.
  const run = async (name, { m = "none", fm = "none", dest, click = null, button = 0, evalIn = null, expr = null, waitMs = 1800 }) => {
    const c = { name, m, fm, dest, click, button };
    try {
      const before = new Set((await tops()).map((t) => t.context));
      const tab = await bidi.open();
      await takeLog();
      const at = seen.length;
      await bidi.go(tab, `http://${pageHost}:${port}/pop?m=${m}&fm=${fm}&d=${dest}&n=${visitN()}`);
      await sleep(1500); // the feature switches have reached the page guards by now
      c.guard = await guardState(tab);
      let target = tab;
      if (evalIn === "frame") {
        const tree = await bidi.send("browsingContext.getTree", { root: tab });
        const kid = ((tree.contexts[0] || {}).children || []).find((k) => String(k.url).includes("/popframe"));
        target = kid ? kid.context : null;
        if (target) c.frameGuard = await guardState(target);
      }
      if (expr && target) c.value = await bidi.json(target, expr).catch((e) => "error: " + String(e.message).slice(0, 160));
      if (click) await clickAt(tab, click, button).catch((e) => { c.clickError = String(e.message).slice(0, 160); });
      await sleep(waitMs);
      c.page = await bidi.json(tab, "window.__pop || null").catch(() => "gone");
      const after = await tops();
      c.newTabs = after.filter((t) => !before.has(t.context) && t.context !== tab).map((t) => t.url);
      c.destReached = reached(dest, at);
      c.log = await takeLog();
      for (const t of after) if (!before.has(t.context)) await bidi.send("browsingContext.close", { context: t.context }).catch(() => null);
    } catch (e) { c.error = String(e && e.message || e).slice(0, 300); }
    res.cases.push(c);
    return c;
  };
  const openExpr = (host) => `(() => { const w = window.open("http://${host}:${port}/landing?late=1"); return w ? "opened" : "null"; })()`;
  // Firefox's own pop-up blocker off for the cases with no click, so that only
  // the add-on's guard can stop them.
  const pref = (v) => bidi.chromeEval(`(() => { Services.prefs.setBoolPref("dom.disable_open_during_load", ${v}); return Services.prefs.getBoolPref("dom.disable_open_during_load"); })()`).catch((e) => "error: " + String(e.message).slice(0, 120));
  res.nativeBlockerOff = await pref(false);
  for (let i = 1; i <= 4; i++) await run("no-click other site, load " + i, { dest: popHost, expr: openExpr(popHost) });
  await run("no-click same site (control)", { dest: pageHost, expr: openExpr(pageHost) });
  await run("no-click other site, in a frame of another site", { dest: popHost, evalIn: "frame", expr: openExpr(popHost) });
  // Is it the private channel? A second handshake from a WebDriver sandbox (an
  // isolated world like a content script's) to a page guard that still listens.
  {
    const c = await run("no-click other site, then a handshake from a sandbox", { dest: popHost, expr: openExpr(popHost), waitMs: 300 });
    try {
      const tab = await bidi.open();
      await bidi.go(tab, `http://${pageHost}:${port}/pop?d=${popHost}&n=${visitN()}`);
      await sleep(1500);
      const first = await bidi.json(tab, `(() => { window.__hs = { got: 0, ports: null, msg: null }; window.addEventListener("gk-p1", (e) => { window.__hs.got++; try { window.__hs.ports = e.ports ? e.ports.length : -1; const p = e.ports && e.ports[0]; if (p) { p.onmessage = (m) => { try { window.__hs.msg = JSON.stringify(m.data); } catch (x) { window.__hs.msg = "error " + x.name; } }; } } catch (x) { window.__hs.ports = "error " + x.name + ": " + x.message; } }); return (${openExpr(popHost)}); })()`).catch((e) => "error: " + String(e.message).slice(0, 160));
      const sb = await bidi.send("script.evaluate", { expression: `(() => { try { const ch = new MessageChannel(); window.dispatchEvent(new MessageEvent("gk-p1", { ports: [ch.port2] })); ch.port1.postMessage({ f: { guardPopups: true, guardClipboard: true, fakeReplies: false } }); return "sent"; } catch (e) { return "error " + e.name + ": " + e.message; } })()`, target: { context: tab, sandbox: "adgecko-probe" }, awaitPromise: false, resultOwnership: "none" }).then((r) => (r.result ? r.result.value : JSON.stringify(r).slice(0, 200)), (e) => "error: " + String(e.message).slice(0, 160));
      await sleep(500);
      const second = await bidi.json(tab, `(() => ({ hs: window.__hs, open: (${openExpr(popHost)}) }))()`).catch((e) => "error: " + String(e.message).slice(0, 160));
      c.handshake = { before: first, sandbox: sb, after: second };
      for (const t of await tops()) if (/\/landing\?late=1/.test(t.url) || t.context === tab) await bidi.send("browsingContext.close", { context: t.context }).catch(() => null);
    } catch (e) { c.handshake = { error: String(e && e.message || e).slice(0, 300) }; }
  }
  res.nativeBlockerOn = await pref(true);
  // With clicks, Firefox's own blocker as the user has it.
  await run("click plain content, window.open", { m: "open", dest: popHost, click: "#plain" });
  await run("click a button, window.open", { m: "open", dest: popHost, click: "#btn" });
  await run("click a link of the site, window.open (pop-under on a link)", { m: "open", dest: popHost, click: "#lnk" });
  await run("click a button, two windows", { m: "two", dest: popHost, click: "#btn" });
  await run("click plain content, a made link with target=_blank", { m: "anchor", dest: popHost, click: "#plain" });
  await run("click plain content, open() of a new empty frame", { m: "frame", dest: popHost, click: "#plain" });
  await run("click plain content, a form with target=_blank", { m: "form", dest: popHost, click: "#plain" });
  await run("click plain content in a frame of another site, window.open", { fm: "open", dest: popHost, click: "#sub" });
  await run("click a real link to another site, new tab (control)", { dest: popHost, click: "#blank" });
  await run("middle-click a real link to another site (control)", { dest: popHost, click: "#other", button: 1 });
  if (landHost) {
    await run("list-blocked page: click a button, window.open", { m: "open", dest: landHost, click: "#btn" });
    await run("list-blocked page: click plain content, a made link", { m: "anchor", dest: landHost, click: "#plain" });
    await run("list-blocked page: click a real link, new tab", { dest: landHost, click: "#blank" });
    await run("list-blocked page: middle-click a real link", { dest: landHost, click: "#other", button: 1 });
    await run("list-blocked page: click plain content, open() of a new empty frame", { m: "frame", dest: landHost, click: "#plain" });
  }
  return res;
}

// ---- the run ------------------------------------------------------------------
const checks = [];
const check = (name, pass, detail) => { checks.push({ name, pass: !!pass, detail }); };

async function main() {
  if (typeof WebSocket !== "function") fail(2, "Node 22.4 or later is needed (no WebSocket in this Node " + process.version + ")");
  if (!fs.existsSync(path.join(DIR, "manifest.json"))) fail(2, "no build in " + DIR + ": run node scripts/build-firefox.mjs first");
  const firefox = findFirefox();
  if (!firefox) fail(2, "no Firefox found: set FIREFOX_PATH to the firefox binary");
  const manifest = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8"));
  const addonId = manifest.browser_specific_settings.gecko.id;
  // A ruleset file over the size limit of addons.mozilla.org is in parts (fx/rulesets.json).
  const rulesetFiles = JSON.parse(fs.readFileSync(path.join(DIR, "fx/rulesets.json"), "utf8"));
  const readRuleset = (id) => {
    const r = rulesetFiles.find((x) => x.id === id);
    return (r.parts || [r.path]).flatMap((p) => JSON.parse(fs.readFileSync(path.join(DIR, p), "utf8")));
  };
  const general = readRuleset("general");
  const threat = readRuleset("threat");
  // A packed whole-host block rule and a packed threat host, taken from the build.
  const adRule = general.find((r) => r.action.type === "block" && Object.keys(r.condition).length === 1 && r.condition.requestDomains);
  const adHost = adRule.condition.requestDomains.find((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !/^[0-9.]+$/.test(d));
  const threatHost = threat[0].condition.requestDomains.find((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !/^[0-9.]+$/.test(d));
  const pageHost = "smoke-page.example";
  const listHosts = (manifest.host_permissions || []).map((h) => { try { return new URL(h.replace("*", "x")).hostname; } catch { return ""; } }).filter(Boolean);
  const frameHost = "smoke-frame.example";
  const widgetHost = "smoke-widget.example";
  // A host that the packed general rules block as a page (a pop-up landing
  // host), and an ordinary other site, for the pop-up probe.
  const okHost = (d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d) && !/^[0-9.]+$/.test(d);
  const landRule = general.find((r) => r.action.type === "block" && r.condition && Array.isArray(r.condition.resourceTypes) && r.condition.resourceTypes.includes("main_frame") && Array.isArray(r.condition.requestDomains) && r.condition.requestDomains.some(okHost));
  const landHost = landRule ? landRule.condition.requestDomains.find(okHost) : null;
  const popHost = "smoke-pop.example";
  const testHosts = [pageHost, adHost, threatHost, frameHost, widgetHost, "youtube.com", "www.twitch.tv", "plain.example", popHost].concat(landHost ? [landHost] : []);
  const localDomains = testHosts.concat(listHosts);

  const port = await freePort();
  const bidiPort = await freePort();
  const server = await startServer(port, pageHost, adHost, new Set(testHosts), frameHost, widgetHost);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-fx-smoke-"));
  const prefs = {
    "extensions.webextensions.uuids": JSON.stringify({ [addonId]: UUID }),
    "network.dns.localDomains": localDomains.join(","),
    "network.dns.disableIPv6": true,
    "network.proxy.type": 2,
    "network.proxy.autoconfig_url": `http://127.0.0.1:${port}/proxy.pac`,
    // Firefox's own requests (system principal) go direct when the proxy
    // fails (bug 1720221); without this they reached Mozilla's servers.
    "network.proxy.failover_direct": false,
    "dom.security.https_first": false,
    "dom.security.https_only_mode": false,
    // youtube.com is on Firefox's built-in HSTS list: without this the test
    // reply of http://youtube.com goes to https and meets the plain local server.
    "network.stricttransportsecurity.preloadlist": false,
    "browser.shell.checkDefaultBrowser": false,
    "browser.aboutwelcome.enabled": false,
    "browser.startup.homepage_override.mstone": "ignore",
    "datareporting.policy.dataSubmissionEnabled": false,
    "toolkit.telemetry.reportingpolicy.firstRun": false,
    "app.update.disabledForTesting": true,
    "extensions.update.enabled": false,
    "extensions.getAddons.cache.enabled": false,
    "network.captive-portal-service.enabled": false,
    "network.connectivity-service.enabled": false,
    "browser.safebrowsing.malware.enabled": false,
    "browser.safebrowsing.phishing.enabled": false,
    "browser.safebrowsing.downloads.enabled": false,
    "privacy.trackingprotection.enabled": false,
    "privacy.trackingprotection.pbmode.enabled": false,
    "extensions.background.idle.timeout": IDLE ? 4000 : 30000,
  };
  fs.writeFileSync(path.join(profile, "user.js"), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join("\n") + "\n");
  // System access: since Firefox 153 WebDriver may open add-on pages
  // (moz-extension:) only with it. Firefox 161 takes it from the environment
  // variable (the command-line flag alone was not enough on the owner's PC);
  // both are set, for this Firefox only. The profile is new and deleted at the end.
  const ffArgs = ["--no-remote", "--profile", profile, "--remote-debugging-port", String(bidiPort), "--remote-allow-system-access"].concat(HEADFUL ? [] : ["--headless"]);
  const child = spawn(firefox, ffArgs, { stdio: ["ignore", "ignore", "pipe"], env: Object.assign({}, process.env, { MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" }) });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-20000); });
  const out = { ok: false, firefox: null, addon: manifest.version, adHost, threatHost, checks, status: null, extPage: {} };
  let bidi = null;
  try {
    bidi = await connect(bidiPort, child);
    const session = await bidi.send("session.new", { capabilities: {} });
    out.firefox = session.capabilities && session.capabilities.browserVersion;
    out.install = await bidi.send("webExtension.install", { extensionData: { type: "path", path: DIR } });
    const ext = await bidi.openExtensionPage(addonId, "src/settings.html", out.extPage);
    const status = () => bidi.json(ext, `browser.runtime.sendMessage({ source: "adgecko-fx", type: "status" })`);
    let s = null;
    for (let i = 0; i < 40 && !(s && s.ready); i++) { await sleep(500); s = await status().catch(() => null); }
    out.status = s;
    out.permissions = await bidi.json(ext, "browser.permissions.getAll()").catch((e) => String(e.message));
    const rulesTotal = general.length + threat.length + readRuleset("ubo-youtube").length;
    // hostAccess is undefined in a build older than the permission check.
    check("start", s && s.ready && s.facade && !s.error && s.hostAccess !== false && s.rules.skipped === 0 && s.rules.applied >= rulesTotal, s ? { ready: s.ready, facade: s.facade, hostAccess: s.hostAccess, error: s.error, applied: s.rules.applied, want: rulesTotal, loadMs: s.loadMs } : "no status answer");

    // The worker settles (first-install work) before the request checks.
    await sleep(3000);
    let n = 0;
    let tab = await bidi.open();
    const visit = async () => {
      const pos = seen.length;
      n++;
      await bidi.go(tab, `http://${pageHost}:${port}/?n=${n}`);
      let r = null;
      for (let i = 0; i < 20; i++) { r = await bidi.json(tab, "window.__r"); if (r && r.own !== null && r.ad !== null) break; await sleep(250); }
      return { r, adReached: reached(adHost, pos), ownReached: reached(pageHost, pos) };
    };

    let v = await visit();
    check("block", v.ownReached && v.r && v.r.own === "load" && !v.adReached && v.r.ad === "error", v);

    const hidden = await bidi.json(tab, `getComputedStyle(document.getElementById("AD_300")).display`);
    check("hide", hidden === "none", { display: hidden });

    // The frame of another site: its content script learns the top site from
    // location.ancestorOrigins and then uses the generic frame sheet.
    const tree = await bidi.send("browsingContext.getTree", { root: tab });
    const kids = (tree.contexts && tree.contexts[0] && tree.contexts[0].children) || [];
    const fr = kids.find((c) => String(c.url).includes(frameHost));
    let f = null;
    for (let i = 0; fr && i < 20; i++) {
      f = await bidi.json(fr.context, `({ ao: Array.from(location.ancestorOrigins || []), display: getComputedStyle(document.getElementById("AD_300")).display })`).catch((e) => ({ error: String(e.message).slice(0, 120) }));
      if (f && f.display === "none") break;
      await sleep(250);
    }
    const wantTop = `http://${pageHost}:${port}`;
    check("frame-hide", !!(f && f.display === "none" && f.ao && f.ao[0] === wantTop), fr ? f : { error: "no child frame of " + frameHost, children: kids.map((c) => c.url) });

    let pos = seen.length;
    const nav = await bidi.open();
    const navResult = await bidi.go(nav, `http://${threatHost}:${port}/`).then(() => "loaded", (e) => "stopped: " + e.message.slice(0, 80));
    check("threat", !reached(threatHost, pos), { navigation: navResult });
    pos = seen.length;
    await bidi.go(nav, `http://plain.example:${port}/`).catch(() => {});
    check("navigation", reached("plain.example", pos), "an ordinary navigation must reach the server");

    await bidi.go(nav, `http://www.twitch.tv:${port}/`).catch(() => {});
    const marker = await bidi.json(nav, "typeof window.twitchAdSolutionsVersion").catch((e) => String(e.message));
    check("page-world", marker === "number", { marker });

    const setLocal = (items) => bidi.json(ext, `browser.storage.local.set(${JSON.stringify(items)}).then(() => true)`);
    const getLocal = (keys) => bidi.json(ext, `browser.storage.local.get(${JSON.stringify(keys)})`);
    const before = await getLocal(["settings", "siteOverrides"]);
    await setLocal({ siteOverrides: { [pageHost]: { enabled: false } } });
    await sleep(2000);
    v = await visit();
    check("allow-site", v.adReached && v.r && v.r.ad === "load", v);
    await setLocal({ siteOverrides: before.siteOverrides || {} });
    await sleep(2000);
    v = await visit();
    check("allow-site-off", !v.adReached, v);

    // The response rewrite (firefox/src/responses.js): a page on youtube.com
    // (no YouTube content script matches that host) fetches a player reply.
    const yt = await bidi.open("http://youtube.com/");
    const playerFetch = `fetch("/youtubei/v1/get_watch?prettyPrint=false", { method: "POST", body: "{}" }).then((r) => r.text())`;
    const rewritten = await bidi.json(yt, playerFetch).catch((e) => "error: " + e.message.slice(0, 100));
    const rs = (await status().catch(() => null) || {}).responses;
    check("response", typeof rewritten === "string" && !rewritten.includes('"adPlacements"') && !rewritten.includes('"adSlots"') && rewritten.includes('"videoId":"smoke"') && rs && rs.rewritten > 0, { body: String(rewritten).slice(0, 160), responses: rs });

    // Script control: off (the default), balanced, strict.
    const scriptVisit = async () => {
      const at = seen.length;
      n++;
      await bidi.go(tab, `http://${pageHost}:${port}/scripts?n=${n}`);
      let r = null;
      for (let i = 0; i < 12; i++) {
        r = await bidi.json(tab, `({ own: window.__own === 1, widget: window.__widget === 1, inline: window.__inline === 1, noscript: !!document.querySelector("[data-adgecko-noscript] #ns") })`).catch((e) => ({ error: String(e.message).slice(0, 120) }));
        if (r && (r.inline || r.noscript)) break;
        await sleep(250);
      }
      return Object.assign({ widgetReached: reached(widgetHost, at), ownReached: reached(pageHost, at) }, r);
    };
    let sv = await scriptVisit();
    check("scripts-off", sv.own && sv.widget && sv.inline && !sv.noscript, sv);
    await setLocal({ fxScripts: { v: 1, mode: "balanced" } });
    await sleep(1500);
    sv = await scriptVisit();
    check("scripts-balanced", sv.own && !sv.widget && !sv.widgetReached && sv.inline, sv);
    await setLocal({ fxScripts: { v: 1, mode: "strict" } });
    await sleep(1500);
    sv = await scriptVisit();
    check("scripts-strict", !sv.own && !sv.widget && !sv.widgetReached && !sv.inline && sv.noscript, Object.assign(sv, { scripts: (await status().catch(() => null) || {}).scripts }));
    await setLocal({ fxScripts: { v: 1, mode: "off" } });
    await sleep(1000);

    const settings = before.settings || { v: 1, enabled: true, features: {} };
    await setLocal({ settings: Object.assign({}, settings, { enabled: false }) });
    await sleep(2500);
    v = await visit();
    check("master-off", v.adReached && v.r && v.r.ad === "load", v);
    const plain = await bidi.json(yt, playerFetch).catch((e) => "error: " + e.message.slice(0, 100));
    check("response-off", typeof plain === "string" && plain.includes('"adPlacements"'), { body: String(plain).slice(0, 160) });
    await setLocal({ settings: Object.assign({}, settings, { enabled: true }) });
    await sleep(2500);
    v = await visit();
    check("master-on", !v.adReached, v);

    if (POPUPS) out.popups = await popupProbe({ bidi, ext, port, pageHost, popHost, landHost, frameHost, visitN: () => ++n });

    if (IDLE) {
      // Every tab of the test is closed (their pages have the add-on's content
      // scripts), only a new blank tab stays: nothing of the add-on is in use.
      const before = await status().catch(() => null);
      const blank = await bidi.open();
      const tree = await bidi.send("browsingContext.getTree", {}).catch(() => ({ contexts: [] }));
      for (const c of tree.contexts || []) if (c.context !== blank) await bidi.send("browsingContext.close", { context: c.context }).catch(() => null);
      out.idleBefore = before && { upMs: before.upMs, seen: before.seen };
      // What Firefox itself says about the background page while the test
      // waits: its state each second, and the events of its idle timer (a
      // reset of the timer names its reason). Diagnostics only: names of
      // Firefox internals that may change; an error here fails no check.
      const ID = JSON.stringify(addonId);
      out.idleWatch = { start: await bidi.chromeEval(`(() => {
        const p = WebExtensionPolicy.getByID(${ID}); const ext = p && p.extension;
        if (!ext) return "no extension object";
        const log = globalThis.__adgeckoIdleLog = []; const t0 = Date.now();
        for (const name of ["background-script-reset-idle", "background-script-suspend", "background-script-suspend-canceled", "background-script-suspend-ignored", "shutdown-background-script", "background-script-started"]) {
          ext.on(name, (n, d) => { log.push({ at: Date.now() - t0, name: n, reason: d && d.reason || null, keys: d && typeof d === "object" ? Object.keys(d).join(",") : null }); });
        }
        // Every HTTP request Firefox makes while the test waits, with who made it.
        const reqs = globalThis.__adgeckoReqLog = [];
        const obs = globalThis.__adgeckoReqObs = { observe(subject) {
          try {
            const ch = subject.QueryInterface(Ci.nsIHttpChannel); const li = ch.loadInfo;
            reqs.push({ at: Date.now() - t0, url: ch.URI.spec.slice(0, 160), type: li ? li.externalContentPolicyType : null, by: li && li.loadingPrincipal ? String(li.loadingPrincipal.origin).slice(0, 100) : null, trigger: li && li.triggeringPrincipal ? String(li.triggeringPrincipal.origin).slice(0, 100) : null });
          } catch (e) { reqs.push({ at: Date.now() - t0, error: String(e).slice(0, 100) }); }
        } };
        Services.obs.addObserver(obs, "http-on-modify-request");
        return { state: ext.backgroundState, timeoutPref: Services.prefs.getIntPref("extensions.background.idle.timeout", -1), temporary: !!(ext.addonData && ext.addonData.temporarilyInstalled) };
      })()`).catch((e) => "error: " + e.message.slice(0, 200)), states: [] };
      const seenAtWait = seen.length;
      const refusedAtWait = refused.length;
      const waitMs = 12000;
      for (let i = 0; i < waitMs / 1000; i++) {
        await sleep(1000);
        out.idleWatch.states.push(await bidi.chromeEval(`(() => { const p = WebExtensionPolicy.getByID(${ID}); return p && p.extension ? String(p.extension.backgroundState) : "none"; })()`).catch((e) => "error: " + e.message.slice(0, 80)));
      }
      out.idleWatch.events = await bidi.chromeEval(`JSON.stringify((globalThis.__adgeckoIdleLog || []).slice(0, 60))`).then((t) => JSON.parse(t)).catch((e) => "error: " + e.message.slice(0, 200));
      out.idleWatch.requests = await bidi.chromeEval(`(() => { try { Services.obs.removeObserver(globalThis.__adgeckoReqObs, "http-on-modify-request"); } catch (e) {} return JSON.stringify((globalThis.__adgeckoReqLog || []).slice(0, 60)); })()`).then((t) => JSON.parse(t)).catch((e) => "error: " + e.message.slice(0, 200));
      out.idleWatch.server = seen.slice(seenAtWait).slice(0, 40);
      out.idleWatch.refused = refused.slice(refusedAtWait).slice(0, 40);
      const t0 = Date.now();
      tab = blank;
      v = await visit();
      const firstMs = Date.now() - t0;
      const ext2 = await bidi.openExtensionPage(addonId, "src/settings.html", out.extPage);
      const s2 = await bidi.json(ext2, `browser.runtime.sendMessage({ source: "adgecko-fx", type: "status" })`);
      check("idle", s2 && s2.upMs < waitMs + firstMs && !v.adReached, { restarted: !!(s2 && s2.upMs < waitMs + firstMs), upMs: s2 && s2.upMs, seenAfter: s2 && s2.seen, loadMs: s2 && s2.loadMs, pageLoadMs: firstMs, adReached: v.adReached });
      out.status = s2;
    } else {
      out.status = await status().catch(() => out.status);
    }
    out.ok = checks.every((c) => c.pass);
    out.refusedHosts = [...new Set(refused)].slice(0, 40);
  } catch (e) {
    out.error = String(e && e.message || e);
    out.stderr = stderr.slice(-1500);
  } finally {
    try { if (bidi) await bidi.send("browser.close", {}, 5000); } catch { /* already gone */ }
    await sleep(500);
    try { child.kill(); } catch { /* gone */ }
    server.close();
    await sleep(800);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { /* the profile stays in the temp folder */ }
  }
  // Firefox's own warnings (a script stopped by a timeout, for example) are
  // useful also when every check passed.
  out.firefoxWarnings = stderr.split(/\r?\n/).filter((l) => /JavaScript (warning|error)|terminated by timeout|^\S+@/.test(l)).slice(-20);
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.ok ? 0 : out.error ? 2 : 1);
}

main().catch((e) => fail(2, String(e && e.stack || e)));
