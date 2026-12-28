# Architecture

Analysis date: 2026-11-16
Commit: 5cd4ab6 (version 0.3.6)

This document tells you how the parts of Adgecko operate together.
Find each name in this document with a text search. The document gives no line numbers.
UNVERIFIED: all behaviour in Chrome. The statements come from the code and the tests.

## 1. Overview

Adgecko is a Chrome Manifest V3 extension with no build step. Chrome loads the files in `src/`.

| Part | Files | Function |
|---|---|---|
| Static DNR rulesets | `src/rules/general-network.json`, `ubo-youtube-network.json`, `threat-network.json` | Packed rules. All three are enabled in the manifest. The worker disables `threat` and `ubo-youtube` when the master switch is off. |
| Dynamic DNR rules | Written by the worker and `src/general/update.js` | Refreshed list and threat rules, user allow rules, the list-download allow rule. |
| Session DNR rules | Written by `src/feed/client.js` through the worker | Rules of the signed threat feed. The feed is dormant. |
| Content scripts | See section 2 | Hide rules, feature flags, site handlers, page guards. |
| Service worker | `src/general-background.js` and its modules | All DNR writes, list refresh, settings sync, feed, toolbar icon, messages. |
| Popup | `src/popup.html`, `popup.js`, `popup.css` | The gecko (lit while ads are blocked on the page), site status, **Allow this site**, **Fix this site** and its second test (**Test without ad blocking**, section 13). |
| Settings page | `src/settings.html`, `settings.js` (loads `settings/features.js`, `threat/psl.js`, `threat/compile.js`) | The main switch, one list of all sites with a choice of their own, the box **Never block**, the look, one switch for each thing that gets blocked, list update and revert. |

Permissions and hosts: `STACK.md` and `INTEGRATIONS.md`.

This document describes the Chrome build. The Firefox build uses the same files with a different network layer: a matcher of its own on the blocking `webRequest` API reads the same rule objects, and the worker runs unchanged on a small `chrome.declarativeNetRequest` object (`firefox/src/`). Read `docs/firefox.md` before you change the worker's rule calls, the `importScripts` call or the static rulesets of the manifest: the Firefox build follows all three. The worker has three seams that only the Firefox build fills, each a global that the build sets before the worker loads: `GeckoListStore` and `GeckoCosStore` (where large data is kept, section 9) and `GeckoGuardRelay` (the worker puts its function for a guard event into it, so that the Firefox pop-up blocker `firefox/src/popups.js` can show the dot of a tab; `docs/firefox.md` section 11). In the Chrome build none exists and the worker does nothing for them.

## 2. Content scripts

The manifest has 14 entries. All run at `document_start`. No `world` key means the ISOLATED world.

| Entry | Sites | World | Frames | Files |
|---|---|---|---|---|
| CS-1 | Twitch | MAIN | all | `src/twitch-vendor-prelude.js`, `src/vendor/vaft.user.js` |
| CS-2 | YouTube (`www`, `m`, bare domain) | MAIN | top | `src/vendor/ubo-youtube.js` |
| CS-3 | same YouTube hosts | ISOLATED | top | `src/vendor/ubo-youtube-isolated.js`; CSS `src/vendor/ubo-youtube.css`, `src/youtube-ads.css` |
| CS-4 | same YouTube hosts | MAIN | top | `src/youtube.js` |
| CS-4c | YouTube Music and YouTube Kids (`music.youtube.com`, `www.youtubekids.com`) | MAIN | top | `src/vendor/ubo-youtube.js` |
| CS-4a | Embedded YouTube players: `/embed/` paths of `www.youtube.com` and `www.youtube-nocookie.com` | MAIN | all | `src/vendor/ubo-youtube.js` |
| CS-4b | same embed paths | ISOLATED | all | `src/vendor/ubo-youtube-isolated.js`; CSS `src/vendor/ubo-youtube.css` |
| CS-5 | Kick | MAIN | all | `src/kick.js` |
| CS-6 | Twitch | ISOLATED | top | `src/settings/features.js`, `src/twitch-directory-ads.js` |
| CS-7 | Ordinary sites | ISOLATED | all | `src/settings/features.js`, `src/general/cosmetic-parse.js`, `src/cosmetic.js` |
| CS-8 | YouTube family (all subdomains, Kids, nocookie) and Twitch | ISOLATED | top | `src/settings/features.js`, `src/settings/flags.js` |
| CS-9 | Kick | ISOLATED | all | `src/settings/features.js`, `src/settings/flags.js` |
| CS-10 | Ordinary sites | ISOLATED | all, also `about:blank` frames | `src/settings/features.js`, `src/settings/flags.js` |
| CS-11 | Ordinary sites | MAIN | all, also `about:blank` frames | `src/guards/clipboard.js`, `src/guards/popups.js`, `src/guards/fake-replies.js` |

- CS-7: `src/cosmetic.js` has two parts with their own switches. The first part is the hide rules (feature `cosmetic`). The last part (`installAdblockWalls`, `startAdblockWalls`, since 0.3.14) is the wall remover (feature `adblockWalls`): it works in the top frame, and in a direct child frame it only posts the message `{ "gk-w1": 1 }` to the top frame when the whole frame text is a wall text. It is in this file so that the release gate's file lists stay as they are.
- "Ordinary sites" means `http://*/*` and `https://*/*` with 34 `exclude_matches` patterns for the stream sites (section 11).
- The Firefox build puts CS-11 immediately before CS-10. That way the guards receive the initial settings port even if Firefox runs a timer between the two groups. Their site and frame coverage stays the same.
- CS-10 and CS-11 set `match_about_blank` and `match_origin_as_fallback`.
- CS-4a and CS-4b (0.3.12) are the only YouTube entries for child frames. A top-level `/embed/` page of `www.youtube.com` matches CS-2 and CS-4a: the bundle installs one time (its marker check at the start). `src/youtube.js` and `src/youtube-ads.css` are not in these entries. The generated bundle has a host block for `www.youtube-nocookie.com` (8 filters); the manifest matches only the `/embed/` paths of that host, so its other pages stay "limited" in the popup (section 13).
- CS-7 and CS-10 can inject `src/settings/features.js` two times into one frame. The second run keeps the first registry.

## 3. Service worker modules

The worker is a classic worker. One `importScripts` call loads 16 files. The sequence is part of the contract.

