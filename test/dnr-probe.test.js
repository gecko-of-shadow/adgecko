// T3 (research 2026-12-06): the corpus for scripts/dnr-probe.mjs is well
// formed, and the verdict rules are right. The probe itself needs Chrome.
import corpus from "./fixtures/dnr-corpus.json" with { type: "json" };
import { verdict, passes } from "../scripts/lib/dnr-verdict.mjs";
function assert(c, l) { if (!c) throw new Error(l); }
const TYPES = ["main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "xmlhttprequest", "ping", "csp_report", "media", "websocket", "webtransport", "webbundle", "other"];

Deno.test("dnr corpus: every case has a valid url, resource type, initiator and expect", () => {
  assert(corpus.cases.length >= 60, "cases: " + corpus.cases.length);
  for (const c of corpus.cases) {
    assert(/^https?:\/\//.test(c.url) && new URL(c.url).hostname, "url " + c.url);
    assert(TYPES.includes(c.type), "type " + c.type);
    assert(!c.initiator || new URL(c.initiator).origin === c.initiator, "initiator is an origin: " + c.initiator);
    assert(["allow", "block", "any"].includes(c.expect), "expect " + c.expect);
    assert(c.expect !== "any" || c.note, "an 'any' case says why: " + c.url);
  }
  const must = (re, e) => assert(corpus.cases.some((c) => re.test(c.url) && c.expect === e), re + " " + e);
  must(/scdn\.co|akamaized\.net/, "allow"); // Spotify audio (S4)
  must(/expire=4102444800/, "block"); // YouTube decoy
});

Deno.test("dnr verdict: a block decides; allow-only or no rule passes; expect rules", () => {
  assert(verdict([]) === "none" && verdict(undefined) === "none", "no rule");
  assert(verdict([{ action: "allow" }]) === "allow", "allow");
  assert(verdict([{ action: "allowAllRequests" }, { action: "block" }]) === "block", "a block among matches decides");
  assert(passes("allow", "none") && passes("allow", "allow") && !passes("allow", "block"), "allow");
  assert(passes("block", "block") && !passes("block", "none") && !passes("block", "allow"), "block");
  assert(passes("any", "block") && passes("any", "none"), "any");
  let threw = false; try { passes("maybe", "none"); } catch { threw = true; }
  assert(threw, "unknown expect throws");
});
