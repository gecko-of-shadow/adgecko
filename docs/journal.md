# Journal: what works and what doesn’t

What we saw on Twitch, YouTube, Kick and other websites, and what came of it. Newest first within each site.

**Result**

- ✅ **Works.** Tested, and in Adgecko.
- ❌ **Doesn’t work.** Tried and failed, or made things worse. Read these before trying the same idea again.
- 🔍 **Behaviour.** How the site itself acts. Nothing to fix by itself.
- ⏳ **Open.** Not solved, or not checked yet.

Sites change without notice, so each line is true for its date. Unless a line says otherwise, the test browser was not signed in.

## Twitch

| Date | What we saw | Result | Proof |
|---|---|---|---|
| 2026-12-27 | After about a minute in a hidden tab Chrome held back the page’s timers: not one in 200 s after the stream had stopped. Messages from the player’s worker still came each second. | 🔍 Behaviour | [Twitch pauses after Alt+Tab](../TODO.md#twitch-pauses-after-alttab) |
| 2026-12-27 | Playing at 1.1x to catch up with live: on a 60 Hz screen about 6 pictures a second are left out, at 240 Hz none. One jump inside the loaded video holds the picture for about 65 ms. | ✅ Works | [Section 15](twitch-ad-breaks-2026-12.md#15-stutter-while-catching-up-2026-12-27-for-0336) |
| 2026-12-24 | After a covered ad break the segment numbers were too high by one for each ad. Twitch’s player took itself for 10 s late, played at 1.03x for good and ran its buffer empty. Keeping the numbers from before the break ends it. | ✅ Works | [Section 14](twitch-ad-breaks-2026-12.md#14-out-of-sync-after-a-covered-break-2026-12-24) |
| 2026-12-24 | After a start on the recording: 1.1x until live is back. From 26 to 3 s behind in about 4 minutes, without a stop. | ✅ Works | [Section 14](twitch-ad-breaks-2026-12.md#14-out-of-sync-after-a-covered-break-2026-12-24) |
| 2026-12-24 | An ad has more segments than the live video of the same time: 16 for 15 in 30 s. The session with the ads counts them, and its clock is 0.2 to 0.4 s late for each ad (11 of 11 real breaks). | 🔍 Behaviour | [Section 14](twitch-ad-breaks-2026-12.md#14-out-of-sync-after-a-covered-break-2026-12-24) |
| 2026-12-24 | After “network error” (#2000) Twitch’s Play button does nothing, with and without Adgecko. A reload of the page helps. | 🔍 Behaviour | [Section 14](twitch-ad-breaks-2026-12.md#14-out-of-sync-after-a-covered-break-2026-12-24) |
| 2026-12-24 | While a stream waits for video, Twitch’s button still shows that it plays. The first click pauses it, the second one plays. | 🔍 Behaviour | [Section 14](twitch-ad-breaks-2026-12.md#14-out-of-sync-after-a-covered-break-2026-12-24) |
| 2026-12-24 | The directory was blank after a click from a channel: the search for the box of an ad card went up to the small player and hid the whole page. | ✅ Works | [Changelog](../CHANGELOG.md) |
| 2026-12-23 | Sending Twitch’s player the word that its own Play key sends: a stream that stopped in a background tab starts again there. | ✅ Works | [To do](../TODO.md#twitch-pauses-after-alttab) |
| 2026-12-23 | Calling the page player’s `play()`, or only loading the stream again, in a background tab. | ❌ Doesn’t work | [To do](../TODO.md#twitch-pauses-after-alttab) |
| 2026-12-23 | Telling a pause by the viewer from a stop by looking at the video: Twitch throws the video away in both cases. | ❌ Doesn’t work | [To do](../TODO.md#twitch-pauses-after-alttab) |
| 2026-12-23 | A stream that stops in a background tab stays stopped until the tab is opened again, with and without Adgecko: Twitch’s player starts a stream only in a tab that is on the screen. A failed request or a reload of the player after an ad break is enough. | 🔍 Behaviour | [To do](../TODO.md#twitch-pauses-after-alttab) |
| 2026-12-22 | A channel opens with an ad, has no public recording, and no stream was prepared: about 34 s until the live picture, over a minute in a long break. | ⏳ Open | [To do](../TODO.md#twitch-a-channel-without-a-recording-opened-before-a-stream-is-prepared) |
| 2026-12-22 | A break for the whole channel reaches every stream that is being read, prepared or not. One that was read once and then left alone is still clean: 16 of 16 channels. | 🔍 Behaviour | [Section 13](twitch-ad-breaks-2026-12.md#13-breaks-in-the-first-minutes-and-the-first-picture-2026-12-22-for-0332) |
| 2026-12-22 | A 3-minute break soon after the start on a channel without a recording: prepared streams keep the ads away, but the picture pauses for 4 s and 2 s. | ⏳ Open | [To do](../TODO.md#twitch-a-channel-without-a-recording-opened-before-a-stream-is-prepared) |
| 2026-12-22 | The start from the recording and from a prepared stream in a signed-in Chrome: first picture after 1.1 to 2.0 s on 5 of 5 channels. | ✅ Works | [Section 13](twitch-ad-breaks-2026-12.md#13-breaks-in-the-first-minutes-and-the-first-picture-2026-12-22-for-0332) |
| 2026-12-22 | Twitch’s player stops by itself: video gone, paused, no ad and no message. Seen in two test browsers at nearly the same moment, one on an ad-free channel. | ⏳ Open | [To do](../TODO.md#twitch-a-channel-without-a-recording-opened-before-a-stream-is-prepared) |
| 2026-12-22 | A short stop of 3 s without an ad: Twitch’s newest segment came 4 to 5 s late in every stream of that channel at once. The broadcast itself was late. | 🔍 Behaviour | [Section 13](twitch-ad-breaks-2026-12.md#13-breaks-in-the-first-minutes-and-the-first-picture-2026-12-22-for-0332) |
| 2026-12-22 | The mark for the end of a stream (`EXT-X-ENDLIST`) in a playlist that goes on: Twitch’s player ignores it. | 🔍 Behaviour | [To do](../TODO.md#twitch-a-channel-without-a-recording-opened-before-a-stream-is-prepared) |
| 2026-12-22 | The same break in the first 35 to 40 s after the click, on a channel without a recording: nothing is free of ads yet, and the picture stops for up to about 30 s. | ⏳ Open | [To do](../TODO.md#twitch-a-channel-without-a-recording-opened-before-a-stream-is-prepared) |
| 2026-12-22 | An ad break in the first seconds, before any stream is prepared: going on from the recording keeps the picture moving. The last 20 to 30 s play again. | ✅ Works | [Section 13](twitch-ad-breaks-2026-12.md#13-breaks-in-the-first-minutes-and-the-first-picture-2026-12-22-for-0332) |
| 2026-12-22 | Which kind of player gets an ad at the start changes from minute to minute: at 19:32 UTC only Twitch’s own page player, 12 minutes later all kinds. | 🔍 Behaviour | [Section 13](twitch-ad-breaks-2026-12.md#13-breaks-in-the-first-minutes-and-the-first-picture-2026-12-22-for-0332) |
| 2026-12-22 | Changing the other details of the stream request (14 variants on 14 channels) to avoid the ad at the start. | ❌ Doesn’t work | [Section 13](twitch-ad-breaks-2026-12.md#13-breaks-in-the-first-minutes-and-the-first-picture-2026-12-22-for-0332) |
| 2026-12-22 | Preparing a stream while the channel’s card is on the screen: first picture 1.6 to 1.9 s after the click, on 10 of 10 channels. | ✅ Works | [Section 12](twitch-ad-breaks-2026-12.md#12-channels-in-view-a-session-prepared-before-the-click-2026-12-22) |
| 2026-12-22 | Joining two streams by their clocks lost 2 s of video, because the clocks can differ by up to 2 s. | ❌ Doesn’t work | [Section 12](twitch-ad-breaks-2026-12.md#12-channels-in-view-a-session-prepared-before-the-click-2026-12-22) |
| 2026-12-22 | Joining them by Twitch’s own segment number (`TWITCH-LIVE-SEQUENCE`), which is the same in every session. | ✅ Works | [Section 12](twitch-ad-breaks-2026-12.md#12-channels-in-view-a-session-prepared-before-the-click-2026-12-22) |
| 2026-12-21 | A channel opens with an ad: starting from Twitch’s recording of the running stream. It had no ad on 29 of 41 such channels and ends 4 to 13 s behind live. | ✅ Works | [Section 11](twitch-ad-breaks-2026-12.md#11-a-first-visit-in-an-ad-the-recording-of-the-running-stream-2026-12-21) |
| 2026-12-21 | A “discontinuity” mark or a jump in the segment numbers at the change from recording to live: the player leaves a hole and can stop. | ❌ Doesn’t work | [Section 11](twitch-ad-breaks-2026-12.md#11-a-first-visit-in-an-ad-the-recording-of-the-running-stream-2026-12-21) |
| 2026-12-21 | After an ad, Twitch’s live playlist tells each time 0.235 s too late. | 🔍 Behaviour | [Section 11](twitch-ad-breaks-2026-12.md#11-a-first-visit-in-an-ad-the-recording-of-the-running-stream-2026-12-21) |
| 2026-12-19 | Playback sometimes pauses for longer than expected after switching windows with Alt+Tab. Probably the line above. | ⏳ Open | [To do](../TODO.md#twitch-pauses-after-alttab) |
| 2026-12-16 | Reloading a channel that starts with ads: the stream of the page before is past its ad and can be used again. | ✅ Works | [Section 10](twitch-ad-breaks-2026-12.md#10-prerolls-at-a-reload-the-stream-of-the-last-visit-2026-12-16) |
| 2026-12-09 | Sound out of step with the picture after covered breaks: sound and picture had the same time stamps before and after (64 minutes, 5 breaks). The reported drift was not reproduced. | 🔍 Behaviour | [Section 9](twitch-ad-breaks-2026-12.md#9-after-a-covered-break-audio-and-video-and-the-distance-to-live-2026-12-09) |
| 2026-12-09 | Setting the page video’s speed to catch up with live: Twitch’s player sets it back at once. Holding the speed for up to 35 s after a break works. | ✅ Works | [Section 9](twitch-ad-breaks-2026-12.md#9-after-a-covered-break-audio-and-video-and-the-distance-to-live-2026-12-09) |
| 2026-12-08 | A stream session opened before a break, read once and then left alone, is free of ads at its next read in the break: 42 of 42. | ✅ Works | [Section 4](twitch-ad-breaks-2026-12.md#4-what-does-avoid-it-a-session-that-is-prepared-and-then-left-alone) |
| 2026-12-08 | A backup stream opened before the break and read every few seconds gets the ads too. | ❌ Doesn’t work | [Section 3](twitch-ad-breaks-2026-12.md#3-what-does-not-avoid-a-break) |
| 2026-12-08 | No account, no cookies, a new device id, other player types, other platforms, or audio only: all got the ads. | ❌ Doesn’t work | [Section 3](twitch-ad-breaks-2026-12.md#3-what-does-not-avoid-a-break) |
| 2026-12-08 | A break is on for the whole channel for 60 to 180 s, and Twitch gives no warning. | 🔍 Behaviour | [Section 2](twitch-ad-breaks-2026-12.md#2-how-a-break-reaches-a-viewer) |

## YouTube

| Date | What we saw | Result | Proof |
|---|---|---|---|
| 2026-11-27 | A video opened directly can wait 4 to 12 s before it plays. YouTube’s server tells the player to wait (6 of 8 loads with Adgecko, 0 of 8 without). | 🔍 Behaviour | [Slow start](youtube-slow-start.md) |
| 2026-11-27 | Setting that wait to 0: the player asks for video in a fast loop, and starts get slower (5 to 9 s). | ❌ Doesn’t work | [Slow start](youtube-slow-start.md#fixes-that-were-examined-and-not-made) |
| 2026-11-20 | Is 0.3.7 slower than 0.3.6? No. One click on a related video took 2.4 s against 2.3 s, within the noise. | 🔍 Behaviour | [A/B test](youtube-ab-test-2026-11-20.md) |
| 2026-11-20 | On a signed-in account a video can stay black for 6 to 21 s when YouTube refuses all fallback steps. | ⏳ Open | [Changelog, 0.3.7](../CHANGELOG.md#037-2026-11-20) |

## Kick

| Date | What we saw | Result | Proof |
|---|---|---|---|
| 2026-12-22 | No measurement of live ads on Kick is recorded yet. An ad in the player is skipped only when the player can seek back to the stream without a long rewind. Otherwise it plays. | ⏳ Open | [How it works](how-it-works.md#kick) |

## Other websites

| Date | What we saw | Result | Proof |
|---|---|---|---|
| 2026-12-25 | One click, one destination (trial): an ad window that a script opens beside the clicked link is not opened, or closed, also from a host on no list. In a test browser 29 of 29 tricks fail (3 before) and 22 of 22 wanted pages open. A tab with a Clickadu address closes. | ✅ Works | [`test/popup-guard-one-click.test.js`](../test/popup-guard-one-click.test.js), [`test/clickadu.test.js`](../test/clickadu.test.js) |
| 2026-12-25 | 144 real pages in a test browser: 129 requests that uBlock Origin would stop still go out, before 684, on 43 pages instead of 99. No cookie notice or bot check lost its script. Visible ad boxes: no change (111 and 110). | ✅ Works | [Audit](blocking-audit-2026-12.md) |
| 2026-12-25 | A window that opens empty and gets the ad’s address 0.3 s later went past the pop-up guard. The guard now asks which page shows up in it, and closes it when it is another site. A receipt or print window stays. | ✅ Works | [`test/popup-guard-made-links.test.js`](../test/popup-guard-made-links.test.js) |
| 2026-12-25 | A click on an ordinary link (same tab) still opens an ad window: 9 of 10 tricks. A trial that closes the window beside the clicked link stops 6 of them, but also closes the shop of a link that opens the shop by script without stopping its own address. Not built in. | ⏳ Open | [How it works](how-it-works.md) |
| 2026-12-25 | Pop-ups through made links, forms, an invisible link over the page, a second window and a page that goes to an ad behind the new window: 12 of 13 tricks fail in a test browser, before 6. The 6 windows that a visitor wants still open. Not yet seen in an everyday Chrome. | ✅ Works | [`test/popup-guard-made-links.test.js`](../test/popup-guard-made-links.test.js), [`block-bench-popups.mjs`](../scripts/block-bench-popups.mjs) |
| 2026-12-25 | Chrome opens one window for each click. When a page uses it for an ad, the clicked link opens nothing, with and without Adgecko. Closing the ad’s window is not enough: it now shows the link. | 🔍 Behaviour | [`block-bench-popups.mjs`](../scripts/block-bench-popups.mjs) |
| 2026-12-25 | A page sends itself to an ad 1.5 s after it opens, without a click. Stopping that would also stop log-ins and short links. | ⏳ Open | [`block-bench-popups.mjs`](../scripts/block-bench-popups.mjs) |
| 2026-12-25 | uBlock Origin’s list of scam pages asks for a check every 5 days (header `Expires`). Adgecko now checks it daily; an unchanged list costs one short answer. | ✅ Works | [`test/list-refresh.test.js`](../test/list-refresh.test.js) |
| 2026-12-25 | Two list forms that Adgecko could not read: a tracker host with only its owner’s sites excepted (`adobedtm.com`), and pings to other sites. With 61 more rules it misses 3.9% instead of 4.7% of the same recorded requests. | ✅ Works | [`test/url-rules.test.js`](../test/url-rules.test.js) |
| 2026-12-25 | A page that opens an ad with your click, and the link too: Chrome allows one window for each click, so an ad that comes first takes the place of the link’s new tab. The ad’s window now shows the link. | ✅ Works | [How it works](how-it-works.md) |
| 2026-12-25 | Closing the extra window of a click also closes a shop’s coupon window beside its link. No sign tells the two apart, so the menu offers to open or allow it. | 🔍 Behaviour | [To do](../TODO.md#pop-ups-in-0335-and-0336) |
| 2026-12-25 | A window that the page cut loose (`opener = null`) cannot be closed by that page any more once a website shows in it (Chromium 159). Its own content script can close it, so the worker tells it to. | ✅ Works | [To do](../TODO.md#pop-ups-in-0335-and-0336) |
| 2026-12-25 | With two automated clicks in less than about a second, an extra window can stay open: the browser slows the timers of a page that is behind another one. | ⏳ Open | [To do](../TODO.md#pop-ups-in-0335-and-0336) |
| 2026-12-25 | EasyPrivacy’s address rules in the package (`facebook.com/tr`, `google.com/ccm`), without about 500 that touch cookie notices, bot checks, log-ins or players. Of 26,949 recorded requests that uBlock Origin blocks, Adgecko now misses 4.7% instead of 9.2%, and it blocks nothing more that uBlock Origin lets through. | ✅ Works | [`test/url-rules.test.js`](../test/url-rules.test.js), [audit](blocking-audit-2026-12.md) |
| 2026-12-25 | uBlock Origin’s lists take back blocks that break sites, but the browser never downloads those lists: each list refresh blocked 55 of the 137 hosts again (`piano.io`, `t.co`, `optimizely.com`). The packed file now carries their cancel lines. With the same lists 1 host is left. | ✅ Works | [`test/unbreak-cancels-live.test.js`](../test/unbreak-cancels-live.test.js), [audit](blocking-audit-2026-12.md) |
| 2026-12-23 | One silent list server stopped the whole first download: Chrome ended the extension’s worker, and no list was stored. Giving up after 15 s and asking a second address brings all lists in within 26 s. Reproduced in a test browser, not yet confirmed in an everyday Chrome. | ✅ Works | [Own-page check, section 5](own-page-check-2026-12.md#5-outdated-blocks) |
| 2026-12-23 | Freed hosts in an everyday Chrome: the sign-in page from the line below was still broken in the first try. The outdated blocks go only when every list has arrived, and a failed or cut-off download waited for hours. | ❌ Doesn’t work | [Own-page check, section 5](own-page-check-2026-12.md#5-outdated-blocks) |
| 2026-12-23 | The packed copy of the lists went on blocking hosts that the lists had dropped (4.5% of the packed hosts after 15 days, one sign-in page among them). Switching the packed domain rules off once newer lists are in frees them, and the listed ad hosts stay blocked. | ✅ Works | [Own-page check, section 5](own-page-check-2026-12.md#5-outdated-blocks) |
| 2026-12-23 | After a restart of the test browser, all packed rules that were switched off were on again. The extension now remembers them and switches them off within 6 s. | 🔍 Behaviour | [Own-page check, section 5](own-page-check-2026-12.md#5-outdated-blocks) |
| 2026-12-23 | The exception list in the built extension, in a test browser: all 12 pages load all their own files. The three hosts that were tried from another site stay blocked there. | ✅ Works | [Own-page check, section 4](own-page-check-2026-12.md#4-the-fix-exceptions-that-arrive-without-a-release) |
| 2026-12-23 | 13 sign-in pages and dashboards were blank or lost their layout, because a list made for DNS blockers names the page’s own address. An exception for that address on its own page repaired the 12 it was tried on. Their separate trackers stayed blocked. | ✅ Works | [Own-page check](own-page-check-2026-12.md) |
| 2026-12-23 | An exception line in Adgecko’s live list of blocks: installed versions reject the whole file, so exceptions need a file of their own. | ❌ Doesn’t work | [`test/own-list.test.js`](../test/own-list.test.js) |
| 2026-12-14 | An ad network loads its ads from a new backup host that no list names yet. Hiding its boxes by the name that it gives them still works then. | ✅ Works | [Changelog, 0.3.30](../CHANGELOG.md#0330-2026-12-14) |
| 2026-12-08 | 181 popular home pages: one was broken by a block list (a site’s own data host). It is lifted on that site only. | ✅ Works | [Popular sites check](popular-sites-check-2026-12.md) |

## Adding a line

1. Add it at the top of the site’s table: date, what was seen, result, proof.
2. Link the proof: a measurement, a test or a recording. Without one, the result is ⏳ Open.
3. Keep lines that turned out wrong. Add a new line that says what changed.
4. This page is public: no names of channels or people, no addresses, no links to private files.
