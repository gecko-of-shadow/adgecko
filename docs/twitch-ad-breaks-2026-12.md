# Twitch ad breaks: what was measured on 2026-12-08

This is the record behind the break pool in `src/twitch-vendor-prelude.js`. It says how Twitch brings a midroll to a viewer, which ideas do not avoid it, and which one does. `test/twitch-break-pool.test.js` holds a model of these rules.

## 1. How it was measured

- Place: a test browser on the owner's PC (Chrome 158), not signed in, one home connection.
- Part 1, raw requests: no player. A script asked Twitch for stream sessions as the Twitch web player does (access token from `gql.twitch.tv`, master playlist from `usher.ttvnw.net`, then the media playlist each few seconds) and wrote down each new segment and each ad marker. About 19 real ad breaks on 7 large channels, 03:20 to 04:25 UTC, and one more series on 4 channels with prerolls (section 4).
- Part 2, real player: the Twitch page with the vendored stream script and the prelude of this version loaded into the page (section 6). This is not an installed build.
- An ad is counted by the rules of the vendored script: an `#EXT-X-DATERANGE` line with `stitched-ad`, or a segment with an ad title.

## 2. How a break reaches a viewer

1. Twitch switches a break on for the whole channel, for a window of 60 to 180 s.
2. A stream session that is playing gets an ad pod. All playing sessions got it at the same moment.
3. A session that is first read inside the window gets its own pod, from that moment. So a new session during a break shows ads too, and its ads end later than the ads of the playing session.
4. After the window, new sessions are clean.
5. After a pod, the playlist lists the ad marker for 20 to 30 s more.
6. Twitch gives no warning: the ad marker comes with the first ad segments.
7. A session is the address of its media playlist. A second request for the master playlist with the same token makes a new session.

## 3. What does not avoid a break

Each of these got the ads, in each break where it was tried:

- No account, no cookies, no device id, or a new random device id.
- The request recipe of Streamlink (player type `embed`, platform `site`). A viewer with Streamlink sees a stream without ads because Streamlink cuts the ad segments out and waits. It does not get another stream.
- Each player type and platform that was tried: `site`, `embed`, `popout`, `autoplay`, `picture-by-picture`, `mobile_feed`, `thunderdome`, `frontpage`, `channel_home_live`, `dashboard`, with platform `web`, `android` or `ios`; low latency on and off; audio only; the v1 playlist address; the client ids of the TV and Android apps.
- A session that was opened before the break and read each few seconds (a "warm backup").
- About 1 warm session in 25 had no ads in a break. This was not repeatable for any form.

The access token said `server_ads: true` in each case.

## 4. What does avoid it: a session that is prepared and then left alone

A session that was opened before the break and read **one time**, and not again, answers its first read inside the break with a clean playlist: 15 segments, 30 s, up to the live edge, in each quality. That read starts the session's own pod: its second read has ads.

| Case | Clean first reads |
|---|---|
| One read before the break, same quality read in the break | 42 of 42 |
| One read before the break, another quality read in the break | 8 of 8 |
| Second read of the same session, 8 to 17 s later | 0 of 4 |
| Two reads before the break, 9 s apart | 4 of 8 |
| No read before the break | 8 of 8 in one series, 1 of 5 in another |

- Age: the 42 clean reads came from sessions that had waited 17 s to 11 minutes.
- In one break of 3 minutes, 12 sessions were read one after the other, one each 15 to 17 s. Each was clean. The playlists joined without a hole, and the segment numbers went on.
- A session that waits and a session that plays count their segments the same way (the same `#EXT-X-MEDIA-SEQUENCE` for the same segment time, within one segment).
- The segment files of such a playlist can be fetched for at least 17 s after the read.

So a pool of prepared sessions, each used one time, gives the live stream through a break. One read of 30 s each 6 to 26 s leaves no hole.

**How new a session can be.** The sessions that failed in the row "two reads before the break" were read less than about 10 s before the break began. Of two sessions that were prepared 2 s before a break, one had ads. So a read in the last 10 s before a break makes a session count as playing.

**Channels with prerolls.** On 4 of 12 large channels that were scanned, each new session starts with an ad pod of its own (roll type `PREROLL`), also when the channel is in no break. Such a session is clean again after its pod: 24 of 24 sessions were clean at a second read about 110 s after they were opened. In one real midroll on such a channel, 6 of 6 of these sessions were clean at their third read, 0 to 43 s into the break, 6 minutes after they were opened. So on such a channel a session needs two reads before a break, the second after its own ad.

## 5. A second way: the recording of the running stream

On channels that save their streams (5 of 7), the recording (VOD) of the running stream grows while the stream runs. Its playlist had no ad marker through 5 breaks and was 0 to 12 s behind the live playlist, in 10 s segments. Chrome plays it in a plain video element. It does not exist on each channel. Since 2026-12-21 a first visit in an ad starts from it, in Twitch's own player (section 11).

## 6. The break pool with the real player

Method: an own Chrome window for each test (muted, 854 x 480), the prelude and the vendored script as page scripts before the page's code, and Adgecko's network blocks for the ad hosts. Each 2 s the test read the video element (time, buffer, height) and the notice element of the vendored script. A pause is counted when the video time stands still for 3 s or more. Some channels had a second window without the pool (the switch `gk.twitch.breakPool` = `off`) in the same break.

Breaks that began when the pool was ready:

