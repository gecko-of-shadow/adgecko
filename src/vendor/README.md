# Vendored: TwitchAdSolutions vaft

`vaft.user.js` is copied byte-for-byte from
https://github.com/Helli24/TwitchAdSolutions/blob/20a1aad2af3d552ca13733b60367af6d4316a407/vaft/vaft.user.js
(userscript v68.19.1, ourTwitchAdSolutionsVersion 123). MIT License, Copyright (c) 2020-present
TwitchAdSolutions Contributors; see `LICENSE-TwitchAdSolutions`.

It runs unmodified as the Twitch MAIN-world `document_start` content script (the same place a
userscript manager with `@run-at document-start` / `@inject-into page` puts it). The `==UserScript==`
header is a comment and is ignored by Chrome. Do not edit it here; update with
`scripts/update-twitch-vendor.mjs` (see `docs/UPDATING-DEPENDENCIES.md`).

`src/twitch-vendor-prelude.js` is this project's file, not a vendored one. The manifest lists it
right before `vaft.user.js`. It sets the script's own option `twitchAdSolutions_updateCheck` to
`false` in the page's `localStorage`, so the script does not ask `raw.githubusercontent.com` for a
newer version. Since 0.3.16 it also holds the break pool: it wraps `window.Worker` and puts its own
function `pool` in front of the worker text that `vaft.user.js` builds (the text that holds
`hookWorkerFetch`). `pool` replaces `fetch` in that worker, under the hooks of `vaft.user.js`, and
answers playlist requests during an ad break from stream sessions it prepared before
(`docs/twitch-ad-breaks-2026-12.md`). `vaft.user.js` itself is not changed by this. An update of
`vaft.user.js` must keep three things for the pool to work: the worker text contains
`hookWorkerFetch`, the worker asks for playlists with `fetch` and a string address, and the token
query hash is the one in `pool` (`test/twitch-break-pool.test.js` checks the hash and the ad markers
against the vendored file).
