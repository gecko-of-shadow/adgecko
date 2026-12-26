<h1 align="center"><img src="docs/guide/adgecko.webp" width="570" alt="Adgecko"></h1>

<p align="center">
  Block ads on Twitch, YouTube, Kick and other websites. No account needed.
</p>

<p align="center">
  <strong><a href="https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.36/adgecko-0.3.36.zip">Download for Chrome (.zip)</a></strong><br>
  Desktop Chrome 137 or newer · <a href="https://github.com/gecko-of-shadow/adgecko/releases/tag/v0.3.36">What’s new in 0.3.36</a>
</p>

<p align="center">
  <a href="#install">First install</a> · <a href="#update">Update</a> · <a href="#troubleshooting">Get help</a> · <a href="#install-in-firefox">Firefox</a> · <a href="docs/journal.md">Journal: what works, what doesn’t</a>
</p>

## Install

Adgecko isn’t in the Chrome Web Store. You install it from a folder on your computer.

1. **Unzip the download.** On Windows, right-click `adgecko-0.3.36.zip` and choose **Extract All**. Keep the extracted folder somewhere permanent, such as **Documents → Adgecko**.
2. **Open Chrome’s extensions page.** Type `chrome://extensions` in the address bar and press Enter.
3. **Turn on Developer mode** in the top right. Click **Load unpacked** in the top left.
4. **Select the folder** that contains `manifest.json`, `icons` and `src`. Keep this folder in place. Chrome reads it each time it starts.

**Check that it works.** Reload a regular website. Click the puzzle piece next to the address bar, then **Adgecko**. Look for the lit gecko, the site name and **Protected**. You can pin the gecko to keep it in the toolbar.

<details>
<summary>See the Adgecko menu in Chrome</summary>

<img src="docs/guide/popup.png" width="300" alt="Adgecko on a test site: a lit gecko, Protected, Fix this site, Allow this site and Show more">

</details>

## Update

**Leave Adgecko installed.** Update the files in the same folder to keep your settings and allowed sites.

<details>
<summary>Where’s my original folder?</summary>

At `chrome://extensions`, turn on **Developer mode**. On Adgecko’s card, click **Details**. Under **Source**, find **Loaded from**. That’s the folder to update.

</details>

1. [Download the Chrome ZIP](https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.36/adgecko-0.3.36.zip) and extract it into a separate folder.
2. Copy `manifest.json`, `icons` and `src` into the **original Adgecko folder**. Replace matching files.
3. Open `chrome://extensions` and turn on **Developer mode**. Click the circular **Reload** arrow on Adgecko’s card, next to the on/off switch.
4. Check that the card says **0.3.36**, then reload your open websites.

**Check now** in Adgecko’s settings only refreshes the filter lists. Use the steps above for a new version of the extension.

## How to use

Adgecko starts working when you install it. Click the gecko on a website to see your options.

