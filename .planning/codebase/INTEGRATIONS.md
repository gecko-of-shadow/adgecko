# External integrations

Analysis date: 2026-11-16
Commit: 5cd4ab6 (version 0.3.6)

This document lists each external system that Adgecko contacts or uses, and the policy for each.
UNVERIFIED: all behaviour in Chrome. No list URL and no upstream repository was contacted for this document.

## 1. Summary

| Integration | Direction | Active | Main files |
|---|---|---|---|
| Nine public filter lists plus Adgecko's own list (eight hosts, nine manifest patterns) | The worker downloads | Yes | `src/general/update.js`, `src/general-background.js` |
| Signed threat feed | The worker downloads | No (dormant) | `src/feed/*` |
| Twitch (GraphQL, playlists, media) | A page script sends requests | On Twitch pages only | `src/vendor/vaft.user.js` |
| YouTube and Kick | No request to a host of the extension | On those pages only | `src/vendor/ubo-youtube*.js`, `src/youtube.js`, `src/kick.js` |
| Upstream repositories | Developer tools download | Developer PC and CI only | `scripts/update-twitch-vendor.mjs`, `scripts/sync-ubo-youtube.mjs`, `scripts/pack-filter-lists.py` |
| GitHub Actions | CI and release | Yes | `.github/workflows/*.yml` |

## 2. Filter list sources

The runtime source table is `SOURCES` in `src/general/update.js`. The pack-time table is `SOURCES` in `scripts/pack-filter-lists.py`.
The tables share nine public lists. The packer records their licences, roles and priorities. Only the runtime table includes `adgecko_own` and `adgecko_allow`.

| List id | Primary host | Role | Pack priority | Licence (short form) | Runtime options |
|---|---|---|---|---|---|
| `peter_lowe` | `pgl.yoyo.org` | `ads_trackers` | 100 | Free for personal and non-commercial use, credit necessary | `minDomains` 1000 |
| `urlhaus_hosts` | `malware-filter.gitlab.io` | `malware_threat` | 90 | CC0 1.0 and MIT; URLhaus data CC0 1.0 | `maxDomains` 8000, `minDomains` 50 |
| `easylist` | `easylist.to` | `ads` | 70 | GPL-3.0-or-later or CC BY-SA 3.0-or-later | `cosmetic: true`, `minDomains` 10000, three mirrors |
| `easyprivacy` | `easylist.to` | `privacy` | 50 | same as `easylist` | `cosmetic: true`, `minDomains` 10000, three mirrors |
| `hagezi_pro_mini` | `raw.githubusercontent.com` | `ads_trackers` | 40 | GPL-3.0 | `minDomains` 10000 |
| `ublock_badware` | `ublockorigin.github.io` | `malware_threat` | 35 | GPL-3.0 | `minDomains` 500 |
| `dandelion_antimalware` | `raw.githubusercontent.com` | `malware_threat` | 30 | Dandelicence v1.4 | `minDomains` 1000 |
| `hagezi_fake` | `raw.githubusercontent.com` | `malware_threat` | 25 | GPL-3.0 | `minDomains` 1000, `threatOnly` (threat tier only, not the list rules; owner decision 47, 0.3.21) |
| `adguard_base` | `filters.adtidy.org` | `ads` | 20 | GPL-3.0 | `minDomains` 1000, network rules only, one mirror |
| `adgecko_own` | `raw.githubusercontent.com` (this repository, `main`) | own list | (not packed) | GPL-3.0 (this repository) | `filters/adgecko.txt`, `own` (no 25% size check; one protected host rejects the copy), `fast` (checked on the 3 h alarm when its copy is older than 2.5 h), `minDomains` 0, `maxDomains` 5000. The list can be empty. It shares a host with other lists. |
| `adgecko_allow` | `raw.githubusercontent.com` (this repository, `main`) | own exceptions | (not packed) | GPL-3.0 (this repository) | `filters/adgecko-exceptions.txt`, `own`, `exceptions` (read by `parseLiveExceptions`, never as blocks; one wrong line rejects the copy), `fast`. At most 500 lines and 64 KB. Not in `LIST_TIER_SOURCES`: a missing copy brings no packed rules back. |

