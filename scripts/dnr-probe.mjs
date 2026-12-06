// Ask Chrome's own DNR engine which rule decides each URL of a corpus
// (chrome.declarativeNetRequest.testMatchOutcome: unpacked extensions only,
// Chrome 103+; no extra permission). Research 2026-12-06, item T3.
//
//   node scripts/dnr-probe.mjs --chrome <Chrome for Testing> [--dir <extension folder>]
//        [--corpus test/fixtures/dnr-corpus.json] [--wait-dynamic-ms 30000]
//
// Exit code 1 when a case with expect "allow" or "block" fails. Prints one line
// per case: PASS/FAIL/INFO, the verdict, the deciding rules, the URL.
import { spawn } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import { fileURLToPath } from "node:url";
import { verdict, passes } from "./lib/dnr-verdict.mjs";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const chromePath = arg("--chrome", process.env.CHROME_PATH);
const extDir = path.resolve(arg("--dir", ROOT));
const corpus = JSON.parse(fs.readFileSync(path.resolve(arg("--corpus", path.join(ROOT, "test/fixtures/dnr-corpus.json"))), "utf8")).cases;
const waitMs = Number(arg("--wait-dynamic-ms", "30000"));
if (!chromePath) { console.error("--chrome or CHROME_PATH is required"); process.exit(2); }
const prof = fs.mkdtempSync(path.join(os.tmpdir(), "gk-probe-"));
// A normal user agent: filters.adtidy.org answers 403 to HeadlessChrome.
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";
const ch = spawn(chromePath, ["--headless=new", "--no-first-run", "--no-default-browser-check", `--user-agent=${UA}`,
  `--user-data-dir=${prof}`, "--remote-debugging-port=0", `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = async (code) => { ch.kill(); await sleep(500); fs.rmSync(prof, { recursive: true, force: true }); process.exit(code); };
let port; for (let i = 0; i < 150 && !port; i++) { await sleep(200); try { port = fs.readFileSync(path.join(prof, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch {} }
if (!port) { console.error("Chrome did not start"); await done(2); }
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const i = ++id; pend.set(i, resolve); ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  setTimeout(() => { if (pend.delete(i)) reject(new Error("CDP timeout: " + method)); }, 120000);
});
let sw; for (let i = 0; i < 50 && !sw; i++) { await sleep(300);
  const { result } = await send("Target.getTargets");
  sw = result.targetInfos.find((t) => t.type === "service_worker" && t.url.endsWith("/src/general-background.js")); }
if (!sw) { console.error("no Adgecko service worker"); await done(2); }
const { result: { sessionId } } = await send("Target.attachToTarget", { targetId: sw.targetId, flatten: true });
const ev = async (expression) => {
  const m = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails).slice(0, 500));
  return m.result?.result?.value;
};
// Let the install-time list refresh add its dynamic rules (0 = packed rules only).
for (let t = 0; t < waitMs; t += 3000) {
  if ((await ev("chrome.declarativeNetRequest.getDynamicRules().then((r) => r.length)")) > 100) { await sleep(5000); break; }
  await sleep(3000);
}
const res = await ev(`(async () => {
  const dnr = chrome.declarativeNetRequest;
  const actions = new Map();
  for (const r of await dnr.getDynamicRules()) actions.set("_dynamic:" + r.id, r.action.type);
  for (const r of await dnr.getSessionRules()) actions.set("_session:" + r.id, r.action.type);
  for (const rr of chrome.runtime.getManifest().declarative_net_request.rule_resources) {
    for (const r of await (await fetch(chrome.runtime.getURL(rr.path))).json()) actions.set(rr.id + ":" + r.id, r.action.type);
  }
  const out = [];
  for (const c of ${JSON.stringify(corpus)}) {
    try {
      const r = await dnr.testMatchOutcome({ url: c.url, type: c.type, initiator: c.initiator, method: "get", tabId: -1 });
      out.push(r.matchedRules.map((m) => ({ rulesetId: m.rulesetId, ruleId: m.ruleId, action: actions.get(m.rulesetId + ":" + m.ruleId) || "?" })));
    } catch (e) { out.push(String(e)); }
  }
  return { dynamic: (await dnr.getDynamicRules()).length, out };
})()`);
let failed = 0;
console.log(`dynamic rules: ${res.dynamic}`);
corpus.forEach((c, i) => {
  const m = res.out[i];
  if (typeof m === "string") { failed++; console.log(`FAIL error ${m} ${c.url}`); return; }
  const v = verdict(m);
  const ok = passes(c.expect, v);
  if (!ok) failed++;
  const tag = c.expect === "any" ? "INFO" : ok ? "PASS" : "FAIL";
  console.log(`${tag} ${c.expect}->${v} [${m.map((x) => `${x.rulesetId}:${x.ruleId}:${x.action}`).join(" ")}] ${c.url}${c.note ? "  (" + c.note + ")" : ""}`);
});
console.log(`${corpus.length - failed}/${corpus.length} ok`);
await done(failed ? 1 : 0);
