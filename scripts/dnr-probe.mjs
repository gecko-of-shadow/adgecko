// Ask the browser's own declarativeNetRequest matcher which rule decides each
// URL of a corpus of must-allow and must-block requests.
//
//   CHROME_PATH=<Chrome for Testing> node scripts/dnr-probe.mjs [--chrome PATH]
//       [--dir <extension folder>] [--corpus test/fixtures/dnr-corpus.json]
//       [--wait-dynamic-ms 60000] [--min-dynamic 100] [--allow-partial]
//
// The script loads the unpacked extension (--dir, default the repository
// root) in a headless browser with a new throwaway profile in the OS temp
// folder, and calls chrome.declarativeNetRequest.testMatchOutcome() in the
// service worker for each case. That call needs no extra permission and works
// only for an unpacked extension. The packed rules and the rules of the
// downloaded lists are both asked, which the offline matcher of the tests
// (test/fixtures/dnr-matcher.js) cannot do for the downloaded lists.
//
// Two modes:
//   - Live network (default): a fresh install downloads the filter lists from
//     their public hosts at once. The script waits up to --wait-dynamic-ms
//     until the worker wrote its list status, at least --min-dynamic dynamic
//     rules exist, and two reads 2 s apart give the same rule count. The
//     browser sends its real user agent with "HeadlessChrome" replaced by
//     "Chrome", as scripts/chrome-live.mjs does for pages (one list host
//     refuses the headless name). For that the browser starts two times: the
//     first start only reads the real user agent.
//   - Packed rules only (--wait-dynamic-ms 0): host names do not resolve
//     (--host-resolver-rules), so the list refresh fails and the packed lists
//     stay in use.
//
// Output: one line for each case (PASS, FAIL, INFO for an "any" case, ERROR),
// with the verdict, the deciding rules as ruleset:id:action, the URL and the
// note. Exit code:
//   0  every "allow" and "block" case passes
//   1  a case failed
//   2  the tool did not get a result: a bad option, the browser or the
//      service worker did not start, the lists did not load (or loaded with
//      problems, unless --allow-partial), a DevTools error, or the matcher
//      call failed for a case
//   130 stopped by Ctrl+C
// Node 22 or later (global WebSocket). Not run in CI. Google Chrome 137 and
// later ignores --load-extension: use Chrome for Testing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome } from "./lib/chrome-shot.mjs";
import { passes, verdict } from "./lib/dnr-verdict.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// If Node ends before the last line (for example the event loop runs empty
// after the browser died), the exit code is the tool-error code, not 0.
process.exitCode = 2;

// An option that this script does not know, or an option without its value,
// ends the run with the tool-error code. A forgotten value must not change the mode.
const VALUE_OPTIONS = ["--chrome", "--dir", "--corpus", "--wait-dynamic-ms", "--min-dynamic"];
const FLAG_OPTIONS = ["--allow-partial"];
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  const next = process.argv[i + 1];
  if (VALUE_OPTIONS.includes(a) && typeof next === "string" && next !== "" && !next.startsWith("--")) { i++; continue; }
  if (FLAG_OPTIONS.includes(a)) continue;
  console.error("ERROR: bad option: " + a + (VALUE_OPTIONS.includes(a) ? " (it needs a value)" : ""));
  process.exit(2);
}
function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] || "" : null;
}
const CHROME = arg("--chrome") || process.env.CHROME_PATH || "";
const EXT_DIR = path.resolve(arg("--dir") || ROOT);
const CORPUS = path.resolve(arg("--corpus") || path.join(ROOT, "test", "fixtures", "dnr-corpus.json"));
const WAIT_MS = Number(arg("--wait-dynamic-ms") ?? "60000");
const MIN_DYNAMIC = Number(arg("--min-dynamic") ?? "100");
const ALLOW_PARTIAL = process.argv.includes("--allow-partial");
const LIVE = WAIT_MS > 0;
// Packed-rules mode: time for the worker to end its start and its failed refresh.
const PACKED_WAIT_MS = 30000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class ToolError extends Error {}
class TimeoutError extends ToolError {}

// Every DevTools call gets a time limit: a call to a browser that died never answers.
function limited(send, ms = 30000) {
  return (method, params = {}, sessionId) => {
    let timer;
    const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new TimeoutError("DevTools timeout: " + method + " (the browser does not answer)")), ms); });
    return Promise.race([send(method, params, sessionId), limit]).finally(() => clearTimeout(timer));
  };
}