| Order | File (below `src/`) | Global |
|---|---|---|
| 1 | `settings/features.js` | `GeckoFeatures` |
| 2 | `general-settings.js` | `GeneralSettings` |
| 3 | `general/filter-options.js` | `GeneralFilterOptions` |
| 4 | `general/never-block-captcha.js` | `GeckoNeverBlockCaptcha` |
| 5 | `threat/psl.js` | `GeckoPublicSuffix` |
| 6 | `threat/protected-hosts.js` | `GeckoProtectedHosts` |
| 7 | `threat/compile.js` | `GeckoThreatCompile` |
| 8 | `general/update.js` | `GeneralAdblockUpdate` |
| 9 | `general/cosmetic-parse.js` | `GeneralCosmeticParse` |
| 10 to 16 | `feed/config.js`, `keys.js`, `canonical.js`, `schema.js`, `verify.js`, `compile.js`, `client.js` | `GeckoFeedConfig`, `GeckoFeedKeys`, `GeckoFeedCanonical`, `GeckoFeedSchema`, `GeckoFeedVerify`, `GeckoFeedCompile`, `GeckoFeedClient` |

`general/update.js` and `threat/protected-hosts.js` throw an error if file 4 did not load first.

## 4. DNR rules: priorities and id ranges

A higher priority has precedence. Use a new id range only after you read this table.

| Priority | Action | Rules | Ids | Store |
|---|---|---|---|---|
| 1 | block | Packed list rules (domain rules), and one extra tracker rule (the last id, 19158 in the pack of 2026-12-08) | 100 to 2863, and the last id | static `general` |
| 1 | block, allow | Packed URL rules (`scripts/pack-url-rules.mjs`): list filters with a URL pattern as rules with a `urlFilter` and no `requestDomains`, blocks first, then the lists' exceptions with a path or options. Static only: `isPackedUrlRule` keeps them out of the dynamic copies. `url_rule_id_start` in `dnr-merge-meta.json` is the first id. | 2864 to 19157 | static `general` |
| 1 | block | Refreshed list rules (`LIST_RULE_ID_BASE`, maximum `MAX_LIST_RULES` = 25,000) | 100000 and up | dynamic |
| 1 | allow | List `@@` exceptions for a host under a blocked parent, or type-only (`exceptionAllows`); after the refreshed blocks, same id series. With the packed lists alone, `syncPackedAllows` writes the packed lists' subdomain exceptions in the same range. Beat the priority-1 blocks of both stores. Not made under a `$important` block on that host, a parent or a subdomain (whole-domain or scoped), or for an exception that an `@@...$badfilter` line withdraws. With the packed lists alone, the same data comes from `packed-cross.json` (`importantScoped`, `cancelAllow`). | 100000 and up | dynamic |
| 10,000 | allow | **Allow this site**: one rule for each host, matched by `initiatorDomains` | 900000 to 909999 | dynamic |
| 2,000,000 | allowAllRequests, allow | Stream-site allow rules | 1 to 3 | static `general` |
| same as source | same as source | Copies of the bundled rules that are not list rules (`KEPT_RULE_ID_BASE`) | 800000 and up | dynamic |
| 2,000,001 | block | `doubleclick.net` from YouTube initiators | 4 | static `general` |
| 2,000,010 | block | Packed threat hosts, 80 hosts maximum for each rule | 1 to 326 | static `threat` |
| 2,000,010 | block | Refreshed threat hosts | 600000 to 609999 | dynamic |
| 2,000,010 | block | Signed-feed rules (dormant) | 700001 to 704500 | session |
| 2,000,011 | block | uBlock Origin YouTube rules | 1 to 4 | static `ubo-youtube` |
| 2,000,020 | allow | **Never block**: matched by `requestDomains`, all resource types | 950000 to 950999 | dynamic |
| 3,000,000 | allow | List-download allow rule: initiator is the extension, target is a list host | 990001 | dynamic |

- The three stream-site allow rules: `allowAllRequests` for YouTube and Kick frames, `allow` for `twitch.tv` without `ads.twitch.tv`, `allow` for seven player CDN hosts.
- The extra tracker rule blocks `ads.twitch.tv` and its subdomains (owner decision 2026-11-20). It is the only block rule in `general` that names a stream host. UNVERIFIED in Chrome: the Twitch player with this host blocked.
- The extra tracker rule also blocks ClickAdu's backup host `qkuodcarb.in` (0.3.30; no list named it on 2026-12-14).
- A threat block is above the stream-site allow rules. Thus a threat host is blocked on stream pages also.
- **Allow this site** (10,000) does not release a threat host. **Never block** (2,000,020) does.
- Threat rules list eight resource types. Stylesheet, image and font are not in the list.
- `isOurRule(id)` is true for 100000 to 899999 without the threat range. A list swap, the lists switch and `fallback()` remove only these ids.
- `isThreatRule(id)` is true for 600000 to 609999. Only a threat rebuild, a threat removal or **Go back to the built-in lists** changes this range.
- The code uses 30,000 as the dynamic rule limit (`DYNAMIC_RULE_LIMIT`).

## 5. The DNR write queue

All DNR writes go through `dnrExclusive(op)` in the worker. It runs one section at a time, in call order.

- Each section has a time limit of 120 seconds (`DNR_SECTION_MAX_MS`). After the limit, the caller gets `DNR_TIMED_OUT` and the queue continues. A late section can then write at the same time as the next section. The code accepts this risk.
- The queue is not reentrant. Code in a section must not wait for a second `dnrExclusive` call.
- Engine functions that run in a section get `listDeps()` without `exclusive`. Only `refreshLists()` gives `exclusive: dnrExclusive` to the engine.
- Downloads run outside the queue.
- Callers: `syncThreatAllowRules`, `syncFromSettings`, `applyGeneralState`, `refreshLists`, `revertLists`, and each feed session-rule write.
- Three other serial queues exist: `settingsQueue` (settings sync), `feedQueue` (feed operations), `stateQueue` (`listState` writes).

## 6. Worker start, listeners and alarms

Each worker start runs these statements in sequence:

1. `importScripts` loads the modules.
2. `migrateSettings()` starts. Then `syncFromSettings()` starts and waits for it.
3. The two `alarms.onAlarm` listeners are added.
4. `ensureRefreshAlarm()` creates the `gecko-refresh` alarm only if it is missing.
5. `storageReady()` starts the one-time migration of the old list storage key.
6. `applyCachedFeed()` puts feed session rules back. With the feed dormant, it only records the dormant state.
7. The toolbar icon for all tabs is painted from storage. This step makes no DNR call. A tab can have an icon of its own (section 7, `pageIcon` and `guardEvent`).
8. The `onInstalled`, `onStartup`, `storage.onChanged` and `onMessage` listeners are added.

A worker start alone does not call `applyGeneralState()`.

