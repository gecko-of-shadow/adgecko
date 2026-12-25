// Asks Chrome which regular expressions of the packed rules it takes, and
// writes the ones that it refuses to scripts/regex-refused.json. The packer
// (scripts/pack-url-rules.mjs) leaves those out: with a wrong one Chrome 159 did
// not load the extension at all (2026-12-25). Maintainer tool, not in CI. After
// a list update: pack, run this, and pack again when it wrote something. An
// empty extension of its own asks, for this one may not load.
//   node scripts/check-regex-rules.mjs --chrome <Chrome for Testing>
// No network: the browser gets a throwaway profile and opens no page.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openChrome } from "./lib/chrome-shot.mjs";
import { startGuard } from "./lib/bench-guard.mjs";

await startGuard();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "scripts/regex-refused.json");
const i = process.argv.indexOf("--chrome");
const rules = JSON.parse(fs.readFileSync(path.join(ROOT, "src/rules/general-network.json"), "utf8")).filter((r) => r.condition.regexFilter);
const ask = rules.map((r) => ({ regex: r.condition.regexFilter, isCaseSensitive: r.condition.isUrlFilterCaseSensitive === true }));
const EXT = fs.mkdtempSync(path.join(os.tmpdir(), "adgecko-bench-ext-"));
fs.writeFileSync(path.join(EXT, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "regex check", version: "1", permissions: ["declarativeNetRequest"], background: { service_worker: "regex-check.js" } }));
fs.writeFileSync(path.join(EXT, "regex-check.js"), "");
const b = await openChrome(i > 0 ? process.argv[i + 1] : process.env.CHROME_PATH, ["--host-resolver-rules=MAP * ~NOTFOUND", "--disable-extensions-except=" + EXT, "--load-extension=" + EXT], { profilePrefix: "adgecko-bench-" });
let answers = null;
for (let n = 0; n < 30 && !answers; n++) {
  await new Promise((r) => setTimeout(r, 1000));
  const t = (await b.send("Target.getTargets")).targetInfos.find((x) => x.type === "service_worker" && x.url.endsWith("/regex-check.js"));
  if (!t) continue;
  const { sessionId } = await b.send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
  const { result, exceptionDetails } = await b.send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `(async () => {
    const out = [];
    for (const q of ${JSON.stringify(ask)}) out.push(await chrome.declarativeNetRequest.isRegexSupported(q));
    return out;
  })()` }, sessionId);
  if (Array.isArray(result.value)) answers = result.value;
  else console.error("worker:", String(exceptionDetails?.exception?.description || result.description).slice(0, 300));
}
await b.closeClean();
fs.rmSync(EXT, { recursive: true, force: true });
if (!answers) { console.error("no answer from the browser"); process.exit(1); }
const table = JSON.parse(fs.readFileSync(FILE, "utf8"));
const fresh = ask.map((q, n) => ({ regex: q.regex, matchCase: q.isCaseSensitive, reason: answers[n].reason })).filter((_, n) => answers[n].isSupported !== true);
table.refused = table.refused.concat(fresh).sort((x, y) => (x.regex < y.regex ? -1 : 1));
fs.writeFileSync(FILE, JSON.stringify(table, null, 2) + "\n");
console.log(`${ask.length} asked, ${fresh.length} refused now, ${table.refused.length} on the list`);
process.exit(0);