let browser = null;
async function closeBrowser() {
  const b = browser;
  browser = null;
  if (!b) return;
  const r = await b.closeClean().catch(() => ({ removed: !fs.existsSync(b.profile) }));
  if (!r.removed) console.error("WARNING: the throwaway profile was not removed: " + path.basename(b.profile) + " in the OS temp folder");
}

// The real user agent of this browser, without the headless name.
async function normalUserAgent() {
  browser = await openChrome(CHROME, [], { profilePrefix: "adgecko-probe-" });
  try {
    const version = await limited(browser.send)("Browser.getVersion");
    return { product: version.product, userAgent: version.userAgent.replace(/HeadlessChrome/g, "Chrome") };
  } finally {
    await closeBrowser();
  }
}

// Runs in the service worker. cases: [{ url, type, initiator }].
const MATCH = (cases) => `(async () => {
  const dnr = chrome.declarativeNetRequest;
  const actions = new Map();
  const readOwn = async () => {
    for (const r of await dnr.getDynamicRules()) actions.set("_dynamic:" + r.id, r.action.type);
    for (const r of await dnr.getSessionRules()) actions.set("_session:" + r.id, r.action.type);
  };
  await readOwn();
  const enabled = await dnr.getEnabledRulesets();
  for (const rr of chrome.runtime.getManifest().declarative_net_request.rule_resources) {
    for (const r of await (await fetch(chrome.runtime.getURL(rr.path))).json()) actions.set(rr.id + ":" + r.id, r.action.type);
  }
  const out = [];
  for (const c of ${JSON.stringify(cases)}) {
    const req = { url: c.url, type: c.type, method: "get", tabId: -1 };
    if (c.initiator) req.initiator = c.initiator;
    try {
      const r = await dnr.testMatchOutcome(req);
      out.push((r.matchedRules || []).map((m) => ({ rulesetId: m.rulesetId, ruleId: m.ruleId })));
    } catch (e) {
      out.push(String((e && e.message) || e));
    }
  }
  // A rule that was added while the cases ran is in no map yet: read again.
  await readOwn();
  for (const m of out) if (Array.isArray(m)) for (const x of m) x.action = actions.get(x.rulesetId + ":" + x.ruleId) || "?";
  return { dynamic: (await dnr.getDynamicRules()).length, session: (await dnr.getSessionRules()).length, enabled, out };
})()`;

const STATE = `(async () => {
  if (typeof chrome !== "object" || !chrome.storage || !chrome.declarativeNetRequest) return null;
  const s = await chrome.storage.local.get("generalListStatus");
  return { n: (await chrome.declarativeNetRequest.getDynamicRules()).length, status: s.generalListStatus || "" };
})()`;

