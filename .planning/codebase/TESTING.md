# Testing

Analysis date: 2026-11-16
Commit: 5cd4ab6 (version 0.3.6)

This document tells you how to run the checks, how the tests operate, and how to add a test.
Checked in the session of the analysis date (Linux container, Deno 2.9.8): 884 tests passed, 0 failed, 9 ignored.
UNVERIFIED: no CI test loads the extension in Chrome. The fake models are approximations. `scripts/chrome-smoke.mjs` (section 1) loads it in Chrome for Testing by hand, offline.

## 1. Commands

These checks run from the repository root with `deno`, `python3`, `bash`, `rg`, `git` and `zip`.

```bash
deno test --no-lock --allow-read --allow-run --allow-env test/
```

```bash
bash scripts/release-gate.sh
```

```bash
python3 -I scripts/privacy-check.py
```

- The last line of the gate must start with `VERDICT: CLEAN`. The gate with `--zip` also needs `unzip`. The gate runs the tests again (section 5 of the gate).
- The serial test run takes approximately 4.5 minutes. CI adds `--parallel`. The gate stays serial.
- The test command gives no network permission and no write permission. Child processes that a test starts do not have these limits.
- There is no `deno.json`, no lock file and no package manifest. Four test files import `jsr:@std/assert@1`, which Deno downloads one time.
- The privacy check compares `origin/main` with `HEAD`. Thus run it after the commit and before the push. `BASE_SHA` and `HEAD_SHA` change the range (section 9).
- After a change that can have an effect on a site, load the unpacked extension in Chrome and test the site by hand. No test in CI plays a real stream; `scripts/chrome-live.mjs` does, on live sites (optional, below).
- Optional, not in CI: `CHROME_PATH=<Chrome for Testing> node scripts/chrome-smoke.mjs [--shots DIR]` (Node 22 or later). It loads the repository root as an unpacked extension in headless Chrome for Testing, sends every host name to a local server, and checks seven things: the service worker starts, the packed hide rules are installed, 4 ad and tracker scripts are blocked and 2 ordinary scripts load, 3 ad boxes are hidden (one a ClickAdu slot), leftover `#AdContent` in a same-origin iframe is hidden (a longer `#Ad-Container` and the article stay visible), the toolbar popup names the page and offers Fix this site and Allow this site, and the clipboard guard refuses a PowerShell command on a real click and lets plain text through. No request leaves the machine. Google Chrome 137 and later ignores `--load-extension`; then the first check fails with that reason. About 11 s.
- Optional, not in CI, live network: `CHROME_PATH=<Chrome for Testing> node scripts/chrome-live.mjs [--dir <extension folder>] [--out DIR] [--only A,B] [--headful]` (Node 22 or later). It replaces the manual Chrome test list and needs no input. Two headless browsers run side by side, each with a new throwaway profile in the OS temp folder (removed at the end, also on Ctrl+C): one loads the extension, the baseline does not. Both send a normal Chrome user agent (not `HeadlessChrome`) and `navigator.webdriver` is false, so sites do not treat the baseline as a bot. The checks compare the same page in both. A: the toolbar popup opens on cnn.com, foxnews.com and nbcnews.com, after load and while the page loads on a slow network (SKIP when the page finished first), and the worker answers in under 2 s while cnn.com runs its request loop (time to the popup, to the host name and to enabled buttons; popup.js errors fail). B: requests to well-known ad and tracker hosts that load, visible ad boxes (also in cross-origin frames) and the article on one article of each news site (SKIP when the baseline makes no ad request, for example behind a consent banner), and a blocked request that the page repeats in a loop; on one cnn.com article, the fake replies of `src/guards/fake-replies.js`: `B-cnn-fake` (no request to a table host is answered by the server in 15 s, at most 100 are blocked, and the article text is at least 90% of the baseline) and `B-cnn-fake-off` (with the `fakeReplies` switch off, the requests to the table hosts fail with `net::ERR_BLOCKED_BY_CLIENT`; the settings are restored after the check). The table hosts come from the table block of the script in the tested folder. Each of the three fake-reply checks also sends one `fetch` and one `XMLHttpRequest` probe from the page to a table host and reads how they end, so a build that answers nothing, or a switch that does nothing, fails. C: GitHub, react.dev, Wikipedia and a shop show their main content, with no extension errors and a page height near the baseline. D: a YouTube watch page plays without an ad within 30 s and keeps playing for 15 s without the "Experiencing interruptions" toast; five related videos one after the other each play within 12 s; Share and Copy link, More and Save work (not signed in). E: a live Twitch and Kick channel plays (a channel behind an age gate is not used; the line says when the baseline showed no ad marker, so the ad part was not tested). F: Allow this site and Block again on foxnews.com, the two-step Fix this site (No, No) on foxnews.com and cnn.com, and Fix this site (Yes) and Undo fix on foxnews.com, with reloads and request counts (the two-step check gives SKIP when the popup of the tested folder has no `fix-lists` button, as on `main` before PR 30); and `F-cnn-fake-allow`: after Allow this site on cnn.com, at least one table host answers from its server. The site state is reset before and after each try. G: the clipboard guard on a live page: a PowerShell download command is refused; plain text, a `ping -w 1` command and the Poetry and get-pip install lines on python-poetry.org are written; Ctrl+C copies a selection. X: no service worker errors. Extension errors in the console fail B to F. An error with page code in the top frame, only `src/guards/fake-replies.js` among the extension frames below it, its `fire()` among them, and no other extension file in the error text is a "page error after a fake reply": the check prints the count and does not fail (it fails `F-cnn-fake-allow`). The same error without a `fire()` frame (a page handler under the pass-through wrappers) is not counted. Each check has a time limit and one retry; a try that reaches its limit is stopped, and a retried check says so in its line. A bot wall, a consent banner or a baseline that also fails gives SKIP, never a click. Output: `report.md` (one line per check: PASS, FAIL or SKIP with the numbers, and a list of what the run does not cover), `report.json` and `shots/`. Exit code: 1 when a check fails, no check ran or a profile was not removed; 2 for a bad option; 130 after Ctrl+C. About 10 minutes. The popup is opened with `chrome.action.openPopup()`, not a toolbar click. Live sites change, so a FAIL needs a look at the screenshot first.
- Optional, not in CI, live network: `CHROME_PATH=<Chrome for Testing> node scripts/twitch-start-probe.mjs [--case recording|prepared|directory] [--dir <extension folder>] [--channels 1] [--seconds 75] [--out DIR] [--headful]` (Node 22 or later). It finds a live channel whose new sessions start with an ad, opens it with the extension, and opens an ad-free channel next to it. PASS needs a first picture at most 1 s after the control, no stall of 0.5 s, no notice, no Twitch ad text, no jump back and a full-size picture. `--case directory` puts the card of a channel without a recording in view on its category page, clicks it after `--seen` seconds (default 100), and counts the requests for channels in view. In the cases `prepared` and `directory` a good start that did not come from a prepared stream is BLOCKED. A visit without the extension is INVALID, one without an ad is BLOCKED: neither is a pass. `test/twitch-start-probe.test.js` tests these rules. Version 0.3.31 fails the case `recording` and passes the case `prepared` (Chromium, not signed in, 2026-12-21).
- Optional, not in CI, live network: `CHROME_PATH=<Chrome for Testing> node scripts/dnr-probe.mjs [--dir <extension folder>] [--corpus FILE] [--wait-dynamic-ms 60000] [--min-dynamic 100] [--allow-partial]` (Node 22 or later). It asks the browser's own rule matcher (`chrome.declarativeNetRequest.testMatchOutcome()` in the service worker of the unpacked extension) which rule decides each request of `test/fixtures/dnr-corpus.json`: 65 requests that must stay allowed (Spotify audio, real YouTube and Twitch video hosts, payment, sign-in and captcha scripts, and since 0.3.13 the pages of sites that ads open in pop-ups, of affiliate click paths and of ad company sites), 8 that must be blocked, and 14 that are only reported. The fresh install downloads the filter lists from their public hosts, so the rules of the downloaded lists are asked too; the offline matcher of the tests sees only the packed rules. The script waits until the worker wrote its list status, at least `--min-dynamic` dynamic rules exist and two reads give the same rule count. The browser sends its real user agent with `HeadlessChrome` replaced by `Chrome`; for that it starts two times. With `--wait-dynamic-ms 0` the run has no network (host names do not resolve) and asks the packed rules only. One throwaway profile in the OS temp folder, removed at the end, also after an error. Output: one line for each case (PASS, FAIL, INFO, ERROR) with the deciding rules. Exit code: 0 all asserted cases pass; 1 a case failed; 2 no result (a bad option, the browser or the worker did not start, the lists did not load or loaded with problems, a DevTools error); 130 after Ctrl+C. About 5 s for the packed rules, about 15 s with the lists. UNVERIFIED in Chrome for Testing: the runs of 2026-12-07 used Microsoft Edge 152, headless (0 failed cases in both modes; 3049 dynamic rules with the lists, 2 without).
- Optional, not in CI, no internet, for the Firefox build: `node scripts/build-firefox.mjs`, then `FIREFOX_PATH=<firefox binary> node scripts/firefox-smoke.mjs [--dir dist/firefox] [--headful] [--idle] [--popups]` (Node 22.4 or later, Firefox 148 or later). It installs the build as a temporary add-on in a new profile and prints one JSON object with each check. `--popups` adds the pop-up checks: test pages that open a window in each way, with real clicks, and for each the tabs that stay and whether the destination was reached (`docs/firefox.md` sections 5 and 11). `npx web-ext lint --source-dir dist/firefox` is Mozilla's package check. Details: `docs/firefox.md`.
- Optional, not in CI, live network: `node scripts/chrome-storage-probe.mjs --chrome <Chrome for Testing> --old <folder of an older build> [--new <folder>] [--pages 12] [--wait-ms 180000] [--no-sandbox]`. A measurement, not a check: it loads the older build, lets the real list refresh run with pages open, puts the newer build into the same folder and reloads the extension as the extensions page does (developer mode on, or the browser switches a reloaded unpacked extension off), and prints the bytes in `storage.local`, the lists in the database and the longest stop of a page. A new start of the browser alone keeps the old worker script.
- Optional, not in CI, with internet, for the Firefox build: `node scripts/firefox-freeze-probe.mjs [--dir dist/firefox | --xpi FILE] [--tabs 12] [--frames 4] [--watch 90] [--blob 8] [--no-lists] [--no-addon]`. The smoke script refuses the list hosts, so it never runs a real list refresh; the probe does, with tabs open, and measures how long Firefox stops. Use it after a change to what the Firefox build stores or does at its start. Start with few tabs: a build with a storage fault used 19 GB with 12 tabs.
- Optional, not in CI, no internet: `CHROME_PATH=<Chrome for Testing> node scripts/stand-in-probe.mjs [--out DIR] [--only ...]`, and `--owner` for the owner steps. The measurement of PR 5 of `docs/proposals/stand-ins.md`. It loads changed copies of the extension from the OS temp folder, never the repository. Scenarios, owner steps and results: `docs/proposals/stand-ins-measure-2026-12-02.md`.

