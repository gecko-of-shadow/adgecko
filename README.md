<div align="center">

# 🦎 Adgecko

<img src="icons/icon128-working.png" width="128" height="128" alt="Adgecko icon: a neon purple gecko head on a dark rounded square, its tongue snapping a cluster of pixel squares (an ad)">

**A Chrome extension (Manifest V3), with a Firefox build since 0.3.22, that blocks ads on Twitch, YouTube, Kick and other websites, blocks known malware sites, and stops pages from copying shell commands into your clipboard.**<br>
Current version: 0.3.30. It runs inside Chrome (version 137 or newer): no separate program, no account.<br>
Get it: download `adgecko-0.3.30.zip` from the newest release, [Adgecko 0.3.30](https://github.com/gecko-of-shadow/adgecko/releases/tag/v0.3.30). Then load it into Chrome (see [Install](#install)).<br>
Firefox (148 or newer): `adgecko-firefox-<version>.xpi` from a release that has it (see [Install in Firefox](#install-in-firefox)).

[Features](#features) · [Install](#install) · [How to use](#how-to-use) · [Privacy and permissions](#privacy-and-permissions) · [Troubleshooting](#troubleshooting) · [Development](#development) · [License](#license-and-brand)

</div>

## Features

- ✅ Blocks video ads on Twitch, YouTube and Kick (see the limits below).
- ✅ Blocks ads on other websites with public ad lists, and hides the empty boxes that the ads leave behind. Since 0.3.17 the list filters for one address on a site (not only for a whole domain) block too, and so do the lists' exceptions that keep sites working: about 16,000 more rules from EasyList, uBlock Origin and AdGuard, in the package. Since 0.3.20 a short list of Adgecko's own exceptions keeps a site's own files loading where a hosts list blocked them (found by a check of popular sites). [Details](docs/how-it-works.md#other-websites)
- ✅ Blocks the ad pages that pop-unders and forced redirects open (common on adult, streaming and download sites), when the ad lists name the ad host. Since 0.3.30 it also blocks the backup host of the ClickAdu ad network and hides its banner boxes on every site, which stops its banners, in-video ads and pop-unders. The tab can still open, but it shows Chrome's "blocked by an extension" page in place of the ad. In Firefox the empty tab is closed (since 0.3.28). [Details](docs/how-it-works.md#other-websites)
- ✅ Blocks sites that public malware lists name as known-bad, on every page, without blocking the servers of Twitch, YouTube and Kick themselves. Since 0.3.21 also about 10,000 scam shops, fake streaming sites and subscription traps (HaGeZi Fake). [Details](docs/threat-tier.md)
- ✅ Stops pages from putting a shell command into your clipboard (the "paste this into Run to verify you" trick).
- ✅ Takes away "turn off your ad blocker" walls: it hides the wall, gives the page its scrolling back and clears a blur (since 0.3.14). It leaves walls for subscribers alone.
- ✅ Pop-up guard (on by default since 0.3.15): blocks pop-ups opened without a click. When it blocks one, a magenta dot shows on the Adgecko icon of that tab. Click the icon: the window says that a pop-up was blocked, and **Allow pop-ups on this site** lets pop-ups open on that site (click the link or button on the page again). **Block pop-ups again** takes that back. UNVERIFIED in Chrome as an installed build.
- ✅ Never blocks a fixed set of payment, sign-in, captcha and code-library hosts, so a wrong line in a public list cannot break a checkout or a login. [Details](docs/how-it-works.md#other-websites)

### Limits

- ❌ Phishing pages are blocked only when a public list names them. Chrome's Safe Browsing stays your main phishing protection.
- ❌ Subscriber walls stay ("subscribe to read", "you have reached your limit"). Adgecko does not unlock paid content. A "turn off your ad blocker" message that is part of the article text, and not a box over the page, also stays.
- ❌ Ads that are part of the video itself still play (for example, a sponsor read).
- ❌ In Chrome a pop-under tab is not closed for you, and a pop-under that goes to an ad host that no list names still opens. The pop-up guard stops some of these before the tab opens (not a pop-under that a click on a link or a button opens, and not one that a page script opens with a made link or a form). The Firefox build closes pop-up tabs since 0.3.28 (see [Install in Firefox](#install-in-firefox)); there too, a click on a button or a link may open one window, also to an ad site that the lists do not block whole.
- ❌ On Twitch, an ad break can still pause the stream for a few seconds near its start, and the picture can drop to lower quality for a moment. Then the live stream plays on (since 0.3.16; since 0.3.18 with fewer pauses: none in 3 real ad breaks on 2026-12-08, not signed in, where 0.3.16 paused 4 to 6 seconds). After such a break the stream plays a little faster (1.1x), for 2 minutes at most (about half a minute in two real breaks), until it is as close to live as before the break (since 0.3.24). When you open a channel while its ad break is running, or a break starts in about the first 20 seconds (about the first five minutes on a channel that starts every stream with an ad), the picture stops on the last frame, with a loading circle, until the ad break ends, and a notice in the player says why. No ad plays. See Known limits of 0.3.16, 0.3.18 and 0.3.19 in the [Changelog](CHANGELOG.md).
- ❌ On Kick, some ads still play. Adgecko skips an ad only when it can do that safely.
- ⏳ YouTube Music and YouTube Kids: since 0.3.13 the uBlock Origin YouTube scripts also run on `music.youtube.com` and `www.youtubekids.com` and remove the ads from the player data. UNVERIFIED in Chrome. YouTube Studio and YouTube TV are not covered.
- ⏳ On YouTube, a video can show a loading spinner for 4 to 12 seconds before it plays. YouTube sets this wait when the ad is removed. [Details](docs/youtube-slow-start.md)
- ⏳ YouTube videos embedded in other websites: since 0.3.12 the uBlock Origin YouTube scripts also run in these players (`/embed/` frames of `www.youtube.com` and `www.youtube-nocookie.com`). No switch turns them off there, the same as on YouTube itself. UNVERIFIED in Chrome: an ad in an embedded player with the installed build.

## Install

Adgecko is not on the Chrome Web Store. You load it into Chrome yourself:

1. Get the files and unzip them. Pick one:
   - **Release zip:** `adgecko-<version>.zip` from the [latest release](https://github.com/gecko-of-shadow/adgecko/releases/latest) ([all releases](https://github.com/gecko-of-shadow/adgecko/releases)).
   - **Newest code:** the green **Code** button on this page, then **Download ZIP**. This can be newer than the last release; Chrome shows the version from `manifest.json`.
2. In Chrome, open `chrome://extensions`. If an older copy is loaded, remove it first.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder (the one with `manifest.json` directly inside it). Keep the folder where it is: Chrome runs the extension from it.
5. Optional: click the puzzle-piece icon next to the address bar, then the pin next to **Adgecko**.

Removing the extension, or loading a copy from a different folder, forgets your allowed sites.

### Install in Firefox

Since 0.3.22 there is a Firefox build, signed by Mozilla but not listed on Mozilla's add-on site. It has the same blocking, plus script control in the address bar (off by default; NoScript-style, with an import of a NoScript backup or a list of sites that shows what it imported and can be undone). In its balanced mode a site also runs the scripts of its owner's other domains; since 0.3.27 that list has 31 groups that Adgecko collected itself for popular sites ([how](docs/same-owner-pairs-2026-12.md)). Since 0.3.29 a choice for one site wins over a choice for everywhere, so **Allow** works on a host you blocked everywhere; a public suffix such as `github.io` or `co.uk` is never taken as one site (an import skips it and says why); and in strict mode a page's `<noscript>` content shows only where the add-on really stopped the page's scripts. Details: [docs/firefox.md](docs/firefox.md).

Since 0.3.28 the Firefox build also closes pop-up tabs, which Chrome does not let an extension do in the same way: the empty tab of an ad page that the lists block; a tab that a page opens to another site after a click on plain page content, whatever the page used to open it; and a tab to an ad site after a click on a button. A link that you click, a tab on the same site, and sign-in, payment and share windows open as before. The magenta dot and **Allow pop-ups on this site** work for it as for the pop-up guard. Checked in Firefox 162 on test pages with real clicks; UNVERIFIED on real pop-up sites.

1. Download `adgecko-firefox-<version>.xpi` from the [latest release](https://github.com/gecko-of-shadow/adgecko/releases/latest). The file appears once Mozilla has signed that version; a release without it is not signed for Firefox yet.
2. Drag the file into a Firefox window, or open `about:addons`, click the gear, then **Install Add-on From File**. Confirm **Add**.
3. Firefox updates the add-on by itself from later releases.

Use 0.3.25 or later. The Firefox builds of 0.3.22 and 0.3.24 could stop Firefox for many seconds after install when many tabs were open (fixed in 0.3.25, see the [changelog](CHANGELOG.md)).

The signed install works (0.3.22 on the owner's PC). UNVERIFIED: the automatic update from one signed version to the next.

## How to use

It works as soon as it is installed. Click the gecko in the toolbar to open the popup.

- **Status line:** **✅ Protected**, **Allowed – not blocking here**, or **Protected – some filters off here (Fix this site)**. On YouTube and Twitch, an allowed site shows **Allowed – built-in YouTube ad blocking still runs** (or Twitch). With the ad lists off, it shows **Ad lists off – turned off in settings**.
- **Something broke?** Click **Fix this site**. It turns off the hidden ad boxes and the page guards for this site only. A line in the popup says what is off on the page and what is still on, for example the ad lists. Frames from addresses outside the tested site (frames under it follow the page) keep their own filters, and the line says so. Click **Reload page**, then answer **Did that fix it?** **Yes** keeps the fix (**Undo fix** removes it). **No** turns the filters back on and offers **Test with the ad lists off**.
- **Test with the ad lists off** is the second test. It allows this site (the same as **Allow this site**) and asks **Did that fix it?** again. The popup says what stays on, for example malware blocking and the clipboard guard, and that frames from addresses outside the tested site (frames under it follow the page) keep their own filters. **Yes** keeps the allow. **No** blocks again and tells you that these filters are likely not the cause. To rule out Adgecko fully, turn it off in `chrome://extensions` and reload the page. A test that you do not answer ends after 24 hours: Adgecko blocks the site again. Until then the popup shows **Allowed – not blocking here** with **Block again**.
- **Still broken?** Click **Allow this site**. The ad lists stop blocking what this site loads, ad boxes are no longer hidden, and the pop-up guard and the wall remover are off on this site. The clipboard guard stays on, known malware sites stay blocked, and the built-in Twitch and YouTube ad blocking keeps running. **Block again** undoes it. An allow counts for the whole site address and stays until you undo it. [Details](docs/allow-a-page.md)
- **Chrome says "This page has been blocked by an extension"** for a site you trust? Click the gecko, then **Chrome says the page is blocked? Allow its domain**. It opens the **Allow this domain** box on the settings page. [Details](docs/allow-a-page.md#a-page-chrome-says-is-blocked)
- **Show more** has the list status and the version. The gear opens the settings page: every switch, the per-site list, the list update button and the popup look (Automatic, Purple or High contrast).
- The popup never reloads a page by itself. Use **Reload page**.

**Toolbar icon:**

<img src="icons/icon48-working.png" width="48" height="48" alt="Toolbar icon while ordinary-site blocking is on: purple gecko, the pixel ad at its tongue lit up bright"> &nbsp; <img src="icons/icon48-off.png" width="48" height="48" alt="Toolbar icon while ordinary-site blocking is off: the same gecko in grey, pixel ad not lit">

- Purple, with the pixel "ad" lit: blocking on ordinary sites is on.
- Grey: blocking on ordinary sites is off. If only the list blocking switch is off, the Twitch, YouTube and Kick filters keep running.
- The master switch on the settings page stops every switchable feature. It also stops the YouTube network rules. The vendored Twitch stream swap, the uBlock Origin YouTube scripts (on YouTube and in embedded YouTube players) and the two YouTube hide sheets keep running until you turn the extension off in `chrome://extensions`.
- A small magenta dot: a page guard blocked something on that tab, for example a pop-up. Hold the mouse over the icon to read what, or open the popup. For a blocked pop-up the popup offers **Allow pop-ups on this site**. The dot then goes away.

How the art was chosen: [docs/design](docs/design/README.md).

## Privacy and permissions

- No tracking, no account and no analytics. Settings stay in Chrome's storage in this browser.
- Every 3 hours it checks nine public filter lists over HTTPS without cookies (a real download at most every 12 hours). It also checks Adgecko's own list, [`filters/adgecko.txt`](filters/adgecko.txt) of this repository, every 3 hours: a short list of hosts that this project blocks itself, so a new block reaches you without a new version. A fresh install downloads the lists at once, and **Update lists** on the settings page downloads them when you click it. Since 0.3.29 the downloaded lists are kept in a database of the extension in this browser, not in Chrome's small settings storage.
- The sites it contacts are `easylist.to`, `pgl.yoyo.org`, `malware-filter.gitlab.io`, `ublockorigin.github.io`, `easylist-downloads.adblockplus.org` and `secure.fanboy.co.nz` (EasyList mirrors, only if the first try fails), `raw.githubusercontent.com` (HaGeZi and Dandelion Sprout lists, and Adgecko's own list) and `filters.adtidy.org`. Those sites see the list address and your IP address, not the page you visit.
- The clipboard guard checks text inside your browser only. Nothing is sent anywhere.
- **YouTube start times** on the settings page is off by default. When you turn it on, it keeps a log of how long each YouTube video took to start (time to the minute, version, wait, ad, popup, timeout; no video, address or account) in this browser only. [Details](docs/permissions-and-privacy.md#local-only)
- Only one list comes from Curben's malware-filter project: curbengh's urlhaus-filter (abuse.ch URLhaus malware hosts, CC0). His phishing list and every OpenPhish source are not used. [Details](docs/threat-tier.md#where-the-hosts-come-from)
- On Twitch, it asks Twitch for ad-free copies of the stream, and while you watch a stream it keeps up to 20 spare copies ready for the next ad break. Those requests go to Twitch. With Twitch Turbo or a channel subscription (Twitch's own player says no ads) it keeps no spare copies (since 0.3.29).
- **Permissions:** the API permissions `storage`, `declarativeNetRequest` and `alarms`, and host permissions for the list sites above only (to download the lists). The content scripts also run on all http and https websites (hide rules and page guards), so Chrome shows "Read and change all your data on all websites". Page content stays in your browser. [Site access](docs/permissions-and-privacy.md#site-access)

Full details: [docs/permissions-and-privacy.md](docs/permissions-and-privacy.md)

## Troubleshooting

- **"Allow this site" is grey?** The popup says why:
  - *Off – turned off in settings.* The master switch on the settings page is off (see "Toolbar icon" above for what keeps running).
  - *Open a normal http(s) page to allow it. Already on one? Reload it.* Chrome's own pages cannot be allowed. A normal page that was open before you installed or reloaded the extension must be reloaded.
  - *Malware blocking only – ad scripts don't run on this site.* Shown on YouTube Studio, YouTube TV and youtube-nocookie pages.
- **A copy button does not copy a command?** The clipboard guard stops pages from writing commands such as `powershell ...` or `curl ... | sh`. Select the text and press Ctrl+C (Cmd+C on a Mac) yourself. Documentation sites such as GitHub are trusted. Or use **Fix this site** (on an allowed site, click **Block again** first, because Allow leaves the clipboard guard on).
- **A copy lost its formatting?** Since 0.3.6, the clipboard guard copies plain text only on ordinary sites, because it writes the exact text that it checked. Trusted documentation sites keep the formatting. For formatted copies on a site, use **Fix this site**, or turn off the clipboard guard on the settings page.
- **A box that you need is gone, or a page still shows a "turn off your ad blocker" wall?** The wall remover hides a box over the page only when its short text names an ad blocker and asks you to switch it off. To turn it off: settings page, **Remove "turn off your ad blocker" walls** (for all sites, or for one site in the per-site list), or click **Allow this site**. The box comes back at once.
- **Blocked things still missing after you allow a site?** Reload the page.
- **Loading a new copy?** Remove the old one first, then allow your sites again.

## Development

- There is no build step. From a git clone, load the repository root (the folder with `manifest.json`) with **Load unpacked**. `docs/`, `test/` and `scripts/` are not part of the running extension.
- The version is the `version` field in `manifest.json`. `scripts/pack-zip.sh` writes `adgecko-<version>.zip`, with `manifest.json`, `src/` and `icons/` at its root.
- Releases come from GitHub Actions (**Actions** -> **release** -> **Run workflow**, on `main`). The release notes are the matching `CHANGELOG.md` section.
- To update the vendored Twitch script and the uBlock Origin YouTube filters, see [docs/UPDATING-DEPENDENCIES.md](docs/UPDATING-DEPENDENCIES.md).
- The code is described in the [codebase map](.planning/codebase/README.md). Coding agents start at [CLAUDE.md](CLAUDE.md).

Tests and checks (need [Deno](https://deno.com/), Python 3, Bash and ripgrep):

```bash
deno test --no-lock --allow-read --allow-run --allow-env test/
bash scripts/release-gate.sh
bash scripts/pack-zip.sh
```

## License and brand

- The code is open source under the GNU General Public License version 3 ([LICENSE](LICENSE)). Copyright (C) 2026 gecko-of-shadow.
- Parts made by others keep their own licences: TwitchAdSolutions (MIT), uBlock Origin and uAssets (GPLv3), the EasyList authors' lists, and the other filter lists, including the one Curben list used (curbengh's urlhaus-filter: URLhaus data, CC0). Details: [docs/credits.md](docs/credits.md) and [src/rules/LICENSES.md](src/rules/LICENSES.md).
- **Brand:** the name "Adgecko" and the gecko icon are gecko-of-shadow's brand. They are not covered by the code licence: if you share a changed copy, give it your own name and icon. This is not a trademark claim beyond that.

## Links

- **Docs:** [How it works](docs/how-it-works.md) · [Allow a site](docs/allow-a-page.md) · [Permissions and privacy](docs/permissions-and-privacy.md) · [Threat tier](docs/threat-tier.md) · [Signed threat feed setup](docs/feed-setup.md) · [Updating dependencies](docs/UPDATING-DEPENDENCIES.md)
- **Project:** [Changelog](CHANGELOG.md) · [To do](TODO.md) · [Handoff](HANDOFF.md) · [Codebase map](.planning/codebase/README.md) · [Releases](https://github.com/gecko-of-shadow/adgecko/releases)