- Read `src/rules/LICENSES.md` for the full licence text and the credit lines.
- URL rules (0.3.17): `scripts/url-rule-sources.json` names the lists that give the packed URL rules. Five are lists of the table above (`easylist`, `ublock_badware`, `dandelion_antimalware`, `adguard_base`, and `easyprivacy` for exceptions of blocked hosts only). Four are read at pack time for URL rules only, all from `ublockorigin.github.io`: `ublock_filters`, `ublock_unbreak`, `ublock_quick_fixes` (GPL-3.0) and `easylist_notifications` (the EasyList licence). The extension never downloads these four; the URL rules change only with a release.
- This project's own exceptions (0.3.20): `scripts/adgecko-exceptions.txt`, the entry `adgecko_exceptions` (with `file`, not `url`) of `scripts/url-rule-sources.json`. Only its `@@` lines are read, at pack time; nothing is downloaded. Each one lifts a hosts-list block on the owning site's pages only (`test/own-exceptions.test.js`, `docs/popular-sites-check-2026-12.md`).
- Hosts-format lists (`hostsList: true` in the runtime table, `HOSTS_LIST_SOURCES` in the packer: `peter_lowe`, `hagezi_pro_mini`): an entry for a site's own domain that no other list blocks whole is a third-party block (`hostsListSites`, `test/hosts-list-sites.test.js`).
- Adgecko's own list (0.3.30): `filters/adgecko.txt`, kept by hand, live as soon as it is on `main`; rules for a line in `filters/README.md`, checked by `test/own-list.test.js`. The packer does not read it, so it is in no release ruleset and a wrong line is taken back by the next check.
- Adgecko's live exceptions (after 0.3.33): `filters/adgecko-exceptions.txt`, kept by hand, live as soon as it is on `main`. Each `@@||host^$domain=site` becomes a priority-1 allow rule for requests of that site's own pages (`exceptionAllows`), only while some list blocks the host and never over an `$important` block. `test/live-exceptions.test.js`.
- Mirrors: `adguard_base` has one, the same file in AdGuard's own repository (`raw.githubusercontent.com/AdguardTeam/FiltersRegistry`). An address that sends no headers within 15 s (`ANSWER_TIMEOUT_MS`) is given up and the next one is asked. For `easylist` and `easyprivacy` the refresh tries the primary URL first, then `ublockorigin.github.io`, `easylist-downloads.adblockplus.org` and `secure.fanboy.co.nz`.
- The four `malware_threat` lists feed the threat tier (`THREAT_LISTS` in `src/threat/compile.js`).
- `urlhaus_hosts` is the only list from the malware-filter project, from one fixed URL. `scripts/lib/curben_check.py` and the gate enforce this (#13, #18b).
- The list `curben_phishing` is retired. The refresh deletes its stored data. The refresh and the packer drop one phishing-feed section of `ublock_badware`.
- `adguard_base` supplies network rules only. Its hide rules were removed because of the storage quota.

Three places must agree when a list host changes:

| Place | Content |
|---|---|
| `LIST_HOSTS` in `src/general/update.js` | Eight host names. `isListUrl` accepts only `https:` URLs on these hosts. |
| `host_permissions` in `manifest.json` | Nine patterns for eight HTTPS hosts. [Chrome ignores paths for host permissions](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns). The paths in the patterns do not restrict Chrome to a single repository or directory. |
| `LIST_HOSTS` in `scripts/release-gate.sh` | The exact `host_permissions` list. |

Packed snapshot at this commit (`src/rules/meta.json`, `threat-meta.json`):

| Fact | Value |
|---|---|
| Lists packed at (UTC) | 2026-11-14T22:00:32Z |
| Whole domains, scoped entries | 195,069 and 18,422 |
| List rules, rules in `general-network.json` | 2,851 and 2,856 (80 domains for each rule) |
| Threat hosts, threat rules | 15,865 and 199 |

The packer downloads from the primary URL only and keeps the raw lists in `scripts/.list-cache/`.
`test/docs-claims.test.js` compares the numbers in `docs/how-it-works.md` with `meta.json`.

## 3. Fetch policy for the filter lists

| Item | Value | Name in `src/general/update.js` |
|---|---|---|
| Alarm | `gecko-refresh`, period 180 minutes, first delay 5 to 30 minutes | `REFRESH_ALARM`, `ALARM_PERIOD_MINUTES` |
| Minimum interval after a successful automatic run | 12 hours; not while a public list that failed has no copy (`listMissing`), then 30 minutes | `MIN_INTERVAL_MS`, `RETRY_MIN_MS` |
| Minimum interval after a failed attempt | 30 minutes | `RETRY_MIN_MS` |
| Retry after a failed run, or a run that leaves a public list without a copy | One one-shot alarm `gecko-refresh-retry` after 31 minutes | `RETRY_ALARM`, `RETRY_DELAY_MINUTES` |
| Stored time in the future | Ignored when it is more than 5 minutes ahead | `CLOCK_SKEW_MS` |
| List expiry | From the `! Expires:` header, or the `# Expires:` header of a hosts-file list when the `!` form is absent. 12 hours minimum and 7 days maximum. Default 24 hours. | `DEFAULT_EXPIRES_MS` |
| Manual run (**Update lists**) | Always runs and checks each list | - |
| First install | One manual-type refresh, at once | - |

- `lastAttemptAt` is written at the start of each run. `lastRunAt` is written only after a run in which a list server gave an answer.
- Each request uses `credentials: "omit"`, `cache: "no-cache"` and `redirect: "error"`. The method is `GET`. The timeout is 90 seconds and includes the body (`FETCH_TIMEOUT_MS`).
- The refresh sends `If-None-Match` and `If-Modified-Since` only to the URL that supplied the values. A `304` answer updates only `fetchedAt`. A list with no stored payload, or with an old parser version, is downloaded without validators.
- A list server receives the list URL, the conditional headers and no cookies. The URL contains no page address.
- A dynamic allow rule (id 990001, priority 3,000,000) protects the list downloads from block rules. The worker installs it in `ensureListAllowRule`.

Limits and checks on a download. A list that fails a check is rejected as a whole, and its last good copy stays in use.

| Check | Limit | Name |
|---|---|---|
| Body size | 16 MB. The read stops above this size. | `MAX_LIST_BYTES` |
| Parsed entries | Not below `minDomains` of the source (default 50) | - |
| Size change in one refresh | 25 % maximum | `MAX_CHANGE_RATIO` |
| Protected stream hosts named by one list | 25 maximum. `hagezi_pro_mini` has an adaptive limit with seed 64. | `PROTECTED_HITS_MAX`, `PROTECTED_HITS_SEED_BY_LIST` |
| Generic hide selectors | 30,000 maximum | `MAX_GENERIC_SELECTORS` |
| Whole-page site hide rules | 100 maximum | `MAX_PAGE_ROOT_SITE_RULES` |
| New threat hosts in one refresh | 2,500 maximum, and 20 % of the previous set maximum | `MAX_NEW_THREAT_HOSTS`, `MAX_NEW_THREAT_RATIO` |
| Refreshed set against the packed set | Not less than 50 % | in `swap()` |

- A change that occurs again on the next download, in 10 % of the rejected size, is accepted (`CONFIRM_RATIO`). Thus no list is frozen for all time.
- A failure of one list does not stop the other lists. When a download fails, the packed rules or the last good rules stay active.

## 4. Signed threat feed (dormant)

The feed code is in `src/feed/`. The worker loads it at each start, but it contacts nothing: `FEED_ORIGIN` is an empty string, `FEED_KEYS` and `KILL_KEYS` are empty, and the manifest has no feed host.
`configured()` in `src/feed/client.js` needs all three conditions:

1. `FEED_ORIGIN` is a bare `https` origin with no path.
2. `FEED_KEYS` holds a minimum of one public key.
3. `host_permissions` contains `FEED_ORIGIN + "/*"`. The gate permits exactly this one extra host.

The procedure for the owner is `docs/feed-setup.md`. The feed host (D-1) and the signer (D-7) are open decisions. Do not put a domain in `src/feed/config.js` and do not put a private key in the repository.

Design when the feed is configured (from the code and the tests):

| Item | Value |
|---|---|
| Trigger | The `gecko-refresh` alarm |
| Files | `/feed.json.sig` first, then `/feed.json`. No conditional requests. |
| Request | `credentials: "omit"`, `cache: "no-store"`, `redirect: "error"`, timeout 15 seconds |
| Size limits | Signature file 1,024 bytes. Feed file 512 KB. The stream read stops at the limit. |
| Signature | Ed25519 through WebCrypto, over the exact bytes of `feed.json`. `feed.json.sig` has two lines: `keyId=<id>`, then the base64 signature. |
| Sequence | Byte checks, signature file, pinned key, signature check, JSON parse, strict schema |
| Keys | A feed key signs only feed documents. A kill key signs only the kill document. A key id in the two key sets is rejected. |
| Rules | Block rules only, session rules 700001 to 704500, priority 2,000,010. A protected host rejects the full document. |
| Schema (format 1) | Unknown key rejects the document. `dnr`: 4,500 entries maximum, 1 to 80 hosts for each entry. `notAfter` is 14 days maximum after `createdAt`. Clock difference 1 hour. |
| Serial | Larger than the stored serial. Maximum 2,147,483,647. Maximum step 1,000,000 while the stored document is valid. The larger step after expiry needs a stored document that lived 24 hours minimum. |
| Key rotation | The stored serial is bound to the key that signed it. When an extension update removes that key, the serial starts again at 0. |
| Kill latch | A kill document from a kill key removes the feed rules and stops all fetches until the extension version changes. Kill serials have no step limit. |
| Soft kill | A feed with `killFeed: true` removes the feed rules. A later feed with a larger serial can add rules again. |
| Rollback | A document with a larger `serial`, an empty `dnr` and `rollbackTo`. The client keeps two verified files in `feedCache`. |
| Local pause | The key `feedPaused` removes the feed rules in this browser only. |
| Worker start | `applyCached()` puts the rules back from the verified cache, or from `src/rules/threat-snapshot.json` if the threat tier is on and the file is in the package (it is not since 0.3.29). A worker wake with the correct rules in place writes nothing. |
| Cache write failure | The client puts back the rules of the saved file. |

Tools: `scripts/feed-keygen.mjs` makes a key pair and refuses an output path in the repository. `scripts/feed-sign.mjs` signs a file after the schema checks, and refuses a feed whose `notAfter` is in the past. The two tools have no network permission.

## 5. Twitch: what the vendored script sends

`src/vendor/vaft.user.js` is an unchanged copy of the upstream userscript, version 68.19.1. The extension code adds no request of its own on Twitch.

| Request | Destination | Data sent |
|---|---|---|
| GraphQL `PlaybackAccessToken` (POST) | `gql.twitch.tv/gql` | Channel name, player type, platform and a fixed query hash. Headers: `Client-ID`, `X-Device-Id`, `Authorization`, and `Client-Integrity`, `Client-Version` and `Client-Session-Id` when available. |
| Backup playlist list | `usher.ttvnw.net` | Channel name, the usher parameters of the page, and the `sig` and `token` values of the access token |
| Stream playlists, and outside a midroll one ad segment for each playlist request | The URLs in the playlists | No added data |
| Update check (GET, no cookies), once a day. Not sent: `src/twitch-vendor-prelude.js` sets the option that switches it off. | `raw.githubusercontent.com` (a version file of the fork) | No added data |
| Break pool of `src/twitch-vendor-prelude.js` (our code, since 0.3.16): GraphQL `PlaybackAccessToken` (POST, no cookies) | `gql.twitch.tv/gql` | Channel name, player type `embed`, platform `site`, the same fixed query hash. Header: `Client-ID` (Twitch's public web id) only. No `Authorization`, no device id. |
| Break pool: master playlist, then one media playlist for each prepared session (two on a channel that starts sessions with an ad), and one more when the session is used in a break. No cookies. | `usher.ttvnw.net`, then the URLs in the master playlist | Channel name, the stream parameters of the page's own request (eleven names, for example `supported_codecs` and, since 0.3.18, the low-latency switch `fast_bread`; not `play_session_id`, not the page's token), a random `p`, and the `sig` and `token` of the pool's own token |
| Channels in view on `www.twitch.tv` (page part of the prelude, since 2026-12-22): one GraphQL question for up to 15 new ones (`users(logins:)` with `archiveVideo`), one for the tokens of their recordings (`videoPlaybackAccessToken`: a recording for subscribers does not count), then for a live channel without a public recording `PlaybackAccessToken` (POST, no cookies), the master playlist and one media playlist; one more read after 6 minutes in view. At most 20 channels in 8 minutes for each page | `gql.twitch.tv/gql`, `usher.ttvnw.net`, then the URLs in the master playlist (only hosts under `ttvnw.net` and `live-video.net`) | Channel names, player type `popout`, platform `web`, fixed stream parameters, a random `p`, and the `sig` and `token` of its own token. Header: `Client-ID` only. No `Authorization`, no device id. |
| Recording of the running stream, asked for beside the first playlist of a player (since 0.3.32; from 2026-12-21 only when that had an ad), and in a break that the prepared sessions do not cover: GraphQL `archiveVideo` and `PlaybackAccessToken` (POST, no cookies), the master playlist, then one media playlist at most each 4 s while the ad runs and until enough sessions are prepared | `gql.twitch.tv/gql`, `usher.ttvnw.net/vod/`, then the URLs in the playlists | Channel name, the id of the recording, `supported_codecs`, and the `sig` and `token` of its own token. Header: `Client-ID` only. No `Authorization`, no device id. |
| Preview picture of the channel (CSS background set by `src/twitch-directory-ads.js`, since 0.3.32): two sizes, until the player's first frame | `static-cdn.jtvnw.net/previews-ttv/` | Channel name in the address. An ordinary picture request of the page. |

- The script copies the `Authorization`, `Client-Integrity` and device id headers from the page's own GraphQL requests. Thus each replacement of this file needs a code review.
- The backup player types are `site`, `popout`, `mobile_web`, `embed`, `autoplay` and `picture-by-picture`. The script also asks for `site` as platform `ps4`, and for `site` and `picture-by-picture` as platform `android`. The script changes `playerType` to `popout` in the page's own token requests.
- The script reads and hooks five `localStorage` keys of the page (`video-quality`, `video-muted`, `volume`, `lowLatencyModeEnabled`, `persistenceEnabled`), and it can write them around a player reload. It reads its options from `localStorage` keys that start with `twitchAdSolutions_`. It writes `twitchAdSolutions_unhookedPageReloadAt` to `sessionStorage` before a page reload.
- The script can reload the page: when Twitch's player worker started before the script, it reloads the player once and then the page once, at most one page reload in 10 minutes for a tab.
- One synchronous `XMLHttpRequest` reads the player worker script from a blob URL. This is a local read.
- The upstream gap of version 1.55 (the ad tracking-URL rewrite had no effect) is not in this file: `test/twitch-playlist.test.js` checks that the tracking URLs are replaced.

## 6. YouTube and Kick

- `src/kick.js` contains no `fetch`, `XMLHttpRequest` or `WebSocket` call.
- `src/youtube.js` contains no fixed request URL of its own. It wraps `fetch`, `XMLHttpRequest` and `JSON.parse` of the page. It can change the body of a `/player` request and can send a stream request again to a different target URL.
- The uBlock Origin scriptlets wrap the page's own XHR and fetch and edit the responses.
- The static ruleset `ubo-youtube` blocks some YouTube ad URLs (4 rules).
- YouTube players that are embedded in other websites (`/embed/` frames of `www.youtube.com` and `www.youtube-nocookie.com`) get the network rules and, since 0.3.12, the uBlock Origin scriptlets (CS-4a, CS-4b). `src/youtube.js` and `src/youtube-ads.css` run only on the YouTube site. UNVERIFIED in Chrome.
- YouTube Music and YouTube Kids get the uBlock Origin page-world bundle in the top frame since 0.3.13 (CS-4c, 7 filters each). UNVERIFIED in Chrome.

## 7. Upstream repositories for vendored code

| Tool | Upstream | Network | Notes |
|---|---|---|---|
| `scripts/update-twitch-vendor.mjs` | `Helli24/TwitchAdSolutions` (a fork of the archived `pixeltris/TwitchAdSolutions`) | `api.github.com`, `raw.githubusercontent.com` only | Finds the newest commit that changed the file, downloads the file at that commit, reads it as text and does not run it. Writes the file and `scripts/vendor-pins.json`. `--check` writes nothing and gives exit code 1 when upstream is different. It does not update `scripts/frozen-pins.json` and the gate. |
| `scripts/sync-ubo-youtube.mjs` | `uBlockOrigin/uAssets` (filters) and `gorhill/uBlock` at a release tag (scriptlets) | `raw.githubusercontent.com`, and `git` for the clone | It imports and runs uBlock Origin code. It stops if the clone is not the commit in `ublock_commit` of `src/vendor/ubo-youtube-meta.json`. A new tag needs `--ubo-commit` after a review of that commit. A `PATCHES` or `ARG_PATCHES` text patch that matches nothing stops the sync with an error before it writes a file (`unmatchedPatchErrors` in `scripts/lib/youtube-local-patches.mjs`). A failure of `ensurePlayerAdsPruned` or `widenYoutubeExpireWindow` also stops the sync with an error. |
| `scripts/build-psl-subset.mjs` | Public Suffix List (MPL 2.0) | None. You download the file. | Also keeps the hand-kept platform lists. |
| `scripts/pack-filter-lists.py` | The nine list URLs | Yes | See section 2. |

Pins and versions: `STACK.md` section 7. Procedures: `docs/UPDATING-DEPENDENCIES.md`.

## 8. GitHub Actions

| File | Trigger | Permissions | Function |
|---|---|---|---|
| `checks.yml` | Pull request, push to `main` | `contents: read` | Jobs `tests` (Deno tests with `--parallel`), `privacy` (`scripts/privacy-check.py`), `release-gate` (pack the zip, then the gate on the checkout and on the zip). |
| `release.yml` | Manual, `main` only | `contents: write` on the one job | Reads the version from `manifest.json`. Stops if the tag or the release exists. Extracts the changelog section, packs, runs the gate two times, then creates the tag `v<version>` and the release with the zip and its `.sha256` file. |
| `firefox-sign.yml` | After a successful `release` run, manual; `main` only | `contents: write` on the one job | Checks out the tag `v<version>`, runs the Firefox tests, builds the Firefox zip under Deno, packs the tag's source, signs at addons.mozilla.org on the unlisted channel with `scripts/amo-sign.py`, and attaches `adgecko-firefox-<version>.xpi`, its `.sha256` and `adgecko-firefox-updates.json` to the release. Stops with a notice when the AMO secrets are missing or the release has its `.xpi`. `docs/firefox.md` section 8. |
| `ubo-youtube-drift.yml` | Monday 06:00 UTC, manual | `contents: read` | Runs the uBlock Origin sync with explicit Deno permissions. Fails if a shipped YouTube file is different. Commits nothing. |
| `refresh-release-notes.yml` | Manual | none | Retired. Prints one line. A test reads its text. |

- All jobs use `ubuntu-24.04`. The jobs `tests`, `release-gate`, `release`, `sign` and `drift` use Deno `v2.9.8`, `actions/checkout` v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`) and `denoland/setup-deno` v2.0.5 (`22d081ff2d3a40755e97629de92e3bcbfa7cf2ed`). The job `privacy` uses only the checkout action.
- Secret `PRIVACY_PATTERNS`: the job `tests` gets it only on a push to `main`. The job `privacy` gets it on all events, but a pull request runs the checker from the base commit. `REQUIRE_PATTERNS` makes a push to `main` fail when the secret is missing.
- The jobs `release-gate` and `drift` use no secret. The release job uses only the token of the run.
- Secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` (the owner's addons.mozilla.org API key): only the signing step of `firefox-sign.yml` gets them, without the run's token. That step runs Python standard-library code only. UNVERIFIED: a real run (the key does not exist yet, 2026-12-08).
- The release job publishes nothing if a step fails. The concurrency group `release` prevents two releases at the same time.
- No workflow publishes to the Chrome Web Store.
- UNVERIFIED: the 0.3.6 changes to the workflows (parallel tests, the `.sha256` file, the explicit Deno permissions) in a real run on GitHub.

## 9. What the extension does not contact

- No analytics, no account, no identity API. The gate rejects tracker hosts in JavaScript files, the manifest keys `oauth2`, `key` and `externally_connectable`, and each URL whose host is not in its permitted list.
- No threat feed host while that feed is dormant. The Chrome manifest has no `update_url`. The [Firefox build](../../docs/firefox.md#8-signing-and-addonsmozillaorg) has its own signed update feed.
- The popup, the settings page and the page guards make no network request.
- Permissions that are not requested: `tabs`, `activeTab`, `scripting`, `cookies`, `history`, `webRequest`, `unlimitedStorage`, `declarativeNetRequestFeedback`. No optional permissions.
- The worker also calls `fetch` for package files through `chrome.runtime.getURL`. These are local reads.

For Chrome, the worker uses the eight list hosts. Twitch scripts contact Twitch hosts, and YouTube scripts can change the page’s player requests.

## 10. Before a change

- A new list host needs a change in `LIST_HOSTS` (runtime and gate), `manifest.json`, the packer and `docs/permissions-and-privacy.md`.
- A new list needs an entry in the two `SOURCES` tables, with the same name and URL. Full steps: `STRUCTURE.md` section 6.
- Do not edit `src/vendor/vaft.user.js` by hand. Use `scripts/update-twitch-vendor.mjs`.
- A new third-party action must be pinned to a full commit SHA.
- Use `src/rules/meta.json` as the source for list counts.
