# Technology stack

Analysis date: 2026-11-16
Commit: 5cd4ab6 (version 0.3.6)
Version 0.3.11 (2026-12-07) changes the TwitchAdSolutions row of the vendored-code table (the stream script is now vaft 68.19.1 of a fork). Version 0.3.10 (2026-12-07) changes no row of the vendored-code table. Version 0.3.9 (2026-12-07) changes no row of the vendored-code table after the update of 2026-12-02. Updated 2026-12-02 (after 0.3.8, in 0.3.9): only the uAssets YouTube filters row in the vendored-code table. Version 0.3.8 (2026-12-01) changes no row of the vendored-code table. Updated 2026-11-20 for version 0.3.7: only the uAssets YouTube filters row in the vendored-code table. All other rows describe commit 5cd4ab6. Changes of 2026-11-27 (in 0.3.8): the `.gitignore`, Node script and hide-sheet rows were updated. Changes of 2026-12-07: the Node.js rows, and three script rows (`chrome-smoke.mjs`, `chrome-live.mjs`, `dnr-probe.mjs`).

This document lists the languages, runtimes, browser APIs, tools and vendored code of Adgecko.
UNVERIFIED: all behaviour in Chrome and on Windows. No script that downloads was run for this document.

## 1. Summary

- Adgecko is a Chrome Manifest V3 extension. The version is the `version` field of `manifest.json`.
- The extension code is plain JavaScript, HTML, CSS and JSON in `src/`. Chrome loads the files as they are.
- There is no build step, no bundler, no transpiler, no package manager and no lockfile. The tracked files include no `package.json`, `deno.json` or `tsconfig.json`.
- Third-party code is copied into the repository. Pin records and tests replace a lockfile (section 7).
- The tools in `scripts/` use Deno, Python 3 (standard library only), Bash, ripgrep and zip. Six scripts use Node.js.
- The tests in `test/` are Deno tests. GitHub Actions runs the tests, a privacy scan and the release gate.

## 2. Languages

| Language | Where |
|---|---|
| JavaScript, classic scripts | `src/**/*.js`: worker, content scripts, popup, settings page |
| JavaScript, ES modules | `scripts/*.mjs`, `scripts/lib/*.mjs`, `test/fixtures/*.mjs`, `test/*.test.js` |
| Python 3 | `scripts/*.py`, `scripts/lib/*.py`, inline blocks in `scripts/release-gate.sh`, `scripts/pack-zip.sh` and the workflows |
| Bash | `scripts/pack-zip.sh`, `scripts/release-gate.sh` (both use `set -euo pipefail`), `run:` steps of the workflows |
| HTML, CSS | `src/popup.html`, `src/settings.html` (inline `<style>` block), `src/popup.css`, `src/cosmetic-hide.css`, `src/youtube-ads.css`, `src/vendor/ubo-youtube.css` |
| JSON | `manifest.json`, `src/rules/*.json`, pin records, test fixtures |
| YAML | `.github/workflows/*.yml` |

## 3. Browser runtime

- `manifest_version` is 3. `minimum_chrome_version` is 137. A code comment gives the reason: Ed25519 in WebCrypto (UNVERIFIED).
- The manifest has no `web_accessible_resources` and no `content_security_policy` key. The gate permits only the current top-level keys.
- The service worker `src/general-background.js` is a classic worker. It loads 16 files with one `importScripts` call. It uses no `setInterval`.
- Content scripts run in the ISOLATED world or the MAIN world. MAIN-world scripts cannot use `chrome.*`. The table is in `ARCHITECTURE.md` section 2.
- Three static rulesets are enabled by default: `general` (2,856 rules), `ubo-youtube` (4), `threat` (199). The packer budget for static list rules is 28,000.
- The options page `src/settings.html` opens in a tab. The toolbar popup is `src/popup.html`.

Extension APIs in use:

| API | Use |
|---|---|
| `chrome.storage.local`, `chrome.storage.session`, `chrome.storage.onChanged` | Settings, list data, hide rules, feed state, tab signals |
| `chrome.declarativeNetRequest` | `updateEnabledRulesets`, `getDynamicRules`, `updateDynamicRules`, `getSessionRules`, `updateSessionRules` (worker only) |
| `chrome.alarms` | `create`, `get`, `onAlarm` (worker only) |
| `chrome.action` | Icon, title and badge (worker only). It needs no permission. |
| `chrome.runtime` | Messages, `getURL`, `getManifest`, `onInstalled`, `onStartup`, `openOptionsPage` |
| `chrome.tabs` | `query`, `sendMessage`, `reload`, `create` in the popup only. The manifest does not request the `tabs` permission. |

The gate limits the `chrome.*` namespaces of each file: `CONVENTIONS.md` section 7.

Web platform APIs: `fetch` in the worker (list downloads and reads of package files), `importScripts`, WebCrypto Ed25519 (`src/feed/verify.js`), `MessageChannel` between the worlds, streams and `TextDecoder` for a body read with a size limit, constructed style sheets in `document.adoptedStyleSheets` (`src/cosmetic.js`; the stored-rules sheet has up to 50 selectors per rule, and `fillSheet` splits a rule that Chrome drops for an unknown selector).

## 4. Permissions

| Permission | Use |
|---|---|
| `storage` | `chrome.storage.local` and `chrome.storage.session` |
| `declarativeNetRequest` | Three static rulesets, dynamic rules, session rules |
| `alarms` | `gecko-refresh` and the one-shot `gecko-refresh-retry` |

- Host permissions: nine patterns, all for filter-list downloads. See `INTEGRATIONS.md` section 2.
- The content scripts match all http and https sites. Thus Chrome shows "Read and change all your data on all websites".
- The gate permits no other permission and no optional permission.

## 5. Tool runtimes

| Tool | Version | Used by |
|---|---|---|
| Deno | v2.9.8 (pinned in the workflows) | Tests, most `scripts/*.mjs`, gate sections 5 and 6 |
| Python 3 | No pin | `scripts/*.py`, `scripts/lib/*.py`, inline blocks, many tests |
| Bash | No pin | `scripts/pack-zip.sh`, `scripts/release-gate.sh`, some tests |
| ripgrep (`rg`) | No pin. CI installs it only if it is absent. | The gate stops if `deno`, `python3` or `rg` is absent. Two tests are ignored without `rg`. |
| `zip` (Info-ZIP), `unzip` | No pin | Packaging, the gate with `--zip`. Windows `tar.exe` is the fallback for `zip`. |
| `git` | No pin | uBlock Origin sync, privacy scan, gate section 1b, reproducible zip time |
| Node.js | 22 or later for `scripts/lib/chrome-shot.mjs` | `scripts/build-icons.mjs`, `scripts/bench-youtube.mjs`, `scripts/chrome-smoke.mjs`, `scripts/chrome-live.mjs`, `scripts/dnr-probe.mjs`, `scripts/stand-in-probe.mjs` (none in CI) |
| `gh` CLI | No pin | The release workflow |

Remote module: four test files import `jsr:@std/assert@1`. Deno must download it one time. `--no-lock` means that no lockfile pins it.

## 6. Scripts

