# Permissions and privacy

[← Back to the README](../README.md)

In short: the extension does not send your browsing history anywhere. It downloads the public filter lists below. On Twitch it also asks Twitch for ad-free copies of the stream. It has no account and no analytics call of its own.

## Permissions

`manifest.json` requests three API permissions (`storage`, `declarativeNetRequest` and `alarms`) and the list hosts below. Its content scripts also give it access to all http and https websites: see [Site access](#site-access). The three API permissions:

| Permission | Used for |
| --- | --- |
| `storage` | `chrome.storage.local` holds the ordinary-site on/off switch (`generalEnabled`, default on), allowed origins, a small list-refresh state key (`listState`: ETags, timestamps, counts, last errors), the status text, and cosmetic rules. The parsed lists themselves (domains and selectors, read only by the service worker) are in a database of the extension on this computer (IndexedDB, `adgecko-lists`) since 0.3.29, which needs no permission; an older version kept them in `chrome.storage.local` under `listData:<name>`, and the update moves them. It also holds `ytStartTimes`, the YouTube start-time log (off by default; see [Local only](#local-only)). |
| `declarativeNetRequest` | Static rulesets `general` (`src/rules/general-network.json`), `ubo-youtube` (`src/rules/ubo-youtube-network.json`) and `threat` (`src/rules/threat-network.json`, see [threat-tier.md](threat-tier.md)). Dynamic rules hold a refreshed domain block list, refreshed threat rules, per-site allows, "Allow this domain" overrides, and an allow rule so list downloads are not blocked by those rules. |
| `alarms` | Two alarms. `gecko-refresh` wakes the service worker every 3 hours to check the lists. `gecko-refresh-retry` is a one-shot alarm 31 minutes after a failed list refresh. |

### Host permissions

Host permissions, all for downloading public filter lists:

- `https://easylist.to/*` — EasyList and EasyPrivacy
- `https://pgl.yoyo.org/*` — Peter Lowe’s list
- `https://malware-filter.gitlab.io/*` — URLhaus hosts (curbengh's urlhaus-filter; the one Curben list we use, URLhaus data only, no OpenPhish; owner decision #18b)
- `https://ublockorigin.github.io/*` — EasyList mirrors and uBlock Origin badware
- `https://easylist-downloads.adblockplus.org/*` — EasyList mirrors
- `https://secure.fanboy.co.nz/*` — EasyList mirrors
- `https://raw.githubusercontent.com/hagezi/dns-blocklists/*` — HaGeZi Pro mini and HaGeZi Fake (since 0.3.21)
- `https://raw.githubusercontent.com/DandelionSprout/adfilt/*` — Dandelion Sprout’s Anti-Malware List
- `https://filters.adtidy.org/extension/ublock/*` — AdGuard Base

### Site access

The `content_scripts` in `manifest.json` match `http://*/*` and `https://*/*`. Chrome counts these matches as host access. Thus the install prompt and the extension details show "Read and change all your data on all websites". These scripts run on all http and https websites (except Twitch, YouTube and Kick, which have their own scripts):

- `src/cosmetic.js` applies the hide rules. It also tells the popup the origin of the page.
- `src/settings/flags.js` gets the on/off switches for the page.
- `src/guards/clipboard.js`, `src/guards/popups.js` and `src/guards/fake-replies.js` (the clipboard guard, the pop-up guard and the fake replies) run in the page itself (`"world": "MAIN"`), in all frames.

These scripts do their work in the page. They do not send page content anywhere. The list hosts above are the only host permissions, and the extension uses them only to download the lists.

If you limit **Site access** in `chrome://extensions` ("On click" or "On specific sites"), Chrome does not inject these scripts on the sites that you did not grant. On those sites, the hide rules, the clipboard guard, the pop-up guard and the fake replies are off, and the popup cannot find the page. It then shows "Open a normal http(s) page to allow it. Already on one? Reload it." The network block rules (`declarativeNetRequest`) do not need site access and continue to work.

### Local only

- The clipboard and pop-up guards run inside the page and decide there; the text a page tries to copy is never sent anywhere.
- **Fake replies** (on by default). On the few sites of its table (cnn.com, discoveryplus.com and hbomax.com), `src/guards/fake-replies.js` answers some page requests to blocked ad hosts inside the page, with an empty reply. These requests do not leave the browser; the network block stopped them before. UNVERIFIED in Chrome on the owner's PC (measured in Chrome for Testing 155 headless only). The script counts nothing, stores nothing and sends nothing, also no toolbar dot. It uses no new permission, no new storage key (its switch is in `settings`; it compares your **Allow this domain** list with its three ad hosts so that an allowed host gets no fake reply; the list itself is not given to the page) and no web-accessible resource. On every other site it stops at once.
- When a guard blocks something, the extension's own service worker sets a small dot on that tab's toolbar icon (`chrome.action`, no permission) and keeps "what was blocked on which tab" in `chrome.storage.session` (cleared when the browser closes). Nothing leaves the browser.
- **Firefox build only: the pop-up blocker** (since 0.3.28). A content script (`fx/gestures.js`; every frame of an ordinary site, not on Twitch, YouTube and Kick) tells the add-on's own background page the kind of each real click or key press (page content, a link, a button, other) and the host names of a clicked link. No text, no address, no position, and not which key. The background page keeps the last report of each tab in memory for some seconds, to decide whether a tab that the page opens next is a pop-up, and stores nothing. Nothing leaves the browser. Details: `docs/firefox.md`, section 11.
- The popup's "Fix this site" question and the one-time welcome card use two small keys in `chrome.storage.local` (`popupFix`, `popupWelcomed`); the popup theme is `uiTheme`.
- **YouTube start times** (off by default). When you turn on **Record how long each YouTube video takes to start** on the settings page, the extension keeps a log in `chrome.storage.local` under `ytStartTimes`. For each video start on a youtube.com watch page (top frame only), it stores only these fields: the time rounded to the minute (UTC), the extension version, the kind (`first-load` or `in-page`), the wait in milliseconds from the navigation start to the first moment the video plays, whether an ad played first, whether the "Experiencing interruptions?" popup showed, and whether it gave up after 60 seconds. A page that cannot or will not start (a premiere or live waiting room, an error such as members-only or an age check, or a video that waits paused for a click) is not stored at all. It stores no video id, address, title, channel, account or other user data. It keeps at most 300 starts and drops the oldest. A start in a background tab is not stored. Nothing is sent anywhere: **Copy as text** and **Download** on the settings page give the log to you, and **Clear** empties it. UNVERIFIED in Chrome: the measurement on the owner's PC.

### Not requested

The manifest does not request `tabs`, `activeTab`, `scripting`, `cookies`, `history`, `webRequest`, `unlimitedStorage`, or `declarativeNetRequestFeedback`, and it has no web-accessible resources.

Once the signed threat feed is set up ([feed-setup.md](feed-setup.md)), its one host is added to the host permissions; until then the feed is dormant and contacts nothing. Settings live in two small keys, `settings` and `siteOverrides`, plus `threatAllowDomains` for the "Allow this domain" list.

## Privacy

### What it transmits

- **Filter lists.** The service worker downloads the nine public lists named under [Host permissions](#host-permissions). A fresh install downloads the lists at once. After that, the `gecko-refresh` alarm wakes the worker every 3 hours. When the worker starts and the alarm does not exist, the worker creates it. The first alarm then comes 5 to 30 minutes later. A refresh is skipped if one finished in the last 12 hours (or one failed in the last 30 minutes), and each list waits out its own `! Expires:` header (default 24 hours; for a hosts-file list, its `# Expires:` header). After a failed refresh, one retry comes 31 minutes later. **Update lists** checks every list immediately. Since 0.3.30 the worker also downloads Adgecko's own list, `filters/adgecko.txt` of this repository, from `raw.githubusercontent.com/gecko-of-shadow/adgecko/main/`: in the 12-hour refresh, and between refreshes on an alarm when its copy is older than 2.5 hours (a conditional request; the rules are rebuilt only when the file changed). It holds only hosts to block (data, no code). That address sends `Access-Control-Allow-Origin: *`, so the manifest needs no host permission for it. Requests are HTTPS `GET`s with `credentials: "omit"` (no cookies). When a saved validator exists, the request also sends `If-None-Match` and `If-Modified-Since`. Those hosts see the list URL and this browser’s IP address. The page you are visiting is not part of the URL.
- **Twitch.** On Twitch pages, the vendored stream script (vaft) sends extra requests to Twitch (`gql.twitch.tv`, `usher.ttvnw.net`, and ad media URLs). Its GraphQL calls copy the page’s `Authorization` and `Client-Integrity` headers. During an ad, some of them ask for the stream as another Twitch player type or platform. Those requests go to Twitch. The script also has an update check: one request a day to `raw.githubusercontent.com` for a version file, without cookies. `src/twitch-vendor-prelude.js` switches that check off before the script starts, so the extension does not send it. UNVERIFIED in Chrome with the installed build (a test runs the script's check code with and without the option). Since 0.3.16 the same file keeps up to 20 spare stream sessions while you watch a stream (since 0.3.18 the first after about 6 s of watching) (the break pool, [how-it-works.md](how-it-works.md)). For each one it asks `gql.twitch.tv` for an access token with Twitch's public web client id and the channel name, without cookies, without the `Authorization` header and without a device id, then `usher.ttvnw.net` for the master playlist, then Twitch's playlist host for one playlist; a session is replaced after 8 minutes. These requests go to Twitch only, and Twitch sees them come from your address for the channel you watch. Of the player's own request the pool copies the stream parameters (for example the codecs your browser supports and, since 0.3.18, the low-latency switch `fast_bread`), not the token, the play session id or another value that names you.
- **YouTube.** On YouTube, and since 0.3.12 in YouTube players that other websites embed, the uBlock scripts wrap the page’s own XHR and fetch and edit the responses. `src/youtube.js` and `src/kick.js` do not call `fetch`. A declarativeNetRequest ruleset blocks some YouTube ad URLs (`src/rules/ubo-youtube-network.json`).

If a download fails, the packed rules stay in use.

### What it stores on this browser

Settings, list metadata, parsed domains, and cosmetic selectors stay in `chrome.storage`. If you turn it on, the YouTube start-time log (`ytStartTimes`, described under [Local only](#local-only)) also stays there. The extension has no account and no analytics call of its own. The popup does not fetch. The `@updateURL` line in the vendored userscript header is a comment; the file shipped in this repo is the one that runs. On Twitch pages, `src/twitch-vendor-prelude.js` writes one key to the page's own `localStorage` (`twitchAdSolutions_updateCheck`, value `false`) and removes the script's update cache key. Twitch's own `localStorage` key `gk.twitch.warm` holds channel names, timestamps and playlist addresses for up to eight recently watched channels. Other scripts on the same origin can read that storage. The player can reuse a clean stream for up to eight minutes after its last update. It requests these playlists only from Twitch hosts. Expired entries are cleared on a timer while the page runs or when the next player starts. If all tabs close, the stored data can remain until then or until you clear Twitch site data. The stream script reads its options from that storage, saves the player's volume and quality there over a player reload (Twitch's own keys), and can write the time of a page reload to the tab's `sessionStorage`.
