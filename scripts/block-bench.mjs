// Measures what gets through on ordinary sites. Maintainer tool, not in CI and
// not in the package.
//
//   node scripts/block-bench.mjs load   --chrome <Chrome for Testing> --out DIR --name base
//        [--ext DIR] [--pages FILE] [--selectors FILE] [--only id,id] [--jobs 3] [--shots] [--allow host,host]
//   node scripts/block-bench.mjs replay --chrome <Chrome for Testing> --ext DIR
//        --record FILE --out FILE [--packed]
//
// load:   opens each page of block-bench-sites.json (home page and one inner
//         page) in a headless browser with a throwaway profile and writes
//         <out>/<name>.jsonl, one line for each page: every request (address,
//         type, page that made it, blocked or not), visible ad boxes, signs of
//         breakage and load times. A run without --ext is the recording: it
//         picks the inner pages and writes <out>/pages.json, which later runs
//         take with --pages, so that every run opens the same addresses.
// replay: gives the requests of a recording to the browser's own rule engine
//         (declarativeNetRequest.testMatchOutcome) in the worker of an unpacked
//         extension, and writes the answer for each request. The same requests
//         for each extension, so the comparison does not depend on which ads a
//         site served. No request of the recording is sent. --packed: no
//         network, the rules of the package only.
//
// The recording has full request addresses (they can hold visitor ids of the
// throwaway profile): keep it outside the repository.
// Only the sites of the list are opened. No sign-in, no consent click.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome } from "./lib/chrome-shot.mjs";
import { startGuard, waitForMemory, tabs, freeGB, PAUSE_FREE_GB } from "./lib/bench-guard.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODE = process.argv[2];
const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const flag = (n) => process.argv.includes(n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = arg("--chrome") || process.env.CHROME_PATH || "";
const LOAD_MS = 30000;
const SETTLE_MS = 9000;

const TYPE = { Document: "sub_frame", Stylesheet: "stylesheet", Image: "image", Media: "media", Font: "font", Script: "script", XHR: "xmlhttprequest", Fetch: "xmlhttprequest", EventSource: "xmlhttprequest", Ping: "ping", CSPViolationReport: "csp_report", TextTrack: "media", Manifest: "other", Other: "other", Prefetch: "other" };

const limited = (send, ms = 20000) => (m, p = {}, s) => {
  let t;
  return Promise.race([send(m, p, s), new Promise((_, rej) => { t = setTimeout(() => rej(new Error("timeout " + m)), ms); })]).finally(() => clearTimeout(t));
};

async function start(ext, extra = []) {
  // The normal user agent of this browser, without the headless name.
  const probe = await openChrome(CHROME, [], { profilePrefix: "adgecko-bench-" });
  const v = await probe.send("Browser.getVersion");
  await probe.closeClean();
  const args = ["--user-agent=" + v.userAgent.replace(/HeadlessChrome/g, "Chrome"), "--disable-blink-features=AutomationControlled", "--mute-audio", ...extra];
  if (ext) args.push("--disable-extensions-except=" + ext, "--load-extension=" + ext);
  const b = await openChrome(CHROME, args, { profilePrefix: "adgecko-bench-" });
  b.product = v.product;
  b.cmd = limited(b.send);
  return b;
}

// Chrome's own component extensions ("Gemini in Chrome", "Contextual Tasks").
const BUILT_IN = /admccjkmockfdflocgggjfgdacdodkdf|glbjnfimcajjenihimblfaponejbkoph/;
async function worker(b, tries = 100) {
  for (let i = 0; i < tries; i++) {
    const { targetInfos } = await b.cmd("Target.getTargets");
    const t = targetInfos.find((x) => x.type === "service_worker" && x.url.startsWith("chrome-extension://") && !BUILT_IN.test(x.url));
    if (t) return (await b.cmd("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
    await sleep(150);
  }
  throw new Error("no extension worker");
}
async function swEval(b, expression, ms = 60000) {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const s = await worker(b);
      const r = await limited(b.send, ms)("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, s);
      if (r.exceptionDetails) throw new Error("worker: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    } catch (e) { last = e; if (process.env.BENCH_DEBUG) console.log(String(e.message).slice(0, 200)); await sleep(700); }
  }
  throw last;
}
const STATE = `(async()=>{const s=chrome.storage&&await chrome.storage.local.get('generalListStatus');const d=chrome.declarativeNetRequest;return {dyn:(await d.getDynamicRules()).length,ses:(await d.getSessionRules()).length,on:await d.getEnabledRulesets(),free:await d.getAvailableStaticRuleCount(),status:(s&&s.generalListStatus)||'',name:chrome.runtime.getManifest().name}})()`;
// Waits until the rule count of the extension is at rest.
async function settled(b, live) {
  // An evaluation in a worker that is still installing may never answer.
  await sleep(4000);
  let prev = null; let same = 0; let st;
  for (let i = 0; i < 60; i++) {
    st = await swEval(b, STATE, 8000);
    const adgecko = st.name === "Adgecko";
    const ready = !adgecko || (st.status && (!live || st.dyn > 100));
    if (process.env.BENCH_DEBUG) console.log(JSON.stringify(st).slice(0, 300));
    const key = st.dyn + "|" + st.ses + "|" + st.on.length + "|" + st.status;
    same = ready && key === prev ? same + 1 : 0;
    prev = key;
    if (same >= 3) return st;
    await sleep(2000);
  }
  throw new Error("rules did not come to rest: " + JSON.stringify(st));
}

// ---------- load ----------
// Runs in the page (top frame). selectors: ad-box selectors for this host.
const PAGE_STATE = (selectors) => `(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 40 || r.height < 30) return 0; if (!e.checkVisibility || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return 0; return Math.round(r.width * r.height); };
  const hits = new Map(); const bad = [];
  for (const s of ${JSON.stringify(selectors)}) { let l; try { l = document.querySelectorAll(s); } catch { continue; } if (l.length > 400) { bad.push(s); continue; } for (const e of l) if (e !== document.body && e !== document.documentElement && vis(e) && !hits.has(e)) hits.set(e, s); }
  const outer = [...hits.keys()].filter((e) => { for (let p = e.parentElement; p; p = p.parentElement) if (hits.has(p)) return false; return true; });
  const what = (e) => { const f = e.matches('iframe') ? e : e.querySelector('iframe'); const m = [...e.querySelectorAll('img,video,iframe')].filter(vis).length + (e.matches('img,video,iframe') ? 1 : 0); return { s: hits.get(e).slice(0, 120), a: vis(e), media: m, text: (e.innerText || '').trim().slice(0, 60), frame: f ? String(f.src || '').slice(0, 120) : '' }; };
  const boxes = outer.map(what);
  const adFrames = [...document.querySelectorAll('iframe')].filter((f) => vis(f) && /^(google_ads_iframe|aswift_|ad_iframe)/.test(f.id || f.name || '')).length;
  const LABEL = /^(advertisement|advertising|ad|ads|sponsored|publicit[ée]|anzeige|werbung|publicidad|pubblicit[àa]|publicidade|reklama|reklam|advertisement - scroll to continue|continue reading below|story continues below advertisement|pr|広告)$/i;
  let labels = 0; const w = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT); let n; let c = 0;
  while ((n = w.nextNode()) && c++ < 60000) { const t = n.nodeValue.trim(); if (t.length < 60 && t.length > 1 && LABEL.test(t)) { const p = n.parentElement; const r = p && p.getBoundingClientRect(); if (r && r.width > 0 && r.height > 0 && p.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) labels++; } }
  const b = document.body; const cs = b && getComputedStyle(b); const hs = getComputedStyle(document.documentElement);
  const nav = performance.getEntriesByType('navigation')[0] || {};
  const fcp = performance.getEntriesByName('first-contentful-paint')[0];
  return { url: location.href, title: document.title.slice(0, 120), boxes, adFrames, labels, bad: bad.length,
    text: (b && b.innerText || '').length, links: document.links.length, imgs: [...document.images].filter((i) => i.naturalWidth > 1 && vis(i)).length, videos: document.querySelectorAll('video').length, height: document.documentElement.scrollHeight,
    locked: !!cs && (cs.overflowY === 'hidden' || hs.overflowY === 'hidden'), dcl: Math.round(nav.domContentLoadedEventEnd || 0), load: Math.round(nav.loadEventEnd || 0), fcp: fcp ? Math.round(fcp.startTime) : 0 };
})()`;
const INNER = `(() => { const here = location.pathname; const out = new Map(); for (const a of document.links) { if (a.origin !== location.origin || a.pathname === here) continue; const p = a.pathname; if (/(login|signin|sign-in|account|subscribe|privacy|terms|newsletter|cart|help|about|contact|video|live)/i.test(p)) continue; const r = a.getBoundingClientRect(); if (!r.width || !r.height) continue; const words = (p.match(/[a-z0-9]+-[a-z0-9-]+/gi) || []).join('').length; const score = Math.min(words, 90) + Math.min(p.split('/').length, 6) * 3; out.set(a.origin + p, score); } return [...out].sort((x, y) => y[1] - x[1]).slice(0, 1).map((x) => x[0])[0] || null; })()`;

async function loadPage(b, url, selectorsFor, shotFile, wantInner) {
  const { targetId } = await b.cmd("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await b.cmd("Target.attachToTarget", { targetId, flatten: true });
  const mine = new Set([sessionId]);
  const frames = new Map(); // frameId -> { parent, url }
  const reqs = new Map();
  const errors = [];
  let mainFrame = null; let loaded = false;
  const docOf = (fid) => { let f = fid; for (let i = 0; i < 20 && f; i++) { const x = frames.get(f); if (x && /^https?:/.test(x.url || "")) return x.url; f = x && x.parent; } return url; };
  const chain = (fid) => { const out = []; let f = fid; for (let i = 0; i < 20 && f; i++) { const x = frames.get(f); if (!x) break; if (/^https?:/.test(x.url || "")) out.unshift(new URL(x.url).hostname); f = x.parent; } return out; };
  const enable = async (s) => {
    await b.cmd("Network.enable", { maxPostDataSize: 0 }, s).catch(() => {});
    await b.cmd("Page.enable", {}, s).catch(() => {});
    await b.cmd("Runtime.enable", {}, s).catch(() => {});
    await b.cmd("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, s).catch(() => {});
    await b.cmd("Runtime.runIfWaitingForDebugger", {}, s).catch(() => {});
  };
  const off = b.on((m) => {
    if (!mine.has(m.sessionId)) return;
    const p = m.params;
    if (m.method === "Target.attachedToTarget") { mine.add(p.sessionId); enable(p.sessionId); }
    else if (m.method === "Page.frameAttached") frames.set(p.frameId, { parent: p.parentFrameId, url: frames.get(p.frameId)?.url || "" });
    else if (m.method === "Page.frameNavigated") frames.set(p.frame.id, { parent: p.frame.parentId || frames.get(p.frame.id)?.parent || null, url: p.frame.url });
    else if (m.method === "Page.loadEventFired" && m.sessionId === sessionId) loaded = true;
    else if (m.method === "Network.requestWillBeSent") {
      if (!/^(https?|wss?):/.test(p.request.url)) return;
      const nav = p.type === "Document";
      const top = nav && (p.frameId === mainFrame);
      const parent = nav && !top ? frames.get(p.frameId)?.parent : p.frameId;
      const init = top ? null : (nav ? docOf(parent) : (/^https?:/.test(p.documentURL || "") ? p.documentURL : docOf(p.frameId)));
      const id = p.requestId + ":" + p.request.url;
      if (reqs.has(id)) return;
      reqs.set(id, { url: p.request.url, type: top ? "main_frame" : TYPE[p.type] || "other", method: p.request.method.toLowerCase(), initiator: init ? new URL(init).origin : null, frames: chain(parent), rid: p.requestId, blocked: false, bytes: 0 });
    } else if (m.method === "Network.webSocketCreated") reqs.set("ws" + p.requestId, { url: p.url, type: "websocket", method: "get", initiator: new URL(docOf(mainFrame)).origin, frames: chain(mainFrame), rid: p.requestId, blocked: false, unknown: true, bytes: 0 }); // DevTools does not say that an extension blocked a web socket
    else if (m.method === "Network.loadingFailed") { if (/BLOCKED_BY_CLIENT/.test(p.errorText || "")) for (const r of reqs.values()) if (r.rid === p.requestId) r.last = r; const l = [...reqs.values()].filter((r) => r.rid === p.requestId).pop(); if (l) { delete l.last; l.blocked = /BLOCKED_BY_CLIENT/.test(p.errorText || ""); l.failed = p.errorText; } }
    else if (m.method === "Network.loadingFinished") { const l = [...reqs.values()].filter((r) => r.rid === p.requestId).pop(); if (l) l.bytes = p.encodedDataLength; }
    else if (m.method === "Runtime.exceptionThrown" && m.sessionId === sessionId) errors.push(String(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || "").slice(0, 160));
  });
  const out = { url, ok: false };
  try {
    await enable(sessionId);
    const { frameTree } = await b.cmd("Page.getFrameTree", {}, sessionId);
    mainFrame = frameTree.frame.id;
    frames.set(mainFrame, { parent: null, url });
    await b.cmd("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
    await b.cmd("Emulation.setFocusEmulationEnabled", { enabled: true }, sessionId).catch(() => {});
    const t0 = Date.now();
    const nav = await limited(b.send, LOAD_MS)("Page.navigate", { url }, sessionId).catch((e) => ({ errorText: e.message }));
    if (nav.errorText) out.navError = nav.errorText;
    while (!loaded && Date.now() - t0 < LOAD_MS) await sleep(200);
    out.loadedMs = Date.now() - t0;
    // Scroll through the page so that lazy ad slots load, then rest.
    for (const y of [700, 1500, 2400, 3400, 0]) { await b.cmd("Runtime.evaluate", { expression: `window.scrollTo(0, ${y})` }, sessionId).catch(() => {}); await sleep(SETTLE_MS / 5); }
    const sel = selectorsFor(new URL(url).hostname);
    const r = await limited(b.send, 45000)("Runtime.evaluate", { expression: PAGE_STATE(sel), returnByValue: true }, sessionId);
    if (r.exceptionDetails) out.stateError = String(r.exceptionDetails.exception?.description || r.exceptionDetails.text).slice(0, 300);
    else Object.assign(out, r.result.value, { ok: true });
    if (wantInner) { const i = await b.cmd("Runtime.evaluate", { expression: INNER, returnByValue: true }, sessionId).catch(() => null); out.inner = i?.result?.value || null; }
    if (shotFile) { const s = await b.cmd("Page.captureScreenshot", { format: "jpeg", quality: 45, captureBeyondViewport: false }, sessionId).catch(() => null); if (s) fs.writeFileSync(shotFile, Buffer.from(s.data, "base64")); }
  } catch (e) { out.error = String(e.message || e); }
  off();
  await b.cmd("Target.closeTarget", { targetId }).catch(() => {});
  out.requested = url;
  out.errors = errors.length;
  out.errorSample = errors.slice(0, 5);
  out.requests = [...reqs.values()].map(({ rid, last, ...r }) => r);
  return out;
}

async function runLoad() {
  const out = arg("--out"); const name = arg("--name", "base"); const ext = arg("--ext");
  fs.mkdirSync(out, { recursive: true });
  const { sites } = JSON.parse(fs.readFileSync(path.join(HERE, "block-bench-sites.json"), "utf8"));
  const only = arg("--only"); const pagesFile = arg("--pages"); const jobs = tabs(arg("--jobs", "3"));
  let pages = pagesFile ? JSON.parse(fs.readFileSync(pagesFile, "utf8")) : sites.map((s) => ({ id: s.id, kind: "home", url: s.url, group: s.group }));
  if (only) pages = pages.filter((p) => only.split(",").includes(p.id));
  const selFile = arg("--selectors"); const selData = selFile ? JSON.parse(fs.readFileSync(selFile, "utf8")) : { generic: [], hosts: {} };
  const selectorsFor = (h) => { const l = selData.generic.slice(); for (let d = h; d.includes("."); d = d.slice(d.indexOf(".") + 1)) l.push(...(selData.hosts[d] || [])); return l; };
  const b = await start(ext ? path.resolve(ext) : null);
  try {
    let state = null;
    if (ext) { state = await settled(b, true); if (state.name !== "Adgecko") await sleep(8000); }
    // --allow: extra allowed hosts in this throwaway browser only, to find which block causes a fault.
    const allow = arg("--allow");
    if (ext && allow) await swEval(b, `chrome.declarativeNetRequest.updateSessionRules({addRules:[{id:990001,priority:1000000,action:{type:"allow"},condition:{requestDomains:${JSON.stringify(allow.split(","))}}}]}).then(()=>1)`);
    console.log(b.product, state ? JSON.stringify(state).slice(0, 400) : "no extension");
    const file = path.join(out, name + ".jsonl");
    const fd = fs.openSync(file, "w");
    fs.writeSync(fd, JSON.stringify({ meta: true, name, product: b.product, at: new Date().toISOString(), state }) + "\n");
    const queue = pages.slice(); const inner = [];
    if (flag("--shots")) fs.mkdirSync(path.join(out, name), { recursive: true });
    await Promise.all(Array.from({ length: jobs }, async () => {
      while (queue.length) {
        await waitForMemory(PAUSE_FREE_GB, 10 * 60000, "pause");
        const p = queue.shift(); if (!p) break;
        const shot = flag("--shots") ? path.join(out, name, p.id + "-" + p.kind + ".jpg") : null;
        const r = await loadPage(b, p.url, selectorsFor, shot, !pagesFile && p.kind === "home");
        fs.writeSync(fd, JSON.stringify(Object.assign({ id: p.id, kind: p.kind, group: p.group, freeGB: freeGB() }, r)) + "\n");
        console.log(`${p.id}/${p.kind} ok=${r.ok} req=${r.requests.length} blocked=${r.requests.filter((x) => x.blocked).length} boxes=${r.boxes ? r.boxes.length : "-"} text=${r.text ?? "-"} ${r.error || r.navError || r.stateError || ""}`);
        if (!pagesFile && p.kind === "home" && r.inner) { const q = { id: p.id, kind: "inner", url: r.inner, group: p.group }; inner.push(q); queue.push(q); }
      }
    }));
    fs.closeSync(fd);
    if (!pagesFile) fs.writeFileSync(path.join(out, "pages.json"), JSON.stringify(pages.concat(inner), null, 1));
  } finally { const c = await b.closeClean(); if (!c.removed) console.error("WARNING: profile not removed"); }
}

// ---------- replay ----------
async function runReplay() {
  const ext = path.resolve(arg("--ext")); const rec = arg("--record"); const packed = flag("--packed");
  const pages = fs.readFileSync(rec, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => !x.meta);
  const cases = []; const index = new Map();
  for (const p of pages) for (const r of p.requests) {
    const url = r.url.replace(/^ws(s?):/, "http$1:");
    const k = [url, r.type, r.initiator || "", r.method].join("\n");
    if (!index.has(k)) { index.set(k, cases.length); cases.push({ url: r.url, type: r.type, method: r.method, initiator: r.initiator || undefined }); }
  }
  const b = await start(ext, packed ? ["--host-resolver-rules=MAP * ~NOTFOUND"] : []);
  try {
    const state = await settled(b, !packed);
    console.log(b.product, JSON.stringify(state).slice(0, 500), "cases", cases.length);
    // Rule id -> action, kept in the worker's global while it lives.
    const actions = `(async()=>{const d=chrome.declarativeNetRequest;const a={};for(const r of await d.getDynamicRules())a['_dynamic:'+r.id]=[r.action.type,r.priority||1];for(const r of await d.getSessionRules())a['_session:'+r.id]=[r.action.type,r.priority||1];const on=await d.getEnabledRulesets();for(const x of chrome.runtime.getManifest().declarative_net_request.rule_resources){if(!on.includes(x.id))continue;for(const r of await(await fetch(chrome.runtime.getURL(x.path))).json())a[x.id+':'+r.id]=[r.action.type,r.priority||1];}return a;})()`;
    const act = await swEval(b, actions, 120000);
    const out = new Array(cases.length); const N = 400;
    for (let i = 0; i < cases.length; i += N) {
      const part = cases.slice(i, i + N);
      const res = await swEval(b, `(async()=>{const d=chrome.declarativeNetRequest;const o=[];for(const c of ${JSON.stringify(part)}){try{const q={url:c.url,type:c.type,method:c.method||'get',tabId:-1};if(c.initiator)q.initiator=c.initiator;const r=await d.testMatchOutcome(q);o.push((r.matchedRules||[]).map(m=>m.rulesetId+':'+m.ruleId));}catch(e){o.push(String(e.message||e));}}return o;})()`, 180000);
      res.forEach((r, j) => { out[i + j] = r; });
      if (i % 8000 === 0) console.log(i + "/" + cases.length);
    }
    // Net answer: the winning rule is the matched rule (Chrome returns only the winner and header rules).
    const verdicts = cases.map((c, i) => { const m = out[i]; if (!Array.isArray(m)) return Object.assign({}, c, { v: "error", m }); let v = "none"; for (const id of m) { const a = act[id]; const t = a ? a[0] : "?"; if (t === "block" || t === "redirect" || t === "allow" || t === "allowAllRequests" || t === "upgradeScheme") v = t; } return Object.assign({}, c, { v, m }); });
    fs.writeFileSync(arg("--out"), JSON.stringify({ state, packed, product: b.product, at: new Date().toISOString(), verdicts }));
    const n = {}; for (const v of verdicts) n[v.v] = (n[v.v] || 0) + 1; console.log(n);
  } finally { const c = await b.closeClean(); if (!c.removed) console.error("WARNING: profile not removed"); }
}

if (MODE === "load" || MODE === "replay") await startGuard();
if (MODE === "load") await runLoad();
else if (MODE === "replay") await runReplay();
else { console.error("usage: see the head of this file"); process.exit(2); }
process.exit(0);
