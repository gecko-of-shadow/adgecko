# Popup and settings screenshots

## Today's design: `2026-12-23/`

Real pages of the extension, not drawings, on invented sites. Chromium 159 and
Firefox 162, each with a new profile. "System colours" is the browser's own
high-contrast mode (`--force-high-contrast`), not an emulation.

| File | What it shows |
|---|---|
| `popup-purple.webp`, `popup-contrast.webp`, `popup-forced.webp` | Fifteen states of the real toolbar popup in each look |
| `settings.webp` | The settings page: normal, off, high contrast, system colours, unfolded, 320 px wide |
| `notice.webp` | The notice on a page after a copied command was blocked, also over a modal dialog of the page |
| `toolbar.webp` | The toolbar icon at 200 %: lit, grey on an allowed site, with the dot |
| `firefox.webp` | The pages that only the Firefox build has |

## The notice of blocked windows: `2026-12-25/`

Taken by `scripts/blocked-window-check.mjs --shots` from the real menu in Chromium
159, on invented sites. Adgecko has no light look; the last two are high contrast
and system colours.

| File | What it shows |
|---|---|
| `menu.webp` | One window with a very long name, the same one after **Always allow**, three windows, the end of the card with 12, and three in the two other looks |
| `settings.webp` | **Block again** for an allowed window, and the switch for the breathing (off, because the system of the test PC asks for less movement) |
| `toolbar.webp` | The eight pictures of the breathing icon |

## The design before it (2026-11-03)

Real screenshots for review, not mockups. Taken in Chrome for Testing 155
(headless, 1x scale) with the unpacked extension from this branch:

- a local test page was served as `http://example.test:<port>/` (a
  host-resolver rule pointed `example.test` at 127.0.0.1; no real site was
  opened);
- the **real toolbar popup** was opened with `chrome.action.openPopup()` from
  the extension's own service worker, so it found the site through its
  content script exactly as it does for a person;
- each state was reached through the extension's own storage keys and by
  clicking the popup's own buttons; nothing in the popup was stubbed;
- forced colours and `prefers-contrast: more` were emulated with the DevTools
  protocol (`Emulation.setEmulatedMedia`). In forced-colours mode Chrome used
  its default light system palette (Canvas white, CanvasText black); a real
  Windows contrast theme supplies its own colours.

The popup is 300 px wide. Files are named `popup-<state>-<theme>.png`.

## States

| State | What it shows |
|---|---|
| `protected` | Normal page: "✅ Protected", Something broke? card with Fix this site, Allow this site, folded Show more. |
| `first-open` | The one-time "You're protected" card (shown on the very first open only). |
| `allowed` | After Allow this site: "Allowed – not blocking here", **Block again**, Fix disabled. |
| `fix-asked` | After Fix this site: "Did that fix it? Reload the page and look." with Yes / No (Yes has keyboard focus). |
| `show-more` | Show more unfolded: list status, threat feed status, version, EasyList credit. |
| `extension-off` | Whole extension switched off in settings: grey icon (white in `-contrast`), "Off – turned off in settings", buttons disabled. |
| `alert` | The magenta-dot state: a page guard blocked a clipboard command on this tab; Show more unfolds by itself and says what was blocked (opening the popup clears the dot on the toolbar icon, which is not part of the popup). |

## Themes

| Suffix | Theme |
|---|---|
| `-purple` | Purple (default), "Popup look" = Purple. |
| `-contrast` | High contrast picked by hand ("Popup look" = High contrast): white gecko, yellow buttons with a white ring. |
| `-forced` | "Popup look" = Automatic with forced colours emulated: system colours. |

Also:

| File | What it shows |
|---|---|
| `probe-prefers-contrast-auto.png` | "Automatic" + `prefers-contrast: more`: high contrast turns on by itself. |
| `probe-prefers-contrast-purple-picked.png` | "Purple" picked + `prefers-contrast: more`: stays purple (an explicit choice wins). |
| `settings-purple.png`, `settings-contrast.png`, `settings-forced.png` | The settings page (gear) in the same three themes. |

No personal data: the only site is the fake `example.test`.
