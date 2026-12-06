# To do

Last update: 2026-12-01, release 0.3.8 (PRs 43, 30 and 33 merged).

## Where it stands

- **Release 0.3.8 (2026-12-01):** PRs 22 to 27 and 30 to 43. Assets: `adgecko-0.3.8.zip` and `adgecko-0.3.8.zip.sha256`. The release before: [v0.3.7](https://github.com/gecko-of-shadow/adgecko/releases/tag/v0.3.7) (`cc3e764`).
- **Tested:** `scripts/chrome-live.mjs` in Chrome for Testing 155, signed out, on 2026-12-01, on the release commit: 27 PASS, 0 FAIL, 2 SKIP (cnn.com ads behind the consent banner; no live Twitch channel found).
- **UNVERIFIED:** the behaviour of 0.3.8 in the owner's signed-in Chrome.
- **YouTube spinner of 4 to 12 s before play:** accepted by the owner on 2026-11-27. It is YouTube's server-side wait. See `docs/youtube-slow-start.md`.
- **cnn.com request loop:** stopped by the fake replies (owner decisions 26 to 29 of 2026-12-01).
- **Merged on 2026-12-01 on the owner's word:** PR 43, PR 30 (the **Something broke?** test) and PR 33 (master switch). The cnn.com popup report of 2026-11-23 was not reproduced in any automatic run and was not tested again by the owner.

## Next steps

### 0. Test 0.3.8 on YouTube, signed in (only the owner can do this)

The automatic test was not signed in. The black screen of 6 to 21 s (`CHANGELOG.md`, section 0.3.7) was seen on a signed-in account; no click in the automatic chain test had it. The suspect that the automatic test could not reach (A) acts only after all recovery steps fail on one video.

- [ ] In your own Chrome, signed in: open the Adgecko settings page and tick **YouTube start times**, **Record how long each YouTube video takes to start** (one time; it is off by default).
- [ ] Watch YouTube as usual, then use Settings, YouTube start times, Copy as text and send it.
- Note: only builds with this log (`main` after the "YouTube start times" change) record. v0.3.6, v0.3.7 and the `adgecko-ab` folders (`v036`, `noA`) do not have it, so the log shows the waits of the current build only. A comparison with 0.3.6 or noA needs the log in those builds too (not done).
- [ ] Check that the "Experiencing interruptions?" popup does not show, and that "Link copied to clipboard" still shows after Share, Copy link.
- [ ] On cnn.com: open the popup. If it does not open (the report of 2026-11-23), record the Chrome version and the other extensions that are on.

### 0b. Fake replies: check in real Chrome

The owner said yes to decisions 26 to 29 on 2026-12-01. The fake replies are on by default.

- [ ] Run `scripts/chrome-live.mjs --only B,F` before a release and look at `B-cnn-loop`, `B-cnn-fake`, `B-cnn-fake-off` and `F-cnn-fake-allow` (last run on 2026-12-01: all PASS).
- [ ] The owner, optional: open a cnn.com article in the signed-in Chrome with this build. In DevTools, Network, filter `brightline`: after the first second, no new request shows. Then try the popup on cnn.com again (the PR 30 popup report of 2026-11-23).
- [ ] Remove the UNVERIFIED marks that a run on the owner's PC proved (UA1 to UA7 in `docs/proposals/stand-ins.md`).

### 0c. Spotify audio ads: decide, then test signed in

Built on 2026-12-05, held: branch `feat/spotify-ads-held`. The local branch `wip/spotify-wired` is the same code with the two proposal patches applied; load that folder unpacked to test. The tester needs Chrome with a free Spotify account signed in (a Premium account gets no ads). The owner or another tester can do this.

- [ ] Owner decision 44: apply `docs/proposals/gate-spotify.patch` (three places in `scripts/release-gate.sh`: the file in `REQUIRED`, the file and its meta file in `ALLOWED_RE`, the file in the no-extension-API list) and `docs/proposals/spotify-wiring.patch`.
- [ ] Test: open `open.spotify.com`, play a playlist until an ad slot comes (often after 15 to 30 minutes, or after some skips). Good: no ad is heard and the next song starts within some seconds. Bad: an ad plays, or the player stops and does not go on.
- [ ] If the player stops: record what the player shows, then turn off **Spotify: skip audio ads in the web player (uBlock Origin scriptlets)** in Settings and say if the next ad slot plays normally. In DevTools, Network, filter `track-playback` and `storage-resolve` and save the list of requests around the stop (no reply bodies are necessary).
- [ ] After a recorded stop: build a checker that sees a stopped player after a replaced ad and recovers (owner request of 2026-12-05). Not built: without a real stop, the detection would be a guess.
- [ ] Remove the UNVERIFIED marks that the test proved.

### 1. Test 0.3.6 by hand

- [ ] Test in your own Chrome, with `adgecko-0.3.6.zip` or the unpacked `main`:
  - YouTube: a video starts; menus, Share and Save open after an "Experiencing interruptions?" toast; a premiere page is not reloaded.
  - Twitch (live stream) and Kick.
  - One news site, Gmail, GitHub and one React site: the page is complete and ad boxes are hidden.
  - Clipboard guard: a copy on an ordinary site gives plain text; Ctrl+C on your own selection works.
  - Popup: **Fix this site**, **Allow this site**, **Block again**, **Undo fix**.
- [ ] If a test fails: roll back to v0.3.5 (`CHANGELOG.md`, section 0.3.5, "Roll back") and record the failure here.
- [ ] After the tests, remove the UNVERIFIED marks that the tests proved.
- [ ] The weekly uBlock Origin drift job runs for the first time with explicit permissions on Monday. Look at its result.

### 2. Owner decisions

The numbers 1 to 25 are the numbers in `docs/review-2026-11-16/RESULTS.md`, section "Owner decisions open". That file has the details. The numbers from 26 on belong to `docs/proposals/stand-ins.md` (fake replies and stand-in files), section 4.

| No. | Decision | State |
|---|---|---|
| 1 | Apply the Kick corrections in `docs/proposals/kick-0.3.5-fixes.patch`? | Done on 2026-11-20 (PR 26). Test on kick.com in real Chrome. |
| 2 | Accept the content pins in `scripts/frozen-pins.json`. | Done in 0.3.6. Confirm. |
| 3 | Master switch: must it also stop the `ubo-youtube` ruleset? | Yes (Option A), on 2026-11-27. Done in 0.3.8 (PR 33). Test in real Chrome. |
| 4 | YouTube players that are embedded in other websites. | Documented as not covered. |
| 5, 7 | EasyList licence option (CC BY-SA 3.0 or GPL-3.0-or-later). The project `LICENSE` in the zip. | Done on 2026-11-20 (PR 23): GPL-3.0-or-later; `LICENSE` ships as `src/LICENSE.txt`. |
| 6 | Peter Lowe list terms ("non-commercial"). | Open since 0.3.4. |
| 8 | Cross-list `@@` exceptions. | Recommendation: keep the same-host rule and add a note to the docs. |
| 9, 19 | Cosmetic storage layout. Repack `cosmetic-rules.json` and measure the storage budget. | The budget was measured: see item 3 below. The repack is not committed. |
| 10 | Pop-up guard for links, forms and child frames. | Not changed. Documented as out of scope. |
| 11, 12 | Release gate tests in parallel. A reproducible zip with Windows `tar.exe`. | The gate stays serial. Only the Info-ZIP path is reproducible. |
| 13, 14, 15 | Clipboard guard: plain-text copies on ordinary sites, the 500 ms timing limit, the two limits that stay. | In 0.3.6. Accept or change. |
| 16 | `ubo-youtube-network.json` blocks `ads.youtube.com`, which the stream-host registry lists. | Done on 2026-11-20 (PR 22): a named exception in the test. |
| 17, 22 | YouTube with the uBlock Origin layer: a toast with plain text is not hidden; CSS rules for more ad nodes. | Open. |
| 18 | Feed: no serial reset when a kill is released. | Accept. |
| 20 | The second, one-shot alarm `gecko-refresh-retry`. The 2026-11-02 decision named one alarm. | In 0.3.6. Confirm. |
| 21 | The order of `document_start` scripts was measured only in headless Chromium. | Measure in Chrome on the PC. |
| 23 | The list `REGIONAL_WILDCARD_BASES` (12 entries) in `scripts/build-psl-subset.mjs`. | Check. |
| 24 | Upstream defect in TwitchAdSolutions 1.55: the ad tracking-URL rewrite has no effect. | Recorded by a test. No action is possible in the frozen file. |
| 25 | `src/vendor/LICENSE-uBlock.md` shows `deno run -A` for the sync. | Not changed, because the file ships in the zip. |
| 26 | Change the frozen `scripts/release-gate.sh` for Part A (fake replies): `docs/proposals/gate-fake-replies.patch`. | Yes, on 2026-12-01. The patch is applied. |
| 27 | Fake replies on by default, with the stage A1 table only (3 brightline hosts on cnn.com, discoveryplus.com, hbomax.com). | Yes, on 2026-12-01. On by default. |
| 28 | Put `fakeReplies` in the popup `FIXABLE` list. | No (the recommended answer), on 2026-12-01. **Allow this site** turns it off for one site. |
| 29 | Reply body for one-argument lines. | Empty body, status 200 (the recommended answer), on 2026-12-01. |
| 30 | Widen the reply table: stage A2 (8 hosts, 428 page domains), stage A3 (3 hosts, 47 page domains, needs a gate exemption). | Open. Recommended: A2 after stage A1 ran in a release; A3 not now. |
| 31 | Build Part B (stand-in files) after Part A? | Open. Recommended: the measurement PR (PR 5 of the plan) now; decide later. |
| 32 | Change the frozen gate for Part B: `docs/proposals/gate-stand-ins.patch`. | Open. Only after PR 5 settles U1, U3 and U11. |
| 33 | Add `optional_host_permissions` `http://*/*`, `https://*/*`. | Open. |
| 34 | Stand-in files off by default. | Open. Recommended: off. |
| 35 | Copy uBlock Origin resource files (media, shims). | Open. |
| 36 | `use_dynamic_url` for the stand-in files. | Open. Decide after PR 5 measured U2 and U8. |
| 37 | Call `permissions.remove` when the stand-in switch goes off. | Open. |
| 38 | Gate tracker-name scan for the shims: an exemption by path and SHA-256. | Open. |
| 39 | `redirect=` on hosts that Adgecko does not block today (122 filters). | Open. Recommended: no. |
| 40 | Exclude the stream-site pages from every stand-in rule. | Open. Recommended: yes. |
| 41 | `google-ima.js` on `imasdk.googleapis.com` (116 filters). | Open. Stage 3 only. |
| 42 | Hold the stand-in rules as session rules that the worker adds from a packed file. | Open. |
| 44 | Spotify audio ads: the gate change and the wiring of the uBlock Origin Spotify port (section 0c). The owner said "build it" on 2026-12-05, with the gate line as a proposal. Package: 58,467 bytes more (7,802,239 wired; 197,761 left to the limit). | Open. Recommended: yes, after one signed-in test. |

Older decisions that are open:

- [x] Block the Twitch ad host `ads.twitch.tv`. Done on 2026-11-20 (PR 24). Test Twitch in real Chrome.
- [ ] The vendored Twitch script has an archived upstream: stay, move to a maintained fork, or own the code (`CONCERNS.md`, H3).
- [ ] The signed threat feed: the feed host (D-1) and the signer (D-7), or a record that the feed stays off.
- [ ] Ideas that are not built: **Allow this site** also allows third-party frames on that page; a default allow list for checkout and login helpers; path filters and generic URL filters.
- [x] Remove `src/rules/cosmetic-sample.json` (172,666 bytes, no reader) from the zip (`CONCERNS.md`, H2). Done on 2026-11-20 (PR 25).

### 3. Before the next list repack

- [x] Storage budget measured on 2026-11-16 (lists downloaded at 20:28 UTC, scratch repack, not committed): peak 8,155,204 bytes. The test limit is 9,000,000 bytes (headroom 844,796) and the quota is 10,485,760 bytes (headroom 2,330,556). The test passed.
- [x] Storage budget measured again on 2026-12-02 (lists downloaded at 07:55 UTC, scratch repack of `main` at `3e9f2dc`, not committed): peak 8,236,651 bytes. Headroom to the test limit: 763,349 bytes. Headroom to the quota: 2,249,109 bytes. The test passed.
- [ ] Before each later repack: run `python3 scripts/pack-filter-lists.py`, then run `test/final-storage-budget.test.js` with the full list cache, and record the peak here.
- [ ] Refresh the public-suffix data with `scripts/build-psl-subset.mjs` at each repack. Last refresh on 2026-12-02 (UTC): Public Suffix List `VERSION 2026-12-01_11-48-35_UTC`, commit `5859c65`, downloaded at 07:48 UTC. 5,500 ICANN and 3,253 private suffixes (before: list of 2026-11-15, 5,497 and 3,185). No host of the packed rules is newly refused.
- [ ] Look at the package size after each repack. Now (2026-11-20, `main` at `40948cc`, after the removal of `cosmetic-sample.json`): 7,646,955 bytes (headroom 353,045).
  - On 2026-12-02 (the 65 files of the list that `scripts/lib/package_files.py` derives, bytes as committed with LF): `main` at `3e9f2dc` 7,826,822 bytes (headroom 173,178). With the PSL refresh of 2026-12-02: 7,827,963 bytes (headroom 172,037). The scratch repack of 2026-12-02 (not committed, old PSL): about 7,871,261 bytes (headroom about 128,739).

### 4. Keep an eye on

- [ ] The weekly uBlock Origin YouTube drift check (Mondays 06:00 UTC). A red run means that the upstream filters changed. Then follow `docs/UPDATING-DEPENDENCIES.md`.
  - Red since 2026-11-30: upstream uAssets `461b899` (2026-11-29) changed the payload; `ARG_PATCHES[0]` and `ARG_PATCHES[1]` of `scripts/sync-ubo-youtube.mjs` matched nothing. 0.3.8 ships the filters of 0.3.7. Branch `fix/ubo-youtube-sync-2026-12` has the new patches and a sync to uAssets `1a9e21a`. Open: test YouTube in Chrome, then merge.
- [ ] The same weekly job also checks the Spotify port (`src/vendor/ubo-spotify.js`). A red run there: follow `docs/UPDATING-DEPENDENCIES.md`, section "The Spotify port".
- [ ] Twitch ad changes. No upstream correction will come for the vendored script.

### 5. Later

- [ ] **Chrome Web Store:** nothing was submitted. Read [docs/STORE-REVIEW-NOTES.md](docs/STORE-REVIEW-NOTES.md) first.
- [ ] Not covered today: YouTube Music, YouTube Kids, YouTube players in other websites, and ads that are part of the video.
- [x] Correct the header comment of `src/youtube.js` (lines 4 to 8). The owner let the agent decide on 2026-11-27. Done in PR 32 (comment only).
- [x] Apply `docs/proposals/gate-deno-log.patch`. The owner approved it on 2026-11-27. Each gate run now has its own Deno log file.
- [ ] Work through `.planning/codebase/CONCERNS.md`. It is sorted by impact.
