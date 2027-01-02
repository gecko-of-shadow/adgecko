# To do

Updated 2026-12-22 for 0.3.32.

- The compact list cache and packer safeguards are in 0.3.31. The 9 MB storage check ran with all ten saved lists. Decision 49 now concerns a future full snapshot only. Keep the existing budget.
- Check playback with a real Twitch opening ad and a reload in the signed-in browser. The signed-out stream had no ad and the simulated opening ad passed.
- Preserve per-site exceptions if revisiting the early popup gap. With Chrome blocking disabled, the current and published builds both let a popup open at the load event.
- Check the signed Firefox build in everyday use. The published add-on passed 46 controlled checks and updated from 0.3.30 through GitHub without losing a saved setting. If an idle failure recurs, record the background uptime and closing counts.
- The full network refresh is packed since 2026-12-25 (`feat/blocking-audit`). The threat list of that day adds no public address to the generated files: each address in them was there before.
- The window freeze in issue 83 is unresolved. For video freezes, distinguish a stalled picture from an unresponsive window. Check audio, address bar response and recovery after switching windows. The diagnostic in PR 84 stays separate. Android and Spotify remain separate from the browser package.

## Speed: few rules with many hosts (0.3.38)

- [x] Chrome looks at every rule that has no URL pattern for each request. A list rule now names up to 5,000 hosts, not 80, in the packed file, the downloaded lists and the malware rules. Chrome's own timer in a test browser (Chrome for Testing, 3,000 requests a run, two runs each): Adgecko as a whole 0.80 and 1.03 ms per request before, 0.09 ms after; the downloaded rules alone 0.78 and 1.03 ms before, 0.05 ms after. The same hosts with the same conditions are in the file, and 8,070 sample requests got the same answer.
- [x] In the owner's Chrome (2026-12-31, test copy build 8): seven ad and tracker addresses blocked, four ordinary ones load, YouTube plays as before. How much sooner whole pages are ready was not measured. After an update the downloaded rules keep the old layout until the lists change the next time.
- [x] `test/firefox-platform.test.js`, "Allow this site passes the site's requests and nothing else", failed on a busy computer. It was a fault in the shared worker, so in Chrome too, not in the test: when a setting was changed and changed back while a rule update ran, the update used the value in between and the settings sync then saw no change. A site could stay allowed, or the lists could stay off after the master switch was off and on. The sync now compares the stored settings with what the last rule update used (`catchUpGeneralState`, `test/allow-undone-before-sync.test.js`). With 12 copies at once: 12 of 12 wrong before, 0 of 12 after. In Chrome for Testing, with the sync held back on purpose: the released code kept the allow rule and left the lists off, the new code does neither. UNVERIFIED in a real Firefox.
- [ ] The signed threat feed (not set up in any release) reads its pause switch in the same way and could miss a quick change until its next check. Look at it before the feed is switched on.

## Pop-ups in 0.3.35 and 0.3.36

Seen in test browsers only. UNVERIFIED in the owner's own Chrome and Firefox (`HANDOFF.md`, first sections):

- [ ] On a site that opens an ad with a click: the link opens, the ad does not, the gecko breathes (switch it on in Settings when Windows shows no animations), and the menu names the domain.
- [ ] **Open it** opens the page once. **Always allow**, then the same click: the window opens. **Block again** in Settings undoes it.
- [ ] Sign-in with a Google or Apple window, a payment, a share button, and a shop link with Ctrl and with the middle button.
- [ ] Signed in: Twitch, YouTube and the sign-in page of Dub.
- [ ] Decide: a shop's coupon window beside a link that also opens is stopped, and the menu offers it. Keep it like that?
- [ ] A link that opens in a new tab, and a script that opens an empty window with the same click and sends it to an ad 200 ms later: the ad takes the link's place (`scripts/block-bench-one-click.mjs`, KNOWN). Chrome gives the click one window, and the page still holds it. Idea, not started: close that window and let the worker open the link, after the content script itself saw the visitor's click on exactly that link; without that proof any page could open tabs.
- [ ] A card with a hand cursor and nothing else that says "button" or "link", which opens an empty window first and gives it another website's address later: the window is closed. Such a card that opens the address directly was stopped in 0.3.34 too. An ad over the page looks the same, so nothing tells them apart (looked into on 2026-12-25). The menu offers the window.
- [ ] A one-page site whose link leads to a page that opens another website by itself, within 5 seconds of the click: that window is stopped, for a late ad does the same. A click in a frame of the page (a payment form) or a new click opens its window.
- [x] Wanted windows that open empty and were closed by mistake when another website showed in them (found in the last review of 0.3.35, then seen in Chromium 159). Fixed in 0.3.36: a window that the page asks for twice by its name, or a frame of the page; "Pay" in a frame soon after a click on plain text; a frame on a site where the visitor allows the page or its pop-ups; two sandboxed frames in one tab; and a link with a named target whose script opens that window with a size (`<a target="pay" onclick="window.open('', 'pay', ...)">`), which loaded nothing any more. They are in `scripts/block-bench-one-click.mjs` ("WANTED empty window").
- [x] The review of that fix: "_blank" counted as the name of a link's own window; a link that gets its target in its own handler; a form that is sent and removed at once; menu items (`role=menuitem`, `role=option`) for made links, forms and empty windows; a receipt of text only. Fixed in 0.3.36.
- [ ] Wanted windows that are still stopped and that 0.3.34 opened. All are rare, found by review and in the test harness, not on real websites:
  - a link that the page stops, with a `noopener` window or a made link, when the page also moves on: the page is gone before the held window opens (250 ms).
  - a widget that is written into an empty frame with `document.open()` and `write()`: that call removes the guard's click listeners, so nobody seems to have clicked there. Not seen in a browser yet.
  - a keyboard shortcut on the page (nothing has the focus) that clicks a link with `target=_blank`, or opens an empty window first.
  - a link that is handled at `touchend` or `keypress`: no click comes, and the held window is dropped.
  - "Pay" in a frame soon after a click on plain text, when the page sends a form or a made link instead of opening an empty window.
  - `window.open(address, name)` with the name of a frame of the page, beside a link.
  - a link into a named window that first shows a loading page on another website.
