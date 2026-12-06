# How it works

[← Back to the README](../README.md)

This page has the technical detail for each site, and for the popup. The short version is in the [README](../README.md).

## Twitch

Covers `twitch.tv` and subdomains.

- **Live streams.** Live playlists are handled by [TwitchAdSolutions video-swap-new](https://github.com/pixeltris/TwitchAdSolutions) v1.55, copied unmodified into `src/vendor/video-swap-new.user.js`.
- **Ad breaks.** When a playlist contains the `stitched-ad` marker, the script requests backup playlists (player types `autoplay`, `picture-by-picture`, and `embed`) and prefers one without that marker. The last backup is still used if it has the marker. The player reloads back once the main playlist no longer has it. That backup ladder can be a lower resolution.
- **Browse pages.** Browse-page ad slots are hidden separately by `src/twitch-directory-ads.js` (the browse banner, elements labeled Advertisement, and the card around an ad-feedback button).
- **Every Twitch page.** The same Twitch script is injected on every Twitch page, including VODs and clips: it rewrites `PlaybackAccessToken` `playerType` to `popout`, and it reports the page as visible.
- **Ad host.** The general network rules block Twitch's ad host `ads.twitch.tv` and its subdomains. They block no other Twitch host. UNVERIFIED in Chrome: the player with this host blocked.

The extra requests this sends to Twitch are listed under [What it transmits](permissions-and-privacy.md#what-it-transmits).

## YouTube

Covers `youtube.com`, `www.youtube.com`, and `m.youtube.com`, top frame only.

- **Player ads.** uBlock Origin’s YouTube scriptlets (`src/vendor/ubo-youtube.js` and the isolated script) and `src/vendor/ubo-youtube.css`, from uBlock Origin 1.75.0, prune ads in player responses. While that layer is present, `src/youtube.js` does not strip player fields itself and does not watch the whole page for changes. After each navigation it removes some leftover ad nodes, but it does not show the “Blocking ads” chip for them. It does not hide the older toast itself; since 0.3.7 it hides the newer popup form (see the next item).
- **Feed and toasts.** `src/youtube-ads.css` always hides sponsored feed cards and the “Experiencing interruptions?” toast. The toast is hidden in place. Saved and clipboard toasts stay. Since 0.3.7, `src/youtube.js` also hides YouTube's newer form of that message (a `snackbar-container` element). That form has the same markup as “Link copied to clipboard”, so the script reads the text; it works only when YouTube is in English. For this it watches the `snackbar-container` element and the direct children of `ytd-app`, also when the uBlock Origin layer is present.
- **Sponsors in the video.** Nothing in these files edits the video file, so a sponsorship that is part of the video still plays.
- **Other YouTube sites.** The YouTube ad scripts and hide sheets do not run on YouTube Music, YouTube Studio, YouTube TV, `youtube-nocookie.com` or YouTube Kids. These hosts get only `src/settings/flags.js`, which tells the popup the page origin (see [How the popup finds the page](#how-the-popup-finds-the-page)).
- **Embedded players.** A YouTube player that another website embeds (an `/embed/` frame of `www.youtube.com` or `youtube-nocookie.com`) is a child frame. The YouTube ad scripts run in the top frame only, so they do not run in that player. Only the network block rules apply there.

## Spotify

Covers the web player `open.spotify.com`, top frame only. Not the desktop app, the phone app or another device that the web player controls.

- **Audio ads.** `src/vendor/ubo-spotify.js` holds uBlock Origin's scriptlets for this site, from uBlock Origin 1.75.0 and the uAssets filters. Spotify sends audio ads from its own hosts in the same replies as the music, so a network rule cannot block them. The script edits the player's replies in the page: each ad gets a silent clip of a fraction of a second, and the player moves on. UNVERIFIED on a signed-in Spotify page.
- **Switch.** **Spotify: skip audio ads in the web player (uBlock Origin scriptlets)** in Settings, on by default. **Allow this site** on `open.spotify.com` also turns it off. Off takes effect at the next ad; the page needs no reload (UNVERIFIED in Chrome; proven only in the test with made-up replies). Off does not remove the script: Chrome injects it from the manifest on every Spotify page, so DevTools always lists it, and its hooks then pass every call through. In the first milliseconds of a page the switch value is not known yet; a fetched reply that arrives then waits for it, so a page with the switch off is never edited (checked in Chrome for Testing 155 without sign-in). If the value has not arrived after 250 ms, the script acts as on, the default.
- **Known limit.** uBlock Origin users report that playback sometimes stops or skips a song at an ad slot. If that happens, reload the page, or turn the switch off.
- **Banners and trackers.** The ad lists hide the banner boxes and block the ad trackers, as on other sites.

## Kick

Covers `kick.com` and subdomains.

- An in-player ad is skipped only when the IVS player can seek back to the stream without a long rewind, at most twice in 60 seconds. Otherwise the ad plays.
- The live video is left visible, audible, and at normal speed.
- A post-roll ad cover is hidden and its clip paused, but only when nothing in it could be the live player: a video with a stream source (`blob:` or a stream object), an endless length, or a source or length not known yet keeps the cover visible. Some ad chrome and page banners are hidden too.

## Other websites

Covers other http and https sites. The README and the popup call these "ordinary sites".

- `declarativeNetRequest` blocks domains from the packed lists, and `src/cosmetic.js` hides leftover ad boxes.
- The packed snapshot in `src/rules/meta.json` is 195,069 whole-domain and 18,422 scoped entries in 2,851 list rules (lists downloaded 2026-11-14 22:00 UTC). The merged `general-network.json` has 2,856 rules. `src/rules/meta.json` always has the current totals (`domains_total`, `scoped_entries_total`, `dnr_rules_total` and `general_network_rules_total`); `test/docs-claims.test.js` checks that the numbers here agree with it.
- A site is blocked from opening (Chrome shows "blocked by an extension") only when a list says so with an explicit `$document` filter or a plain `$all` filter, or when it is a known malware host (the threat tier). A whole-domain entry blocks the site's pieces inside other pages, not opening it. Filters that name only types to skip (`$~script`) never block opening the site. Twitch, YouTube, Kick and their player hosts, and a few affiliate redirectors people click on purpose, are never blocked from opening by the lists. To open such a page anyway: settings page -> **Allow this domain** ([Allow a site](allow-a-page.md#a-page-chrome-says-is-blocked)).
- Twitch, YouTube (including `youtu.be`, nocookie, Kids, and the video CDNs), and Kick are excluded from this general pass. One exception: the Twitch ad host `ads.twitch.tv` is blocked (see [Twitch](#twitch)).
- Ordinary-site blocking starts **on**.
- Hide rules: the generic rules (the ones for every site) apply in the top frame. Child frames get a shorter set of simple `#id` / `.class` selectors of at most 10 characters, the leading `#` or `.` included (so a name of at most 9 characters), enough for leftover boxes like `#AdContent` and `.ad-slot`. A child frame uses this set only when it knows the top site, the top site is not a stream site, and hiding is on for the top site (no Allow, no per-site switch-off, no `$generichide`). A site's own rules apply in every frame of that site. The full generic sheet in every frame doubled the renderer CPU on a page with 40 frames; this compact sheet added about 40 ms of load time and 250 ms of renderer CPU on that page, and it hides the leftover boxes. These numbers come from Chrome for Testing 155; UNVERIFIED on the owner's PC.
- List exceptions (`@@`): an exception for a whole host (`@@||host^`) removes that host's block. Since 0.3.8, after the lists are downloaded, an exception for a subdomain of a blocked host (`@@||sub.example.net^` under `||example.net^`) and an exception that names only resource types (`@@||host^$xmlhttprequest`) also become allow rules. They have the same priority as the list blocks (priority 1), so they lift a list block or the built-in tracker rule for that host; a `$important` block on that host, a parent or a subdomain (scoped ones too) and an exception that `$badfilter` withdraws make no allow rule; the malware blocks, the stream-site rules and your own settings still win. With the packed lists alone (before the first download, or after **Revert lists**) the subdomain exceptions get their allow rules too; the type-only ones start with the first list download. On that packed-only path a scoped `$important` block or a withdrawn exception is not checked yet. UNVERIFIED in Chrome.

How the lists are downloaded and refreshed: [What it transmits](permissions-and-privacy.md#what-it-transmits). To turn blocking off for one site: [Allow a site](allow-a-page.md).

## Page guards

On ordinary sites (never Twitch, YouTube or Kick) two small scripts run in the page itself, in every frame including blank and `srcdoc` frames:

- **Clipboard guard (on by default).** Checks `navigator.clipboard.writeText` and `.write`, `document.execCommand("copy"/"cut")`, the browser's own copy of the selection, and the text a copy handler sets. A command that looks like the "paste this into Run / PowerShell / a terminal" trick is not written unless you copied exactly that text yourself (Ctrl/Cmd+C or the context menu on your selection) or the site is a known documentation host. A copy button on the page does not count. A short notice explains it. Since 0.3.6, a copy on an ordinary site writes plain text only (the exact text that the guard checked), and Ctrl/Cmd+C counts only for visible text that you selected yourself. Trusted documentation sites keep formatted copies.
- **Pop-up guard (off by default).** Blocks `window.open` without a click, a second window per click, and pop-unders from clicks on plain page content, unless the target is the same site (same registrable domain) or a known sign-in or share page. A key press in a focused control (for example Enter in a search box) starts a new gesture of its own. Limits: the guard checks only `window.open`. A new window from a link with `target="_blank"` (also a script `.click()` on such a link) or from a form with `target="_blank"` is not checked. Each frame judges its own clicks, so a `window.open` in a same-site child frame after a click in the parent is not checked as a pop-under, and a new blank frame has the guard off until its switch arrives.

Both get their on/off switch from the extension over a private channel the page cannot read or forge, and both keep working if the page replaces built-in functions after it loads.

## Fake replies

On by default (owner decision 27). It is not a page guard: **Fix this site** does not turn it off (owner decision 28).

Some pages repeat a request without end when the request fails. On a cnn.com article, the page asked for a blocked brightline address thousands of times in 15 s. The count changes from run to run: about 12,000 in the prototype run, 24,919 in the run of 2026-11-28 (see below). That costs CPU time.

- `src/guards/fake-replies.js` runs in the page (`"world": "MAIN"`), in the same manifest entry as the page guards, and gets its switch the same way. On a page of the reply table, it answers a page `XMLHttpRequest` or `fetch` call to a listed ad host in the page: status 200, an empty body. The call does not go to the network. The page code thinks that the request worked and stops the retries. UNVERIFIED in Chrome on the owner's PC (measured in Chrome for Testing 155 headless only).
- The reply table (stage A1) has 3 page domains, `cnn.com`, `discoveryplus.com` and `hbomax.com`, with their subdomains. It has 3 request hosts: `cdn-media.brightline.tv`, `events.brightline.tv` and `services.brightline.tv`, with their subdomains. They come from the AdGuard Base lines `cnn.com##+js(no-xhr-if, brightline.tv)` and `discoveryplus.com,hbomax.com##+js(no-xhr-if, brightline.tv)`. `scripts/build-fake-replies.mjs` writes the table into the script from `scripts/fake-reply-sources.json`.
- Every request host is already blocked by the packed lists (a whole-host block). Thus a fake reply never adds a block. Bare `brightline.tv` is not blocked for `xmlhttprequest`, so it is not in the table.
- On every other site the script stops at once. It changes nothing there.
- The switch is **Answer some blocked ad requests in the page** on the settings page. **Allow this site** turns it off for that site. A request host that is on your **Allow this domain** list gets no fake reply. It is off when **Block ads and trackers (filter lists)** is off. It is not part of **Fix this site** (owner decision 28).
- The script counts nothing, stores nothing and sends nothing.
- The idea comes from the uBlock Origin scriptlets `no-xhr-if` and `no-fetch-if`. No code is copied.

Limits:

- **Only page `XMLHttpRequest` and `fetch`.** The script does not answer script tags, images, media, frames, beacons or requests from workers. The network block handles them as before. A synchronous `XMLHttpRequest` is not answered either. A faked `XMLHttpRequest` sends no events on `xhr.upload`. An address whose host ends with a dot is not answered.
- **Not in a frame under YouTube or Kick.** The packed rules allow every request below a YouTube or Kick frame. Thus `src/settings/flags.js` keeps the switch off in a frame under a stream site, and also in a frame whose ancestor it cannot read. UNVERIFIED in Chrome (checked with the test matcher of the packed rules only).
- **Only after the switch arrives.** The switch starts off in each frame. A request that starts before the switch arrives goes to the network, and the network block stops it. In Chrome for Testing 155 (headless, a local test server), a call in the first inline script of the page was blocked, and the same call 0.8 s later got the fake reply.
- **A page can see the wrapper.** A page can compare `fetch` with a native function, or get an unwrapped `fetch` from a new frame before the script runs there. Then the request goes to the network, and the network block stops it.
- **Errors in ad code.** The ad code gets an empty reply and can throw an error. A block also makes ad code fail.
- **Not a security feature.** No threat host is in the table. A fake reply never replaces a block.
- **Not refreshed.** The list refresh does not change the table. Only a release can change it. If a refreshed list adds an exception for a table host, the fake reply still applies until the next release; **Allow this site** turns it off.
- **After you switch off or remove Adgecko.** Reload the open pages of the table sites. Until then the fake replies stay in those pages.

Measured in Chrome for Testing 155 (headless, a local test server that answers every host): with the switch on, the listed `fetch` and `XMLHttpRequest` calls got status 200 and an empty body, and the server got no request for the listed hosts; the `load` handler ran once. With the switch off, the same calls were blocked. After **Allow this site**, the calls reached the server. On a page that is not in the table, nothing changed. Live cnn.com article, Chrome for Testing 155 headless, `scripts/chrome-live.mjs` on 2026-12-01 (UTC 2026-12-02): with the switch on (`B-cnn-fake`), 0 requests to the table hosts in 15 s (baseline without the extension: 3), a `fetch` and an `XMLHttpRequest` probe from the page got status 200 and an empty body, and the article text was the same as the baseline (13,609 characters); 1 error "Unexpected end of JSON input" came from the page code after a fake reply. The page made 118 requests in 15 s (129 without the extension); a build without the fake replies made 11,642 one hour before. With the switch off (`B-cnn-fake-off`), the page sent 19,320 blocked requests to `cdn-media.brightline.tv/config/v3/1018.json` in 15 s, and both probes were blocked. After **Allow this site** (`F-cnn-fake-allow`), 6 requests to the table hosts were answered by the server, and both probes reached the server. The count of the loop changes from run to run. UNVERIFIED on discoveryplus.com and hbomax.com (both need an account), and in Chrome on the owner's PC.

## The popup

The popup shows the site, one status line (**✅ Protected** or **Allowed – not blocking here**), a **Fix this site** button (turns off hide rules and the page guards for that site only, says what is off and what is still on for the page, and that frames from addresses outside the tested site (frames under it follow the page) keep their own filters, then asks whether that helped; **No** puts back exactly what it changed and, on an ordinary site with the ad lists on, offers **Test with the ad lists off**: an Allow of the page's own host with the same question, which says what stays on and which **No** takes back again), **Allow this site** / **Block again**, and a folded **Show more** with the list and feed status and the version. The gear opens the settings page, which has every other switch, the per-site list, list updates and the popup theme. A small magenta dot on the toolbar icon means a page guard blocked something on that tab; opening the popup says what and clears it.

### How the popup finds the page

This manifest does not include `tabs` or `activeTab`, so Chrome leaves `tab.url` unset on a normal page. The popup instead asks the page's top-frame content script (`src/cosmetic.js`) for its origin with `chrome.tabs.sendMessage`, and shows “Checking this page…” while it waits.

On Twitch, YouTube and Kick `src/settings/flags.js` answers instead. This includes YouTube Music, YouTube Studio, YouTube TV, YouTube Kids and `youtube-nocookie.com`. There, no ad script runs, so the popup shows “Malware blocking only – ad scripts don't run on this site” (or “Nothing runs on this site” when the malware lists are off), and **Allow this site** and **Fix this site** stay disabled. Pages with neither script (Chrome's own pages, pages opened before the extension loaded, and sites that are outside the **Site access** you gave the extension in `chrome://extensions`) give no answer, so the button stays disabled there with “Open a normal http(s) page to allow it. Already on one? Reload it.”
