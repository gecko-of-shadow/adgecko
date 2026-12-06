// The Spotify bundle before the spotifyAds flag is known (research
// 2026-12-06, commit bd0c24c): a page fetch started at load waits for the
// flag, sync hooks pass through, the flag off leaves even that first reply
// unedited, and with no port the bundle fails open to on after 250 ms.
// Each scenario runs the bundle in its own process
// (test/fixtures/ubo-spotify-prelude-run.mjs), as each page load does.
function assert(c, l) { if (!c) throw new Error(l); }
async function run(mode) {
  const out = await new Deno.Command(Deno.execPath(), {
    args: ["run", "--no-lock", "-A", "--location", "https://open.spotify.com/", new URL("./fixtures/ubo-spotify-prelude-run.mjs", import.meta.url).pathname, mode],
    stdout: "piped", stderr: "piped",
  }).output();
  const text = new TextDecoder().decode(out.stdout).trim().split("\n").pop();
  try { return JSON.parse(text); } catch { throw new Error("fixture gave no result: " + new TextDecoder().decode(out.stderr).slice(0, 2000)); }
}
const isClip = (s) => typeof s === "string" && s.startsWith("data:video/mp4;base64,") && s.length > 1000;
const AD = "https://ads.example.invalid/a1.mp3";

Deno.test("Spotify prelude: flag on over the port: the fetch started at load waits for it and is edited; the https check is the page's own until then", async () => {
  const r = await run("on");
  assert(r.fetchIsPromise, "fetch still returns a promise");
  assert(r.checkAtLoad === false && r.checkBeforeFlag === false, "sync hook passes through before the flag");
  assert(r.settledAt >= 15, "waited for the flag: " + r.settledAt);
  assert(isClip(r.earlyAdUrl), "early reply edited: " + String(r.earlyAdUrl).slice(0, 40));
  assert(r.checkAfterFlag === true && isClip(r.lateAdUrl) && r.checkLate === true, "on afterwards");
  assert(r.fetchCalls === 2, "each fetch reached the network once: " + r.fetchCalls);
});

Deno.test("Spotify prelude: flag off over the port: the fetch started at load is not edited, and the 250 ms fail-open does not turn it on", async () => {
  const r = await run("off");
  assert(r.settledAt >= 15 && r.settledAt < 240, "settled when the flag came, before the fail-open: " + r.settledAt);
  assert(r.earlyAdUrl === AD, "early reply untouched: " + String(r.earlyAdUrl).slice(0, 40));
  assert(r.checkAtLoad === false && r.checkAfterFlag === false && r.checkLate === false, "https check is the page's own throughout");
  assert(r.lateAdUrl === AD, "still off after the fail-open time");
  assert(r.fetchCalls === 2, "each fetch reached the network once: " + r.fetchCalls);
});

Deno.test("Spotify prelude: no flag port at all: fail-open to on after 250 ms", async () => {
  const r = await run("none");
  assert(r.settledAt >= 240 && r.settledAt < 1000, "waited for the fail-open: " + r.settledAt);
  assert(r.checkAtLoad === false, "sync hook passes through before");
  assert(isClip(r.earlyAdUrl) && r.checkAfterFlag === true && isClip(r.lateAdUrl), "on after the fail-open");
});
