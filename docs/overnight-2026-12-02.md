# Overnight report, 2026-12-02

The owner asked: do the remaining TODO items, run a battery of tests, look for new work on GitHub and in the other AI's copy, and write a report. Nothing was merged, released or deleted.

## Summary

- Five pull requests are open, one per work item: [#45](https://github.com/gecko-of-shadow/adgecko/pull/45) to [#49](https://github.com/gecko-of-shadow/adgecko/pull/49). Each one passed the full Deno suite, the release gate and the privacy check on this PC.
- A test build with #45, #46 and #47 together passed the same checks, the live run in Chrome for Testing (25 PASS, 0 FAIL, 4 SKIP) and the smoke run (7 of 7).
- A review of the 0.3.8 code found five real bugs. Each one was confirmed by two independent checkers and is fixed in #46.
- UNVERIFIED: all of this in the owner's signed-in Chrome.

## New work found

- GitHub: no new commits, pull requests or issues after the release of 0.3.8 (tag `v0.3.8`, release workflow green). The four Android drafts (#18, #19, #28, #29) are unchanged.
- The other AI's copy (read only): uncommitted changes that sync the uBlock Origin YouTube filters, the same task as #45. Its patch strings and generated files are the same as in #45, except for the uAssets commit (one behind) and some comment errors (it names the wrong upstream commit for the change, and one test comment names the wrong old list). #45 is the more complete version (changelog, map). Nothing was copied from it.

## Pull requests

| PR | What | Deno suite | Gate | Privacy |
|---|---|---|---|---|
| #45 | uBlock Origin YouTube filters synced to uAssets `1a9e21a`; two local patches written again. This fixes the red weekly drift check. | 1058 passed, 0 failed | CLEAN | pass |
| #46 | Five bug fixes from the review (see below) | 1062 passed, 0 failed | CLEAN | pass |
| #47 | Public-suffix data from the list of 2026-12-01; the numbers of a scratch list repack | 1058 passed, 0 failed | CLEAN | pass |
| #48 | Stand-in files: measurement harness and headless results (plan PR 5). Nothing ships. | 1066 passed, 0 failed | CLEAN | pass |
| #49 | Proposal only: a cleanup patch for the frozen release gate (concern M6, new owner decision 43) | 1058 passed, 0 failed | CLEAN | pass |

`main` (`3e9f2dc`) before the work: 1058 passed, 0 failed, gate CLEAN, privacy pass.

Merge conflicts (checked with `git merge-tree`): every pair of #45 to #49 conflicts in `CHANGELOG.md` (each adds an "Unreleased" section; keep both sides). #45 and #47 also conflict in `.planning/codebase/STACK.md` (keep the uAssets line of #45 and the public-suffix line of #47). #45 and #50 conflict in `HANDOFF.md` and `TODO.md` (keep #50). A suggested order: #46, #45, #47, #48, #49, then #50. The agent can resolve the conflicts on the owner's word.

## The five bugs (#46)

1. Clipboard guard: `cmd /t:0a /c rundll32 ...` was not refused. The colour switch of `cmd` takes hex digits, and the pattern allowed letters only.
2. Popup: when the 24 hours of a **Test with the ad lists off** ended while the popup was open, a click could drop the test record. The site then stayed allowed with no end.
3. Worker: the end of a list test could undo a popup or settings write made at the same moment. The worker now reads again before it writes, and writes once.
4. Fake replies: with more than 1,000 domains on the **Allow this domain** list, a table host after the 1,000th lost its fake reply but got no allow rule, so the cnn.com request loop came back. Both limits are now 1,000.
5. Fake replies: `open()` again on a reused faked `XMLHttpRequest` gave no `readystatechange` event with `readyState` 1.

Each fix has a test that failed before the fix. An independent reviewer found no problem in the diff. The review reported the worker race twice; one of the two reports got a split vote, the other was confirmed by both checkers.

## Live run (test build with #45, #46 and #47)

Chrome for Testing 155, headless, signed out, throwaway profiles, `scripts/chrome-live.mjs`, all groups:

- 25 PASS, 0 FAIL, 4 SKIP.
- YouTube with the new filters: the first video played after 5.7 s (no ad; without the extension an ad played); five related videos after 2.1 to 3.1 s each (1.6 to 2.1 s without the extension). Share, More and Save worked.
- Twitch and Kick live channels played.
- Ad blocking on foxnews.com and nbcnews.com, the popup on three news sites, **Allow**, **Block again**, **Fix this site**, ordinary sites, the clipboard guard: PASS.
- cnn.com: 109 requests in 15 s with the extension, 125 without; no loop.
- SKIP: `B-cnn` (consent banner), and the three fake-reply checks on cnn.com. In this run cnn.com did not load the brightline script at all, also without the extension, so there was nothing to judge. The two probe requests got the fake reply (status 200, empty) and, with the switch off, were blocked. Thus the fake-reply fixes of #46 were not checked on a live loop.
- The list refresh in the run reported `filters.adtidy.org: HTTP 403` for the AdGuard list. A plain download of the same address from this PC gave 200. Not investigated further; the packed copy of the list stays in use.

Smoke run (`scripts/chrome-smoke.mjs`): 7 of 7 checks passed.

Same-night comparison with `main` (to tell the changes from the sites): the YouTube group ran four times, `main` and the test build in turn.

| Run | First video (with / without the extension) | Five related videos, with the extension |
|---|---|---|
| `main`, 1 | 6.1 s / 2.0 s | 2.2 to 4.3 s |
| test build, 1 | 6.2 s / 2.2 s | FAIL: "no related video found" (both tries) |
| `main`, 2 | 6.0 s / 2.2 s | 1.8 to 4.2 s |
| test build, 2 | 5.9 s / 2.3 s | 2.3 to 3.2 s |

- The first-video time is the same on `main` and the test build: it is the accepted YouTube wait, not the filter sync. The release run on 2026-12-01 had 2.2 s; the wait varies from run to run.
- The one FAIL: the screenshot of that try shows the related videos on the page. The run script did not find them (a YouTube page variant, it seems), so this is a gap in the script, not in the extension. The same build passed this check in two other runs.
- `main` with groups B and F: the same results as the test build, also the three fake-reply SKIPs (cnn.com did not load brightline) and the AdGuard download problem. These come from the sites, not from the pull requests.

Fix 5 of #46 (the `readystatechange` on a second `open()`) was compared with real Chrome for Testing 155 and a local server: a second `open()` fires one event with `readyState` 1 at readyState 2, after DONE, after an abort and inside the abort handlers, and no event while the request waits. That is exactly what the fix does.

## Measurements

- Storage budget (scratch repack of all lists on 2026-12-02 07:55 UTC, not committed): peak 8,236,651 bytes. The test limit is 9,000,000 and the quota 10,485,760. On 2026-11-16 the peak was 8,155,204.
- Package size, as the gate counts it: 7,739,556 bytes on `main` (260,444 under the cap of 8,000,000). A repack plus the public-suffix refresh adds about 45 KB, so about 215 KB would stay. The sum of all 65 shipped files (a different count than the gate's) is 7,826,822 bytes on `main` and about 7,872,400 after a repack (about 128 KB under the cap). Either way the room is small (see decision f).
- The test that is always ignored (concern M2) still fails on the repacked rules (three hosts stay blocked).

## Stand-in measurement (#48)

Headless results, UNVERIFIED in real Chrome. Two of them go against the plan in `docs/proposals/stand-ins.md`:

- U13: stand-in session rules stayed after a reload, after an update of the unpacked copy and after switching the extension off and on. Only a browser restart cleared them.
- U14: `permissions.remove` for all sites is refused ("You cannot remove required permissions"), because the content scripts already match all sites. Owner decision 37 may not work.

The owner steps need a visible window: `node scripts/stand-in-probe.mjs --owner` (with `CHROME_PATH` set).

## Not checked

- Anything in the owner's signed-in Chrome.
- The fake-reply fixes on a live cnn.com loop (the site did not start the loop tonight, also on `main`).
- The gate patch of #49 in a full gate run.
- A real list repack (only a scratch one).

## Decisions for the owner

| No. | Decision | Recommendation |
|---|---|---|
| a | Merge #45 (YouTube filter sync)? | Yes. The live run passed with it. |
| b | Merge #46 (five bug fixes)? | Yes. |
| c | Merge #47 (public-suffix refresh)? | Yes. |
| d | Merge #48 (measurement tool, ships nothing)? | Yes. Then run the owner steps when convenient. |
| e | Owner decision 43: apply the gate cleanup patch of #49? | Yes, in its own pull request with one full gate run. |
| f | Package headroom before the next list repack (about 215 KB left as the gate counts, 128 KB as a full sum): drop `threat-snapshot.json` (333,354 bytes, used only by the dormant feed), or raise the cap? | Decide on the feed first (concern M8); dropping the snapshot gives the most room. |
| g | Release 0.3.9 after a, b and c? | After your signed-in YouTube check. |
| h | Delete the merged branches on GitHub and the local scratch worktrees of this night? | Yes, after the merges. |
