# Review of the line between the Chrome and the Firefox build (2026-12-10)

The owner asked whether the Chrome and Firefox features are split properly, and whether the two builds should be two projects. This record holds what was read and what was found. Code read: `main` at 142fca4 (0.3.28), and the diff of the open PR 81 (0.3.29).

## 1. Verdict

The split is sound. Keep one repository with one shared core.

- The Firefox build is the Chrome package plus a thin layer: `firefox/manifest.overlay.json` and `firefox/src/`. `scripts/build-firefox.mjs` copies the files of the Chrome package (the same derived list as the Chrome zip) and changes no code file. The Chrome zip holds no Firefox file.
- The shared worker runs unchanged in Firefox. `firefox/src/platform.js` gives it the six `chrome.declarativeNetRequest` calls that it uses (`getDynamicRules`, `updateDynamicRules`, `getSessionRules`, `updateSessionRules`, `getEnabledRulesets`, `updateEnabledRulesets`); a search of `src/` found no other call. Both builds read the same rule objects, so they block the same requests (`test/firefox-engine.test.js`).
- The shared code knows about the Firefox build at four named seams only: `GeckoListStore`, `GeckoCosStore`, `GeckoGuardRelay` (globals that `firefox/src/` sets before the worker loads; without them the worker does what the Chrome build does), and the `moz-extension:` check in `src/cosmetic.js`. No `if (firefox)` branch is spread through the worker.
- The Firefox files use the shared data and do not keep copies: the stream sites and the feature switches come from `GeckoFeatures`, the site of a host from `GeckoPublicSuffix`. The one copied list (the stream-site `exclude_matches` of `fx/gestures.js` in the overlay) is compared with the Chrome manifest by `test/firefox-build.test.js`.
- Two projects would mean two copies of the list engine, the threat tier, the popup, the settings page and every site script, and each fix done twice. The drift that this review looked for would then be certain.

## 2. Fixed in this change

| Found | Fix |
|---|---|
| The popup and the settings page are shared, and in the Firefox build they told the user to turn Adgecko off in `chrome://extensions` (popup verdict of the second site test; settings note on the always-on parts), and they named Chrome's blocked page (popup button "Chrome says the page is blocked?", settings note of **Allow this domain**). | `src/popup.js` and `src/settings.js` look at the address of their own files, as `src/cosmetic.js` does. In the Firefox build they say `about:addons` and Firefox. The Chrome build keeps its words. `test/firefox-ui-words.test.js`. UNVERIFIED in Firefox. |

## 3. Differences that are on purpose

| Part | Only in | Why |
|---|---|---|
| Response rewrites for YouTube (`firefox/src/responses.js`) | Firefox | `filterResponseData` exists only in Firefox. |
| Pop-up blocker of the background page (`firefox/src/popups.js`) | Firefox | Needs blocking `webRequest`; Chrome's worker has none (`docs/firefox.md`, section 11). The page guard runs in both. |
| Script control (`firefox/src/scripts.js`) | Firefox | Owner decision of 2026-12-08: Chrome later, after the test in Firefox (`TODO.md`, F.5). |
| The "!" of a missing website permission (`checkAccess`) | Firefox | In Firefox the user can take the all-sites permission away; Chrome's rule tables need none. |

## 4. Open points (not changed here)

1. **Two list stores after PR 81.** PR 81 gives the Chrome build its own IndexedDB list store (`src/general/list-store.js`, database `adgecko-lists`). The Firefox build keeps its own (`firefox/src/platform.js`, database `adgecko-fx`), and it wins, because it sets `GeckoListStore` first. Both are correct, but they are two copies of the same code. After PR 81 is merged, the Firefox build can use the shared store for its lists and keep only the dynamic rules and the hide-rule keys in its own database. That needs a one-time move in Firefox and a measurement with `scripts/firefox-freeze-probe.mjs`, so it is a change of its own.
2. **Hide-rule keys in Chrome.** The Firefox build keeps the about 8,600 `cos*` keys out of `storage.local` (0.3.25); the Chrome build still writes them there at an install and a list refresh (`TODO.md`, F.0(b)). Not measured in Chrome. Not part of the window-freeze report of issue 83 as far as known; that thread owns the freeze work.
3. **Chrome's rule cap in Firefox.** `src/general/update.js` keeps the list rules under 25,000 (`MAX_LIST_RULES`) because Chrome allows 30,000 dynamic rules. The Firefox matcher has no such limit, so the Firefox build drops list rules that it could keep, if a list refresh ever reaches the cap. Raising it for Firefox costs memory in the background page and needs a measurement first.
4. **The Firefox tests of the signing run.** `.github/workflows/firefox-sign.yml` runs a hand-picked set of Firefox test files; the newer ones (pop-ups, gestures, own owners, NoScript import) are not in it. The release run before it runs the whole suite, so nothing goes out untested; the set only matters for a sign run started by hand.
5. **Twitch, YouTube and Kick in Firefox** play through the same page scripts as in Chrome. Still UNVERIFIED in a real Firefox (`TODO.md`, F.2).
