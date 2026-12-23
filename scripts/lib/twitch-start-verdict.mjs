// The rules of scripts/twitch-start-probe.mjs, without a browser or a network.
//
// A sample is one look at the player, 10 times each second:
//   { t, time, frames, notice, adText, box }
//   t       milliseconds since the page started
//   time    currentTime of the video, -1 without a video
//   frames  video frames shown so far
//   notice  the vendored script has its "Blocking ads" box on: it keeps an ad away
//           (the box is there but not visible since 2026-12-23, src/twitch-vendor-prelude.js)
//   adText  Twitch's ad label or countdown is on the player
//   box     size of the video against the player, 1 = full, 0 = not known

export const LIMITS = { laterThanControl: 1000, stall: 500, back: 0.2, box: 0.98 };

export function measure(samples) {
  const first = samples.find((s) => s.frames > 0);
  const out = {
    firstPicture: first ? first.t : null,
    stalls: [],
    notice: seconds(samples, (s) => s.notice),
    adText: seconds(samples, (s) => s.adText),
    jumpsBack: 0,
    smallestBox: 1,
  };
  if (!first) return out;
  let moved = first;
  let still = first;
  let before = null;
  const close = () => { if (still.t - moved.t >= LIMITS.stall) out.stalls.push({ at: moved.t, ms: still.t - moved.t }); };
  for (const s of samples) {
    if (s.time >= 0) {
      if (before && before.time > 0.5 && before.time - s.time > LIMITS.back) out.jumpsBack++;
      before = s;
    }
    if (s.t < first.t) continue;
    if (s.box > 0) out.smallestBox = Math.min(out.smallestBox, s.box);
    // Only looks that saw the same frame count: a slow page that skips looks is no stall.
    if (s.frames === moved.frames && s.time === moved.time) still = s;
    else { close(); moved = still = s; }
  }
  close();
  return out;
}

// Time during which a flag was set, from look to look.
function seconds(samples, flag) {
  let ms = 0;
  for (let i = 1; i < samples.length; i++) if (flag(samples[i - 1])) ms += samples[i].t - samples[i - 1].t;
  return ms;
}

// run and control: { samples, extension, adBreak }.
//   extension  the page showed a log line of the extension
//   adBreak    the extension reported an ad for this page
//   wanted     the case is about a prepared stream; kept: the extension says it showed one
// INVALID: the run says nothing about the extension. BLOCKED: the case did not happen.
export function judge(run, control) {
  if (!run.extension) return { verdict: "INVALID", reasons: ["the extension did not run in the page"] };
  if (!run.adBreak) return { verdict: "BLOCKED", reasons: ["Twitch gave this page no ad"] };
  if (!control || !control.extension) return { verdict: "INVALID", reasons: ["the extension did not run in the control"] };
  if (control.adBreak) return { verdict: "BLOCKED", reasons: ["the control channel had an ad"] };
  const c = measure(control.samples);
  if (c.firstPicture === null) return { verdict: "BLOCKED", reasons: ["the control channel did not play"] };
  const m = measure(run.samples);
  const reasons = [];
  const s = (ms) => (ms / 1000).toFixed(1) + " s";
  if (m.firstPicture === null) reasons.push("no picture");
  else if (m.firstPicture > c.firstPicture + LIMITS.laterThanControl) reasons.push("first picture after " + s(m.firstPicture) + ", control " + s(c.firstPicture));
  if (m.stalls.length) reasons.push(m.stalls.length + " stalls, longest " + s(Math.max(...m.stalls.map((x) => x.ms))));
  if (m.notice) reasons.push("notice shown for " + s(m.notice));
  if (m.adText) reasons.push("Twitch ad text for " + s(m.adText));
  if (m.jumpsBack) reasons.push("playback jumped back " + m.jumpsBack + " times");
  if (m.smallestBox < LIMITS.box) reasons.push("picture shrunk to " + Math.round(m.smallestBox * 100) + " %");
  // A good start from something else (a recording) does not prove the prepared stream.
  if (!reasons.length && run.wanted && !run.kept) return { verdict: "BLOCKED", reasons: ["a good start, but not from a prepared stream"], measured: m, control: c };
  return { verdict: reasons.length ? "FAIL" : "PASS", reasons, measured: m, control: c };
}

// The exit code of a whole run: 1 a failure, 0 every channel passed, 2 nothing proven.
export function exitCode(verdicts, wanted) {
  if (verdicts.includes("FAIL")) return 1;
  return wanted > 0 && verdicts.filter((v) => v === "PASS").length >= wanted ? 0 : 2;
}