| Listener | Work |
|---|---|
| `alarms.onAlarm`, `gecko-refresh` | `refreshLists(false)` and `checkFeedNow()`. |
| `alarms.onAlarm`, `gecko-refresh-retry` | `refreshLists(false, { retry: true })`. |
| `runtime.onInstalled` | `ensureCosmetic()`, `ensureRefreshAlarm()`, `syncThreatAllowRules()`, `applyCachedFeed()`, legacy defaults, `applyGeneralState()`. On reason `install`: `refreshLists(true)`. |
| `runtime.onStartup` | `applyGeneralState()`. It writes the user's allow-domain override first, before the lists work. |
| `storage.onChanged` (area `local`) | `generalEnabled` or `generalAllowedOrigins`: `applyGeneralState()`. `threatAllowDomains`: `syncThreatAllowRules()`. `feedPaused`: `applyCachedFeed()`. `settings` or `siteOverrides`: `syncFromSettings()`. |
| `runtime.onMessage` | See section 7. |

| Alarm | Value |
|---|---|
| `gecko-refresh` | Period 180 minutes. First delay 5 to 30 minutes (random). The worker tries `persistAcrossSessions: true` first, then creates the alarm without it. |
| `gecko-refresh-retry` | One-shot, 31 minutes after a failed run. A failed retry makes no new retry. A new create replaces the old alarm. |

The release gate permits only these two alarms and no `setInterval` in the worker. The throttle values are in `INTEGRATIONS.md`.

## 7. Messages

Each worker message has `source: "adgecko-general"`. The worker ignores a sender with a different extension id.
A sender with a tab can send only `cosmeticCss`, `guardEvent` and `pageIcon`, unless its URL is the settings page.

| Type | Sender | Reply and effect |
|---|---|---|
| `cosmeticCss` | `src/cosmetic.js` | `{ css }`: the text of `src/cosmetic-hide.css`, or `null`. |
| `guardEvent` | `src/settings/flags.js` | No reply. `{ kind }` is `clipboard` or `popup`. For `popup` also `window: { url, host, click, landed, still }`: which window it was, checked by `cleanWindow()` in `src/settings/features.js` in both places, because the page can forge it. Puts a round magenta dot into the picture of that tab's toolbar icon (drawn on an `OffscreenCanvas`; no badge) and sets a hover text (`SIGNAL_TITLES`). In the Firefox build the pop-up blocker of the background page sets the same dot for a pop-up tab that it closed, with no message (`GeckoGuardRelay`, section 1). |
| `pageIcon` | `src/settings/flags.js`, top frame | No reply. `{ lit }`: ads are blocked on this page or not. Sent only when the page differs from the switches for all sites (an allowed site; a stream site while the lists are off), so most pages send nothing. The tab gets the lit or the grey icon. |
| `pageSeen`, `pageLeft` | `src/settings/flags.js`, after a blocked window | No reply. The page is hidden or shown (`{ visible }`; the icon breathes only in a tab that is shown), or left (the worker drops its addresses). |
| `describeWindows` | popup | For `{ hosts }`, three at most: `{ ok, about: { <host>: { bad, listed, stays } } }`, from the rules that are in place. No network. |
| `visitorOpens` | popup | No reply. **Open it** was pressed for `{ host, tabId }`: for 30 s the rule for ad addresses leaves that host alone, and the next new tab from that tab. |
| `openedBlank` | page guard | No reply. The guard wants the newest empty window of this tab judged: `{ page, top, click, leaving, still, hidden }`. The worker closes it when another site shows up in it (`judgeEmpty`, `landedIn`). The page is never told which site that was. Firefox does it only on a site with an allowed window. |
| `openedPage` | a page in a new tab | `{ close }`. Sent when the page has an opener, or has no history while some window is always allowed. An empty window sends it first (`about:blank`), so the worker knows which tabs a script opened empty; only those are judged, with the first website in them. The tab closes itself on a yes, unless the visitor used it. |
| `linkOpened` | page guard | No reply. A slow page stopped its link, opened a window without a handle `{ ago }` ms ago in its place, and went to the link after all. The worker writes the time into `lateWindow`, so only tabs that began then report. `{ end: true }`: the visitor opened a tab of their own there, nothing is closed. |
| `latePage` | a new tab that began around `lateWindow` | `{ close }`. Yes for the one unused tab that the asking page's tab opened; it closes itself. With any doubt no. |
| `applyGeneralState` | popup | `{ ok, enabled, ruleset, allows }`. |
| `tabSignal` | popup | `{ ok, signal }` for `{ tabId, host }`. Blocked windows are given only when `host`, the page of the popup, is of the same site as the page that reported them; otherwise they are dropped. Takes the dot away; the event stays until the page is left, so the popup says it again when it is opened again. For `clipboard` the popup shows `#copy-card`, for `popup` its pop-up card (`#popup-card`; `signal.windows`: the newest three blocked windows, `signal.more`: how many others; **Allow pop-ups here**: `siteOverrides[host].features.guardPopups = false`). |
| `siteInfo` | popup | For `{ origin }`: host, stream flag, `limited` flag, the features that apply, `adsBlocked` (is the gecko lit; `adsBlocked()` in `src/settings/features.js`, the one rule for the popup and the toolbar) and `lines` (how old the lists are, in words; `listLines()` there). |
| `updateLists` | settings page | `{ ok, result }`. Starts a manual refresh. |
| `revertLists` | settings page | The result of `GU.revertLists`. |
| `pageOrigin` | popup, with `chrome.tabs.sendMessage` to frame 0 | `{ origin }` from the top-frame content script. This message has no `source` field. |

What a tab's own icon shows is in `chrome.storage.session` under `tabSignals`, for 50 tabs maximum: `{ <tabId>: { at, lit, kind, seen, on, until, still, from, windows, more } }` (`windows`: at most 10 blocked windows, each registrable domain once, each with `from`, the host whose page opened it and for which **Always allow** is saved; `until`: the icon breathes until then, one timer in the worker with 2 pictures a second, only while a tab breathes). The worker changes this map one event at a time (`editTab`), so blocks in several tabs at once all keep their event. The browser drops a tab's own icon and title when the tab opens another page or reloads (seen in Chromium 159 and Firefox 162; `pushState` keeps them). So the title is the marker: an entry counts only while the tab still has the title that belongs to it, and no title of an entry is the one for all tabs. Known limit: a page that is left at once can be heard after the next one opened, and that tab then has the wrong icon until its next page.

## 8. List refresh

The engine is `src/general/update.js` (`GeneralAdblockUpdate`, alias `GU`). It contains no `chrome.*` call. The worker gives it `listDeps()`.

