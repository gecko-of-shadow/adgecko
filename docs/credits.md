# Credits and licenses

[← Back to the README](../README.md)

- Twitch live swap: TwitchAdSolutions vaft v68.19.1, MIT, [upstream](https://github.com/Helli24/TwitchAdSolutions) (a fork of the archived [pixeltris/TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions)) and [`src/vendor/LICENSE-TwitchAdSolutions`](../src/vendor/LICENSE-TwitchAdSolutions).
- YouTube layer: uBlock Origin 1.75.0 and uAssets, GPLv3. See [`src/vendor/LICENSE-uBlock.md`](../src/vendor/LICENSE-uBlock.md).
- Fake replies (`src/guards/fake-replies.js`): the idea comes from the uBlock Origin scriptlets `no-xhr-if` and `no-fetch-if`. The script copies no uBlock Origin code. Its table comes from two AdGuard Base scriptlet lines (see [`src/rules/LICENSES.md`](../src/rules/LICENSES.md) for the list licence).
- Ordinary-site lists: The EasyList authors and the other lists named under [Host permissions](permissions-and-privacy.md#host-permissions). See [`src/rules/LICENSES.md`](../src/rules/LICENSES.md).
- Public-suffix subset in [`src/threat/psl.js`](../src/threat/psl.js): derived from the [Public Suffix List](https://publicsuffix.org/) (Mozilla Public License 2.0; version and commit in the file header), plus a hand-kept list of shared-hosting parents.
