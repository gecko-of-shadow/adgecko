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
newer version.