1. Trigger: the alarm (`refreshLists(false)`), **Check now** on the settings page or a first install (`refreshLists(true)`).
2. `ensureCosmetic()` seeds the hide rules from `src/rules/cosmetic-rules.json`, one time for each extension version.
3. `GU.refresh(deps, { manual })` runs. It never throws. It returns `{ ok, ran, reason }`.
4. `shouldRun` applies the throttle. A manual run always runs.
5. The engine removes the data of retired lists.
6. For each source in `SOURCES` that is due: download, then `parseEntriesFull()`, then `checkListChange()`. A rejected list keeps its last good copy.
7. Storage: `listData:<name>` gets the parsed payload, in the list store (the IndexedDB database `adgecko-lists`, `src/general/list-store.js`, since 0.3.29; `chrome.storage.local` only when the database does not open). `listState` gets the small metadata. The worker can also read a gzip-compressed copy under `listData:z:<name>`, but this build does not write it (section 9, "Packed list payloads").
8. If all `cosmetic: true` sources have a parsed copy: `mergeCosmetic()`, then `writeCosmetic()` writes the hide-rule keys.
9. `swap()` runs in one `dnrExclusive` section. `crossListRules()` applies `$badfilter` cancels and unconditional exceptions across all lists. One `updateDynamicRules` call removes the `isOurRule` ids and adds the new rules and the kept rules.
10. `applyThreatRules()` rebuilds the threat range in a second call.
11. `applyGeneralState()` writes the user's threat allow-domain override first, then applies the lists switch, the allow rules and the icon. Then the worker writes `generalListStatus` and `generalListUpdatedAt`.

Rules of the flow:

- The static `general` ruleset stays enabled as the offline floor. Only the lists switch disables it.
- Its domain rules (`isPackedListRule` with `requestDomains`, 2,778 in the pack of 2026-12-08) are switched off one by one with `updateStaticRules` while the downloaded set replaces them (`packedRulesToSwitchOff`, after 0.3.33), so a host that every list dropped is free again without a release. Conditions: each public list has a parsed copy that its server confirmed after `packed_at_utc` (`src/rules/meta.json`), at most 15 % of the packed hosts is gone, and at most 5,000 rules. Else they stay on. The packed URL rules, the `threat` ruleset and the hand-written rules are never switched off.
- `fallback()`, `revertLists()` and the static mode of `applyEnabled()` switch them on again before any downloaded rule is removed. When that fails, the downloaded rules stay. `listState.packedOff` keeps the rule ids with the name of the package (`packId`), and each apply sets exactly that state: a browser that switched the rules on by itself gets them off again, and a new package starts with every rule on. Firefox has the same calls in `firefox/src/platform.js` (`fxRulesOff`).
- For a list with no current copy, the swap uses the packed rules and `src/rules/packed-cross.json`.
- The swap fails if the new set is smaller than 50 % of the bundled set. A failed swap calls `fallback()`: the dynamic list rules are removed and the static ruleset is enabled.
- A failed run (`ran: true`, `ok: false`), or one that leaves a public list without a copy (`missing`), makes the retry alarm.
- A first run that a reload or a browser exit cut off (`firstRunCutOff`) starts again with the worker (`resume`), three times at most.
- If `listState.ruleCount` is above 0 but no list rule is installed, the next refresh builds the set again.
- `PARSER_VERSION` is 7. A stored payload with a different version is downloaded again.
- Ad landing pages: after the merge, `swap()` calls `popupLandingEntries()`. A host of a popup-only filter (`payload.popup`) of `easylist` or `adguard_base` gets a `main_frame` entry (`DOCUMENT_KEY`) when `easylist`, `easyprivacy` or `adguard_base` blocks it (or a parent) whole, no list withdraws the filter (`payload.popupCancel`), no list has an exception that can let a pop-up or a page through for the host, a parent or a subdomain (`payload.allow`, `payload.popupAllow`: `$popup`, `$document`, `$all`, or no options and not a script, style, picture, font or media file), and the host is not never-block, navigation-exempt or nav-protected. With one of the three lists without a parsed copy, no entry is made. The cap is `MAX_POPUP_LANDING_HOSTS` (8,000). The packer has the same rule (`popup_landing_entries`). These are list rules: priority 1, ids 100000 and up.
- The parser drops ICANN public suffixes and non-public addresses. The merge step (`mergeDomains`, `mergeScoped`) removes never-block hosts.
- `src/general/filter-options.js` converts filter options to a scope key. The packer uses the same table. An option with no exact DNR equivalent drops the filter.

Other entry points: `applyEnabled(deps, enabled)` (lists switch), `fallback(deps)`, `revertLists(deps)`, `rebuildThreatRules(deps)`, `removeThreatRules(deps)`.
Download policy and all limits: `INTEGRATIONS.md`, section 3.

## 9. Storage keys

All keys are in `chrome.storage.local`, but `tabSignals` is in `chrome.storage.session`. The extension uses no `chrome.storage.sync`.