async function run() {
  if (!CHROME || !fs.existsSync(CHROME)) throw new ToolError("set CHROME_PATH or --chrome to Chrome for Testing");
  if (!fs.existsSync(path.join(EXT_DIR, "manifest.json"))) throw new ToolError("no manifest.json in --dir");
  if (!Number.isFinite(WAIT_MS) || WAIT_MS < 0) throw new ToolError("--wait-dynamic-ms takes a number of milliseconds, 0 or more");
  if (!Number.isFinite(MIN_DYNAMIC) || MIN_DYNAMIC < 0) throw new ToolError("--min-dynamic takes a number, 0 or more");
  let cases;
  try {
    cases = JSON.parse(fs.readFileSync(CORPUS, "utf8")).cases;
  } catch (e) {
    throw new ToolError("the corpus cannot be read: " + e.message);
  }
  if (!Array.isArray(cases) || !cases.length) throw new ToolError("the corpus has no cases");

  const args = [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`];
  let product = "";
  if (LIVE) {
    const ua = await normalUserAgent();
    product = ua.product;
    args.push(`--user-agent=${ua.userAgent}`);
  } else {
    args.push("--host-resolver-rules=MAP * ~NOTFOUND");
  }
  browser = await openChrome(CHROME, args, { profilePrefix: "adgecko-probe-" });
  const send = limited(browser.send);
  if (!product) product = (await send("Browser.getVersion")).product;

  // The service worker. It can stop and start again, so look for it on each failure.
  let session = null;
  async function attach() {
    for (let i = 0; i < 100; i++) {
      const { targetInfos } = await send("Target.getTargets");
      const t = targetInfos.find((x) => x.type === "service_worker" && x.url.endsWith("/src/general-background.js"));
      if (t) return (await send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId;
      await sleep(150);
    }
    throw new ToolError("the service worker did not start (Google Chrome 137 and later ignores --load-extension: use Chrome for Testing)");
  }
  async function swEval(expression) {
    let last;
    for (let i = 0; i < 3; i++) {
      try {
        if (!session) session = await attach();
        const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
        if (r.exceptionDetails) throw new ToolError("error in the service worker: " + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
        return r.result.value;
      } catch (e) {
        // No second try when the browser does not answer at all.
        if (e instanceof TimeoutError) throw e;
        last = e;
        session = null;
        await sleep(500);
      }
    }
    throw last;
  }

  // Wait for the rule set to be complete and at rest.
  const end = Date.now() + (LIVE ? WAIT_MS : PACKED_WAIT_MS);
  let before = null;
  let state = null;
  for (;;) {
    state = await swEval(STATE);
    const ready = !!state && !!state.status && (!LIVE || state.n >= MIN_DYNAMIC);
    if (ready && before && before.n === state.n && before.status === state.status) break;
    before = ready ? state : null;
    if (Date.now() >= end) {
      const seen = state ? `${state.n} dynamic rules, list status "${state.status || "not written"}"` : "no answer from the service worker";
      throw new ToolError(LIVE
        ? `the downloaded lists did not load within ${WAIT_MS} ms (need at least ${MIN_DYNAMIC} dynamic rules and a rule count at rest; saw ${seen}). For the packed rules only: --wait-dynamic-ms 0`
        : `the service worker did not end its start within ${PACKED_WAIT_MS} ms (saw ${seen})`);
    }
    await sleep(2000);
  }
  const partial = LIVE && /Problems?:|Storage error:/.test(state.status);

  const res = await swEval(MATCH(cases.map((c) => ({ url: c.url, type: c.type, initiator: c.initiator || null }))));
  console.log(`browser: ${product}`);
  console.log(`mode: ${LIVE ? "live network (downloaded lists and packed rules)" : "packed rules only (no network)"}`);
  console.log(`list status: ${state.status}`);
  console.log(`rulesets on: ${res.enabled.join(", ") || "none"}; dynamic rules: ${res.dynamic}; session rules: ${res.session}`);
  let failed = 0;
  let errors = 0;
  cases.forEach((c, i) => {
    const m = res.out[i];
    const tail = `${c.url}${c.note ? "  (" + c.note + ")" : ""}`;
    if (!Array.isArray(m)) {
      errors++;
      console.log(`ERROR ${c.expect} ${m} ${tail}`);
      return;
    }
    const v = verdict(m);
    const ok = passes(c.expect, v);
    if (!ok) failed++;
    const tag = c.expect === "any" ? "INFO" : ok ? "PASS" : "FAIL";
    console.log(`${tag} ${c.expect}->${v} [${m.map((x) => `${x.rulesetId}:${x.ruleId}:${x.action}`).join(" ")}] ${tail}`);
  });
  const asserted = cases.filter((c) => c.expect !== "any").length;
  console.log(`RESULT: ${cases.length} cases, ${asserted} asserted, ${failed} failed, ${errors} matcher errors, ${cases.length - asserted} reported only`);
  if (res.dynamic !== state.n) throw new ToolError(`the dynamic rule count changed during the run (${state.n} before, ${res.dynamic} after): run again`);
  if (errors) throw new ToolError(`the matcher call failed for ${errors} of ${cases.length} cases (see the ERROR lines; testMatchOutcome needs an unpacked extension)`);
  if (partial && !ALLOW_PARTIAL) throw new ToolError("the list refresh reported problems (see the list status line), so the rule set is not complete. To accept it: --allow-partial");
  return failed ? 1 : 0;
}

let stopping = false;
for (const sig of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
  process.once(sig, async () => {
    stopping = true;
    await closeBrowser();
    process.exit(130);
  });
}

let code = 2;
try {
  code = await run();
} catch (e) {
  console.error("ERROR: " + ((e && e.message) || e));
} finally {
  await closeBrowser();
}
if (!stopping) process.exit(code);
