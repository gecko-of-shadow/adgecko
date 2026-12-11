# Concerns: technical debt, risks and stale items

Analysis date: 2026-11-16
Commit: 5cd4ab6 (version 0.3.6)

This document lists the known concerns, sorted by impact. Each item gives what, evidence and a suggested action.
Open owner decisions are in `TODO.md`. This document does not repeat them.
UNVERIFIED: all behaviour in Chrome. No statement here was proven on the owner's PC.

## 1. Summary

| ID | Concern | Impact |
|---|---|---|
| H1 | Storage quota headroom is small, and CI does not measure it | High |
| H2 | Package size is 3.8 % below the release gate cap | High |
| H3 | The vendored Twitch script is a large file from a fork, with an `eval` call | High |
| H4 | YouTube response patching depends on upstream shapes | High |
| H5 | 0.3.6 changes behaviour in many places, and no live test was done | High |
| H6 | The Twitch break pool rests on a Twitch rule that was measured on one day | High |
| M1 | Stream-site host lists exist in many files | Medium |
| M2 | One test is always ignored | Medium |
| M3 | Legacy storage mirrors and migrations stay in the code | Medium |
| M4 | Storage key strings are repeated in several files | Medium |
| M5 | Very large files and functions | Medium |
| M6 | Release gate: hard-coded values, lines that pass with no check, old comments | Medium |
| M7 | Page-world scripts: known limits | Medium |
| M8 | The signed feed is dormant, but its code and data ship | Medium |
| M9 | Public-suffix data and hand-kept platform lists have no refresh schedule | Medium |
| L1 | A retired workflow stays in the repository | Low |
| L2 | Old documents and image folders (done: deleted) | Low |
| L3 | References to a file that is not in the repository | Low |
| L4 | Generated `src/rules/README.md` and `meta.json` hints are old | Low |
| L5 | Small duplicates and one wrong workflow comment | Low |

Section 5 lists items that were checked and are not a concern now.

## 2. High impact

### H1. Storage quota headroom is small, and CI does not measure it

- **What.** The extension stores parsed lists in `chrome.storage.local`. The quota is 10,485,760 bytes. The manifest does not request `unlimitedStorage`, and the gate forbids it.
- **Evidence.** `CHANGELOG.md` (0.3.5) gives a fresh-install peak of approximately 8.1 MB. `test/final-storage-budget.test.js` permits a peak of 9,000,000 bytes, but it is ignored without a full list cache, thus CI never runs it. Measured on 2026-11-16 for 0.3.6, with the lists downloaded at 2026-11-16 20:28 UTC (scratch repack, not committed): peak 8,155,204 bytes. That is 844,796 bytes below the test limit and 2,330,556 bytes below the quota.
- **Measured again** on 2026-12-02, with the lists downloaded at 07:55 UTC (scratch repack of `main` at `3e9f2dc`, not committed): peak 8,236,651 bytes. That is 763,349 bytes below the test limit and 2,249,109 bytes below the quota.
- **Impact.** The upstream lists grow. If the peak goes above the quota, each refresh fails with a quota error and the lists become old. No automatic check finds the problem before a release.
- **Action.** Run `scripts/pack-filter-lists.py`, then run the budget test with the full cache before each release, and record the peak in `TODO.md`. Do not add new stored list data before a decision about an IndexedDB store.

### H2. Package size is 3.8 % below the release gate cap

