// A setting changed and changed back while the worker is still busy.
// A rule update reads `settings` / `siteOverrides` themselves, so it can use
// the value in between. The settings sync that came later compared only the
// mirror keys, which never had that value: "no change", and the rules of the
// value in between stayed (measured on 2026-12-31: 12 of 12 runs on a busy
// computer). The code is the shared worker, so Chrome had the same fault.
import { loadFirefoxBackground, until } from "./fixtures/fake-firefox.js";

function assert(c, l) { if (!c) throw new Error(l); }
const ON = { v: 1, enabled: true, features: {} };
const ALLOW = { "news.example": { enabled: false } };
const allowed = (w) => /news\.example/.test(w.big("fxDynamicRules") || "");

// The worker's first rule update (the missing mirror key starts it) is held in
// its first write, before it reads the settings. `between` is stored then, and
// `after` as soon as the update has read it. The sync cannot run in between:
// it waits for the same queue.
async function flip(before, between, after, hasRead) {
  const local = Object.assign({ settings: ON, siteOverrides: {} }, structuredClone(before));
  const w = loadFirefoxBackground({ local });
  const dnr = w.api.declarativeNetRequest;
  const calls = [];
  let step = 0;
  for (const name of ["updateDynamicRules", "updateEnabledRulesets"]) {
    const real = dnr[name].bind(dnr);
    dnr[name] = (arg, cb) => {
      calls.push({ name, arg });
      if (step === 0 && name === "updateDynamicRules") {
        step = 1;
        w.api.storage.local.set(structuredClone(between), () => real(arg, cb));
        return undefined;
      }
      if (step === 1 && hasRead(name, arg)) {
        step = 2;
        w.api.storage.local.set(structuredClone(after), () => real(arg, cb));
        return undefined;
      }
      return real(arg, cb);
    };
  }
  await until(() => step === 2, "a rule update uses the value in between");
  return { w, calls };
}
const allowWrite = (name, arg) => name === "updateDynamicRules" && (arg.addRules || []).some((r) => (r.condition.initiatorDomains || []).includes("news.example"));
const listsOff = (name, arg) => name === "updateEnabledRulesets" && (arg.disableRulesetIds || []).includes("general");

Deno.test("settings: Allow this site, taken back while the worker is busy, leaves no allow rule", async () => {
  const { w } = await flip({}, { siteOverrides: ALLOW }, { siteOverrides: {} }, allowWrite);
  await until(() => allowed(w), "the rule of the value in between is stored");
  await until(() => !allowed(w), "the allow rule goes away again", 5000);
});

Deno.test("settings: the master switch, off and on again while the worker is busy, leaves the lists on", async () => {
  const { w } = await flip({}, { settings: { v: 1, enabled: false, features: {} } }, { settings: ON }, listsOff);
  await until(() => w.platform.rulesetEnabled("general") === false, "the lists go off with the value in between");
  await until(() => w.platform.rulesetEnabled("general") === true, "the lists are on again", 5000);
});
