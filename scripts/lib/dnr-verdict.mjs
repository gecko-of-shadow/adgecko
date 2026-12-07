// The result of one corpus case, for scripts/dnr-probe.mjs and
// test/dnr-probe.test.js.
//
// matched: [{ action }], the action type of each rule that decides the
// request ("block", "allow", "allowAllRequests", ...). The browser's
// testMatchOutcome() gives the deciding rules, not every rule that matches.
const KNOWN = ["block", "redirect", "allow", "allowAllRequests", "upgradeScheme", "modifyHeaders"];

// "block", "allow", "none" (no rule decides) or "unknown".
export function verdict(matched) {
  const types = (matched || []).map((m) => m.action);
  // A redirect counts as a block: the page does not get the real reply (the
  // redirect rules of this extension send a request to a stand-in file).
  if (types.some((t) => t === "block" || t === "redirect")) return "block";
  // An action type that is not in the list above, or a rule whose action
  // could not be read: the result is not known, and that is never a pass.
  if (types.some((t) => !KNOWN.includes(t))) return "unknown";
  return types.length ? "allow" : "none";
}

// expect: "allow" (no block rule may decide), "block" (a block rule must
// decide), "any" (reported only, never a failure).
export function passes(expect, v) {
  if (expect === "any") return true;
  if (expect === "block") return v === "block";
  if (expect === "allow") return v === "allow" || v === "none";
  throw new Error("unknown expect: " + expect);
}