- **What.** The gate fails when the package is larger than 8,000,000 bytes. On 2026-11-20 the derived package list has 64 files and 7,732,410 bytes (with `src/LICENSE.txt`). The headroom is 267,590 bytes. Before the removal of `cosmetic-sample.json`, the list had 65 files and 7,905,076 bytes.
- **Measured again** on 2026-12-02: the derived list has 65 files. `main` at `3e9f2dc` is 7,826,822 bytes (headroom 173,178). A scratch repack of that day (not committed) gave about 7,871,261 bytes (headroom about 128,739).
- **Measured again** on 2026-12-07, with the vaft stream script (316,646 bytes; the file before it was 51,556 bytes): the derived list has 66 files and 8,116,018 bytes. The cap in the gate is now 8,500,000 bytes (headroom 383,982). This is the third increase of the cap.
- **Measured again** on 2026-12-08, with the URL rules (owner decision 45): the derived list has 66 files and 10,306,742 bytes. The cap in the gate is now 11,000,000 bytes. This is the fourth increase of the cap. `src/rules/general-network.json` is 7,276,301 bytes: about 2.4 MB of URL rules, and the hosts-list sites as third-party entries; the pack leaves out 12,311 whole-domain entries that a parent entry covers.
- **Measured again** on 2026-12-08 for 0.3.21, with HaGeZi Fake in the threat tier (owner decision 47; threat-only, so its hosts are packed in `threat-network.json` and `threat-snapshot.json` but not in the list rules): 66 files and 10,757,369 bytes, headroom 242,631 to the 11,000,000 cap. `threat-network.json` is 590,692 bytes and `threat-snapshot.json` 537,624 bytes (26,062 hosts). The pack also added the 1,106 ad landing page entries of 0.3.15 to the list rules.
- **Measured again** on 2026-12-09 for 0.3.29 (owner decision 48): `threat-snapshot.json` is no longer packed and `src/general/list-store.js` is new: 66 files and 10,243,884 bytes, headroom 756,116 to the 11,000,000 cap.
- **Evidence.** Before 0.3.13, `src/rules/general-network.json` was 5,168,730 bytes. `src/rules/threat-snapshot.json` (333,354 bytes) is used only when the feed is configured (M8). The gate comments record that the cap was increased two times.
- **Impact.** The next list repack can make the gate fail. A cap that moves with each release does not catch a runaway pack.
- **Action.** RESOLVED on 2026-11-20 (owner decision): `src/rules/cosmetic-sample.json` (172,666 bytes, no reader) is deleted. The packer does not write it, and it is not in the package list or in the gate. OPEN: make a decision about the snapshot. Then set the cap from the measured size plus a fixed margin.

### H3. The vendored Twitch script is a large file from a fork, with an `eval` call