## 2. How tests load source code

The source files are not ES modules. Thus the tests cannot import functions from `src/` directly.

| Method | Use |
|---|---|
| Text import + `new Function` | The test imports a source file as text (`with { type: "text" }`), appends `return <installer>;` and runs the text with `new Function`. Fake globals are the function parameters. |
| Side-effect import | The test imports a file that sets a global (`import "../src/general/filter-options.js"`), then reads the global. |
| JSON import | `manifest.json` or a packed rule file (`with { type: "json" }`). |
| Source text assertion | The test checks that the source text includes or does not include a string. A change of wording in a source line can fail such a test. |
| Python child process | The test runs a Python snippet that imports a packer script. A helper tries `python3`, then `python` (on Windows: `py -3` first); new tests take it from `test/fixtures/python-bin.mjs`. |
| Deno child process | The test runs a fixture `.mjs` file in a new process with `--location` and reads the printed result. |
| Worker model | `loadWorker()` from `test/fixtures/fake-chrome-worker.js` runs the real worker text with a fake Chrome. |

- The MAIN-world files have one IIFE wrapper. Tests remove it with `unwrapMain()` (`test/fixtures/main-source.mjs`).
- `withYtOpts()` and `withUboOpts()` (`test/fixtures/source-opts.mjs`) write test options into the source text.
- The gate refuses `new Function` in `src/`. It is a test method only.

