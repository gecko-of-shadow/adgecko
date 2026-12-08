# Adgecko for Firefox

Status: first build, 2026-12-08. Not released. Not signed. UNVERIFIED in Firefox: each statement about behaviour in this document, until `scripts/firefox-smoke.mjs` or a test on the owner's PC proves it. The section "Checked in Firefox" names what was run.

The Firefox build is made from the same files as the Chrome extension. It is not a copy with small changes: the network layer is different, because Firefox permits a different one.

## 1. Design

| Part | Chrome build | Firefox build |
|---|---|---|
| Manifest | Version 3, service worker | Version 3, background page that unloads when idle. Firefox has no extension service worker. |
| Network blocking | The browser's rule tables (declarativeNetRequest) | The matcher of Adgecko (`firefox/src/engine.js`) on the blocking `webRequest` API |
| Rule objects | declarativeNetRequest rules | The same objects. The matcher reads them. |
| List engine, threat tier, settings, popup, settings page, site scripts, page guards | `src/` | The same files, not changed |
| Permissions | `storage`, `alarms`, `declarativeNetRequest`, the list hosts | `storage`, `alarms`, `webRequest`, `webRequestBlocking`, the list hosts, `<all_urls>` |

Why the matcher and not the rule tables:

- Firefox permits 5,000 dynamic declarativeNetRequest rules. Chrome permits 30,000, and the list engine is written for that number.
- One place decides a request. An allow rule (**Allow this site**, **Allow this domain**, a list exception) is always seen together with the block rules.
- A host lookup is a hash lookup: about 3 microseconds for one decision against the 213,509 packed hosts (Deno on the build machine, `test/firefox-engine.test.js`).
- The matcher can get rule types later that a rule table cannot express (section 7).

Why the same rule objects: the shared worker (`src/general-background.js`), the list engine (`src/general/update.js`) and the threat tier write declarativeNetRequest rules. The platform layer gives the worker an object with the five `chrome.declarativeNetRequest` calls that it uses. The worker runs unchanged, and the two builds block the same requests. `test/firefox-engine.test.js` compares the matcher with the offline matcher of the tests (`test/fixtures/dnr-matcher.js`) on the packed rules.

Why Manifest V3: Firefox keeps the blocking `webRequest` API and response rewriting in Manifest V3. Manifest V2 would only add a background page that stays loaded. Use it only if the restart time of the background page is too long (section 6).

## 2. Files

| Path | Purpose |
|---|---|
| `firefox/manifest.overlay.json` | What the Firefox manifest has that the Chrome manifest has not: permissions, the add-on id, the minimum version, the data declaration. No content script, no icon and no version: these come from `manifest.json`. |
| `firefox/src/engine.js` | The matcher (`GeckoFxEngine`). No browser API. |
| `firefox/src/platform.js` | The platform layer (`GeckoFxPlatform`): `importScripts()` that does nothing, the `chrome.declarativeNetRequest` object, rule storage, the request listener, the check of the website permission, a status message. |
| `firefox/src/access.html`, `firefox/src/access.js` | The panel of the toolbar button while Firefox does not let the add-on work on websites (section 4). One button asks Firefox for the permission. |
| `scripts/build-firefox.mjs` | Writes `dist/firefox/` and, with `--zip`, a zip. |
| `scripts/firefox-smoke.mjs` | Loads the build in a real Firefox and checks it. Optional, not in CI. |
| `test/firefox-engine.test.js`, `test/firefox-platform.test.js`, `test/firefox-build.test.js` | Tests. `test/fixtures/fake-firefox.js` is the model of the Firefox background page. |

`dist/` is not in git.

## 3. Build

```bash
node scripts/build-firefox.mjs --zip adgecko-firefox.zip
```

The build needs Node 22 or later, Python 3 (`python3`, or `python` or `py` on Windows), and `zip` for `--zip`. It copies files and changes no code file. It writes two files itself:

