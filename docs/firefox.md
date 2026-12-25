# Adgecko for Firefox

[Install in Firefox](../README.md#install-in-firefox) · [Allow a site](allow-a-page.md) · [What’s new](../CHANGELOG.md)

**Adgecko for Firefox is a signed add-on.** You install it from GitHub. Firefox can then find and install newer signed versions. You can check manually in `about:addons` under the gear menu → **Check for Updates**.

Firefox also offers optional script controls in the address bar. These let you choose which sites can run scripts. Leave them off (the default) if you only want ad blocking.

The sections below cover how the Firefox version works and [what was tested](#6-checked-in-firefox). It shares code with Chrome and uses Firefox’s own tools for network blocking.

## 1. Design

| Part | Chrome build | Firefox build |
|---|---|---|
| Manifest | Version 3, service worker | Version 3, background page that unloads when idle. Firefox has no extension service worker. |
| Network blocking | The browser's rule tables (declarativeNetRequest) | The matcher of Adgecko (`firefox/src/engine.js`) on the blocking `webRequest` API |
| Rule objects | declarativeNetRequest rules | The same objects. The matcher reads them. |
| List engine, threat tier, settings, popup, settings page, site scripts, page guards | `src/` | The same files, not changed. Three of them notice the Firefox build by the `moz-extension:` address of their own files: `src/cosmetic.js` reads its hide rules from the background page (section 4), and `src/popup.js` and `src/settings.js` name Firefox and `about:addons` where the Chrome build names Chrome and `chrome://extensions` (`test/firefox-ui-words.test.js`). |
| Permissions | `storage`, `alarms`, `declarativeNetRequest`, the list hosts | `storage`, `alarms`, `webRequest`, `webRequestBlocking`, `webRequestFilterResponse`, the list hosts, `<all_urls>` |
| Script control | None | Off by default. Balanced: a site's own scripts run, other sites' scripts and frames need an allow (known services, or the user's click in the address-bar panel). Strict: no script until allowed, as NoScript. Section 9. |
| Pop-ups | The page guard (`src/guards/popups.js`) stops `window.open` in the page | The same page guard, and the background page closes pop-up tabs: the empty tab of a blocked page, a pop-up after a click on plain page content whatever opened it, a pop-up to an ad site. Section 11. |
| Rule files over 4 MB | One file | In parts of at most 3 MB (addons.mozilla.org refuses a file over 4 MB). Section 3. |
| YouTube player data | Page scripts of uBlock Origin remove the ad entries after the page has read the data (`src/vendor/ubo-youtube.js`) | The same page scripts, and before them uBlock Origin's Firefox filters remove the ad entries from the response itself, before the page reads it (`firefox/src/responses.js`, section 4) |

Why the matcher and not the rule tables:

- Firefox permits 5,000 dynamic declarativeNetRequest rules. Chrome permits 30,000, and the list engine is written for that number.
- One place decides a request. An allow rule (**Allow this site**, **Never block**, a list exception) is always seen together with the block rules.
- A host lookup is a hash lookup. A URL rule with no host (about 16,000 since 0.3.17) is indexed by one word of its filter that a matching URL must contain whole, as in uBlock Origin; about 400 rules have no such word (157 of them regular expressions, since 2026-12-25) and are tested for each request, most of them only on the pages that they name. 20,000 decisions against the packed rules took about 1 second (Deno on the build machine, `test/firefox-engine.test.js`); before the word index, 72 seconds.
- The matcher can get rule types later that a rule table cannot express (section 7).
- The response rewrites use the same matcher for their conditions (section 4).

Why the same rule objects: the shared worker (`src/general-background.js`), the list engine (`src/general/update.js`) and the threat tier write declarativeNetRequest rules. The platform layer gives the worker an object with the five `chrome.declarativeNetRequest` calls that it uses. The worker runs unchanged, and the two builds block the same requests. `test/firefox-engine.test.js` compares the matcher with the offline matcher of the tests (`test/fixtures/dnr-matcher.js`) on the packed rules.

Why Manifest V3: Firefox keeps the blocking `webRequest` API and response rewriting in Manifest V3. Manifest V2 would only add a background page that stays loaded. Use it only if the restart time of the background page is too long (section 6).

## 2. Files

| Path | Purpose |
|---|---|
| `firefox/manifest.overlay.json` | What the Firefox manifest has that the Chrome manifest has not: permissions, the add-on id, the minimum version, the update address, the data declaration. No content script, no icon and no version: these come from `manifest.json`. |
| `firefox/src/engine.js` | The matcher (`GeckoFxEngine`). No browser API. |
| `firefox/src/platform.js` | The platform layer (`GeckoFxPlatform`): `importScripts()` that does nothing, the `chrome.declarativeNetRequest` object, rule storage, the request listener, the check of the website permission, a status message. |
| `firefox/src/access.html`, `firefox/src/access.js` | The panel of the toolbar button while Firefox does not let the add-on work on websites (section 4). One button asks Firefox for the permission. |
| `firefox/src/responses.js` | The response rewrites (`GeckoFxResponses`, section 4). |
| `firefox/src/scripts.js` | The script control (`GeckoFxScripts`, section 9): the decision, the policy header of strict mode, the user's choices, the NoScript import, the messages of the panel. |
| `firefox/src/scripts.html`, `scripts-panel.js`, `scripts.css` | The panel of the address-bar button: what was blocked and allowed on this page, the mode of this site, **Allow**, **This tab**, **Block**. |
| `firefox/src/scripts-settings.html`, `scripts-settings.js` | The settings page of the script control: the default mode, the rules of each site, the import of a NoScript backup. |
| `firefox/src/noscript.js` | A content script of the Firefox build only: shows a page's `<noscript>` content when strict mode stopped its scripts, without a redirect for no-script visitors (`<meta http-equiv="refresh">`, since 0.3.29). |
| `firefox/src/popups.js` | The pop-up blocker of the background page (`GeckoFxPopups`, section 11): which new tab is a pop-up, the three rules, the closing, the relay for the toolbar dot. |
| `firefox/src/gestures.js` | A content script of the Firefox build only: tells the background page the kind of each real click and the host names of a clicked link (section 11). |
| `firefox/src/icons/*.svg` | The three states of the address-bar button. |
| `firefox/rules/script-allow.json` | Kept by hand. The known services of the script control (section 9). |
| `firefox/rules/script-owners.json` | Generated by `scripts/sync-firefox-owners.mjs`. Do not edit. Same-owner site groups from Privacy Badger (EFF, GPLv3). |
| `firefox/rules/script-owners-own.json` | Kept by hand. Adgecko's own same-owner site groups, each with what a page load showed and a proof of the owner (section 9, `docs/same-owner-pairs-2026-12.md`). |
| `firefox/rules/youtube-responses.json` | Generated by `scripts/sync-firefox-youtube.mjs`. Do not edit. The rewrite rules: uBlock Origin's Firefox-only YouTube filters with `replace=`, each with the filter it came from. |
| `scripts/sync-firefox-owners.mjs` | Writes `firefox/rules/script-owners.json` from Privacy Badger's `src/js/multiDomainFirstParties.js` at one commit, as data, without the user-content hosts. `--check` changes nothing. |
| `scripts/sync-firefox-youtube.mjs` | Writes `firefox/rules/youtube-responses.json` from uAssets at the commit of `src/vendor/ubo-youtube-meta.json`, with uBlock Origin's own parser. `--check` changes nothing and fails when the file would change. |
| `scripts/build-firefox.mjs` | Writes `dist/firefox/` and, with `--zip`, a zip. |
| `scripts/firefox-smoke.mjs` | Loads the build in a real Firefox and checks it. Optional, not in CI. |
| `scripts/firefox-freeze-probe.mjs` | Measures in a real Firefox, with tabs open and the real list refresh, how long Firefox's window, the pages and requests stop after the install, and the memory. Optional, not in CI. Start with few tabs. |
| `scripts/amo-sign.py` | `sign`: submits the build zip to addons.mozilla.org (unlisted), with the source and the notes, waits, downloads the signed file and checks it. `updates`: writes the update manifest. Python standard library only (section 8). |
| `firefox/amo-review-notes.md` | The notes for Mozilla's reviewer, sent with each version. |
| `.github/workflows/firefox-sign.yml` | Signs each release for Firefox and attaches the signed file (section 8). |
| `test/firefox-engine.test.js`, `test/firefox-platform.test.js`, `test/firefox-build.test.js`, `test/firefox-responses.test.js`, `test/firefox-scripts.test.js`, `test/firefox-own-owners.test.js`, `test/firefox-popups.test.js`, `test/firefox-gestures.test.js`, `test/firefox-script-choices.test.js`, `test/firefox-start-wait.test.js`, `test/firefox-cosmetic-read.test.js`, `test/firefox-noscript.test.js`, `test/firefox-ui-words.test.js`, `test/firefox-engine-userinfo.test.js`, `test/firefox-script-wide-entries.test.js`, `test/firefox-sign-workflow.test.js`, `test/amo-sign.test.js` | Tests. `test/fixtures/fake-firefox.js` is the model of the Firefox background page; `test/fixtures/fake-amo.py` is a fake addons.mozilla.org API. |

`dist/` is not in git.

## 3. Build

```bash
node scripts/build-firefox.mjs --zip adgecko-firefox.zip
```

The build needs Node 22 or later, Python 3 (`python3`, or `python` or `py` on Windows), and `zip` for `--zip`. It copies files and changes no code file. It writes two files itself:

- `manifest.json`: the Chrome manifest with the overlay applied. The background page loads `fx/engine.js`, `fx/platform.js`, `fx/responses.js`, `fx/scripts.js`, `fx/popups.js`, then the files of the worker's `importScripts()` call in the worker's order, then the worker. The overlay adds two content scripts after the shared ones (`content_scripts_add`: `fx/noscript.js`, and `fx/gestures.js` with the stream sites left out) and the address-bar button (`page_action`).
- `fx/rulesets.json`: the static rulesets of the Chrome manifest (id, path, enabled, and `parts` for a cut file). The matcher loads the rule files from this list.
- `fx/rules/parts/<id>.<n>.json`: a ruleset file over 3 MB, cut into parts of whole rules. addons.mozilla.org refuses a file over 4 MB that its linter would parse (its staff call it a hard limit; `web-ext lint` gives the error `FILE_TOO_LARGE`). Since 0.3.17 `src/rules/general-network.json` is 7.3 MB: three parts. The Chrome file is then not in the Firefox build. The platform layer reads the parts, and it answers the worker's `fetch` of the Chrome path (a list refresh reads it) with the whole array, so the worker runs unchanged.

Each file of the Chrome package (`scripts/lib/package_files.py`) is in the build at the same path, but a cut ruleset file. The files of `firefox/src/` are in `fx/` (its icons in `fx/icons/`), the files of `firefox/rules/` in `fx/rules/`. The build stops when a parsed file is over 4 MB.

Version: the Firefox build has the version of `manifest.json`. A fix for Firefox only sets `revision` in the overlay to 1 or more. The version then gets a fourth number (0.3.12.1). Set `revision` to 0 again with the next Chrome version.

A new content script in `manifest.json` reaches the Firefox build with no other edit. A new `importScripts` file too.

## 4. How a request is decided

1. Firefox calls the listener of `platform.js` for each request (`onBeforeRequest`, blocking, all URLs).
2. The listener lets these requests through at once: a URL that is not `http`, `https`, `ws` or `wss`; a request of an add-on; a request that is not a navigation and has no page behind it.
3. The initiator is the host of `originUrl`, or of `documentUrl` when `originUrl` has no web host. A typed address has no initiator.
4. The frame chain is the list of documents above the request, the top document first (`frameAncestors` and `documentUrl`). The matcher needs it for the `allowAllRequests` rules of the stream sites.
5. The matcher gives the rule that wins: the highest priority, and at equal priority allow, then allowAllRequests, then block. A block cancels the request.
6. When the lists do not block, the deciders of other Firefox files are asked (`addDecider`): the script control (section 9) and the pop-up blocker (section 11). A decider can cancel more; it never lifts a list block. When the lists block, each decider is told so (the pop-up blocker then closes the empty tab of a pop-up).

Rules:

- The matcher applies only a rule that it can read exactly: the actions `block`, `allow` and `allowAllRequests`, and the conditions in the head comment of `engine.js`. A different rule is not applied and is counted (`stats().skipped`). The packed rules give 0 skipped rules; a test checks it.
- Fail open. Until the rules are loaded, a request waits for them, 5 seconds at most. If the rule files cannot be read, or the listener throws, the request goes through. The status message gives the reason (`error`).
- The big store (since 0.3.25). The megabytes are in an IndexedDB database of the background page (`adgecko-fx`, one object store `kv`), not in `storage.local`: the dynamic rules as JSON text (key `fxDynamicRules`), the worker's parsed lists (keys `listData:<list>`; the worker takes the store as `GeckoListStore`, `src/general-background.js`) and the hide-rule keys (`cosG`, `cosGF`, `cosKeys`, `cosS:<site>` and the other `cos` keys, about 8,600 keys; `GeckoCosStore`). `cosMeta` stays in `storage.local`: it is small, and its change tells the content scripts to read again. A content script (`src/cosmetic.js`) reads the hide rules of its page from the background page by one message (`{ source: "adgecko-fx", type: "cos", keys }`, at most 64 keys, only `cos` keys, only from this add-on). When that message fails or brings no rule, the page gets the bundled generic sheet (since 0.3.29; from 0.3.25 to 0.3.28 it got no hide rule then). A rule update that changes no rule is not indexed or written again (since 0.3.29; before, each open of the popup wrote all dynamic rules several times). Reason: Firefox sends each `storage.local` change, with the old and the new value, to every document in which a content script listens to `storage.onChanged`, and the content scripts of each frame do (section 6, 2026-12-09). Rule: nothing large in `storage.local`. What 0.3.22 left there is copied one time and removed key by key, 4 seconds apart; the keys still to remove are in the big store (`fxMoved`). When the database does not open, the data lives in memory for that run of the background page, and the status message names it in `error`.
- Storage keys of the platform layer in the browser's storage, all Firefox only: `fxRulesets` (`storage.local`, the rulesets that are not in their default state), `fxSessionRules` (`storage.session`).
- The worker's rule calls answer with no `runtime.lastError`. A failed write to storage is in the status message. The matcher has the new rules in that case, and the next start has the older ones until the next list refresh.

The website permission. In Firefox the permission "Access your data for all websites" (`<all_urls>`) belongs to the user. Firefox shows it in the install question from version 127, but the user can switch it off on the Add-ons page, and a host permission that an update adds is not given without a question ([MDN, host_permissions](https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions)). Without it no request reaches the listener and no content script runs: nothing is blocked, with no error. So the platform layer asks Firefox (`permissions.contains`) at each start and at each permission change. While the permission is away:

- the toolbar button has a red "!" and its panel is `fx/access.html` in place of the popup;
- the panel has one button, **Allow on all websites** (`permissions.request`), and says where the switch is on the Add-ons page;
- the status message has `hostAccess: false`, and the `start` check of `scripts/firefox-smoke.mjs` fails.

When the permission is back, the normal panel and the normal button come back. Each check sets the panel, so a warning of an earlier background page does not stay.

YouTube responses. Firefox lets an add-on change a response before the page reads it (`webRequest.filterResponseData`). uBlock Origin uses this in Firefox for a part of its YouTube filters: network filters with `replace=` take the ad entries (`adPlacements`, `adSlots`) out of the player data (`/youtubei/v1/player`, `/youtubei/v1/get_watch`, `/watch?`, `/playlist?list=`). In Chrome the same filters exist as page scripts, which change the data after the page has read it. The Firefox build has both: the rewrite first, then the page scripts, which find nothing more to change.

- `firefox/src/responses.js` adds one `onHeadersReceived` listener (blocking) for the YouTube hosts and the types `main_frame`, `script` and `xmlhttprequest`, when the background page starts, so that Firefox wakes the page for it.
- A response is rewritten only when all of these are true: the `ubo-youtube` ruleset is on (it follows the master switch only and outranks **Allow this site**, as in Chrome: owner decision 3, Option A); a rule's condition matches (the matcher of `engine.js`); the method is GET or POST; the status is 200 to 299; the response is not a download; the type is text (`text/*`, JSON, JavaScript, XML); the charset is UTF-8 or not named.
- The body is collected whole, 10 MB at most (a larger one goes through unchanged, as in uBlock Origin). Each matching rule's expression is applied once, in rule order. A body that no rule changes is written back byte for byte. An error writes the original bytes.
- Until the rule file and the rulesets are loaded, a response waits for them, 5 seconds at most, then goes through unchanged.
- The status message has `responses`: the counts `rules`, `matched`, `rewritten`, `unchanged`, `passed`, `errors`, and the last error.
- The rules: `firefox/rules/youtube-responses.json` (8 rules on 2026-12-08, uAssets commit `0453b034`). The generator keeps the network filters of the `!#if cap_html_filtering` branch of the uAssets lists that the Firefox build can express. It skips and names the others: on 2026-12-08 one HTML filter (`##^`), which the page scripts cover.

## 5. Tests and checks

The Deno command of `TESTING.md` runs the Firefox test files (`test/firefox-*.test.js`, eight on 2026-12-09) with the others. They need no Firefox and no network.

```bash
node scripts/build-firefox.mjs
npx web-ext lint --source-dir dist/firefox
FIREFOX_PATH=<firefox binary> node scripts/firefox-smoke.mjs --idle
FIREFOX_PATH=<firefox binary> node scripts/firefox-smoke.mjs --popups
```

- `web-ext lint` is Mozilla's own check of a package. Result on 2026-12-08 (web-ext 10.9.0, version 0.3.17 with the parts): 0 errors, 1 warning, 0 notices. The warning is `COINMINER_USAGE_DETECTED` in `fx/rules/parts/general.3.json`: the rules name coin-miner hosts in order to block them. Before the parts the linter could not read the file at all (`FILE_TOO_LARGE`, an error). Name the warning in the notes for the reviewer.
- `scripts/firefox-smoke.mjs` uses a new profile and sends every host that is not a test host to a local proxy that refuses it (Firefox's own fallback to a direct connection is switched off). Its head comment gives the checks. It starts Firefox with system access (`MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` and `--remote-allow-system-access`): since Firefox 153 WebDriver may open an add-on page (`moz-extension:`) only with it. The test profile also switches off Firefox's built-in HSTS list, so that `http://youtube.com` reaches the local server.
- `--popups` adds the pop-up checks (section 11), each named `popup: <case>`: a test page opens a window in each way (`window.open`, a made link, a form, the `window.open` of a new empty frame, a frame of another site, two windows in one click) after a real click (WebDriver BiDi pointer actions) on plain content, on a button, on a link, or with no click. Each case says how many tabs must be open afterwards, whether the destination may be reached, and whether the opening tab shows the dot. A case fails when the page's opener never ran (`tried`), and a click in a frame of another site is made inside that frame: a WebDriver click on the top page does not reach another site's frame. The destinations are a host that the lists leave alone, a page that the lists block, and a site that the lists block whole (`adSiteHost`, taken from the packed rules at each run).

## 6. Checked in Firefox

**0.3.31.** The signed download passed 46 of 46 controlled checks in Firefox 162.0.1. In a separate test profile, Firefox found 0.3.31 through the GitHub feed, updated the signed 0.3.30 add-on and kept a saved setting. The updated copy loaded 19,412 rules. This test used a manual update check. The timing of the next automatic check remains unverified.

This section gets the Firefox version, the date and the result of each `scripts/firefox-smoke.mjs` run, and each manual test.

- 2026-12-08, Firefox 161.0.1 on Windows, the owner's PC, commit 99978ec: the smoke script stopped before its first check. Firefox refused the navigation to the add-on's settings page ("Navigation to moz-extension://... is not allowed in this context"). The add-on itself installed without an error. Corrected in the script (the flag above).
- 2026-12-08, the same PC and Firefox, commit 193f9dd (build 0.3.17), with `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` set by hand, three runs: **9 checks passed**, none failed: `start` (19,267 rules applied, 0 skipped, rules loaded in 356 to 545 ms, the all-websites permission granted), `block`, `hide`, `frame-hide` (the frame knew its top site), `threat`, `navigation`, `page-world`, `allow-site`, `allow-site-off`. Then the script stopped: `http://youtube.com` went to https (Firefox's HSTS list), so `response`, the script-control checks, `master` and `idle` did not run. Both causes are corrected in the script. One of the three runs printed two "Script terminated by timeout" warnings (a page-world script and `src/cosmetic.js` in `gap()`), probably while the test closed Firefox. UNVERIFIED.
- 2026-12-08, the same PC and Firefox, commit 5da8e3b (build 0.3.20), two runs with no help by hand: **14 of 16 checks passed** in both: the nine above, `scripts-off`, `scripts-balanced` (the other site's script never reached the server), `master-off`, `response-off`, `master-on`. Rules loaded in 314 to 3,410 ms (the first start of a new profile is the slow one). Failed, each a fault of the test, not of the add-on: `response` (the test URL had a port, so the rule `||youtube.com/youtubei/...` could not match; the rewrite listener counted no match), `scripts-strict` (scripts and the inline script were stopped and the policy header was set, but the test page had its `<noscript>` in the head, which `fx/noscript.js` leaves alone by design). `idle`: the background page did not unload in 12 s (idle timeout 4 s), while test tabs with the add-on's content scripts were still open. Corrected in the script: youtube.com goes through a local proxy (a PAC file) with no port, the test page has a body, and the idle check closes every tab first.
- 2026-12-08, the same PC and Firefox, commit 007aa14 (build 0.3.20): **16 of 16 checks passed**, no Firefox warning. The YouTube player reply lost `adPlacements` and `adSlots` (`matched 1`, `rewritten 1`; uBlock Origin's filters rename both keys to `no_ads`, as in uBlock Origin). Strict script control stopped the page's own, the other site's and the inline script, set the policy header and showed the `<noscript>` content. With `--idle`: 16 of 17; the background page did not unload in 12 s with every test tab closed (idle timeout 4 s; it kept its counters, `upMs` grew by the wait). Blocking went on, so this costs memory, not protection. Open: what keeps it alive. The script now records Firefox's own view of the background page during the wait (`idleWatch`).
- 2026-12-08, commits 3e581bf and 9101374 (build 0.3.22), `--idle`: 16 of 17 again, and `idleWatch` named the cause. Firefox reset the idle timer every 2.04 s, reason "event", each time in the same millisecond as one of the add-on's own list downloads (six lists, one after the other). The test profile mapped the list hosts to this machine, but the list URLs are https on port 443, where nothing listens; on Windows a refused local connection takes about 2 s, so the first list refresh was still running when the idle check waited. A fault of the test, not of the add-on: a refresh that ends lets the page go idle. Also seen: Firefox itself asked Mozilla's settings and update servers and downloaded two media plugins, so the run was not offline. Corrected in the script: every host that is not a test host goes to the local proxy, which refuses https at once (`refusedHosts` in the output).
- 2026-12-08, commit 377569b (build 0.3.22), `--idle`: **17 of 17 checks passed.** The background page stopped after the 4 s idle timeout (Firefox's own suspend and shutdown events, no reset), and the first request after the wait started it again: up 658 ms, rules loaded in 225 ms, the ad still blocked. The add-on made no request in the wait; all eight list hosts were refused by the local proxy. Firefox's own settings requests were refused too, but Firefox then sent them directly (its fallback for its own requests when a proxy fails, `network.proxy.failover_direct`, [bug 1720221](https://bugzilla.mozilla.org/show_bug.cgi?id=1720221)): three outside connections on port 443 were seen. The test profile now sets that preference to false; not run again yet. One Firefox warning: "Script terminated by timeout" in a function `pageHost` of anonymous code (not identified; the popup has a function of that name, but the popup was not open).
- 2026-12-09, the same PC and Firefox: **the freeze after an install** (the owner's report: Firefox froze right after the install of the signed 0.3.22). `scripts/firefox-freeze-probe.mjs`, headless, a new profile for each run, 12 tabs of 4 frames each (60 documents), the list hosts reachable. Longest stop of Firefox's own window / memory peak of all Firefox processes / bytes in `storage.local`:
  - no add-on: 12 ms / 1,481 MB;
  - 0.3.22 signed: 45,716 ms / 19,420 MB / 15,596,913 (the machine has 16 GB). The stop began in the second the refreshed rules were stored (`fxDynamicRules`, 6.8 MB). A test write of 8 MB to `storage.local` alone stopped the window for 1.5 s, a second one for 3.0 s, its removal for 1.4 s;
  - 0.3.22 with the list hosts refused: 1,325 ms / 5,341 MB / 880,601 (the hide rules of the package, 8,612 keys);
  - lists and dynamic rules in the big store, hide rules still in `storage.local` (commit 61bc313): 2,818 ms / 17,214 MB / 881,448. The memory grew by about 500 MB each second in the web page processes, and fell back after 35 s;
  - 0.3.25 (commit af6813a, hide rules in the big store too): 24 ms / 1,759 MB / 3,760. With 30 tabs (150 documents): 55 ms / 3,205 MB (2,478 MB before the install). The refresh ended 6 s after the install. `scripts/firefox-smoke.mjs`: 16 of 16, `hide` and `frame-hide` among them (the hide rules reach a page by a message).
  - A run of 0.3.22 with 40 tabs of 6 frames used up the machine's memory (one Firefox process reached 53 GB of virtual memory) and did not end. Do not repeat it with a build that has such a fault.
  - Not measured: the owner's own Firefox with real sites, a signed 0.3.25, the update of an installed 0.3.22.
  - Cause: `storage.onChanged`. Firefox gives each change of `storage.local`, with the old and the new value, to each document in which a content script listens (`src/cosmetic.js` and `src/settings/flags.js` do, in every frame).
- 2026-12-09, Firefox 162.0 on the owner's PC, build 0.3.27 (commit a974e3a): **pop-ups** (the owner's report: the Firefox build lets pop-ups open). A probe of 22 cases in `scripts/firefox-smoke.mjs --popups`: a test page opened a window to another site in each way that pop-up scripts use, with real clicks (WebDriver BiDi pointer actions).
  - Stopped already: `window.open` with no click, also in a frame of another site; `window.open` from a click on plain content; a second window in one click (the page guard `src/guards/popups.js` runs in Firefox). The case with a click in a frame of another site proved nothing (see the next entry). A destination that the lists block never loaded (`NS_ERROR_ABORT`).
  - Cause A: each pop-up to a page that the lists block left an empty `about:blank` tab open, whatever opened it (also a real link and a middle click). Nothing closed it.
  - Cause B: after a click on plain content the destination opened when the page used a made link (`<a target=_blank>` and its `click()`), a form with `target=_blank`, or the `window.open` of a new empty frame. The page guard wraps only the page's own `window.open`.
  - By design (the page guard's rule): a click on a button or on a link of the same site may open one window to another site.
  - What the background page sees of a pop-up: `tabs.onCreated` with `openerTabId` and no address, then 10 to 30 ms later the `main_frame` request of the new tab with `originUrl` = the address of the opening page. A real link with `target=_blank` and a middle click look the same.
  - The fix is the pop-up blocker of section 11 (0.3.28); the next entry is its run.
- 2026-12-09, Firefox 162.0 on the owner's PC, commit be254ba (the code of 0.3.28 before the version number was set), `scripts/firefox-smoke.mjs --popups`: **45 of 45 checks passed** (the 16 checks of the smoke run and 29 pop-up checks with real clicks), exit 0, no Firefox warning. The blocker counted `listed` 5, `popunder` 5, `adsite` 2, `kept` 0, no error. The destinations: `smoke-pop.example` (an ordinary site), `0i0i0i0.com` (a page block of the packed rules), `2020mustang.com` (blocked whole by the packed rules).
  - Rule 2: after a click on plain content, the tab of a made link, of a form, of the `window.open` of a new empty frame and of a new window from a new empty frame was created, its request was cancelled (`NS_ERROR_ABORT`), and the tab was removed. The destination was not reached. The dot showed on the opening tab.
  - Rule 1: each of the five pop-ups to the blocked page was removed: a button with `window.open`, a button with a new window, a made link, a real link with a new tab, a middle click on a real link.
  - Rule 3: after a click on a button, and on a link of the site, the tab to the ad site was cancelled and removed. A real link to the same ad site opened, clicked and middle-clicked.
  - A new window with a size came with no `openerTabId`, in a window of its own. The blocker found the opening tab by the page that the request names, closed the window (rule 1 and rule 2) and set the dot.
  - Opened, as they must: a real link to another site (a click, a middle click); a button and a link of the site that open an ordinary site; the first of two windows of a button (the page guard stopped the second); the site's own page; a made link with pop-ups allowed on the site. With pop-ups allowed, a blocked page kept its empty tab. With pop-ups blocked again, the made link was closed again.
  - The page guard stopped `window.open` with no click, and from a click on plain content, before a tab existed.
  - Two of the 29 cases proved nothing: a click on plain content in a frame of another site, with `window.open` and with a made link. No tab was created and no dot showed, because the test's click on the top page never reached the frame's page (WebDriver gives such a click to the top page only). Corrected in the script: the click is made inside the frame, and each case fails when its opener did not run. Run again in the next entry.
- 2026-12-09, the same PC and Firefox, commit d01d9d4 (build 0.3.28), `scripts/firefox-smoke.mjs --popups` with the corrected script: **45 of 45 checks passed**, exit 0. The blocker counted `listed` 5, `popunder` 7, `adsite` 2, `kept` 0, no error.
  - The two frame cases ran this time (`tried`). A click on plain content inside a frame of another site: `window.open` was stopped by the page guard in the frame (no tab, the dot showed); a made link got a tab with `openerTabId` of the page, and the blocker cancelled its request and removed the tab (rule 2; the dot showed).
  - In this run the page guard did not stop "click on plain content, `window.open`" in the top page: `window.open` gave the page a window, and the tab was created. The blocker cancelled its request and removed the tab 90 ms after it was made (rule 2). In the run before, the page guard stopped the same case with no tab. So the page guard is not always in time in Firefox, and the background page is the part that holds. Not examined: why the guard was late or off on that page.
  - One Firefox warning: "Script terminated by timeout" in `src/settings/features.js` (`resolve`), called from the `load` function of `src/settings/flags.js`. The probe of build 0.3.27 had the same kind of warning (in `overrideFor`, through the same call), and the run of be254ba had none: it comes and goes, and it is older than the pop-up blocker. It may be the reason for the late page guard above (a page whose flag script was stopped gets no switch). UNVERIFIED; see `TODO.md`, section F, item 9.
- 2026-12-25, Firefox 162.0.2 on the same PC, new profile, `feat/blocking-audit`, `scripts/firefox-smoke.mjs --popups`: **44 of 45 checks passed**, and each pop-up case ended as wanted. The one that failed only counts the closed tabs: the page guard now stops made links and forms before a tab exists, so the background page closes fewer (2 pop-unders and 4 blocked pages, before at least 5 of each). The script expects the lower numbers since then.
- 2026-12-25, the same Firefox, `trial/one-click`: **45 of 45 checks passed**. The window that a script opens beside a link of the site is closed now (one click, one destination).
Open questions that only a real Firefox answers:

- Does Firefox hold a request until the background page has started, at browser start and after the page unloaded?
- How long does the background page need to load the rules after it unloaded (`loadMs` in the status message)?
- Does Firefox let the platform layer set `chrome.declarativeNetRequest`? If not, the status message has `facade: false` and the worker writes no rule.
- Do the flag channel (`src/settings/flags.js`), the hide rules (`src/cosmetic.js`), the popup and the settings page work as they are?
- Do Twitch (the vaft script in the page world), YouTube and Kick play with the build installed?
- Does the YouTube rewrite reach the player data, and does a video then start with no ad (`responses.rewritten` in the status message)? The smoke script checks the rewrite only against its own server.
- With the website permission switched off on the Add-ons page: does the button show the "!", and does **Allow on all websites** in its panel bring the question of Firefox?
- The pop-up blocker (section 11) on real pop-up sites, in the owner's own Firefox: which pop-ups still open, and which wanted windows close? The run of 2026-12-09 used test pages.
- Script control (the `scripts-*` checks of the smoke script): does balanced stop another site's script before it leaves the browser, does strict's policy header stop inline scripts, and does `fx/noscript.js` show the `<noscript>` content? By hand: the address-bar button and its panel, a page served by a service worker (Firefox may not show its responses to `webRequest`), and a day of normal browsing in balanced mode.

## 7. Not built yet

In the order of the plan:

1. A page that says why a navigation was blocked (now the tab stays where it was).
2. Signing: built (section 8); the first run waits for the owner's API key.
3. Twitch playlists rewritten in the background page, so that no hook runs in the Twitch page. The response rewriting of section 4 is the base for it.
4. More rule types for the matcher: path filters of the lists, redirects to neutral files, removal of tracking parameters, CNAME uncloaking with the `dns` API. Each one needs its own check for false positives.
5. Firefox for Android. The overlay does not declare it. addons.mozilla.org lists an add-on for Android only with an empty `browser_specific_settings.gecko_android` object in the manifest; the install itself does not need it ([Extension Workshop, version compatibility](https://extensionworkshop.com/documentation/publish/version-compatibility)). Add it only after a test on Android.
6. The lists' pop-up filters (`$popup`) for pop-up tabs. The list engine parses them (`popup`, `popupCancel` and `popupAllow` of a parsed list in `src/general/update.js`), and the packed rules keep only those that name a whole landing page. The pop-up blocker (section 11) could ask them for each new tab that a page opened. It needs its own check for false positives.
7. Pop-ups in Chrome. The three ways around the page guard of section 11 are a property of the page guard, so the Chrome build has them too (UNVERIFIED in Chrome; measured in Firefox only). Chrome's worker cannot answer a request, but it can see a new tab and close it. A separate change.

## 8. Signing and addons.mozilla.org

Firefox release and beta install only an add-on that Mozilla signed. This is true for a private add-on too. An unsigned build loads only with **about:debugging**, **This Firefox**, **Load Temporary Add-on** (until Firefox closes), or in Developer Edition and Nightly.

- Two routes: self-distributed (a signed file, no public page) or listed on addons.mozilla.org. The add-on policies apply to both.
- The add-on id (`gecko.id` in the overlay) is permanent after the first submission. Do not change it.
- The first submission needs the owner's approval, a Mozilla account and its API key.

### Self-distributed signing (built 2026-12-08)

The owner chose the self-distributed route first (2026-12-08): a permanent install from a signed file, no public page. Listed comes later.

- `.github/workflows/firefox-sign.yml` runs after each successful release run, or by hand (Actions, firefox-sign, Run workflow). It checks out the tag `v<version>`, runs the Firefox tests, builds the zip, packs the tag's source with `git archive`, and runs `scripts/amo-sign.py sign` of `main` (copied before the tag is checked out, so a fix of the signer also signs an older release). That script uploads on the unlisted channel, waits for Mozilla's validation, creates the version with `firefox/amo-review-notes.md` as the notes for the reviewer, attaches the source, waits for the signature (at most 30 minutes) and downloads the signed file. It checks that the signed file holds every file of the build unchanged plus `META-INF/`; only `manifest.json` may differ, because Mozilla rewrites it when it signs, and it must keep the add-on id and the version. The log names each change of `manifest.json` ("Mozilla changed manifest.json: ..."). The workflow then attaches `adgecko-firefox-<version>.xpi`, its `.sha256` and `adgecko-firefox-updates.json` to the release.
- Key: the repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` (the "JWT issuer" and "JWT secret" of the key page). Only the signing step gets them. The script uses the Python standard library, so no package from npm or PyPI sees the key. Without the secrets the workflow stops with a notice and the release is not affected.
- First run, 2026-12-08, after the release of 0.3.22: Mozilla answered "Unknown JWT iss (issuer)"; the pasted secret ended with a line break. The signer now ignores spaces and line breaks around both values and stops on one inside a value.
- Second run, 2026-12-09: Mozilla validated (0 errors, 1 warning) and signed 0.3.22 on the unlisted channel, but the download check stopped the run: the signed file has another `manifest.json`. The check now accepts a rewritten `manifest.json` with the same add-on id and version, prints the changes and refuses any other changed file.
- Third run, 2026-12-09, by hand for 0.3.22 after that fix: it took the version that existed at Mozilla (no new upload), and the only change Mozilla made to `manifest.json` was its layout ("formatting only"). The release v0.3.22 has `adgecko-firefox-0.3.22.xpi` (5 signature files in `META-INF/`), its `.sha256` and `adgecko-firefox-updates.json`; the update manifest is also served at the `update_url` (`releases/latest/download/...`, checked with curl). UNVERIFIED: the install on the owner's PC, and the automatic update, which needs a second signed version.
- A second run for the same version uploads nothing: the script finds the version at addons.mozilla.org and waits for it. A release that has its `.xpi` already is left alone.
- The Firefox overlay sets `gecko.update_url` to the latest release’s `adgecko-firefox-updates.json`. Firefox followed the GitHub redirect during the [0.3.31 update check](#6-checked-in-firefox). Remove this field before submitting a listed version to Mozilla.
- A Firefox-only fix (`revision` in the overlay, section 3) needs a new release tag too, because the workflow builds tags.
- Install: download `adgecko-firefox-<version>.xpi` from the release, then drag it into a Firefox window, or open it with about:addons, the gear, **Install Add-on From File**. A temporary install of an unsigned build (about:debugging) needs no key and ends when Firefox closes.

What only the owner can do, once:

1. Sign in at <https://addons.mozilla.org/developers/> with a Mozilla account (or create one), switch on two-step authentication when the site asks (the developer pages need it since 2021; [Mozilla's add-ons blog](https://blog.mozilla.org/addons/2021/03/11/two-factor-authentication-required-for-extension-developers)), and accept the developer agreement.
2. Open <https://addons.mozilla.org/developers/addon/api/key/> and generate credentials.
3. In the repository, Settings, Secrets and variables, Actions, add two repository secrets: `AMO_JWT_ISSUER` with the JWT issuer and `AMO_JWT_SECRET` with the JWT secret. Never paste them into a chat, an issue or a file.

The release workflow has successfully submitted real builds for signing. For local tests, the fake API of `test/fixtures/fake-amo.py` follows the AMO API v5 documentation and web-ext 10.9.0 (`lib/util/submit-addon.js`), read on 2026-12-08.
- Data: the manifest declares "none". The built-in data consent needs Firefox 140 on desktop and 142 on Android.
- Minimum version: Firefox 148, the first version with `location.ancestorOrigins` ([Firefox 148 for developers](https://developer.mozilla.org/Firefox/Releases/148), bug 1085214). The shared content scripts read it to learn the top site of a frame (`src/cosmetic.js`, `src/settings/flags.js`). Every Firefox that Mozilla still updates is newer: the release is 161, and ESR 140 ended in September 2026 (ESR 153 is the current ESR).
- Notes for the reviewer must name the two vendored files with their source: `src/vendor/vaft.user.js` (pinned to a commit of a fork, `scripts/vendor-pins.json`) and `src/vendor/ubo-youtube.js` (made by `scripts/sync-ubo-youtube.mjs` from uBlock Origin scriptlets). The policy asks for release versions of third-party files. A reviewer can ask for a change.
- `src/vendor/ubo-youtube.js` is machine-made code. The policy permits that only when Mozilla can review the source it was made from. Plan: a source archive of the commit with each submission (the repository has the generator and its pin), and the command in the notes for the reviewer. `firefox/rules/youtube-responses.json` is data, not code, but it is generated too: name `scripts/sync-firefox-youtube.mjs` in the same notes.
- `userScripts`: the policy of 2026-12-01 permits it to user script managers only. The overlay removes it (`permissions_remove`), so it cannot reach the Firefox manifest from the Chrome manifest; a test checks it.

Policy: [Add-on Policies](https://extensionworkshop.com/documentation/publish/add-on-policies/), last update 2026-12-01 (read on 2026-12-08).

## 9. Script control (the NoScript part)

The owner uses uBlock Origin, NoScript and Privacy Badger in Firefox and asked whether the Firefox build can be all three (2026-12-08). This section is the NoScript part, and section 10 the Privacy Badger part. Status: built, off by default, UNVERIFIED in Firefox. Owner decisions of 2026-12-08: off for new installs; the library CDNs stay known services in balanced mode; script control in Chrome later, after a test in Firefox.

Why not NoScript's model. NoScript blocks every script, also the site's own, until the user trusts the site. Every site then needs its own entry, and a default list of trusted hosts cannot fix that. The default here is uBlock Origin's "medium mode": a site's own scripts run, other sites' scripts need an allow. NoScript's model is the strict mode.

Modes (for the site in the address bar; a site can have its own mode, the default is for all others):

- **Off** (default): every script runs.
- **Balanced**: scripts and frames of the site of the document run, and of a site of the same owner; other sites' scripts and frames run only when allowed: a known service, or the user's allow.
- **Strict**: no script runs until allowed, also not the site's own and not inline. Only captcha, payment and sign-in services are known. Inline scripts are stopped by a `Content-Security-Policy: script-src 'none'` header that the add-on adds to the document's response (Firefox applies every policy header, so the site's own policy stays). `fx/noscript.js` then shows the page's `<noscript>` content, but only in a document that got that header (a page that a service worker served from its cache gets none, since 0.3.29), and without script elements, event attributes or `javascript:` addresses (audit of 0.3.28, MEDIUM-04). To trust such a site, pick **Balanced** for it in the panel.

Order of a decision (scripts and frames; the first that matches wins):

1. The filter lists (the platform layer asks them first). An allow below never lifts a list block, so an ad or a hijacked CDN stays blocked.
2. The user's choice for this site: a block, then an allow; then an allow for this tab (until the tab closes).
3. The user's choice for everywhere: a block, then an allow. The nearer choice wins (since 0.3.29): **Allow** on one site works for a host that is blocked everywhere, and a block on one site for a host that is allowed everywhere. Before, a block everywhere came first, and **Allow** and **This tab** did nothing on such a row.
4. Balanced only: the site of the document (a frame of the same site always loads), then a site of the same owner.
5. A known service (`firefox/rules/script-allow.json`) of the mode, over HTTPS, under its paths.
6. Blocked.

Never controlled: the stream sites (Twitch, YouTube, Kick, with their own handlers), a site with **Allow this site**, and everything while the master switch is off. "Site" is the registrable domain (`src/threat/psl.js`). The rules of a page are those of its top site. A script in a frame is judged against the frame's own site for step 4, so the scripts of an allowed Vimeo frame are its own. Until the settings are read (5 seconds at most) a request waits; on an error it goes through. A request that went on after the 5 seconds is not judged, counted or listed later (since 0.3.29). A request from a frame with no address of its own (`about:srcdoc`, `data:`, `blob:`) is judged with the nearest document above it that has one (since 0.3.29; UNVERIFIED in Firefox what such a request reports).

The known services (35 entries, 37 hosts, checked against vendor pages on 2026-12-08): captcha (Cloudflare Turnstile, reCAPTCHA, hCaptcha, Arkose), payment (Stripe, PayPal, Braintree, Square, Plaid, Apple Pay, Google Pay), sign-in (Google, Apple, Microsoft) in both modes; video (YouTube and Vimeo embeds), maps (Google Maps, Mapbox) and library CDNs (Google Hosted Libraries, jQuery, cdnjs, BootstrapCDN, jsDelivr, unpkg) in balanced only. Rules for an entry: an exact host (a subdomain wildcard only where the vendor gives each customer a subdomain), HTTPS only, a path prefix where the host serves other things, a vendor page that names it, never a host where anyone can put a file (`storage.googleapis.com`, `*.github.io`, `*.cloudfront.net` and the like) and never a whole company domain. jsDelivr and unpkg are balanced only: anyone can publish there, and in balanced a page can run its own code anyway. `/s/player/` of `www.youtube.com` is not named by a vendor page.

Same owner: `firefox/rules/script-owners.json`, 478 groups (x.com with twimg.com, vimeo.com with vimeocdn.com, reddit.com with redditstatic.com), from Privacy Badger's hand-kept list (EFF, GPLv3). The generator takes out hosts where users upload files (`googleusercontent.com`, `windows.net`, `imgur.com` and others). Not used: Disconnect's entity list, the source of Firefox's own list. Its licence is CC BY-NC-SA 4.0 (its `license` field, read 2026-12-08), which a GPLv3 add-on cannot ship; the README of Mozilla's copy still says GPL.

Same owner, Adgecko's own groups (since 0.3.27): `firefox/rules/script-owners-own.json`, 31 groups for popular sites that Privacy Badger's list does not cover (whatsapp.com with whatsapp.net, quora.com with quoracdn.net, homedepot.com with thdstatic.com). Collected on 2026-12-09 from public facts only: page loads of the 710 most visited sites, the names on TLS certificates, redirects, and the owners' own pages. Each group names what the page load showed and its proof. A group that names a site of a Privacy Badger group joins that group. Method, the rules for a new group and the pairs left out for lack of a proof: `docs/same-owner-pairs-2026-12.md`. Disconnect's list was not used, also not as a checklist.

The panel of the address-bar button (`fx/scripts.html`) lists the page's blocked scripts and frames by site, with **Allow** (this site), **This tab** and **Undo** (for all three choices, also for one tab); folded, the allowed ones of other sites with the reason and **Block**, and the blocks of the filter lists. A choice shows at once: the site moves to the other list, and **Reload page** is the next step (since 2026-12-23; before, the row stayed as it was until the page was loaded again). A strict page whose own scripts are stopped has one row for them ("This site's own scripts"), so the button shows a block and the row has the **Allow** buttons, also on a page with no script file (since 0.3.29). An allow or a block of a site for every site (the NoScript import makes them) also takes that site's single hosts out of the other list (an imported `bad.example.com`). A change applies at the next load (**Reload page**). The settings page (`fx/scripts-settings.html`) has the default mode, the rules of each site, the sites allowed or blocked everywhere, and the NoScript import. **Remove** there takes away that one entry; until 0.3.28 it also took every other host of the same site out of both lists. The background page answers these pages only when the sender's address is under the add-on's own origin.

NoScript import: a backup file of NoScript (Options, General, Backup, Export), chosen or pasted on the settings page; nothing is imported unless the user does it. `policy.sites.trusted` becomes "allowed everywhere", `untrusted` "blocked everywhere", a `custom` site with the `script` capability "allowed everywhere". NoScript trusts a source site on every page, and these lists do the same. The forms `§:example.com`, `*.example.com`, `https://www.example.com:8443/path` and `example.com` all become the host and its subdomains (script control has no rule per scheme or port). Other capabilities (media, fonts, WebGL) are not controlled.

Messy files (the owner's answer of 2026-12-09: "imports might be messy with no clear structure"): the import reads what it can and names the rest.

- JSON: the first object with a `trusted`, `untrusted` or `custom` list, wherever it is (a part of a backup works); a JSON array is a list of trusted sites. A file that starts like JSON but does not parse is refused as cut off.
- Other text: a list of sites, one per line or separated by spaces or commas; `#` comments; a line `[UNTRUSTED]` or `blocked:` starts blocked sites, `[TRUSTED]` or `allowed:` allowed ones; in `name=value` only the value is read.
- Skipped and named in the result: entries that are not a web site (`about:`, `file:`, add-on pages, a name without a dot, an e-mail address, a version number), a `custom` site without scripts, NoScript's temporary sites, and (since 0.3.29, audit of 0.3.28, MEDIUM-03) a public suffix or the parent of a shared platform (`github.io`, `co.uk`, `a.run.app`, `googleusercontent.com`): each would cover the sites of many owners. A single-service platform such as `live.com` (in NoScript's own defaults) is imported. A choice for a bare public suffix in the panel or on the settings page is refused, and such an entry saved before 0.3.29 stands for that one host only. The user's own choices win over the file. A list holds 500 sites; the rest is counted as not added.
- The settings page shows the sites added and up to 20 skipped entries with the reason, and **Undo this import** removes exactly the sites that import added. Checked in the Deno suite (`test/firefox-scripts.test.js`); UNVERIFIED in Firefox and with a real NoScript backup.

Storage, all Firefox only: `fxScripts` (`storage.local`: `{ v, mode, sites: { "<site>": { mode, allow, block } }, allowEverywhere, blockEverywhere }`), `fxScriptsTemp` (`storage.session`: the allows for a tab). No data leaves the browser.

Not built (on purpose or not yet):

- NoScript's XSS filter, ClearClick and TabGuard: large, with false positives, and partly covered by today's browsers.
- Per-capability control (media, fonts, WebGL, `fetch`): NoScript's custom mode. Not asked for.
- A page served by a service worker can skip `webRequest`; NoScript has the same limit. UNVERIFIED.
- The Chrome build has no script control. Chrome could do balanced mode with declarativeNetRequest rules (`domainType: thirdParty`, `resourceTypes: script`) and strict mode with `contentSettings`; that is a separate decision.

## 10. Trackers (the Privacy Badger part)

Privacy Badger learns trackers in the browser. Its makers turned that learning off by default in October 2020: a website could read what was learned and use it to recognise the browser. Since then Privacy Badger blocks from a list that EFF's crawler learns (Badger Sett). The Firefox build does not learn either.

Owner decisions of 2026-12-08:

- **Badger Sett is added only if it blocks much that Adgecko's lists do not.** Measured on 2026-12-08 (Badger Sett 2026.12.7, the bundled rules of 0.3.17, the Firefox matcher, a third-party request from another site): Privacy Badger blocks 704 sites (seen tracking on 3 or more sites, not cookie-only). Adgecko blocks 510 of them whole and 94 in part (some of their hosts), 100 not at all. About a third of the 100 look like plain ad or tracking hosts (judged by name, not checked one by one); the others are social buttons and logins (facebook.com, twitter.com, instagram.com, disqus.com), cookie-consent banners (cookiebot.com, osano.com), site tools and cam sites, which Adgecko leaves alone so that sites keep working. Balanced script control blocks their scripts on other sites anyway. Result: not added.
- **Global Privacy Control:** Adgecko sends nothing. The script settings page names Firefox's own switch ("Tell websites not to sell or share my data").
- Cookies: Firefox gives each site its own cookie store by default (Total Cookie Protection), which covers most of what Privacy Badger's cookie blocking did.

Not built: Privacy Badger's click-to-load buttons for social widgets.

## 11. Pop-ups

The owner's report of 2026-12-09: the Firefox build lets pop-ups open. The probe of section 6 (entry of 2026-12-09) found two causes: the empty tab that a blocked pop-up leaves, and three ways of opening a window that the page guard does not see. Since 0.3.28 the background page has a pop-up blocker of its own (`firefox/src/popups.js`). The page guard stays as it is: it stops what it can in the page, before a tab exists. Checked in Firefox 162 on test pages (section 6, the second entry of 2026-12-09); UNVERIFIED on real pop-up sites.

Why in the background page: a page script can open a tab in more ways than a guard in the page can wrap (a made link, a form, the `window.open` of any new frame), and a script in the page cannot close a tab. The background page sees every new tab and its first request, and it may answer that request. Chrome's worker has no blocking `webRequest`; this part is Firefox only.

**Which tab is judged.** A tab that is at most 10 s old, with its first request (type `main_frame`) and the redirects of that request, when a web page asked for it (`originUrl` is a web address, or the `moz-nullprincipal:` address of a sandboxed frame). Never a tab that shows a page already, an address that the person typed, a bookmark, a restored tab, or a tab that another add-on opened. A click inside the new tab makes it the person's own tab: it is not judged after that.

**The rules**, the first that matches:

| | When | What happens | Counter |
|---|---|---|---|
| 1 | The lists block the page (a page block, or the threat tier). | The request is cancelled already (section 4). The empty tab is closed. | `listed` |
| 2 | The last click in the opening tab, at most 5 s ago, was a plain left click on page content: not on a link, not on a button, no key held. The new tab goes to another site. | Cancelled and closed. The page guard's rule, for every way of opening a tab. | `popunder` |
| 3 | There was a click in the last 5 s, it was not on a link that explains the new tab, the network blocking is on for the opening site, and the lists block every request to the destination's site, also the site's own: its address as a frame of itself, and its home page as a frame and as a script of itself. | Cancelled and closed. Such a site is an ad host: none of its pages can work with Adgecko on. | `adsite` |

A redirect of the first request is seen by rule 1 only: a pop-up that starts on an ordinary host and is sent to a blocked page is closed there. Rules 2 and 3 judge the first address.

**What stays open:**

- A tab on the same site as the opening page (the page in the address bar, or the frame that asked).
- A sign-in, payment or share window: the list `ALLOWED_DESTINATIONS`, a copy of the page guard's list (`test/firefox-popups.test.js` keeps the two equal).
- Rule 3: a click on a link whose host or site is the destination; a click on a link to another site (a script may put a redirector into an outbound link at the click); a destination that is navigation-exempt or protected (`src/general/filter-options.js`: affiliate redirectors, never-block hosts).
- A click on a button, or on a link, that opens a site which the lists do not block whole. This is the page guard's rule too: a button may open one window. A redirector that the lists block as a third party only, and that has a site of its own, is not an ad host for rule 3. Measured on 2026-12-09 with 104 real addresses against the packed rules: a rule "blocked as a frame of another site" would also close affiliate links (Awin, Rakuten, ShareASale, Skimlinks, VigLink, CJ), `t.co` and the dashboards of analytics services. So rule 3 asks for a site that is blocked whole.
- Everything when no click is known (rules 2 and 3): a page where the click reporter does not run, a click more than 5 s ago, a report that did not come. Rule 1 needs no click.
- The last tab of the last window, always (closing it would close Firefox). The request is still cancelled, and the counter `kept` goes up.

**Off:** with the master switch; on a site with **Allow this site**; on a site with pop-ups allowed (the popup's card, `guardPopups`), for the page in the address bar and for the frame that asked; on the stream sites. Until the settings are read, and on any error, nothing is closed (`error` in the status).

**The click reporter** (`firefox/src/gestures.js`, a content script of the Firefox build: every frame of an ordinary site at `document_start`, also `about:blank` frames, never on the stream sites). The background page cannot see what was clicked. For each real click and key press (`isTrusted`; a page script cannot make one) the reporter sends one message `{ source: "adgecko-fx", type: "gesture", kind, links }`:

- `kind`: `plain` (a left click with no key held, on page content), `link` (on a link, with any mouse button and any key), `control` (on a button or its like: `button`, `summary`, `select`, `label`, an `input` of type button, submit or image, `role=button` or `role=link`; the page guard's list), `other` (a middle or right click, a click with a key held, or a key press, not on a link).
- `links`: the host names of the clicked link, four at most, also a host that a page script puts into the link between the press and the click. Host names only: no path, no query.

Nothing else leaves the page: no text, no address, no position. The background page keeps the last report of each tab in memory, uses it for 5 s, and stores nothing. It accepts a report only from this add-on's own content scripts in a tab, and it cleans the host names. Equal reports in a row are sent once a second, key presses once in four seconds. The listeners are on the window in the capture phase; they change nothing in the page and stop no event.

The report and the request are two messages on two paths. The blocker waits 40 ms for the report, and 150 ms more when it has none; then it lets the tab open. A tab to the opening page's own site, a sign-in, payment or share window, and every tab where the blocker is off are answered at once, with no wait. Another new tab that a page opened is held 40 ms, or about 0.2 s when no click report came.

**The dot.** A closed pop-up shows the magenta dot on the tab that opened it, and the popup's card shows its address, through the shared worker: the build puts a relay object into `GeckoGuardRelay` before the worker loads, and the worker puts its function for a guard event into it (`src/general-background.js`; the same kind of seam as `GeckoListStore`). The Chrome build has no relay, and the worker then does nothing. Since 0.3.35 the relay also carries the address of the closed tab and whether a click came before it, and a domain that the visitor always allows from the site (`windowAllow`) is left open.

**The status message** has `popups`: `ready`, `error`, `closed` (`listed`, `popunder`, `adsite`), `kept`, and the number of tabs and clicks in memory.

**Permissions.** None is new. `tabs.onCreated`, `tabs.get`, `tabs.query`, `tabs.remove` and `windows.getAll` need no permission; the address of a tab comes with the host permission that the build has.

**Limits, known:**

- A click on a button that opens an ad site which the lists do not block whole: the tab opens (see above).
- A wanted window to another site from a click on something that is no link and no button (a picture or a box with a click script): closed by rule 2, as the page guard does for `window.open`. The dot shows it, and **Allow pop-ups on this site** lets it open.
- A pop-up from a stream site, or from a page of Firefox itself or of another add-on: not judged.
- A pop-up that loads an ordinary page first, when that page then goes to a blocked address with a script: only the first request of a tab and its redirects are judged. The blocked address is stopped by the lists; the tab stays.
- A page that opens the pop-up more than 5 s after the click, with a timer: Firefox's own pop-up blocker handles a window without a click; rule 1 still closes a blocked page.
- A pop-up window (`window.open` with a size) has no `openerTabId` in Firefox's report. The blocker then takes the tab with a fresh click whose page the request names (seen to work in Firefox 162, section 6). With two tabs on the same address and a click in each within 5 s, it takes the later click's tab; the gate and the dot then belong to that tab.

Tests: `test/firefox-popups.test.js` (the blocker against the model of the Firefox APIs), `test/firefox-gestures.test.js` (the reporter with a model of a page), `test/firefox-build.test.js` (the load order, the content script entry, no new permission). In a real Firefox: `scripts/firefox-smoke.mjs --popups` (section 5).
