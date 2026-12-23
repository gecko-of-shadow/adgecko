// The pass and fail rules of scripts/twitch-start-probe.mjs. The numbers of the
// failing and the passing visit are those of real visits on 2026-12-21.
import { exitCode, judge, measure } from "../scripts/lib/twitch-start-verdict.mjs";

function assert(c, l) { if (!c) throw new Error(l || "assertion failed"); }

// 10 looks each second. `still` and `flags` are lists of [from, to] in seconds.
function visit({ first = 5, end = 75, still = [], notice = [], adText = [], small = [], reload = null } = {}) {
  const inside = (list, s) => list.some(([a, b]) => s >= a && s < b);
  const samples = [];
  let time = 0;
  let frames = 0;
  for (let i = 0; i < end * 10; i++) {
    const s = i / 10;
    if (s === reload) time = 0;
    if (first !== null && s >= first && !inside(still, s)) { time += 0.1; frames += 6; }
    samples.push({ t: i * 100, time: Number(time.toFixed(2)), frames, notice: inside(notice, s), adText: inside(adText, s), box: inside(small, s) ? 0.78 : 1 });
  }
  return { samples, extension: true, adBreak: true };
}
const control = { ...visit(), adBreak: false };

Deno.test("twitch start probe: a visit that starts with the control and keeps moving passes", () => {
  const r = judge(visit({ first: 5.5 }), control);
  assert(r.verdict === "PASS" && r.reasons.length === 0, r.verdict + " " + r.reasons.join("; "));
});

Deno.test("twitch start probe: the black start of 0.3.31 fails, with each fault named", () => {
  const r = judge(visit({ first: 36.9, still: [[38, 39.5]], notice: [[3, 37.8]], adText: [[38, 40]], reload: 41 }), control);
  assert(r.verdict === "FAIL", r.verdict);
  for (const part of ["first picture after 36.9 s, control 5.0 s", "1 stalls", "notice shown for 34.8 s", "ad text for 2.0 s", "jumped back 1 times"]) {
    assert(r.reasons.some((x) => x.includes(part)), part + " is missing: " + r.reasons.join("; "));
  }
});

Deno.test("twitch start probe: each fault alone fails a visit", () => {
  const faults = { late: { first: 6.2 }, none: { first: null }, stall: { still: [[20, 20.7]] }, notice: { notice: [[3, 4]] }, text: { adText: [[8, 9]] }, back: { reload: 30 }, small: { small: [[33, 44]] } };
  for (const [name, fault] of Object.entries(faults)) {
    const r = judge(visit(fault), control);
    assert(r.verdict === "FAIL" && r.reasons.length === 1, name + ": " + r.verdict + " " + r.reasons.join("; "));
  }
});

Deno.test("twitch start probe: a picture that stops for good is a stall, looks that a slow page skips are none", () => {
  assert(measure(visit({ still: [[60, 75]] }).samples).stalls.length === 1, "stopped at the end");
  const samples = visit().samples.filter((s) => s.t < 20000 || s.t > 21500);
  assert(measure(samples).stalls.length === 0, "no look for 1.5 s, but the picture moved on");
});

Deno.test("twitch start probe: a visit without the extension or without an ad is no pass", () => {
  assert(judge({ ...visit(), extension: false }, control).verdict === "INVALID", "extension not loaded");
  assert(judge(visit(), { ...control, extension: false }).verdict === "INVALID", "extension not loaded in the control");
  assert(judge({ ...visit(), adBreak: false }, control).verdict === "BLOCKED", "no ad in the page");
  assert(judge(visit(), { ...control, adBreak: true }).verdict === "BLOCKED", "an ad in the control");
  assert(judge(visit(), { ...control, samples: visit({ first: null }).samples }).verdict === "BLOCKED", "the control did not play");
});

Deno.test("twitch start probe: a good start that did not come from the prepared stream proves nothing for that case; a bad one still fails", () => {
  assert(judge({ ...visit(), wanted: true, kept: true }, control).verdict === "PASS", "prepared stream shown");
  assert(judge({ ...visit(), wanted: true, kept: false }, control).verdict === "BLOCKED", "a good start from something else");
  assert(judge({ ...visit({ first: 30 }), wanted: true, kept: false }, control).verdict === "FAIL", "late without the prepared stream");
});

Deno.test("twitch start probe: the exit code is 0 only when each wanted channel passed", () => {
  assert(exitCode(["PASS", "PASS"], 2) === 0, "all passed");
  assert(exitCode(["PASS", "FAIL"], 2) === 1, "one failed");
  for (const v of [["PASS", "BLOCKED"], ["INVALID", "PASS"], ["BLOCKED"], []]) assert(exitCode(v, 2) === 2, "nothing proven: " + v);
});
