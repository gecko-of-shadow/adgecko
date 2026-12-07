# Handoff

Last update: 2026-12-07 (Twitch: vaft replaces video-swap-new; not released).

## State

- Release 0.3.8: the version on `main` is 0.3.8 (this change). The release is made by the `release` workflow from `main` after this change is merged; see "Next steps" if the tag `v0.3.8` does not exist.
- The release before: [v0.3.7](https://github.com/gecko-of-shadow/adgecko/releases/tag/v0.3.7), from commit `cc3e764`.
- 0.3.8 has PRs 22 to 27 and 30 to 43. No pull request for the extension is open. Open drafts for Android: #18, #19, #28, #29.
- UNVERIFIED: every change of 0.3.8 in the owner's signed-in Chrome. `scripts/chrome-live.mjs` checked the code of 0.3.8 on live sites in Chrome for Testing 155, signed out (see below).
- The weekly uBlock Origin YouTube drift check is red since 2026-11-30: upstream uAssets `461b899` (2026-11-29) changed the payload, and `ARG_PATCHES[0]` and `ARG_PATCHES[1]` of `scripts/sync-ubo-youtube.mjs` matched nothing. 0.3.8 ships the filters of 0.3.7 (`900a2a3`). Branch `fix/ubo-youtube-sync-2026-12` (not merged) has the new patches and a sync to uAssets `1a9e21a`. Not yet tested on YouTube in Chrome.

## Last session (2026-12-07): Twitch player freeze, vaft replaces video-swap-new

The owner reported: Twitch ads freeze the player (0.3.8, release zip loaded unpacked in the owner's Chrome).

Found, in the owner's Chrome with 0.3.8 on live channels:

- Simulated ads (`simulateAds(1)`, `(3)`, then `(0)`): the swap to a backup stream and the way back played with no stall. The script found the player and the player state.
- With all segments marked as ad segments (`allSegmentsAreAdSegments()`): the picture stood still after about 5 s, for the 20 s of the test, and played again about 1 s after the end. The "Blocking ads" label did not show. This is the last step of video-swap-new: no backup stream without ads, thus blank video in place of the ad segments. Its upstream has no correction for it.
- No real ad break came in the test (4 channels). Thus the cause of the owner's report is not proved.

The owner said on 2026-12-07: switch to vaft. Done on branch `feat/twitch-vaft`:

- `src/vendor/vaft.user.js`: TwitchAdSolutions vaft 37.0.0, upstream commit `f8f86706daf90daa534b26bce5b2f01238667d5f`, byte for byte (the git blob id equals the upstream blob). `src/vendor/video-swap-new.user.js` is removed.
- Pins: `scripts/frozen-pins.json`, `scripts/vendor-pins.json`. Gate: the file name, the conflict version literal 24, and the two markers of section 6. `scripts/lib/twitch-vendor.mjs` now accepts only the vaft userscript.
- `manifest.json`, `src/settings/features.js`, the tests, the docs and the codebase map name the new file. `test/twitch-playlist.test.js` is written again for the vaft functions.

Checked: `twitch-playlist`, `vendor-pin`, `fixtures`, `playlist`, `hardening`, `kick`, `youtube` and `twitch-directory-ads` pass in Node with a small stand-in for the Deno test API (the PC of this session has no Deno, Python or ripgrep).

Not checked: the full Deno suite, the release gate and the privacy check on a PC (CI runs them on the pull request). vaft in Chrome. A real ad break with either script.

## Earlier session (2026-12-01, evening): three merges and release 0.3.8

The owner said: merge #43, then #30, then #33, then release 0.3.8.

| PR | What was done before the merge |
|---|---|
| #43 | Fake replies, switched on (owner decisions 26 to 29). See the next section. |
| #30 | `main` merged in, no conflict. `scripts/chrome-live.mjs`: the lists-off rule of the **Fix this site** check needed 20 blocked requests at the start; cnn.com has about 10 since the fake replies stopped its loop, so the check failed although step 2 worked. A third rule covers a quiet page. |
| #33 | Base changed to `main`; the head of #30 merged in. Four `ubo-youtube` worker tests failed after the merge: they waited a fixed 300 ms, and the worker sync is slower since #36 and #37. They now wait on a condition. One real defect found on the way and corrected in `src/general-background.js`: an install, update or browser-start event during a running ruleset write could lose its request for one more write. |

Checked, on each of the three before its merge: the Deno suite (#43: 1028 passed; #30: 1054; #33: 1058; 0 failed on each), the release gate (`VERDICT: CLEAN`), the privacy check, CI, and `scripts/chrome-live.mjs` in Chrome for Testing 155 (headless, signed out, throwaway profiles).

Live run of all groups on the release commit (the folder reports version 0.3.8): 27 PASS, 0 FAIL, 2 SKIP. SKIP: `B-cnn` (consent banner) and `E-twitch` (no playable live channel among 3 tried; Twitch passed in the run on the code of #33 one hour before, where `C-github` gave a bot wall). The release commit also passed the Deno suite (1058 passed, 0 failed), the release gate (`VERDICT: CLEAN`) and the privacy check.

- The popup opened on cnn.com, foxnews.com and nbcnews.com in each run. The owner's cnn.com popup report of 2026-11-23 was not reproduced; the owner did not test it again before the merge of #30.
- cnn.com, run on the release commit: 115 requests in 15 s with the fake replies (131 without the extension); before the fake replies, 11,642. With the switch off: 19,315 requests.
- YouTube, same run: the first video played after 2.2 s; five related videos after 2.1 to 3.3 s each (1.7 to 2.6 s without the extension).

Not checked: the owner's PC and signed-in Chrome; the release zip in real Chrome.

## Earlier session (2026-12-01): fake replies for the cnn.com request loop, built and switched on

Problem: with Adgecko, a cnn.com page repeated a blocked `brightline.tv` request without end (11,642 requests in 15 s on `main` in a run of this session; 129 without the extension). The plan is `docs/proposals/stand-ins.md`, Part A (#42).

The owner said yes to decisions 26 to 29 on 2026-12-01 (gate change; on by default for three sites; not in **Fix this site**; empty reply with status 200).

Built (PR #43, branch `feat/fake-replies-held`, two commits: the held code, then the switch-on):

- `src/guards/fake-replies.js`: a page-world script in the guards entry of the manifest. It answers page `fetch` and `XMLHttpRequest` calls to three blocked brightline hosts with an empty reply, on cnn.com, discoveryplus.com and hbomax.com only. Feature `fakeReplies`, switch **Answer some blocked ad requests in the page**, on by default.
- `scripts/release-gate.sh` has the three approved lines (decision 26). The three patches in `docs/proposals/` are applied and stay as the record.
- `scripts/build-fake-replies.mjs` and `scripts/fake-reply-sources.json` (the table generator; it also writes the host block of `src/settings/flags.js`), four test files, and the live checks `B-cnn-fake`, `B-cnn-fake-off` and `F-cnn-fake-allow` in `scripts/chrome-live.mjs`.
- `scripts/chrome-live.mjs` now gives SKIP, not FAIL, for the two-step **Fix this site** checks on a build without the second step. That step came with PR 30 (merged later the same day).

A review (5 lenses, each checked by a skeptic) confirmed 30 of 32 points (27 without the duplicates). Corrected: see `CHANGELOG.md`. One point changed the design: the user's **Allow this domain** list lifts the network block, so an allowed host must get no fake reply. `src/settings/flags.js` compares the list with the table hosts and sends only the overlap to the page, never the list.

Not corrected (accepted limits, in the header of the script and in `docs/how-it-works.md`): no events on `xhr.upload`; `setRequestHeader` after a faked `send()` does not throw; a list exception that comes with a list refresh is not followed until a release; the open page keeps its fake replies after the extension is switched off, until a reload; a page that gets a flag port before the script can switch the fake replies on for its own requests (the same limit as the page guards). Before the first settings write, `flags.js` uses the defaults (as the other flags do).

Checked: the Deno suite, the release gate (`VERDICT: CLEAN`) and the privacy check on the final commit, and `scripts/chrome-live.mjs --only B,F` in Chrome for Testing 155 (headless, signed out, throwaway profiles). Numbers: see PR #43. cnn.com: 118 requests in 15 s with the fake replies (129 without the extension); with the switch off, 19,320 blocked requests.

Not checked: the owner's PC and signed-in Chrome; discoveryplus.com and hbomax.com (both need an account); the frame rule under YouTube and Kick in real Chrome; the CNN live stream with DRM.

## Earlier session (2026-11-28): live test run and YouTube start-time log

| PR | What it does |
|---|---|
| #39 | An opt-in YouTube start-time log. `src/youtube.js` times each watch-page start; `src/settings/flags.js` keeps the newest 300 entries in `ytStartTimes` (minute, version, kind, wait, ad, popup, timeout; no video id or URL). Off by default. Settings page: **YouTube start times** with the switch, a summary, **Copy as text**, **Download** and **Clear**. |
| #40 | `scripts/chrome-live.mjs`: an automatic live-site run. Two headless Chrome for Testing browsers, one with Adgecko and one baseline, each with a throwaway profile. It writes `report.md`, `report.json` and screenshots. Not in CI. About 8 minutes. |

The owner does not want to run manual tests that the agent can automate. Use `scripts/chrome-live.mjs` before you ask the owner to test in Chrome. Command (Node 22+, Chrome for Testing):

```bash
CHROME_PATH=<chrome-for-testing exe> node scripts/chrome-live.mjs --dir <extension folder> --out <output folder>
```

Results of the run on 2026-11-28 (three runs, the same status for every check): 24 PASS, 1 FAIL, 1 SKIP.
- FAIL `B-cnn-loop`, a real finding: with Adgecko, cnn.com requests the blocked file `cdn-media.brightline.tv/config/v3/1018.json` about 10,000 to 14,000 times in 15 s. Without Adgecko, the page makes about 112 requests in total. Not fixed. A possible fix is a stand-in reply for this file instead of a block.
- SKIP `B-cnn`: cnn.com holds its ads until the consent banner is accepted. The run never clicks a consent wall.
- PASS: the popup on cnn.com, foxnews.com and nbcnews.com in under 1 s (after the load, while the page loads, and while the cnn.com loop runs). This does not reproduce the owner's cnn.com popup report of 2026-11-23; the run uses a clean, signed-out profile.
- PASS: ad blocking on foxnews.com and nbcnews.com, popup Allow, Block again and Fix, ordinary sites, the clipboard guard, YouTube (start, five clicks, buttons), Twitch, Kick, no service worker errors.
- YouTube with Adgecko: the first video played after 6.8 s (2.0 s without); later clicks 1.8 to 4.3 s (about 1.5 s without). This is the accepted slow start.

What the run does not cover: a signed-in profile, a real toolbar click (it uses `chrome.action.openPopup()`), ads on Twitch and Kick (no ad marker in the baseline), ad blocking on cnn.com.

Checked: on #39 and #40, before the merge, the Deno suite (#39: 976 passed, 0 failed), the release gate (`VERDICT: CLEAN`), the privacy check and CI. Independent reviewers checked both; all findings were fixed.

Not checked: the start-time log in real Chrome; the run on the owner's PC.

Leftover folders in the user's temporary folder from the build of #40 (remove them only with the owner's approval): `adgecko-live-2026-11-28T09-00-49`, `adgecko-live-e8O53q`, `adgecko-probe-TFxiLF`, `adgecko-probe-i4HAgL`, `adgecko-probe-jEwWwF`.

## Earlier session (2026-11-27 evening to 2026-11-28): three PRs merged

| PR | What it does |
|---|---|
| #35 | The release gate writes the Deno log of section 5 to its own temporary file for each run (owner approved the gate change). The proposal file `docs/proposals/gate-deno-log.patch` stays as the record. |
| #36 | The 26 commits of a bot branch (`improve/adgecko-2026-11-27`): list exceptions become allow rules, hide rules in frames, clipboard guard patterns, settings and popup changes, a Chrome smoke script. Plus 5 fix commits from a multi-agent review: no allow rule under a `$important` block or for an exception that `$badfilter` withdraws; the frame hide sheet follows the top site's Allow and `$generichide`; fewer clipboard false blocks (`ping -w 1`, Poetry, get-pip); two timing tests wait on a condition; the version is 0.3.7 again (the bot had set 0.3.8 without a release decision). |
| #37 | The packer writes `importantScoped` and `cancelAllow` into `src/rules/packed-cross.json` (8 new AdGuard Base hosts). `applyGeneralState` writes the user's threat allow-domain override first, before the packed ruleset load. `@@||host^$badfilter` also stops the same-host lift. |

Checked: on each PR, before the merge, the Deno suite (#36: 953 passed; #37: 962 passed; 0 failed), the release gate (`VERDICT: CLEAN`), the privacy check and CI. Independent reviewers checked #36 and #37; for #37 they found only nits.

Not checked: any of this in real Chrome; CI on `main` after the last merge.

Known nits (not fixed):
- `onInstalled` writes the threat override two times. This is harmless.
- The `onInstalled` test in `test/threat-allow-before-packed-allows.test.js` also passes with the old order.
- `@@||host^$important,badfilter` also withdraws a plain `@@||host^`, because `$important` is an ignored option. No current list has such a line.
- `scripts/pack-filter-lists.py` has no `--help` and no offline check mode. Any run, also with `--help`, downloads the lists and rewrites `src/rules/`. A review agent did this by mistake in a review worktree and restored the files.

## Earlier session (2026-11-27, afternoon): three owner decisions built

The owner gave three answers on 2026-11-27:

| Item | Answer | Result |
|---|---|---|
| PR 30: an unanswered **Test with the ad lists off** | End it after 24 hours. | The code already did this (`73c462f`). The decision date is recorded (`c1365df`), and `origin/main` is merged into the branch. Not merged: the cnn.com popup failure is still open. |
| Header comment of `src/youtube.js` | The owner let the agent decide. | PR #32 corrects the comment. The SABR backoff, the start-buffer wait and the no-ad flag are off by default (`umpBackoff`, `zeroStartPolicies`, `noAdFlag` are false), with or without the uBO layer. Comment only. `src/youtube.js` is not a frozen file: it is not in `PLAYBACK_FILES` or in `scripts/frozen-pins.json`. |
| Owner decision 3: master switch | Yes (Option A). | PR #33, stacked on #30. The master switch now also disables the static `ubo-youtube` DNR ruleset. The lists switch and a per-site Allow do not change it. `onInstalled` and `onStartup` write the state again. |

Also: the owner approved `docs/proposals/gate-deno-log.patch` on 2026-11-27, and it is applied to the gate. Each gate run now writes its Deno log to its own temporary file.

Checked, on each branch: the Deno suite (PR 30: 932 passed; #32: 906 passed; #33: 936 passed; 0 failed on each), the release gate (`VERDICT: CLEAN`) and the privacy check. For #33: the new tests failed before the code change and pass after it, and three independent reviewers found no blocker. The proposal patch applies with `git apply --check`.

Not checked: any of these changes in real Chrome; the `ubo-youtube` state after a real extension update; YouTube in the mixed state (uBO scriptlets on, network rules off).

Known gap in #33: when the write of the ruleset fails, no timer retries it. The next sync (worker start, a settings change, install, update or browser start) tries again.

Flaky runs, seen under load (other Deno runs were active on the PC): one full Deno run on #33 and one on this handoff branch each had 3 failures. On #33 the build agent traced them to an uncaught timer error in `test/race.test.js`; the names of the second run's failures were not read. Each rerun passed. The 6 ignored tests depend on the environment (list cache, zip tool, gate tools, Windows).

## Earlier session (2026-11-27, morning): YouTube slow start

YouTube's server sends a "wait" reply (4,000, 8,800 or 12,000 ms) on a direct watch load when the ad is removed. The owner accepted the wait. Details: `docs/youtube-slow-start.md` (PR #31). The raw bench data is in `adgecko-ab/slow-start-2026-11-27`, outside the repository; it holds video links with network addresses, so do not copy it into the repository.

## Open

- Worktrees: the worktrees of this session and of merged work were removed on 2026-12-01 with the owner's approval (`adgecko-wt-fakeheld`, `adgecko-wt-fakewired`, `adgecko-wt-fakereplies`, `adgecko-wt-pr30`, `adgecko-wt-pr33`, `vendor-deps-check-6e4068`, and `v036` and `v037` in `adgecko-ab`). `adgecko-wt-rel` (the release branch) is removed after the release; if it is still there, remove it. Their local branches stay. Kept: the three Android worktrees in `.claude/worktrees/` (open drafts) and `adgecko-api-job/repo`.
- The owner's Chrome loads the folder `adgecko-api-job/repo` unpacked. It is on the old branch `api-job/site-breakage` (before the merge of `main`), so it does not have the fake replies. To run 0.3.8 there: switch that folder to `main`, or load the release zip.
- Local only: the branches `feat/fake-replies` (test build of 2026-11-28, superseded by #43) and `wip/fake-replies-wired`, and the folders `adgecko-ab` (bench data) and `adgecko-test-fakereplies`. Remove them only with the owner's approval.
- Merged branches that are still on GitHub: those of PRs 21 to 27 and 30 to 43. Remove them only with the owner's approval.

## Next steps

0. Twitch: read the CI result of the vaft pull request. The owner: load the branch in Chrome and watch a live channel through one real ad break (`TODO.md`, section 4).
1. If the tag `v0.3.8` does not exist: run the `release` workflow on `main` (Actions, release, Run workflow) and read its log.
2. The owner: load 0.3.8 in the signed-in Chrome. Tick **YouTube start times** in Settings, watch YouTube as usual, then send **Copy as text** (`TODO.md`, section 0). Try the popup on cnn.com.
3. Sync the uBlock Origin YouTube filters (the drift check is red): write the two local patches for the new upstream payload, then test YouTube.
4. Open owner decisions: 30 to 42 (a wider reply table; stand-in files) and the older ones in `TODO.md`, section 2.