Style: most files define a local `function assert(c, l) { if (!c) throw new Error(l); }`. The label is the failure message, with the actual value in it. Tests are flat `Deno.test("name", fn)` calls with full-sentence names. The object form `Deno.test({ name, ignore, fn })` is for a test with an `ignore` condition or with sanitizer options.

## 3. Fixtures in `test/fixtures/`

| File | Purpose |
|---|---|
| `fake-chrome-worker.js` | Model of the Chrome service-worker environment for `src/general-background.js`. Options since 0.3.29: `indexedDB` (a database for the list store; without it the worker has none and keeps its lists in the model's `storage.local`), `noFile(path)` (a package file that is not there). The model copies `opts.store`: a test reads `w.store`. `__expose` also gives `listDeps` and `feedDeps`. |
| `fake-firefox.js` | Model of a Firefox background page: it runs `firefox/src/engine.js`, `firefox/src/platform.js`, `firefox/src/responses.js` and then the real worker, with no `chrome.declarativeNetRequest`, a blocking `webRequest` listener, `moz-extension:` URLs, and an "all websites" permission that a test can take away (`hostAccess`, `setHostAccess`), response streams (`respond`, `filterResponseData`), the address-bar button (`pageButton`) and closed tabs (`removeTab`). Options `rulesetList` and `files` replace the rule files. It also runs `firefox/src/scripts.js` (script control) and `firefox/src/popups.js` (the pop-up blocker): `openTab` makes a tab as Firefox reports it, `closedTabs` lists the tabs that the add-on closed, `tabIds` the open ones; the model has `tabs.get`, `tabs.query`, `tabs.remove` and `windows.getAll`. `firefox-platform.test.js`, `firefox-responses.test.js`, `firefox-scripts.test.js`, `firefox-script-choices.test.js`, `firefox-start-wait.test.js` and `firefox-popups.test.js` use it. Options `setTimeout` (the timer of the Firefox files, so a test can make the 5 second start wait short) and `fetchDelay(path)` (a slow package file). `firefox-gestures.test.js` runs the click reporter `firefox/src/gestures.js` with a model of a page of its own. |
| `python-bin.mjs` | `PYTHON` and `pythonCommand(args, options)`: the Python 3 command for a test that starts Python (`py -3`, `python`, `python3` on Windows, where the bare `python3` is often a Store stub; `python3`, `python` elsewhere). A test never starts `python3` by name (`python-bin.test.js`). |
| `fx-version/` | A two-part version with an overlay revision, for the version line of `firefox-sign.yml` (`firefox-sign-workflow.test.js`). |
| `feed-world.js` | Fake storage, session rules, fetch and in-memory Ed25519 keys for the feed client tests. |
| `dnr-matcher.js` | Small declarativeNetRequest matcher: priority, action rank, frame inheritance, domain, type, method, `urlFilter` and `regexFilter`. |
| `main-source.mjs`, `source-opts.mjs` | `unwrapMain()`, `withYtOpts()`, `withUboOpts()`. |
| `memory-storage.mjs` | In-memory `localStorage` for fixture processes. |
| `filter-options-cases.json`, `merge-scope-cases.json` | Case tables that the JavaScript runtime and the Python packer share. |
| `dnr-corpus.json` | 230 requests with an expected result (`allow`, `block`, or `any` for reported only) and a note. `dnr-probe.test.js` and `scripts/dnr-probe.mjs` read it. |
| `stream-hosts.txt` | Hosts that Twitch, YouTube and Kick need. No threat rule can match them. |
| `png-reader.js` | Minimal PNG reader for the icon tests. |
| `popup-page.js`, `settings-page.js`, `fx-page.js` | Small models of a page that run the real script: `openPopup()` for `src/popup.js`, `openSettings()` for `src/settings.js` (with a slow or failing storage), `openFxPage(html, script)` for the pages of the Firefox build. They know elements, clicks, the keyboard focus and storage events, no layout. |
| `css-cascade.js` | `sheet(css)`: which value wins for an element (specificity, order, `@media`, custom properties). For tests of the look that a check of the source text misses, such as two rules that fight over one button. |
| `fake-button.js` | Model of `chrome.action` that drops a tab's own icon and title when the page changes, as the browsers do. |
| `threat-cache-mismatch/` | Three list files whose bytes differ from `src/rules/meta.json` on purpose. |
| `twitch-*.m3u8` (4 files), `youtube-*.json` (2 files) | Synthetic or redacted playlists and responses. |
| `ubo-youtube-run.mjs`, `ubo-youtube-edge.mjs`, `youtube-layers-run.mjs`, `youtube-ubo-sweep-run.mjs`, `youtube-decoy-run.mjs`, `youtube-clock-run.mjs`, `youtube-sim.mjs` | Runners that load the YouTube scripts under a page shim or a virtual clock. |

The worker model `loadWorker(opts)`:

- It simulates `chrome.runtime`, `chrome.storage.local` (with `opts.quotaBytes` and `opts.setError`; `opts.getKeys` adds `storage.local.getKeys`), `chrome.storage.session`, `storage.onChanged`, `declarativeNetRequest` (dynamic rule updates are atomic and need unique ids), `chrome.action`, `chrome.alarms`, `importScripts` and `fetch`.
- `opts.packedWrites` runs the worker text with `LIST_DATA_PACKED_WRITES` set to `true` (the packed list storage of a later release), so `list-data-pack` tests both modes.
- `opts.expose(api)` is called one time with `{ listDeps }` of the worker, so a test can call the list storage functions directly (a read at the moment of a write in `list-data-pack`).
- `fetch` serves the packed files of `src/rules/` for extension URLs. `opts.listFetch` supplies all other responses.
- `dnr.staticOn`, `dnr.threatOn` and `dnr.uboYoutubeOn` hold the static ruleset state. `dnr.rulesetCalls` logs each `updateEnabledRulesets` call. `opts.rulesetError(o)` can make a call fail with `lastError`.
- It returns `chrome`, `store`, `dnr`, `send` (a message from the popup), `fireAlarm`, `install`, `startup` (fires `onStartup`), `fetched`, `warnings` and byte counters. The file also exports `settle(ms)`.
- It does not simulate real request matching, tabs, content-script injection, the network, a worker stop by Chrome, or real quota accounting.

## 4. Test inventory

`test/` has 198 test files, all in one directory, and 34 fixture files (2026-12-23).

| Subject | Test files (each name has the suffix `.test.js`) |
|---|---|
| Twitch vendor script | `playlist`, `fixtures`, `twitch-playlist`, `vendor-pin` |
| Twitch prelude and break pool | `twitch-vendor-prelude` (the update check option, the page part), `twitch-break-pool` (the worker part against a model of Twitch's ad break rules: a player that asks each 2 s, breaks of 1 and 3 minutes, channels with prerolls, failures; since 0.3.24 the catch-up after a covered break against a model of Twitch's player that sets the speed back) |
| Twitch directory, Kick | `twitch-directory-ads`, `stream-hygiene`, `kick` |
| Ad-blocker walls | `adblock-walls` (the text test, the page work on a small model of a page, the wiring) |
| YouTube script | `youtube-snackbar`, `youtube`, `youtube-sim`, `youtube-decoy`, `youtube-decoy-nav`, `youtube-error-flash`, `youtube-fallback`, `youtube-layers`, `youtube-watchdog-playability`, `youtube-start-times`, `stall`, `stall-decoy`, `race`, `stealth` |
| uBlock Origin YouTube port | `ubo-youtube`, `ubo-youtube-edge`, `ubo-rpnt-payload` |
| Network rules and packer | `dnr`, `filter-options`, `packer-options`, `navigation-scope`, `meta-counts`, `url-rules` (the URL-rule converter, its guards, the merger and the shipped URL rules), `hosts-list-sites` (runtime and packer decide the same way), `hcaptcha-never-block`, `essential-never-block`, `imasdk-never-block`, `final-dnr-fields`, `final-lists-*` (6 files), `wave2-lists-network-options`, `popup-landing` (the ad landing page entries of 0.3.13: which pop-up hosts get a page block and which sites never do; runtime and packer give the same entries), `dnr-probe` (the request corpus against the three packed rulesets, with `fixtures/dnr-matcher.js`; the verdict helper and the exit codes of `scripts/dnr-probe.mjs`) |
| Cosmetic filtering | `cosmetic`, `cosmetic-filters`, `cosmetic-adopted-sheet`, `cosmetic-feature-gate`, `cosmetic-generichide`, `cosmetic-parse-nesting`, `cosmetic-resync-cost`, `cosmetic-unscoped-root`, `pr12-cosmetic-parent-child-exclusion`, `wave2-lists-cosmetic-pack`, `wave2-perf-cosmetic-index`, `cosmetic-frame-generics`, `cosmetic-grouped-sheet` |
| Worker and list refresh | `threat-allow-before-packed-allows`, `background-message`, `dnr-queue`, `general-race`, `list-guard`, `list-refresh`, `list-expires-hosts`, `list-toggle-threat`, `storage-alarm`, `worker-restart`, `no-background-fetch`, `final-storage-budget`, `list-exception-allow-rules`, `packed-exception-allows`, `list-data-pack` (packed list payloads: read now, written by a later release; both modes), `list-store` (the list store in IndexedDB, the one-time move, the worker with and without a database), `threat-snapshot-package` (the snapshot is not packed; a worker without the file) |
| Settings and registry | `settings`, `settings-page`, `settings-page-writes`, `flags-port-window`, `wave2-perf-features-idempotent`, `wave2-ux-settings`, `final-upgrade-*` (2 files), `storage-keys` (each storage key literal is in one known list), `settings-narrow-layout` |
| Popup | `popup-states` (what each state shows, which button is filled), `button-look`, `popup-allow-page`, `popup-design`, `popup-general`, `popup-ui-review`, `wave2-ux-popup`, `site-test-scope` (what the second test of "Something broke?" leaves on), `list-test-expiry` (an unanswered second test ends after 24 hours), `popup-disabled-button` |
| Toolbar icon | `toolbar-icon` (lit, grey, the dot, a page that changes, two tabs at once), `icons` |
| Pages of the Firefox build | `firefox-site-info`, `firefox-pages-look`, `firefox-script-panel`, `firefox-script-settings`, `firefox-ui-words` |
| Page guards | `guards`, `clipboard-notice` (the notice on the page), `clipboard-0.3.6`, `popup-guard-keydown`, `final-clipboard-8-9-cross-realm-and-nested-copy` |
| Fake replies (Part A of `docs/proposals/stand-ins.md`) | `fake-replies` (the script), `fake-replies-table` (the generated table against the packed rules, with `fixtures/dnr-matcher.js`), `fake-replies-wiring` (manifest, flags, the switch), `fake-replies-live-pin` (names that `scripts/chrome-live.mjs` depends on) |
| Stand-in files (Part B, PR 5) | `stand-in-probe` (the pure parts of `scripts/stand-in-probe.mjs`: result of a request, rule shape, copy manifest, request host) |
| Threat tier, public suffixes | `threat-tier`, `psl`, `no-openphish` |
| Signed feed | `feed-core`, `feed-client`, `feed-robustness`, `feed-serial-recovery` |
| Hardening, design | `hardening`, `art-rules`, `contrast`, `icons` |
| Package, licence, docs, tools | `packaging`, `license`, `final-chrome-utf8`, `docs-claims`, `release-tooling`, `gitignore-metadata` |
| Privacy checker and CI | `amo-sign` | The text of `firefox-sign.yml` (triggers, permissions, pins, the AMO secrets in the signing step only, no expression inside `run`), and `gecko.update_url` of `firefox/manifest.overlay.json`. It runs `scripts/amo-sign.py` against `test/fixtures/fake-amo.py` (Python, local server, no network). |
| `privacy-generic`, `privacy-mask` |
| One bug for each file (0.3.5 bug hunt, and two 0.3.6 files) | `nightly-<area>-<number>-<short title>` (40 files). Areas: `cosmetic`, `feed`, `guards`, `manifest-scripts`, `site-scripts`, `threat`, `ui`, `worker-refresh`. |

## 5. Ignored tests

Always ignored (`ignore: true`), 1 test. It describes the correct behaviour. Remove `ignore: true` when the owner approves the related change.

| File | Tests | Reason |
|---|---|---|
| `nightly-manifest-scripts-2-every-exception-is-dropped-so-hosts-that` | 1 | The test reads only the shipped static ruleset, which has no allow rules for exceptions below a parent-domain block or with a type scope. Since 0.3.8 the worker adds them as dynamic rules. Ignored until the packer writes them and the lists are packed again. |

Ignored on a condition:

| File | Tests | Condition |
|---|---|---|
| `final-storage-budget` | 1 | No full list cache in `scripts/.list-cache/`. CI has no cache. |
| `packaging` | 1 | No `zip` (or Windows `tar.exe`) and `bash`. |
| `privacy-generic` | 2 | The `PRIVACY_PATTERNS` variable is not set. |
| `release-tooling` | 2 | No `rg` and `python3` on the path. |
| `release-tooling` | 1 | No Info-ZIP `zip`. |
| `release-tooling` | 1 | The operating system is Windows. |

A usual local run shows 4 ignored tests: the 1 above, the storage budget test and the 2 privacy tests. On Windows without Info-ZIP `zip`, 2 more are ignored.

## 6. Tests that need tools, secrets or caches

| Need | Tests |
|---|---|
| `python3` | 20 files start Python (packer, privacy checker, parity and tooling tests). Only `release-tooling` has an ignore condition for Python. |
| `git` | `privacy-generic`, `privacy-mask`. A full git checkout is necessary. |
| `bash`, `zip`, `rg` | `packaging`, `release-tooling` |
| Child `deno` | `ubo-youtube`, `ubo-youtube-edge`, `youtube-layers`, `youtube-decoy-nav`, `youtube-watchdog-playability`, `feed-client`, `feed-serial-recovery`, `wave2-lists-cosmetic-pack` |
| Network, one time | The four files that import `jsr:@std/assert@1` |
| `PRIVACY_PATTERNS` (secret) | Two tests in `privacy-generic`. CI gives the secret to the `tests` job only on a push to `main`. |
| `scripts/.list-cache/` | `final-storage-budget` |

No test needs a browser.

## 7. Tests that read documents, versions, pins or generated files

These tests do not check runtime behaviour. They can fail after an edit of a document, a version, a generated file or a workflow.

| Test | What it reads |
|---|---|
| `license` | Root `LICENSE`. `src/LICENSE.txt` is a byte copy of it, and `scripts/lib/package_files.py` and the gate name it. In `README.md`, the text from `## License and brand` to `## Links`: "GNU General Public License version 3", `[LICENSE](LICENSE)`, `"Adgecko" and the gecko icon are gecko-of-shadow's brand`, "not covered by the code licence", "one Curben list used (curbengh's urlhaus-filter: URLhaus data, CC0)". |
| `docs-claims` | `README.md`: "Read and change all your data on all websites", "fresh install downloads the lists at once", "YouTube videos embedded in other websites are not covered" (only while no YouTube entry of the manifest has `all_frames`; since 0.3.12 two have it), and, while the worker switches the `ubo-youtube` ruleset (Option A), one line with "stops the YouTube network rules", then "keep running", then `chrome://extensions`, and no "YouTube network rules" before "keep running" in a line. Without that code (Option B): one line with "YouTube network rules", then "keep running", then `chrome://extensions`. Not permitted: "permissions are exactly", "exactly `storage`", "The whole extension is switched off". |
| `docs-claims` | `docs/permissions-and-privacy.md`: the heading `### Site access`, the two first README sentences above. Not permitted: "5 to 30 minutes after install". |
| `docs-claims` | `docs/how-it-works.md`: the four pack numbers of `src/rules/meta.json`, in the forms "<n> whole-domain", "<n> scoped entries", "<n> list rules" and "`general-network.json` has <n> rules"; "plain `$all` filter"; "Malware blocking only". |
| `docs-claims` | `docs/STORE-REVIEW-NOTES.md`: "host permission justification". `src/settings.html`: with Option A "master switch stops the uBlock Origin YouTube network rules" and no "YouTube network rules ... also stay on"; with Option B "YouTube network rules ... also stay on". The shipped licence files. They name GPL-3.0-or-later as the chosen EasyList option and do not choose CC BY-SA. `src/rules/LICENSES.md` equals the packer output. |
| `vendor-pin` | The vendored Twitch file equals the pin. The pin sites agree with the pin: `src/vendor/README.md`, `docs/credits.md` ("vaft v68.19.1, MIT"), `docs/how-it-works.md` (") v68.19.1, copied unmodified"), `docs/STORE-REVIEW-NOTES.md` ("vaft 68.19.1, vendored unchanged", "call that runs, at line 548", "`getWasmWorkerJs` (line 634)"), `test/hardening.test.js`, and section 6 of the gate: a conflict version literal equal to the pin, or the read of `scripts/vendor-pins.json` (`docs/proposals/gate-cleanup.patch`). |
| `playlist` | `src/vendor/README.md` names the file and says "Do not edit it here". |
| `release-tooling` | The frozen pins, the manifest key list of the gate, the zip byte check, the uBlock Origin commit pin, the drift workflow permissions, the packer refusals, `feed-sign`. |
| `meta-counts` | `meta.json`, `dnr-merge-meta.json` and `threat-meta.json` agree with the packed rule files, the URL rules included. |
| `url-rules` | The shipped URL rules of `general-network.json`: field limits, the budget of `scripts/url-rule-sources.json`, no block on a never-block or stream host, no exception for every host. A repack must keep these. |
| `hosts-list-sites` | The hosts-list sites as third-party rules in the packed file, and no whole-domain entry under another one. |
| `packaging` | The derived package list, `REQUIRED` and `ALLOWED_RE` of the gate, the real zip. |
| `fake-replies-table` | The table block of `src/guards/fake-replies.js` equals the output of `scripts/build-fake-replies.mjs` for `scripts/fake-reply-sources.json` and the packed rules. A repack of `src/rules/` can make it fail. |
| `dnr-probe` | Each `allow` and `block` case of `test/fixtures/dnr-corpus.json` against the three packed rulesets. A repack of `src/rules/` that blocks a must-allow request, or no longer blocks a must-block request, makes it fail. It also reads the text of `scripts/dnr-probe.mjs` (the shared browser helper, the user agent, the exit codes). |
| `fake-replies-wiring` | Three strings of the gate change of owner decision 26 in `scripts/release-gate.sh`, and the `FIXABLE` lists of `src/popup.js` and `src/settings.js`. |
| `final-chrome-utf8`, `final-dnr-fields`, `dnr`, `hcaptcha-never-block` | Shipped files: UTF-8, DNR field limits, rule count, stream-site exclusions, the captcha list in each layer. |
| `essential-never-block` | The key `essential` of `src/rules/never-block-captcha.json`, the generated `src/general/never-block-captcha.js`, and the three packed rulesets: no block rule may name an essential host, and five tracker hosts (`r.stripe.com`, `t.paypal.com`, `c.paypal.com`, `analytics.plaid.com`, `client-analytics.braintreegateway.com`) must stay blocked. A repack of `src/rules/` can make it fail. |
| `no-openphish`, `no-background-fetch`, `hardening` | Forbidden list sources, the fetch policy, page-world rules, by source scan. |
| `icons`, `art-rules`, `contrast`, `popup-design` | Icon files, approved art, WCAG contrast from the CSS tokens, approved popup elements and wording. |
| `youtube-start-times` | `ARCHITECTURE.md` section 9 (a key table row for `ytStartTimes`), `docs/permissions-and-privacy.md` (`ytStartTimes` and "off by default"), and `src/settings.html` (the **YouTube start times** section, the box unchecked, and the result line `yt-start-status` inside the section). |
| `privacy-generic`, `privacy-mask` | `scripts/privacy-check.py`, the text of `checks.yml` (secret use, SHA pins, runner version), the retired workflow file. |

Rule: after a change to `manifest.json`, the gate, a file in `src/rules/`, a vendor file, a CSS token, popup text, a workflow, `README.md` or a file in `docs/`, expect failures in this table.

## 8. The release gate

Command: `bash scripts/release-gate.sh [--expect-version X.Y.Z] [--dir PATH | --zip PATH.zip]`.

- The default is the repository root. The expected version comes from that `manifest.json`.
- The gate prints `PASS`, `FAIL` or `SKIP` for each check, then `VERDICT: CLEAN` or `VERDICT: FAIL`. The exit code is 0 for CLEAN, 1 for a failed check, 2 for a usage error or a missing tool.
- With `--zip`, the gate extracts the zip, uses the strict file allow-list, and does not run the Deno tests.
- CI and the release workflow run the gate two times: on the checkout and on the packed zip.
- The rules of each gate section are in `CONVENTIONS.md` section 7.

## 9. Privacy check (`scripts/privacy-check.py`)

What it scans: the diff between `BASE_SHA` and `HEAD_SHA`, the full content of each changed file, each changed file path, the commit messages and author data of the range, printable runs in binary files, and the metadata of changed images. With `--all` it scans each tracked file and no commits.

| Kind | Needs the secret | Detail |
|---|---|---|
| Forbidden personal strings | Yes | One regular expression for each line of `PRIVACY_PATTERNS`. Joined words (camelCase, underscore, hyphen, letter-digit) are split first. In `src/rules/*.json`, quoted hostnames and `urlFilter` values (text of the public filter lists) are not checked. |
| Obvious secrets | No | Private-key blocks, common API token shapes, JSON web tokens. |
| IP addresses | No | Public IPv4 and IPv6 literals outside the documentation ranges. Private and loopback addresses are not reported. `src/rules/*.json` files skip this check. |
| E-mail addresses | No | All addresses but noreply addresses and example, test and invalid domains. |
| Home-directory paths | No | Linux, macOS and Windows home paths with a name that looks real. |
| Image metadata | No | EXIF, XMP, comments, PNG text chunks. |

- If `PRIVACY_PATTERNS` is empty, the personal-string check is skipped with a warning. On a push to `main` (`REQUIRE_PATTERNS`), the job fails.
- The marker `privacy-check: allow` on a line permits a generic value. It does not apply to secrets, personal strings or paths.
- The output gives file paths and line numbers only.
- The tests use synthetic hostnames such as `*.example`. The privacy scan also checks commit messages.

## 10. What automated tests do not cover

- No test loads the extension in Chrome or plays a real stream. YouTube, Twitch and Kick tests use synthetic payloads and DOM fakes. A change of the live sites does not make them fail.
- The DNR matcher follows the documented precedence. It is not the Chrome code. `scripts/dnr-probe.mjs` (section 1) asks the browser's own matcher, by hand.
- No test downloads a real filter list. The storage budget test reads a local cache, and CI ignores it. `test/dnr-probe.test.js` checks the request corpus against the packed rules only; the rules of the downloaded lists are checked only by a hand run of `scripts/dnr-probe.mjs`.
- The wall remover (`adblock-walls`) is tested on a model of a page. A live survey is run by hand with `scripts/walls-live-harness.js` in a Playwright session (a visible Chrome with no extension: the packed network blocks, the generic hide rules and the wall part of `src/cosmetic.js` are copied into the pages). It is not an installed build.
- The one test in section 5 is a known gap.
- The signed feed is dormant. Its tests use keys made in memory.
- The 0.3.6 corrections were checked in headless Chromium only in part. No run on the owner's PC or on live sites was done (`HANDOFF.md`).

## 11. How to add a test

1. Add `test/<subject>-<short title>.test.js`. Use lower-case words with hyphens and no review prefix, unless the owner gives one.
2. Write a comment at the top: what was wrong, the correct behaviour and the correction.
3. Use a load method of section 2. For worker bugs, use `loadWorker()` and `settle()`. For rule bugs, use `evaluate()` from `test/fixtures/dnr-matcher.js` on the packed rules. For packer bugs, run a Python snippet in a child process and copy the `runPython` helper of an existing file.
4. Add the local one-line `assert` function. Put the actual value into each label.
5. Write a test that fails before the correction and passes after it.
6. If the correction is not approved, keep the test with `ignore: true` and write the reason above the test.
7. Put shared data and harness modules in `test/fixtures/`.
8. Run the commands of section 1.

Cautions:

- Do not change a frozen file for a correction (`CONVENTIONS.md` section 9).
- When a correction changes a packed file in `src/rules/`, run the packer again. The tests of section 7 compare the metadata with the files.
- When you add a shipped file, update `REQUIRED` and `ALLOWED_RE` in the gate.