| Break | Length with marker tail | Clean reads from the pool | Pauses of 3 s or more | Notice | Same break without the pool |
|---|---|---|---|---|---|
| A | 75 s | 11 | one, about 6 s | none | frozen 36 s, notice 52 s, then a player reload |
| B | 61 s | 9 | one, 4 s | none | frozen 22 + 6 + 6 + 4 s, notice 46 + 6 + 4 s |
| C | 48 s | 9 | none (two stops of 2 to 3 s) | none | no second window |
| D | 74 s | 12 | none | none | frozen 36 s, notice 51 s |
| E | 167 s | 20 (the whole pool) | two, 6 s and 4 s, in the first 20 s | none | no second window |
| F | 106 s | 16 | none | none | no second window |
| G | 64 s | 12 | one, 4 s | none | frozen 31 s, notice 41 s, then a player reload |
| H | 137 s | 20 (the whole pool) | two, 6 s and 8 s, in the first 45 s | none | frozen 100 s, then 4 s and 8 s, notice 134 s |

- A and B ran with a pool of 16 and a shortest gap of 8 s. C, D and E ran with 20 and 6 s. F, G and H ran with the code of this release.
- H was on a channel with prerolls: each of the 20 sessions gave its third read. On that channel each session counts its segments from its own start (the numbers were 61 to 107 apart from the player's), and the pool moved them to the player's numbers by the segment times.
- In each read the segment numbers of the pool playlist matched the player's numbers (in E they were one apart, which the player took).
- Why the pauses come. Twitch's player plays about 2 s behind the live edge. A pool playlist reaches to the live edge of the moment it is read, and the next one comes 6 to 9 s later, so the player's buffer runs empty just before it. The player then stops one time to fill its buffer (seen as a pause of 4 to 8 s), plays 8 to 15 s behind the live edge from then on, and does not stop again. The pause is about as long as the time between two pool reads, and that time grows with the length of the break: 20 sessions over 190 s is one read each 9.5 s. The other pauses came when the player changed its quality in the first seconds of a break: each quality change asks for a playlist of the new quality, and that is one more session.
- After a break the player was 8 to 11 s behind the live edge and caught up by itself at 1.03 times speed.
- The player's worker, and so the pool, stays over a player reload of the vendored script.
- A ninth break was running when the test was closed. Twitch told about 157 s of ads for it. In its first 30 s the pool gave 5 clean reads, and the picture paused one time for 12 s. What came after that was not seen.
- When the watched channel sent its viewers on to another channel, the pool dropped its sessions and made 20 for the new channel (break G was on that channel, 5 s after the pool was full).

Breaks that the pool did not cover:

- A break in the first minute after the channel was opened, 8 cases: no pool yet. The vendored script handled it as before: the picture stopped for 14 to 55 s with the notice. With the pool on or off there was no difference.
- One break 25 s after the channel was opened: the pool had 2 sessions. One was 2 s old and had ads; the other gave one read. Then the vendored script handled the rest (frozen 20 s; 14 s in the window without the pool).

Channels with prerolls, with the code of this release, 4 channels: the trial session was clean at its second read on each channel, and so were the 19 others (80 of 80). The pool was full 4.5 to 5 minutes after the channel was opened. Break H is the one midroll that was seen on such a channel with the real player.

### With 0.3.18: low-latency hints, an earlier start

What changed, and why. (1) Twitch's player asks for its master playlist with `fast_bread=true` (low latency). Then each media playlist ends with two `#EXT-X-TWITCH-PREFETCH` lines: the addresses of the next two segments, before they are finished. Raw requests on 2026-12-08: with `fast_bread=true` two such lines, without it none. The address of a segment (without its query) was the same in each session of a channel for the same segment number; only the playlists get the ads. In 0.3.16 the pool asked without `fast_bread` and took such lines out. Since 0.3.18 it copies the player's value and keeps them, so each pool read gives the player about 4 s more of live video. (2) The pool starts after 3 clean playlist requests of the player (about 6 s) instead of 10, and prepares two sessions at a time until it has 10. (3) A session read in the 12 s before a break is not used in that break.

Test, 2026-12-08 from 06:22 UTC, same method as above: three channels, each in two windows side by side, one with the 0.3.18 prelude and one with the 0.3.16 prelude. Two more windows opened two of the channels again each 100 s with 0.3.18, to catch breaks in the first minute.

| Break | Length with marker tail | 0.3.18: clean reads, pauses of 3 s or more | 0.3.16 in the same break |
|---|---|---|---|
| I | 154 s | 20, none | 20 reads, one pause of 6 s at the start |
| J | 108 s | 17, none | 19 reads, two pauses: 4 s at the start, 6 s at +63 s |
| K | 104 s | 15, none | 16 reads, one pause of 4 s at the start |

- Each pool read of 0.3.18 had the two hints. No notice and no player reload in any window.
- The pool was full 34 to 38 s after a channel was opened (0.3.16: 56 to 58 s).
- The first minute: the two extra windows opened their channels again about 40 times in 40 minutes. Two breaks came, both 1 s after an opening, on the same channel, while the windows that had been open longer on that channel had no break: Twitch gave the new viewer an ad pod of its own (labelled midroll, 4 ads). The pool had no session yet; the picture stopped for 87 and 56 s with the notice, as before. No break began 10 to 60 s after an opening, so the earlier start is shown by the model (`test/twitch-break-pool.test.js`) and by the time to a full pool, not yet in a real break.
- After the second of these breaks the console showed many short "ad break on" and "ad break over after 0 s" lines for about 15 s: the vendored script had found a clean backup, so clean and ad playlists came in turn. The picture was not changed by it. Fixed in 0.3.19: an ad playlist that lists only ads of the break that just ended, or a later ad of its pod (before the pod's end that Twitch told), starts no new break. The ids of the ads (`#EXT-X-DATERANGE:ID="stitched-ad-..."`) were the same in each session of the channel, also in sessions made with raw requests, so a pod has the same ids for every viewer.
- Later the same morning (from 08:02 UTC), four windows opened two channels again each 100 s, two as the same viewer each time and two as a new viewer (a new browser profile) each time:
  - A break began 23 s after an opening, in both windows of that channel. 0.3.18 had 7 sessions then and gave 7 clean reads through the break of 108 s; the picture paused one time, for 8 and 10 s, at +30 s. With 0.3.16 there was no pool at 23 s, so the picture would have stopped for the break (as in the 8 earlier cases of section 6).
  - A break 86 s after an opening (both windows of the other channel): 18 clean reads through 120 s, no pause.
  - With the code of 0.3.19, from 08:35 UTC: breaks 40 s and 81 s after an opening were covered (17 to 20 sessions; no pause, and one of 4 s). A break 24 s after an opening was covered from 13 sessions without a pause; one 19 s after an opening found only 3 sessions, and the picture stopped for 18 s and later 30 s. In two windows opened during a channel's break window, the vendored script handled the break, and more than 70 ad playlists of that pod afterwards started no new break (the fix of 0.3.19).
  - Two windows opened their channel 110 s after a break of that channel began (the break had just ended for the windows that played it). Both got an ad pod at once, as the same viewer and as a new viewer. At that moment 3 new sessions made by raw requests without any identity had ads too, in each read for 37 s (6 of 6 sessions in two probes). So an ad at the moment of opening is the break window of the channel, not an ad for one viewer, and no session made at that moment is clean. Nothing on the client side can cover it.

## 7. Limits

- Each measurement is from one day, one connection, and a browser that was not signed in. Twitch can change these rules at any time. If a prepared session has ads on its first read two times in a row, the pool stops for that break, and the vendored script handles the break as before.
- A break that starts in the first minute after a channel is opened finds no pool, or a small one. The vendored script handles it as before. On a channel with prerolls this time is about five minutes. Since 0.3.18 the pool starts after about 6 s, has about 10 sessions 15 to 20 s after the channel is opened and 20 after about 36 s; a break that starts at the moment a viewer joins cannot be covered.
- The pool asks Twitch for 20 sessions in 40 s (three requests each), and again each 8 minutes. In the tests, 8 windows did this at the same time from one connection, in several runs, and Twitch refused no request. A limit of Twitch for token requests is not known. After a failed request the pool waits 30 s, then twice as long after each further failure, up to 8 minutes.
- UNVERIFIED in Chrome: the installed build, and a signed-in viewer.

## 8. A research report of the owner, compared

On 2026-12-08 the owner gave a research report that was made from public sources (the documents of other Twitch ad blockers, Streamlink, Twitch's developer pages). It is not in the repository. Nothing in it was tested here. Where it meets the measurements above:

- It agrees: a break is on for the whole channel; a session that is opened in a break gets an ad pod of its own, so a blocker that drops each session with ads makes more ads; no proxy and no recording of the running stream as a general way.
- It says that other blockers ask for their backup sessions before a break too. They keep a few sessions and read them again; section 3 shows why a session that is read again gets the ads.
- It says that the segment files of a playlist can no longer be fetched about 30 s after the playlist was read. The pool shows one playlist for 26 s at most (17 s were tested here).
- It names a risk that was not seen here: Twitch can refuse a token request that has no integrity or device header. The pool's requests have none, and none was refused on 2026-12-08. If Twitch starts to refuse them, the pool stays empty and the vendored script works alone.
- A lead that is not checked: the Twitch page is said to ask for a `picture-by-picture` master playlist 3 to 14 s before most midrolls. That would be a warning. It cannot fill a pool (a session must be left alone for about 10 s), but it could tell when not to read a session.

## 9. After a covered break: audio and video, and the distance to live (2026-12-09)

The owner reported sound out of step with the picture after one to two hours of watching. Measured in the test browser on the owner's PC, not signed in, with the code of 0.3.22 (one window with the pool, one with the pool off, side by side, 64 minutes, 5 breaks, 3 of them covered by the pool without a player reload).

- Twitch's player puts its video into the page in its own worker (one buffer for sound and picture together). The measurement read the time stamps of each piece of sound and picture that the player gave to the buffer.
- **Sound and picture.** After every covered break the sound and picture pieces had the same time stamps relative to each other as before (the closest pair 25 to 26 ms apart all the time). So the pool does not move sound against picture. The drift that the owner saw is not shown here. Dropped frames: 0.8 %.
- **Distance to live.** Before a break the player played about 1 to 2 s behind the newest video it had. After a covered break it played about 7 to 8 s behind, and it stayed there. In the break each prepared session brings video for about 10 s at once, and the player keeps that much in hand; at the start of a break the first read brings nothing new, and the picture stands still for a moment. After the break Twitch's player did not catch up by itself. It only played at 1.03x for short moments.
- **Twitch's player puts the speed back.** A speed set on the page's video (`playbackRate`) was set back to Twitch's own at once. So a plain change of the speed does not work; the vendored script's own speed-up after its reloads is undone the same way.

### The catch-up (0.3.24)

- At the end of a break that the pool covered, the pool's worker tells the page (a `BroadcastChannel` with a random name for each page, only the message `{covered: true, at}`). 6 s later the page part looks at the playing video. It compares the distance to the newest video with the median distance of the minute before the break (taken once a second while the speed is 1). If the video is at least 1.5 s farther behind than before, it plays at 1.1x until the distance before the break (at least 1.5 s) plus 0.5 s is back, for 2 minutes at most.
- No seek, so no jump in the picture. 1.1x is what the vendored script uses after its reloads too.
- While it runs, the video has its own `playbackRate` property: reading gives the real speed, and a speed that Twitch's player sets is kept aside. At the end the property is removed and Twitch's last speed is set (1 if it was 1.1). A pause, a stall (`readyState` below 3), a speed that someone set past the hold, and the time limit each end it at once with the normal speed. A speed below 1 or of 1.1 and more at the start (a speed the viewer chose) is left alone.
- Not after a break that the vendored script handled (it reloads the player itself), and not when the pool is off.

### With the real player (final code, 2026-12-09, one channel)

| Break | Covered by the pool | Catch-up |
|---|---|---|
| A, 222 s | 20 sessions | 6.2 s farther behind than before the break; 1.1x for 35 s, from 8.6 to 5.8 s behind the newest video. Then the newest video moved about 10 s ahead at once (a gap in the time stamps after the switch back to the player's own stream), the player jumped over the gap by itself, the video was not ready to play for a moment (seen only in samples each 2 s), and the catch-up ended there, as it should. Whether the same gap comes without the catch-up was not measured (the side-by-side test above saw the time stamps move back 10 to 12 s at the end of a covered break). Afterwards the player stayed about 5 s behind, at normal speed, and Twitch's player did not change it. |
| B, 206 s | 20 sessions | 3.0 s farther behind than before (the 5 s after break A was the new "before"); 1.1x for 30 s, from 8.6 to 5.6 s behind, smooth: no waiting, no seek, `readyState` 4 all the time. Then normal speed, stable. |

- Twitch's player tried to set its own speed during both runs; the hold kept 1.1x, and at the end Twitch had its speed back (1.03x bursts and 1x afterwards, as before).
- Dropped frames over the 40 minutes: 1.3 %.
- Limits: one channel, two breaks, not signed in, not the installed build (UNVERIFIED). The catch-up brings back the distance from before the break, not always the 1 to 2 s of a fresh channel: when the player's own jump leaves it farther behind, that is the new normal for the next break.

## 10. Prerolls at a reload: the stream of the last visit (2026-12-16)

The owner's screen recording of 2026-12-15 (Chrome, 0.3.30, a channel with about 500 viewers): the player was black with the vendored script's notice "Twitch has ads on every stream right now. Waiting for an ad-free one", and a reload of the page started the wait again.

### Measured (Chrome on the owner's PC, not signed in)

- Raw requests, 5 player types (`site`, `embed`, `popout`, `autoplay`, `picture-by-picture`): each new session started with a `PREROLL` pod of one ad of 30 s. Live segments came after about 30 s; the ad marker was gone after about 60 s. A session that was past its ad and then left alone for 10 minutes still answered with a clean, current playlist.
- The code of 0.3.30 in the real player: black for 33 s, live from 35 s, then the vendored script's hard player reload at 41 s. So the wait is Twitch's ad, plus about 5 s and one reload. A reload of the page makes a new session, and the 30 s start again.
- Not every page load gets a preroll: two later page loads in a new browser profile got none, while raw sessions of the same minute still did.
- Nothing on the client shortens the first wait: every new session, of every player type, has the ad.

### The change: kept sessions

- At a clean playlist of the player (at most once a minute) the pool's worker tells the page, on its `BroadcastChannel`, the playlist addresses of the player's own session. The page keeps them in its `localStorage` under `gk.twitch.warm`: per channel, the time and the pairs of rendition and address; 8 channels, 8 minutes. No message for a viewer whose token says no ads.
- The next player's worker gets the kept sessions in its start text. An ad playlist of the player before any clean one is answered from the kept session of that channel, which is read again at each request of the player while it stays clean. The player then never shows the ad and the vendored script sees no ad, so there is also no reload. When the player's own session is clean (its ad and the marker over), the pool hands over to it, with the player's numbers (taken from its ad playlist).
- Checks: an address is used only when it is `https` on a host that ends with `.ttvnw.net` or `.live-video.net` and ends with `.m3u8`; older than 8 minutes, from the future, of another channel, or not JSON: not used. What a page script writes under the key can only give the player another Twitch playlist, or none. It cannot switch the pool off (audit of 0.3.28, MEDIUM-02): this key is data, read once when the worker starts.
- Tests: `test/twitch-break-pool.test.js`, "reload on a channel with prerolls" and "kept sessions".

### Live check (2026-12-16, the code loaded into the page, not signed in)

Twitch gave the test browser no preroll in this hour, so the ad was simulated: for the first 30 s after the reload a network route marked the new session's playlists as a preroll (ad marker, segment titles not `live`). Result: video from 4 s after the reload, no notice, no reload, steady time across the hand-over at 32 s ("ad break over after 29 s: live stream shown from 15 prepared streams"). Without the change the same page waits until the ad is over.

UNVERIFIED: a real preroll (the numbers of a real ad playlist at the hand-over), the installed build, signed in. The first visit to a channel: section 11.

## 11. A first visit in an ad: the recording of the running stream (2026-12-21)

The owner's screen recording of 2026-12-21 (Chrome, 0.3.31, signed in): a channel opened black with the vendored script's notice, then the player jumped back.

### Measured (not signed in)

- Raw requests, 41 channels whose new `popout` sessions started with an ad: none of 60 other player type and platform pairs was clean on any of them. The recording of the running stream had no ad on 29. 10 channels had none, 2 had one for subscribers only (status 403).
- The recording has segments of 10 s, ends 4 to 13 s behind live, and counts the same seconds of the stream as the live playlist (`#EXT-X-TWITCH-ELAPSED-SECS`).
- After an ad the live playlist tells each time 0.235 s too late. Twitch's ad is 30.235 s long (`DURATION` in the ad's `DATERANGE`), a live segment 2 s, and the first live segment is the one that runs when the ad ends. The time stamps in the video files of 6 channels show it: 0.235 s on each.
- The video files of the recording and of the live stream have one clock, and the recording always ends where a live segment ends (6 channels, all qualities on one). Only the playlists disagree.
- The player leaves a hole in its video, and can stop there, in three cases: the times are 0.235 s apart (3 of 13 visits stopped, for 0.8, 4.3 and 4.5 s); `#EXT-X-DISCONTINUITY` marks the change (a hole of 1.24 s on a channel with irregular segments, also with corrected times); the segment numbers jump (a hole of 0.05 s on one channel in 4 of 4 visits, a stop of 3.9 s in one). With times and numbers that go on and no mark: no hole in 29 visits.

### The change

- When the player's first playlist has an ad and no kept session helps, the worker part asks Twitch for the recording of the running stream and answers the player with its newest segments, as a live playlist with the player's numbers and with times that are later by the odd part of the ad.
- When the player's own playlist is clean, the segments that the recording already showed are left out. The next one is found by all segment edges of the recording. From then on each playlist of that session, also in later ad breaks, gets numbers and times that go on from the recording.
- Only for a player that had no clean playlist yet. A break while the stream plays is handled as before.
- The vendored script handles the ad as before when there is no recording, when it is for subscribers only, when it ends more than 60 s behind live, when it is not open after 5 s, or when it cannot be read for 20 s.

### Live check (2026-12-21, Chromium, not signed in, 100 s for each visit)

- 14 of 14 different channels: first picture 4.4 to 6.3 s after opening, 0.6 s earlier to 0.8 s later than an ad-free channel next to it. No stop, no notice, no jump back. The change to the live stream was seen on 13; on one the ads were longer than the check. 4 recordings had fMP4 segments, 10 had TS.
- One visit of an earlier build stopped for good after 54 s with 19 s of video in hand. The ad-free channel next to it, which used no recording, was reset the same way 44 s later. Seen in no other of about 165 windows. The cause is not known.

### Limits

- The player stays 20 to 31 s behind live after such a start (about 2 s on a usual start). It needs that much in hand, because the recording grows only each 10 s. A reload of the page brings it back to live. Since 2026-12-24 it comes back by itself (section 14).
- A channel without a recording still waits for Twitch's ad.
- A second ad break in the first minutes still showed the notice (5 of about 80 visits). Changed in section 13.
- UNVERIFIED: the owner's signed-in Chrome.

## 12. Channels in view: a session prepared before the click (2026-12-22)

A channel without a recording had nothing to show when it opened with an ad. The page now prepares one session for such a channel while its link is on the screen.

### Measured (not signed in)

- A channel that starts with ads gives an ad to each new session: 126 of 126 sessions on 21 channels, 6 on each. So one read tells whether a channel needs a prepared session.
- A session that had its ad and was then left alone was clean at the next read on 30 of 30, and stayed clean for 70 s of reads each 2 s on 28 of 30. A session whose first read was clean got ads as soon as a break came for the whole channel (0 of 18 stayed clean). So only sessions that had an ad are kept.
- Twitch lists the ad for about 30 s after its end. The live segments stand behind it from the end on, so the finished ad can be cut off the front of the list. Without that cut a click after 60 s failed on 2 of 2 channels.
- `#EXT-X-TWITCH-LIVE-SEQUENCE` is Twitch's own number of a segment. It is the same in every session: 45 of 45 pairs on 3 channels, with the same file in all 12 pairs that were compared. `#EXT-X-MEDIA-SEQUENCE` is not: a session that starts with an ad counts from 0.
- The clocks of two sessions can differ. `ELAPSED-SECS` is 0.235 s late for each ad. The wall clock (`PROGRAM-DATE-TIME`) of the same segment was 1.765 s apart on one channel.
- Only the token of a recording tells that it is for subscribers (`chansub.restricted_bitrates`). `resourceRestriction` and `isRestricted` said "free" for one that Twitch then refused with status 403.
- GraphQL answers at most 15 fields of the first level in one question.

### The change

- Page part (`prepareSeen`): which channels, how often and with what limits is in [how-it-works.md](how-it-works.md).
- The first live check failed on 2 channels because the kept session and the player's own one were put together by their times. With 0.235 s between the clocks the next segment was taken for one already shown: 2 s were lost and the picture stood for 2 to 3 s. A replay of real playlists showed the same loss. They are now put together by Twitch's own segment numbers. In a replay of 8 recorded starts, and 4 more with the clocks moved by 0.235 s, no number and no time jumped.
- The same fault gave wrong numbers in a break in the middle of a stream when the prepared session had an ad at its start. It has the same fix.
- What is corrected in the player's numbers and times now belongs to the session. Before, a backup that the vendored script opened set it back, and the numbers fell.

### Live check (2026-12-22, Chromium, not signed in)

`scripts/twitch-start-probe.mjs --case directory --channels 10 --seconds 90 --seen 60`: the card of a channel without a usable recording is in view for 60 s, is clicked, and the player is watched for 90 s.

| Run | PASS | FAIL | BLOCKED |
|---|---|---|---|
| 1, first build | 5 | 5 | 3 |
| 2, stopped because the code had to change | 4 | 1 | 1 |
| 3, final code | 10 | 0 | 8 |

- Run 3: first picture 1.6 to 1.9 s after the click, at most 0.1 s later than an ad-free channel next to it. No stop, no notice, no jump back. The change to the player's own stream was seen on all 10.
- Requests for channels in view: 17 to 32 for each page in about 2.5 minutes (534 on 22 pages). None was refused.
- The failures of run 1: 2 lost a segment at the change (above); 1 had a recording for subscribers only and was not prepared (fixed); 1 had a second ad break after 69 s; 1 showed its first picture 1.7 s after the control, cause not known, and passed in run 3.

### Limits

- A click less than about 50 s after the channel came into view, a link from outside Twitch, or a channel that was not on the screen: no session is ready.
- A second ad break in the first minutes still showed the notice. None of the 10 visits of run 3 had one. Changed in section 13.
- At most 20 channels in 8 minutes for each page, and 8 kept ones in view.
- In a break in the middle of a stream the wall clock of a prepared session can differ from the player's (1.765 s on one channel). It is not corrected there, as before. No stop was traced to it.
- UNVERIFIED: the owner's signed-in Chrome.

## 13. Breaks in the first minutes, and the first picture (2026-12-22, for 0.3.32)

Two cases were left. A break in the first minutes found no prepared session and froze the picture (77 s in one live visit). And the player was a black box until the first frame.

### Measured (not signed in)

- Which player types get an ad at the start changes from minute to minute. At 19:32 UTC 23 of 60 channels had one for the page's own type (`site`) and 0 of 60 for `popout` and `embed`. At 19:44 all types had one on the same channels, at 20:08 only `site` again. In 14 variants of the request on 14 channels no other parameter made a difference.
- Twitch's player loads every hinted segment (`#EXT-X-TWITCH-PREFETCH`) through the worker's `fetch`, at most 2 s after it was listed (2 channels). So the worker part knows which segments the player has. The hint's address is not the one under which the segment is listed later.
- The first list of a session with an ad at its start had 3 or 4 segments in 48 of 48 cases.
- A break for the whole channel reaches a prepared session that is being read, at the same moment as every other session. Of 105 channels with an ad at the start, 16 had such a break within 100 to 180 s. Two sessions that were read each 2 s both got the ads, on 16 of 16. A third one, opened at the same time, read once and left alone, was clean at that moment on 16 of 16.
- Before the first frame only `.video-player__container` and `.video-player` are painted. The video element is transparent, so a background of the container is visible.

### The change

- **Sessions during the player's own ad.** Where the player's session started with an ad, 20 sessions are opened during that ad and read again 10 s after theirs, up to 3 at a time. The player stays on the recording until 10 are ready. This costs nothing, because it is 20 to 31 s behind live after such a start anyway.
- **A break that the sessions do not cover** goes on from the recording: from the segment that holds the last second shown live. The last 20 to 30 s are shown again. The new numbers start behind the segments that the player already has from hints.
- **A click before the prepared stream is past its ads.** It is looked for at each request until something is shown, not only at the click. On channels with several ads in a row that is the difference between some seconds and a minute.
- **Few sessions.** When they would be read more than 10 s apart, the recording is opened at the start of the break. The sessions are then read at most 10 s apart and the recording follows the last one. Only the length of the ads is covered, not the 30 s that Twitch lists them longer: the player's own stream is shown without them by then.
- **One new session at a start with an ad**, beside the recording. Without an ad it is shown, live, when it is ready before the recording.
- **The recording is asked for with the player's first playlist.** It takes four requests one after the other. Asked for after the ad was seen, the first picture came 1.2 to 2.1 s after the player started (4 channels); now 1.1 to 1.4 s (3 channels). Without an ad: 0.8 to 1.6 s (8 channels).
- **A break right behind the start ad.** The player's own session can go from the listed start ad straight into a break, with no clean playlist in between. The first directory check of this version stopped for 26 s there: it all counted as one break that began at the click, so 20 ready sessions were taken for too new. An ad in the prepared session that is shown now begins a new break. Sessions that were read only at their opening are used in it as well.
- **The recording is left** when it gets nothing new for 15 s after the ad, and is not used in another video codec than the player's.
- **Preview picture** behind the player until the first frame (`src/twitch-directory-ads.js`).
- Each request of the pool has a time limit (4 s for a playlist, 5 s for a token). After a failed one the next session is tried.
- **More, longer or shorter ads than Twitch told.** The player's own stream is shown as soon as it is past its ads, and the recording goes on from there when more ads follow.

### Review and tests

Three rounds of review by independent readers, each finding checked by a second one: 21 findings in the first round (19 confirmed), 9 in the second, about the fixes of the first (9 confirmed), and 9 different ones in the third, about the last two changes (9 confirmed). All are fixed, and the tests for them fail on the code before. Then random sweeps in the model (breaks with wrong told lengths, further ads, refused requests and clocks that differ) found two more faults, also fixed: a new break right after a start on the recording was taken for the old one when the clocks differ, and numbers fell when a recording was not up to date. In the model, for a viewer with 6 s of video in hand, breaks of 30 to 180 s that begin 8 to 60 s after the start have no stop, no ad and no hole in the times. The code before stopped for up to 16 s there. The last sweeps had 2,579 breaks after a usual start. With a usable recording and no refused request none had an ad, a stop of more than 2 s (8 s after a start with an ad), a hole or a falling number. With refused requests the picture stopped for 2 to 6 s in some. 900 more began from a prepared session on a channel without a recording: 151 were not clean, nearly all with a break in the first 40 s, a second ad block, or ads longer than Twitch told.

### Live check (2026-12-22, Chromium, not signed in)

`scripts/twitch-start-probe.mjs`, 90 to 100 s for each visit, an ad-free channel next to it.

| Case | PASS | FAIL | Notes |
|---|---|---|---|
| Channel with a recording, quiet PC, before the last fixes | 20 | 0 | First picture between 1.1 s earlier and 0.3 s later than on the ad-free channel. 10 more visits had no valid comparison; they were clean too |
| The same, last build but one, a game was running | 7 | 3 | Ad-free channels needed 5.5 s for the first picture (3.5 s on the quiet PC). Proves nothing, repeated below |
| **Channel with a recording, final build** | 10 | 0 | First picture between 0.2 s earlier and 0.7 s later. 3 more visits had no valid comparison |
| Card in view for 60 s, then a click, five builds before the final one | 38 | 12 | Causes below |
| **Card in view for 60 s, then a click, final build** | 8 | 2 | One break for the whole channel 31 s after the click (stops of 2.7, 2.2 and 1.8 s, notice for 2.8 s). One break of 3 minutes 80 s after the click (stops of 3.8 and 2.0 s, no notice) |

The 12 failures before the final build:

- 3: a break for the whole channel within 24 s of the click (Limits).
- 2: the prepared stream was still in its own ads at the click, and it was looked for only once: 64 s of waiting. Now it is looked for until something is shown. For one of the two this is assumed, the check did not record it yet.
- 1: the break right behind the start ad (above). Fixed.
- 2: the broadcast itself came late. Twitch's newest segment was 4 to 9 s behind in every stream of the channel at once.
- 2: the PC was busy with something else.
- 2: a stop without a known cause (`TODO.md`).

After a click that is too early (20 s in view) the prepared stream took over from the vendored script after 26 s on 2 of 2 channels, and the change to live came later without a further notice.

### Limits

- A channel without a recording for everyone, opened with an ad before a session was prepared, still waits for the ad: about 34 s, and 64.5 s in one live visit that fell into a break for the whole channel (`TODO.md`).
- Without a recording, a break of 3 minutes soon after the start can pause the picture: a viewer at the live edge has about 2 s of video in hand, and 18 sessions for 180 s are read 10 s apart. The model gives the same 4 and 2 s. With 0.3.31 the vendored script got the ads in 104 of 130 playlists there, now in none.
- A break of 4 minutes with a full pool stopped the picture two times for 2 s in the model.
- A break of 4 minutes in which Twitch also refuses four requests stopped the picture for 2, 2 and 6 s in the model. Twitch refused none in the live checks.
- Without a recording, a break for the whole channel in the first 35 to 40 s after the click stops the picture until the player's own ad is over (28.6 s in one live visit): no other session is past its ad by then. A second ad block soon after the first can do the same later on, and up to 12 s of video can be left out.
- After a start on the recording the player stays 20 to 31 s behind live, as in section 11. Changed on 2026-12-24 (section 14).
- The preview picture can be 5 minutes old.

### The owner's signed-in Chrome (2026-12-22)

The final build, loaded from its folder, on five live channels that raw requests showed to open with an ad (the ad was not seen on the page, and the player's own requests were not recorded).

| Channel | First picture after the click | Watched | Stops, notice, ad text, jumps back |
|---|---|---|---|
| With a recording | 1.3 s | 74 s, the change to live included | none |
| With a recording | 1.7 s | 24 s | none |
| With a recording | 2.0 s | 20 s | none |
| Without one, card in view before | 2.0 s | 74 s, partly in a background tab | none |
| Without one, card in view before | 1.1 s | 20 s | none |

The channels were changed in the same page, after a reload of the directory too. UNVERIFIED there: an ad break in the middle of a stream (none came in about 9 minutes).

## 14. Out of sync after a covered break (2026-12-24)

The owner reported that video goes out of sync and cannot be resumed. On 2026-12-09 there was a report of the same kind (section 9). Measured in the test browser on the owner's PC, not signed in.

### The numbers after a break

- An ad of 30.235 s has 16 segments (15 of 2 s and one of 0.235 s). The live stream has about 15 in that time, or 7 on a channel with live segments of 4.2 s. The player's own session counts its ad segments, and the prepared sessions count the live ones. So the player's own session came back with numbers that were too high: one for each ad, or 35 after four ads with live segments of 4.2 s.
- Real breaks, read from raw playlists: 14 of 14 in one series, and 11 of 11 in a second one. Ten of those had live segments of 2 s and 1 to 6 ads, and the numbers were too high by exactly the number of ads. One had live segments of 4.2 s, and after six ads they were too high by 53. The clocks of the session with the ads were late by 0.2 to 0.4 s for each ad.
- What Twitch's player does with it: it loads the last seconds again (3.6 s after two ads, 7.6 s after four), takes itself for about 10 s late, and plays at 1.03x to catch up with a delay that is not there. Its buffer runs empty again and again. It never ends by itself. A second break makes it worse. A pause and play ends it.
- Sound and picture stayed together in all runs (the pieces given to the buffer were 0.00 to 0.02 s apart).

| After a break of four ads, same live channel, same time | Old code | New code |
|---|---|---|
| Player's own idea of its delay | 10 to 11 s | 3 s |
| At 1.03x or 1.1x | the whole 140 s | the first 38 s |
| Least video in hand | 0.3 s | 1.8 s |
| Time stamps going back | 7.6 s | none |

The break was simulated: the test copy gave the worker part the playlists that Twitch sends in a real one.

**The fix** (`keepLevel`, `learnLevel`): a live segment keeps the number that it had for the player before the break. Twitch's own live number tells which segment it is.

### Back to live after the recording

- With the old code a player that started on the recording was still 23.7 s behind live after 6.5 minutes.
- With the new code the worker part tells the page when the live stream has taken over (`backToLive`), and the page plays at 1.1x: from 26.5 to 3.3 s behind, and from 27.6 to 5.4 s, in about 4 minutes, without a stop.
- The stream stays on the recording for about 2.5 minutes first, until enough sessions are ready for the next break.

### Not from Adgecko

- After an error (#2000) or the end of a session, Play does nothing in Twitch's player, with and without Adgecko. A reload of the page helps.
- While the player waits for video, its button still shows that it plays. The first click is a pause.
- 11 pauses of 5 to 60 s on four live channels: the stream played again within 2.5 s each time.

### Limits

- Not measured in the owner's signed-in Chrome, not at source quality, and not with HEVC.
- No case was found where sound and picture drift apart.

## 15. Stutter while catching up (2026-12-27, for 0.3.36)

The owner asked for a look at stutter on live streams. Measured in the test browser on the owner's PC, with the graphics card, without sound, not signed in, one channel of 60 fps at 1080p at a time. Dropped frames are the browser's own count (`getVideoPlaybackQuality`).

| Case | Screen | Dropped frames |
|---|---|---|
| Normal speed, 120 s, with and without Adgecko, two runs each | from 240 Hz down to 60 Hz | 17 to 19 of about 7,200 in every run |
| 1.1x, 8 s | 60 Hz | 48 of 527: about 6 each second |
| 1.1x, 10 s | 240 Hz | 0 of 660 |
| One jump of 6 to 7 s inside the loaded video, two times | 240 Hz | 0; the picture stood for 63 and 67 ms |
| One jump of 27 s inside the loaded video | 240 Hz | 0; no stop of more than 60 ms |

- So 1.1x stutters only where the screen has no room for 66 pictures a second. Any other small speed-up leaves out just as many pictures in total, only spread over a longer time.
- **The change** (`catchUp` in `src/twitch-vendor-prelude.js`): each second at 1.1x it reads how many pictures were left out. More than 5% in two seconds one after the other: one jump to the distance that it was going to, if that place is loaded. Later catch-ups of the page jump at once. A hidden tab is not counted.
- **Not in an ad break.** A prepared session brings video each 10 s only. The review showed in the model that a jump there makes the picture stand still for up to 7 s. So the worker part now tells the page when a break begins and when it is over (`{ads: time}`, `{ads: 0}`), and the jump waits until 6 s after it. When the break ends on the recording, which brings video each 10 s too, the end is told when the live stream is back.
- **With the built extension in the real player** (the count of left-out pictures was made up there, for the screen ran at 240 Hz): 10 s farther behind, 1.1x, then a jump of 9.2 s; no reload, no new player, 3.1 s behind afterwards and steady for 35 s. A second catch-up jumped at once. The vendored script takes the jump for a gap ("Position jumped") and asks for its own 1.1x; Twitch's player sets that back at once, as in section 9.
- UNVERIFIED: a real ad break with the jump, a real 60 Hz screen with the jump, signed in, Firefox. The vendored script's own 1.1x after its reloads is as before (frozen file).

## 16. How long a prepared session stays ready (2027-01-01)

The owner reported a channel that stood still for about 24 s after it was opened. Their log shows the open case of `TODO.md`: ads at the start, no recording of the running stream, no prepared session that was past its ad, ads on all nine backup types. The player had no video until another session was past its ad.

### Measured (raw requests, not signed in)

| Question | Result |
|---|---|
| Are some start ads shorter, so that the shortest of several sessions could be shown? | No. 56 sessions on 7 channels (`site`) and 40 sessions of 6 types on 5 channels: one ad of 30.235 s each. First live segment after 26 to 34 s |
| Is the ad over sooner when the session is not read during it? | No. Second read after 10, 16 and 22 s: still the ad on 12 of 12 channels. After 28 s: on 11 of 12 |
| Does the ad run while the session has not been read at all? | No. First read 40 s after the session was opened: the ad starts then, 12 of 12 |
| Other player types and platforms, in minutes when all types have the ad | 20 more pairs on 4 channels: the ad on all 80 |

A session past its ad, on 8 channels whose new sessions still started with an ad (but where noted):

| Reads after the ad | Clean |
|---|---|
| None for 10 minutes | 8 of 8 |
| None for 12 minutes | 2 of 8 |
| None for 14, 16, 18 minutes | 0, 0 and 1 of 8 |
| None for 20, 30, 40, 50 minutes | 0, 1, 0 and 1 of 8. The two clean ones were on channels whose new sessions had no ad by then |
| One each 5 minutes, for 40 minutes | 8 of 8 until 15 minutes, 6 of 8 at the end. The other two were gone (status 404), none had an ad |
| One each 8 minutes, for 40 minutes | The same: 6 of 8 at the end, two gone, none had an ad |

So the limit is the time since the last read, somewhere between 10 and 14 minutes, and not the age.

### The change

- `prepareSeen` in `src/twitch-vendor-prelude.js` read a kept session again only while its channel was in view in the visible tab. Otherwise it was let go after 8 minutes. Now each page reads on, each 6 minutes, the sessions of channels that were in view or were watched in that page within the last hour, also in a hidden tab.
- A timer in a hidden tab can run once a minute only. So all sessions that are due are read at one look.
- Cost: one playlist request for each such channel in 6 minutes, at most 16 channels. No more sessions are opened than before.

### Live check (2027-01-02, Chromium, not signed in)

0.3.38 and this build side by side, each with the extension loaded. The card of a channel without a recording was in view for 75 s, then the page showed the list of categories for 17 minutes, then the card was clicked. New sessions of that channel still started with an ad.

| Build | Session kept after 12 minutes | First picture after the click | Twitch's ad text |
|---|---|---|---|
| 0.3.38 | no | 36.0 s | yes |
| This build | yes | 2.6 s | no |

One channel, one visit of each build. UNVERIFIED: signed in, an installed build, Firefox, a real hidden tab (only in the model of the tests).

### Limits

- The first time that a channel without a recording comes into view, a click within about 40 s still waits for Twitch's ad. Nothing that was measured shortens that.
- When all Twitch tabs were closed for 8 minutes, nothing is ready.