| Script | Runtime | Function | Network |
|---|---|---|---|
| `scripts/pack-filter-lists.py` | Python 3; starts Deno | Downloads the nine lists and the four lists read for URL rules only (`scripts/url-rule-sources.json`), packs the files in `src/rules/`, then runs `scripts/pack-url-rules.mjs` and the next three scripts. `--lists-from <folder>` reads each list from `<folder>/<list name>.txt` (a download made on another machine) and downloads nothing. Cache: `scripts/.list-cache/`. | Yes |
| `scripts/merge-dnr-rules.py` | Python 3 | Merges the stream-site allow rules, the list block rules and the URL rules into `src/rules/general-network.json`. `--reuse-blocks` takes the domain rules from the shipped file; `--no-url-rules` merges without URL rules. | No |
| `scripts/pack-url-rules.mjs`, `scripts/lib/url-rules.mjs` | Deno | Builds the URL rules (`scripts/.dnr-cache/url-rules.json`, and `url_rules` in `meta.json`) from the list cache and the packed domain blocks. It stops when the rules are over the budget of `scripts/url-rule-sources.json`. | No |
| `scripts/pack-cosmetic.mjs` | Deno | Builds `src/rules/cosmetic-rules.json` from the list cache. | No |
| `scripts/build-threat-rules.mjs` | Deno | Builds the three `threat-*` files from the list cache with the runtime parser. It stops if a list hash does not agree with `meta.json`. | No |
| `scripts/build-fake-replies.mjs` | Deno | Builds the reply table block in `src/guards/fake-replies.js` from `scripts/fake-reply-sources.json` and the committed packed rules. | No |
| `scripts/build-psl-subset.mjs` | Deno | Builds `src/threat/psl.js` and one data block in `src/guards/popups.js` from a local Public Suffix List file. | No |
| `scripts/sync-ubo-youtube.mjs` | Deno; starts `git` | Writes the five uBlock Origin YouTube files. It runs upstream code from a pinned commit. | Yes |
| `scripts/update-twitch-vendor.mjs` | Deno, limited permissions | Replaces the vendored Twitch file and writes `scripts/vendor-pins.json`. | Yes |
| `scripts/feed-keygen.mjs`, `scripts/feed-sign.mjs` | Deno | Key pair and signature for the signed feed. | No |
| `scripts/pack-zip.sh` | Bash, Python 3, `zip` | Packs `adgecko-<version>.zip` from the derived file list. The Info-ZIP path gives a reproducible zip. | No |
| `scripts/release-gate.sh` | Bash, Deno, Python 3, `rg`, `unzip`, `git` | Release checks on a directory or a zip. | No |
| `scripts/privacy-check.py` | Python 3; starts `git` | Scans a diff, changed files and commits for forbidden strings. | No |
| `scripts/release-notes.py` | Python 3 | Prints the `CHANGELOG.md` section for one version. | No |
| `scripts/build-firefox.mjs` | Node.js 22 (or Deno); starts Python 3 (`python3`, or `python` / `py` on Windows), `zip` | Writes the Firefox add-on to `dist/firefox/` from the Chrome manifest, `firefox/manifest.overlay.json`, the Chrome package files, `firefox/src/` and `firefox/rules/`. With `--zip`, a reproducible zip. | No |
| `scripts/firefox-smoke.mjs` | Node.js 22.4, a Firefox 148 or later | Loads `dist/firefox/` in a real Firefox (WebDriver BiDi, a new profile, a local server for every host) and checks start, blocking, hide rules (also in a frame of another site), the page-world script, the YouTube response rewrite, **Allow this site**, the master switch and the three script-control modes; with `--popups` also the pop-up blocker (about 30 test pages with real clicks). Not in CI. | No |
| `scripts/firefox-freeze-probe.mjs` | Node.js 22.4, a Firefox 148 or later, internet for the list hosts | A measurement, not a check: opens tabs with frames in a real Firefox (a new profile), installs the build or a signed file, lets the real first list refresh run, and prints the longest stops of Firefox's window, of the pages and of requests, the memory, and the processor time. `--no-lists`, `--no-addon` and `--blob <MB>` give the comparisons. Start with few tabs. Not in CI. | No |
| `scripts/chrome-freeze-probe.mjs` | Node.js 22, Chrome for Testing, a desktop, internet | A measurement, not a check (issue 83): opens two visible Chrome windows (a new profile, the GPU on), moves them side by side, swapped, one over the other, minimized and maximized, and prints for each window the frames in one second, `document.visibilityState`, the answer time of the page and whether a click reached it. `--no-ext` gives the comparison. It counts frames inside the page, so it does not see a window that the system no longer draws. Not in CI. | No |
| `scripts/sync-firefox-youtube.mjs` | Deno, `git`, network (raw.githubusercontent.com, a clone of uBlock Origin) | Writes `firefox/rules/youtube-responses.json`: uBlock Origin's Firefox-only YouTube `replace=` filters, at the uAssets commit of the Chrome sync. `--check` writes nothing. | No |
| `scripts/sync-firefox-owners.mjs` | Deno, network (raw.githubusercontent.com) | Writes `firefox/rules/script-owners.json`: Privacy Badger's groups of domains of one owner (GPLv3) at a pinned commit, without the user-content hosts. Reads the list as JSON, runs no downloaded code. `--check` writes nothing. | No |
| `scripts/amo-sign.py` | Python 3 (standard library) | `sign`: submits the Firefox zip to addons.mozilla.org (unlisted channel) with the source archive and `firefox/amo-review-notes.md`, waits for the signature, downloads the signed `.xpi` and checks that it is the build plus `META-INF/` (Mozilla may rewrite `manifest.json`; the add-on id and the version must stay). `updates`: writes the update manifest. Key from `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`. Used by `firefox-sign.yml`. | Yes |
| `scripts/build-icons.mjs` | Node.js | Renders `icons/*.png` from `icons/source/*.svg` with a local Chrome or with Playwright. | No |
| `scripts/bench-youtube.mjs` | Node.js with Puppeteer | YouTube page-load benchmark for the unpacked extension. | Yes |
| `scripts/chrome-smoke.mjs` | Node.js, Chrome for Testing | Smoke test of the unpacked extension in a headless browser, with a local server for every host. Not in CI. | No |
| `scripts/chrome-live.mjs` | Node.js, Chrome for Testing | Run of the unpacked extension on live sites, next to a baseline browser. Not in CI. | Yes |
| `scripts/walls-live-harness.js` | A Playwright session with a `page` object | Live survey for the wall remover: opens news sites with the packed blocks and the wall part of `src/cosmetic.js` copied into the pages, and reports walls, scroll locks and what the script changed. One function expression, read as text and evaluated by the caller. Not in CI. | No |
| `scripts/chrome-storage-probe.mjs` | Node.js 22, Chrome for Testing | A measurement, not a check: where the build keeps its downloaded lists and how long a list refresh stops the open pages, for an older build and then the newer one on the same profile. Not in CI. | Yes |
| `scripts/dnr-probe.mjs` | Node.js, Chrome for Testing | Asks the browser's own rule matcher which rule decides each request of `test/fixtures/dnr-corpus.json`. Not in CI. | Yes (the extension downloads the lists); no with `--wait-dynamic-ms 0` |
| `scripts/stand-in-probe.mjs` | Node.js 22, Chrome for Testing | Measurement for Part B of `docs/proposals/stand-ins.md` (PR 5). Loads changed copies of the extension from the OS temp folder. Pure parts: `scripts/lib/stand-in-probe-core.mjs`. | No (local server only) |

