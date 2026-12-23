# Three directions for Adgecko's interface

Round 1 of the interface study, 2026-12-23, measured on version 0.3.32.
**The owner picked the mix of 1 and 2 on 2026-12-23** (see "Recommendation") and
confirmed the style profile. It was built the same day: `../README.md`, step 11,
says where the built version differs, and `../screenshots/2026-12-23/` shows it.
This folder stays as the record of the choice.

**Look and click:** open `index.html` in a browser. It needs no server and loads
nothing from the internet. The mockups play the states; they block nothing.

| File | What it is |
|---|---|
| `index.html` | Today next to the three directions, every state, both looks |
| `1/`, `2/`, `3/` | The directions: popup, settings page, Firefox script panel, notice on a page |
| `today/` | Pictures of version 0.3.32, taken in test browsers |
| `shared/` | Colours of `src/popup.css`, the gecko as an outline, the steps of the popup |
| `CRITERIA.md` | How the directions are judged, written before anything was drawn |

## The directions

1. **Tidied up.** The owner's layout and order. The gecko is twice as big, sharp,
   and lit only while ads are blocked. The two buttons look different.
2. **Neon sign.** The gecko moves to the middle and becomes the status: a neon
   sign that is lit or dark. Same steps as direction 1.
3. **One list.** Three choices (full, lighter, allow) replace "Fix this site",
   its questions, "Undo fix", "Allow this site" and "Block again".

The gecko in all three is the outline of the picked picture
(`../icon-E-gecko-snap.jpg`). It is 2.4 KB and sharp at every size.

Where they leave the owner's rules and pictures:

| Direction | Departs in | Why it could be worth it |
|---|---|---|
| 1 | "Fix this site" is outlined, both pictures show it filled. "Block again" is the only button on an allowed site | The two buttons do different things |
| 2 | The gecko leaves the header, the "Something broke?" card becomes a button, Fix is filled instead of Allow. A big centred gecko was also in the rejected ring popup | The state shows without reading |
| 3 | No "Something broke?" card, no "Did that fix it?", no big Allow button, no name in the header | Two clicks fewer to fix a site |
| All | More than the two written status texts, as today: "fewer filters here", "Adgecko is off", "Ad lists off", YouTube allowed, bad sites only, not a website | Each is true only in its own case |

## What the owner said on seeing them (2026-12-23)

- The notice of direction 2, with the gecko leaning over the frame: "i like this".
- The new toolbar icons, grey on an allowed site and a round dot: "better method".
- "looks good for the most part".
- No label on the screen that says ads are being blocked: "just do the work
  silently". So "Blocking ads" in `src/youtube.js` goes when this is built.

## Style profile

1. A neon Twitch-purple gecko on a dark panel, gamer look, drawn in lines. *Said; the lines are seen in the pictures.*
2. No shields, because every ad blocker has one. *Said.*
3. Simple and clean, only what is needed, folded by default. *Said.*
4. Quiet: no animations, mood icons or tour, and no word on the screen about blocked ads. *Said.*
5. Status is just "✅ Protected" or "Allowed – not blocking here", without jargon. *Said.*
6. Popup order: gecko, name, gear; site; status; "Something broke?" card; Allow; Show more. *Said.*
7. Two looks: purple and one high-contrast theme. *Said.* There a white gecko and a yellow button. *Seen.*
8. Allow is filled, "Block again" outlined, a red power sign marks an allowed site. *Seen.*
9. Turned down: ring with "ON", green banner, terminal, low-poly gecko, eye, play triangle. *Said.* Too loud or too many parts. *Inferred.*
10. A big lit gecko is welcome where something happened, as in the notice. *Said for the notice, inferred for the rest.*

Streams come first: Twitch, YouTube and Kick must play without a break. *Said.*

## Problems in today's version, worst first

Seen in test browsers (Chromium 159, Firefox 162.0.1). Not checked in the
owner's own browser (UNVERIFIED there).