- [x] The second review of 0.3.36: a second ad through a window of a fixed name that was still open; an empty window with the link's own name when the link then opens in this tab; `about:BLANK` and `about:blank#x`; a waiting form that lost the address of its button. Fixed in 0.3.36. Left: a waiting form is sent without the name and value of its button.
- [x] A one-page site that is slow: when it went to its link more than about 250 ms after the click, the ad window of that click could stay. Measured on 2026-12-27: only a window without a handle (`noopener`, a made link or form), or any window when the visitor clicked again before the page went to the link. Both are closed now (`earlier` and `arrived` in `src/guards/popups.js`, `linkOpened` in `src/general-background.js`).
- [ ] Still open there: a page that goes to its link more than 5 s after the click keeps the ad window. A longer memory could close a payment window that is wanted. The ad window also stays when the visitor opened another new tab from the same page in those seconds, because the two can't be told apart. Not tried in Firefox.
- [ ] Twitch, on a 60 Hz screen, after a real ad break: one short jump to live instead of stutter (`docs/twitch-ad-breaks-2026-12.md`, section 15). UNVERIFIED in the owner's Chrome.
- Known limits of the fix for empty windows, all as in 0.3.34, for a window that opens empty: an ad stays when the page moves the focus into its own frame half a second after a click on plain text, when the page takes an empty window for it that it opened before under a name, and when a sandboxed frame opens it.
- Known limit: a link that opens in a new tab, and a script that opens an empty window at `mousedown` and sends it to an ad at once: the ad is closed, but in Chrome the link's tab does not come either, for the click has one window and the ad's page was there before the click. As in 0.3.35 (`scripts/block-bench-one-click.mjs`, "at mousedown"). The worker could open the link, with the proof described above.
- Known limit: beside a link with Ctrl, a window that a script opens straight to an ad is sent to the link instead. When the ad's page is there first, it stays (seen once in about 20 runs of the "Ctrl+click" case, on a busy PC; once with 0.3.35 in the cases "at mousedown").
- Known limit: after a click on plain text, a script opens an empty window, cuts its way back (`opener = null`) and sends it to an ad: the ad stays, as in 0.3.34, unless some window is always allowed (`scripts/block-bench-one-click.mjs`, KNOWN).
- Known limit: a page can see whether its own window was closed. So it learns one bit about the website in it, for one real click and a window in plain sight: another site, or its own, an always allowed, a sign-in or payment one. A frame of another site learns in the same way whether the visitor allows the page or its pop-ups.
- Known limits when a page gets hold of the guard's private port, by a way that nobody knows yet: it can cut the guard off from the extension on its own page (`port.close()`), so that ads in empty windows stay and the menu says nothing; it can read the switches for this site, and which domains the visitor always allows on the site in the address bar; it can put addresses on this page's card. It learns no website of any window, adds no "Always allow", and has no tab closed that its script did not open empty (`test/popup-guard-landing.test.js`).
- Known limits against a page that is made to get around the rule "one click, one page" (0.3.34 has no such rule): it puts the focus into a frame of its own half a second after the click, and opens a window then; it stops the Enter key on a link, opens an ad and goes to the link by script; it clears all timers of the page, so the guard's too.
- Known limits: a page that moves its own tab without a click; clicks less than about a second apart; 74 list lines with `denyallow` and 44 regular expressions that Chrome refuses are still left out.

## The interface of 2026-12-23

Built on `feat/ui-research` (PR 98, a draft), not released (`HANDOFF.md`, first section; pictures in `docs/design/screenshots/2026-12-23/`). Seen in test browsers only. UNVERIFIED in the owner's own Chrome and Firefox:

- [ ] After the install: the gecko in the popup is lit on a normal site and dark after **Allow this site**; the toolbar icon turns grey there and comes back with **Block again**.
- [ ] A blocked pop-up or copied command puts a round dot on the icon; the popup says what it was; the dot is gone after that.
- [ ] Settings: change a site and take it back with **Undo**; switch the look; **Check now**.
- [ ] Twitch, signed in, through an ad break: no "Blocking ads" in the player. If Twitch has only ads, the player says "Only ads from Twitch right now. The stream comes back on its own."
- [ ] Firefox: **Fix this site** can be clicked; the scripts panel (button in the address bar) shows whole site names, and **Allow** moves a site to the allowed ones at once.
- [ ] Decide: does the notice for a copied command stay until it is closed (as built), or also leave by itself?
- Ideas from the review, not started: without access to websites the gecko in Firefox's toolbar stays lit under its red "!" (it could be grey and say why in its hover text); **Remove** on the settings page of the script control has no Undo; the single hosts of a script row show only with the mouse.

## Twitch: a channel without a recording, opened before a stream is prepared

- [ ] **Find a way to start live at once.** Owner decision of 2026-12-22: 0.3.32 may be released with this case as a known issue, and it must be debugged further. When Twitch opens a channel with an ad, the live picture can still take about 34 s if the channel has no recording that everyone can watch **and** no stream was prepared: the click came less than about 50 s after the channel came into view, or the channel was opened from an outside link, a bookmark or a new tab.
- **Measured.** 0 of 41 channels had a player type without the ad. 126 of 126 new sessions on 21 such channels started with an ad. A session is clean only after its own ad (`docs/twitch-ad-breaks-2026-12.md`, sections 11 and 12). On 2026-12-22 this changed from minute to minute: for some minutes only the page's own player type got the ad (23 of 60 channels, 0 of 60 for each other type), then all types again. The start path tries one such session, so in those minutes the case does not occur.
- **Tried on 2027-01-01** (`docs/twitch-ad-breaks-2026-12.md`, section 16): reading the session in another way, the shortest of several ads, and 20 more player types do not help. A prepared session that is read each 5 to 8 minutes stays free of ads for at least 40 minutes, so channels seen in the last hour now stay ready while a Twitch tab is open. A channel that comes into view for the first time still waits.
- **Not tried yet.** A clip as a moving picture during the wait: of 76 live channels without a recording 38 had a clip of the last day and 67 one of the last month (2027-01-01). Keeping followed channels ready that are not in view.
- **The same channels, a second case.** Owner decision of 2026-12-22: 0.3.32 ships with it as a known issue too, and it must be debugged further. A stream was prepared and plays at once, and then a break for the whole channel begins within about 35 to 40 s of the click. Seen on 1 of 12 live visits: the picture stopped for 28.6 s. Two ideas, neither tried: start such a channel about 20 s behind live, so that this much video is in hand; prepare 3 or 4 streams for it instead of one (four times the requests).
- **The same channels, a third case.** Owner decision of 2026-12-22: also a known issue of 0.3.32, to be debugged further. A break of 3 minutes 80 s after the click paused the picture for 3.8 s and 2.0 s (1 of 10 visits with the final build; the model gives 4 and 2 s). 18 sessions for 180 s are read 10 s apart, and a viewer at the live edge has about 2 s in hand. Starting such a channel some seconds behind live, as for the second case, would cover it as well. More sessions would make the pause shorter, for more requests.
- **Fewer requests.** A session that was read only at its opening was clean in a break on 16 of 16 channels. So the second read after its own ad may not be needed, and without it all 20 are usable, not only the ones that were not read in the last 12 s.
- **It can take longer than 34 s.** In a long ad break the wait was over a minute in two live visits on 2026-12-22. In one of them a stream was prepared, but still in its own ads at the click, and it was looked for only once. Fixed the same day: it is used as soon as it is ready.
- **A silent stop without a known cause.** Twitch's player throws its video away and stays paused: no ad, no notice, no line in the log. On 2026-12-22 two separate test browsers did it in the same visit, 10 s apart, on two channels; one of them had no ad. Counted over all recorded visits: 1 of 146 channels with an ad, 1 of 146 ad-free ones next to them. So the ad handling is not the likely cause; the PC, the connection or Twitch is. Adgecko ran in both browsers, so that is not proven. Tried on a live channel: the end mark (`EXT-X-ENDLIST`) does not stop the player; a 404 pauses it but leaves the video in place, which looks different. Next: catch the line that Twitch's player writes when it stops (the live check keeps it now), and run the same visits without Adgecko.
- **A clue for silent stops (2026-12-23, seen once).** Twitch's player starts a timer of 120 s at each stall and does not stop it when the stall ends with an error. It then stopped a stream that was playing well, 121.7 s after the stall ("Player stopping playback - error Render:7, Buffering timeout"). It does not explain the stop above, which came 19 s after the click.
- **One more stop.** The same day the prepared stream of a channel was gone at its second read, and the picture stood still for 36 and 47 s. That broadcast ended and began anew within the next 24 minutes. Not looked into further.
- **Reproduce.** `scripts/twitch-start-probe.mjs --case directory --seen 10` clicks before the stream is ready.

## Twitch out of sync, and blank directory pages