Libraries in `scripts/lib/`: `package_files.py` (the one derived list of package files; checks a zip), `curben_check.py` (list source rule), `feed-tools.mjs` (key and signature helpers), `twitch-vendor.mjs` (helpers and pin sites of the Twitch update), `ubo-commit-pin.mjs` (which uBlock Origin commit the sync can run), `youtube-local-patches.mjs` and `youtube-expire-window.mjs` (local YouTube changes that the sync applies), `chrome-shot.mjs` (starts a local Chrome with a throwaway profile and a DevTools connection; HTML to PNG), `dnr-verdict.mjs` (the result of one corpus case, for `dnr-probe.mjs` and its test).

Each script starts with a header that gives its purpose and its command line. Read the header before you run a script.

## 7. Vendored dependencies and pins

| Dependency | Files | Version and pin | Pin record |
|---|---|---|---|
| TwitchAdSolutions `vaft` (MIT) | `src/vendor/vaft.user.js` | Userscript 68.19.1, conflict version 123, upstream `Helli24/TwitchAdSolutions` commit `20a1aad2af3d552ca13733b60367af6d4316a407`, 316,646 bytes, SHA-256 `7a92627d1f0d7776e4524a4381652b075498b65ddfc3141c2e54e1e6c281315f` | `scripts/vendor-pins.json` and `scripts/frozen-pins.json`; `test/vendor-pin.test.js`, `test/release-tooling.test.js` |
| `src/kick.js` (frozen project file) | `src/kick.js` | 29,743 bytes, SHA-256 `b4230d325f4f4a3fda1aa73fe621d5b615c44fa6fa16e4e063896a198399d5fe` | `scripts/frozen-pins.json` |
| uBlock Origin scriptlets (GPLv3) | `src/vendor/ubo-youtube.js`, `ubo-youtube-isolated.js` | Tag 1.75.0, commit `21f0e686506bb21b514b451c8c6cb9bf8c82d232` | `src/vendor/ubo-youtube-meta.json`; the default tag in `scripts/sync-ubo-youtube.mjs` |
| uAssets YouTube filters (GPLv3) | The two files above, `src/vendor/ubo-youtube.css`, `src/rules/ubo-youtube-network.json` | uAssets commit `1a9e21a6373694c338ffa34e66ec9d41ca0c5939`, generated 2026-12-02 | `src/vendor/ubo-youtube-meta.json` |
| Public Suffix List subset (MPL 2.0) | `src/threat/psl.js` | List version `2026-12-01_11-48-35_UTC`, commit `5859c65f0bb9644f1e1c885281644491d08fd776`; 5,500 ICANN and 3,253 private suffixes; 120 hand-kept platform parents; 12 exact shared service hosts | Header of `src/threat/psl.js` |
| Packed filter lists (data) | `src/rules/*.json` | Packed 2026-12-08T20:45:07Z; one SHA-256 for each of nine sources | `src/rules/meta.json`, `threat-meta.json`, `dnr-merge-meta.json` |