- **What.** `src/vendor/vaft.user.js` is TwitchAdSolutions vaft 68.19.1 of the fork `Helli24/TwitchAdSolutions` (upstream commit of 2026-12-07), copied byte for byte: 316,646 bytes and 4,512 lines. Until 0.3.10 the file was video-swap-new 1.55 of the archived project `pixeltris/TwitchAdSolutions` (51,556 bytes).
- **Evidence.** The file contains `eval(workerString)` and one `innerHTML` write. It runs in the MAIN world in all Twitch frames, and the user cannot switch it off (`twitchPlayer`, `apply: "always"`). It copies session headers of the page into its requests to Twitch. It asks Twitch for backup streams as other player types and platforms. It gives its replacements of `fetch` and `XMLHttpRequest.open` a `toString` that reads as native code. It can reload the page (once in 10 minutes for a tab, when Twitch's player worker started before the script). It has an update check to `raw.githubusercontent.com`; `src/twitch-vendor-prelude.js` switches that off. The fork changes often (version 68.19.1 is from the day of the switch).
- **Impact.** Each update of this file needs a code review of a large change. A review of the whole file (4,512 lines) was not done for the switch: the switch has a text scan (`eval`, `innerHTML`, hosts, `chrome.*`, `sendBeacon`, `new Function`), a read of the request, storage and reload code, and tests of the playlist code and of the update check. The `eval` call is a risk for a store submission (`docs/STORE-REVIEW-NOTES.md`).
- **Action.** DONE (owner request of 2026-12-07): moved from the archived copy to the maintained fork. OPEN: a full code review of the file before a store submission. OPEN: a live comparison on a real midroll (see `HANDOFF.md`).

### H4. YouTube response patching depends on upstream shapes

- **What.** Two layers change YouTube data in the page world: the generated uBlock Origin layer and `src/youtube.js`, which replaces `fetch`, XHR methods and `JSON.parse` of the page.
- **Evidence.** The local patches in `scripts/sync-ubo-youtube.mjs` are text replacements. The weekly drift job only becomes red. It opens no issue. `CHANGELOG.md` records that one uAssets change already made a new local patch necessary.
- **Impact.** A YouTube change or an upstream filter change can break playback or let ads through, and a person must see the red job.
- **Action.** DONE (site-breakage job, 0.3.8): a patch that matches nothing now stops the sync with an error before it writes a file (`unmatchedPatchErrors`, test in `test/ubo-youtube.test.js`). OPEN: do a manual YouTube test before each release. Split `src/youtube.js` only together with tests, because many tests read its source text.

### H5. 0.3.6 changes behaviour in many places, and no live test was done

- **What.** 0.3.6 has the corrections of 25 work packages. `CHANGELOG.md` says: no item was tested on the owner's PC or on live sites.
- **Evidence.** Changes that a user can see: copies on ordinary sites are plain text only, the hide rules use an adopted style sheet, each list is downloaded again one time (`PARSER_VERSION` 5), a second alarm exists, the flag channel closes earlier. Some checks ran in headless Chromium only. The 0.3.6 workflow changes did not run on GitHub before the merge.
- **Impact.** A regression on a live site (YouTube, Twitch, Kick, Gmail, a React site) is possible and no test finds it.
- **Action.** Do the manual tests in `TODO.md` before the release, and record the results. Remove the UNVERIFIED marks only after a run on the owner's PC.

### H6. The Twitch break pool rests on a Twitch rule that was measured on one day

- **What.** Since 0.3.16 `src/twitch-vendor-prelude.js` keeps 20 prepared stream sessions for the watched channel and shows the live stream from them during an ad break. This works because a session that was opened and read before a break, and then left alone, answers its next read in the break with a clean playlist.
- **Evidence.** `docs/twitch-ad-breaks-2026-12.md`: raw requests in about 19 real ad breaks and the real player in real breaks, all on 2026-12-08, one connection, not signed in. Twitch does not document this rule and can change it. The pool also depends on three things of the vendored script (`src/vendor/README.md`): the worker text contains `hookWorkerFetch`, the worker asks for playlists with `fetch` and a string address, and the token query hash.
- **Impact.** If Twitch closes the gap, the pool gives nothing: a prepared session has ads, the pool stops for that break after two such reads, and the picture stops for the length of the break as before 0.3.16. The cost then: for a watched stream about 60 requests to Twitch each 8 minutes (three for each session) with no use. If Twitch counts such sessions against a viewer, the effect is not known.
- **Action.** OPEN: the installed build in the owner's signed-in Chrome (`TODO.md`, section 0c). OPEN: when the console line "prepared streams have ads in this break" shows in each break for a week, measure again or take the pool out. The page switch `gk.twitch.breakPool` is gone since 0.3.29 (audit of 0.3.28, MEDIUM-02: any page script could write it); a run without the pool needs a test build.

## 3. Medium impact

### M1. Stream-site host lists exist in many files

`STREAM_SITES` in `src/settings/features.js` (17 hosts) is "the one list". These copies exist:

| Copy | Guard |
|---|---|
| Three `exclude_matches` blocks in `manifest.json` (kept by hand, no generator) | `test/settings.test.js`, `test/guards.test.js` |
| `NEVER_BLOCK_SUFFIXES` in `src/general/update.js` and in `scripts/pack-filter-lists.py` | `test/settings.test.js` |
| `SUFFIX` and `EXACT` in `src/threat/protected-hosts.js` | `test/settings.test.js` |
| `SITE_DOMAINS`, `VIDEO_CDN_DOMAINS` and `STREAM_SITES_NOT_ALLOWED` in `scripts/merge-dnr-rules.py` | The merger reads `STREAM_SITES` from `src/settings/features.js` and stops before it writes when a host is missing on either side (`check_stream_hosts`). `test/dnr.test.js` runs the same check and reads the merger lists from `dnr-merge-meta.json` (no own copy). |
| Host fragments for the URL scan in `scripts/release-gate.sh` | None |
| `test/fixtures/stream-hosts.txt` | Read by two tests |

- The merger lists (6 site hosts and 7 CDN hosts) do not contain `twitchcdn.com`, `ext-twitch.tv`, `kick-streamer.com` and `kickusercontent.com`. `STREAM_SITES` contains them. The merger now names them in `STREAM_SITES_NOT_ALLOWED`. The effect is UNVERIFIED. A move into an allow list changes the shipped rules: it is a decision, not a cleanup.
- **Action.** DONE (site-breakage job, 0.3.8): the merger checks its lists against the one list, so a new stream host stops the packer until somebody gives it a place. OPEN: the gate URL scan (gate: owner approval) and the place of the four hosts above.

### M2. One test is always ignored

- The test and its reason are in `TESTING.md` section 5: the shipped static ruleset has no allow rules for list exceptions below a parent-domain block or with a type scope. Since 0.3.8 the worker adds them as dynamic rules.
- The owner approved the Kick corrections and the `ads.twitch.tv` block on 2026-11-20. `docs/proposals/kick-0.3.5-fixes.patch` is applied to `src/kick.js`. The three Kick tests and the two `ads.twitch.tv` tests are not ignored. The patch stays in `docs/proposals/` as a record.
- **Action.** Remove `ignore: true` after the packer writes these allow rules and the lists are packed again, or record a decision that the gap in the static ruleset stays.

### M3. Legacy storage mirrors and migrations stay in the code

- The keys `generalEnabled` and `generalAllowedOrigins` are derived mirrors of `settings` and `siteOverrides`. Up to 0.3.7, the DNR code and the popup read them. Since 0.3.6, `src/cosmetic.js` reads them only before the migration.
- Migrations that run at each worker start: `migrateLegacy`, the old key `generalListRefresh`, `cosMeta.keys` to `cosKeys`. Each change of `PARSER_VERSION` forces a full download for all users. `RETIRED_LISTS` and `dropRetiredCosmetic` clean data of older builds.
- **Impact.** Two sources hold the same settings. A missed mirror write gives a state where the popup and the rules disagree.
- **Action.** Make the DNR code read `settings` and `siteOverrides` through `GeckoFeatures.resolve`, then remove the mirrors. Write next to each migration the version after which it can be deleted.
- **Done** (site-breakage job, 0.3.8):
  - The DNR code (`applyGeneralState()`, the list refresh, the toolbar icon at start) reads `settings` and `siteOverrides` through `readListsState()` in `src/general-background.js`. It uses `legacyMirror()`, not `resolve()`: `resolve()` is for one host and cannot give the allow list.
  - The popup reads the lists switch from `settings` (`listsOn()`).
  - When `settings` exists, no code reads the mirror values. A stale mirror changes no rule and no popup text (`test/settings.test.js`, `test/popup-allow-page.test.js`). Thus the popup and the rules can no longer disagree because of a mirror value.
  - The rule update still starts from the mirror write (`storage.onChanged`). A failed mirror write in `syncFromSettings()` gives no change event, so the rules keep the old state until the next apply (a popup click, a browser start). The settings page sends no apply message. This part of the impact stays.
  - Each migration names the version that added it and the condition for its deletion: `migrateSettings`/`migrateLegacy`, `migrateListStorage` (`generalListRefresh`) and `RETIRED_LISTS` from 0.3.0; `cosMeta.keys` to `cosKeys` and `dropRetiredCosmetic` from 0.3.5. `PARSER_VERSION` is marked as not a one-time migration. A test checks the comments.
- **Open:**
  - The worker still writes the mirrors. Their storage change is the signal that starts `applyGeneralState()`. Their removal needs a new trigger, and `test/general-race.test.js` and `test/dnr-queue.test.js` pin the present one. Do it after the live test (H5).
  - The cut-off version for each migration is a support policy: an owner decision.

### M4. Storage key strings are repeated in several files

- `settings` and `siteOverrides` are literals in six files. The feed keys, `threatAllowDomains`, `uiTheme` and the list status keys are literals in two or three files each. `src/popup.js` has its own `KEYS` object, because the gate lets `popup.html` load only `popup.js`.
- **Impact.** A typing error in one file gives a silent read of `undefined`. The features then use their defaults, and no error shows.
- **Action.** Add one test that reads the source files and makes sure that each key literal is in one known list.
- **Done** (site-breakage job, 0.3.8): `test/storage-keys.test.js` reads each `.js` file below `src/` (not `src/vendor/`). It finds the key literals in key constants (`*_KEY`, `*_KEYS`, `KEYS`, `KEY_*`, `*_PREFIX`, `PREFIX_*`), in `DEFAULTS` objects, in literal lists of `get`/`remove` calls, in literal objects of `set`/`save` calls and in `changes.<key>`. Each one must be in `KNOWN` or `KNOWN_PREFIXES` (20 keys, 4 prefixes, the keys of `ARCHITECTURE.md` section 9). Each known key must still be in use. A third test proves that the scanner finds a typing error in each form.
- **Limit.** Property access on a stored copy (`stored.<key>`, `patch.<key> = ...`) is not checked: the same form also reads ordinary object fields (for example `patch.lastError` in `src/feed/client.js`).

### M5. Very large files and functions

| File | Lines | Note |
|---|---|---|
| `src/youtube.js` | 2,256 | Two functions of approximately 1,000 and 1,230 lines |
| `scripts/pack-filter-lists.py` | 1,432 | |
| `src/general/update.js` | 1,370 | One closure |
| `src/general-background.js` | 1,248 | |
| `src/guards/clipboard.js` | 1,024 | 0.3.6 added more than 300 lines |
| `scripts/release-gate.sh` | 859 | Inline Python programs |
| `src/kick.js` | 812 | One closure, frozen |

- Duplicated logic in two languages: `convertOptions` (JavaScript) and `convert_options` (Python), with shared cases in `test/fixtures/filter-options-cases.json`.
- **Action.** Do not refactor these files without a need. If a function must change, first add behaviour tests for that part. Many tests read source text.

### M6. Release gate: hard-coded values, lines that pass with no check, old comments

| What | Impact |
|---|---|
| The Twitch conflict version is a literal (`ourTwitchAdSolutionsVersion = 123`). | The update script does not edit the gate. The owner must change the line by hand. |
| Three lines print PASS with no real check ("ad-server names permitted inside src/rules/ only", "youtube malformed JSON covered by deno suite", and the Kick video host line in section 2). | The output looks stronger than the checks are. |
| Old comments ("General-adblock beta (Phase 0)", "YouTube is the beta script", "Manual list Update (popup fetch)"). | They describe an older design. |
| Fixed file names in the system temp folder (`gate-popup.txt`, `gate-danger.txt` and others). The Deno log of section 5 has its own file for each run since 2026-11-27. | Two gate runs at the same time on one machine can mix their results. |
| The Deno tests run two times in CI (job `tests` and gate section 5). | Longer CI time. |

- **Action.** Read the conflict version from `scripts/vendor-pins.json`. Use `mktemp` for all scratch files. Remove or change the PASS lines that do not check. Update the comments.

### M7. Page-world scripts: known limits

Five manifest entries run in the MAIN world. The page can see and change the same JavaScript world.

- A same-origin frame that the clipboard guard has not reached yet has native clipboard methods (injection-timing gap, UNVERIFIED in Chrome).
- The copy event of the context-menu Copy was not tested (UNVERIFIED).
- A page click handler in 500 ms after a selection gesture, and visible but disguised text, can still pass the "user copied it" check (`TODO.md`).
- The flag channel depends on the order of `document_start` scripts. The order was measured only in headless Chromium.
- The pop-up guard checks `window.open` only. Links and forms with `target=_blank` are out of scope.
- **Impact.** The clipboard guard gives a security promise in `README.md`. A user can think that the protection is complete.
- **Action.** Keep the limits in the file headers. Test the UNVERIFIED items in Chrome, then remove the marks.

### M8. The signed feed is dormant, but its code and data ship

- `FEED_ORIGIN` and the key tables are empty. The client returns "dormant" before a fetch. Two decisions are open (D-1, D-7).
- The seven files in `src/feed/` are in the package. `src/rules/threat-snapshot.json` is not, since 0.3.29: when the feed is set up, take it out of `NOT_PACKED` in `scripts/lib/package_files.py` and put it back into the gate's list of required files. The feature `threatFeed` is in the registry, thus the settings page shows a control for a function that does nothing (UNVERIFIED effect).
- **Action.** Make the owner decisions, or record that the feed stays off. If it stays off, think about removal of the snapshot from the package (H2).

### M9. Public-suffix data and hand-kept platform lists have no refresh schedule

- `src/threat/psl.js` is generated from the Public Suffix List of 2026-12-01 (`VERSION 2026-12-01_11-48-35_UTC`, refreshed on 2026-12-02; before: 2026-11-15). `scripts/build-psl-subset.mjs` never fetches, and no workflow runs it.
- The script holds hand-kept lists: 120 platform parents (33 of them single-service), 12 exact shared service hosts and 12 regional wildcard bases.
- **Impact.** A new public suffix or a new shared platform is not protected. One list line can then block all sites below it.
- **Action.** Add the PSL refresh to the list-repack procedure, and record the PSL version in `TODO.md`.

## 4. Low impact

### L1. A retired workflow stays in the repository

`.github/workflows/refresh-release-notes.yml` only prints one line. Its comment names v0.2.13 as "the only current release". `test/privacy-generic.test.js` reads this file, thus a deletion needs a test change and the owner's approval.

### L2. Old documents and image folders (done)

The owner approved the deletion on 2026-11-16. 95 old files (approximately 30 MB) were deleted from `docs/`: the old release pages and notes, `agent-notes/`, the `cards*` folders, `install/`, `safe/`, `icon-preview/` and four loose images. The git history keeps them. Do not rewrite history without the owner's approval.

### L3. References to a file that is not in the repository

The name `BUILD-PROGRESS` was in `src/general/filter-options.js`, `scripts/lib/package_files.py`, `test/navigation-scope.test.js`, `test/no-openphish.test.js` and `test/fixtures/dnr-matcher.js`. No tracked file has that name. Move the necessary facts into the comments.

DONE (site-breakage job, 0.3.8): the comments now hold the facts. The navigation exemptions name their evidence (from the commits that added them). The probe results stay in the header of `test/fixtures/dnr-matcher.js`. The Peter Lowe note points to owner decision 6 in `TODO.md`. The packaging docstring no longer names the dead modules (removed in 0.3.6). A test in `test/docs-claims.test.js` fails if a file in `src/`, `scripts/`, `test/` or `.github/` names the missing file again.

### L4. Generated `src/rules/README.md` and `meta.json` hints are old

The packer writes `src/rules/README.md` with four files. The folder has 14 files. `manifest_hint` in `src/rules/meta.json` gives the ruleset id `general_network`. The manifest uses `general`. Correct the text in the packer, not in the generated files. These files ship in the zip, thus the correction belongs to a release.

DONE in the packer (site-breakage job, 0.3.8): `RULES_README_ROWS` and `rules_readme()` give one row for each of the 13 files in `src/rules/` (file, purpose, writer). `MANIFEST_HINT` has the id `general`. `test/packer-options.test.js` compares the rows with the folder and the hint with `manifest.json`. OPEN: the shipped `src/rules/README.md` and `meta.json` keep the old text until the next repack.

### L5. Small duplicates and one wrong workflow comment

- Two default texts for the list status: "auto refresh after startup" (`src/general-settings.js`) and "checked every 3 hours" (`src/popup.js`). DONE (site-breakage job, 0.3.8): the popup, the settings page (`src/settings.js` had a third text, "Packed lists.") and `src/general-settings.js` now have the one text "Packed lists (checked every 3 hours)." `test/popup-general.test.js` keeps the three equal.
- DONE (with H4): the header of `.github/workflows/ubo-youtube-drift.yml` says that the sync "exits non-zero when a local patch no longer finds its upstream shape". The script now does that also for the text patches.
- `src/vendor/LICENSE-uBlock.md` still shows `deno run -A` for the sync. It ships in the zip, thus it was not changed (owner decision 25 in `TODO.md`).

## 5. Checked and not a concern now

| Subject | Result |
|---|---|
| Static rule count | 19,410 enabled static rules (19,080 `general` + 326 `threat` + 4 `ubo-youtube`, 0.3.29) of the 30,000 that the gate permits |
| Dynamic rule caps in code | `MAX_LIST_RULES` 25,000, `DYNAMIC_RULE_LIMIT` 30,000, threat ids 600000 to 609999 |
| Rule metadata against rule files | The counts agree. Guard: `test/meta-counts.test.js` |
| Numbers in `docs/how-it-works.md` | They agree with `meta.json`. Guard: `test/docs-claims.test.js` |
| Frozen files against their pins | `src/kick.js` and the Twitch file agree with `scripts/frozen-pins.json`. Guard: gate section 1b, `test/release-tooling.test.js` |
| Dead modules | Removed in 0.3.6 |
| Workflow actions | Pinned to full commit ids. `persist-credentials: false` |
| Permissions | Three API permissions, no optional permissions. The gate refuses more. |
