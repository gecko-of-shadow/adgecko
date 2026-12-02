# To do

Last update: 2026-12-01, fake replies (Part A of `docs/proposals/stand-ins.md`) built and held; owner decisions 26 to 42 added.

## Where it stands

- **Last release:** [v0.3.7](https://github.com/gecko-of-shadow/adgecko/releases/tag/v0.3.7), from commit `cc3e764`. Assets: `adgecko-0.3.7.zip` and `adgecko-0.3.7.zip.sha256`. The release before: v0.3.6 (`5cd4ab6`).
- **A/B test on 2026-11-20 (signed out, Chrome for Testing):** no YouTube regression of 0.3.7 against 0.3.6 was found. The numbers are in `docs/youtube-ab-test-2026-11-20.md`.
- **UNVERIFIED:** the behaviour of 0.3.7 in the owner's signed-in Chrome.
- **YouTube spinner of 4 to 12 s before play:** accepted by the owner on 2026-11-27. It is YouTube's server-side wait. See `docs/youtube-slow-start.md`.
- **Not released:** `main` has the changes of PRs 22 to 26, 31, 32, 34 to 40 and 42 after v0.3.7. See `CHANGELOG.md`, section "Unreleased".
- **cnn.com request loop:** with Adgecko, a cnn.com page repeats a blocked `brightline.tv` request thousands of times in 15 s. The fix (fake replies) is in the repository but held: no manifest entry loads it. It waits for owner decisions 26 to 29 (section 2).
- **Waiting for the owner's merge:** PRs 30 and 33 (PRs 31 and 32 merged on 2026-11-27). PR 30 (the **Something broke?** test) needs the cnn.com popup check first: the owner saw the popup not open on cnn.com on 2026-11-23. PR 33 is stacked on PR 30.

## Next steps

### 0. Test 0.3.7 on YouTube, signed in (only the owner can do this)

The automatic test was not signed in. The black screen of 6 to 21 s (`CHANGELOG.md`, section 0.3.7) was seen on a signed-in account; no click in the automatic chain test had it. The suspect that the automatic test could not reach (A) acts only after all recovery steps fail on one video.

- [ ] In your own Chrome, signed in: open the Adgecko settings page and tick **YouTube start times**, **Record how long each YouTube video takes to start** (one time; it is off by default).
- [ ] Watch YouTube as usual, then use Settings, YouTube start times, Copy as text and send it.
- Note: only builds with this log (`main` after the "YouTube start times" change) record. v0.3.6, v0.3.7 and the `adgecko-ab` folders (`v036`, `noA`) do not have it, so the log shows the waits of the current build only. A comparison with 0.3.6 or noA needs the log in those builds too (not done).
- [ ] Check that the "Experiencing interruptions?" popup does not show in 0.3.7, and that "Link copied to clipboard" still shows after Share, Copy link.

### 0b. Fake replies: the owner's decision, then the switch-on

The script `src/guards/fake-replies.js` is in the repository, but nothing loads it. To switch it on, the owner says yes to decisions 26 to 29 (section 2). Then an agent does these steps in one PR:

- [ ] `git apply docs/proposals/gate-fake-replies.patch docs/proposals/fake-replies-wiring.patch`. Then `git apply --3way docs/proposals/fake-replies-docs.patch` (documents and the codebase map; correct a hunk by hand if it does not apply).
- [ ] The wiring patch sets `HELD` to false in `test/fake-replies-wiring.test.js` and deletes `test/fake-replies-patches.test.js`. By hand: move the item from "Held" to "Added" in `CHANGELOG.md`, and write the date of the decision there, in this file and in the header of the script (`CONVENTIONS.md` section 9). Keep the three patch files as the record or delete them.
- [ ] Run the three commands of `CLAUDE.md`, then `scripts/chrome-live.mjs --only B,F` and look at `B-cnn-fake`, `B-cnn-fake-off` and `F-cnn-fake-allow`.
- [ ] Remove the UNVERIFIED marks that a run on the owner's PC proved (UA1 to UA7 in `docs/proposals/stand-ins.md`).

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
| 3 | Master switch: must it also stop the `ubo-youtube` ruleset? | Yes (Option A), on 2026-11-27. Built in PR 33, stacked on PR 30. Test in real Chrome. |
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
| 26 | Change the frozen `scripts/release-gate.sh` for Part A (fake replies): `docs/proposals/gate-fake-replies.patch`. | Open. Recommended: yes. The patch is not applied. |
| 27 | Fake replies on by default, with the stage A1 table only (3 brightline hosts on cnn.com, discoveryplus.com, hbomax.com). | Open. Recommended: yes. `docs/proposals/fake-replies-wiring.patch` sets it on by default. |
| 28 | Put `fakeReplies` in the popup `FIXABLE` list. | Open. Recommended: no. **Allow this site** turns it off for one site. |
| 29 | Reply body for one-argument lines. | Open. Recommended: empty body, status 200 (the script does this). |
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

Older decisions that are open:

- [x] Block the Twitch ad host `ads.twitch.tv`. Done on 2026-11-20 (PR 24). Test Twitch in real Chrome.
- [ ] The vendored Twitch script has an archived upstream: stay, move to a maintained fork, or own the code (`CONCERNS.md`, H3).
- [ ] The signed threat feed: the feed host (D-1) and the signer (D-7), or a record that the feed stays off.
- [ ] Ideas that are not built: **Allow this site** also allows third-party frames on that page; a default allow list for checkout and login helpers; path filters and generic URL filters.
- [x] Remove `src/rules/cosmetic-sample.json` (172,666 bytes, no reader) from the zip (`CONCERNS.md`, H2). Done on 2026-11-20 (PR 25).

### 3. Before the next list repack

- [x] Storage budget measured on 2026-11-16 (lists downloaded at 20:28 UTC, scratch repack, not committed): peak 8,155,204 bytes. The test limit is 9,000,000 bytes (headroom 844,796) and the quota is 10,485,760 bytes (headroom 2,330,556). The test passed.
- [ ] Before each later repack: run `python3 scripts/pack-filter-lists.py`, then run `test/final-storage-budget.test.js` with the full list cache, and record the peak here.
- [ ] Refresh the public-suffix data with `scripts/build-psl-subset.mjs` (now: Public Suffix List of 2026-11-15).
- [ ] Look at the package size after each repack. Now (2026-11-20, `main` at `40948cc`, after the removal of `cosmetic-sample.json`): 7,646,955 bytes (headroom 353,045).

### 4. Keep an eye on

- [ ] The weekly uBlock Origin YouTube drift check (Mondays 06:00 UTC). A red run means that the upstream filters changed. Then follow `docs/UPDATING-DEPENDENCIES.md`.
- [ ] Twitch ad changes. No upstream correction will come for the vendored script.

### 5. Later

- [ ] **Chrome Web Store:** nothing was submitted. Read [docs/STORE-REVIEW-NOTES.md](docs/STORE-REVIEW-NOTES.md) first.
- [ ] Not covered today: YouTube Music, YouTube Kids, YouTube players in other websites, and ads that are part of the video.
- [x] Correct the header comment of `src/youtube.js` (lines 4 to 8). The owner let the agent decide on 2026-11-27. Done in PR 32 (comment only).
- [x] Apply `docs/proposals/gate-deno-log.patch`. The owner approved it on 2026-11-27. Each gate run now has its own Deno log file.
- [ ] Work through `.planning/codebase/CONCERNS.md`. It is sorted by impact.