| Key | Contents | Writer |
|---|---|---|
| `settings` | `{ v: 2, enabled, features: { id: bool } }`. Source of truth. Version 1 differs in one point: its stored `guardPopups: false` is not kept (the default changed to on in 0.3.15). | settings page, worker migration |
| `siteOverrides` | `{ host: { enabled?: false, features?: { id: bool } } }`. Source of truth. | popup, settings page |
| `generalEnabled`, `generalAllowedOrigins` | Legacy mirrors (section 10). Their change starts `applyGeneralState()`. When `settings` exists, no code reads their values. | worker |
| `threatAllowDomains` | The **Never block** list. | settings page |
| `listState` | Small run metadata: lists, times, counts, errors, threat state. | worker |
| `listData:<list>` | Parsed payload of one list, plain. Since 0.3.29 a key of the IndexedDB database `adgecko-lists` (`GeneralListStore`, `src/general/list-store.js`), not of `storage.local`. The worker starts the store at its start; the store moves what an older version left in `storage.local`, one list at a time, and removes it there. In `storage.local` only when the database does not open. Rule: nothing large in `storage.local`. Measured in Chromium: `CHANGELOG.md`, 0.3.29. | worker |
| (Firefox build) | The Firefox build keeps `listData:<list>`, the hide-rule keys (all `cos` keys but `cosMeta`; `GeckoCosStore`) and its dynamic rules in an IndexedDB database of the background page, not in `storage.local` (`GeckoListStore`, `docs/firefox.md` section 4). Firefox sends each `storage.local` change to every document with a content script that listens; keep large values out of it. | worker |
| `listData:z:<list>` | The same payload gzip-compressed as base64 text, `{ z: "gzip-b64", d }`. This build reads and removes it but does not write it. See "Packed list payloads" below. | worker (a later build) |
| `generalListRefresh` | Old single key. The worker migrates it one time, then removes it. | worker |
| `generalListStatus`, `generalListUpdatedAt` | Status text and time for the user interface. | worker |
| `generalListUpdateRequestAt` | In the key table of `src/general-settings.js` only. No code uses it. | none |
| `cosG` | Generic hide selectors. Top frames read it. | worker |
| `cosGF` | Compact generic hide selectors for child frames (simple `#id` / `.class` selectors of at most 10 characters, the leading `#` or `.` included, so a name of at most 9 characters). | worker |
| `cosS:<host>`, `cosE:<host>` | Site selectors and exception selectors for one host. | worker |
| `cosNoG:<host>` | Bit mask for `$generichide`, `$specifichide` and `$elemhide` page exceptions. A child frame also reads the key of the top site (`keysForHost(host, withGeneric, topHost)`). | worker |
| `cosMeta` | Small gate record. All frames read it. A change starts the cosmetic script again. | worker |
| `cosKeys` | Index of all hide-rule keys. Only the worker reads it. | worker |
| `feedState`, `feedCache`, `feedPaused` | Feed status, two verified feed files, the derived pause switch. | worker |
| `popupFix`, `popupWelcomed`, `uiTheme` | Pending **Fix this site** question (an entry with `lists: true` is the second test, **Test without ad blocking**: an Allow of the host's own entry), welcome card, the look (all pages of the extension). | popup, settings page |
| `lateWindow` | A time in ms, for 5 s at most (message `linkOpened`). No address. |
| `windowAllow` | `{ "<page host>": ["<registrable domain>", ...] }`: **Always allow** on the popup's card. Windows to that domain may open from that host, with or without `www.`. Read by `src/settings/flags.js` (it sends the guard only the domains of its own site), the worker and `firefox/src/popups.js`. | popup, settings page |
| `iconBreathes` | `true` or `false`: the visitor's pick for the breathing icon. Not set: it breathes unless the system asks for less movement. | settings page |
| `ytStartTimes` | YouTube start times, opt-in: `{ v: 1, on, log: [{ time, version, kind, waitMs, ad, toast, timeout }] }`. `on` is off by default. At most 300 entries, the oldest go first. `time` is UTC to the minute. No video id, URL, title, channel or account. Rules: `GeckoFeatures.startTimes` in `src/settings/features.js`. | `src/settings/flags.js` (append, top YouTube frame), settings page (switch, Clear) |
| `tabSignals` (session) | What a tab's own toolbar icon shows, and the last guard event of its page (section 7). | worker |

- A file that uses a key of a different file repeats the string. Do not rename a key without a search of all files. `test/storage-keys.test.js` checks each key literal in `src/` against one known list (the keys of this table). Add a new key to that list and to this table.
- **Packed list payloads.** The change from plain to gzip-compressed payloads comes in two releases, so that a step back to the release before stays safe. The constant `LIST_DATA_PACKED_WRITES` in `src/general-background.js` is the switch.
  - Phase 1 (this build, constant `false`): the worker writes `listData:<name>` as before. It reads `listData:z:<name>` when no plain copy exists. When both keys exist, the plain copy wins and the packed key is removed. A packed copy that does not unpack is removed alone, and the next refresh downloads the list again. Nothing is deleted when `DecompressionStream` is missing or fails for a known good input. Before each refresh that runs, `dropStalePackedListData()` removes each packed key whose list has no entry in `listState`, and each packed key that has a plain copy next to it. **Go back to the built-in lists** removes both keys. With `storage.local.getKeys` the worker finds each packed key; without it, only the keys of the list names it knows. UNVERIFIED in Chrome: `getKeys`, and `DecompressionStream` in the service worker.
  - Phase 2 (a later release, constant `true`): the worker writes the packed key. It writes the new copy first and removes the plain copy after it. If the write fails for the quota, it removes the plain copy and tries one more time. If that fails too, nothing is restored: the copy under the written key (if there was one) stays, and the list gets an error. A worker with no `CompressionStream` writes plain.
  - Both phases: a read, a write and the clean-up of list payloads run one at a time (`listDataExclusive()`). A write has both keys of a list in storage for a moment. A read in that moment would remove the packed key, which in phase 2 is the new copy, and the write would then remove the plain one.
  - Do not turn the constant on in the release that first reads the packed key. A build older than phase 1 never removes a packed key and writes plain copies next to it, which can go over the 10 MB quota.
  - The saving is not measured in this repository. A figure from one run outside it (total `chrome.storage.local` after a refresh: about 8.6 MB plain, about 4.2 MB packed) is UNVERIFIED in Chrome.
  - Tests: `test/list-data-pack.test.js` runs both phases (the fixture option `packedWrites` turns the constant on).
- `writeCosmetic()` writes the rule keys first, then `cosMeta`, then removes stale keys.
- A child frame uses the generic hides (`cosGF`, and the bundled fallback sheet) only when all of these hold: the top site is known from `location.ancestorOrigins` (last entry, http or https only); the top site is not a stream site; cosmetic hiding is on for the top site (`F.resolve`, or the legacy allow list); the top site has no `$generichide`. UNVERIFIED in Chrome: what `location.ancestorOrigins` gives in a content script for cross-origin, nested, sandboxed or no-referrer frames. If it gives `"null"` or no entries, the frame drops only the generic hides.
- A frame's own-host site rules (`cosS:`) do not follow an Allow on the top site.
- `src/general/cosmetic-parse.js` exports `noHideFlags`.
- Each worker write goes through `localSet` or `localRemove`. A failure is recorded in `listState.lastError` and shown in the list status.
- The quota of `chrome.storage.local` is 10,485,760 bytes. The manifest does not request `unlimitedStorage`. See `CONCERNS.md`, H1.

## 10. Settings model

`settings` and `siteOverrides` are the source of truth. `src/settings/features.js` holds the registry `FEATURES` (15 entries).

| Feature id | Layer | Default | Apply | Per site | Sites |
|---|---|---|---|---|---|
| `network` | dnr | on | live | yes | ordinary |
| `threatTier` | dnr | on | live | no | all |
| `threatFeed` | dnr | on | live | no | all |
| `cosmetic` | isolated | on | live | yes | ordinary |
| `twitchPlayer` | main | on | always | no | `twitch.tv` |
| `twitchDisplay` | isolated | on | live | yes | `twitch.tv` |
| `youtubeScriptlets` | main | on | always | no | `youtube.com`, `youtubekids.com` |
| `youtubeWatchdog` | main | on | live | yes | `youtube.com` |
| `youtubeCosmetic` | main | on | live | yes | `youtube.com` |
| `kick` | main | on | live | yes | `kick.com` |
| `guardClipboard` | main | on | live | yes, `keepOnAllow` | ordinary |
| `guardPopups` | main | on (since 0.3.15) | live | yes | ordinary |
| `fakeReplies` | main | on (owner decision 27) | live | yes | ordinary |
| `adblockWalls` | isolated | on | live | yes | ordinary |
| `guardMiners` | dnr | on | live | no | ordinary; `available: false` |

An `always` feature cannot be switched off. The vendored scripts get no flags.

`resolve(settings, overrides, host)` gives on or off for each feature:

1. An `always` feature is on. A feature with `available: false` is off.
2. The base value is the master switch AND the global feature switch.
3. `overrideFor()` finds the entries for the host and each parent domain. Feature switches come from the most specific entry only.
4. Two values come down from a parent entry: an Allow (`enabled: false`) and `network: false`.
5. An Allow sets each per-site feature to off. On ordinary sites, an Allow does not switch off a `keepOnAllow` feature.
6. With no Allow, a per-site switch in the entry replaces the global switch. The master switch still applies.

Legacy mirrors:

- `migrateLegacy()` runs at each worker start. It does nothing if `settings` exists.
- `syncFromSettings()` writes the mirrors from `legacyMirror()`. `generalEnabled` is true when the master switch and `network` are on. `generalAllowedOrigins` holds the origins of each host with the site off or `network` off. `feedPaused` is true unless the master switch and `threatFeed` are on.
- The same function enables the static `threat` ruleset when the master switch and `threatTier` are on.
- The same function enables the static `ubo-youtube` ruleset when the master switch is on, and disables it when the master switch is off (owner decision 3, Option A). The lists switch and a per-site Allow do not change it. `onInstalled` and `onStartup` write it again, because Chrome can reset a static ruleset to the manifest default on an update (UNVERIFIED in Chrome). A failed write logs a warning, and the next sync tries again. No timer retries it: until the next sync, the ruleset can stay in the old state.
- The mirror write changes storage. That change starts `applyGeneralState()`.
- The mirrors are only this change signal. `applyGeneralState()`, the list refresh and the toolbar icon read `settings` and `siteOverrides` through `readListsState()` (`legacyMirror()`). The popup reads the lists switch from `settings` (`listsOn()`). A stale mirror changes no rule and no popup text. `legacyMirror()` and not `resolve()`: `resolve()` is for one host and cannot give the allow list.
- Only before the migration (no `settings` key) do the worker, the popup and `src/cosmetic.js` read the mirror values. When `settings` exists, only `resolve(...).cosmetic` decides in `src/cosmetic.js`.
- Each migration has a comment with the version that added it and the condition for its deletion. A test checks it (`test/settings.test.js`).
- Change `settings` or `siteOverrides` only. Let the worker write the mirrors.

## 11. Stream-site exclusion

Stream sites are Twitch, YouTube, Kick and their player and media hosts. The lists, the cosmetic hide and the page guards do not operate on them.

| Mechanism | Where |
|---|---|
| `STREAM_SITES` (17 hosts). A host matches itself and each subdomain (`isStreamHost`). This is the one list. | `src/settings/features.js` |
| 34 `exclude_matches` patterns on CS-7, CS-10 and CS-11. They must equal `streamExcludeMatches()`. A test compares them. | `manifest.json` |
| Second guard: the cosmetic script stops on a stream host. With no registry, it hides nothing. | `src/cosmetic.js` |
| The hide-rule parser keeps no rule for a stream host. | `src/general/cosmetic-parse.js` |
| Static allow rules at 2,000,000, and dynamic copies after a list swap. The merger checks its host lists against `STREAM_SITES` (`check_stream_hosts`); four stream hosts have no static allow (`STREAM_SITES_NOT_ALLOWED`). | `scripts/merge-dnr-rules.py`, `src/general/update.js` |
| Never-block hosts in the list tier (`NEVER_BLOCK_SUFFIXES`; one exception: `imasdk.googleapis.com`). | `src/general/update.js` |
| Not stream hosts, same guard: the captcha host and the essential hosts (payment forms, sign-in pages, captcha widgets, code libraries; section 13). A list line for one of them, or for a host below it, makes no rule. | `src/rules/never-block-captcha.json`, `src/general/update.js`, `scripts/pack-filter-lists.py` |
| One stream host is blocked: the extra tracker rule blocks the Twitch ad host `ads.twitch.tv`. The Twitch allow rule excludes it. | `scripts/merge-dnr-rules.py` (`EXTRA_TRACKER_DOMAINS`) |
| No **Allow this site** rule and no allowed origin for a stream host. | `src/general-background.js`, `src/general-settings.js`, `src/settings/features.js` |
| A threat rule can never name a stream host. | `src/threat/protected-hosts.js` |

Add a stream host to `STREAM_SITES` and to the three `exclude_matches` lists together. Then give it a place in `scripts/merge-dnr-rules.py` (an allow list or `STREAM_SITES_NOT_ALLOWED`), or the merger and `test/dnr.test.js` fail. More copies of the host list: `CONCERNS.md`, M1.

## 12. Private flag channel

`src/settings/flags.js` (ISOLATED world) gives feature flags to the page-world scripts of the extension. The channel is a `MessageChannel` port, not `window.postMessage`.

1. `flags.js` dispatches a `gk-p1` MessageEvent on `window` with one port.
2. Each page-world script listens for `gk-p1` in the capture phase. It takes the first port and removes its listener.
3. Each page-world script also dispatches `gk-r1` when it starts. This covers the case where it starts after `flags.js`.
4. `flags.js` answers `gk-r1` only until the first of these events: the parser inserts a `<script>` element, the first `readystatechange`, or the first task after injection. The limit is 8 ports for each frame.
5. `flags.js` reads `settings`, `siteOverrides` and `uiTheme`, resolves the flags and posts `{ f: { id: bool } }` on each port, with `look: "contrast"` or `"purple"` when that look was picked (the notice of the clipboard guard wears it). A storage change of these keys sends new flags.
6. A page guard posts `{ g: "clipboard" }` or `{ g: "popup" }` when it blocks an action. `flags.js` then sends `guardEvent` to the worker, one time in 2 seconds maximum.
7. In the top frame of `www.youtube.com`, `m.youtube.com` or `youtube.com` only, `src/youtube.js` posts `{ y: { kind, waitMs, ad, toast, timeout } }` after each measured video start, while the flag `ytTiming` is on. `flags.js` checks the record (`GeckoFeatures.startTimes.entry`), adds the minute and the extension version, and appends it to `ytStartTimes`, one record in 1 second maximum. No worker message. Best effort: the writes are in order inside one tab only, so two YouTube tabs at the same moment can lose one record, and a tab that read the log just before **Clear** can write old records back. `src/youtube.js` adds its poll and media listeners only while a start is pending, and drops a start at 60 s instead of a timeout when the player shows `.ytp-error` or `.ytp-offline-slate`, when the video never had metadata, or when it has data but sits paused with no spinner.

- Flags sent: `youtubeWatchdog`, `youtubeCosmetic`, `kick`, `guardClipboard`, `guardPopups`, `fakeReplies`. In the top YouTube frame also `ytTiming` (`ytStartTimes.on`, off by default). `fakeReplies` is true only when `resolve()` gives true for `fakeReplies` and for `network`, and no ancestor frame is a stream site (or an origin that cannot be read; `location.ancestorOrigins`). Packed rule 1 (`allowAllRequests` on the YouTube and Kick frames) allows every request below such a frame. With `fakeReplies` true, the message can have `fakeSkip`: the overlap of `threatAllowDomains` (the user's **Never block** list) with the request hosts of the reply table (a table host under an allowed domain, or an allowed domain under a table host). The list itself never goes to the page. Only the first 1,000 distinct domains of the list count, the same cap as the DNR allow rules (`THREAT_ALLOW_MAX`): a table host allowed after that has no allow rule, so it keeps its fake reply. The script gives no fake reply for a request host under a `fakeSkip` entry. `src/settings/flags.js` reads `threatAllowDomains` only for this, and a change of the key sends the flags again. The table hosts in `src/settings/flags.js` are a generated block (`FAKE-REPLY-HOSTS` markers, `scripts/build-fake-replies.mjs`).
- Receivers: `src/youtube.js`, `src/kick.js`, `src/guards/clipboard.js`, `src/guards/popups.js`, `src/guards/fake-replies.js`. `src/guards/fake-replies.js` asks for a port only on a page of its reply table.
- A frame with no host of its own uses the origin of the site that made it.
- If no port arrives, each page-world feature keeps its built-in default. The pop-up guard's built-in value is off until the port says on (the registry default is on since 0.3.15). The fake replies are off until the port says on. `ytTiming` (YouTube start times) is off: no record is sent without it. The other defaults are on.
- An "off" flag stops the next action. It does not remove a patch.
- UNVERIFIED: the run order of `document_start` scripts in Chrome. The code handles the two orders.

## 13. How the popup finds the page

The manifest has no `tabs` permission, thus the popup gets no `tab.url` on a normal page.

1. The popup sends `pageOrigin` to frame 0 of the active tab.
2. On an ordinary site, the top-frame `src/cosmetic.js` replies. On a stream host where `flags.js` runs, the top-frame `src/settings/flags.js` replies.
3. The popup sends the origin to the worker in `siteInfo`. The worker reads the manifest to find which scripts run on that host.
4. The worker replies with the features that apply and a `limited` flag. `limited` is true for a stream-family host where no feature script runs (for example YouTube Studio). Since 0.3.13 YouTube Music and YouTube Kids are not limited: the uBlock Origin bundle runs there (CS-4c).

`popup.html` loads only `popup.js`. The popup cannot read the feature registry directly.
A page with no content script gives no reply. The popup then shows its "open a normal page" text.

"Something broke?" is a test in two steps. The popup cannot see which requests the rules blocked (that needs `activeTab` or `declarativeNetRequestFeedback`), so it gives a test, not a count.

1. **Fix this site** turns off the `FIXABLE` features on the host's own entry. The line `fix-scope` (`scopeLine` in `src/popup.js`) is built from `siteInfo` `features[].on` for the page: what is off, what is still on (from `SCOPE_NAMES`), and `SCOPE_FRAMES`. It never names a filter as on that a switch turned off.
2. After **No**, on an ordinary site where `network` is on, **Test without ad blocking** writes `enabled: false` on the host's own entry (the same write as **Allow this site**) and a `popupFix` entry with `lists: true`. **Yes** keeps the Allow. **No** removes it again.
3. The scope line of step 2 comes from the same `scopeLine`. On the page, threat rules (priority above the Allow rule) and the clipboard guard (`keepOnAllow`) normally stay on. Each frame resolves its own address: the Allow rule matches by `initiatorDomains`, and `cosmetic.js` and the guard flags read the frame's hostname. So a frame from an address outside the tested host, also a sibling subdomain, keeps the ad lists, hiding and the guards. A frame under the tested host (a child subdomain) follows the page, because `initiatorDomains` and `overrideFor` both cover subdomains. `SCOPE_FRAMES` and the last "No" name the host ("outside <host>"). The MAIN-world guards stay installed whatever the flags say, so the last "No" says "likely not the cause" and points to `chrome://extensions`. `test/site-test-scope.test.js` proves these sentences.
4. An unanswered step 2 ends after `LIST_TEST_TTL_MS` (24 hours, owner decision 2026-11-22). `FEAT.expireListTests` (pure, in `src/settings/features.js`) removes `enabled: false` from the host's own entry (other fields stay) and drops the `lists` record. The worker runs it (`expireListTestsNow`) at worker start, on `onStartup`, on each `gecko-refresh` alarm and before each `siteInfo`; `siteInfo` then carries `listTestExpired: true` and the popup reads storage again. Until then the popup shows "Allowed – not blocking here" and **Block again**, which also ends the test. No new alarm.

## 14. Threat tier and protected hosts

| Source | Store | Built by |
|---|---|---|
| Packed | static ruleset `threat` | `scripts/build-threat-rules.mjs` with `src/threat/compile.js` |
| Refreshed | dynamic rules | `applyThreatRules()` in `src/general/update.js` |
| Signed feed (dormant) | session rules | `src/feed/compile.js` |

- `THREAT_LISTS` (`src/threat/compile.js`) names four of the nine sources: `urlhaus_hosts`, `ublock_badware`, `dandelion_antimalware`, `hagezi_fake`.
- Only whole-domain entries and navigation-scope entries become threat hosts. Popup-only filters become `main_frame`-only rules.
- The threat tier is the feature `threatTier`. It is not a per-site feature.
- The lists switch, **Allow this site** and a failed list swap do not remove threat rules. With the lists off, a refresh still rebuilds the threat range.
- The feed snapshot fallback follows the threat tier: it is not used with the tier off.

`protectedReason(host)` in `src/threat/protected-hosts.js` returns a reason if a threat rule must not name the host:

- The host is empty, not a plain host name, one label, or a non-public IPv4 address.
- The host is equal to, below or a parent of a stream, Google API, captcha or essential entry.
- The host is a public suffix, a shared platform or a parent of one (`src/threat/psl.js`).
- The host is below a single-service platform (for example `www.facebook.com`) or is an exact shared service host (for example `raw.githubusercontent.com`).

The same function checks the signed feed. `userDomainReason()` applies the public-suffix check to the **Never block** input.
The captcha list has one source: `src/rules/never-block-captcha.json`. The packer generates `src/general/never-block-captcha.js` from it.

The same file has the essential hosts in the key `essential` (24 entries on 2026-12-08: payment forms, sign-in pages, captcha widgets, code libraries). The generated file gives them as `ESSENTIAL`. The list tier (`isNeverBlock`, `is_never_block`) and the threat tier (`protectedReason`) read them; the merger, the YouTube sync and `meta.json` do not. No DNR allow rule exists for them: the entry only stops a block rule. Each entry is an exact function host with a vendor page as its source, because the tracker hosts of the same companies (`r.stripe.com`, `t.paypal.com`) must stay blockable. `test/essential-never-block.test.js` holds the rules for an entry. The two entries of the group `libraries` (`cdn.jsdelivr.net`, `unpkg.com`) are shared hosts: the URL-rule converter keeps a block there when it names a path of its own (`namesOwnPath`, `isSharedHost` in `scripts/lib/url-rules.mjs` and `scripts/pack-url-rules.mjs`; 57 shipped rules on 2026-12-09), and drops a block of the host or of a folder. UNVERIFIED in Chrome. On 2026-12-08 no shipped rule named an entry, so the list changes no shipped rule.
If the public-suffix data is not loaded, each threat host is rejected and no domain is accepted.

The signed feed design, limits and switches are in `INTEGRATIONS.md`, section 4.

## 15. YouTube: two layers

`src/vendor/ubo-youtube.js` (generated uBlock Origin scriptlets) and `src/youtube.js` run in the MAIN world on the same three hosts. The manifest lists the uBlock Origin file first. In embedded players (CS-4a, CS-4b) only the uBlock Origin layer runs.

- The uBlock Origin file sets `globalThis[Symbol.for("gk.u")]` to true at its end. It has no flag port.
- `src/youtube.js` reads the marker in `uboLayerPresent()` at each use. When the marker is present, it stands down:
  - It does not drop ad entries from player data.
  - Its fetch, XHR and JSON hooks pass calls to the native functions.
  - It does not inject its own feed CSS and does not start its DOM sweep.
  - The start watchdog uses the "gentle" mode with longer wait times.
- The watchdog does not reload pages that cannot play (premieres, sign-in or age-check pages).
- The static `ubo-youtube` ruleset and the two CSS files are part of the same layer. The master switch disables the ruleset. The scriptlets and the CSS files keep running.

The Twitch script `src/vendor/vaft.user.js` is a byte-for-byte upstream copy. It has no flag port and no connection to other extension code. `src/twitch-vendor-prelude.js` runs right before it in the same manifest entry. It sets one option of the script in the page's `localStorage` (`twitchAdSolutions_updateCheck` = `false`), so the script does not send its update check. Since 0.3.16 it also holds the break pool: it replaces `window.Worker` with a subclass that, for the worker that the vendored script starts (a `blob:` text with `hookWorkerFetch`), puts the function `pool` in front of the worker text. `pool` replaces `fetch` in that worker, keeps 20 prepared stream sessions for the watched channel and answers the player's playlist requests from them during an ad break (`docs/how-it-works.md`, `docs/twitch-ad-breaks-2026-12.md`). The page part makes no global name; it does one synchronous read of the script's own `blob:` text. Both parts send requests to Twitch only. Since 0.3.24 the worker part tells the page part, on a `BroadcastChannel` with a random name for each page, when a break that the pool covered ended; the page part then plays the video at 1.1x until the distance to the newest video from before the break is back, with an own `playbackRate` property on the video for that time, because Twitch's player sets any other speed back (`docs/twitch-ad-breaks-2026-12.md`, section 9). It is fail-open: on any error the player's own answer passes and the vendored script works alone. It has no flag port and, since 0.3.29, no switch: the page's `localStorage` key `gk.twitch.breakPool` that turned it off until 0.3.28 could be written by any page script (audit of 0.3.28, MEDIUM-02). Since the change of 2026-12-16 (kept sessions) the worker part also tells the page part, at most once a minute, the playlist addresses of the player's clean session; the page part keeps them in `localStorage` under `gk.twitch.warm` (16 channels, 8 minutes) and puts the kept ones into the next worker's start text, so that a preroll at a reload is answered from that session (`docs/twitch-ad-breaks-2026-12.md`, section 10). A player whose first playlist has an ad, with no kept session, gets Twitch's recording of the running stream as a live playlist until its own playlist is clean (`openRecording`, `readRecording`, `join`; `docs/twitch-ad-breaks-2026-12.md`, section 11). Since 2026-12-22 `prepareSeen` in the page part of a visible `www.twitch.tv` page also opens one session for each live channel without a public recording whose link is in view, and keeps it in the same list when it had its ad. One worker plays all channels opened in the page, so the page sends it the list on the `BroadcastChannel` after each change, and `seed` looks the channel up when an ad comes. `pastAd` cuts a finished ad that Twitch still lists off the front of a kept session's playlist (section 12). The worker tells the page when the player's token says Turbo; then nothing is prepared. Expired entries are pruned on access and on a timer while the page runs. Storage denial leaves the pool running. That key is the one key of the page's storage it reads; the worker part checks each address again. The page built-ins it needs (`XMLHttpRequest` and its methods, `Blob`, `URL.createObjectURL`, `URL.revokeObjectURL`, `setTimeout`, `fetch`, two string methods) are taken at document_start, and the `blob:` address of its worker copy is given back 10 s after the worker starts. While the tab is hidden, the prelude's part in the player's worker sends a beat each second on their own `BroadcastChannel`, because Chrome holds back the timers of a hidden page (`keepPlaying`).

## 16. Error policy

"Fail-open": on an error, the extension blocks or hides less, and the page works. "Fail-closed": the extension refuses the action.

| Area | Condition | Result |
|---|---|---|
| Flag port | No port or no flags | Each page-world feature keeps its default (fail-open). |
| Cosmetic script | Registry not loaded, or the fallback sheet does not load | Nothing is hidden (fail-open). |
| Page guards | Internal error | The original call continues (fail-open). An error in the "user copied it" check counts as "no". |
| Fake replies | Internal error, no flag yet, a synchronous `XMLHttpRequest` | The native call goes to the network, and the DNR block stops it (fail-open to the block). |
| Clipboard guard | `clipboard.write()` text cannot be read | The write is blocked while the guard is on (fail-closed). |
| Allow rules | Registry not loaded | No allow rule is made (fail-closed). |
| Threat hosts, **Never block** | Public-suffix data not loaded | Rejected (fail-closed). |
| List download | One list fails or is rejected | Its last good copy stays. Other lists continue. |
| List download | No list server gives an answer | The run is a failure. The retry alarm follows. |
| Rule swap | The swap throws | `fallback()` to the packed rules. |
| Threat rebuild | Error, or too many new hosts | The previous threat rules stay. |
| List fetch | Not a list host, or a redirect | Rejected (fail-closed). |
| Feed | Not configured, bad signature, schema error | No change (fail-closed). |
| Worker messages | Wrong sender | Ignored (fail-closed). |
| Popup save | Storage write fails | The popup shows "Could not save. Try again." |

The page-world scripts write to the page console only when a debug option is on.

## 17. Rules for new work

- Put each new DNR write in a `dnrExclusive` section. Do not nest sections. Do not download in a section.
- Use a new rule id range only after a check of section 4.
- Add a stream host to `STREAM_SITES` and to the three `exclude_matches` lists together, and give it a place in `scripts/merge-dnr-rules.py`.
- Change `settings` or `siteOverrides` only. Let the worker write the legacy mirrors.
- Do not edit generated files or frozen files. The lists are in `CONVENTIONS.md`.
