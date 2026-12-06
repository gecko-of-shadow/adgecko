// Verdict of one testMatchOutcome() result for scripts/dnr-probe.mjs.
// matched: [{ rulesetId, ruleId, action }] where action is the rule's
// action.type ("block", "allow", "allowAllRequests", "upgradeScheme", ...).
export function verdict(matched) {
  const types = (matched || []).map((m) => m.action);
  if (types.some((t) => t === "block" || t === "redirect")) return "block";
  return types.length ? "allow" : "none";
}
// expect: "allow" (nothing may block), "block" (a block rule must decide), "any".
export function passes(expect, v) {
  if (expect === "any") return true;
  if (expect === "block") return v === "block";
  if (expect === "allow") return v !== "block";
  throw new Error("unknown expect: " + expect);
}
