// The corpus of must-allow and must-block requests (fixtures/dnr-corpus.json).
// scripts/dnr-probe.mjs asks a real browser about it, by hand. Before this
// file, no test compared the corpus with a rule, so a packed-rule change that
// blocks Spotify audio or a checkout script left the suite green. Here each
// case runs against the three packed rulesets with the offline matcher
// (fixtures/dnr-matcher.js): an "allow" case must not be blocked, a "block"
// case must be blocked, an "any" case is only counted. The rules of the
// downloaded lists are not in this test; only the probe sees them.
import corpus from "./fixtures/dnr-corpus.json" with { type: "json" };
import manifest from "../manifest.json" with { type: "json" };
import general from "../src/rules/general-network.json" with { type: "json" };
import uboYoutube from "../src/rules/ubo-youtube-network.json" with { type: "json" };
import threat from "../src/rules/threat-network.json" with { type: "json" };
import { passes, verdict } from "../scripts/lib/dnr-verdict.mjs";
import { evaluate } from "./fixtures/dnr-matcher.js";
function assert(c, l) { if (!c) throw new Error(l); }
const probe = Deno.readTextFileSync(new URL("../scripts/dnr-probe.mjs", import.meta.url));
const TYPES = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"];
const RULESETS = { general, "ubo-youtube": uboYoutube, threat };
// One flat list, as the browser sees the enabled static rulesets. Each rule
// keeps the id of its ruleset for the failure message.
const PACKED = Object.entries(RULESETS).flatMap(([set, rules]) => rules.map((r) => Object.assign({}, r, { set })));
// The same question as testMatchOutcome() in the probe: one request with an
// initiator and no tab, so no rule is inherited from a parent frame.
function packedVerdict(c) {
  const r = evaluate(PACKED, { url: c.url, type: c.type, method: "get", initiator: c.initiator ? new URL(c.initiator).hostname : null });
  const matched = r.rule ? [{ action: r.rule.action.type }] : [];
  return { v: verdict(matched), by: r.rule ? `${r.rule.set}:${r.rule.id}:${r.rule.action.type}` : "no rule" };
}

