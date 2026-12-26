# Permissions and privacy

[← Adgecko for Chrome](../README.md) · Version 0.3.35

**Adgecko checks pages in your browser.** It doesn’t send your browsing history, page contents or copied text to its developers. Adgecko has no accounts or analytics service. It downloads public filter lists. On Twitch it can request backup streams, also for channels you only see in a list, and remember recent channels.

[Limit site access](#site-access) · [See what goes online](#what-it-transmits) · [Clear saved data](#what-it-stores-on-this-browser)

## Permissions

### Site access

Chrome warns **“Read and change all your data on all websites”** because Adgecko can run scripts on HTTP and HTTPS pages, including pages where you’re signed in.

On most sites, the scripts hide ad boxes and block some pop-ups. They also check whether a page is trying to copy a suspicious command to your clipboard. Twitch, YouTube and Kick have their own player scripts.

- **Limit access.** At `chrome://extensions`, open **Adgecko** → **Details** → [**Site access**](https://support.google.com/chrome/answer/2664769?hl=en). Choose **On specific sites** or grant access when you select the extension. Reload open pages.
- **Fix a broken page.** On a site you trust, try [**Fix this site**](allow-a-page.md). That can turn off clipboard and pop-up checks. Neither this button nor **Allow this site** changes Chrome’s site permissions.
- **Stop Adgecko completely.** Disable Adgecko at `chrome://extensions` and reload open pages. Adgecko’s own switch leaves Twitch stream handling, some YouTube scripts and styles, and scheduled list checks active.

On sites where you withhold access, Adgecko’s page scripts can’t run and the toolbar may not recognize the site. Chrome can still [block network requests](https://developer.chrome.com/docs/extensions/reference/api/declarativeNetRequest#permissions).

<details>
<summary>Which Chrome permissions does Adgecko request?</summary>

The [manifest](../manifest.json) declares three extension permissions plus the [list hosts](#host-permissions). Page scripts can also run inside embedded frames. The toolbar uses the current site’s address to show your settings.

| Permission | What it does |
| --- | --- |
| `storage` | Saves settings, site exceptions, list status, hide rules and the optional YouTube log in this Chrome profile. |
| `declarativeNetRequest` | Lets Chrome block or allow requests using built-in and updated rules, including your exceptions. |
| `alarms` | Schedules list updates and retries after a failure. |

### Not requested

The manifest omits `history`, `cookies`, `tabs`, `activeTab`, `scripting`, `webRequest`, `unlimitedStorage` and `declarativeNetRequestFeedback`. It exposes no extension files to websites.

</details>

## Privacy

### What it transmits

**Filter lists.** A fresh install downloads the lists at once. The [list servers](#host-permissions) see your IP address and the requested list. Requests omit cookies and the page address. Adgecko checks sites against the lists locally.

**Twitch.** Adgecko requests extra playlists, which tell the player where to find video segments. This lets it try a different stream during ads. It can do so for live channels whose links are on your screen, before you open one. Twitch sees your IP address and the channel. Some requests can use your Twitch sign-in.

**YouTube and Kick.** Scripts can change YouTube player requests or responses, including on Music, Kids and supported embedded players. The Kick script controls the player locally.

<details>
<summary>Which Twitch requests can use my account?</summary>

- **Using your session.** The bundled Twitch script (vaft) can request another player type or platform. Requests to `gql.twitch.tv` can reuse Twitch’s `Authorization`, `Client-Integrity`, device and session headers. It also requests playlists from `usher.ttvnw.net` and media at addresses in the playlists.
- **Without your sign-in.** After about six seconds of viewing, or at once when a channel opens with an ad, Adgecko can start preparing backup sessions. It keeps up to 20 ready and opens new ones before the old ones run out. It requests fresh playback tokens from `gql.twitch.tv` using the channel name and Twitch’s public client ID. These requests omit cookies, account credentials and device IDs.
- **Backup playlists.** Adgecko sends the new tokens and playback options to `usher.ttvnw.net`. It leaves out your original token and session ID. It replaces prepared sessions after at most eight minutes.
- **Channels on your screen.** While a `www.twitch.tv` tab is visible, Adgecko reads the channel links in view in the sidebar and on stream cards. It asks `gql.twitch.tv` which of them are live and have no recording that everyone can watch. For those it opens one stream session each, as for the backup sessions above: without cookies, account credentials or device IDs. A page opens at most 20 such sessions in eight minutes. It can ask about more channels than that. It stops when Twitch’s player says that you have Turbo. Twitch can see which channels your IP address asked about, also if you never open them.
- **Stream recording.** When you open a channel, Adgecko asks Twitch for its recording of the running stream. It shows the recording if the channel opens with an ad, or if the backup sessions don’t last for an ad break. It sends the channel name, the recording’s number and a fresh playback token, without cookies, account credentials or device IDs. The video comes from the address that Twitch gives.
- **Preview picture.** While a channel’s player starts, Adgecko shows Twitch’s own preview picture of that channel. The page loads it from `static-cdn.jtvnw.net`, the host of the pictures on Twitch’s stream cards. Turning off **Twitch: ads around the stream** stops this.
- [Adgecko’s Twitch code](../src/twitch-vendor-prelude.js) sets `twitchAdSolutions_updateCheck` to `false` in Twitch site data to disable vaft’s daily GitHub version check. The script ships with the extension.

</details>

### What it stores on this browser

**Twitch site data.** To start channels without waiting for an ad, Adgecko can save channel names, times and playlist addresses for up to **16 channels**. These can be channels that you only saw in a list. Other scripts running on the same Twitch site can read them.

A playlist is reusable for **eight minutes** after its last update. One that was prepared for a channel on your screen can stay for up to **13 minutes**. A timer removes expired entries while the page runs. If all Twitch tabs close, entries can stay on disk until the next player starts.

**To clear it**, close Twitch tabs. In Chrome **Settings** → **Privacy and security** → **Third-party cookies** → **See all site data and permissions**, search for `twitch.tv` and [delete its site data](https://support.google.com/chrome/answer/95647?hl=en). This can sign you out of Twitch.

### Local only

Select the gear in Adgecko’s toolbar popup to open **Settings**.

| Saved item | Your controls |
| --- | --- |
| Sites you allowed or changed, and websites whose windows you always allow from a site | Choose **Block again**, **Undo fix** or **Remove** under **Your sites**. |
| Downloaded lists | **Check now** looks for newer lists. **Go back to the built-in lists**, under **For troubleshooting**, clears downloaded copies and restores bundled rules. Automatic updates continue. |
| **YouTube start times** (off by default) | Adgecko can log how long up to 300 videos take to start, without titles or IDs. To clear the log, close YouTube tabs, turn recording off and click **Clear**. |

Removing Adgecko [clears its local Chrome settings](https://developer.chrome.com/docs/extensions/reference/api/storage#local), including the YouTube log. Twitch site data and copies made with **Copy as text** or **Download** are separate.

<details>
<summary>What exactly stays in the browser?</summary>

- **YouTube timing log** (`ytStartTimes`). Recording has its own switch. It covers visible YouTube watch pages and drops the oldest entries first. Each entry records the UTC minute, Adgecko version, first load or in-page navigation, wait in milliseconds, whether an ad or interruption notice appeared and whether playback timed out after 60 seconds. Waiting rooms, errors and starts paused for a click are skipped. The log excludes the video ID, URL, title, channel and account. If [a YouTube tab saves a new entry](../src/settings/flags.js) as you clear the log, older entries can reappear.
- **Toolbar.** For a tab whose icon differs from the usual one, Chrome keeps whether ads are blocked on the open page, and the type and time of the last blocked pop-up or copied command. The dot goes when you open the popup, and the report counts only until you leave the page. Restarting Chrome clears it. The look, the switch for the breathing icon, welcome card and pending **Fix this site** question are local preferences.
- **Blocked windows.** When Adgecko stops a window that a page opens on your click, it keeps the window’s address, up to 10 for each tab, so that the popup can show where it wanted to go. The addresses are in Chrome’s session storage, which is kept in memory. They go when you leave the page or close the tab, at most about 3 hours later if a tab ends without a word, and when Chrome closes. They are never sent. What the popup says about a website comes from the lists that Adgecko already has. **Open it** opens the address only when you click it. **Always allow** saves two names on your computer: the site you were on and the website it may open.
- **Twitch.** Recent and prepared playlists use `gk.twitch.warm` in Twitch’s `localStorage`. The player checks saved addresses against Twitch hosts under `ttvnw.net` and `live-video.net` before reuse. If storage is blocked, it can still prepare backups for the current stream. The script can preserve volume and quality in Twitch site data and record a reload time for the tab.
- **Empty replies.** On `cnn.com`, `discoveryplus.com` and `hbomax.com`, some blocked ad requests get an empty answer inside the page. This feature keeps no log.
- **Filter data.** Parsed lists normally use an extension database (IndexedDB, `adgecko-lists`). If it’s unavailable, Adgecko can use `chrome.storage.local`. It doesn’t use Chrome’s sync storage.
- **Firefox only.** The [Firefox pop-up blocker](firefox.md#11-pop-ups) briefly holds the type of click or key press and clicked link hostnames in memory. It excludes typed text and which key you pressed.

</details>

### Host permissions

Adgecko downloads the nine public lists below. It also gets [Adgecko's own list](../filters/adgecko.txt) and [its exceptions](../filters/adgecko-exceptions.txt) from GitHub.

<details>
<summary>List servers, backup sources and update schedule</summary>

| Server | Lists |
| --- | --- |
| `easylist.to` | EasyList and EasyPrivacy |
| `pgl.yoyo.org` | Yoyo ad server list |
| `malware-filter.gitlab.io` | URLhaus hosts |
| `ublockorigin.github.io` | uBlock Origin Badware and backup copies of EasyList and EasyPrivacy |
| `easylist-downloads.adblockplus.org`, `secure.fanboy.co.nz` | Backup copies of EasyList and EasyPrivacy |
| `raw.githubusercontent.com` | HaGeZi Pro mini, HaGeZi Fake, Dandelion Sprout’s Anti-Malware List, Adgecko’s own list and its exceptions, and the backup copy of AdGuard Base (AdGuard’s own repository) |
| `filters.adtidy.org` | AdGuard Base |

[Chrome ignores the path](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) in host permissions. The [manifest](../manifest.json) names eight hosts in nine patterns. The [downloader](../src/general/update.js) chooses specific files, including `adgecko.txt` and `adgecko-exceptions.txt` in `raw.githubusercontent.com/gecko-of-shadow/adgecko/main/filters/`. It uses HTTPS, rejects redirects and may send the last version identifier or modification date back to the server.

Every three hours Adgecko checks what’s due. Full automatic checks are at least 12 hours apart after success. Each list has its own expiry, normally 24 hours. Adgecko’s own list and its exceptions can refresh between checks once a copy is at least 2½ hours old. A failed refresh, or one that leaves a list without any copy, schedules one retry after 31 minutes. A missing list is then due at every three-hour check. A first download that was cut off starts again, up to three times. Bundled or previously accepted rules remain available.

The separate [signed threat feed](feed-setup.md) has no server configured and sends no requests.

</details>

The [Twitch tests for 0.3.32](../CHANGELOG.md) used real ads on live channels. Most ran in a test browser that wasn’t signed in, and five channel starts in a signed-in Chrome.