- `manifest.json`: the Chrome manifest with the overlay applied. The background page loads `fx/engine.js`, `fx/platform.js`, then the files of the worker's `importScripts()` call in the worker's order, then the worker.
- `fx/rulesets.json`: the static rulesets of the Chrome manifest (id, path, enabled). The matcher loads the rule files from this list.

Each file of the Chrome package (`scripts/lib/package_files.py`) is in the build at the same path. The files of `firefox/src/` are in `fx/`.

Version: the Firefox build has the version of `manifest.json`. A fix for Firefox only sets `revision` in the overlay to 1 or more. The version then gets a fourth number (0.3.12.1). Set `revision` to 0 again with the next Chrome version.

A new content script in `manifest.json` reaches the Firefox build with no other edit. A new `importScripts` file too.

## 4. How a request is decided

1. Firefox calls the listener of `platform.js` for each request (`onBeforeRequest`, blocking, all URLs).
2. The listener lets these requests through at once: a URL that is not `http`, `https`, `ws` or `wss`; a request of an add-on; a request that is not a navigation and has no page behind it.
3. The initiator is the host of `originUrl`, or of `documentUrl` when `originUrl` has no web host. A typed address has no initiator.
4. The frame chain is the list of documents above the request, the top document first (`frameAncestors` and `documentUrl`). The matcher needs it for the `allowAllRequests` rules of the stream sites.
5. The matcher gives the rule that wins: the highest priority, and at equal priority allow, then allowAllRequests, then block. A block cancels the request.

Rules:

- The matcher applies only a rule that it can read exactly: the actions `block`, `allow` and `allowAllRequests`, and the conditions in the head comment of `engine.js`. A different rule is not applied and is counted (`stats().skipped`). The packed rules give 0 skipped rules; a test checks it.
- Fail open. Until the rules are loaded, a request waits for them, 5 seconds at most. If the rule files cannot be read, or the listener throws, the request goes through. The status message gives the reason (`error`).
- Storage keys of the platform layer, all Firefox only: `fxDynamicRules` (`storage.local`, the dynamic rules as JSON text), `fxRulesets` (`storage.local`, the rulesets that are not in their default state), `fxSessionRules` (`storage.session`).
- The worker's rule calls answer with no `runtime.lastError`. A failed write to storage is in the status message. The matcher has the new rules in that case, and the next start has the older ones until the next list refresh.