| # | Problem | Evidence |
|---|---|---|
| 1 | **Defect, Firefox:** "Fix this site" is always greyed out | Still grey 9 s after opening. `scriptRunsOn` in `src/general-background.js` looks for `src/cosmetic.js`; Firefox reports `moz-extension://…/src/cosmetic.js`. By the code, the "Allow pop-ups" card never appears there either, and Allow is grey on Twitch, YouTube and Kick |
| 2 | **Defect, Firefox:** in Balanced and Strict the script panel cannot be read | Site names break into one letter per line, seen in the real panel. Measured in a tab: 5,017 px long. `button.primary { width: 100% }` from `popup.css` also hits the rows |
| 3 | **Defect:** right after "Allow this site" the words "Block again" vanish under the mouse | Contrast 2.18 : 1, in high contrast 1.29 : 1; 4.5 : 1 is needed |
| 4 | An allowed site looks like a protected one | The toolbar picture is identical, pixel for pixel. With the popup blurred, 1.4 % of its top part changes. All seven blockers that were compared turn their icon grey |
| 5 | Two equal purple buttons do different things | An AI reader called the effect of "Fix this site" "a guess" |
| 6 | "Did that fix it?" is a wall of text | 53 to 57 words, 517 to 544 px. The status still says "✅ Protected"; step 2 shows "Reload page" twice |
| 7 | Dead ends when Adgecko is off or the page is not a website | Two greyed buttons, no way to turn it on |
| 8 | The settings page reads like a manual | 588 words with 49 technical terms ("vendored", "scriptlets", "hide sheets", "live"). An allowed site is 1,312 px down, the look is last. The threat feed has two switches that mean the opposite |
| 9 | The magenta dot is not a dot | Chrome: a square over half the gecko. Firefox: a line about 2 px high |
| 10 | The gecko is small and blurred | 40 px from a 48 px picture. None on the settings page or the notice |
| 11 | **Defect, Firefox:** "High contrast" does not reach the script pages | Picked in settings, the panel stays purple |
| 12 | The notice on a page does not say who speaks, cannot be closed and leaves after 12 s | WCAG 2.2.1 asks for control over such a limit |
| 13 | At 200 % zoom the fix question does not fit | It needs 517 px, 300 are visible |
| 14 | A blocked command is explained at the bottom of the popup | "Show more" opens by itself, below both buttons |

Good today, and kept: names and order for the keyboard, the focus ring, the
status as a live message, the high-contrast colours, no sideways scroll, and no
reload without a click (a Brave user lost work to an automatic one).

## Measured

Clicks from a closed popup. Closing the popup to try the page and opening it
again counts as one, as the guide describes it.

| | Today | 1 | 2 | 3 |
|---|---|---|---|---|
| See that it works | 1 | 1 | 1 | 1 |
| Fix a broken site | 5 | 5 | 5 | 3 |
| Allow a site, undo it | 6 | 6 | 6 | 6 |
| Allow a blocked pop-up | 2 | 2 | 2 | 2 |
| Find and remove an allowed site | 3, and 1,312 px of scrolling | 3 | 3 | 3 |
| Why was it blocked | 1 | 1 | 1 | 1 |
| Change the look | 4 | 3 | 3 | 4 |
| Script control for all sites (Firefox, from the code) | 3 | 3 | 3 | 3 |
| **Clicks** | **25** | **24** | **24** | **23** |
| Words, popup at rest | 13 | 17 | 17 | 20 |
| Words, six popup states | 229 | 152 | 149 | 160 |
| Words, settings as it opens | 588 | 152 | 138 | 36 |
| Technical terms, settings | 49 | 0 | 0 | 0 |
| Popup height, at rest / question | 330 / 517 px | 318 / 449 | 398 / 393 | 257 / 299 |
| Tallest state with a fold open | not measured | 577 px | 588 px | 443 px |
| Top of the popup that changes when a site is allowed, blurred | 1.4 % | 28.2 % | 79.0 % | 31.3 % |
| Blind test, blurred: right answers of 6 | 5, unsure | 6 | 6, surest | 6 |
| Accessibility checks passed, of 10 | 6 | 10 | 10 | 10 |
| Lowest text contrast, also under the mouse | 1.29 : 1 | 4.91 : 1 | 4.91 : 1 | 4.91 : 1 |

The popup at rest has four to seven words more than today, because it now says
what Fix does. The blind test used three AI readers, not people, and ran before
the last corrections. Checks that fail today: 1 (contrast), 6 (three targets are
18 to 20 px high), 7 (the fix question at 200 % zoom), 10 (with forced colours
the two main buttons look the same).

Points by `CRITERIA.md`. The fit was judged by the independent reviewer after the
corrections (4, 2 and 1 before them).

| Criterion | Weight | 1 | 2 | 3 |
|---|---|---|---|---|
| Clicks | 15 | 3.2 | 3.2 | 3.5 |
| Status at a glance | 20 | 5 | 5 | 5 |
| Reading load | 15 | 4.7 | 4.7 | 4.6 |
| Accessibility | 20 | 5 | 5 | 5 |
| Fit with rules and pictures | 20 | 4.5 | 2.5 | 1 |
| Effort and risk | 10 | 2.5 | 2.5 | 1.5 |
| **Total of 5** | | **4.3** | **3.9** | **3.6** |

