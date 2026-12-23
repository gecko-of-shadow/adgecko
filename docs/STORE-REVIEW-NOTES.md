# Store review notes

Read this before any browser store submission. Nothing here has been submitted or reviewed by a store.

## Vendored eval in src/vendor/vaft.user.js

The file is TwitchAdSolutions vaft 68.19.1, vendored unchanged. It holds one `eval` call that runs, at line 548. An automated store check or a reviewer may flag it.

**What it evals.** Twitch's own worker code, not code from this project and not code from any list or server of ours. The script subclasses `window.Worker` and acts only on a worker whose blob URL origin ends in `.twitch.tv`. `getWasmWorkerJs` (line 634) reads that worker's source from its blob URL with a synchronous request. A new blob worker then installs the script's playlist and fetch hooks and passes that source to `eval`.

**Where it runs.** In that page-world blob worker. `manifest.json` loads the file as a content script on twitch.tv with `"world": "MAIN"`, so it runs as page code. It has no `chrome.*` access and no extension privileges. It is not `eval` in an extension context, and the extension's own pages keep the default Manifest V3 content security policy.

**What else a reviewer can ask about.** The file is 316,646 bytes (the file before 0.3.11 was 51,556 bytes), so a review of it takes longer. The file names one host outside Twitch that it can contact: `raw.githubusercontent.com`, for its own update notice (it reads a version file and runs nothing from it). `src/twitch-vendor-prelude.js` switches that request off. Since 0.3.16 that prelude (this project's own code, not vendored) also wraps `window.Worker` on Twitch pages: when the vendored script starts the player's worker from its blob text, the prelude reads that text and starts the worker from a new blob with the prelude's own function `pool` in front. `pool` is a fixed function of the shipped file, turned to text with `toString`; no text from the network is run, and there is no `eval` or `new Function` in the prelude. It replaces `fetch` inside that worker to keep spare stream sessions and to answer playlist requests from them during an ad break. It asks for Twitch's own recording of the running stream each time a channel is opened. When the channel opens with an ad, or the spare sessions do not last for a break, it answers from that recording, also for a short time after the ad. Its requests go to `gql.twitch.tv`, to `usher.ttvnw.net`, to the hosts of the player's own playlists, and for the recording to the host that Twitch's playlist of it names. It reads playlists (text) only; the player loads the video. The page part of the prelude also sends requests, without cookies or account: for live channels whose links are in view on `www.twitch.tv` it asks `gql.twitch.tv` whether they have a recording and for an access token, and reads playlists from `usher.ttvnw.net` and from the Twitch hosts named in them (under `ttvnw.net` and `live-video.net`). It opens at most 20 such sessions in 8 minutes for each page; the question about recordings has no such limit. `src/twitch-directory-ads.js` sets Twitch's preview picture of the channel (`static-cdn.jtvnw.net`) as the background of the player until the first frame. The file can reload the player, and in one case the page (at most once in 10 minutes for a tab).

**What must happen first.** This must be reviewed against the current rules of each store before any submission. These notes do not say what a store will decide. The vendored file must stay unchanged unless that review calls for it.

## Host access: content scripts on all websites

`host_permissions` in `manifest.json` names only the nine filter list hosts. But three `content_scripts` entries match `http://*/*` and `https://*/*`, and Chrome counts content-script matches as host access. Thus Chrome shows "Read and change all your data on all websites", and a store dashboard can ask for a host-permission justification.

**Why the extension needs it.** These scripts do the work on ordinary websites (Twitch, YouTube and Kick are excluded from these entries):

- `src/cosmetic.js` hides leftover ad boxes with the packed and downloaded hide rules. It also tells the popup the origin of the page, because the manifest does not request `tabs` or `activeTab`.
- `src/settings/flags.js` gets the per-site on/off switches.
- `src/guards/clipboard.js` and `src/guards/popups.js` run in the page (`"world": "MAIN"`, all frames). They stop a page from writing a shell command into the clipboard, and (when the user turns it on) they block pop-ups that open without a click.
- `src/guards/fake-replies.js` runs in the page with them. On three listed sites (cnn.com, discoveryplus.com, hbomax.com) it answers page `XMLHttpRequest` and `fetch` calls to three ad hosts that the network rules block anyway, with an empty reply inside the page. This stops page code that repeats a blocked request without end. UNVERIFIED in Chrome on the owner's PC (measured in Chrome for Testing 155 headless only). On every other site it stops at once. It sends nothing, stores nothing and calls no extension API. The page world is necessary because only page code sees the page's own `fetch` and `XMLHttpRequest`.

A blocker cannot know before a page loads which pages have ads or a clipboard trick, so the scripts must match all http and https pages.

**What the scripts do not do.** They do not send page content, the page address or the clipboard text to a server. They send messages only to the extension's own service worker and popup. The only network requests of the extension go to the filter list hosts (and, once it is set up, the one signed threat feed host). See [permissions-and-privacy.md](permissions-and-privacy.md#site-access).

**Draft justification text (UNVERIFIED against the current store rules):** "Adgecko hides ad elements and blocks clipboard hijacking and unwanted pop-ups on the websites the user visits. Its content scripts must run on all http and https pages for this. They process the page only locally and send no page data to any server."

**What must happen first.** Review this text against the current rules of each store before any submission, as for the vendored eval above.