Deno.test("dnr corpus: every case has a valid url, resource type, initiator and expect, and no case is there two times", () => {
  assert(corpus.cases.length >= 60, "cases: " + corpus.cases.length);
  const seen = new Set();
  for (const c of corpus.cases) {
    assert(/^https?:\/\//.test(c.url) && new URL(c.url).hostname, "url " + c.url);
    assert(TYPES.includes(c.type), "type " + c.type);
    assert(!c.initiator || new URL(c.initiator).origin === c.initiator, "initiator is an origin: " + c.initiator);
    assert(["allow", "block", "any"].includes(c.expect), "expect " + c.expect);
    assert(c.expect !== "any" || (c.note && c.note.startsWith("Not asserted: ")), "an 'any' case says why, after 'Not asserted: ': " + c.url);
    const key = [c.url, c.type, c.initiator].join(" ");
    assert(!seen.has(key), "two times: " + key);
    seen.add(key);
  }
  const n = (e) => corpus.cases.filter((c) => c.expect === e).length;
  assert(n("allow") >= 45 && n("block") >= 8, `asserted cases removed: ${n("allow")} allow, ${n("block")} block`);
  const must = (re, e) => assert(corpus.cases.some((c) => re.test(c.url) && c.expect === e), re + " " + e);
  must(/scdn\.co|akamaized\.net/, "allow"); // Spotify audio
  must(/expire=4102444800/, "block"); // YouTube decoy
  must(/js\.stripe\.com|paypal\.com/, "allow"); // checkout scripts
});

Deno.test("dnr corpus: the notes are plain words, with no item code of a work list", () => {
  for (const c of corpus.cases) {
    const code = /\b[A-Z]\d{1,2}\b/.exec(c.note || "");
    assert(!code, `note of ${c.url} has the code ${code && code[0]}`);
  }
  assert(!/\b[A-Z]\d{1,2}\b/.test(corpus._about), "_about has an item code");
});

Deno.test("dnr corpus: the packed rules block no 'allow' case and block every 'block' case", () => {
  const ids = manifest.declarative_net_request.rule_resources.map((r) => r.id).sort().join(",");
  assert(ids === Object.keys(RULESETS).sort().join(","), "this test reads the rulesets general, threat and ubo-youtube; the manifest has: " + ids);
  const bad = [];
  const info = { block: 0, other: 0 };
  for (const c of corpus.cases) {
    const { v, by } = packedVerdict(c);
    if (c.expect === "any") info[v === "block" ? "block" : "other"]++;
    else if (!passes(c.expect, v)) bad.push(`${c.expect}->${v} [${by}] ${c.url} (${c.type}, from ${c.initiator || "no initiator"})`);
  }
  assert(bad.length === 0, `${bad.length} corpus cases fail on the packed rules:\n${bad.join("\n")}`);
  console.log(`dnr corpus on the packed rules: ${corpus.cases.length - info.block - info.other} asserted cases pass; reported only: ${info.block} blocked, ${info.other} not blocked`);
});

Deno.test("dnr corpus: a block rule for a Spotify audio host makes the packed-rules check fail", () => {
  const c = corpus.cases.find((x) => /audio4-fa\.scdn\.co/.test(x.url) && x.expect === "allow");
  assert(c, "the scdn.co audio case is gone");
  assert(packedVerdict(c).v !== "block", "blocked already: " + packedVerdict(c).by);
  const extra = { id: 1, priority: 1, action: { type: "block" }, condition: { requestDomains: ["scdn.co"] }, set: "test" };
  const r = evaluate(PACKED.concat([extra]), { url: c.url, type: c.type, method: "get", initiator: new URL(c.initiator).hostname });
  const v = verdict(r.rule ? [{ action: r.rule.action.type }] : []);
  assert(v === "block" && !passes("allow", v), "a whole-host block of scdn.co is not seen: " + v);
});

Deno.test("dnr verdict: a block or a redirect decides; an unknown action is never a pass; allow-only or no rule passes 'allow'", () => {
  assert(verdict([]) === "none" && verdict(undefined) === "none", "no rule");
  assert(verdict([{ action: "allow" }]) === "allow", "allow");
  assert(verdict([{ action: "allowAllRequests" }, { action: "block" }]) === "block", "a block among the deciding rules");
  assert(verdict([{ action: "redirect" }]) === "block", "a redirect counts as a block");
  assert(verdict([{ action: "upgradeScheme" }]) === "allow" && verdict([{ action: "modifyHeaders" }]) === "allow", "not a block");
  assert(verdict([{ action: "?" }]) === "unknown" && verdict([{ action: undefined }]) === "unknown", "unknown: " + verdict([{ action: "?" }]));
  assert(verdict([{ action: "allow" }, { action: "?" }]) === "unknown", "one unknown action among known ones");
  assert(passes("allow", "none") && passes("allow", "allow") && !passes("allow", "block") && !passes("allow", "unknown"), "allow");
  assert(passes("block", "block") && !passes("block", "none") && !passes("block", "allow") && !passes("block", "unknown"), "block");
  assert(passes("any", "block") && passes("any", "none") && passes("any", "unknown"), "any");
  let threw = false; try { passes("maybe", "none"); } catch { threw = true; }
  assert(threw, "unknown expect throws");
});

Deno.test("dnr probe: built on the shared browser helper, real user agent, three exit codes", () => {
  assert(probe.includes('from "./lib/chrome-shot.mjs"') && probe.includes("openChrome("), "the probe does not use openChrome() of scripts/lib/chrome-shot.mjs");
  assert(!/new WebSocket|node:child_process/.test(probe), "the probe has its own DevTools or process code");
  assert(probe.includes('.replace(/HeadlessChrome/g, "Chrome")'), "the user agent is not made from the real one");
  assert(!/Mozilla\/5\.0/.test(probe), "a fixed user agent string is in the probe");
  assert(/finally \{\s*await closeBrowser\(\);/.test(probe), "the browser is not closed in a finally block");
  assert(probe.includes("process.exitCode = 2;") && probe.includes("return failed ? 1 : 0;"), "exit codes: 0 pass, 1 a case failed, 2 tool error");
});