Reading load is the mean of the popup (a third fewer words) and the settings page
(about three quarters fewer, in direction 3 over nine tenths).

Effort: 30 test files read the popup and 23 the settings page. Directions 1 and 2
keep the steps, so mostly the tests that pin look and words change (`art-rules`,
`popup-design`, `contrast`, `icons`, `wave2-ux-*`). New logic in all three: the
grey icon on an allowed site and the dot in the picture. Direction 3 also replaces
the tests of the fix questions, about 60.

## What others do

- **Icon:** all seven blockers turn it grey on an allowed site.
- **A softer step before "off":** uBlock Origin Lite puts it in the same control.
  Its slider needs a mouse; direction 3 uses real radio buttons.
- **After a change:** Adblock Plus shows a card with the reload button in it.
  Brave, AdGuard and Privacy Badger reload by themselves.
- **"Did that help?"** Only Brave and AdBlock ask.
- **Allowed sites:** Adblock Plus, Ghostery and Privacy Badger use one plain row
  per site, uBlock Origin and AdGuard a text field.
- **Script control:** NoScript puts "for now" and "for good" side by side in each
  row. uBlock Origin wraps long names. uMatrix folds blocked sites into one line.

Sources: [uBlock Origin](https://github.com/gorhill/uBlock),
[uBlock Origin Lite](https://github.com/uBlockOrigin/uBOL-home),
[AdGuard](https://github.com/AdguardTeam/AdguardBrowserExtension),
[Adblock Plus](https://help.adblockplus.org/adblock-plus-help-center/turn-abp-on-off-manually),
[Ghostery](https://github.com/ghostery/ghostery-extension),
[Privacy Badger](https://github.com/EFForg/privacybadger),
[Brave](https://github.com/brave/brave-browser/issues/57989),
[NoScript](https://noscript.net/usage/),
[uMatrix](https://github.com/gorhill/uMatrix),
[Chrome action API](https://developer.chrome.com/docs/extensions/reference/api/action),
[Firefox accessibility](https://extensionworkshop.com/documentation/develop/build-an-accessible-extension/),
[WCAG 2.2](https://www.w3.org/TR/WCAG22/),
[forced colours](https://www.w3.org/TR/css-color-adjust-1/#forced-colors-properties).
Read in public code, help pages and guidance; nothing was installed.

## Recommendation

**A mix of 1 and 2:** the popup and the Firefox panel of direction 1, the notice
and the settings page of direction 2, and the new toolbar icons.

The popup is opened often and for a second, so it keeps the layout the owner
wrote down, now with a lit gecko twice the size. The notice and the settings page
are rare, so there the big neon gecko can take its room. The owner already likes
that notice.

The designer first favoured direction 2 as a whole. The reviewer showed that in
the popup it gains nothing over direction 1 in clicks, words or accessibility,
takes 80 px more and leaves the owner's layout.

Weakest point of the mix: the filled button is Allow, which turns blocking off,
while the guide says to try Fix first. The owner's pictures fill both. If the
owner prefers the safer one, Fix can be filled and Allow outlined, as in
direction 2.

## Settle while building

- The popup learns the page's state a moment after it opens. The gecko is drawn
  only then, so it never lights up and goes dark again.
- "Fix this site" also turns off the guard against copied commands. After that
  guard has blocked something, the popup says so and no button is filled. Today
  the worker forgets the event once it was read; it has to keep it until the page
  is left.
- In directions 1 and 2 only one fold is open at a time. That keeps every state
  under 600 px.
- "Never block" lifts the bad-site check too. The settings page says so.
- A page can trigger the notice every 3 seconds. A new one replaces the old one.
- The notice stays until it is closed. The written rule asks for quiet alerts, so
  the owner decides whether it should also leave by itself.
- Twitch's player also shows "Blocking ads", from the frozen
  `src/vendor/vaft.user.js`. `src/twitch-directory-ads.js` can hide its box
  (`.tas-adblock-overlay`) without touching that file. One text in that box
  explains a black picture while Twitch has only ads; the owner decides whether
  that one stays.
- The dot becomes part of the icon picture, so Chrome and Firefox show the same.
  This needs no new permission.
- The gecko is drawn inside the page's own closed notice box. No file is opened to
  websites, so they cannot use it to detect Adgecko.
- Firefox's "Adgecko is not blocking anything" page gets the look of "Adgecko off".
- One list for all own sites follows the needs of the whitelist work. The rules
  behind it stay as they are.