The website permission. In Firefox the permission "Access your data for all websites" (`<all_urls>`) belongs to the user. Firefox shows it in the install question from version 127, but the user can switch it off on the Add-ons page, and a host permission that an update adds is not given without a question ([MDN, host_permissions](https://developer.mozilla.org/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions)). Without it no request reaches the listener and no content script runs: nothing is blocked, with no error. So the platform layer asks Firefox (`permissions.contains`) at each start and at each permission change. While the permission is away:

- the toolbar button has a red "!" and its panel is `fx/access.html` in place of the popup;
- the panel has one button, **Allow on all websites** (`permissions.request`), and says where the switch is on the Add-ons page;
- the status message has `hostAccess: false`, and the `start` check of `scripts/firefox-smoke.mjs` fails.

When the permission is back, the normal panel and the normal button come back. Each check sets the panel, so a warning of an earlier background page does not stay.

## 5. Tests and checks

The Deno command of `TESTING.md` runs the three test files. They need no Firefox.

```bash
node scripts/build-firefox.mjs
npx web-ext lint --source-dir dist/firefox
FIREFOX_PATH=<firefox binary> node scripts/firefox-smoke.mjs --idle
```

- `web-ext lint` is Mozilla's own check of a package. Result on 2026-12-08 (web-ext 10.9.0): 0 errors, 0 warnings, 0 notices.
- `scripts/firefox-smoke.mjs` uses no internet and a new profile. Its head comment gives the checks.

## 6. Checked in Firefox

Nothing yet. This section gets the Firefox version, the date and the result of each `scripts/firefox-smoke.mjs` run, and each manual test.

Open questions that only a real Firefox answers:

- Does Firefox hold a request until the background page has started, at browser start and after the page unloaded?
- How long does the background page need to load the rules after it unloaded (`loadMs` in the status message)?
- Does Firefox let the platform layer set `chrome.declarativeNetRequest`? If not, the status message has `facade: false` and the worker writes no rule.
- Do the flag channel (`src/settings/flags.js`), the hide rules (`src/cosmetic.js`), the popup and the settings page work as they are?
- Do Twitch (the vaft script in the page world), YouTube and Kick play with the build installed?
- With the website permission switched off on the Add-ons page: does the button show the "!", and does **Allow on all websites** in its panel bring the question of Firefox?

## 7. Not built yet

In the order of the plan:

1. YouTube response rewriting with `webRequest.filterResponseData`. uBlock Origin has filters that work only in Firefox; `scripts/sync-ubo-youtube.mjs` records them as skipped. This needs the permission `webRequestFilterResponse`.
2. A page that says why a navigation was blocked (now the tab stays where it was).
3. Signing and the release workflow (section 8).
4. Twitch playlists rewritten in the background page, so that no hook runs in the Twitch page.
5. More rule types for the matcher: path filters of the lists, redirects to neutral files, removal of tracking parameters, CNAME uncloaking with the `dns` API. Each one needs its own check for false positives.
6. Firefox for Android. The overlay does not declare it. addons.mozilla.org lists an add-on for Android only with an empty `browser_specific_settings.gecko_android` object in the manifest; the install itself does not need it ([Extension Workshop, version compatibility](https://extensionworkshop.com/documentation/publish/version-compatibility)). Add it only after a test on Android.

## 8. Signing and addons.mozilla.org

Firefox release and beta install only an add-on that Mozilla signed. This is true for a private add-on too. An unsigned build loads only with **about:debugging**, **This Firefox**, **Load Temporary Add-on** (until Firefox closes), or in Developer Edition and Nightly.

- Two routes: self-distributed (a signed file, no public page) or listed on addons.mozilla.org. The add-on policies apply to both.
- The add-on id (`gecko.id` in the overlay) is permanent after the first submission. Do not change it.
- The first submission needs the owner's approval, a Mozilla account and its API key.
- Data: the manifest declares "none". The built-in data consent needs Firefox 140 on desktop and 142 on Android.
- Minimum version: Firefox 148, the first version with `location.ancestorOrigins` ([Firefox 148 for developers](https://developer.mozilla.org/Firefox/Releases/148), bug 1085214). The shared content scripts read it to learn the top site of a frame (`src/cosmetic.js`, `src/settings/flags.js`). Every Firefox that Mozilla still updates is newer: the release is 161, and ESR 140 ended in September 2026 (ESR 153 is the current ESR).
- Notes for the reviewer must name the two vendored files with their source: `src/vendor/vaft.user.js` (pinned to a commit of a fork, `scripts/vendor-pins.json`) and `src/vendor/ubo-youtube.js` (made by `scripts/sync-ubo-youtube.mjs` from uBlock Origin scriptlets). The policy asks for release versions of third-party files. A reviewer can ask for a change.
- `src/vendor/ubo-youtube.js` is machine-made code. The policy permits that only when Mozilla can review the source it was made from. Plan: a source archive of the commit with each submission (the repository has the generator and its pin), and the command in the notes for the reviewer.
- `userScripts`: the policy of 2026-12-01 permits it to user script managers only. The overlay removes it (`permissions_remove`), so it cannot reach the Firefox manifest from the Chrome manifest; a test checks it.

Policy: [Add-on Policies](https://extensionworkshop.com/documentation/publish/add-on-policies/), last update 2026-12-01 (read on 2026-12-08).