- [x] **Out of sync after ad breaks**, reported by the owner on 2026-12-24 and in another form on 2026-12-09. Cause, fix and measurements: `docs/twitch-ad-breaks-2026-12.md`, section 14.
- [x] **Blank directory** after a click from a channel, reported on 2026-12-24. Fixed in `cardFor` (`src/twitch-directory-ads.js`).
- [ ] In the owner's Chrome, signed in: a covered ad break, a start on the recording, and **Following** opened from a channel. UNVERIFIED there.
- [ ] “Cannot be resumed” is explained only in part. No case was found where Adgecko stops Play from working. If it comes again: the channel, the time, and whether an error was on the player.
- [ ] A pause in a background tab is undone when the tab is shown again. It comes from the vendored script, not from 0.3.33, and does not happen without Adgecko.
- [ ] The vendored script takes an empty buffer for a pause by the viewer, so its own restarts stay off in a tab that is on the screen. Newer versions of other forks changed this (2026-12-07).

## Twitch pauses after Alt+Tab

- [x] **Investigate intermittent playback pauses when switching windows.** Reported on 2026-12-19 while watching a live Twitch stream. Playback sometimes paused for longer than expected after Alt+Tab. It was playing normally again when reported. The duration, connection to ads and effect on other video sites are unknown.
- **Keep this separate from [the window freeze](https://github.com/gecko-of-shadow/adgecko/issues/83).** In that report, switching windows restored a frozen window. Here, switching windows preceded a playback pause. The cause and any connection between the two remain **UNVERIFIED**.
- **Checked in isolation.** In eight simulated cases using the 0.3.31 Twitch code, the visibility handler never paused the video on hide. It tried to resume playback on return if it had seen the video playing before the tab became hidden. A focus change alone, a missing player or a rejected play request could leave the simulated video paused. These tests did not reproduce the live incident.
- **Cause found (2026-12-23).** The owner reported it again with 0.3.32: a stream in the background stops and goes on when the tab is opened again. Twitch's player starts a stream only in a tab that is on the screen (`attemptPlay` in its player file sends "play" only when `document.hidden` is false, and tries again at `visibilitychange`). So a stream that plays goes on in the background, but one that stopped there for any reason stays stopped until the tab is opened.
- **Measured** in a test browser, one tab, sound on, 25 to 40 s in the background, with and without Adgecko:
  - nothing happens: no stop, both ways;
  - no network for 12 s: the player stops ("Player stopping playback - error MediaPlaylist:9") and stays stopped until the tab is opened, **both ways**. So Adgecko is not needed for it;
  - a simulated ad break with a clean backup: no stop;
  - a simulated ad break without one: the vendored script reloads the player at the end ("hard, early"), and the new player does not start in the background. This one comes from Adgecko. Since 0.3.32 it needs a break that neither the prepared streams nor the recording cover.
- **Fixed in 0.3.33** (`keepPlaying` in `src/twitch-vendor-prelude.js`, `test/twitch-background.test.js`). For the Play key of a keyboard Twitch's player does start in a hidden tab (`onMediaSessionPlay`: it sends "play" to the player's worker itself). Adgecko sends the same message when a stream that was playing stops while the tab is hidden. Live, test browser: back 3 to 5 s after a reload at the end of an ad break (2 channels) and after the vendored script's pause and play; about 18 s after a network error with 12 s without a network.
- **How a pause by the viewer is told apart.** Not by the video: a pause throws it away too (first idea, wrong). By the player's own flag `core.paused`: a pause sets it. A network error sets it as well, and then Twitch shows a number in the player ("#2000") about 3 s later. Without a number within 8 s it is the viewer's.
- **A second cause, in the vendored script.** After an ad break it looks whether new pictures are drawn. Chrome draws none in a hidden tab, so it takes the video for frozen and does pause and play, and Twitch refuses the play there. Covered by the same fix. The file itself is unchanged.
- [x] **Reported again on 2026-12-27 with a test copy of 0.3.36** (owner's Chrome with the fix, 2026-12-28: no freeze): a stream freezes in the background until the tab is opened, or after pause and play. In a window of its own it seems to happen less. That the cause below was the one in the owner's Chrome was not measured there. **Reproduced** in a test browser (network off for 9 and 13 s in a hidden tab): the stream stood still for more than 100 s and came back at once when the tab was opened. **Cause:** Chrome stopped the timers of the hidden page: `keepPlaying` did not look once in 200 s. Messages from the player's worker still came each second, so the worker part now sends a beat while the tab is hidden. That fits a window of its own, which is not hidden. Also fixed: it gave up after 8 s when Twitch's error number showed late (up to 40 s), and now waits for it when the stream had stopped before the player's flag was set (otherwise it is a pause by the viewer, and final); the video stands still without a pause; the tab is left while the stream loads or waits; more than a few stops in one stay; a hole in the loaded video. The vendored script refuses to reload a player that looks healthy, so for that one call the video says that it is over.
- [x] In the owner's Chrome, signed in (2026-12-23): a stream that was stopped on purpose in a background tab, with the script's pause and play, played again there after 3.4 s and 5 s. A pause by the viewer stayed for the 4 s until the tab was opened (25 s in the test browser).
- [ ] In the owner's Chrome: a real network error and a real ad break in the background. UNVERIFIED there.
- **Probable trigger on 2026-12-23** (inferred, not measured in the owner's Chrome): the PC had less than 1 GB of free memory for some minutes.
- **Older plan for a check.** Compare switching windows with switching browser tabs, with and without Adgecko after a reload. Record time away, pause length, whether audio and browser controls still work, whether an ad or loading indicator appeared, and whether playback resumed on its own.

## Where it stands

- **Release 0.3.16 (2026-12-08):** the Twitch break pool: the live stream plays through an ad break from stream sessions that were prepared before it (`CHANGELOG.md`, 0.3.16; `docs/twitch-ad-breaks-2026-12.md`). Tested with the real Twitch player in real ad breaks, with the code loaded into the page, not signed in; UNVERIFIED as an installed build, and signed in (section 0c).
- **Release 0.3.15 (2026-12-07):** the pop-up guard is on by default (the owner's decision), a blocked pop-up shows the dot on the icon, and the popup has **Allow pop-ups on this site** (`CHANGELOG.md`, 0.3.15). UNVERIFIED in Chrome.
- **Release 0.3.15 (2026-12-07):** the ad page of a pop-under or a forced redirect is blocked for about 1,100 ad hosts that the lists name (`CHANGELOG.md`, 0.3.15). The rules come with the downloaded lists. UNVERIFIED in Chrome (section 0e).
- **Release 0.3.14 (2026-12-07):** the wall remover for "turn off your ad blocker" walls (`CHANGELOG.md`, 0.3.14). Tested live with the code loaded into the page on 80 news sites, not signed in; UNVERIFIED as an installed build (section 0e).
- **Release 0.3.11 (2026-12-07; the owner approved the switch, the merge and the release, owner decision 44):** the Twitch stream script is now vaft 68.19.1 of a fork (`CHANGELOG.md`, 0.3.11). It does not end the stop of the picture in an ad break while Twitch has ads on every backup stream: on one real midroll both scripts had no moving picture for about 100 s. UNVERIFIED as an installed build, and signed in (section 0c).
- **Release 0.3.10 (2026-12-07):** the Twitch fix for the ad video beside the stream from other hosts, and PRs 48, 49, 54 and 55. Tested live with the code loaded into the page, not signed in (`HANDOFF.md`); UNVERIFIED as an installed build (section 0c). The Twitch stream script is not changed and has known problems (`CHANGELOG.md`, 0.3.10).
- **Release 0.3.9 (2026-12-07):** PRs 45 to 47 and 52. Assets: `adgecko-0.3.9.zip` and `adgecko-0.3.9.zip.sha256`. Twitch stream ads were tested in the owner's signed-in Chrome with 0.3.8 (blocked, no freeze); the new code for the ad video beside the stream is UNVERIFIED as an installed build (section 0c).
- **Merged on 2026-12-02, in 0.3.9:** #46, #45, #47. **Merged on 2026-12-07 after that release, in 0.3.10:** #54, #55, #48, #49 (the gate patch of #49 is not applied; applying it is owner decision 43). **Closed on 2026-12-09:** #51 (vaft draft, replaced in 0.3.11). The report and the decision list: `docs/overnight-2026-12-02.md`. #45 fixes the red uBlock Origin YouTube drift check; #46 fixes five bugs found in a review of 0.3.8; #47 refreshes the public-suffix data; #48 is the stand-in measurement (plan PR 5); #49 is the gate cleanup proposal (decision 43).

- **Release 0.3.8 (2026-12-01):** PRs 22 to 27 and 30 to 43. Assets: `adgecko-0.3.8.zip` and `adgecko-0.3.8.zip.sha256`. The release before: [v0.3.7](https://github.com/gecko-of-shadow/adgecko/releases/tag/v0.3.7) (`cc3e764`).
- **Tested:** `scripts/chrome-live.mjs` in Chrome for Testing 155, signed out, on 2026-12-01, on the release commit: 27 PASS, 0 FAIL, 2 SKIP (cnn.com ads behind the consent banner; no live Twitch channel found).
- **UNVERIFIED:** the behaviour of 0.3.8 and 0.3.9 in the owner's signed-in Chrome, but for Twitch stream ads (tested with 0.3.8 on 2026-12-07).
- **YouTube spinner of 4 to 12 s before play:** accepted by the owner on 2026-11-27. It is YouTube's server-side wait. See `docs/youtube-slow-start.md`.
- **cnn.com request loop:** stopped by the fake replies (owner decisions 26 to 29 of 2026-12-01).
- **Merged on 2026-12-01 on the owner's word:** PR 43, PR 30 (the **Something broke?** test) and PR 33 (master switch). The cnn.com popup report of 2026-11-23 was not reproduced in any automatic run and was not tested again by the owner.

## Next steps

### F. Firefox build (`docs/firefox.md`)

0. Release 0.3.25 (2026-12-09): the Firefox build froze Firefox after install; cause and fix in `CHANGELOG.md`, 0.3.25, and `docs/firefox.md`, sections 4 and 6. Open: (a) the owner's own Firefox with the signed 0.3.25 (the automatic update from 0.3.22 is the first one, UNVERIFIED); (b) the Chrome build writes the same 8,600 hide-rule keys to `storage.local` at an install and a list refresh (in Firefox that cost 3.8 GB for 60 documents): not measured in Chrome; (c) the hide rules now come to a page by a message to the background page: a busy background page delays them; (d) the Chrome build keeps its lists in `storage.local` (a pause of 0.2 to 0.5 s for open pages at a list refresh, measured in Chromium): the same store for Chrome is an owner decision; (e) the first list refresh keeps the background page busy for about 5 s in pieces of up to 1.5 s (model run), and each request waits for the background page.
1. Done 2026-12-08: `scripts/firefox-smoke.mjs --idle`, 17 of 17 in Firefox 161 on the owner's PC (`docs/firefox.md` section 6). Open: run it once more to confirm that no request of the test Firefox leaves the machine (`network.proxy.failover_direct` off since then).
2. By hand in that Firefox: the popup, the settings page, a list refresh, Twitch, YouTube and Kick playback, and the website permission switched off (the "!" and its panel).
3. In that Firefox, on YouTube: a video starts with no ad, and the status message counts rewrites (`responses.rewritten`). The response rewriting is built (`firefox/src/responses.js`), checked only on the model.
4. In that Firefox: script control in its three modes (the smoke script checks them on its own pages), the address-bar panel, and a NoScript import. Then on real sites in balanced mode: a shop checkout, a sign-in with Google or Microsoft, a captcha, an embedded YouTube video.
5. Script control in Chrome: the owner decided on 2026-12-08 to build it later, after the test in Firefox. The other script-control choices of that day are decided (`docs/firefox.md` sections 9 and 10).
6. Signing: built (`.github/workflows/firefox-sign.yml`, `scripts/amo-sign.py`, `docs/firefox.md` section 8). The owner's secrets are saved; Mozilla signed 0.3.22, 0.3.24 and 0.3.25 (unlisted); each release has its signed `.xpi` and the update manifest, and the owner installed the signed 0.3.22. Next: check that Firefox updates the add-on by itself to a later signed version. The Chrome `release` workflow and the gate stay as they are.
8. Same-owner groups of this project (0.3.27, `docs/same-owner-pairs-2026-12.md`). Open: (a) balanced mode in a real Firefox on some of the 31 groups' sites; (b) a proof for the pairs of section 5 of the record (the owner's help or developer pages are the best source); (c) the same run for ranks 1,000 to 5,000, for adult sites, and for pages after the home page (sign-in, checkout). Done on 2026-12-18 (`feat/clean-slate-review`): (d) `com.be` added to `PLATFORMS` in `scripts/build-psl-subset.mjs` so `amazon.com.be` resolves to `amazon.com.be`.
9. Pop-up blocker of the Firefox build (0.3.28, `docs/firefox.md` section 11). Checked in the test Firefox on the owner's PC (`scripts/firefox-smoke.mjs --popups`, 45 of 45 on 2026-12-09, two runs; re-checked on 2026-12-18 in Firefox 162.0.1 with `--idle --popups`: 46 of 46 checks passed). Open: (f) in one of the two runs the page guard did not stop a `window.open` after a click on plain content in the top page (the background page closed the tab), and Firefox sometimes prints "Script terminated by timeout" for `src/settings/features.js` called from `src/settings/flags.js` (also observed on 2026-12-18): find out whether a page then gets no switches (the clipboard guard gets its switch through the same channel; `docs/firefox.md` section 6); (a) the owner's own Firefox on the sites where pop-ups opened: record a site where one still opens, with the address of the pop-up, and each wanted window that was closed (**Allow pop-ups on this site** opens it); (b) the lists' pop-up filters (`$popup`) for pop-up tabs (`docs/firefox.md` section 7, item 6); (c) a click on a button or a link that opens an ad site which the lists do not block whole: it opens, by the pop-up guard's one-window rule; a stricter rule needs the owner's word, as in section 0f; (d) the same three ways around the pop-up guard in Chrome (`docs/firefox.md` section 7, item 7); (e) the packed rules block `anrdoezrs.net` (an affiliate redirector) as a page: seen on 2026-12-09 when the rules were measured for this change, not changed.
10. Fixes of 0.3.29 (an outside review; `CHANGELOG.md`). Open, all in a real Firefox: (a) what a request from an `about:srcdoc` or `data:` frame reports as `originUrl`, `documentUrl` and `frameAncestors`, and that it is blocked; (b) the panel on a strict page with inline scripts only (the row "the page's own scripts", the button); (c) **Allow** on a host that is blocked everywhere; (d) **Remove** on the settings page. In Chrome: a speed picked in Twitch's menu during the catch-up; the list store on the owner's PC (after the update, `storage.local` has no `listData:` key and the lists still block; `scripts/chrome-storage-probe.mjs` measures it with all 9 lists). On Windows: the Deno suite (`py -3` in place of `python3`).
7. Later, each on its own: a "blocked" page, Twitch playlists in the background page, more rule types for the matcher (CNAME uncloaking with the `dns` API among them), Firefox for Android (`gecko_android` in the overlay only after a test on Android), `scripts/sync-firefox-youtube.mjs --check` in the weekly drift job.

11. Fixes of the review of 0.3.28 (0.3.29; `docs/security-audit-0.3.28.md`). Open, in a real browser: (a) Firefox: a page with `<noscript>` content in strict mode shows it, and a page served by a service worker from its cache does not; (b) Firefox: a NoScript backup with `github.io` or `co.uk` names them as skipped; (c) Chrome and Firefox: the pop-up guard on a Cloud Run or App Engine site treats another service of the same shard as another site; (d) Twitch in the owner's Chrome: the break pool still covers a break (no page switch any more), and with Turbo or a subscription no spare copies are prepared (console: no "ready for the next ad break" line).

### Essential hosts (2026-12-08, released with 0.3.29)

- [x] Owner decision of 2026-12-09: the anti-fraud and anti-bot hosts that the lists block (PerimeterX, DataDome, ThreatMetrix and five more) stay blocked; an option to let them through, if one is built, starts off.
- [x] Added 16 verified essential hosts with vendor docs (`bd25a94`, 2026-12-18) to `src/rules/never-block-captcha.json` and `src/general/never-block-captcha.js`; keep reviewing any remaining unverified candidates from `HANDOFF.md`.
- [ ] Owner decision: rename `never-block-captcha.*` (removes two files, changes the gate).

### 0. Test 0.3.8 on YouTube, signed in (only the owner can do this)

The automatic test was not signed in. The black screen of 6 to 21 s (`CHANGELOG.md`, section 0.3.7) was seen on a signed-in account; no click in the automatic chain test had it. The suspect that the automatic test could not reach (A) acts only after all recovery steps fail on one video.

- [ ] In your own Chrome, signed in: open the Adgecko settings page, unfold **For troubleshooting** and switch on **Record how long YouTube videos take to start** (one time; it is off by default).
- [ ] Watch YouTube as usual, then use Settings, YouTube start times, Copy as text and send it.
- Note: only builds with this log (`main` after the "YouTube start times" change) record. v0.3.6, v0.3.7 and the `adgecko-ab` folders (`v036`, `noA`) do not have it, so the log shows the waits of the current build only. A comparison with 0.3.6 or noA needs the log in those builds too (not done).
- [ ] Check that the "Experiencing interruptions?" popup does not show, and that "Link copied to clipboard" still shows after Share, Copy link.
- [ ] On cnn.com: open the popup. If it does not open (the report of 2026-11-23), record the Chrome version and the other extensions that are on.

### 0c. Twitch: check the ad video beside the stream as an installed build

- [ ] In your own Chrome, with 0.3.10 installed: watch a live channel that shows ads for 15 minutes, in Theatre Mode with chat collapsed. No second video plays beside the stream, the stream does not shrink, and no ad sound plays. If an ad video shows, open DevTools, select the ad video, and record the host of its `src`. (0.3.9 failed this check on 2026-12-07: the ad file came from `gcdn.2mdn.net`.)
- [x] If Twitch ads show a still picture for the length of an ad: the `picture-by-picture` backup stream stopped being clean (see `HANDOFF.md`, session of 2026-12-07). Record the date here. Do not switch to vaft 37.0.0 (#51): it has no `picture-by-picture` and was worse on 2026-12-07. **Recorded: 2026-12-07.** The owner saw "Blocking midroll ads (stripping)" with a black picture, signed in, with 0.3.9. Not signed in, a new playlist of every player type had ad segments (`HANDOFF.md`, second session of 2026-12-07).
- [x] In your own Chrome, with 0.3.11 installed, signed in: watch a live channel through one ad break. **Recorded: 2026-12-07** (the owner's two console logs). Break 1, about 6 s after the channel was opened: all 9 backup types had ads, the picture stopped with the notice for 41.6 s, then one player reload; no ad and no black picture. Break 2, 11 minutes into a stream: a pod of 9, every backup and 9 new sessions had ads, the picture stopped for 191.3 s. On another channel the ad video beside the stream was hidden and its file blocked. Not checked: chat, Auto quality, a clip, a VOD, **Allow this site**.
- [ ] In your own Chrome, with 0.3.18 installed (or 0.3.16), signed in: watch a live channel for more than one minute, then through one ad break, with DevTools open on the Console. Expected lines: `[Adgecko] ready for the next ad break of ...`, then at the break `[Adgecko] ad break on ..., about N s of ads: 20 prepared streams` and `[Adgecko] ad break over after N s: live stream shown from K prepared streams`. Expected picture: a pause of a few seconds at most, then the live stream; no notice in the player. Record the lines and what the picture did. If a line says "prepared streams have ads in this break", record the date: Twitch has closed the gap for a signed-in viewer or for all (`CONCERNS.md`, H6).
- [ ] The same on a channel that shows an ad each time it is opened: the "ready" line comes about five minutes after the channel is opened.
- [x] Shorter pauses at the start of a break, and a pool that is ready sooner. Done in 0.3.18: the pool keeps the low-latency hints and starts after about 6 s (`CHANGELOG.md`, 0.3.18).
- [x] Twitch lead closed (2026-12-08): an ad at the moment a channel is opened. Measured: it is the channel's break window; new sessions without any identity had ads too (6 of 6). Not coverable on the client (`docs/twitch-ad-breaks-2026-12.md`, section 6).
- [x] Twitch, small: the flapping console lines "ad break on" / "ad break over after 0 s" after a break that the vendored script handled. Fixed in 0.3.20.
- [x] Twitch: after a covered break the stream played about 7 s behind its newest video and stayed there. Fixed in 0.3.24: a catch-up at 1.1x until the distance from before the break is back (`docs/twitch-ad-breaks-2026-12.md`, section 9). The owner's sound drift: the pool was measured not to move sound against picture.
- [ ] In your own Chrome, with 0.3.24 installed, signed in: after an ad break that the pool covered, the Console shows `[Adgecko] the stream is N s farther behind live than before the ad break: playing at 1.1x until it is back` and then `[Adgecko] back at normal speed, ...`. Record whether the picture or the sound stuttered while it ran.
- Ideas, not started: (1) a break that starts at the moment a viewer opens a channel cannot be covered (no session exists yet), but the vendored script's notice could say how long the break is (needs a change of the vendored file or by the fork's author). (2) If pauses still come in long breaks: more sessions, or sessions kept longer than 8 minutes (11 minutes was measured as still clean), for more requests to Twitch. (3) The recording of the running stream as a second source (`docs/twitch-ad-breaks-2026-12.md`, section 5).
- [x] Replace the Twitch stream script (the owner's request of 2026-12-07). Done in 0.3.11: vaft 68.19.1 (`CHANGELOG.md`). The notes of the plan: Candidate: the vaft script of the fork that the owner's report names, version 68.19.1 or newer. Before the switch: compare it with video-swap-new 1.55 on live ad breaks; change the gate (file name, version line, package limit: the file is about 265 KB larger and about 173 KB are left); turn its update check off or block it (it asks `raw.githubusercontent.com`); update the pins, the licence notes and the pin sites that `test/vendor-pin.test.js` reads. #51 shows the files that a switch touches.

### 0e. Ad-blocker walls: check 0.3.14 as an installed build

- [ ] In your own Chrome, with 0.3.14 installed: open an article on howtogeek.com or nypost.com, wait 15 seconds and scroll. No "turn off your ad blocker" box shows and the page scrolls. If a wall stays, record the site.
- [ ] If a box that you need is gone on a site: record the site and the text of the box, then click **Allow this site** there, or switch **"Turn off your ad blocker" messages** off in the settings.
- Open ideas (`HANDOFF.md`, news-sites session): stand-ins for the detector libraries, the wall remover in **Fix this site**, the whole-host block of `npttech.com`.

### 0f. Ad landing pages of pop-unders (0.3.15): check in Chrome

- [ ] In your own Chrome, with 0.3.15 installed: open the settings page and click **Check now** (before the interface of 2026-12-23: **Update lists**) one time (or wait a day). Then use a site with pop-unders as usual. A pop-under tab to a known ad host shows "This page has been blocked by an extension" in place of the ad. Record a site where an ad page still opens, with the address of the ad page.
- [ ] Record each page that is blocked and should open (the address). **Never block** on the settings page (before: **Allow this domain**) opens it at once.
- [x] Owner decision of 2026-12-08: the pop-up guard is on by default (`guardPopups`), with the dot on the icon and **Allow pop-ups on this site** in the popup. Done in 0.3.15.
- [ ] In your own Chrome, with 0.3.15 installed: on a site that opens a pop-up without a click, look for the magenta dot on the Adgecko icon, hold the mouse over the icon (the text names the pop-up), open the popup, click **Allow pop-ups here** and click the link on the page again. Record each site where a wanted window was blocked.
- [ ] Not covered: a pop-under that a click on a link or a button opens with `window.open` (the guard lets the first window of such a click through), and links or forms with `target=_blank`. A rule for the first case needs the owner's word, because coupon and download sites open wanted windows the same way.

### 0d. Research commits of 2026-12-06 (branch `research/2026-12-06`, seven commits on top of the held Spotify port)

| Commit | What | State |
|---|---|---|
| `87459c1` | The hosts-file `# Expires:` header. | Built again on `main` with one change (the `!` form wins). |
| `f9f43e3` | `scripts/dnr-probe.mjs`: asks the browser's own rule matcher about a list of must-allow and must-block addresses. | Built again with the review fixes (shared browser helper, a wait for the downloaded lists, an offline test of the corpus in CI). See `CHANGELOG.md`, Unreleased. |
| `d8cce28`, `5e6f6cc` | Compressed list payloads in storage. | Built again in two steps. Step 1 (read compressed, write plain) is merged (#55). Step 2 (turn the compressed writes on) is for a later release than step 1; see the risks in #55. |
| `bd0c24c`, `c3794ec`, `d020f3c` | Spotify: the switch-off proof, one docs line, a drift alarm. | Wait for owner decision 44 (the Spotify port edits the release gate and is on by default with no signed-in test). |
### 0b. Fake replies: check in real Chrome

The owner said yes to decisions 26 to 29 on 2026-12-01. The fake replies are on by default.

- [ ] Run `scripts/chrome-live.mjs --only B,F` before a release and look at `B-cnn-loop`, `B-cnn-fake`, `B-cnn-fake-off` and `F-cnn-fake-allow` (last run on 2026-12-01: all PASS).
- [ ] The owner, optional: open a cnn.com article in the signed-in Chrome with this build. In DevTools, Network, filter `brightline`: after the first second, no new request shows. Then try the popup on cnn.com again (the PR 30 popup report of 2026-11-23).
- [ ] Remove the UNVERIFIED marks that a run on the owner's PC proved (UA1 to UA7 in `docs/proposals/stand-ins.md`).

### 1. Test 0.3.6 by hand

- [ ] Test in your own Chrome, with `adgecko-0.3.6.zip` or the unpacked `main`:
  - YouTube: a video starts; menus, Share and Save open after an "Experiencing interruptions?" toast; a premiere page is not reloaded.
  - Twitch (live stream) and Kick.
  - One news site, Gmail, GitHub and one React site: the page is complete and ad boxes are hidden.
  - Clipboard guard: a copy on an ordinary site gives plain text; Ctrl+C on your own selection works.
  - Popup: **Fix this site**, **Allow this site**, **Block again**, **Undo fix**.
- [ ] If a test fails: roll back to v0.3.5 (`CHANGELOG.md`, section 0.3.5, "Roll back") and record the failure here.
- [ ] After the tests, remove the UNVERIFIED marks that the tests proved.
- [ ] The weekly uBlock Origin drift job runs for the first time with explicit permissions on Monday. Look at its result.

### 2. Owner decisions

The numbers 1 to 25 are the numbers in `docs/review-2026-11-16/RESULTS.md`, section "Owner decisions open". That file has the details. The numbers from 26 on belong to `docs/proposals/stand-ins.md` (fake replies and stand-in files), section 4.

| No. | Decision | State |
|---|---|---|
| 1 | Apply the Kick corrections in `docs/proposals/kick-0.3.5-fixes.patch`? | Done on 2026-11-20 (PR 26). Test on kick.com in real Chrome. |
| 2 | Accept the content pins in `scripts/frozen-pins.json`. | Done in 0.3.6. Confirm. |
| 3 | Master switch: must it also stop the `ubo-youtube` ruleset? | Yes (Option A), on 2026-11-27. Done in 0.3.8 (PR 33). Test in real Chrome. |
| 4 | YouTube players that are embedded in other websites. | Covered since 0.3.12 (the owner asked for better YouTube blocking on 2026-12-07): the uBlock Origin layer runs in `/embed/` frames. Test in real Chrome. |
| 5, 7 | EasyList licence option (CC BY-SA 3.0 or GPL-3.0-or-later). The project `LICENSE` in the zip. | Done on 2026-11-20 (PR 23): GPL-3.0-or-later; `LICENSE` ships as `src/LICENSE.txt`. |
| 6 | Peter Lowe list terms ("non-commercial"). | Open since 0.3.4. |
| 8 | Cross-list `@@` exceptions. | Recommendation: keep the same-host rule and add a note to the docs. |
| 9, 19 | Cosmetic storage layout. Repack `cosmetic-rules.json` and measure the storage budget. | The budget was measured: see item 3 below. The repack is not committed. |
| 10 | Pop-up guard for links, forms and child frames. | Not changed. Documented as out of scope. |
| 11, 12 | Release gate tests in parallel. A reproducible zip with Windows `tar.exe`. | The gate stays serial. Only the Info-ZIP path is reproducible. |
| 13, 14, 15 | Clipboard guard: plain-text copies on ordinary sites, the 500 ms timing limit, the two limits that stay. | In 0.3.6. Accept or change. |
| 16 | `ubo-youtube-network.json` blocks `ads.youtube.com`, which the stream-host registry lists. | Done on 2026-11-20 (PR 22): a named exception in the test. |
| 17, 22 | YouTube with the uBlock Origin layer: a toast with plain text is not hidden; CSS rules for more ad nodes. | 22: done in 0.3.12 for the nodes that EasyList and AdGuard hide (Shorts ad card, mobile companion ad, shopping and merchandise shelves). The nodes inside `#player-ads` are left alone. 17: open. |
| 18 | Feed: no serial reset when a kill is released. | Accept. |
| 20 | The second, one-shot alarm `gecko-refresh-retry`. The 2026-11-02 decision named one alarm. | In 0.3.6. Confirm. |
| 21 | The order of `document_start` scripts was measured only in headless Chromium. | Measure in Chrome on the PC. |
| 23 | The list `REGIONAL_WILDCARD_BASES` (12 entries) in `scripts/build-psl-subset.mjs`. | Check. |
| 24 | Upstream defect in TwitchAdSolutions 1.55: the ad tracking-URL rewrite has no effect. | Gone in 0.3.11: the vaft file replaces the tracking URLs, and `test/twitch-playlist.test.js` checks it. |
| 25 | `src/vendor/LICENSE-uBlock.md` shows `deno run -A` for the sync. | Not changed, because the file ships in the zip. |
| 26 | Change the frozen `scripts/release-gate.sh` for Part A (fake replies): `docs/proposals/gate-fake-replies.patch`. | Yes, on 2026-12-01. The patch is applied. |
| 27 | Fake replies on by default, with the stage A1 table only (3 brightline hosts on cnn.com, discoveryplus.com, hbomax.com). | Yes, on 2026-12-01. On by default. |
| 28 | Put `fakeReplies` in the popup `FIXABLE` list. | No (the recommended answer), on 2026-12-01. **Allow this site** turns it off for one site. |
| 29 | Reply body for one-argument lines. | Empty body, status 200 (the recommended answer), on 2026-12-01. |
| 30 | Widen the reply table: stage A2 (8 hosts, 428 page domains), stage A3 (3 hosts, 47 page domains, needs a gate exemption). | Open. Recommended: A2 after stage A1 ran in a release; A3 not now. |
| 31 | Build Part B (stand-in files) after Part A? | Open. Recommended: the measurement PR (PR 5 of the plan) now; decide later. |
| 32 | Change the frozen gate for Part B: `docs/proposals/gate-stand-ins.patch`. | Open. Only after PR 5 settles U1, U3 and U11. |
| 33 | Add `optional_host_permissions` `http://*/*`, `https://*/*`. | Open. |
| 34 | Stand-in files off by default. | Open. Recommended: off. |
| 35 | Copy uBlock Origin resource files (media, shims). | Open. |
| 36 | `use_dynamic_url` for the stand-in files. | Open. Decide after PR 5 measured U2 and U8. |
| 37 | Call `permissions.remove` when the stand-in switch goes off. | Open. |
| 38 | Gate tracker-name scan for the shims: an exemption by path and SHA-256. | Open. |
| 39 | `redirect=` on hosts that Adgecko does not block today (122 filters). | Open. Recommended: no. |
| 40 | Exclude the stream-site pages from every stand-in rule. | Open. Recommended: yes. |
| 41 | `google-ima.js` on `imasdk.googleapis.com` (116 filters). | Open. Stage 3 only. |
| 42 | Hold the stand-in rules as session rules that the worker adds from a packed file. | Open. |
| 43 | Change the frozen `scripts/release-gate.sh` for concern M6: `docs/proposals/gate-cleanup.patch` (the Twitch conflict version from `scripts/vendor-pins.json`, one `mktemp` folder for the scratch files, four PASS lines with no check removed or made SKIP, old comments). Notes: `docs/proposals/gate-cleanup.md`. | Open. Recommended: yes. Then change the texts in section 5 of the note, and run the full gate once. After 0.3.11 the patch no longer applies (the gate names the vaft file); make it again first. |
| 44 | Replace the frozen Twitch stream script: `src/vendor/vaft.user.js` (vaft 68.19.1 of the fork `Helli24/TwitchAdSolutions`) for `src/vendor/video-swap-new.user.js`, which is removed. With it: the new frozen pin, the file names and fixed texts of the gate, and the package cap of the gate from 8,000,000 to 8,500,000 bytes. | Yes, on 2026-12-07 (#58, released in 0.3.11). The owner's report of 2026-12-07 asks for the switch; the owner approved it after the live record of that day. |
| 45 | Pack the list filters with a URL pattern as URL rules, with three more uBlock Origin lists (filters, unbreak, quick fixes) and the EasyList notification filters as sources for these rules only, and raise the package cap of the frozen `scripts/release-gate.sh` from 8,500,000 to 11,000,000 bytes. | Yes, on 2026-12-08 (the owner chose "Add lists, raise limit to 11 MB"; released in 0.3.17). |
| 46 | Ship this project's own exceptions list (`scripts/adgecko-exceptions.txt`, a new source of `scripts/url-rule-sources.json`): exceptions only, each on the owning site's pages only. First 3 lines from the popular-site check of 2026-12-08 (`docs/popular-sites-check-2026-12.md`). | Yes, on 2026-12-08 (the owner chose "Yes, merge and release"; released in 0.3.20). |
| 47 | Add HaGeZi "Fake" (scam shops, fake streaming sites, subscription traps; about 10,100 hosts, 10,093 not blocked yet, none among the 10,000 most visited sites; GPL-3.0; same host as HaGeZi Pro mini) to the threat tier. | Yes, on 2026-12-08 (the owner chose "Yes, add it"; released in 0.3.21). Notes: its sources include no phishing feed by name (decisions 13 and 18b), but they are aggregated. |
| 48 | From the outside review of 0.3.27: (a) the package size, (b) `src/rules/threat-snapshot.json` in the package, (c) Chrome's parsed lists in `storage.local`, (d) the old draft pull requests. | Decided by the owner on 2026-12-09 and done in 0.3.29: (b) the snapshot is not packed, which also gives (a) 0.76 MB of room under the 11 MB limit; (c) the lists are in IndexedDB (`src/general/list-store.js`); (d) #51 is closed and #63 is in the release. Open: the Android drafts #18, #19, #28 and #29 (nothing replaced them): go on, or close. |
| 49 | Commit a full upstream list repack into `src/rules/` and adjust the non-IDB `test/final-storage-budget.test.js` 9,000,000 B cap (Chrome 0.3.29+ stores `listData:*` in IndexedDB). | Done on 2026-12-25 with the owner's yes to step 1 of the blocking audit; the cap stayed (peak 8,785,399 bytes). Before: open (2026-12-18 scratch measurement). With Phase 3 dedup + `compactLimits`, a Dec 18 repack is `10,686,299` B (`313,701` B under 11 MB; `19,448/30,000` static rules; `packed-cross.json` `105,006` B), but the legacy non-IDB storage-budget test peaks at `9,127,739` B (> `9,000,000` B test cap; 1.36 MB below Chrome's `10,485,760` B quota). |
| 50 | Drop `peter_lowe` vs keep both `hagezi_pro_mini` and `peter_lowe`. | Open (2026-12-18 scratch measurement; complements decision 6 on non-commercial terms). Dropping `peter_lowe` saves only `15,502` B (`10,670,797` B package) and `-11` static rules, while losing `664` unique domains (`494` whole, `170` site-3p). |
| 51 | Enable `easyprivacy: "all"` in `scripts/url-rule-sources.json`. | Done on 2026-12-25 with the owner's yes to step 2 of the blocking audit, together with a package limit of 12.5 MB in `scripts/release-gate.sh`. Rules that match `leave_out` are not used. Package with step 5: 11,788,534 bytes; `general-network.json` has 27,293 rules of the 30,000 that the browser guarantees. Before: open (2026-12-18 scratch measurement). Adds `+8,527` URL rules (`27,975/30,000` static total) and `+942,579` B (`11,628,878` B package — exceeds the 11 MB cap by `628,878` B); passes `dnr-corpus` (228/228) and newly blocks 3 of 7 additional audit tracker probes (`facebook.com/tr`, `snap.licdn.com`, `redditstatic.com/ads/pixel.js`). |
| 52 | Support `$removeparam` via MV3 `redirect.transform.queryTransform.removeParams`. | Open (2026-12-18 scratch + live Chromium 159 measurement). 42 grouped rules (`10,531` B) from cached lists, but live Chromium 159 `testMatchOutcome` and real navigation proved MV3 `queryTransform` silently skips hosts outside `host_permissions`. Requires `<all_urls>` host permissions plus editing frozen `scripts/release-gate.sh` §2 action allowlist (`redirect`). |
| 53 | `src/guards/popups.js` default `on = true` before async `flags.js` IPC and `about:blank` / `noopener` tightening. | Open (2026-12-18). Holding `on = true` before IPC narrows startup race on allowed sites at the cost of false-positive blocks on early OAuth/payment popups; tightening `about:blank` / `noopener` trades pop-under coverage against legitimate SSO/checkout windows. |
| 54 | Frozen files (`src/vendor/vaft.user.js`, `src/kick.js`, `scripts/frozen-pins.json`, `scripts/release-gate.sh`) and `gorhill/uBlock` `1.75.0` -> `1.77.4` bump. | Open (2026-12-18). All frozen files remain untouched; uAssets commit was synced with zero functional drift while keeping the pinned uBlock Origin tag. |

Older decisions that are open:

- [x] Block the Twitch ad host `ads.twitch.tv`. Done on 2026-11-20 (PR 24). Test Twitch in real Chrome.
- [x] The vendored Twitch script has an archived upstream: stay, move to a maintained fork, or own the code (`CONCERNS.md`, H3). Moved to a maintained fork in 0.3.11 (the owner's request of 2026-12-07, owner decision 44).
- [ ] The signed threat feed: the feed host (D-1) and the signer (D-7), or a record that the feed stays off.
- [ ] Ideas that are not built: **Allow this site** also allows third-party frames on that page; a default allow list for checkout and login helpers; path filters and generic URL filters.
- [x] Remove `src/rules/cosmetic-sample.json` (172,666 bytes, no reader) from the zip (`CONCERNS.md`, H2). Done on 2026-11-20 (PR 25).

### 3. Before the next list repack

- [x] Storage budget measured on 2026-11-16 (lists downloaded at 20:28 UTC, scratch repack, not committed): peak 8,155,204 bytes. The test limit is 9,000,000 bytes (headroom 844,796) and the quota is 10,485,760 bytes (headroom 2,330,556). The test passed.
- [x] Storage budget measured again on 2026-12-02 (lists downloaded at 07:55 UTC, scratch repack of `main` at `3e9f2dc`, not committed): peak 8,236,651 bytes. Headroom to the test limit: 763,349 bytes. Headroom to the quota: 2,249,109 bytes. The test passed.
- [x] Storage budget measured again on 2026-12-08 (the pack of 0.3.17, lists read at 04:27 UTC): peak 8,103,224 bytes. Headroom to the test limit: 896,776 bytes. Headroom to the quota: 2,382,536 bytes. The test passed. Package after this pack: 10,306,742 bytes of the 11,000,000 byte cap (headroom 693,258). The public-suffix data was not refreshed in this pack.
- [x] Scratch repack and storage budget measured on 2026-12-18 (not committed, with Phase 3 dedup + `compactLimits`): 66-file package `10,686,299` bytes (headroom `313,701` bytes under 11,000,000; `packed-cross.json` `105,006` bytes; `19,448/30,000` static rules; `-58,266` bytes in `general-network.json` vs pre-dedup). Non-IDB fallback `test/final-storage-budget.test.js` peak `9,127,739` bytes (exceeds `9,000,000` test cap by `127,739` bytes; `1,358,021` bytes below Chrome's `10,485,760` quota; Chrome 0.3.29+ uses IndexedDB for `listData:*`).
- [x] Repack of 2026-12-25 (lists read that day): peak 8,785,399 bytes. Headroom to the test limit: 214,601 bytes. The test passed. Package: 10,888,070 bytes. The test needs a copy of each list of `SOURCES` in the cache, so copy `filters/adgecko.txt` and `filters/adgecko-exceptions.txt` there as `adgecko_own.txt` and `adgecko_allow.txt`; without them it is skipped.
- [ ] Before each later repack: run `python3 scripts/pack-filter-lists.py`, then run `test/final-storage-budget.test.js` with the full list cache, and record the peak here.
- [ ] Refresh the public-suffix data with `scripts/build-psl-subset.mjs` at each repack. Last refresh on 2026-12-25: Public Suffix List `VERSION 2026-12-23_14-22-00_UTC`, commit `fb7b2f6c`, plus 7 multi-tenant cloud parents and `com.be` (128 platforms). No host of the packed rules is newly refused.
- [ ] Look at the package size after each repack. Now (2026-11-20, `main` at `40948cc`, after the removal of `cosmetic-sample.json`): 7,646,955 bytes (headroom 353,045).
  - On 2026-12-02 (the 65 files of the list that `scripts/lib/package_files.py` derives, bytes as committed with LF): `main` at `3e9f2dc` 7,826,822 bytes (headroom 173,178). With the PSL refresh of 2026-12-02: 7,827,963 bytes (headroom 172,037). The scratch repack of 2026-12-02 (not committed, old PSL): about 7,871,261 bytes (headroom about 128,739).

### 4. Keep an eye on

- [ ] The weekly uBlock Origin YouTube drift check (Mondays 06:00 UTC). A red run means that the upstream filters changed. Then follow `docs/UPDATING-DEPENDENCIES.md`.
  - Red since 2026-11-30: upstream uAssets `461b899` (2026-11-29) changed the payload; `ARG_PATCHES[0]` and `ARG_PATCHES[1]` of `scripts/sync-ubo-youtube.mjs` matched nothing. 0.3.8 ships the filters of 0.3.7. PR 45 (merged 2026-12-02) has the new patches and a sync to uAssets `1a9e21a`; the live run passed YouTube with it. Open: see the next drift run green, then YouTube in the signed-in Chrome.
- [ ] Twitch ad changes. No upstream correction will come for the vendored script.

### 5. Later

- [ ] **Make Adgecko faster and lighter.** Asked for by the owner on 2026-12-23, not started. Its own session: first measure page load time, CPU and memory with and without Adgecko, then bring the owner a ranked plan. Change nothing before the owner approves it.
  - Start it only when no other session tests on the same PC. Other work distorts the numbers.
  - First numbers, from the blocking audit of 2026-12-23: 10 pages added up took 28.8 s without a blocker, 16.5 s with Adgecko and 15.2 s with uBlock Origin Lite.
- [ ] **Chrome Web Store:** nothing was submitted. Read [docs/STORE-REVIEW-NOTES.md](docs/STORE-REVIEW-NOTES.md) first.
- [ ] Not covered today: YouTube Studio, YouTube TV, and ads that are part of the video. YouTube Music and YouTube Kids are covered since 0.3.13 (the owner's choice of 2026-12-07); test them in real Chrome.
- [x] Correct the header comment of `src/youtube.js` (lines 4 to 8). The owner let the agent decide on 2026-11-27. Done in PR 32 (comment only).
- [x] Apply `docs/proposals/gate-deno-log.patch`. The owner approved it on 2026-11-27. Each gate run now has its own Deno log file.
- [ ] Work through `.planning/codebase/CONCERNS.md`. It is sorted by impact.