- The uBlock Origin port covers `www.youtube.com`, `m.youtube.com` and `youtube.com`. The meta file lists the ported filters, the skipped filters with a reason, and the local additions.
- Licence files: `LICENSE` (the zip holds the copy `src/LICENSE.txt`), `src/LICENSE-EasyList.txt`, `src/rules/CREDIT-EasyList.txt`, `src/rules/LICENSES.md`, `src/vendor/LICENSE-uBlock.md`, `src/vendor/LICENSE-uBlock-GPLv3.txt`, `src/vendor/LICENSE-TwitchAdSolutions`.
- Rules for these files: `CONVENTIONS.md` sections 8 and 9. Update procedures: `docs/UPDATING-DEPENDENCIES.md`.

## 8. Configuration files

| File | Content |
|---|---|
| `manifest.json` | The extension manifest. |
| `.gitattributes` | `* text=auto eol=lf`. `*.png`, `*.ico` and `*.zip` are binary. |
| `.gitignore` | `.DS_Store`, `Thumbs.db`, `*.zip`, the two packer caches, Python cache files, `.playwright-mcp/`, `_metadata/` (Chrome writes it when it loads the unpacked folder), `*.crx` (packed extension files). |
| `scripts/vendor-pins.json`, `scripts/frozen-pins.json` | Pin records (section 7). |
| `src/rules/never-block-captcha.json` | Source list of captcha host suffixes and of essential hosts. Not in the zip. |
| `src/feed/config.js`, `src/feed/keys.js` | Feed origin and public keys. Both are empty. |

Run-time settings are not in a file. They are in `chrome.storage.local` (`ARCHITECTURE.md` section 9).

## 9. Platform notes (Windows)

- `docs/UPDATING-DEPENDENCIES.md` gives all maintainer commands for PowerShell 5.1. It runs the Bash scripts with the Bash of Git for Windows.
- `.gitattributes` forces LF line ends, because generated files are compared byte for byte.
- The Bash scripts remove CR characters from Python output, because Python on Windows prints CRLF.
- `scripts/pack-zip.sh` uses the Windows `tar.exe` when `zip` is absent, and converts paths with `cygpath`. That path does not give a reproducible zip.
- Tests look for Python as `py -3`, `python` or `python3` on Windows. One test is ignored on Windows.
- The release gate writes scratch files with fixed names to the POSIX temp directory.