- **Fix this site** helps when a button disappears or a page breaks. It can turn off pop-up and clipboard checks for that site. [Try it on a site you trust](docs/allow-a-page.md#fix-this-site-first).
- **Allow this site** lets a site show ads. Click **Block again** to undo it. Malware blocking and built-in Twitch and YouTube filters can still run. [See what changes](docs/allow-a-page.md#what-allowing-changes).
- **Did a click want to open an extra window?** The gecko glows for a few minutes, and the menu shows the website it wanted to open. **Open it** opens it once. **Always allow** lets this site open it from now on.
- **Show more** gives you the version and list status. The **gear** opens settings, including your sites and the look.

## Features

Adgecko blocks many ads and trackers, hides empty ad boxes and removes some “turn off your ad blocker” messages. It also blocks known bad sites, such as malware pages, and checks for suspicious commands that a page tries to copy to your clipboard.

### Limits

- **Twitch** may play the last 20 to 30 seconds again when an ad break comes soon after you open a channel. Some channels can still take about 34 seconds or longer to start when they open with an ad. [Which ones](docs/how-it-works.md#twitch)
- **YouTube** can [take a few seconds to start](docs/youtube-slow-start.md). Sponsor segments recorded into videos still play. On **Kick**, some ads can still get through.
- **Keep Chrome’s pop-up blocker and Safe Browsing on.** A pop-up can open before Adgecko is ready. The lists can miss new threats. Adgecko doesn’t unlock paid content.

[How blocking works on each site](docs/how-it-works.md)

## Troubleshooting

<details>
<summary>Chrome can’t find the manifest file</summary>

Choose the extracted folder where you can see `manifest.json`. If you see only another folder inside, open it. Use the [Chrome ZIP](https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.36/adgecko-0.3.36.zip). Skip **Source code** and files ending in `.sha256`.

</details>

<details>
<summary>A page is broken, blocked or missing a button</summary>

Save your work. On a site you trust, choose **Fix this site** → **Reload page**. Try the page again, then reopen Adgecko and answer **Did that fix it?** [See how to undo a fix](docs/allow-a-page.md#undo-it).

If Chrome blocked the whole page, [check the address and warning first](docs/allow-a-page.md#a-page-chrome-says-is-blocked). Allowing a domain also lifts the check for known bad sites.

</details>

<details>
<summary>The gecko is grey or “Allow this site” is missing</summary>

A grey gecko means that ads aren’t blocked on this page: you allowed the site, or ad blocking is off in the settings. Open Adgecko to see which, and to turn it back on.

On Chrome’s own pages there is nothing to allow. Open a regular website and reload it.

</details>

<details>
<summary>Copying text lost the formatting or a command didn’t copy</summary>

On most sites, Adgecko’s check of copied text keeps only plain text. If a page’s **Copy** button won’t copy a command, check what it does before using it. You can select trusted text and press **Ctrl+C** (**⌘C** on a Mac). This won’t restore the formatting.

</details>

<details>
<summary>A video or the whole browser window froze</summary>

If just the picture pauses during a Twitch ad, playback may resume on its own. If the whole window stops responding, switching to another window and back has helped in [some reports](https://github.com/gecko-of-shadow/adgecko/issues/83).

If you report a freeze, mention whether sound continued, whether the address bar responded and what got the window moving again. The cause is still unknown.

</details>

<details>
<summary>How do I switch everything off?</summary>

The main switch in Settings stops the YouTube network rules. Some Twitch and YouTube features keep running until you turn Adgecko off at `chrome://extensions` and reload the tab.

</details>

[Report a problem](https://github.com/gecko-of-shadow/adgecko/issues/new) with the browser version, what you clicked and what happened. Leave out private details.

## Privacy and permissions

**Why does Chrome say “Read and change all your data on all websites”?** Adgecko needs page access to hide ad boxes and check what pages try to copy. It processes pages in your browser. It doesn’t send your browsing history to its developers.

A fresh install downloads the lists at once. Adgecko checks nine public filter lists and [Adgecko's own list](filters/adgecko.txt) for updates automatically. A [short list of exceptions](filters/adgecko-exceptions.txt) repairs pages that a list breaks. Twitch can receive extra playback requests.

[See what gets saved, what goes online and how to limit access](docs/permissions-and-privacy.md)

## Install in Firefox

In Firefox 148 or newer, [download the Mozilla-signed add-on (.xpi)](https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.36/adgecko-firefox-0.3.36.xpi) and confirm **Add**. If Firefox saves the file, open `about:addons`, click the gear and choose **Install Add-on From File**.

Firefox can install future signed updates automatically. [Firefox features and update details](docs/firefox.md)

---

<details>
<summary>For developers</summary>

## Development

Load the repository root in Chrome with **Load unpacked**. There’s no build step. The release ZIP contains `manifest.json`, `src/` and `icons/`.

Use [Deno](https://deno.com/), Python 3, Bash and ripgrep for the checks. Packaging also needs Info-ZIP.

```bash
deno test --no-lock --allow-read --allow-run --allow-env test/
bash scripts/release-gate.sh
python3 -I scripts/privacy-check.py
bash scripts/pack-zip.sh
```

GitHub Actions takes the version from `manifest.json` and the release notes from the [changelog](CHANGELOG.md). See the [codebase map](.planning/codebase/README.md), [dependencies](docs/UPDATING-DEPENDENCIES.md), [threat blocking](docs/threat-tier.md) and [feed setup](docs/feed-setup.md).

</details>

<details>
<summary>License, credits and brand</summary>

## License and brand

- The code is open source under the GNU General Public License version 3 ([LICENSE](LICENSE)). Copyright (C) 2026 gecko-of-shadow.
- Third-party code and lists keep their own licences, including the one Curben list used (curbengh's urlhaus-filter: URLhaus data, CC0). See [credits](docs/credits.md) and [filter licences](src/rules/LICENSES.md).
- "Adgecko" and the gecko icon are gecko-of-shadow's brand. They are not covered by the code licence. Use your own name and icon if you share a modified copy.

</details>

## Links

[Releases](https://github.com/gecko-of-shadow/adgecko/releases) · [Changelog](CHANGELOG.md) · [Known issues](https://github.com/gecko-of-shadow/adgecko/issues) · [To do](TODO.md) · [Handoff](HANDOFF.md)
