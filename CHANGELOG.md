# Changelog

[Install Adgecko](README.md#install) · [Update your copy](README.md#update) · [All downloads](https://github.com/gecko-of-shadow/adgecko/releases)

Release dates use local time (UTC−6). Filter list and package timestamps use UTC.

## 0.3.38 (2026-12-31)

**Adgecko checks each request of a website about ten times faster.** What it blocks stays the same. No new browser permissions.

**[Download for Chrome (.zip)](https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.38/adgecko-0.3.38.zip)** · [First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

### Changed

- **Less work for Chrome:** for every picture, script and page that a website asks for, Chrome looked through about 3,300 of Adgecko’s rules. The same blocked addresses now fit in about 230 rules. In a test browser the check of one request went from about 0.9 to 0.09 thousandths of a second. A website with hundreds of requests gains the most. How much sooner a whole page is ready depends on the website, and we haven’t measured that.
- After the update, Chrome can keep the old, slower rules for a few hours, until Adgecko downloads a changed list.
- In Firefox nothing gets faster, because Adgecko finds its rules in another way there.

[Download the signed Firefox add-on (.xpi)](https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.38/adgecko-firefox-0.3.38.xpi) · [Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

- The issues listed for [0.3.37](#0337-2026-12-28) are still open. We’re still working on them.

<details>
<summary>What was tested?</summary>

- **Speed:** Chrome’s own timer in a test browser, 3,000 requests a run, two runs each: 0.80 and 1.03 thousandths of a second per request before, 0.09 after.
- **Blocking:** every blocked address was compared with 0.3.37, and 8,070 sample requests got the same answer from both versions.
- **In the maintainer’s own Chrome:** seven ad and tracker addresses were blocked, four ordinary ones loaded, and YouTube played as before.
- **Firefox 162:** all 50 general checks passed.

</details>

## 0.3.37 (2026-12-28)

**Twitch keeps playing in a background tab, and ad windows on slow websites close.** No new browser permissions.

**[Download for Chrome (.zip)](https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.37/adgecko-0.3.37.zip)** · [First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

### Fixed

- **Twitch in a background tab:** a stream could stop there until you opened the tab again. Adgecko already started such a stream again, but Chrome can hold back a hidden tab for minutes once its stream is silent, and Adgecko with it. It now stays awake there while the tab is hidden. It also gave up too early in some cases: when the video stood still without a pause, when you left the tab while the stream was still loading, when Twitch showed its error late, and when the connection failed many times.
- **An ad window on slow websites:** some websites go to your link only a moment after your click. The ad window of that click could stay open, also when you clicked again in the meantime. Adgecko now closes it.

[Download the signed Firefox add-on (.xpi)](https://github.com/gecko-of-shadow/adgecko/releases/download/v0.3.37/adgecko-firefox-0.3.37.xpi) · [Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

- An ad window on a slow website stays open when the website goes to your link more than 5 seconds after your click, or when you opened a tab of your own from that page around the same time. Adgecko can’t tell the two apart then, so it leaves both open.
- In Firefox, an ad window on a slow website may still stay open. That wasn’t tested there.
- The issues listed for [0.3.36](#0336-2026-12-26) are still open. We’re still working on them.

<details>
<summary>What was tested?</summary>

- **Twitch in a background tab:** in a test browser, without sound and not signed in, the connection was cut for 9 and for 13 seconds. The stream played again 3 to 4 seconds after the connection was back. With the code before this fix it stood still for more than 100 seconds. In everyday use in the maintainer’s own Chrome, a stream in a background tab didn’t freeze any more.
- **Ad windows on slow websites:** 8 of 8 cases were right on test pages. With 0.3.36, 3 of 8 were.
- **Other pop-ups:** 37 of 37 tricks were stopped, and 36 of 36 wanted windows opened.
- **Firefox 162:** the 50 general checks passed. Neither fix was tried there on its own.

</details>

## 0.3.36 (2026-12-26)

**Payment, help and sign-in windows that 0.3.35 closed by mistake open again, and Twitch gets back to live without stutter.** If you use 0.3.35, please update. No new browser permissions.

[First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

### Fixed

- **Some payment and help windows:** 0.3.35 closed the small window that some links open for themselves, and nothing opened at all. These links work again.
- **Windows that open empty and get their page a moment later**, as many banks do it, are no longer closed when a website asks for its window twice, when **Pay** is in a frame of the page, or on a site where you allowed pop-ups.
- **Menus:** an entry in a website’s menu can open its page in a new tab again.
- **Forms** that a website sends and removes at once, as some payment pages do, are sent again.
- **Receipts** that contain only text stay open.
- **Twitch on a 60 Hz screen:** after an ad break, or when you started on the recording, Adgecko played the stream a little faster until it was live again. On a 60 Hz screen that made the picture stutter, for up to 6 minutes. When Adgecko sees that for two seconds, it now makes one short jump to live instead. You miss the seconds that you were behind. On faster screens nothing changes.
- **Three ways past the pop-up blocking:** an ad in a window with the clicked link’s own name, a second ad through a window that was still open, and other spellings of an empty address.

[Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

- A shop’s coupon window that opens beside a link you clicked is stopped too. The menu then offers **Open it** and **Always allow**.
- In rare cases a window that you wanted is still stopped, for example after a keyboard shortcut of the website or in a chat box on the page. The menu then offers it, or choose **Allow pop-ups here**.
- On some pages with ads that open while you press the mouse button, the ad is stopped, but the new tab of the link that you clicked doesn’t open either. This was the same in 0.3.35.
- An ad in a closed-off frame of the page can open a window that starts empty, as in 0.3.34.
- The other issues listed for [0.3.35](#0335-2026-12-25) are still open. We’re still working on them.

<details>
<summary>What was tested?</summary>

In test browsers (Chromium 159 and Firefox 162), without sound and not signed in, on test pages that stand in for the websites:

- **Wanted windows:** 36 of 36 opened, among them small payment windows, menus, forms and receipts. With 0.3.35, 13 of these stayed closed.
- **Ads:** 37 of 37 tricks that open an ad with your click were stopped. In repeated runs, one of them let its ad through once: a click with Ctrl on a page that opens an ad at the same moment.
- **The menu and the glowing gecko:** 39 of 39 checks passed.
- **Firefox:** 50 of 50 checks passed.

Everyday Chrome and Firefox profiles, real payment pages and signed-in websites weren’t tested. Speed wasn’t measured again.

</details>

## 0.3.35 (2026-12-25)

**One click opens one thing, the menu says what was blocked, and fewer ads and trackers get through.** No new browser permissions.

[First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

### Pop-ups

- **One click, one page.** When you click a link, that page opens and nothing else. An extra window or tab that a website opens from the same click is stopped, also when its address is on no list.
- **More tricks are stopped:** links that a page makes up during your click, forms, invisible layers over the page, a page that sends itself to an ad while your link opens in a new tab, and windows that open empty first.
- **The ad network Clickadu** is blocked by the pattern of its addresses, because it changes its domains all the time.
- **Sign-in, payment, sharing and shop windows** still open, and so do your own clicks with Ctrl or the middle button.

### What was blocked on your click

- **The gecko in the toolbar glows slowly** for up to 5 minutes after a click’s extra window was stopped. It ends when you open the menu or leave the page. If your system asks for less movement, it stays still. **Toolbar gecko breathes after a blocked click** in Settings turns it on or off.
- **The menu shows the domain** in large letters right below the logo, and what Adgecko’s own lists say about it. Adgecko doesn’t contact the website for that.
- **You decide:** **Open it** opens it once. **Always allow** lets that domain open from this site only, and Settings can undo it. For known malware and scam sites neither is offered.

### Fewer ads and trackers

- **More trackers are blocked:** Adgecko now also reads the address rules of the EasyPrivacy list, without the ones that pages need to work.
- **Lines of the public lists that Adgecko couldn’t read** are now used, among them rules for ads that change their address.
- **Websites that the lists set free stay free.** After a list download, some were blocked again.
- **New scam pages** from uBlock Origin’s list are blocked within a day. Until now it could take 5 days.

### Fixed

- A website made for it could get around the guards for pop-ups and copied commands.

[Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

- A shop’s coupon window that opens beside a link you clicked is stopped too. The menu then offers **Open it** and **Always allow**.
- A website can still send its own tab to another address when you haven’t clicked anything.
- When a link opens in a new tab, an ad that uses an empty window a moment later can still take the link’s place. The menu then says what was blocked, but the ad stays open.
- A window that a website opens by itself, up to 5 seconds after you clicked a link on it, can be stopped although you wanted it. The menu then offers it.
- In rare cases, a payment or sign-in window that opens empty first can be closed when its website shows up. The menu then offers **Open it** and **Always allow**. If a payment doesn’t go on, choose **Always allow** and click the button on the page again.
- With very quick clicks one after the other, an extra window can stay open.
- The Twitch issues listed for [0.3.34](#0334-2026-12-24) are still open. We’re still working on them.
- Keep Chrome’s built-in pop-up blocker on. A page can open a pop-up before Adgecko has loaded your settings. The [reported window freeze](https://github.com/gecko-of-shadow/adgecko/issues/83) is still under investigation.

<details>
<summary>What was tested?</summary>

In test browsers (Chromium 159 and Firefox 162), not signed in:

- **Extra windows:** 31 of 31 tricks that open an ad with your click were stopped, and 23 of 23 wanted windows opened, among them forms, share buttons, receipts, and clicks with Ctrl and the middle button. Test pages stood in for the websites, not real sign-ins and payments.
- **Blocking:** of 26,949 requests recorded on real websites, uBlock Origin blocks 1,053 (3.9%) that Adgecko lets through. Before, it was 2,314 (8.6%).
- **Speed:** a page with 40 scripts loaded in 114 ms, against 101 ms with 0.3.34 and 57 ms without Adgecko (middle value of 50 loads each). A click opened its window or link as fast as before.
- **Memory:** the whole browser used 5 MB more than with 0.3.34 once it had settled. In the first seconds after the browser starts, while the lists are read, it was about 70 MB more.
- **The breathing icon** used less than 1% of one processor core. About 30 seconds after it ended, Adgecko was asleep again.
- **Live:** YouTube, Twitch and Kick played. No ad break came up on Twitch or Kick.
- **Firefox:** 50 of 50 checks passed.
- Several independent reviews of the new code found faults: ways for a page to misuse the notice, wanted windows that were stopped, and list rules that were too wide. They are fixed, each with a test, or listed under the known issues.

Everyday Chrome and Firefox profiles, signed-in websites and real pop-up sites weren’t tested.

</details>

## 0.3.34 (2026-12-24)

**Twitch stays in step after ad breaks, fewer websites break, and Adgecko has a clearer look.** No new browser permissions.

[First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

### Twitch

- **After an ad break** the stream goes on at normal speed. Until now it could play slightly too fast for the rest of your visit, with short stops, and it got worse with each break. Pausing and playing again was the only way out.
- **When a channel opens with an ad**, the stream catches up with live by itself. It plays a little faster for up to 6 minutes, and nothing is left out. Until now it stayed 20 to 32 seconds behind.
- **Browse and Following** show their content when you come from a channel. Until now the page could stay blank until you reloaded it.

### Fewer broken websites

- **Twelve sign-in pages and dashboards** that a public list blocked by mistake work again. Adgecko now gets such corrections by itself, without a new version.
- **A website that the public lists no longer block** is free after the next list download. Until now it stayed blocked until the next version of Adgecko.

### A clearer look

- **Menu:** The gecko is lit while ads are blocked on the open page and dark while they aren’t. Only the next step is a filled button, and a button that can’t do anything on the page isn’t shown. After a blocked pop-up or copied command, the menu says so until you leave the page.
- **Toolbar icon:** It turns grey on a site that you allowed. The dot after a blocked pop-up or copied command is round, and the same in Chrome and Firefox.
- **Settings:** One list holds all your sites, with **Undo** after each change. There is one switch for each thing that gets blocked. What only helps with a problem is folded under **For troubleshooting**.
- **New names for some buttons:** **Allow this domain** is now **Never block**. **Update lists** is **Check now**, and **Revert lists** is **Go back to the built-in lists**. **Allow pop-ups on this site** is **Allow pop-ups here**, and **Test with the ad lists off** is **Test without ad blocking**.
- **Copied commands:** The notice on the page says that it comes from Adgecko, stays until you close it, and follows your system’s high contrast.
- **Twitch and YouTube:** Adgecko no longer writes “Blocking ads” on the video. While Twitch has only ads, the player still says why the picture stays black.
- **Firefox:** The scripts panel is easier to read, and a choice shows at once. Without access to websites, Adgecko shows a dark gecko and one button.

### Fixed

- **Firefox:** **Fix this site** was always greyed out, and the card for a blocked pop-up never appeared. On Twitch, YouTube and Kick, **Allow this site** was greyed out too.
- **Firefox:** The scripts panel broke site names into one letter per line, and its pages ignored **High contrast**.
- **Block again** couldn’t be read while the mouse was on it.

[Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

- **Some channels can still take about 34 seconds to start, or a minute and more during a long ad break.** This happens when a channel opens with an ad, has no public recording, and you open it from a link, a bookmark or a new tab, or within about 50 seconds after it came into view. We’re still working on it.
- **On the same channels, the picture can stop for up to about 30 seconds soon after you open them.** This happens when the channel starts another ad break within about 40 seconds of your click. We’re still working on it.
- **On the same channels, a long ad break can pause the picture for a few seconds.** We saw 4 seconds and then 2 seconds in a 3-minute break that began soon after opening the channel. We’re still working on it.
- When an ad break comes soon after you open a channel, the last 20 to 30 seconds can play a second time.
- An offline channel can show Twitch’s grey placeholder for a few seconds before its page is ready.
- Keep Chrome’s built-in pop-up blocker on. A page can open a pop-up before Adgecko has loaded your settings. The [reported window freeze](https://github.com/gecko-of-shadow/adgecko/issues/83) is still under investigation.

<details>
<summary>What was tested?</summary>

In a test browser on live channels, not signed in, with the old and the new code side by side:

- After a simulated break of four ads, the old code played too fast for the whole test (2 minutes 20 seconds). The new code was back to normal after about 40 seconds. In 11 of 11 real ad breaks on Twitch, the numbers behind the fault were off as in the simulation.
- After a start on Twitch’s recording, the stream went from 26 to 3 seconds behind live in about 4 minutes. With the old code it was still 24 seconds behind after 6 and a half minutes.
- The directory showed its categories after a click from a channel. With the old code it was blank.
- The login page of Dub was broken 10 seconds after a fresh start, and worked after 22 seconds, once the outdated blocks were off.
- All parts together were also tried by hand in a signed-in Chrome.

</details>

## 0.3.33 (2026-12-23)

**A Twitch stream that stops in a background tab starts again by itself.** Until now it stayed paused until you opened the tab. No new browser permissions.

[First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

### What changed

- **Twitch in the background:** Twitch’s player starts a stream only in a tab that you’re looking at. After a short network problem, or after some ad breaks, the sound stayed off until you came back. Adgecko now starts the stream again. A stream that you paused yourself stays paused.
- **Firefox** gets the same change. [Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

- **Some channels can still take about 34 seconds to start, or a minute and more during a long ad break.** This happens when a channel opens with an ad, has no public recording, and you open it from a link, a bookmark or a new tab, or within about 50 seconds after it came into view. We’re still working on it.
- **On the same channels, the picture can stop for up to about 30 seconds soon after you open them.** This happens when the channel starts another ad break within about 40 seconds of your click. We’re still working on it.
- **On the same channels, a long ad break can pause the picture for a few seconds.** We saw 4 seconds and then 2 seconds in a 3-minute break that began soon after opening the channel. We’re still working on it.
- When an ad break comes soon after you open a channel, the last 20 to 30 seconds can play a second time.
- An offline channel can show Twitch’s grey placeholder for a few seconds before its page is ready.
- Keep Chrome’s built-in pop-up blocker on. A page can open a pop-up before Adgecko has loaded your settings. The [reported window freeze](https://github.com/gecko-of-shadow/adgecko/issues/83) is still under investigation.

<details>
<summary>What was tested?</summary>

In a test browser on live channels, not signed in: after 12 seconds without a network, the stream played again in the background with Adgecko, and stayed stopped without it. It also came back after a simulated ad break that ended with a reload of the player. A stream that was paused stayed paused.

Chrome slows down silent background tabs. If a tab has been in the background for more than five minutes, the restart can take up to a minute longer.

</details>

## 0.3.32 (2026-12-22)

**Twitch channels that open with an ad start playing right away.** Until now the player could stay black for about half a minute. No new browser permissions.

[First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

### What changed

- **Opening a channel during an ad** shows the stream from Twitch’s own recording of it, about 20 to 30 seconds behind live. Reload the page to get back to live.
- **Channels without a recording** can start live at once too. Adgecko prepares a stream for the ones on your screen, before you click. [What it sends to Twitch](https://github.com/gecko-of-shadow/adgecko/blob/main/docs/permissions-and-privacy.md)
- **An ad break soon after you open a channel** no longer freezes the picture where a recording exists.
- **While a channel starts**, you see Twitch’s preview picture of it instead of a black box.
- **Picture ads beside the stream** no longer shrink the video.
- **Firefox** gets the same changes. [Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

- **Some channels can still take about 34 seconds to start, or a minute and more during a long ad break.** This happens when a channel opens with an ad, has no public recording, and you open it from a link, a bookmark or a new tab, or within about 50 seconds after it came into view. We’re still working on it.
- **On the same channels, the picture can stop for up to about 30 seconds soon after you open them.** This happens when the channel starts another ad break within about 40 seconds of your click. We’re still working on it.
- **On the same channels, a long ad break can pause the picture for a few seconds.** We saw 4 seconds and then 2 seconds in a 3-minute break that began soon after opening the channel. We’re still working on it.
- When an ad break comes soon after you open a channel, the last 20 to 30 seconds can play a second time.
- An offline channel can show Twitch’s grey placeholder for a few seconds before its page is ready.
- Keep Chrome’s built-in pop-up blocker on. A page can open a pop-up before Adgecko has loaded your settings. The [reported window freeze](https://github.com/gecko-of-shadow/adgecko/issues/83) is still under investigation.

<details>
<summary>What was tested?</summary>

With the final version, 10 of 10 live channels with a recording that opened with an ad started as fast as ad-free channels, without a stop, a notice or a jump back. Of 10 clicks on channels without a recording, 8 were as good. The other 2 showed the second and third known issue above. That was a test browser that wasn’t signed in.

In a signed-in Chrome, five live channels opened within 1.1 to 2.0 seconds without a stop or a notice. An ad break during a stream was not seen there.

Earlier builds had more failures. Two of them have no known cause yet. All results, also the failures, are in the [test record](https://github.com/gecko-of-shadow/adgecko/blob/main/docs/twitch-ad-breaks-2026-12.md#13-breaks-in-the-first-minutes-and-the-first-picture-2026-12-22-for-0332).

</details>

## 0.3.31 (2026-12-19)

**Twitch streams can resume faster when you reload.** Adgecko also uses less space for its filter lists. No new browser permissions.

[First install](https://github.com/gecko-of-shadow/adgecko#install) · [Update and keep your settings](https://github.com/gecko-of-shadow/adgecko#update)

Updating from an older version? Keep Adgecko installed. Replace the files in the original folder, then click the circular **Reload** arrow on Adgecko’s card at `chrome://extensions`.

<p align="center"><img src="https://raw.githubusercontent.com/gecko-of-shadow/adgecko/main/docs/guide/playback.webp" width="360" alt=""></p>

### What changed

- **Twitch** can reuse a recent stream for up to eight minutes. You may still see brief refreshes or a pause, especially if you open a channel during an ad break.
- **Websites** are less likely to lose buttons or other content by mistake. Exceptions now apply more precisely to the pages you intended.
- **Protection** catches more attempts to copy disguised commands. Sign-in and verification pages get fewer accidental blocks.
- **Filter lists** take up less storage. The built-in rules keep working while Adgecko waits for the first successful update.
- **Firefox** starts its pop-up checks sooner and applies script settings more reliably. [Firefox instructions](https://github.com/gecko-of-shadow/adgecko#install-in-firefox)

### Known issues

Keep Chrome’s built-in pop-up blocker on. A page can open a pop-up before Adgecko has loaded your settings. The [reported window freeze](https://github.com/gecko-of-shadow/adgecko/issues/83) is still under investigation.

<details>
<summary>What was tested?</summary>

In a reload test, Adgecko reused a stream during a simulated opening ad. A live viewing report described brief refreshes with little interruption. A real opening ad while signed in remains unverified.

With the same ten saved lists, peak storage in the fallback test dropped from 9.04 MB to 8.72 MB. This version keeps the previous set of built-in network rules.

</details>

## 0.3.30 (2026-12-14)

The owner's report of 2026-12-14 (three screen recordings and a screenshot, Chrome with 0.3.29): banner ads, ads inside embedded videos and pop-under tabs still showed on an adult forum, on its video host and on a file host. One cause for all of them: the sites load ClickAdu's ad code. The lists block ClickAdu's own hosts (`adv.clickadu.io`, `clickadu.tech`), and the ad code then loads everything (scripts, ad frames, the pop-under redirect) from a backup host that no list named on that day.

Adgecko also gets its own block list, so the next host like this one is blocked without a new version (the owner asked the same day why there was none).

Checked: the Deno suite, the release gate, the privacy check; in Chromium 158 in the cloud test machine, the browser's own rule matcher (`scripts/dnr-probe.mjs`, packed rules: the backup host's script, frame and picture blocked, the forum page allowed) and `scripts/chrome-smoke.mjs` (7 of 7; the ClickAdu slot box hidden). In the owner's Chrome with 0.3.29 (read only, before the fix): the backup host loaded on all three sites, ClickAdu's own hosts and the other ad hosts of those pages were already blocked. UNVERIFIED: the owner's Chrome with 0.3.30.

### Added

- **Adgecko's own list (Chrome and Firefox).** `filters/adgecko.txt` in this repository, downloaded from `raw.githubusercontent.com/gecko-of-shadow/adgecko/main/filters/adgecko.txt` (list `adgecko_own` in `src/general/update.js`). A block added to the file on `main` reaches users without a new version: the 3-hour alarm checks the file when its copy is older than 2.5 hours (a conditional request, so an unchanged file costs a 304), and the rules are rebuilt only when it changed. It also comes with the 12-hour list refresh and **Update lists**. Such a check moves neither the 12-hour schedule nor its retry, and it does not run before the first 12-hour refresh fetched the list or after **Revert lists**. First entry: `qkuodcarb.in` (ClickAdu's backup host; also packed, below).
- **Guards.** One `||host^` per line with a dated comment above it, no protected host (stream, captcha, payment, sign-in, library hosts), no public suffix, at most 5,000 hosts: `test/own-list.test.js` checks each line on every pull request. In the browser, a copy that names a protected host is rejected whole and the last good copy stays. The 25% size-change check of the public lists does not apply to this small list. The file is not packed into the release rules, so a wrong line is taken back by removing it, with no release. Data only: no code is downloaded.
- No new permission: the address sends `Access-Control-Allow-Origin: *`. Checked in Chromium in the cloud test machine: the worker reads a file at that address without a host permission, and a real **Update lists** put a test host of the own list into the rules. UNVERIFIED: the owner's Chrome and Firefox.

### Fixed

- **ClickAdu's backup host is blocked** (`qkuodcarb.in`, every request type below the page itself, on every site). It is in the merger's extra rule (`scripts/merge-dnr-rules.py`), which the worker keeps next to refreshed lists, so a list update does not take it away. This stops the banners, the ads inside embedded videos and the pop-unders that this ad code opens.
- **ClickAdu's slot boxes are hidden on every site** (`[id^="__clb-spot_"]`, the name ClickAdu gives each banner box; uBlock filters hide it on one site). This holds when ClickAdu moves to a new backup host that no list knows yet. In an installed Chrome the new hide rule arrives with the next list update that changes EasyList (or **Update lists** on the settings page); a new install has it at once.
- `scripts/pack-cosmetic.mjs --extras-only` writes the hand-picked selectors of `src/cosmetic-hide.css` into the bundled hide rules without a list pack.

### Not changed

- A pop-under to a host that the lists block shows Chrome's "blocked by an extension" page in the new tab; Chrome's build cannot close such a tab without a new permission (`TODO.md`, section F, item 9d).
- The site's own ad links in its menu bar stay; their destinations are blocked.

## 0.3.29 (2026-12-11)

Fixes after an outside review of 0.3.27 (the owner pasted it on 2026-12-09), and the three follow-ups that the owner approved the same day: the Chrome extension keeps its downloaded lists in a database, the unused threat snapshot leaves the package, and the essential hosts (a draft since 2026-12-08) are in. Each claim of the review was first reproduced as a failing test against the code; all nine reproduced. Most of the fixes are in the Firefox build.

The same release takes the findings of a second outside review, of 0.3.28 (the owner uploaded it on 2026-12-11 and asked for all of them in one release): 2 high, 5 medium and 5 low. Each claim was checked against the code first; the parts the review got wrong are named below and were not changed.

Checked: the Deno suite, the release gate and the privacy check. Measured in Chromium 158 in the cloud test machine (not the owner's Chrome): the list store, see below. UNVERIFIED: a real Firefox and the owner's Chrome (the other tests use models of the browsers), and the test suite on Windows (it ran on Linux only).

### Fixed: the review of 0.3.28

- **Same site on a shared cloud shard (high; Chrome and Firefox).** Two services on one shard of a cloud (`svc1.a.run.app` and `svc2.a.run.app`; also Google App Engine regions, DigitalOcean Spaces, Amazon EC2 names, Firebase App Hosting, API Gateway, Azure containers) counted as one site, because the wildcard rules of the public suffix list for those shards (`*.a.run.app`) were not read. Each service is now a site of its own: for third-party rules, for the script control of the Firefox build and for the pop-up guard. Not taken from the review: "no site" for a bare suffix. The callers compare sites, and two unrelated suffixes would then be one site; a bare suffix stays its own site.
- **The pop-up guard's site table (medium).** The guard in the page carried a short copy of the suffix list, checked in alphabetical order: `onedrive.live.com` counted as `live.com`, and S3 buckets, `eu.org`, `uk.com`, `tokyo.jp` and names like `shop.io` were cut wrong. It now carries the full suffix data in a compact form and judges exactly like the worker (compared on 26,549 names: no difference). The file grows from 18 KB to 99 KB; reading the data the first time takes about 0.2 ms.
- **A user name in an address (high; Firefox only).** `https://allowed.example@ads.example/x.js` matched an allow rule for `allowed.example`, and that allow won over the block of the ad host. The matcher now tests the address without its user name. Chrome was not affected.
- **Twitch page switch (medium).** The page's `localStorage` key `gk.twitch.breakPool` = `off` (a test switch since 0.3.16) turned the break pool off, and any script of Twitch's page could write it. The switch is gone; the prelude reads nothing from the page's storage. The page functions that the worker hook needs (`XMLHttpRequest`, `Blob`, `URL.createObjectURL` and others) are taken before Twitch's scripts run, and the address of the pool's worker copy is given back 10 s after the worker starts. The `[Adgecko]` lines in the console stay on purpose: the owner's field reports are read from them, and the vendored script beside them logs too. Not changed, because the review got them wrong: a "1 s timer in every frame" (the catch-up timer starts only in the frame that makes the player's worker), and hiding the hook from `toString` (the vendored script wraps `Worker` again after ours).
- **Twitch pool for viewers without ads (low).** With Turbo or a subscription, Twitch's own token says `hide_ads`; the pool still prepared 20 sessions, about 60 requests every 8 minutes. It now prepares none, until an ad comes on that channel anyway. Only those two fields of the token are read, in the worker.
- **Firefox script control and public suffixes (medium).** A NoScript import or a choice of `github.io`, `co.uk` or `googleusercontent.com` allowed (or blocked) the scripts of every site under it. The import now skips such entries and names why, a choice for a bare public suffix is refused, and such an entry saved before stands for that one host only. A single-service platform such as `live.com` (in NoScript's own defaults) works as before.
- **Firefox `<noscript>` in strict mode (medium).** The background page said yes from the mode alone, also for a page that never got the header that stops its scripts (a page that a service worker served from its cache, or strict chosen after the page loaded); scripts in the `<noscript>` content could then run. It now says yes only for the frame and document that got the header, and the content script takes out script elements, event attributes (`onerror`) and `javascript:` addresses before it moves the content in. XHTML pages are left alone.
- **Chrome storage (medium).** The review read 0.3.28, where the lists still filled `storage.local`; this release moves them to a database (below). What was left: when the write of the settings' mirror keys failed (a full storage), the rule update waited until the next apply. The worker now starts it itself, from the settings, and logs the failure; the threat feed's pause also follows the settings. The review's "write errors are dropped silently" was wrong: each write error was already logged and shown in the popup. Packed (gzip) list writes stay off (the owner's choice of 2026-12-11: with the lists in the database there is little left to compress).
- **Firefox list loading (low).** The cut general ruleset was joined part by part into new arrays, and handed to the worker as 7 MB of text that the worker parsed again. Now one array, handed over as it is.
- **Documents (low).** `README.md` and `docs/permissions-and-privacy.md` said eight lists (nine since 0.3.21); `docs/firefox.md` and `docs/credits.md` said the Firefox build was not released; several counts in `.planning/codebase/`. A test now ties the number in the text to the code.

### Fixed (Firefox only)

- Script control, settings page: **Remove** on one host took every other host of the same site out of both lists (`static.example.com` removed, `cdn.example.com` and `ads.example.com` gone too). It now removes that one entry. **Undo** in the panel still removes the site with its hosts.
- Script control: **Allow** and **For this tab** did nothing on a host that is blocked everywhere, because a block everywhere came before every allow. The nearer choice now wins: this site (block, then allow), this tab, then everywhere (block, then allow). The block everywhere stays for all other sites.
- Script control: **Allow everywhere** for a site left an imported block of one of its hosts (`bad.example.com`) in place, so it stayed blocked; **Block everywhere** the same way round. Both now take the site's single hosts out of the other list.
- A script or frame request from a frame with no address of its own (`about:srcdoc`, `data:`, `blob:`) passed the filter lists and the script control. It is now judged with the nearest document above it that has an address. UNVERIFIED in Firefox what such a request reports.
- Hide rules: when the background page did not answer a page's read of its hide rules, the page got no hide rule at all instead of the bundled generic sheet (0.3.25 to 0.3.28). It now gets the bundled sheet.
- Strict mode: a page with inline scripts only kept the grey "not controlled" button and an empty panel. The stopped scripts of the page are now one row ("the page's own scripts") with the **Allow** buttons, the button shows the block, and a controlled page shows the active button from its start.
- The pages of the add-on: the background page answered a sender without an address. It now answers only a sender under the add-on's own origin.
- Start of the background page: a request that went on after the 5 second wait was still judged when the load ended. It was counted, listed as blocked in the panel, or got a response filter that had nothing to filter. Nothing runs for such a request now.
- `<noscript>` content shown in strict mode: a redirect for no-script visitors (`<meta http-equiv="refresh">`) inside it is not moved into the page.
- YouTube response rewrite: a body that is not valid UTF-8 now passes byte for byte. Before, each bad byte became a replacement character in the rewritten body.
- Opening the popup wrote all dynamic rules (megabytes) to the background page's database again, several times, with no rule changed. A rule update that changes nothing is now skipped.
- Signing workflow: it runs every `test/firefox-*.test.js` file before it signs (the file added in 0.3.27 was not in its list), and its Firefox version agrees with the build script for a two-part version with a revision.
- The popup and the settings page told Firefox users to use `chrome://extensions` and spoke of Chrome's blocked page. They now name Firefox and `about:addons` (review of the line between the two builds: `docs/chrome-firefox-split-review-2026-12.md`).

### Fixed (Chrome and Firefox)

- Wall remover: a child frame told its parent of a wall text (`gk-w1`) also while the feature, the master switch or the site was off, so a page could find the extension with a frame of its own. The frame now reads the switch for the top site first, and sends and looks at nothing while it is off or the top site is not known.
- Twitch, catch-up after a covered ad break: a speed the viewer picked in the player's menu waited until the catch-up ended (up to 2 minutes). It now plays at once and ends the catch-up. A pick of 1x cannot be told from the player's own reset and still waits.

### Tests

- Windows: six test files started Python by the name `python3`, which is a Microsoft Store stub on Windows 11. They take the command from `test/fixtures/python-bin.mjs` now (`py -3`, `python`, `python3`). `test/release-tooling.test.js` loads when `bash` is not on PATH, so its pure-Deno tests run.
- New `test/essential-never-block.test.js` (7 tests): the form of each entry; no public suffix, no overlap, no whole company domain without a reason; the same list in the packer, the generated file, the list refresh and the threat tier; lookalikes and the tracker hosts stay blockable; no shipped block rule names an entry; a bad entry stops the packer.
- New `test/list-store.test.js` (the store, the one-time move, the worker with and without a database) and `test/threat-snapshot-package.test.js` (the package list, a worker without the file).
- New: `test/firefox-script-choices.test.js`, `test/firefox-start-wait.test.js`, `test/firefox-cosmetic-read.test.js`, `test/firefox-noscript.test.js`, `test/firefox-sign-workflow.test.js`, `test/python-bin.test.js`, and one test in `test/twitch-break-pool.test.js`.
- Review of 0.3.28: new `test/same-site-tenants.test.js`, `test/firefox-engine-userinfo.test.js`, `test/firefox-script-wide-entries.test.js` and `test/storage-quota.test.js` (it runs in CI, with synthetic lists larger than the 10 MB quota: `storage.local` peaks at about 1 MB). `test/hardening.test.js` reads the page scripts from both manifests (the Twitch prelude and the Firefox content scripts were missing). The Firefox pop-up tests waited a fixed 30 ms; with Windows' 15.6 ms timer 8 of 16 failed (reproduced here with every timer at 16 ms). They now wait until the model is idle. The test matcher compiles each filter once.

### Changed (Chrome): the downloaded lists are kept in a database, not in `storage.local`

- Why. The parsed lists are megabytes (about 9 MB after a full refresh), `chrome.storage.local` holds 10 MB, and the browser sends each change of that storage to every open page in which a script of the extension listens for setting changes. The Firefox build moved its lists in 0.3.25 for that reason (there it froze the browser). In Chrome the cost was a short stop of the open pages at each list refresh.
- What. The worker keeps the parsed lists in a database of the extension (IndexedDB, `adgecko-lists`; new file `src/general/list-store.js`). What an older version stored is moved one time at the start of the worker, one list at a time, and then removed from `storage.local`. No list is downloaded again for it. When the database does not open, the lists stay in `storage.local` as before. No new permission. The settings, the allowed sites and the hide rules stay where they were.
- Measured with `scripts/chrome-storage-probe.mjs` (new) in Chromium 158, a new profile, 12 open pages of 4 documents each, the real list refresh. Only 3 of the 9 lists could be downloaded there (the test machine's network refuses the other list hosts), so the full numbers are larger:

| Build | `storage.local` after the refresh | Lists in `storage.local` | Longest stop of an open page in the refresh |
|---|---|---|---|
| 0.3.28 | 5,053,949 bytes | 4,007,673 bytes | 332 ms |
| 0.3.29, new install | 1,046,276 bytes | 0 | 15 ms |
| 0.3.29, updated from 0.3.28 | 1,046,293 bytes | 0 (3 lists moved) | 19 ms while the lists moved |

- The measurement found a fault of the first build of this change, fixed before the release: the move only ran when a list was read, and an updated worker with unchanged lists never read one. The move now starts with the worker (`test/list-store.test.js`).
- Not moved: the hide rules (the `cos` keys, about 1 MB in the table above). The page scripts read them from `storage.local` directly in Chrome.
- UNVERIFIED in the owner's Chrome, and with all 9 lists.

### Changed: the package no longer has the unused threat snapshot

- `src/rules/threat-snapshot.json` (537,624 bytes) is read only by the signed threat feed, which has no feed address and no key in this build and does nothing. The file stays in the repository and the packer still writes it; `scripts/lib/package_files.py` leaves it out of the package (`NOT_PACKED`), and the gate no longer asks for it. The package is 10,243,884 bytes (was 10.77 MB; the gate's limit stays 11,000,000).
- The worker asks whether the file is there before it uses it. Without it the feed applies no snapshot rule and says so in its status; the threat tier itself (the `threat` ruleset and the rules of the downloaded lists) does not use the file and blocks as before.
- When the feed is set up, take the file out of `NOT_PACKED` again (`docs/feed-setup.md`).

### Added: essential hosts

- Essential hosts (the owner's decision of 2026-12-08): 24 hosts that payment forms, sign-in pages, captcha widgets and code libraries load from can no longer become a block rule, with each of their subdomains. The list is the new key `essential` in `src/rules/never-block-captcha.json`: 3 captcha hosts (`challenges.cloudflare.com`, `recaptcha.net`, `arkoselabs.com`), 14 payment hosts (Stripe, PayPal, Braintree, Square, Plaid), 5 sign-in hosts (Google, Microsoft) and 2 code-library hosts (`cdn.jsdelivr.net`, `unpkg.com`). Each entry has a vendor page that names the host as its source.
  - The packer (`is_never_block`) and the list refresh (`isNeverBlock`) drop a list line that names an entry. The threat tier (`protectedReason`) refuses an entry, a host below it and a parent of it.
  - No allow rule is added and no priority changes. The packed rule files are the same: no shipped rule blocks one of the 24 hosts as a host. The list is a guard against a wrong line in an upstream list.
  - The entries are exact function hosts. The tracker hosts of the same companies (`r.stripe.com`, `t.paypal.com`, `c.paypal.com`) stay blocked.
  - The two code-library hosts serve the files of anyone who publishes there, and the shipped URL rules (since 0.3.14) block 57 ad, pop-up and anti-adblock scripts on them by their path. Those blocks stay: on these two hosts a rule may block a file that it names (at least 8 characters of path), never the host or a folder of it (`namesOwnPath` in `scripts/lib/url-rules.mjs`). On the other 22 hosts no URL rule blocks anything.
  - `src/general/never-block-captcha.js` (generated) now also carries `ESSENTIAL`. `src/general/update.js` and `src/threat/protected-hosts.js` do not load without it.
  - UNVERIFIED in Chrome.
- Not part of this change: no list of trusted websites (banks, government), and the blocked anti-fraud and anti-bot hosts (ThreatMetrix, iovation, Sift, Signifyd, Forter, Riskified, PerimeterX, DataDome) stay blocked.

### Pull requests

- In this release: #81 (the fixes of the review of 0.3.27 and the follow-ups), #82 (the second pop-up run in Firefox, in `docs/firefox.md`), #85 (Firefox words in the popup and the settings page) and #63 (the essential hosts).
- Closed: #51 (a draft of the Twitch script vaft 37.0.0; 0.3.11 took vaft 68.19.1).
- Left open: #18, #19, #28 and #29 (the Android app "Adgecko Shield": plan, milestone 1, DoH, icon). Nothing replaced them; whether to go on with them or close them is the owner's choice.

## 0.3.28 (2026-12-09)

Firefox: pop-up tabs are stopped and closed (the owner's report of 2026-12-09: the Firefox build lets pop-ups open). The Chrome extension behaves as before.

Checked: the Deno suite, the release gate and the privacy check. In a real Firefox (162.0 on the owner's PC, the code of this version): `scripts/firefox-smoke.mjs --popups`, 45 of 45 checks passed, 29 of them pop-up checks on test pages with real clicks. Each pop-up that must close was closed and did not reach its destination, each tab that must open opened, the dot showed, and Firefox gave no warning. Two of the 29 (a click inside a frame of another site) proved nothing, because the test's click did not reach the frame; the script is corrected, and that run is still to do. UNVERIFIED: the owner's own Firefox on real pop-up sites, and the signed file. Record: `docs/firefox.md`, section 6.

### Found

In Firefox 162 on the owner's PC with the build of 0.3.27, 22 test pages that open a window the ways pop-up scripts do, with real clicks:

- The pop-up guard in the page worked: it stopped `window.open` with no click, from a click on plain page content, and a second window in one click.
- A pop-up to a page that the lists block did not load, but its empty tab stayed open, whatever opened it. Nothing closed it.
- After a click on plain page content, three ways of opening a window went around the guard, which only wraps the page's `window.open`: a link that the script makes and clicks, a form with a new-tab target, and the `window.open` of a new empty frame.

### Added (Firefox only)

- A pop-up blocker in the background page (`firefox/src/popups.js`). It looks at a tab only when a web page opened it, the tab is new and it is the tab's first page. Then:
  - the lists block the page: the empty tab is closed;
  - the last click on the opening page was a plain left click on page content (not a link, not a button) and the new tab goes to another site: the request is stopped and the tab is closed, whatever opened it;
  - the click was on a button or the like, and the lists block every request to the new site, also the site's own (an ad host): stopped and closed.
- What still opens: a link that you click (also with the middle button or a key held); a tab on the same site; sign-in, payment and share windows; a button that opens an ordinary site; a redirector with a site of its own (affiliate links); everything on a site with **Allow this site** or **Allow pop-ups on this site**, with the master switch off, and on Twitch, YouTube and Kick. With no click known, only a page that the lists block is closed. The last tab of the last window is never closed.
- A closed pop-up shows the magenta dot on the tab that opened it, and the popup offers **Allow pop-ups on this site**, as for the pop-up guard.
- How it knows the click: a small content script of the Firefox build (`firefox/src/gestures.js`) tells the add-on's own background page the kind of each real click or key press (page content, a link, a button, other) and the host names of a clicked link. No text, no address, no position, no key. The background page keeps the last report of a tab in memory for some seconds and stores nothing; nothing leaves the browser.
- No new permission.
- `scripts/firefox-smoke.mjs --popups`: about 30 pop-up checks with real clicks in a real Firefox. Tests: `test/firefox-popups.test.js`, `test/firefox-gestures.test.js`.

### Known limits

- A click on a button or a link that opens an ad site which the lists do not block whole still opens it (one window per click, the pop-up guard's rule). The lists' own pop-up filters are not asked yet for such tabs.
- A page that opens a wanted window to another site from a click on something that is no link and no button (a picture or a box with a click script) loses that window, now also when the page uses a made link or a form for it. The dot shows it; **Allow pop-ups on this site** lets the window open.
- The Chrome extension has the same three ways around its pop-up guard, and Chrome's extension interface cannot stop a tab's first request. Not changed in this version (UNVERIFIED in Chrome; measured in Firefox only).

## 0.3.27 (2026-12-09)

Firefox, script control in balanced mode: 31 same-owner site groups that Adgecko collected itself, for popular sites that Privacy Badger's list does not cover (the owner's request of 2026-12-09). The Chrome extension behaves as before; script control stays off until the user picks a mode.

Checked: the Deno suite, the release gate and the privacy check. UNVERIFIED: a real Firefox with balanced mode on these sites (the tests use the model of a Firefox background page).

### Added (Firefox only)

- `firefox/rules/script-owners-own.json`: 31 groups of sites of one owner, for example `whatsapp.com` with `whatsapp.net`, `quora.com` with `quoracdn.net`, `homedepot.com` with `thdstatic.com`, `bestbuy.com` with `bbystatic.com`, `lowes.com` with `lowescdn.com`, `rakuten.co.jp` with `r10s.jp`, `bild.de` with `bildstatic.de`, `elmundo.es` with `uecdn.es`. In balanced mode a page of one of these sites now runs the scripts of the owner's other domain without an **Allow** click. Before, the site's own script host was blocked there like a stranger's.
- Where the groups come from: page loads of the 710 most visited sites (Chrome UX Report) in a Chrome on the owner's PC, with each script and frame request and the names on each host's TLS certificate. A pair is in the list only with a public proof that one owner runs both sites: one certificate that names both (25 groups), a redirect of the second domain to the site (10 groups, 6 of them also with a certificate), or the owner's own page that names the domain (2 groups). The file names the proof and what the page load showed for each group. Record: `docs/same-owner-pairs-2026-12.md`.
- Not a source: Disconnect's entity list and lists made from it (CC BY-NC-SA 4.0, which a GPLv3 add-on cannot ship), also not as a checklist. Registration records were tried and name no owner for nearly every domain.
- A group that names a site of a Privacy Badger group joins that group (`uecdn.es` also works on `marca.com`). The filter lists still come first: a same-owner allow never lifts a list block.
- `test/firefox-own-owners.test.js`: each entry is a whole site with a recorded page load and a proof; no host where anyone can put a file, no shared delivery network, no library CDN; nothing that Privacy Badger's list already has; and balanced mode uses the groups both ways and still blocks a stranger's script.

### Not added

- About 45 pairs where the second domain looks like the site's own and no proof was found (`spotify.com` with `spotifycdn.com`, `temu.com` with `kwcdn.com`, `zalando.de` with `ztat.net` and others). They stay blocked in balanced mode until the user allows them. The list and the reasons: `docs/same-owner-pairs-2026-12.md`, section 5.

## 0.3.26 (2026-12-09)

Firefox: the NoScript import reads messy files and shows what it imported (the owner's answer of 2026-12-09: "add option to import. imports might be messy with no clear structure"). The Chrome extension is unchanged apart from the version.

Checked: the Deno suite, the release gate and the privacy check. UNVERIFIED in Firefox and with a real NoScript backup: the import was run in the Deno suite only.

### Changed (Firefox only)

- The import is still a button on the script settings page; nothing is imported unless you use it.
- It reads more than the exact NoScript backup: the site lists anywhere in a JSON file (a part of a backup works), a JSON list of sites, and plain text with one site per line or sites separated by spaces or commas. In text, a line such as `[UNTRUSTED]` or `blocked:` starts sites to block, `[TRUSTED]` or `allowed:` sites to allow, and in `name=value` only the value is read. A backup that is cut off is refused with a message that says so.
- Entries that are not web sites (`about:`, `file:`, add-on pages, a name without a dot, an e-mail address, a version number), NoScript's custom sites without scripts and its temporary sites are skipped, each with the reason. Your own allow or block of a site wins over the file.
- After an import the page lists the sites added and up to 20 skipped entries with the reason. **Undo this import** removes exactly the sites that import added.

## 0.3.25 (2026-12-09)

Firefox: the browser no longer stops after the add-on is installed (the owner's report of 2026-12-09: Firefox froze right after the install of the signed 0.3.22). The Chrome extension behaves as before. This version replaces the Firefox builds of 0.3.22 and 0.3.24: 0.3.24 was a Chrome change and its Firefox build has the same fault as 0.3.22. (There is no 0.3.23.)

Checked: the Deno suite, the release gate and the privacy check. Measured in a test Firefox 161 on the owner's PC (headless, a new profile, the build folder loaded as a temporary add-on, the real list refresh, `scripts/firefox-freeze-probe.mjs`), 12 tabs of 4 frames each:

| Build | Longest stop of Firefox's window | Memory peak | `storage.local` |
|---|---|---|---|
| No add-on | 12 ms | 1,481 MB | |
| 0.3.22, signed | 45,716 ms | 19,420 MB | 15,596,913 bytes |
| 0.3.25 | 24 ms | 1,759 MB | 3,760 bytes |

With 30 tabs (150 documents) 0.3.25 gave 55 ms and 3,205 MB (2,478 MB before the install). The list refresh ended 6 seconds after the install (0.3.22: 40 seconds). One request of a test page took 0.8 seconds in the second the refresh ended. All 16 checks of `scripts/firefox-smoke.mjs` passed with the 0.3.25 build. UNVERIFIED: the signed 0.3.25 in the owner's own Firefox with real sites, and the update of an installed 0.3.22 (the one-time move of its stored data runs only in the tests so far; each removal step is sent to the open tabs one last time, so a fresh install is the safer way from 0.3.22).

### Fixed (Firefox only)

- The cause. After an install the add-on downloads its lists. 0.3.22 kept the parsed lists and the rules made from them, about 15 MB, in the add-on's storage (`storage.local`). Firefox sends each change of that storage, with the whole old and new value, to every open tab and frame in which a page script of the add-on listens for setting changes. So the cost grew with the number of open tabs. Measured in a test Firefox 161 on the owner's PC with 12 tabs of 4 frames each: Firefox's own window stopped for 45.7 seconds and the memory rose to 19.4 GB. With the list download refused: 1.3 seconds. Without the add-on: 12 ms.
- The fix. The Firefox build keeps the parsed lists, the dynamic rules and the hide rules in a database of its background page (IndexedDB), which no tab listens to. A page asks the background page for its own hide rules. What 0.3.22 stored is moved there one time and then removed from the storage, in steps with a pause. The settings and the allowed sites stay where they were.
- The hide rules were the second half of the cause: about 8,600 small keys, written at the install and again at the list refresh. With only the lists moved, the 45 second stop was gone (2.8 seconds), but the memory still rose to 17.2 GB.

### Added

- `scripts/firefox-freeze-probe.mjs`: opens tabs in a test Firefox with a new profile, installs the add-on as a user does, lets the real list refresh run, and measures the longest stop of Firefox's window, of the pages and of requests, and the memory. Optional, not in CI.

### Not changed

- The Chrome extension. The shared worker now asks the build for a list store (`GeckoListStore`); the Chrome build has none and stores as before. Measured in Chromium with the extension loaded: a 4 MB storage write of the worker costs the open pages a pause of about 0.2 seconds at 60 documents and 0.5 seconds at 280. It happens at a list refresh (every 12 hours). Moving the Chrome build to the same kind of store is a possible later change.
## 0.3.24 (2026-12-09)

Twitch: after an ad break that the break pool covered, the stream catches up to where it was before the break (the owner's report of 2026-12-08: sound out of step after one to two hours, and the request to make the stream catch up after a backup break).

Checked: the Deno suite, the release gate and the privacy check. In the test browser on the owner's PC, not signed in, with the real player in two real ad breaks (206 and 222 s, both covered by the pool): the catch-up ran 30 and 35 s at 1.1x and brought the stream 3 s closer to live each time, without a seek and without a pause of its own. UNVERIFIED: the installed build, a signed-in viewer.

### Fixed

- After a covered break the player played about 7 s behind the newest video it had, not the usual 1 to 2 s, and stayed there. Twitch's player does not catch up by itself, and it sets any other speed of the video straight back. Now the pool's worker tells the page when such a break ended; 6 s later the video plays at 1.1x until the distance from before the break is back (2 minutes at most). The speed that Twitch's player asks for in that time is kept aside and given to it at the end. A pause or a stall ends it at once. Not after a break that the vendored script handled (it reloads the player), and not when the pool is off. Record: `docs/twitch-ad-breaks-2026-12.md`, section 9.

### Measured, not changed

- Sound and picture: over 64 minutes and 5 breaks, with the pool on and off side by side, the pool did not move sound against picture (the closest pair of pieces stayed 25 to 26 ms apart). So the drift that the owner saw has another cause; nothing in Adgecko was changed for it. A test switch to compare: `localStorage` key `gk.twitch.breakPool` = `off` on the Twitch page.

### Known limits of 0.3.24

- The catch-up brings back the distance from before the break. When Twitch's player itself jumps over a gap after a break and then plays farther behind (seen once: about 5 s), that is the distance it keeps.
- The vendored file is unchanged; the catch-up is in `src/twitch-vendor-prelude.js`.

## 0.3.22 (2026-12-08)

Firefox build (the owner's requests of 2026-12-08: a Firefox version made for Firefox, not a copy of the Chrome choices, and one add-on in place of uBlock Origin, NoScript and Privacy Badger). The Chrome extension is unchanged apart from the version.

Checked: the Deno suite, the release gate and the privacy check. In a real Firefox 161 on the owner's PC, all 16 checks of `scripts/firefox-smoke.mjs` passed: blocking, element hiding, threat blocks, **Allow this site**, the YouTube response rewrite, script control in its three modes and the master switch. UNVERIFIED: the popup and the settings page by hand, Twitch, YouTube and Kick playback in Firefox, the signed install and its automatic update. The smoke script's idle check failed because of the test setup (the first list refresh failed slowly on Windows and kept the background page busy); the script is corrected, the check not run again yet.

### Added (Firefox only)

- The Firefox add-on, built from the same files as the Chrome extension by `scripts/build-firefox.mjs`. It does not use declarativeNetRequest: its own matcher on Firefox's blocking `webRequest` reads the same rules, so it blocks what Chrome blocks. Firefox 148 or later. `docs/firefox.md`.
- YouTube: uBlock Origin's Firefox-only filters take the ad entries out of YouTube's player data before the page reads it.
- Script control (the NoScript part), off by default. Balanced: a site's own scripts, its owner's other sites (Privacy Badger's list) and checked services (captchas, payment, sign-in, code libraries) run; other scripts wait for **Allow** in the address-bar panel, for the site, the tab or everywhere. Strict: no script at all. A NoScript backup can be imported. Stream sites, **Allow this site** and the master switch are never script-controlled.
- When Firefox's site access for Adgecko is switched off, the toolbar icon shows a red "!" and a panel that asks for it again.
- Signing: `.github/workflows/firefox-sign.yml` signs each release at addons.mozilla.org (self-distributed: a signed file, no store page) and attaches `adgecko-firefox-<version>.xpi` to the release. It runs once the owner's Mozilla API key is in the repository secrets. Firefox then updates the add-on by itself from the latest release (UNVERIFIED until the second signed version).

### Not changed

- The Chrome package: no file of `src/`, the gate and the Chrome workflows changed; only the version.
- Not built into the Firefox add-on: Privacy Badger's learning, and its tracker list (measured: it adds little beyond EasyPrivacy). For Global Privacy Control the script settings page points to Firefox's own switch; Adgecko sends nothing.

## 0.3.21 (2026-12-08)

Scam sites (the owner's request: keep improving the blocking on ordinary websites, with malicious and scam hosts; owner decision 47 of 2026-12-08). The threat tier now also blocks the hosts of HaGeZi Fake: fake shops, fake streaming sites, rip-offs and subscription traps.

UNVERIFIED as an installed build in the owner's Chrome. Checked: the Deno suite, the release gate and the privacy check; the threat rules are built by the same compiler as before.

### Added

- HaGeZi Fake (`hagezi_fake`, `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/fake.txt`, GPL-3.0) as a source of the threat tier. On 2026-12-08 it had 10,106 hosts; 10,099 of them are new to the threat tier, and none was among the 10,000 most visited sites (Chrome UX Report list). The threat tier has 26,062 hosts in 326 rules (was 15,963 in 200).
- Like the other threat lists, a scam host is blocked on every page, also when it is opened as a page; **Allow this domain** in Settings lets it through, **Allow this site** does not.
- The list is downloaded with the other lists every 3 hours, from the host that HaGeZi Pro mini already uses. No new permission.

### Changed

- A list can now feed only the threat tier (`threatOnly` in `src/general/update.js`, `threat_only` in `scripts/pack-filter-lists.py`). HaGeZi Fake is such a list: its hosts are not packed a second time into the ordinary list rules, which keeps the package under the size limit of the gate (10,757,369 of 11,000,000 bytes).
- The list pack of this release reads the list copies of 2026-12-08 04:27 UTC again (HaGeZi Fake at 20:45 UTC). With the packer of 0.3.15 it now adds the 1,106 ad landing page entries to the list rules: the `general` ruleset has 19,080 rules (was 19,066).

- After the update, the first list download adds about 10,000 new threat hosts at once. The jump guard of the threat tier can hold these dynamic rules until a later download confirms them; in the meantime the static threat ruleset of this release already blocks the same hosts.

### Not changed

- No phishing feed (owner decisions 13 and 18b). HaGeZi's threat intelligence lists (TIF) are not used.

## 0.3.20 (2026-12-08)

False positives on popular sites (the owner's request: keep improving the blocking on ordinary websites, with checks on popular sites). Two checks of the 0.3.17 rules on 2026-12-08 (`docs/popular-sites-check-2026-12.md`): a host check of the 10,000 most visited sites (Chrome UX Report top list) and real page loads of 181 popular home pages, with every request decided by the test matcher. They found three sites that a hosts-format list (HaGeZi Pro mini) took their own files away from. Nearly all other blocks of a site's own hosts were its analytics and ad servers, blocked by the same lists as in uBlock Origin.

UNVERIFIED as an installed build in the owner's Chrome: the page loads ran in a test browser without the extension, and the rules were applied by `test/fixtures/dnr-matcher.js`, not by Chrome.

### Fixed

- `bleacherreport.com`: its own API (`prd.api.bleacherreport.com`: signed-in state, consent, feature flags, video playback information) was blocked on the site. It now loads there.
- The AdSense publisher dashboard (`adsense.google.com`) and TikTok Ads Manager (`ads.tiktok.com`) lost their own files. They now load on these sites.
- Each of these hosts stays blocked inside every other site.

### Added

- `scripts/adgecko-exceptions.txt`: this project's own exceptions list, read at pack time for URL rules only (`scripts/url-rule-sources.json`, entry `adgecko_exceptions` with a `file`; only `@@` lines). Each exception names the site, what broke and the check that found it, and applies on that site's pages only. 3 exceptions; the `general` ruleset has 19,066 rules (was 19,063).
- `test/own-exceptions.test.js`: the list stays narrow (exceptions only, each on its own site, priority of the list rules, the host still blocked from another site).
- `docs/popular-sites-check-2026-12.md`: method, numbers and findings of both checks, and what is open.

## 0.3.19 (2026-12-08)

Twitch, a small follow-up to 0.3.18, and two findings from the live test.

### Fixed

- After an ad break that the vendored stream script handled (for example one that was running when the channel was opened), its clean backup and the player's own session, which still listed the last ad, came in turn. Each change ended and started a "break" in the break pool: the console showed "ad break on" and "ad break over after 0 s" about each second for some seconds, and the pool dropped its sessions each time. Now an ad playlist that lists only ads of the break that just ended, or a later ad of the same pod (before the end of the pod that Twitch told), starts no new break. Seen live three times with 0.3.18 (test browser on the owner's PC, not signed in, not an installed build). With the first part of the fix, in two windows of such a break: more than 30 such playlists were passed without a new break, and one extra "on" and "over" pair came when the player's session listed the second ad of the pod. The second part of the fix is for that case. With both parts, seen live after the release was prepared: in two windows of another such break, more than 70 such playlists were passed and no new break was started.

### Found (no code change)

- An ad at the moment a channel is opened is the channel's break window, not an ad for one viewer: two windows (the same viewer and a new viewer) got the same ad pod 110 s after the channel's break began, and new sessions made by raw requests without any identity at that moment had ads too (6 of 6). No session made then is clean, so this case cannot be covered on the client.
- The earlier start of 0.3.18 seen in real breaks: breaks 23 s, 40 s and 81 s after a channel was opened were covered from 7, 17 to 20 and 20 prepared sessions (pauses: one of 8 and 10 s in two windows; none; one of 4 s). With 0.3.16 there was no pool, or a small one, at those times. The breaks of 40 s and 81 s ran with the code of this release (127 s and 170 s long).

### Not changed

- The vendored stream script, the pins, the release gate, the manifest's entries and the permissions. The pool sends the same requests as in 0.3.18.
- Everything outside Twitch.

### Known limits

- As in 0.3.18. In addition: when Twitch tells no pod length, the pool takes 3.5 minutes as the end of the pod; a new break in that time after a break that the vendored script handled would be left to the vendored script. Not seen.

### Tests

- `test/twitch-break-pool.test.js` (25 tests): two new tests. After a break without a pool, a clean backup and the ad tail of the player's session in turn give one break line, not one each second; a later ad of the same pod, listed after the change, starts no new break. Both failed before the fix.

## 0.3.18 (2026-12-08)

Twitch, a follow-up to the break pool of 0.3.16: shorter pauses at the start of an ad break, and a pool that is ready sooner after a channel is opened.

### Changed

- Low-latency hints stay in the pool's playlists. Twitch's player asks for its stream in low-latency mode (`fast_bread`). Then each playlist names the next two segments before they are finished (`#EXT-X-TWITCH-PREFETCH`). Since 0.3.16 the pool asked for its sessions without this mode and took such lines out. Now its master requests copy the player's `fast_bread` value, and the lines stay. A segment file has the same address for each session of a channel (only the playlist gets the ads), so the player gets about 4 s more of live video from each pool read. Measured with raw requests on 2026-12-08: with `fast_bread=true` a playlist has two such lines, without it none.
- The pool starts sooner: after about 6 s of clean playback (was 20 s), and two sessions at a time until it has 10 (then one each 2 s, as before). On a channel that starts each session with an ad, the second step waits for the trial, as before.
- A prepared session that was read in the 12 s before a break starts is not used in that break. Twitch counts such a session as playing, and it gets ads (`docs/twitch-ad-breaks-2026-12.md`, section 4).

### Tested

- Live, on 2026-12-08 from 06:22 UTC, with the real Twitch player in a test browser on the owner's PC (a visible Chrome, not signed in, no extension; the prelude and the vendored script were loaded into the page before the page's code, and the packed network blocks were copied; this is not an installed build). Three large channels, each in two windows side by side: one with this release's prelude, one with the prelude of 0.3.16. Details: `docs/twitch-ad-breaks-2026-12.md`, section 6, "With 0.3.18".
  - 3 real ad breaks of 104 to 154 s, each seen in both windows. With 0.3.18 the picture never paused for 3 s or more, with 15 to 20 clean reads from the pool, each with the two hints. With 0.3.16 in the same breaks: one or two pauses of 4 to 6 s in each break.
  - No notice and no player reload in any window.
  - The pool was full 34 to 38 s after a channel was opened (0.3.16: 56 to 58 s).
  - Two more windows opened two channels again each 100 s (about 40 openings). Two breaks came, both 1 s after an opening, as the new viewer's own ad (the windows open longer had no break). No pool can cover that: the picture stopped for 87 and 56 s with the notice, as before. No break began 10 to 60 s after an opening, so that case is shown only by the tests.

### Not changed

- The vendored stream script, the pins, the release gate, the manifest and the permissions. The requests of the pool go to the same Twitch hosts as in 0.3.16.
- Everything outside Twitch.

### Known limits

- A break that starts in the first seconds after a channel is opened (Twitch can start an ad of the new viewer's own at that moment) cannot be covered: no session exists yet. The picture then stops as in 0.3.11, with the notice.
- A break 10 to 60 s after a channel is opened was not seen in the live test; the tests show that the pool covers it from about 20 s on, with fewer sessions and so with a longer pause than later in a stream.
- After a break that the vendored script handled, the console can show many short "ad break on" and "ad break over after 0 s" lines for some seconds, when its clean backup and the ad playlist come in turn. The picture is not changed by it.
- The other limits of 0.3.16 stay.

### Tests

- `test/twitch-break-pool.test.js` (23 tests): the model of Twitch now gives the two hints to a session that asks for low latency. New tests: the pool asks for low latency and the player gets a new segment each 2 s in a break of one minute, without a wait of more than 2 s; a break 25 s after the channel was opened is covered from sessions that were read at least 10 s before it, without an ad segment. Changed tests: the start after 6 s, two at a time, and the hints in the playlist with shifted segment numbers.

## 0.3.17 (2026-12-08)

Ads and spam on ordinary websites (the owner's request of 2026-12-07). An audit against the default lists of uBlock Origin and AdGuard found the largest gap: Adgecko used only the list lines that name a whole domain. A list line with a URL pattern (`||site.example/ads/`, `/adframe.`) blocked nothing, and a list exception with a path or with options lifted nothing, so some blocks were wider than the lists mean them. Both are now in the package as URL rules. The second finding was a false positive: a hosts-format list that names a site's own domain took the site's own files away from the site.

UNVERIFIED as an installed build in the owner's signed-in Chrome. Checked in Chrome for Testing 158 with the unpacked extension and no network: Chrome loaded all 19,063 rules of the `general` ruleset (none refused), the browser's own matcher gave the expected answer for the 196 asserted requests of `test/fixtures/dnr-corpus.json`, and 405 sampled URL rules each decided a request made for them.

### Added

- URL rules in the packed `general` ruleset: 16,294 rules (11,444 block, 4,850 allow), each with a `urlFilter`. `scripts/pack-url-rules.mjs` and `scripts/lib/url-rules.mjs` build them from the list downloads of the pack, and `scripts/merge-dnr-rules.py` gives them the ids after the domain rules. Sources (`scripts/url-rule-sources.json`): EasyList, AdGuard Base, the uBlock Origin badware list, Dandelion Sprout's Anti-Malware List, EasyPrivacy (only the exceptions for hosts that the packed lists block), and four lists that are read at pack time for these rules only: uBlock filters, uBlock unbreak, uBlock quick fixes and the EasyList notification filters (web push prompts). The extension does not download these four lists; the URL rules change with a release.
- What these rules add for the user: ad and tracker files that share a host with real content, first-party ad paths, push-notification prompt scripts, the scam-page patterns of the malware lists, and about 4,850 list exceptions that keep sign-in, payment, player and shop pages working where a list block was too wide.
- Guards of the converter. Each one only blocks less than the list line:
  - No block names a never-block, stream or captcha host. A block that is wide enough for any address (`http$domain=page.example`) leaves those hosts out.
  - Opening a page is blocked only for a named host that is not exempt, or by a pattern of 8 or more characters from a malware list. A `$popup` filter blocks a new page only for a host that the lists block whole, or from a malware list.
  - A generic pattern of fewer than 4 characters needs named pages. A regular expression, a wildcard in the host, a non-ASCII pattern and a pattern that matches no address are not converted. Filters that need a redirect or a changed reply (`$redirect`, `$csp`, `$removeparam`, `$replace`) are not converted.
  - An exception that names no host and no page would allow its text on every host. It is anchored to its host when the text starts with one, else it stays for the page's own site only.
  - `!#if` blocks of the lists are read as a Chromium Manifest V3 reader reads them.
  - The pack stops, and writes nothing, when the URL rules are over 22,000 rules or 2,700,000 bytes.
- **Allow this site**, **Allow this domain** and the master switch act on the URL rules as on the other list rules (same ruleset, same priority 1).
- `scripts/pack-filter-lists.py --lists-from <folder>`: reads each list from a file in the folder and downloads nothing, for a machine that cannot reach the list hosts. `meta.json` records this mode as `list_input`.

### Fixed

- A site that a hosts-format list names whole lost its own files. Peter Lowe's list and HaGeZi Pro mini name whole domains with no options. When such a list names a site's own domain (the name right under a public suffix) and no other list blocks that domain whole, the entry is now a third-party block: the domain is still blocked inside other sites, and the site's own images, scripts and requests load on the site itself. 28,731 entries of the pack are of this kind. A subdomain entry stays a whole-domain block. The same rule holds for the lists that the browser downloads (`hostsListSites` in `src/general/update.js`). This is also the fix for the DNS-list case that 0.3.15 names as found and not fixed (real sites named as whole domains by a DNS list).

### Changed

- The ad landing page entries of 0.3.15 are not in this pack yet: it was made before 0.3.15 was merged. They still start with the first list download, as in 0.3.15; the next pack adds them to the packed rules.
- New list pack (lists read 2026-12-08 04:27 UTC): 154,291 whole-domain and 50,090 scoped entries in 2,764 domain rules; `general-network.json` has 19,063 rules. The pack leaves out 12,311 whole-domain entries that a parent entry already covers. The threat rules, the packed hide rules and `packed-cross.json` are from the same pack. For this pack the lists were read with `--lists-from`: the build machine cannot reach most list hosts, so the files came from the publishers' own copies on GitHub (uBlock Origin's asset mirror for EasyList, EasyPrivacy and the uBlock lists, AdGuard's filter registry, the malware-filter project's GitHub mirror for the URLhaus list) and, for Peter Lowe's list, from its own address through a browser on the owner's PC (SHA-256 checked after the transfer). `src/rules/LICENSES.md` has the SHA-256 of each file.
- Release gate (`scripts/release-gate.sh`, owner decision 45 of 2026-12-08): the package cap goes from 8,500,000 to 11,000,000 bytes. The package is now about 10.3 MB; the URL rules are about 2.4 MB of it (exact numbers: `TODO.md`, section 3). No other gate line changed.
- Privacy check (`scripts/privacy-check.py`, the owner's word of 2026-12-08): in `src/rules/*.json` the `urlFilter` values are not checked for personal strings, as the quoted hostnames already were not. They are URL patterns of the public filter lists, and one matched a pattern by chance. Everything else in these files, and every other file, is checked as before.
- `scripts/build-fake-replies.mjs`, rule 7: an allow rule with `domainType` `firstParty` covers only a pair of one site. The fake-reply table did not change.
- `src/general/update.js` exports `NEVER_BLOCK_SUFFIXES`; `keptBundledRules` does not copy the packed URL rules into dynamic rules.

### Tests

- New `test/url-rules.test.js` (24 tests): the converter line by line, each guard, the `!#if` reader, the merger's id and field checks, and the shipped URL rules (field limits, budget, no block on a never-block or stream host, no exception for every host).
- New `test/hosts-list-sites.test.js` (4 tests): the runtime and the packer decide the same way; the packed file has the sites as third-party rules and no entry under a whole-domain entry.
- `test/fixtures/dnr-corpus.json`: 143 more requests (210 in all): pages and files of well-known sites, captcha, sign-in, payment, CDN, font, map, player and chat widgets must stay allowed; ad paths must be blocked. `test/dnr-probe.test.js` runs them against the packed rules.
- Changed for the URL rules and the hosts-list rule: `meta-counts`, `navigation-scope`, `list-refresh`, `list-exception-allow-rules`, `hcaptcha-never-block`, `imasdk-never-block`, `docs-claims`.

### Not in this release

- Hide rules and scriptlets of the added lists (the storage limit, concern H1), filters that need a redirect, and the phishing lists (owner decisions 13 and 18b).
## 0.3.16 (2026-12-08)

Twitch (the owner's request: end the long stop of the picture in an ad break). With 0.3.11 the picture stopped on the last frame for the length of an ad break when every backup stream had ads. The owner saw 191 s on 2026-12-07. Since 0.3.16 the live stream plays through such a break in most cases.

What was measured first, on 2026-12-08, with raw playlist requests in about 19 real ad breaks (`docs/twitch-ad-breaks-2026-12.md`): Twitch switches a break on for the whole channel. The playing stream session gets ads, and each session that is opened during the break gets ads too, with any player type, platform or identity. That is why the stream script found no clean backup. But a session that was opened and read before the break, and then left alone, answered its next read during the break with a clean playlist of the last 30 s: 42 of 42 times, 17 s to 11 minutes after it was prepared. That read starts the session's own ads, so each session is good for one read.

### Added

- The break pool, in `src/twitch-vendor-prelude.js` (this project's own file; the vendored stream script `src/vendor/vaft.user.js` is not changed).
  - While a stream is watched, the pool keeps 20 prepared stream sessions for that channel: the first after about 20 s of watching, one more each 2 s, each replaced after 8 minutes, all made again after a break.
  - During an ad break it answers the player's playlist requests from them, one session each 6 to 26 s, spread over the break length that Twitch tells. The player gets the live stream in the quality it asked for. The vendored script sees no ad marker and does nothing.
  - A channel that starts each new stream session with an ad: a prepared session is read a second time after its own ad, and is ready then. The first such session is a trial; the other 19 follow when the trial was clean.
  - If a prepared session has ads two times in a row, if a request fails or if the pool is empty, the player's own playlist passes unchanged and the vendored script handles the break as in 0.3.11 (the picture stops, with a notice).
  - Where it runs: in the player's worker, in front of the vendored worker code. The vendored script starts that worker from a text of its own; the prelude wraps `window.Worker` and puts its function `pool` before that text. No text from the network is run.
  - Requests: for each session an access token from `gql.twitch.tv` (Twitch's public web client id; no cookies, no account, no device id), the master playlist from `usher.ttvnw.net` and one playlist. To Twitch only. `docs/permissions-and-privacy.md` and `.planning/codebase/INTEGRATIONS.md` name them.
  - Console lines on the Twitch page start with `[Adgecko]`: "ready for the next ad break of ...", "ad break on ..., about N s of ads: K prepared streams", "ad break over after N s: live stream shown from K prepared streams".
  - Switch for a test: on the Twitch page, `localStorage.setItem("gk.twitch.breakPool", "off")` and reload. There is no switch on the settings page.
- `docs/twitch-ad-breaks-2026-12.md`: the record of the measurements.

### Tested

- Live, on 2026-12-08, with the real Twitch player in a test browser on the owner's PC (a visible Chrome, not signed in, no extension; the prelude and the vendored script were loaded into the page before the page's code, and the packed network blocks were copied; this is not an installed build). Details and a table: `docs/twitch-ad-breaks-2026-12.md`, section 6.
  - 8 real ad breaks of 48 to 167 s began when the pool was ready. In each one the live stream played through the break from the pool (9 to 20 prepared sessions), with no notice in the player and no player reload. In 3 of them the picture never paused for 3 s or more; in 5 it paused one or two times, 4 to 8 s each, in the first 45 s.
  - In 5 of these breaks a second window without the pool showed the same break: the picture stopped for 31 to 112 s, with the notice for 41 to 134 s, and in at least two of them a player reload followed. The longest of these: a break of 137 s on a channel with prerolls. With the pool: two pauses, 6 s and 8 s. Without it: stopped for 100 s, then 4 s and 8 s.
  - The two longest breaks, 137 s and 167 s, each used all 20 sessions and ended without a stop of the picture at their end.
  - A ninth break (about 157 s of ads told by Twitch) was running when the test was closed: 5 clean reads in its first 30 s, and one pause of 12 s. The rest of it was not seen.
  - 8 breaks began in the first minute after a channel was opened: no pool yet, the picture stopped for 14 to 55 s with the notice, as in 0.3.11.
  - Channels that start each session with an ad (4 channels): the second read was clean for each prepared session (80 of 80), and the pool was full 4.5 to 5 minutes after the channel was opened. One midroll came on such a channel (the break of 137 s above): 20 of 20 sessions were clean at their third read.
- With raw playlist requests, before the build: about 19 real ad breaks on 7 large channels (see above).

### Not changed

- The vendored stream script, the pins, the release gate, the manifest's Twitch entry and the permissions.
- Everything outside Twitch.

### Known limits

- A break in about the first minute after a channel is opened finds no pool or a small one. The picture then stops as in 0.3.11 (seen: 14 to 55 s, with the notice). On a channel that starts each stream session with an ad, the pool is ready about five minutes after the channel is opened.
- In the first part of a break the stream can pause one or two times for a few seconds (seen: none to 14 s in sum, the longest single pause 12 s), and the player can drop to a lower quality for a moment. A longer break gives a longer pause, because the 20 sessions are spread over it. The cause is the player's small buffer: `docs/twitch-ad-breaks-2026-12.md`, section 6.
- After a break the stream is about 10 s behind live for a while; Twitch's player catches up by itself at 1.03 times speed.
- A break longer than about 8 minutes uses up the pool, and each change of quality during a break uses one session more. Then the vendored script takes over. Not seen: the longest break on 2026-12-08 had 167 s.
- The rule that the pool uses is Twitch's and not documented. Twitch can change it at any time (`.planning/codebase/CONCERNS.md`, H6).
- UNVERIFIED: the installed build in Chrome, and a signed-in viewer. All tests ran with the code loaded into the page of a test browser that was not signed in.

### Tests

- New: `test/twitch-break-pool.test.js` (21 tests). The worker part runs against a model of Twitch's break rules with a player that asks each 2 s: breaks of 1 and 3 minutes without an ad segment or a hole, the pool of 20, the 8 minute replacement, another quality, two codecs, the v1 playlist form, channels with prerolls, a break while sessions wait for their second read, a trial that keeps its ads, failed requests, refused token requests (the tries become rarer), an empty pool, shifted segment numbers, another channel, and a scan of the worker part (same ad markers and token hash as the vendored script, two fixed addresses, no other API).
- `test/twitch-vendor-prelude.test.js`: the page part sends no request and changes only `window.Worker`.

## 0.3.15 (2026-12-07)

Two changes against pop-ups and pop-unders, for sites with heavy ad spam (adult, streaming and download sites). The first one: the pop-up guard is now on by default (the owner's decision), and the Adgecko icon shows when it blocked a pop-up that you may want. UNVERIFIED in Chrome as an installed build.

### Changed (pop-up guard)

- **Block pop-ups opened without a click** is on by default on ordinary sites (never on Twitch, YouTube and Kick). Before, it was off. If you turned it off yourself after this update, it stays off. An "off" that was stored before this update is not kept, because the settings page stored every switch and the value was only a copy of the old default.
- What the guard blocks did not change: a window that a page opens without a click, a second window from one click, and a window to another site from a click on plain page content. Sign-in, payment and share windows on its list still open.

### Added (pop-up guard)

- When the guard blocks a pop-up, the magenta dot shows on the Adgecko icon of that tab (as before), and the text that shows when you hold the mouse over the icon now says that a pop-up was blocked.
- The Adgecko window shows a card at the top: "A pop-up was blocked on this page." with the button **Allow pop-ups on this site**. One click turns the guard off for that site only. Then click the link or button on the page again; no reload is necessary. Ad blocking, ad box hiding and the clipboard guard stay on.
- **Block pop-ups again** in the same card takes it back. The settings page lists the site under the per-site switches as "Pop-ups allowed", with the same button.

### Limits (pop-up guard)

- The guard still lets through the first window that a click on a link or a button opens. Many pop-unders open this way. The page blocks of this release stop the ad page of such a pop-under when the lists name its host.
- The offer in the Adgecko window shows one time for each blocked pop-up. The next blocked pop-up on the site brings the dot and the offer back.

### Tests (pop-up guard)

- `test/settings.test.js`: the default, the settings version step. `test/popup-allow-page.test.js`: the card, the button, the way back, where the card does not show. `test/background-message.test.js`: the hover text. `test/wave2-ux-settings.test.js`: the row on the settings page. `test/art-rules.test.js`: the approved popup elements now include the card.

The second change is for sites with heavy ad spam (adult, streaming and download sites): the ad page that a pop-under or a forced redirect opens is now blocked when it is on an ad host that the lists name for pop-ups. Before, only the requests inside a page were blocked for such a host, and the ad page itself opened. The rule is narrow on purpose, so that no site that a person opens on purpose is caught. The new rules come with the downloaded lists (each list is downloaded again one time after the update); the packed lists get them at the next pack. Tested with the offline rule matcher and on the lists of 2026-12-08 (UTC). UNVERIFIED in Chrome.

### Added (ad pages of pop-unders)

- Ad landing pages (`popupLandingEntries` in `src/general/update.js`, `popup_landing_entries` in `scripts/pack-filter-lists.py`). The lists name pop-up ad hosts with a popup-only filter (`||host^$popup`). Chrome's rule engine has no pop-up type, so these filters were dropped, and a whole-domain rule never matches the opening of a page. Now such a host gets a rule for the page itself (`main_frame`, priority 1, in the list id series) when all of these hold:
  - The filter is in EasyList or AdGuard Base, and no list withdraws it with `$popup,badfilter`.
  - EasyList, EasyPrivacy or AdGuard Base also blocks the host, or a parent of it, as a whole domain. Every request to it is blocked on every page already, so it is no usable site. A DNS list (HaGeZi, Peter Lowe) alone does not count: those lists also name real sites.
  - No list has an exception that can let a pop-up or a page through for the host, a parent or a subdomain of it: an exception with `$popup`, `$document` or `$all`, or one with no options at all that is not for a script, style, picture, font or media file. AdGuard Base lets the click path of an affiliate network through with such a line.
  - The host is not a stream or player host, not a never-block host and not on the navigation-exempt list.
- With the lists of 2026-12-08 this gives 1,106 hosts (14 rules) next to the 728 hosts that already had a page block from a `$document` or `$all` filter. Among them: `exoclick.com`, `popads.net`, `magsrv.com`, `realsrv.com`, `propellerads.com`, `adcash.com`, `ad-maven.com`, `onclickads.net`, `ero-advertising.com`, `adspyglass.com`, `adxpansion.com`, `doublepimp.com`, `hilltopads.com`.
- What stays unblocked, by design:
  - A filter with `$popup,third-party` (30 in EasyList). It names a real site that ads open, for example a cam site. Chrome cannot tell a typed address from a pop-up, so a rule would block the site for the person who wants it.
  - A host that has only a pop-up filter and no whole-domain block from a browser list (about 1,000 of the 2,478 in EasyList): a scam landing page or a real site, and the lists do not say which.
  - A host with such an exception for a subdomain or a path. This leaves out `exosrv.com` today.
  - Pop-up filters with a path, and generic ones (about 190 in EasyList). They need URL rules, which is other work.
- Two affiliate networks join the navigation-exempt list in `src/general/filter-options.js`: `vcommission.com` and `omgpm.com`. EasyList blocks both whole and has a pop-up filter for both, so they would have got a page block, and a person follows an affiliate link on purpose.

### Changed (ad pages of pop-unders)

- `PARSER_VERSION` is 7 (was 6). The stored copy of a list now keeps two more fields: `popupCancel` (the hosts of `$popup,badfilter` lines) and `popupAllow` (the hosts of exceptions that can let a pop-up or a page through). Each install downloads and parses each list again one time; until then the packed rules stand in, as with each bump before.
- With one of EasyList, EasyPrivacy or AdGuard Base without a parsed copy (a failed download with no saved copy), no ad landing page rule is made in that run, because the exceptions of that list are not known.
- The user's switches work as for every list rule: the master switch and the ad lists switch remove these rules, **Allow this site** on the site that opens the pop-up lets it through, and **Allow this domain** for the ad host opens it in every case.

### Tests (ad pages of pop-unders)

- New `test/popup-landing.test.js` (8 tests): the parser keeps the pop-up data; only a pop-up host that a browser list blocks whole and that has no exception gets a page block; 14 kinds of host that must never get one (a dating site with a pop-up filter only, a cam site with `$popup,third-party`, a company site with a third-party block, a withdrawn filter, an affiliate click path, a host that only a DNS list blocks, navigation-exempt and stream hosts, a host whose block an exception lifts); each condition alone; nothing with a browser list missing; the cap; **Allow this site** and **Allow this domain**; a full list refresh; the packer gives the same entries as the runtime.
- `test/fixtures/dnr-corpus.json`: 20 new requests that must stay allowed (87 in total). They are the pages of 12 well-known adult sites that ads also open in pop-ups (typed, and four as a link from a search result), two affiliate click paths, and the company sites of two ad networks. `test/dnr-probe.test.js` checks them against the packed rules, so a later pack that blocks one of these pages fails the suite.
- One check outside the suite: on the lists of 2026-12-08 the runtime function and the packer function gave the same 1,106 hosts.

### Known problems (ad pages of pop-unders)

- UNVERIFIED in Chrome: all of the above. The tests use the offline matcher (`test/fixtures/dnr-matcher.js`).
- The tab of a pop-under still opens. It shows Chrome's "blocked by an extension" page in place of the ad. Adgecko has no permission to close a tab.
- A typed address of one of these ad hosts is blocked too (Chrome's rule engine cannot tell it from a pop-up). **Allow this domain** on the settings page opens it.
- The packed rules do not have these rules yet (the pack needs the list hosts, which this session could not reach). After an install or an update, they start with the first list download.
- Found and not fixed here (it is in the list merge, which other work changes now): a DNS list names some real sites as whole domains, for example `stripchat.com` and `flirt4free.com`. The rule has no first-party or third-party part, so on the site itself its own scripts, styles and pictures are blocked while the page opens. The fix is planned with the next pack.

## 0.3.14 (2026-12-07)

News sites (the owner's request of 2026-12-07: help with news-site blocks). Scope, agreed with the owner: "turn off your ad blocker" walls and the scroll locks and blur that come with them. Not in scope: walls for subscribers. Adgecko does not unlock paid content.

What the audit found: the packed lists already block the usual detector services by host (Google's message service, Admiral, Blockthrough and others). Adgecko had nothing for the wall that a site shows by its own code after that: no script rules, and the hide rules are plain CSS selectors. uBlock Origin and AdGuard solve this with thousands of script rules for single sites. Adgecko cannot load such rules for a site at page start with the permissions it has (the release gate forbids the `scripting` permission), so 0.3.14 takes the wall away after it shows.

### Added

- Wall remover, feature `adblockWalls`, on by default: **Remove "turn off your ad blocker" walls** on the settings page (for all sites or for one site). The last part of `src/cosmetic.js`, on ordinary sites only (never on Twitch, YouTube or Kick).
  - A wall is a box over the page (a modal dialog, or a fixed or absolute box in front of the middle of the window) with a text of at most 1,500 characters that names an ad blocker and also asks for something or says that a blocker was found. Both parts must be there. English and the usual forms in German, French, Spanish, Portuguese, Italian, Dutch, Polish, Russian, Turkish, Japanese, Korean and Chinese.
  - The script hides the wall (and closes a modal `<dialog>`), hides an empty cover over the whole window, gives the page its scrolling back and takes a blur off the content. Inline styles only; the old styles come back when the switch goes off.
  - A wall in a frame of the page: the frame reports that its whole text is a wall text, and the top frame hides the box of that frame.
  - Never touched: a wall for subscribers, a consent box, a newsletter box, a login dialog, a box that holds a part of the page (`main`, `article`, `nav`), text in the page flow, a notice smaller than 20 % of the window on a page that still scrolls.
  - **Allow this site** and the master switch turn it off. It is not part of **Fix this site**.
- `scripts/walls-live-harness.js`: the live survey used for this release (not in CI, not in the package).

### Tested

- Live, on 2026-12-07, in a test browser on the owner's PC (a visible Chrome, not signed in, no extension; the packed network blocks, the generic hide rules and the wall script were copied into each page; this is not an installed build): 80 news and magazine sites, the home page and one article of each.
  - A wall showed without the wall script and was gone with it, and the page scrolled again, on 12 sites: howtogeek.com, gamerant.com, cbr.com, screenrant.com, xda-developers.com (one wall script of one publisher, a modal dialog with a blur), nypost.com, thesun.co.uk, news.com.au, weather.com, foxnews.com, livemint.com and techcrunch.com.
  - No change on the other sites. Consent walls (for example spiegel.de, welt.de, focus.de, chip.de, theguardian.com, accuweather.com) and subscriber walls and meters (for example marketwatch.com, latimes.com, thestar.com, mercurynews.com) stayed as the sites made them. A line in the page that asks to disable the ad blocker (wsj.com, barrons.com) stayed: it is not a box over the page.
- The same script in headless Chromium on made-up pages: a fixed wall, a modal dialog with a blur, a wall in a shadow tree, a wall in a frame of another host, a subscriber wall in a frame, a subscriber wall over the page, and **Allow this site**.

### Not changed

- The release gate, the frozen files, the network rules (`scripts/merge-dnr-rules.py`, ids, priorities and limits), the manifest entries (only the version).
- No detector is stopped before it runs. A site that removes the article itself when it finds a blocker still does that.

### Known limits

- UNVERIFIED as an installed build in Chrome, and signed in.
- At most 6 walls for each page load. A wall in a closed shadow tree is not read. A wall in a frame deeper than one level is not read.
- The wall in a frame was tested only on made-up pages: no live site of the survey showed one.

### Tests

- `test/adblock-walls.test.js`: 18 tests. The wall texts seen live match; subscriber, consent, newsletter and login texts do not. On a model of a page: a wall, its cover, the scroll lock and the blur; a modal dialog; a subscriber wall with a lock and a blur stays untouched; a page shell around a wall is never hidden; a small notice; the limit of 6; a wall in a frame. The wiring: the feature entry, the switches, and that the script adds no element, class or attribute.
- `test/settings.test.js`: the registry has 15 features.

## 0.3.13 (2026-12-07)

YouTube Music and YouTube Kids (the owner's choice of 2026-12-07). Nothing in this release was seen in Chrome: the container that built it cannot reach these sites.

### Added

- One new manifest entry runs the uBlock Origin page-world bundle (`src/vendor/ubo-youtube.js`) in the top frame of `music.youtube.com` and `www.youtubekids.com`. The bundle has a block for these two hosts with the 7 filters that uBlock Origin has for them (uAssets `0453b034`): they remove `adPlacements`, `adSlots` and `playerAds` from the player data. UNVERIFIED in Chrome: an ad on YouTube Music or YouTube Kids with the installed build.
- The popup on these two sites no longer says "Malware blocking only". It shows the normal status, the same as on YouTube.

### Not changed

- `src/youtube.js` (the start watchdog), the isolated script and the two hide sheets do not run on these sites.
- No switch turns the bundle off there, the same as on YouTube. The master switch still stops the YouTube network rules.
- YouTube Studio and YouTube TV are not covered.
- The release gate. Its host check reads the `src/youtube.js` entry, and that entry did not change.

### Tests

- `test/ubo-youtube.test.js`: a run of the bundle as each of the two hosts (the ad fields are removed, no hook of the YouTube site is installed) and the shape of the manifest entry.
- `test/settings.test.js`: the worker's answer to the popup for the two hosts (not limited; the threat tiers and the vendored scriptlets).

## 0.3.12 (2026-12-07)

YouTube (the owner's request of 2026-12-07: better YouTube ad blocking). A comparison with uBlock Origin (uAssets `0453b03`), AdGuard and EasyList of that day found no missing filter on the YouTube site: the uBlock Origin layer of 0.3.9 equals upstream. The gaps were places where the layer did not run, and some hide rules. Nothing in this release was seen in Chrome: the container that built it cannot reach YouTube.

### Added

- YouTube players that other websites embed. Two new manifest entries run the uBlock Origin layer in every `/embed/` frame of `www.youtube.com` and `www.youtube-nocookie.com`: `src/vendor/ubo-youtube.js` in the page world, and `src/vendor/ubo-youtube-isolated.js` with `src/vendor/ubo-youtube.css`. Before, only the network rules applied in these players (owner decision 4, "documented as not covered"). uBlock Origin applies the same filters in these frames. `src/youtube.js` (the start watchdog) and `src/youtube-ads.css` do not run there. UNVERIFIED in Chrome: an ad in an embedded player with the installed build.
- The generated layer has a host block for `www.youtube-nocookie.com` (8 filters of uAssets: they remove `adPlacements`, `adSlots` and `playerAds` from the player data, and the ad entries of the Shorts sequence). `scripts/sync-ubo-youtube.mjs` has the host in `HOSTS`. The manifest matches only the `/embed/` paths of that host.
- `src/youtube-ads.css`: 9 hide rules that EasyList and AdGuard have and Adgecko did not (decision 22): the ad card between Shorts, the companion ad of the mobile site, the merchandise shelf under a video, the shopping shelf, and product stickers and the product badge in the player. UNVERIFIED in Chrome.

### Changed

- The uBlock Origin YouTube filters are from uAssets `0453b034abd6ceed7b8541b4851e10772f2fb5fb` (before: `1a9e21a`). The filters for the YouTube site did not change between the two; only the commit line of the generated files and the new host block are different.

### Not changed

- No switch turns the uBlock Origin scripts off, in embedded players the same as on YouTube: the master switch and **Allow this site** (also on the embedding website) do not reach them. The master switch still stops the YouTube network rules. **Allow this site** still releases the list rules, the hide rules and the guards of the embedding website.
- `#player-ads` is not hidden (uBlock Origin excepts it on YouTube), and no rule hides a control of a playing ad.
- YouTube Music and YouTube Kids are not covered. The release gate refuses these hosts, so this needs the owner's word.
- The release gate, the frozen files and the Twitch files.

### Tests

- `test/ubo-youtube.test.js`: 3 new tests. The embed entries of the manifest (two entries, both worlds, only the uBlock Origin files; the watchdog and the feed sheet stay in the top frame). A run of the bundle as `www.youtube-nocookie.com/embed/` and as `www.youtube.com/embed/` (the ad fields are removed; on the nocookie host no timer or `JSON.stringify` hook is installed). The new hide rules, with a check that no rule names `#player-ads` or the skip button.
- `test/settings.test.js`: on `www.youtube-nocookie.com` the only page-world script is the one for `/embed/` paths. The popup text for that host does not change.

## 0.3.11 (2026-12-07)

One change: the Twitch stream script is replaced (the owner's request of 2026-12-07). The vendored file was video-swap-new 1.55 of the archived TwitchAdSolutions project. It is now vaft 68.19.1 of a fork that is still kept up. This does not end the stop of the picture in an ad break: on 2026-12-07 Twitch had ads on every backup stream. On one real midroll (117 s; a test browser on the owner's PC, not signed in, the scripts loaded into the page) both scripts had no moving picture for about 100 s. The new script kept the last frame, with a loading circle and a notice that says why. The old script showed a black picture and "Blocking midroll ads (stripping)". UNVERIFIED as an installed build in Chrome, and signed in.

### Changed

- Twitch: the stream script is now TwitchAdSolutions vaft 68.19.1 (`src/vendor/vaft.user.js`, from `Helli24/TwitchAdSolutions` at commit `20a1aad2af3d552ca13733b60367af6d4316a407`, MIT, copied byte for byte, 316,646 bytes). `src/vendor/video-swap-new.user.js` (51,556 bytes) is removed. What is different in use:
  - More backup streams. In an ad the script asks Twitch for the stream as other player types and platforms (full quality and 360p) and plays the first one without ad markers. The old script knew three.
  - It keeps a backup session while that session's own ad runs out, instead of a new session for each try (a new session starts with its own ad).
  - When every backup has ads, it does not reload the player again and again. It keeps the last frame, and the notice in the player says "Twitch has ads on every stream right now".
  - After the break it reloads the player one time to go back to the main stream (a gap of about 3 s).
  - It no longer tells the page that a hidden tab is visible.
  - It stops at once on `clips.twitch.tv`, on a clip editor page, and in a nested frame that is not a Twitch embed player.
- New file `src/twitch-vendor-prelude.js` (22 lines, this project's code). The manifest runs it right before the stream script, in the page world. It sets the script's own option `twitchAdSolutions_updateCheck` to `false` in the page's `localStorage` and removes the script's update cache key. Without that option the script asks `raw.githubusercontent.com` once a day for a version file. The file makes no global name and sends nothing.
- The stream script can reload the page (not only the player) in one case: Twitch started its player worker before the script could hook it, and one reload of the player did not help. It does this at most one time in 10 minutes for a tab. A content script at `document_start` runs before the page's code, so this case is not expected in the extension. UNVERIFIED in Chrome.
- As before, the stream script runs on every Twitch page and no switch turns it off (the master switch and **Allow this site** do not reach it). This release does not change that.
- Release gate (`scripts/release-gate.sh`, owner decision 44): the file names of the Twitch entry, the two allowed lines of the vendored file (`eval(workerString)` and the notice's `innerHTML`), the conflict version line (`ourTwitchAdSolutionsVersion = 123`) and two marker lines, and the package cap. The cap goes from 8,000,000 to 8,500,000 bytes: the derived package list is now 66 files and 8,116,018 bytes.
- Pins: `scripts/vendor-pins.json` and `scripts/frozen-pins.json` name the new file and its SHA-256 (`7a92627d1f0d7776e4524a4381652b075498b65ddfc3141c2e54e1e6c281315f`). `scripts/update-twitch-vendor.mjs` now reads the fork by default.
- Documents: `docs/how-it-works.md`, `docs/permissions-and-privacy.md`, `docs/STORE-REVIEW-NOTES.md`, `docs/UPDATING-DEPENDENCIES.md`, `docs/credits.md`, `LICENSE` and the `.planning/codebase/` set.

### Tests

- `test/twitch-playlist.test.js` is written again for the new file (5 tests): it runs the script's own ad-marker and ad-segment code on the m3u8 fixtures. The upstream gap of 1.55 (the ad tracking-URL rewrite had no effect) is gone: the test checks that the tracking URLs are replaced.
- New `test/twitch-vendor-prelude.test.js` (5 tests): the prelude sets the option and survives blocked storage; the manifest order; the script's update check sends no request with the option and one request without it; the only hosts outside Twitch in the script are `github.com` (text only) and `raw.githubusercontent.com`.
- The other tests that read the vendored file or its name follow the new file.

### Live test, 2026-12-07

A visible Chrome 158 on the owner's PC, not signed in, no extension: each script was loaded into the page before the page's own code, with `src/twitch-directory-ads.js` of 0.3.10, in Theatre Mode with chat collapsed, muted. In four of the five windows Adgecko's network blocks were copied (requests to the blocked ad hosts fail). This is not an installed build.

- One real midroll on one channel, 117 s, five windows (two old script, three new script; two of the five were opened a few seconds before the break).
  - New script: every backup had ads (the script's log: all player types, the 360p ones too). The picture stayed on the last frame with a loading circle and the notice for 98 to 104 s. Then the stream played again, and the script reloaded the player one time (a gap of about 3 s).
  - Old script: a black picture (the video element had no source) with a loading circle and "Blocking midroll ads (stripping)" for 100 to 101 s. Then the stream played at full quality; the notice stayed about 30 s more.
- One ad made by the script's own test call (`simulateAds`), which marks the main stream only: the new script found a clean full-quality backup in about 0.25 s and the picture did not stop; after the ad it reloaded the player (a gap of about 4 s). The old script: a gap of 2 s, then 360p with "Blocking ads".
- One ad at the start of a stream, earlier that day: the new script showed a loading circle for about 70 s, then 360p for 14 s, then full quality. The old script showed a black picture for about 70 s.
- Outside ad breaks the three long windows played at full quality for about 18 minutes with no stop.

### Known problems

- Twitch: while Twitch has ads on every backup stream, an ad break stops the picture for the length of the break (seen: about 100 s), with a loading circle and a notice. No ad plays. The fork's own status note of 2026-12-03 describes the same (for all viewers on 2026-11-24 and 25, and for some viewers since 2026-12-02). No change of the script in the page is known that gives a picture in that case.
- The new file is 316,646 bytes and 4,512 lines. A review of every line was not done. Done: a text scan (`eval`, `innerHTML`, hosts, `chrome.`, `sendBeacon`, `new Function`), a read of the request, storage and reload code, and the tests above. The script gives its replacements of `fetch` and `XMLHttpRequest.open` a `toString` that reads as native code, and it asks for backup streams as other Twitch platforms (`docs/permissions-and-privacy.md`).
- `docs/proposals/gate-cleanup.patch` (owner decision 43) no longer applies to the gate after this change. It must be made again before it can be applied.
- UNVERIFIED as an installed build in Chrome: all of the above. Not tested signed in.

## 0.3.10 (2026-12-07)

One Twitch fix, and the changes of PRs 48, 49, 54 and 55 after 0.3.9. The Twitch fix: the ad video beside the stream is stopped and hidden again. Twitch now plays it from a Google ad host, and 0.3.9 knew only the Amazon ad host. The other changes are not visible in use: the service worker can read compressed list payloads (step 1 of 2; it still writes plain ones), and there are two maintainer tools and one proposal. Tested on 2026-12-07 on live channels, in a browser on the owner's PC, not signed in, with the new code loaded into the page (not as an installed build): in Theatre Mode with chat collapsed, an ad video from `gcdn.2mdn.net` was muted and stopped at 0 s, and the stream kept its full width. Without the fix the stream shrank to 454 of 634 px while the ad played. UNVERIFIED as an installed build in Chrome, and signed in. Not fixed in this release: the Twitch stream script (see Known problems).

### Added

- New maintainer script `scripts/dnr-probe.mjs` (not in CI, live network): it loads the unpacked extension in a headless browser and asks the browser's own rule matcher (`chrome.declarativeNetRequest.testMatchOutcome()`) which rule decides each request of `test/fixtures/dnr-corpus.json`. The corpus has 45 requests that must stay allowed (Spotify audio, real YouTube and Twitch video hosts, payment, sign-in and captcha scripts), 8 that must be blocked, and 14 that are only reported. The script waits until the downloaded lists are installed and the rule count is at rest; `--wait-dynamic-ms 0` runs without network on the packed rules only. Exit code 0: all asserted cases pass; 1: a case failed; 2: no result (the browser or the lists did not load, or a tool error). UNVERIFIED in Chrome for Testing. Runs of 2026-12-07 in Microsoft Edge 152 (headless, throwaway profile): 53 of 53 asserted cases pass with the packed rules only (2 dynamic rules) and with the downloaded lists (3049 dynamic rules).
- New test `test/dnr-probe.test.js`: every `allow` and `block` case of the corpus runs against the three packed rulesets with the offline matcher. A packed-rule change that blocks Spotify audio or a checkout script now fails the suite. The rules of the downloaded lists are checked only by a hand run of the probe.
- `scripts/dnr-probe.mjs`: an option that the script does not know, or an option without its value, ends the run with exit code 2.
- Tools: `scripts/stand-in-probe.mjs`, the measurement of PR 5 of `docs/proposals/stand-ins.md` (owner decision 31). It is not in the zip. It copies `manifest.json`, `src/` and `icons/` to the OS temp folder, changes only the manifest of each copy, and loads each copy in headless Chrome for Testing with a throwaway profile. A local server and `--host-resolver-rules` replace the internet, so no request reaches a real tracker, and the server log proves each leak. `--owner` opens one Chrome with a window for the owner steps (U3, U11, U14). The pure parts are in `scripts/lib/stand-in-probe-core.mjs`. Test: `test/stand-in-probe.test.js`. Results of the headless run of 2026-12-02 (Chrome for Testing 155): `docs/proposals/stand-ins-measure-2026-12-02.md`. Main results: with `optional_host_permissions` and no grant, `permissions.contains` is `false`; session rules stay after a reload, an update of the unpacked copy and a disable and enable, and only a browser restart clears them; `permissions.remove` for all sites fails with "You cannot remove required permissions." All results are UNVERIFIED on the owner's PC.

### Changed

- List storage, step 1 of 2 (no change you can see): the service worker can now read a list payload that is stored gzip-compressed under `listData:z:<name>`. It still writes the plain copy under `listData:<name>`, so a step back to an older version stays safe. A later release will turn the compressed writes on (one constant, `LIST_DATA_PACKED_WRITES`) to free space in the 10 MB `chrome.storage.local` quota.
  - When a plain and a compressed copy of a list both exist, the plain copy is used and the compressed one is removed. A compressed copy that cannot be read is removed alone and the list is downloaded again. Nothing is removed when the browser cannot decompress.
  - Before a refresh, compressed copies that no list state names, or that sit next to a plain copy, are removed. **Revert lists** removes both kinds of copy.
  - A list write now puts the new copy in place before it removes the copy under the other key, so a failed write keeps the last good copy. Only on a quota error is the other copy removed first and the write tried one more time.
  - New test file `test/list-data-pack.test.js` (26 tests, both modes).
  - UNVERIFIED in Chrome: all of the above ran only in the test model. Any storage size (an outside run gave a total `chrome.storage.local` of about 8.6 MB plain and about 4.2 MB compressed) is UNVERIFIED in Chrome.
- List storage: reads, writes and the clean-up of stored list payloads now run one at a time in the worker. Before, a read at the moment of a write could remove the packed key while the write removed the plain one. With packed writes turned on (a later release) that left the list with no stored copy until the next full download. This build writes plain copies and was not affected. New test for a read during a write, in both modes.
- Release gate proposal for concern M6 (owner decision 43, open): `docs/proposals/gate-cleanup.patch` and `docs/proposals/gate-cleanup.md`. The gate is not changed. When it is applied, section 6 reads the Twitch conflict version from `scripts/vendor-pins.json`, each run puts its scratch files in its own `mktemp` folder, four lines that printed PASS with no check are removed or print SKIP, and old comments are corrected. `test/vendor-pin.test.js` now accepts the literal of today or the read of the pin, so it passes before and after the patch.

### Fixed

- Twitch: the ad video beside the stream (a "stream display ad") is stopped and hidden again. 0.3.9 knew this video only by the host `media-amazon.com`. On 2026-12-07 Twitch played it from `gcdn.2mdn.net` (a Google ad host) on three channels: a portrait video (1080 x 1920, about 16 s) beside the stream, 5 to 25 s after the player started, and the stream shrank to about 72% of its width. One time the file came through a media proxy; the path of that address holds the address of the file in base64. `src/twitch-directory-ads.js` now knows an ad video in two ways:
  - By its host: `media-amazon.com` or `2mdn.net` (and their subdomains), also when the file comes through the media proxy (the script reads the host from the first part of the path).
  - By its place: a video with a file address (the stream itself plays from a `blob:` address) in the player container, outside the box of the stream, while the box of the stream has a display-ad layout class (`video-player--stream-display-ad...`), and the file is not from a stream-site host (the one list in `src/settings/features.js`). This finds an ad video from a host that is not in the list.
  - The rest is as in 0.3.9: the ad video is muted, marked and paused one time for each load; the sheet hides it and its box and gives the box of the stream its full size back. The stream video is never paused, muted or hidden. A video that is known by its place loses its mark at the next media event after the layout ends. The switch is still **Twitch: hide display ads**.
  - Tests: `test/twitch-directory-ads.test.js` (14 tests; 4 are new or written again).
  - Live, 2026-12-07 (a browser on the owner's PC, not signed in; the same code loaded into a live channel page with the stream script): in Theatre Mode with chat collapsed, the ad video from `gcdn.2mdn.net` was marked at `loadstart`, was paused at 0 s when it started to play, and stayed muted. The box of the stream kept the full width of the player. Twitch took the ad slot away after about 10 s. The display-ad layout class was on the box of the stream before the ad video started to load.
  - The test browser has no extension. With Adgecko's network blocks copied into the page (the packed rules block `ads.twitch.tv` and `2mdn.net` on a Twitch page), the page's request for the ad (`edge.ads.twitch.tv/ads`) failed and no ad video showed (two tabs, one request each). The owner still saw the ad with 0.3.9 installed; how it reached the page is not known. The rule by place is for that case.
  - Not seen live: a proxy address with the fix in place (tests only). UNVERIFIED as an installed build in Chrome.

### Known problems

- Twitch stream ads (the vendored script video-swap-new 1.55; this release does not change it). Seen on 2026-12-07, not signed in, on three channels: a stream session that the player starts again begins with its own ad, and a probe on one channel found ad segments in a new playlist of each player type that it asked for. The script then reloaded the player again and again (after 30 s to 4 minutes of play) and the notice "Blocking ads" stayed. Two times a new session showed "Blocking midroll ads (stripping)": no backup stream was free of ads, so the script took the ad segments out. The second time (Theatre Mode, chat collapsed) the picture was black with a loading spinner and that notice for 90 s, and the video element had no source; then the stream played again. This is what the owner reported, signed in, with 0.3.9. No stream ad was seen to play. Next: replace the stream script (`TODO.md`, section 0c).

## 0.3.9 (2026-12-07)

The changes of PRs 45 to 47 and 52 after 0.3.8. The larger ones: Twitch's ad video beside the stream is stopped and hidden; the uBlock Origin YouTube filters are synced to a newer uAssets commit; five bugs from a review of 0.3.8 are fixed; the URLhaus list is checked again after 12 hours. Tested on 2026-12-07 in the owner's signed-in Chrome with 0.3.8 installed: no stream ad played on Twitch (one preroll, three midrolls) and the player did not freeze. The new Twitch code stopped the ad beside the stream two times when it was pasted into the live page. UNVERIFIED as an installed build in Chrome: each change of this version.

### Added

- Twitch: the separate ad video beside the stream (a "stream display ad") is stopped and hidden. On a channel page, Twitch shrinks the stream and plays a second video next to it, with a file from `m.media-amazon.com`. It is not part of the stream, so the vendored stream script does not see it, and 0.3.8 showed it. `src/twitch-directory-ads.js` now listens for media events in the capture phase. A video whose file comes from `media-amazon.com` (or a subdomain) is muted, marked and paused, one time for each load. Rules in the sheet hide a marked video, its box and the ad wrapper (`[data-test-selector="sda-wrapper"]`), and give the box of the stream video (the box with a `video-player--stream-display-ad` class) its full size back while a marked video is in the same player. The rules follow the mark on the video, so nothing stays hidden after Twitch removes the ad video, and an ad that is not recognised keeps Twitch's layout. The stream video plays from a `blob:` address and can never match; it is never paused, muted or hidden. This part uses no timer and no scan of the page (one look at the videos when the switch goes on). A box is hidden only when it holds no video that is not marked. A video element that Twitch uses again for other content loses its mark. Same switch as the browse banners, now named **Twitch: hide display ads (browse banners, ad video beside the stream)** (`twitchDisplay`); **Fix this site** on Twitch turns it off. No new permission, host or content script. Seen in the owner's signed-in Chrome on 2026-12-07, live channel, with 0.3.8: the ad showed about every 4 to 10 minutes for 15 to 30 s, 323 x 574 px, and the stream shrank from 1425 to 1021 px wide. With the new code run in the same page (pasted into the page, not as an installed build): the ad video was marked at its `loadstart` event, the stream kept its full size, and Twitch took the ad slot away within 1 s. Limit: an ad video from another host is not recognised. Tests: `test/twitch-directory-ads.test.js` (the pin "does not drive the player" now allows the one pause of an ad video). UNVERIFIED as an installed build in Chrome.

### Changed

- Malware blocking: the URLhaus hosts list is now checked again after 12 hours, as its header asks (`# Expires: 12 hours (update frequency)`). `parseExpires` in `src/general/update.js` read only the Adblock Plus form `! Expires:`, so this list waited the 24-hour default. The `#` form now counts when the `!` form is absent. The 12-hour floor, the 7-day cap, the 12-hour limit between refresh runs and the 24-hour default are unchanged, and the other seven lists behave as before. A list that answers "not changed" keeps its old window until its next full download. Test: `test/list-expires-hosts.test.js`. UNVERIFIED in Chrome.
- Malware blocking: the public-suffix data in `src/threat/psl.js` is now from the Public Suffix List of 2026-12-01 (`VERSION 2026-12-01_11-48-35_UTC`; before: 2026-11-15). It has 5,500 ICANN and 3,253 private suffixes (before: 5,497 and 3,185). The hand-kept platform lists do not change. No host of the packed rules is newly refused. The file grows by 1,141 bytes. Tests: `test/psl.test.js` and the threat tests. UNVERIFIED in Chrome (`CONCERNS.md` M9).

### Fixed

- Clipboard guard: a `cmd` command with the colour switch before `/c` (`cmd /t:0a /c rundll32 ...`, `cmd.exe /d /t:1F /c start /min ...`) now matches. The value of `/T:fg` is two hex digits, and the switch value pattern took letters only. `cmd /t:0a /c echo hello` is still written. Test: `test/guards.test.js`. UNVERIFIED in Chrome.
- Popup: a **Test with the ad lists off** that passed its 24 hours while the popup was open could lose its record. The popup dropped every record older than 24 hours, so its next write (Fix this site, Yes or No on another site) saved `popupFix` without the test, the worker never found it, and the site stayed allowed for good. The popup now keeps a list test until the worker ends it (and takes its Allow off), and asks no question for it after 24 hours. Test: `test/popup-allow-page.test.js`. UNVERIFIED in Chrome.
- Worker: the end of an unanswered list test could undo a popup or settings page write. The worker read `popupFix` and `siteOverrides`, wrote `siteOverrides` back and then removed `popupFix` in a second call, so a Fix or an Allow saved in between was lost. The worker now reads both keys again just before the write and, when either changed, leaves the test to its next pass (popup open, browser start, the 3-hour check). The write is one call; a test record that ends with no other question left is stored as `popupFix: null`. Test: `test/list-test-expiry.test.js`. UNVERIFIED in Chrome.
- Fake replies: with more than 1,000 domains on the **Allow this domain** list, a table host allowed after the 1,000th domain lost its fake reply but kept its block, because the worker makes allow rules for the first 1,000 distinct domains only; the cnn.com request loop came back. `src/settings/flags.js` now counts each domain once and stops at the same 1,000 (before: 2,000 entries, duplicates counted). A longer list no longer turns the fake replies off on every site. Test: `test/fake-replies-wiring.test.js` (1,001 domains, `brightline.tv` last; the two caps are equal). UNVERIFIED in Chrome.
- Fake replies: `open()` again on an `XMLHttpRequest` that got a fake reply, or that was aborted, fired no `readystatechange`. The fake request never calls the native `send()`, so the native object stays in the OPENED state, and its `open()` fires nothing; a real request after its reply or after `abort()` fires `readystatechange` once, with `readyState` 1. The script now fires that event after the reply, after `abort()` and in a handler at `readyState` 2; not while the fake reply still waits (a real request there fires none either). Test: `test/fake-replies.test.js`. UNVERIFIED in Chrome.
- YouTube: the uBlock Origin YouTube filters are synced to uAssets `1a9e21a` (was `900a2a3`). uBlock Origin scriptlet code stays at tag 1.75.0. The weekly drift check was red since 2026-11-30: uAssets `461b899` (2026-11-29) renamed variables in the start recovery payload, and two local patches (`ARG_PATCHES[0]` and `ARG_PATCHES[1]` in `scripts/sync-ubo-youtube.mjs`) matched nothing. The patches are written again for the new names, with the same effect.
- YouTube: upstream changed the list of fallback steps of the start recovery on a watch page from `channel`, `yahi`, `inline`, `oaeb` to `channel`, `oaeb`, `eafg`. The request edits for `yahi` and `inline` are removed upstream, and one for `eafg` is added. The filters that remove ads from the player data, the network rules and the CSS rule are unchanged. `test/ubo-rpnt-payload.test.js` now expects three fallback steps. UNVERIFIED: YouTube playback in Chrome with these filters.

## 0.3.8 (2026-12-01)

The changes of PRs 22 to 27 and 30 to 43 after 0.3.7. The larger ones: fake replies stop the request loop on cnn.com; the popup has a two-step **Something broke?** test; the master switch also stops the YouTube network rules; list exceptions for subdomains and request types work; an opt-in YouTube start-time log. Tested on 2026-12-01 with `scripts/chrome-live.mjs` in Chrome for Testing 155 (headless, not signed in, throwaway profiles), on live sites: the popup on three news sites, ad blocking, the cnn.com loop and the fake replies, **Allow this site** and **Fix this site**, ordinary sites, the clipboard guard, YouTube and Kick: 27 PASS, 0 FAIL, 2 SKIP, on the code of this release (SKIP: cnn.com holds its ads behind a consent banner; no playable live Twitch channel was found in that run. A Twitch channel played in the run one hour before, on the same Twitch code). Not tested on the owner's PC or in a signed-in Chrome: every item below is UNVERIFIED there. Known, not changed: the YouTube start wait of 4 to 12 s (`docs/youtube-slow-start.md`); the uBlock Origin YouTube filters are those of 0.3.7 (uAssets `900a2a3`), and the weekly drift check is red since 2026-11-30 because upstream changed the payload that two local patches edit.

### Added

- Ordinary sites: **fake replies** (Part A of `docs/proposals/stand-ins.md`; owner decisions 26 to 29 of 2026-12-01). The new page-world script `src/guards/fake-replies.js` runs in the guards entry of the manifest. On cnn.com, discoveryplus.com and hbomax.com (and their subdomains) it answers a page `XMLHttpRequest` or `fetch` call to `cdn-media.brightline.tv`, `events.brightline.tv` or `services.brightline.tv` (and their subdomains) in the page, with status 200 and an empty body (decision 29). These hosts are whole-host blocked by the packed lists already, so no block is added. Why: with Adgecko, a cnn.com article repeated the blocked brightline config request without end. On every other site the script stops at once. Switch **Answer some blocked ad requests in the page** (`fakeReplies`), on by default with these three sites only (decision 27). It is off under **Allow this site**, when **Block ads and trackers** is off, in a frame under a stream site, and for a request host on the **Allow this domain** list; `src/settings/flags.js` compares that list with the three hosts and gives the page only the overlap, never the list. Not in **Fix this site** (decision 28). The script starts off in each frame until the flag arrives, sends nothing and stores nothing. The table is generated by `scripts/build-fake-replies.mjs` from `scripts/fake-reply-sources.json` and the packed rules. Release gate: the file is added to `REQUIRED`, `ALLOWED_RE` and the no-extension-API list (decision 26; the three patches in `docs/proposals/` stay as the record). Chrome for Testing 155, headless, live cnn.com article, 2026-12-01: 118 page requests in 15 s with the fake replies (129 without the extension; `main` in a run one hour before: 11,642); 0 requests to the table hosts with the switch on, 19,320 blocked requests with the switch off, 6 answered requests after **Allow this site**; a `fetch` and an `XMLHttpRequest` probe from the page got the fake reply (switch on), the block (switch off) and the server (allowed site); the article text equals the baseline (13,609 characters). A review confirmed 30 of 32 points (27 without the duplicates); the ones that are not accepted limits are corrected. Limits: `docs/how-it-works.md`, section "Fake replies". Tests: `test/fake-replies.test.js`, `test/fake-replies-table.test.js`, `test/fake-replies-wiring.test.js`, `test/fake-replies-live-pin.test.js`. UNVERIFIED on discoveryplus.com and hbomax.com (both need an account), and on the owner's PC.
- Settings page: **YouTube start times**, off by default. When it is on, `src/youtube.js` measures each video start on a youtube.com watch page (first load and each in-page click to another video): the milliseconds from the navigation start to the first moment the main video plays (past 0.5 s, not paused, no ad), whether an ad played first, whether the "Experiencing interruptions?" popup showed, and a timeout after 60 s. A page that cannot or will not start is not counted as a timeout: a waiting room (`.ytp-offline-slate`), an error overlay (`.ytp-error`), a video with no metadata, or a video that has data but sits paused with no spinner. A seek (a resume or a `t=` link) is not counted as play. The poll and the media listeners exist only while a start is pending. `src/settings/flags.js` adds the minute (UTC) and the extension version and keeps at most 300 starts in `chrome.storage.local` under `ytStartTimes`. No video id, address, title, channel or account is stored. A start in a background tab is dropped. The section shows the count, the median and the 90th percentile, and has **Copy as text**, **Download** (JSON) and **Clear**, with the result shown in the section. The log is best effort: two YouTube tabs that end a start at the same moment can lose one record. No new permission, host or content script. Tests: `test/youtube-start-times.test.js`. UNVERIFIED in Chrome.

### Changed

- Kick: the corrections in `docs/proposals/kick-0.3.5-fixes.patch` are applied to `src/kick.js` (owner decision 1). The banner path does not collapse a box that holds the video player. A box that the banner path collapsed is shown again when its ad frame goes or when the Kick switch goes off. While a cover or a box is hidden, a removed node also starts a new pass. The pin of `src/kick.js` in `scripts/frozen-pins.json` is updated. Three Kick tests that were ignored now run.
- Twitch: the ad host `ads.twitch.tv` and its subdomains are blocked by the extra tracker rule of the list merge. Two tests that were ignored now run.
- Licence: for EasyList, the chosen option of its dual licence is now GPL-3.0-or-later (owner decision 5). The project `LICENSE` now ships in the zip as `src/LICENSE.txt` (owner decision 7).
- Package: `src/rules/cosmetic-sample.json` (172,666 bytes, read by no code) is removed from the repository and the zip.
- Popup: **Something broke?** is now a test in two steps. After **Fix this site**, a line under the question says what is off and what is still on for the page. The line comes from the worker's state for the page, so it never names a filter as on that a switch turned off, and it says that frames from addresses outside the tested site (frames under it follow the page) keep their own filters. After **No**, on an ordinary site with the ad lists on, the popup offers **Test with the ad lists off**: it allows the site (the same write as **Allow this site**) and asks **Did that fix it?** again. Its line is built the same way: normally the ad lists, ad box hiding and the pop-up guard are off, and malware blocking and the clipboard guard stay on. **Yes** keeps the allow. **No** blocks again and says that these filters are likely not the cause on the page itself, that frames from addresses outside the tested site (frames under it follow the page) kept their filters, and that only `chrome://extensions` rules out Adgecko fully. An unanswered test ends after 24 hours (owner decision, 2026-11-27): the worker takes the allow off at browser start, on the 3-hour list check and when the popup opens. Until then the site shows as **Allowed – not blocking here**. Reason: on two sites (an app panel that loaded slowly, a sign-in page with a browser check) the owner could not tell if Adgecko was the cause, and **Fix this site** did not say that it leaves the ad lists on. No permission is added. Two popup elements are new (`fix-scope`, `fix-lists`); the element pin in `test/art-rules.test.js` is updated on purpose. UNVERIFIED in the owner's Chrome.
- YouTube sync: `scripts/sync-ubo-youtube.mjs` now stops with an error (exit code 1) when a `PATCHES` or `ARG_PATCHES` text patch matches nothing. Before, it gave a warning, wrote the files without the patch and exited with code 0. It stops before it writes a file. The weekly drift job now fails at the sync step and names the patch. The header of `.github/workflows/ubo-youtube-drift.yml` already said this (`CONCERNS.md` H4, L5). Test: `test/ubo-youtube.test.js`.
- Packer: `scripts/merge-dnr-rules.py` now checks its stream-host allow lists against `STREAM_SITES` in `src/settings/features.js`, the one stream-host list. A host that is missing on either side stops the merger before it writes (`CONCERNS.md` M1). The four stream hosts that no static allow rule names (`twitchcdn.com`, `ext-twitch.tv`, `kickusercontent.com`, `kick-streamer.com`) are now named in `STREAM_SITES_NOT_ALLOWED`. The shipped rules do not change. `test/dnr.test.js` reads the merger's lists from `dnr-merge-meta.json` and no longer keeps its own copy.
- Settings: the lists switch, the per-site allow rules and the toolbar icon now follow `settings` and `siteOverrides` directly (`readListsState()` in the worker, `listsOn()` in the popup). The `generalEnabled` and `generalAllowedOrigins` copies stay, but only as the signal that starts the rule update. Before, a stale value in these copies could make the rules and the popup disagree with the settings (`CONCERNS.md` M3). A failed write of the copies still delays the rule update until the next apply (a popup click, a browser start). Before the first migration (no `settings` key), the old keys decide as before. UNVERIFIED in the owner's Chrome. Each storage migration now names the version that added it and the condition for its deletion. Tests: `test/settings.test.js`, `test/popup-allow-page.test.js`; `test/general-race.test.js` and `test/dnr-queue.test.js` now switch the lists in `settings`, as the popup and the settings page do.
- Packer: `scripts/pack-filter-lists.py` now writes a `src/rules/README.md` with one row for each of the 13 files in `src/rules/` (purpose and writer), and a manifest hint in `meta.json` with the real ruleset id `general` (it was `general_network`). `test/packer-options.test.js` compares the rows with the folder and the hint with `manifest.json` (`CONCERNS.md` L4). The shipped `README.md` and `meta.json` change at the next repack.
- List status: the default text before the first status (a fresh install) is now the same in the popup, on the settings page and in `src/general-settings.js`: "Packed lists (checked every 3 hours)." Before, the settings page said "Packed lists." and the shared module said "auto refresh after startup", which is no longer true. `test/popup-general.test.js` keeps the three equal (`CONCERNS.md` L5). UNVERIFIED in the owner's Chrome.
- Master switch: when you turn Adgecko off on the settings page, the worker now also disables the static `ubo-youtube` ruleset (the uBlock Origin YouTube network rules). When you turn Adgecko on again, the worker enables it again (owner decision 3, Option A, approved 2026-11-27). Only the master switch changes the ruleset. The lists switch and a per-site Allow do not change it. The worker writes the ruleset state at each worker start, at install and update (`onInstalled`) and at browser start (`onStartup`), because Chrome can reset a static ruleset to the manifest default on an update. A failed write logs a warning, and the next sync tries again. The uBlock Origin YouTube scriptlets and the two YouTube hide sheets keep running while the master switch is off (D-3). The README and the settings note say this. UNVERIFIED in the owner's Chrome: the switch in real Chrome, the state after an extension update, and YouTube in the mixed state (uBO scriptlets on, YouTube network rules off). Tests: four new worker tests in `test/settings.test.js`; `test/docs-claims.test.js` now checks the Option A sentences; the worker model in `test/fixtures/fake-chrome-worker.js` now tracks the `ubo-youtube` ruleset and fires `onStartup`. An install, update or browser-start event that comes while a ruleset write is in progress now always gives one more write; before, the result of the running write could cancel it (found by a test on 2026-12-01).

### Fixed

- Repository: `.gitignore` now has `_metadata/`. Chrome writes this folder (indexed rule sets) into the repository root when it loads the unpacked extension, and `git status` showed it as a new folder. `*.crx` is also ignored, so a packed extension file dropped in the repository root is not committed.
- Settings page: Enter in the Allow this domain box now adds the domain, the same as the button. Before, Enter did nothing (proven in Chrome for Testing 155). Enter during IME composition does not add. UNVERIFIED on the owner's PC.
- Popup and settings page: the list status names each failed host once. Lists that share a host (EasyList and EasyPrivacy and their mirrors) repeated the same "host: reason" text. Offline in Chrome for Testing 155: 14 parts and 852 characters before, 8 parts and 509 characters after. UNVERIFIED on the owner's PC.
- Hide sheet memory: the content script kept the whole page sheet text (about 535,000 characters) only to skip an equal rewrite. When the frame is idle it now keeps a fingerprint (length and two 32-bit hashes) instead. Chrome for Testing 155, top frame of an ordinary page, after garbage collection: 2,097 KB script heap before, 1,085 KB after (no extension: 631 KB). An equal sheet is still not written again. UNVERIFIED on the owner's PC.
- Clipboard guard: PowerShell commands that use `/`, `--` or a Unicode dash (en dash, em dash, horizontal bar) before a switch, any prefix of a switch name (`-EncodedC`, `-WindowS`), or `-w 1` (WindowStyle 1 is Hidden) now match, as do `cmd` commands with other switches before `/c` (`cmd /q /c`, `cmd.exe /v:on /c`, `cmd/c`). powershell.exe accepts all of these (PowerShell `CommandLineParameterParser`). In Chrome for Testing 155 a click that wrote `powershell /enc <base64>`, `powershell \u2013enc <base64>`, `powershell -w 1 ...` or `cmd /q /c curl ...` was written before and is refused now; `powershell -WindowStyle Normal -Command Get-Date` is still written. UNVERIFIED on the owner's PC.
- Settings page: after Allow this domain, the status line names the domain ("Allowed shop.example.com. Reload the blocked page.") instead of "Saved.", and a domain that is already on the list gives "… is already allowed." with no storage write. UNVERIFIED on the owner's PC.
- Clipboard guard: the "Blocked: this page tried to put a command into your clipboard" notice opens in the browser's top layer (a manual popover), so a page covered by a modal dialog or its own popover, the usual fake "verify you are human" screen, can no longer hide it. Before, the notice sat under the dialog and was not visible. UNVERIFIED on the owner's PC.
- Settings page: list rows no longer split ordinary words at narrow widths. `word-break: break-all` broke "boxes" into "box" and "es" and "site" into "s" and "ite" at 360 px; `overflow-wrap: anywhere` wraps at spaces and still breaks a long domain name where it would overflow (Chrome for Testing 155, 360 px: 1 split word in the empty lists and 2 in two site rows before, 0 after; no horizontal scroll either way). UNVERIFIED on the owner's PC.
- Settings page: on narrow screens the Allow this domain button wraps below the box instead of squeezing it, so the placeholder "example.com or paste the address" is no longer cut off (Chrome for Testing 155: box content 84 / 124 / 184 px at 320 / 360 / 420 px wide before, 240 / 280 / 340 px after; the placeholder needs 227 px; 1280 px unchanged). UNVERIFIED on the owner's PC.
- Popup: a disabled "Fix this site" or "Allow this site" button (on a page the popup cannot act on) no longer keeps the filled look at half opacity, and no longer changes colour under the mouse. It is drawn without fill, with a dashed edge and muted text; with forced colours, in GrayText (Chrome for Testing 155, purple theme: background rgb(143, 61, 255), and rgb(131, 41, 255) on hover, before; transparent at rest and on hover after). UNVERIFIED on the owner's PC.
- Toolbar dot: when page guards blocked something in several tabs at the same moment, only one or a few tabs kept the stored event, so the popup of the others showed the dot but no "Blocked: …" line. The worker now changes the stored events one at a time (Chrome for Testing 155, 6 tabs blocked together, 5 rounds: 8 of 30 events kept before, 30 of 30 after). UNVERIFIED on the owner's PC.
- Clipboard guard: three more ClickFix forms match: the DNS form (an `nslookup` reply piped into `cmd`/PowerShell or written to a `%TEMP%` script), a download piped into `python`, `perl` or `ruby` with no script argument, and a download into `%TEMP%`/`%APPDATA%` that is started on the same line after `&` or `;`. `| python3 -m json.tool`, a plain `nslookup` and a `%TEMP%` download with `&` in its URL still pass. In Chrome for Testing 155 three such writes went through before and are refused now; two near misses are still written. UNVERIFIED on the owner's PC.
- Hide sheet parse time: the page sheet built from the stored rules puts up to 50 selectors in one rule instead of one rule per selector, so Chrome parses 214 KB of CSS instead of 535 KB (13,635 packed generics: 4.8 ms -> 1.7 ms in a warm page). When a rule is dropped for a selector Chrome does not know, the content script splits that rule back into single-selector rules, so the other selectors still hide (checked in Chrome for Testing 155 with an unknown pseudo-class in the stored list). Chrome for Testing 155, top frame of a 4,000-node page, 8 loads: cosmetic script time 10.5 to 11.3 ms before, 7.9 to 8.8 ms after (sheet fill 6.7 to 9.4 ms -> 4.6 to 4.7 ms); median load 51 -> 47 ms (no extension: 27 ms). The <style> fallback and the packed fallback sheet are unchanged. UNVERIFIED on the owner's PC.
- Hide rules in child frames: leftover ad boxes inside iframes (`#AdContent`, `.ad-slot`) are hidden by a compact generic sheet (simple `#id` / `.class` selectors of at most 10 characters, the leading `#` or `.` included (so a name of at most 9 characters), stored as `cosGF`). The full 13,635-selector sheet in every frame is not used: on a 40-frame local page in Chrome for Testing 155, that cost +235 ms of load and +610 ms of renderer CPU; the compact sheet hides the boxes at +42 ms of load and +250 ms of CPU versus top-frame-only generics (no extension: load 280 ms / CPU 400 ms; top-frame only: 401 / 590; compact: 443 / 840; full sheet: 642 / 1,230). A stored copy from an earlier version gets the compact key on the next start, without a list download. Selectors longer than 10 characters (with the `#` or `.`, as `#Ad-Container`) still apply in the top frame only. UNVERIFIED on the owner's PC.
- Filter lists: list `@@` exceptions that only lifted a block of the same host now also work for a subdomain of a blocked parent (AdGuard `@@||alllaw.112.2o7.net^` under `||2o7.net^`) and for type-only exceptions (EasyPrivacy `@@||chart-embed.service.newrelic.com^$subdocument,xmlhttprequest`), as uBO applies them. A list refresh adds them as priority-1 allow rules, so they also beat the packed ruleset; a `$important` block on that host, a parent or a subdomain still wins, a scoped one (`||host^$script,important`) too, and hosts that nothing blocks get no rule. Parser version 6: stored list copies are downloaded and parsed again. Chrome for Testing 155, real list refresh: 8 allow rules for 14 hosts; `alllaw.112.2o7.net`, `puma.112.2o7.net` and the chart embed's XHR matched packed block rules before and the allow rule after; `other.112.2o7.net`, the chart embed's script and `doubleclick.net` stay blocked. With the packed lists alone (a fresh install before the first download, after Revert lists, after a failed refresh) the worker adds the allow rules for the packed lists' subdomain exceptions from `src/rules/packed-cross.json`; Chrome for Testing 155 with every list download failing: `alllaw.112.2o7.net` and `puma.112.2o7.net` matched `general:100` before and the allow rule after, at install and after Revert lists. The type-only exceptions are not in the packed data, so they start with the first download (the packer does not make allow rules yet). The worker works the packed allow rules out once and keeps them, so a later apply (the lists switch, Revert lists) does not load the packed ruleset again (Chrome for Testing 155: applyGeneralState about 85 ms per call before, 15 ms after). UNVERIFIED on the owner's PC.
- Clipboard guard notice and README: "press Ctrl+C" now also names Cmd+C for Mac users, who copy with Cmd. UNVERIFIED on the owner's PC.
- Filter lists: a list exception no longer becomes an allow rule when a scoped `$important` block (for example `||host^$script,third-party,important`) or a whole-domain `$important` block is on that host, a parent or a subdomain, or when an `@@...$badfilter` line withdraws it (whole-host and type-only forms). This holds after a list refresh and with the packed lists alone: the packer now writes the scoped `$important` hosts (`importantScoped`) and the withdrawals (`cancelAllow`) into `src/rules/packed-cross.json` (regenerated from the same list downloads as the current pack; only `importantScoped` of AdGuard Base, 8 hosts, is new; the packed allow rules stay the same 4). An exception that `@@||host^$badfilter` withdraws also no longer lifts the same-host block or the `$all` page entry (the current lists have no such line, so the packed rules do not change). The user's Allow this domain override is now written before the worker loads the packed ruleset at a browser start or a lists apply, so it no longer waits for that load. UNVERIFIED on the owner's PC.
- Hide rules in child frames: the compact generic hide sheet now follows the top site. An Allow, a per-site cosmetic switch-off or `$generichide` on the top site (or a stream site as the top site) turns it off in that site's frames, and a frame that cannot learn its top site does not use it. UNVERIFIED in Chrome.
- Clipboard guard: `-w 1` counts as hidden only among PowerShell's own switches, so a payload such as `ping -w 1` no longer matches. The Poetry and PyPA installer sites (`python-poetry.org`, `pypa.io`) are trusted. `| python3 - <args>` is now caught. `nslookup` output written to `%TEMP%` matches only when that file is then run. The `%TEMP%` download-and-run check no longer costs seconds per MB of crafted text. UNVERIFIED in Chrome.

### Documentation

- YouTube: the 4 to 12 s spinner before a video plays is documented in `docs/youtube-slow-start.md` and in the README limits. YouTube's server sets this wait when the ad is removed. The owner accepted it on 2026-11-27; no code changed.
- The `localStorage["twitch-adblock-yt-opts"]` settings named in sections 0.2.21 and 0.2.19 no longer work. The YouTube start switches are built-in defaults only (Block I hardening).

### Tests

- Popup: `test/site-test-scope.test.js` proves the sentences of the second test against the real worker rules and the feature registry: the allow rule passes the page's own requests, a frame from another site and a malware host stay blocked, and the clipboard guard stays on. Three new tests in `test/popup-allow-page.test.js` cover the two steps, Yes, No, **Block again**, a stale and an expired test, and stream sites. Three older popup tests now expect the new note after **No**, and one expects the focus on the second test. The fake worker answer in `test/popup-allow-page.test.js` now gives each feature's `on` value, as the worker does.
- Owner decision 16: `src/rules/ubo-youtube-network.json` blocks `ads.youtube.com` on purpose. The stream-host oracle test now also checks that ruleset, with a named exception for this one host. A test fails if the exception goes stale.
- Storage keys: `test/storage-keys.test.js` reads the source files below `src/` and checks each storage key literal against one known list (22 keys, 4 prefixes). A typing error in a key, for example in the popup's own copy of the keys, now fails the test instead of a silent read of `undefined` (`CONCERNS.md` M4). Each known key must still be in use.
- Comments: five comments pointed to a notes file that was never in the repository. They now hold the facts themselves: the evidence for the navigation exemptions in `src/general/filter-options.js`, the Chrome probe results, and the owner decision for the Peter Lowe text. A test in `test/docs-claims.test.js` keeps the name out of `src/`, `scripts/`, `test/` and `.github/` (`CONCERNS.md` L3).
- Release gate, section 5: each run writes its Deno log to its own temporary file (`mktemp`) and removes it at the end. Before, all runs used `/tmp/gate-deno.txt`, so two gate runs at the same time could mix their logs. The owner approved this gate change on 2026-11-27 (`docs/proposals/gate-deno-log.patch`).
- The test that blocks in several tabs at once now waits until the fake storage has answered all calls (at most 3 s), not for fixed times, so it no longer fails at random on Windows.
- New maintainer script `scripts/chrome-live.mjs` (not in CI, live network): replaces the manual Chrome test list with one run that needs no input. It loads the extension in headless Chrome for Testing next to a baseline browser without it, each with a throwaway profile that is removed at the end (also on Ctrl+C). Both browsers send a normal Chrome user agent. It checks on real sites: the popup on heavy news sites (also while the page loads on a slow network) and the worker round trip during the cnn.com request loop; ad and tracker requests and ad boxes on news articles (also in cross-origin frames); a blocked request repeated in a loop; ordinary sites (GitHub, react.dev, Wikipedia, a shop); a YouTube watch page, five related videos in a row, and Share, More and Save; a Twitch and a Kick live channel; Allow this site / Block again, the two-step Fix this site on foxnews.com and cnn.com, Fix this site with Yes and Undo fix; the clipboard guard (also the `ping -w 1` and installer cases of #36 and Ctrl+C); service worker errors. A try that reaches its time limit is stopped. It writes `report.md` (with a list of what it does not cover), `report.json` and screenshots, and exits 1 when a check fails, no check ran or a profile was not removed (2 for a bad option). `scripts/lib/chrome-shot.mjs` gets optional `headless` and `profilePrefix` options, a `closeClean()` that reports whether the profile folder is gone, and removes the profile when Chrome fails to start. Results on live sites are not results on the owner's PC: UNVERIFIED there.
- `scripts/chrome-live.mjs`: new checks `B-cnn-fake`, `B-cnn-fake-off` and `F-cnn-fake-allow` for the fake replies, with a probe request from the page in each, and errors after a fake reply are counted apart from extension errors. On a build whose manifest does not load `src/guards/fake-replies.js` (0.3.7 or older) the three checks give SKIP. The two-step **Fix this site** checks (`F-foxnews-fix`, `F-cnn-fix`) give SKIP on a build whose popup has no second step (0.3.7 or older). The lists-off rule of these checks also works on a page that blocks only about 10 requests (cnn.com behind its consent banner, since the fake replies stopped its request loop).
- New maintainer script `scripts/chrome-smoke.mjs` (not in CI): loads the unpacked extension in headless Chrome for Testing, offline, and checks the service worker, the packed hide rules, the network rules, the hide sheet, leftover `#AdContent` in a same-origin iframe (a longer `#Ad-Container` and the article stay visible), the toolbar popup and the clipboard guard (7 checks, about 11 s). A copy without the clipboard guard fails its check.

## 0.3.7 (2026-11-20)

A YouTube update. Tested on 2026-11-20 in the owner's Chrome (signed in) and in Chrome for Testing 155 (not signed in), on youtube.com watch pages only. Known, not fixed: on a signed-in account YouTube can still hold a video on a black screen for 6 to 21 s when it refuses all fallback steps. Twitch, Kick and ordinary sites are unchanged from 0.3.6.

### Fixes

- YouTube: the uBlock Origin YouTube filters are synced to uAssets `900a2a3` (was `e140ffc`). uBlock Origin scriptlet code stays at tag 1.75.0.
- YouTube: a possible cause of a long black screen at the start of a video is removed. In 0.3.6, uBlock Origin's start recovery could discard all its fallback steps after the first reload, and then wait with no second reload. uAssets `1fbf62c` (2026-11-17) guards this. `test/ubo-rpnt-payload.test.js` has a test that fails on the 0.3.6 payload. Seen on a live page on 2026-11-20: the 0.3.6 code skipped the `inline` step and gave up; the new code tries each step.
- YouTube: uBlock Origin's start recovery starts its list of fallback steps again on the next video, when all steps failed on the video before. Upstream keeps the empty list; in a live test (2026-11-20) each later video in that tab then waited 5 to 14 s with no recovery attempt. This is a local change to the upstream code (`ARG_PATCHES` in `scripts/sync-ubo-youtube.mjs`). Seen to work on a live page; it does not remove the waits.
- YouTube: the "Experiencing interruptions?" popup at the bottom left is hidden again. YouTube now shows it in a new element (`snackbar-container`) that the CSS rules did not match. The new element has the same markup as "Link copied to clipboard", so `src/youtube.js` reads the text and hides only that message; other messages stay. Limits: it works only when YouTube is in English, and it hides the message only, not the wait. Tested in Chrome for Testing 155 (not signed in): without the change the popup was visible in 3 of 3 sessions, with it in 0 of 5, and "Link copied to clipboard" still showed after it. The popup's markup was read in the owner's signed-in Chrome; the hide was not measured there.
- YouTube: the new upstream filters for embedded players do not add work to each `JSON.stringify` call. The local root-key guard now reads a dotted filter (`[?.a.b.c]`).

### Changed

- YouTube: on a `www.youtube.com/embed/` page in its own tab, uBlock Origin's start recovery now runs (upstream change). Before, it stepped aside there.
- `scripts/sync-ubo-youtube.mjs`: the first local payload patch follows the renamed upstream variables. The `#masthead` patch is removed, because upstream guards that read again.

## 0.3.6 (2026-11-16)

A code review of 0.3.5 (2026-11-16) confirmed 64 findings. This release does the 25 work packages of that review (`docs/review-2026-11-16/PLAN.md`). Each code fix has a regression test that failed on 0.3.5. No item was tested on the owner's PC or on live sites, so all behavior below is UNVERIFIED until a run on the owner's PC proves it. The release also has the changes that were merged after 0.3.5 (PR #13).

### Security

- Clipboard guard: a value that throws while it is converted to text now makes `setData`, `items.add` or `execCommand` fail. Before, the value went to the clipboard with no check.
- Clipboard guard: on ordinary sites, a copy now writes the exact text that the guard checked. A page can no longer change the selection during the copy. Image alt text and form-field values in a selection can no longer hide a command. **Change:** copies on these sites are plain text only (no formatting, and a selected image copies nothing). A page's own "cut" command no longer removes the text. Your own Ctrl+X works as before. Trusted documentation sites do not change.
- Clipboard guard: `clipboard.write()` is blocked when the check cannot read the text. A page can no longer change Promise behavior to get past the check. Image-only writes still work.
- Clipboard guard: more ClickFix commands are detected: pipes to `/bin/bash`, `nohup` or `sudo`, `bash <(curl ...)`, base64 payloads in `sh -c "$(...)"`, `finger ... | cmd`, WebDAV paths (`\\host@SSL\DavWWWRoot\...`), and `msiexec`, `regsvr32` or `powershell -f` with a network path.
- Clipboard guard: Ctrl+C counts as your own copy only for text that you selected yourself and that is visible. A page can no longer pre-select a hidden command and wait for you to press Ctrl+C.
- Page settings channel: a page's first inline script can no longer get the private settings channel (it could read the guard switches and fake a "blocked" dot).
- Malware blocking: one bad list line can no longer block the hosts that run a big platform (`www.facebook.com`, `login.live.com`, `cdn.jsdelivr.net`, `raw.githubusercontent.com`, `js.stripe.com` and more). Internationalized public suffixes (`公司.cn`, `政府.hk` and about 290 more) and cloud region names (`us-west-1.compute.amazonaws.com`) are no longer blocked as a whole. **Allow this domain** for the malware list refuses these names too. The public-suffix data is from the Public Suffix List of 2026-11-15.

### Fixes

- Filter lists: switching the lists off and on keeps the refreshed list rules when malware rules exist. The next refresh repairs a set that 0.3.5 lost.
- List updates: after a failed refresh, one retry comes about 31 minutes later (a second, one-shot alarm). If it also fails, the next try is the normal 3-hour alarm. A stored time in the future (the clock was ahead once) no longer stops automatic refreshes.
- Hidden ad boxes: **Block ads and trackers** off no longer also stops **Hide leftover ad boxes**.
- Hidden ad boxes: EasyList `$generichide`, `$specifichide` and `$elemhide` page exceptions now apply (for example on Gmail, GitHub, localhost and router pages). They apply after the first successful list refresh. The hide-rule parser version changed, so every list is downloaded and parsed again once after the update.
- Hidden ad boxes: the hide rules go into an adopted style sheet, not a `<style>` element. This stops a conflict with React whole-document hydration, and the rules stay after a full page re-render. A `<style>` element is still the fallback.
- Hidden ad boxes: a deeply nested `:is()` / `:where()` hide rule can no longer freeze the list refresh. Hide rules with more than 8 nested brackets are dropped. More whole-page hide rules from a broken list (`html:has(.x) > *`, `:root:has(.x) > *`, `&:has(.x)` and namespaced forms) are dropped. Frames no longer rewrite an unchanged sheet, and a site switch re-reads storage only in frames whose result changes.
- YouTube: with the uBlock Origin layer, "Saved to Watch later" and "Link copied" toasts show again after an "Experiencing interruptions?" toast. The CSS alone hides that toast now.
- YouTube: the start watchdog no longer reloads upcoming premieres or live streams, sign-in or age-check pages, or unplayable videos. With the uBlock Origin layer, the "Blocking ads" chip no longer shows for leftover sidebar ad nodes.
- Popup: clicks on **No** and **Block again** are no longer lost while the extension is busy. Keyboard focus stays on the next button after **Fix this site**, **No** and **Undo fix**. The status line says **Ad lists off – turned off in settings** when the lists are off. On YouTube and Twitch, an allowed site shows **Allowed – built-in YouTube ad blocking still runs** (or Twitch). No old "Did that fix it?" shows after an Undo on the settings page. The Allow button no longer has a changing label together with `aria-pressed`.
- Settings page: two quick switch changes are both saved. List buttons name their domain for screen readers.
- Pop-up guard (off by default): Enter in a search box can open results in a new window again.
- Signed threat feed (dormant; no feed is configured): a key rotation now recovers a feed whose serial reached the cap. A file with a short life no longer opens a large serial jump (24 h minimum). Kill serials can be any increasing number. A failed cache write no longer leaves rules that differ from the saved file. With **Block known malware hosts** off, the feed fallback no longer installs the packed malware list again. A rollback file that is served again no longer shows a false replay warning. A worker wake no longer rewrites unchanged feed rules.

### Tests

- New regression tests for each fix above (for example `test/clipboard-0.3.6.test.js`, `test/list-toggle-threat.test.js`, `test/cosmetic-generichide.test.js`, `test/feed-robustness.test.js`, `test/popup-ui-review.test.js`, `test/nightly-threat-4-*.test.js`, `test/nightly-threat-5-*.test.js`).
- Tests that could not fail now can: the hCaptcha shipped-rule check, the list-fetch scan of the live scripts, the stream-host oracle for the shipped block rules (`GeckoFeatures.isStreamHost`), the list expiry branch, the worker `siteInfo` parent override, and the CGNAT range.
- `test/twitch-playlist.test.js` runs the vendored Twitch playlist code on the m3u8 fixtures (the vendored file does not change). It records one upstream gap: in TwitchAdSolutions 1.55 the ad tracking-URL rewrite in `stripAdSegments` has no effect.
- `test/docs-claims.test.js` checks the shipped licence text and the doc numbers against the code.

### Docs and licences

- The docs and the README now say that the content scripts run on all http(s) websites (Chrome shows "Read and change all your data on all websites"), and what happens with limited site access.
- The licence and credit files in the zip no longer say "Updates are manual", "No background auto-fetch" or "not shipped". `LICENSES.md` names `threat-network.json`.
- The privacy doc and the README say that a fresh install downloads the lists at once.
- The README and the settings note say what keeps running when the master switch is off. The README says that YouTube players embedded in other websites are not covered. `docs/how-it-works.md` has the current pack numbers and the plain `$all` page block. `docs/threat-tier.md` describes the new host protection.

### Release tooling

- Release gate: `src/kick.js` and the vendored Twitch script are checked against SHA-256 content pins (`scripts/frozen-pins.json`) on every branch and in the release job. Only the current top-level manifest keys are allowed. The rules data is excluded from the secret scan again (the old glob had no effect). A zip with the checkout's version must match the checkout byte for byte.
- List packer: it refuses an empty, HTML or very short list body, and a list that shrinks by more than 25% (`--accept-shrink` overrides). On a refusal it writes nothing.
- `feed-sign`: it refuses a feed whose `notAfter` has passed, warns when less than 24 h is left, and warns near the serial cap.
- The release zip is reproducible with Info-ZIP (fixed times and modes, sorted names). The release workflow attaches `adgecko-<version>.zip.sha256`.
- The uBlock Origin YouTube sync stops when the cloned commit is not the recorded `ublock_commit`, and the drift workflow runs it with explicit permissions instead of `-A`.
- CI runs the tests with `--parallel`. The release gate stays serial.
- None of this was run in GitHub Actions.

### Removed

The owner approved these deletions (2026-11-16).

- Dead modules that nothing loaded: `src/general/toggles.js`, `src/general/exclusions.js`, `src/general/cosmetic.js` and `src/general-exclude-hosts.js`. They are no longer in the zip. The release gate and `scripts/lib/package_files.py` no longer list them.
- Their tests: `test/toggles.test.js`, `test/exclusions.test.js` and `test/general-cosmetic-contract.test.js`. The one test of live files ("master toggle is the only popup switch") moved to `test/popup-general.test.js`. `test/dnr.test.js` keeps the stream-host lists as fixed constants and still checks the packed allow rules and the block rules against them.
- 21 Twitch tests that only checked strings in the vendored file, which the SHA-256 pin already covers: `test/page.test.js` (7), `test/swap.test.js` (5), `test/reload.test.js` (4), `test/bug.test.js` (3) and `test/memory.test.js` (2). `test/twitch-playlist.test.js` runs the vendored playlist code instead. The conflict-version check stays in `test/hardening.test.js` and the release gate.
- `docs/cards2/` and `docs/cards-main/` (copies of `docs/cards/`).

### Merged after 0.3.5 (PR #13)

- Added: `scripts/update-twitch-vendor.mjs` updates `src/vendor/video-swap-new.user.js` in one command, with a SHA-256 pin in `scripts/vendor-pins.json`. `test/vendor-pin.test.js` fails when the file and the pin do not agree. Since 0.3.6, `scripts/frozen-pins.json` must also be updated by hand (see `docs/UPDATING-DEPENDENCIES.md`).
- Added: `docs/UPDATING-DEPENDENCIES.md` gives the PowerShell 5.1 commands for both vendored dependencies.
- Changed: the uBlock Origin YouTube filters are synced to uAssets `c7e01d3` (files carry `e140ffc`). uBlock Origin scriptlet code stays at tag 1.75.0. Not tested in Chrome.
- Fixed: a third local patch in the uBO sync restores the optional chaining on the `#masthead` logo-type read.

### Reviewed, not changed

- WP-11: the feed serial is not reset when a kill is released. With the same key still pinned, a reset would let files signed before the kill come back. A key rotation resets the serial instead.
- WP-14: `src/rules/cosmetic-rules.json` was not repacked, because no list cache was available in the build container. The exceptions apply after the first list refresh.
- WP-18: the plan's handshake count was not used. In headless Chromium the guard scripts take their channel before `flags.js` runs, so a count would give the free slots to the page. The request window closes at the first page script instead.
- WP-21: not every private wildcard base is protected. Most children of private wildcard rules are one customer or one machine (for example `ec2-*.compute-1.amazonaws.com`, which has 3 hosts in the packed malware set). A hand-kept list of 12 regional bases is protected instead.
- WP-24: the pop-up guard still checks `window.open` only. Links and forms with `target=_blank`, and gesture state across frames, are documented as out of scope.
- Findings 6, 50 and 51 (cross-list `@@` semantics, the EasyList licence option, the project LICENSE in the zip) are owner decisions, not code fixes.
- The 15 findings that the review rejected (PLAN section 4) are not changed.

### Owner decisions open

- Kick fixes (`docs/proposals/kick-0.3.5-fixes.patch`); `src/kick.js` stays frozen.
- Accept the frozen-file content pins (`scripts/frozen-pins.json`).
- Master switch and the ubo-youtube ruleset: the docs say what keeps running (Option B). Option A (a code change) is open.
- Embedded YouTube players: documented only.
- EasyList licence option (CC BY-SA 3.0 or GPL-3.0-or-later) and the project LICENSE in the zip.
- Peter Lowe list terms ("non-commercial"), open since 0.3.4.
- Cross-list `@@` exceptions: keep the documented same-host rule.
- Cosmetic storage layout; repack `cosmetic-rules.json` from a list cache and measure the storage budget.
- Pop-up guard coverage of links, forms and child frames.
- Release gate tests in parallel; reproducible zip with Windows `tar.exe`.
- Clipboard: plain-text copies on ordinary sites; the 500 ms timing limit for 100 KB pattern inputs.
- `ubo-youtube-network.json` blocks `ads.youtube.com`, which the stream-host registry lists.
- A second (one-shot) alarm for the refresh retry.
- The `REGIONAL_WILDCARD_BASES` list in `scripts/build-psl-subset.mjs`.

## 0.3.5 (2026-11-14)

A bug hunt found 38 bugs, each proven by a failing test (`test/nightly-*.test.js`), and a final review of this release found 10 more (`test/final-*.test.js`). 45 are fixed here; 3 are held back (see "Not in this release"). Also: more blocking, easier recovery from a broken site, lighter page frames, and freshly packed lists.

### Added

- Filter lists: site-scoped filters (`||host^$domain=site.com`, `$from=`) now block on the listed sites instead of being dropped. `$method`, `$denyallow` and a plain `$all` are converted exactly too. A filter that cannot be expressed exactly is still dropped, and a `$domain=` filter never blocks opening a page. To stay safe, a `$domain=` filter is dropped when any list has a path or option exception for its host (for example `@@||adobedtm.com/launch-$script`, which keeps Adobe Launch working on bank and shop sites), and filters that only exclude sites (`$domain=~site.com`) stay dropped, as in 0.3.4.
- Filter lists: a `$badfilter` in one list (for example AdGuard's fix for totaladblock.com) now cancels the same filter in every other list (a `$badfilter` with `$domain=` removes only those sites), and an unconditional exception such as `@@||content.ingbank.pl^` lifts another list's block of that same host. Both work in the packed rules and in list refreshes, also when the list that carries them fails to download (the packer stores each list's full `$badfilter`, `@@` and path-exception data in `src/rules/packed-cross.json`, so it also covers filters that other lists add after the pack).
- Popup: a **Reload page** button in "Did that fix it?", and after **Allow this site**, **Block again**, **No** and **Undo fix**. It reloads only when you click it.
- Popup: on a page Chrome shows as blocked, a "Chrome says the page is blocked? Allow its domain" link opens the settings page with the cursor in the **Allow this domain** box.

### Changed

- Hidden ad boxes: the bundled hide sheet (EasyList + EasyPrivacy) is now rebuilt with every list pack (it was a month old). Hide rules still come only from EasyList and EasyPrivacy: AdGuard Base's site hide rules were tried on this branch but held back, because a list refresh with them needed 12.9 MB of the 10 MB `chrome.storage.local` quota. AdGuard Base's network rules still apply. A refresh on an install that stored AdGuard hide data drops it from the saved AdGuard copy, and the old hide keys are cleaned up when EasyList next parses.
- Storage: a fresh-install refresh of the real lists now peaks at about 8.1 MB of the 10 MB quota (`test/final-storage-budget.test.js` checks it stays under 9 MB when the list cache is present).
- Settings: the per-site list says "Allowed – not blocking here" or "Fixed – hidden ad boxes and page guards off" instead of raw switch names. **Remove** and **Reset** keep keyboard focus.
- Speed: every page frame now reads a hide-rule index record of under 300 bytes instead of about 185 KB (the full key list moved to a worker-only record). Upgrades from 0.3.4 move it on the first start.
- Speed: the worker no longer fetches and parses the 0.8 MB bundled hide sheet on every 3-hour alarm, only on install or a new version.
- Speed: `features.js` keeps its first registry when it is injected twice into one frame.
- Filter lists repacked 2026-11-14 22:00 UTC: 195,069 whole-domain and 18,422 site-scoped entries in 2,851 list rules (2,856 rules in `general-network.json`), and 574 URLhaus threat hosts. The bundled hide sheet: 13,635 generic and 7,841 site rules.
- Release gate: the package size cap is now 8 MB (was 7.5 MB); the site-scoped filters add about 0.4 MB and the zip is about 7.82 MB. `src/rules/packed-cross.json` (about 60 KB) keeps `$all` page-block hosts only when some list has an `@@` exception for them, which keeps the zip under the cap. Checkouts keep LF line endings (`.gitattributes`), so the captcha parity test passes on Windows too.

### Fixed

- Popup: a site with a kept Fix now says "Protected – some filters off here (Fix this site)" and offers **Undo fix**. Before, it said "✅ Protected" while the extra filters stayed off.
- Popup: **Allow this site** and **Fix this site** on a subdomain now change only that subdomain, not its parent domain. An Allow on a parent domain now shows on a subdomain that has its own Fix. A Fix on a parent domain does not turn filters off on a subdomain that has its own site settings (as in 0.3.4), and an unanswered Fix that 0.3.4 saved on a parent domain still asks on the subdomain after the upgrade. A double click on **Fix this site** no longer loses the earlier switch state, and an unanswered Fix is no longer lost when you act on another site.
- Settings: **Allow this domain** accepts Unicode (IDN) domain names, for ad lists and for the malware list.
- Clipboard guard: closes four ways a page could still put a command on the clipboard (a custom iterator or an item swap during `clipboard.write`, `clipboardData.items.add` in a copy handler, and 20,000 characters of padding before the command). It now also catches `irm URL | iex` (PowerShell) and `bash -c "$(curl ...)"` (macOS). A right-click no longer lets the page write for 30 seconds; only the browser's own Copy of your selection counts, also when a page starts a copy through a frame or a nested copy event. A command written into drag-and-drop data is now blocked too; ordinary dragged text is not.
- Popup guard (off by default): a pop-under opened on mousedown or pointerdown, up to 5 s after the click, or behind a stopped click event is now judged by what was clicked. In `about:blank`, `srcdoc` and `blob:` frames, relative addresses resolve against the frame's real address. A site reached with a trailing dot (`news.example.`) counts as the same site.
- Malware blocking: switching **Block known malware hosts** (or the whole extension) off and on no longer drops a refreshed malware set that was already accepted.
- Malware blocking: with the ad lists off, a list refresh still installs freshly downloaded malware rules.
- Malware blocking: the public-suffix subset now has three-label suffixes (`k12.ca.us`, `act.edu.au`), the children of wildcard suffixes and regional Amazon S3 endpoints, so one list line can no longer block all of them as a whole; the packer now uses the same suffix rules as the extension. A malware list can no longer block a parent domain of a captcha host.
- Threat feed: an unchanged feed no longer shows a false replay warning, and the last-check time moves again.
- List updates: a refresh where no list reached its server (offline, captive portal) is now a failure: "Update lists" says so, and the retry comes after 30 minutes instead of 12 hours.
- List updates: a manual **Update lists** click during an automatic refresh now waits for it, then runs its own update.
- List updates: allowed sites use one allow rule each (not two), and the rule range is capped, so **Block again** keeps working with very many allowed sites.
- YouTube: menus, Share, Save and other dialogs open again after the "Experiencing interruptions?" toast has appeared once (they stayed hidden until a reload), and the "Saved" / "Link copied" toasts show again.
- YouTube: when one video server fails and another is available, Adgecko no longer reports that all servers failed, which caused a needless reload.
- Hidden ad boxes (rules): a `~host` exclusion now stops only that rule on that host; `~host#@#selector` is no longer a global exception; a generic `#@#` exception in one list now cancels the same rule from the other lists; a Unicode host in a rule's domain list no longer drops the whole rule; generic rules that would hide the whole page (`body:has()`, selector lists) are dropped; a late fallback style sheet no longer overwrites newer rules. Two generic hide rules for the same selector, one excluding a site (`~example.com`) and one a subdomain of it (`~shop.example.com`), now both leave that subdomain alone (found in the PR #12 review).

### Not in this release (owner decision)

- Twitch: blocking Twitch's own ad host `ads.twitch.tv` (fix 36). `test/dnr.test.js` keeps every Twitch host off the block rules, and the player could not be tested live. Its tests are kept, ignored, in `test/nightly-manifest-scripts-1-*.test.js`.
- Kick: two fixes (a post-roll cover that stays hidden, a banner collapse that can hide the player). `src/kick.js` is a frozen playback file in the release gate. The fix is kept in `docs/proposals/kick-0.3.5-fixes.patch`; its tests are kept, ignored.

### Roll back to 0.3.4

1. Download `adgecko-0.3.4.zip` from the v0.3.4 release (no longer available).
2. Unzip it to a folder. In Windows PowerShell 5.1:

```powershell
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\adgecko-0.3.4.zip" -DestinationPath "$env:USERPROFILE\Downloads\adgecko-0.3.4" -Force
```

3. In Chrome, open `chrome://extensions`, turn on **Developer mode**, **Remove** (or turn off) Adgecko 0.3.5, click **Load unpacked**, and pick the 0.3.4 folder.

## 0.3.4 (2026-11-11)

Fixes made after the 0.3.3 zip was published (merged in PR #8), and freshly packed filter lists.

### Changed

- Filter lists repacked 2026-11-11 22:41 UTC: 193,100 whole-domain and 5,329 scoped entries in 2,513 list rules (2,518 rules in `general-network.json`), and 15,844 threat hosts in 199 rules. YouTube keeps 4 rules.

### Fixed

- Settings: **Allow this site** and **Fix this site** now take effect on a host with one label (`localhost`, an intranet name). The override was saved and shown, but the hide rules and the page guards never looked it up there.
- Clipboard guard: your own cut (Ctrl/Cmd+X, Shift+Delete), Ctrl+Insert, and Ctrl+C on a keyboard layout where that key is not "c" (Russian, Greek and others) count as copying it yourself. They were cancelled with the "this page tried to put a command into your clipboard" notice. Only text that was selected when the key went down is let through, as before.
- Threat lists: switching **Block known malware hosts** (or the whole extension) off and back on now brings the refreshed threat rules back even when the background worker had gone to sleep in between. Before, only the packed threat list came back until a later refresh downloaded a changed list.
- Lists: the status line keeps a storage error, and the "Reverted to the packed lists" message, until a refresh really runs. A background check that had nothing to do used to wipe the error and, after a revert, show the discarded lists' "Last update" time again.
- Packer: `scripts/pack-filter-lists.py` runs the rule merger after it writes `src/rules/meta.json`, so a repack keeps `general_network_rules_total` instead of needing a second merger run by hand.
- Popup: on YouTube Music, YouTube Studio, YouTube TV, YouTube Kids and youtube-nocookie pages the popup now shows the site and says "Malware blocking only – ad scripts don't run on this site", with **Allow this site** and **Fix this site** greyed out, instead of "No web page" and a hint to reload. The YouTube ad scripts still run on `www`, `m` and the bare domain only; those other hosts get just the small script that tells the popup which page it is on. The popup lists a switch only where its script is really injected. `manifest.json` adds those hosts (`*.youtube.com`, `youtubekids.com`, `youtube-nocookie.com` and their subdomains) to the matches of that one small script; `permissions` and `host_permissions` are unchanged.

### Roll back to 0.3.3

1. Download `adgecko-0.3.3.zip` from the v0.3.3 release (no longer available).
2. Unzip it to a folder. In Windows PowerShell 5.1:

```powershell
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\adgecko-0.3.3.zip" -DestinationPath "$env:USERPROFILE\Downloads\adgecko-0.3.3" -Force
```

3. In Chrome, open `chrome://extensions`, turn on **Developer mode**, **Remove** (or turn off) Adgecko 0.3.4, click **Load unpacked**, and pick the 0.3.3 folder.

## 0.3.3 (2026-11-09)

### Added

- Lists: `src/rules/meta.json` now records the rule count of the shipped `general-network.json` after the merge (`general_network_rules_total`, written by `scripts/merge-dnr-rules.py`) next to the packer's list-rule count, and a test checks every packed total (list rules, whole-domain and scoped entries, threat rules and hosts) against the files. 0.3.2 had meta 2,536 list rules next to 2,541 rules in the file with nothing tying the two together.
- CI: a weekly workflow (`.github/workflows/ubo-youtube-drift.yml`, Mondays 06:00 UTC and on demand) runs `scripts/sync-ubo-youtube.mjs` against current uAssets with the local-patch layer and fails when the sync errors, a local patch no longer finds its upstream shape, or the shipped `src/vendor/ubo-youtube.js`, `ubo-youtube-isolated.js`, `ubo-youtube.css` or `src/rules/ubo-youtube-network.json` would change (the generated files' one banner line naming the uAssets commit is ignored, so a new upstream commit with unchanged YouTube filters passes). It commits nothing, opens nothing, and uses no secret (read-only token).

### Changed

- Lists: the captcha never-block hosts have one source, `src/rules/never-block-captcha.json`. The packer, the rule merger and the YouTube sync read it, and the packer writes `src/general/never-block-captcha.js` from it for the service worker (list refresh and threat tier), so a new captcha vendor is one edit plus `python3 scripts/pack-filter-lists.py --never-block-captcha-js`. The parity test checks every layer, the generated file and the packed `_ad_` media rule's exclusion in `src/rules/ubo-youtube-network.json` against that JSON. Packed rules are unchanged; lookalike hosts are still blocked.
- Lists: a fresh install fetches the lists right away from `runtime.onInstalled`, the same refresh as the settings page's "Update lists", instead of running on the packed lists until the first alarm 5 to 30 minutes later. Updates and reloads keep their saved lists and wait for the alarm as before.
- Lists: the HaGeZi Pro mini protected-host cap adapts instead of being fixed at 64. A refresh is accepted when it names at most `last accepted count + 10` protected hosts, and never more than `2 x last accepted count` (when that count is at least 1), so a poisoned copy is still caught even inside the margin. The count of the last accepted copy is stored with that list's refresh state (`protectedHits`, written only when a refresh is accepted; a rejected refresh leaves it unchanged). With no stored count yet (a first load, or an install upgraded from 0.3.2) the cap is the seed 64, the old fixed value. Every other list keeps its fixed cap of 25. The packer applies no cap; it only skips never-block hosts.
- Tests: the two storage tests that provoke a `QUOTA_BYTES` write failure on purpose now capture and assert the worker's warning instead of printing it, so the run shows no quota noise; the production warning is unchanged.
- Filter lists repacked 2026-11-09 09:18 UTC: 192,715 whole-domain and 5,345 scoped entries in 2,508 list rules (2,513 rules in `general-network.json`), and 15,827 threat hosts in 198 rules. YouTube keeps 4 rules.

### Fixed

- Lists: `imasdk.googleapis.com` (the IMA ad SDK) stays blocked by the refreshed rules as well as by the packed ruleset. The packer and the list refresh share one exception list under the broad `googleapis.com` never-block suffix; the player API hosts (`youtubei`, `play`, `fonts`) stay never-blocked, and the threat tier is unchanged. A test keeps the packer, the refresh, the merger and the packed file in agreement.

### Roll back to 0.3.2

1. Download `adgecko-0.3.2.zip` from the v0.3.2 release (no longer available).
2. Unzip it to a folder. In Windows PowerShell 5.1:

```powershell
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\adgecko-0.3.2.zip" -DestinationPath "$env:USERPROFILE\Downloads\adgecko-0.3.2" -Force
```

3. In Chrome, open `chrome://extensions`, turn on **Developer mode**, **Remove** (or turn off) Adgecko 0.3.3, click **Load unpacked**, and pick the 0.3.2 folder.

## 0.3.2 (2026-11-09)

### Changed

- Docs: the 0.3.1 repack date below is the UTC date stored on the packed files.
- Release gate: `scripts/pack-zip.sh` and `scripts/release-gate.sh` were run against this release, on the checkout and with `--zip` on the packed `adgecko-0.3.2.zip`; every check passed, and the zip holds exactly the 66 files `scripts/lib/package_files.py` derives from `manifest.json`, the worker's `importScripts(...)` and the page script tags. The gate in `--zip` mode now also checks that exact list (the allow-list alone accepts the optional files whether or not the checkout has them), prints the deno summary without colour codes, and no longer mistakes "0 failed (3m)" for a failure. A new `release-gate` job in `.github/workflows/checks.yml` packs the zip and runs the gate in both modes on every push to main and every pull request.
- Filter lists repacked 2026-11-09 03:01 UTC: 194,896 whole-domain and 5,350 scoped entries in 2,536 list rules (2,541 rules in `general-network.json`), and 15,827 threat hosts in 198 rules. YouTube keeps 4 rules.

### Fixed

- Lists: a HaGeZi Pro mini refresh is accepted when it names the protected hosts that list really carries (about 30, mostly under googleapis.com). The same check stays at 25 hosts for every other list, and a larger HaGeZi jump is still rejected.
- Lists: hcaptcha.com is in the packed never-block list, matching the packer and the list updater. The threat tier refuses those same captcha hosts. Lookalike names are still blocked.
- YouTube: the `_ad_` media rule no longer matches an hCaptcha address. Player responses also drop `playerAds`, which had left one placement in the player after the other ad fields were removed.

### Roll back to 0.3.1

1. Download `adgecko-0.3.1.zip` from the v0.3.1 release (no longer available).
2. Unzip it to a folder. In Windows PowerShell 5.1:

```powershell
Expand-Archive -LiteralPath "$env:USERPROFILE\Downloads\adgecko-0.3.1.zip" -DestinationPath "$env:USERPROFILE\Downloads\adgecko-0.3.1" -Force
```

3. In Chrome, open `chrome://extensions`, turn on **Developer mode**, **Remove** (or turn off) Adgecko 0.3.2, click **Load unpacked**, and pick the 0.3.1 folder.

## 0.3.1 (2026-11-07)

### Added

- Tests: a regression test for the hCaptcha hosts, and the OpenPhish guard records which approved list supplied each sentinel host in the general rules; threat files stay strict.

### Changed

- Filter lists repacked 2026-11-08 02:42 UTC (the time in `src/rules/meta.json`; the earlier note said 2026-11-07): 2,534 rules in general-network.json and 200 threat rules.

### Fixed

- Filter lists: hCaptcha checkboxes show again. hcaptcha.com and its subdomains are never blocked, in the packed lists and in list updates; lookalike hosts are still blocked.

## 0.3.0 (2026-11-06)

- Renamed to Adgecko: the name in Chrome, the toolbar tooltip, the popup, the settings page, the docs and the release zip (`adgecko-<version>.zip`). The repository is now gecko-of-shadow/adgecko.
- New icon (concept E, picked 2026-11-02): a neon purple gecko head on a dark rounded square, snapping its tongue at a pixel "ad". Hand-drawn SVG sources with a separate 16 px pixel cut; the toolbar icon lights the pixel "ad" while blocking is on and turns grey when it is off. `scripts/build-icons.mjs` can render with a local Chrome / Chrome for Testing (`CHROME_PATH`). How the art was chosen: `docs/design/README.md`.
- Popup aligned with the picked mockups: larger header icon and text, purple-bordered "Something broke?" card, "Block again" outlined in purple, "Show more" with a chevron; high contrast shows the gecko white and rings the yellow buttons. The settings page now uses the same purple / high-contrast / forced-colours themes. Review screenshots in `docs/design/screenshots/`.
- Toolbar icon: it now really changes. Every `setIcon` call had been failing silently since the icon switch was added (the paths resolved against `src/`), so the icon stayed on its default even with blocking off. The popup header now follows the same switch as the toolbar icon, and the icon is repainted whenever the worker starts, so disabling and enabling the extension keeps it right.
- Popup: when the dot is up, opening the window unfolds Show more once so the reason can be read, and a block on the previous page is no longer reported on the next one. A block right after navigating still gets its dot. A failed save no longer shows a change that was not stored, and says "Could not save. Try again." Show more no longer says the packed threat list is on when it is off, the "You're protected" card waits until the extension is on, and the "Already allowed: nothing is blocked here." note is gone (malware rules and stream-site code outrank Allow). The list status no longer prints its date twice.
- Accessibility: hover colours in the popup and settings meet AA (were 3.80:1 and 4.49:1), text box edges and placeholder text in settings too, the theme list no longer makes settings scroll sideways at 320 px, the settings switches keep keyboard focus when they change, and the Fix question is tied to its Yes / No buttons for screen readers.
- Filter lists: a `$document` filter now blocks opening that site even when another list also blocks it as a whole domain (about 500 ad servers such as a-ads.com opened when visited directly).
- Filter lists: filters with only negated types (`$~script`, `$~stylesheet,third-party`, ...) no longer block opening the site (e.g. prime.rambler.ru, or eloqua.com / exacttarget.com links followed from another site); they still block the page parts they name.
- Filter lists: Twitch / YouTube / Kick and their player hosts, and five redirectors people click on purpose (affiliate links: Skimlinks redirectingat.com, impact.com ojrq.net, Involve Asia invol.co, Adtraction; deal links: linksprf.com), never get a "block opening this site" rule from the ordinary lists; their other rules stay.
- Settings: "Allow this domain" now also opens a page the filter lists block (the way out of Chrome's "blocked by an extension" page for a site you trust).
- Filter lists repacked again on 2026-11-03 (20:37Z) with these fixes: 187,014 whole-domain + 5,480 scoped entries in 2,439 list rules (2,444 rules in `general-network.json`).
- Allow this site no longer turns off the clipboard guard (ClickFix), owner decision: the guard stays on on an allowed ordinary site. The pop-up guard still goes off there. Fix this site and the settings switches can still turn the clipboard guard off. Allow on Twitch, YouTube and Kick is unchanged.
- Filter lists: the `! openphish` section of uBO badware is gone, owner decision: 12 hosts out of the threat rules, 11 out of the general rules (the twelfth, `vzla-qr.com`, is also in HaGeZi and stays there). The packer and the list refresh skip that section, and the refresh parser version moved to 3 so saved lists are rebuilt. Now 187,003 whole-domain + 5,480 scoped entries in 2,439 list rules, and 15,901 threat hosts in 199 rules. Curben's urlhaus-filter stays.
- Rules: every writer of blocking rules (list refresh, the lists switch and Allow this site, Revert lists, the malware-tier switch, Allow this domain, the threat feed) now takes turns in one queue, so two of them can no longer write the same rule ids at once; that used to make Chrome reject the second write and drop refreshed lists back to the packed ones. List downloads do not hold the queue, so a click never waits for the network.
- Filter lists repacked on 2026-11-03: the packed general ruleset no longer holds the public suffix `pisz.pl` or the address `0.0.0.1`. Now 186,987 whole-domain + 4,035 scoped entries in 2,421 list rules; the packed threat ruleset holds 15,913 hosts in 199 rules.
- Kick: the post-roll ad cover is hidden and its clip paused only when nothing in it could be the live player (a stream source, an endless length, or a video whose source or length is not known yet keeps it visible); the decision is made again when a video's source or length changes, a hide is undone if the live player turns up, and turning Kick help off shows the covers again. The stylesheet no longer hides post-roll covers.
- Docs: README (what it does, how to use the new popup, troubleshooting a copy button, the list sites contacted every 3 hours, clipboard text checked only in the browser), `docs/how-it-works.md` (page guards, new popup), `docs/allow-a-page.md` (Fix this site first, Allow this site / Block again), `docs/permissions-and-privacy.md` (what stays local), `docs/threat-tier.md` (no phishing list of its own; Safe Browsing is the backstop).
- New popup (Adgecko design): icon, name and a gear for the settings page; the site; one plain status line ("✅ Protected" or "Allowed – not blocking here"); a "Something broke?" card whose **Fix this site** button turns off the hide rules and page guards (on YouTube and Twitch: the sponsored-tile and banner hiding; never the stuck-start reload or Kick's ad skip) for that site only and then asks "Did that fix it?" (Yes keeps it; No puts back exactly what it changed and points to Allow this site; the question survives closing the popup for a day); **Allow this site** / **Block again**; and a folded "Show more" with the list and feed status and the version. A one-time "You're protected" card on the first open. The master switch, the per-feature list and "Update lists" moved to the settings page. Quiet alerts: when a page guard blocks something, a small magenta dot appears on that tab's toolbar icon (no pop-ups, no counters); opening the popup says what was blocked and clears it. Purple theme plus a high-contrast theme that turns on by itself with high-contrast settings, or by the new theme switch on the settings page; system colours with Windows high contrast; visible keyboard focus; no animation. No new permission.
- Licence: the project is now explicitly GPLv3 (root `LICENSE`: copyright notice, list of third-party notices, and the unmodified GPLv3 text from gnu.org). The README has a "License and brand" section: the name "Adgecko" and the gecko icon are the owner's brand and are not covered by the code licence. TwitchAdSolutions (MIT), uBlock Origin/uAssets (GPLv3), EasyList credit and the other list notices are unchanged.
- Pop-up guard (off by default): "same site" now compares registrable domains (a small copy of the public-suffix data), so `a.co.uk` and `evil.co.uk`, or `x.github.io` and `y.github.io`, count as different sites; clicks inside shadow DOM are judged by the real clicked element; the built-ins it relies on are captured before the page runs.
- Clipboard guard, after a multi-agent review: a button labelled "Copy" no longer lets a command through outside the documentation/code hosts (a page can hide or fake what it shows); only your own Ctrl/Cmd+C or context-menu copy of the selected text does, and the notice now says so. `navigator.clipboard.write()` is checked too; the browser's own copy is cancelled when the page swapped the selection for a command after you pressed Ctrl+C; `setData` is checked only on a copy/cut event's clipboard data (drag-and-drop works as before); the built-ins the guard relies on (regex, string methods, Promise.reject, key-event and selection getters) are captured before the page runs, so a page that replaces them later cannot blind it; switches are read from the private port through captured getters, so a page cannot rewrite or read them.
- Licence record (`src/rules/LICENSES.md`, generated by the packer's writer): each list now names its upstream terms as checked on 2026-11-02: HaGeZi, uBO uAssets and AdGuard Base GPL-3.0, Dandelion Sprout's list Dandelicence v1.4 with a link to its text, EasyList/EasyPrivacy GPL-3.0-or-later or CC BY-SA 3.0-or-later. Peter Lowe's line is unchanged for now (its terms are an open question).
- Signed threat feed (still dormant): a kill-key document is now a latch until the next extension version (a feed-key document can no longer switch a killed feed back on; nothing is fetched meanwhile); the 14-day lifetime is also measured from `notBefore`, `notBefore` may not be more than 1 h before `createdAt`, and `createdAt` may not be more than 1 h in the future, so a future `createdAt` cannot stretch a document's life; serials are capped at 2^31-1 and may not jump more than 1,000,000; the feed body is read as a stream and cut at the 512 KB cap even without `Content-Length`; a rollback to a `killFeed` document reports "killed". `scripts/feed-keygen.mjs` resolves the real path ("..", links) before refusing a key file inside the repo, and `scripts/build-threat-rules.mjs` writes nothing when a cached list's bytes do not match `src/rules/meta.json`.
- Privacy check (`scripts/privacy-check.py`): now also finds, without any secret, public IP addresses (documentation, private and loopback ranges excepted; blocklist data files skip this), e-mail addresses (noreply and example domains excepted), home-directory paths, Google API keys, Slack tokens and JSON web tokens, metadata in changed images (EXIF, XMP, comments, PNG text), and the author/committer names, e-mails and messages of the commits in range; `--all` scans the whole tree; a line can carry `privacy-check: allow` for IPs, e-mails or paths (never for secrets). CI (`.github/workflows/checks.yml`): a push to `main` fails when the `PRIVACY_PATTERNS` secret is missing, pull requests run the checker from the base commit (not their own copy) in Python isolated mode, actions are pinned to commit SHAs, and checkouts no longer keep credentials. Personal machine references were removed from code and tests; a captured test URL now uses a documentation IP.
- Threat tier: a small Public Suffix List subset plus a list of shared-hosting and big-platform parents (`src/threat/psl.js`) keeps one bad list line from blacking out a whole country domain or platform: `co.uk`, `github.io`, `pages.dev`, `amazonaws.com`, `blogspot.com`, `docs.google.com` and their parents are never threat-blocked (a customer's own host such as `evil.github.io` still can be), nor are private, loopback or link-local IPv4 addresses. The signed feed and the "Allow this domain" box use the same check (the box now refuses `github.io`, accepts `me.github.io`, and says why). One refresh may add at most 2,500 new threat hosts and 20% of the previous set; a bigger jump keeps the previous rules unless it repeats on the next refresh. The ordinary lists skip public suffixes and non-public IPv4 addresses too (refresh and packer). The packed threat ruleset was rebuilt offline from the same list download (15,925 hosts; `pisz.pl`, a Polish public suffix, dropped).
- Clipboard guard (ClickFix) bypasses closed: each value is turned into text once and that exact text is checked and written (an object returning harmless text first and a command second no longer gets through); `execCommand` is wrapped where it really lives (`Document.prototype`, so `Document.prototype.execCommand.call(...)` is checked) and `cut` is checked like `copy`; the selection and form-field text are read through browser getters saved before the page runs; a "copy" label alone no longer counts as a deliberate copy (the text must also be visible next to the clicked button), and a copy shortcut only allows text that was selected when the key was pressed (a copy handler cannot swap in a command); an error while judging a click now means "not deliberate". `readthedocs.io` / `.org` are no longer trusted (anyone can publish there). The guards and their switch script now also run in `about:blank`, `srcdoc` and `blob:` frames of ordinary sites (`match_about_blank`, `match_origin_as_fallback`), still never on Twitch, YouTube or Kick. The extension's own page-world scripts (`youtube.js`, `kick.js`, both guards) are each wrapped in one function and no longer add global names to the page; the Kick style element no longer carries an id.
- Feature switches for the page guards and the YouTube/Kick page scripts no longer travel as `window.postMessage` messages, which any page could fake (a page could switch the clipboard guard off on itself) or ask for. `src/settings/flags.js` now hands each page-world script its own `MessageChannel` port at document_start through a synchronous event, before any page script runs; flags come only over that port, later window messages are ignored, and the old `"?"` request is gone. Kick frames now get the switch too (flags.js runs in every Kick frame, like `kick.js`). If no port arrives, the built-in defaults stay (clipboard guard on, popup guard off). No new permission.
- Packaging: `scripts/pack-zip.sh` now builds its file list from `manifest.json` (service worker, content scripts, rulesets, popup and settings pages, icons), the worker's `importScripts(...)`, the pages' `<script>` tags and the files the code fetches (`scripts/lib/package_files.py`), then checks the zip holds exactly that list. Before, the settings page, the page guards, the threat tier, the signed-feed client and the threat rulesets were left out, so a packed zip would not have started. `scripts/release-gate.sh` knows the new files, checks every manifest/importScripts path is in the package, and refuses any `optional_permissions` / `optional_host_permissions`.
- Curben's urlhaus-filter (abuse.ch URLhaus malware hosts) is kept as the one documented Curben exception (owner decision #18b): only source `urlhaus_hosts`, only from `malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt`; his phishing list and every OpenPhish source stay out. New `scripts/lib/curben_check.py` enforces it in the release gate (new section 2c) and in `test/no-openphish.test.js` (with a negative case for each forbidden source). Its licence line is corrected to upstream's terms (URLhaus data CC0 1.0; urlhaus-filter repository CC0 1.0 + MIT; it was wrongly listed as CC BY-NC-SA 4.0), and the garbled characters in the licence file are gone.
- (Superseded before release by the concept E icon above.) New gecko icon: a green gecko with a blue "no ads" shield on a round teal badge. The eye glows amber while list blocking is on and the icon goes grey with a sleepy eye when it is off. Sources in `icons/source/`, rebuilt with `node scripts/build-icons.mjs`. The popup icon glow is round to match.
- Ordinary sites: switching lists off and on again (or a quick "Allow this page" and undo) no longer drops the refreshed lists back to the packed ones. Switching lists off while a list refresh is running now leaves them off.
- YouTube: going back to a video that already played (A, then B or the home page, then A) and getting stuck at 0:00 now gets the same automatic reload as any other stuck start.
- YouTube (only with the extra fetch hooks on): `fetch(new URL(...))` is filtered too, and a failed request is no longer sent twice.
- Tests: the uBO fixture runs no longer share Deno's on-disk localStorage, which made "uBO risky groups are individually switchable" fail under load.
- "Allow this page" works again. Chrome hides tab addresses from extensions without the `tabs` permission, so the button was always greyed out ("Open a normal http(s) page"). The popup now asks the page's own content script for its address. No new permission.
- After the first list refresh, the YouTube doubleclick block is kept. The refresh copied only the allow rules and the extra tracker rule into the new rule set, so `doubleclick.net` loaded on YouTube (and in YouTube embeds on other sites) once the packed rules were switched off.
- If EasyList fails to download on a refresh, the hide list is left as it was. Before, EasyPrivacy alone replaced it (a couple of selectors instead of about 13,600) and it stayed that way until EasyList came back.
- YouTube: the bundled uBO `videoplayback?expire=` decoy rule would have started blocking every normal YouTube video (and embeds) on 2027-01-15. `scripts/sync-ubo-youtube.mjs` now widens its allowed window locally (allow-only) to cover real links up to 2033-05-18, and stops with an error if upstream changes the rule's shape. A plain re-sync is not enough because upstream widens the window only after links break. The guard test now checks every day through 2033-05-01 instead of 30 days ahead. See `docs/youtube-expire-window.md`.
- New threat tier: known-bad hosts from URLhaus, uBO badware and Dandelion Sprout's Anti-Malware List are blocked at priority 2,000,010, above the stream-site allows, so they are blocked on YouTube, Kick and Twitch pages and in embeds too, and as page navigations. "Allow this page" no longer lets them through; a user "Allow this domain" override (2,000,020) does. Twitch, YouTube and Kick servers and player hosts can never be blocked (`src/threat/protected-hosts.js`). Packed as static ruleset `threat` (15,926 hosts, 200 rules) and refreshed as dynamic rules. See `docs/threat-tier.md`.
- Twitch: the directory ad sweep now runs only on directory and home pages and at most every 250 ms (it ran on every page change of every Twitch page, including busy chat on channel pages); the CSS hide rule is unchanged. Kick: the MediaTailor session listener wrapper no longer breaks `removeEventListener` and no longer fires a listener twice when it is added twice.
- Page guards on ordinary sites (never on Twitch, YouTube or Kick; their exclusions come from the registry): "Stop pages from copying shell commands" (on by default) blocks a page from putting a ClickFix-style command (encoded or downloading PowerShell, `cmd /c` chains, `mshta`, `bitsadmin`, `certutil -urlcache`, `curl ... | sh`, ...) into the clipboard through `navigator.clipboard.writeText`, `execCommand("copy")` or a copy handler, unless the visitor pressed a copy shortcut or clicked something labelled "copy", or the site is a known documentation/code host; a small notice explains it. "Block pop-ups opened without a click" (off by default) stops `window.open` without a gesture, a second window per click and pop-unders from clicks on plain page content; sign-in and share pages still open. Both fail open and can be switched per site. Threat lists' `$popup`-only hosts would become navigation-only threat rules (none in the current lists).
- Hardening: the YouTube script and the generated uBO bundle no longer read option overrides from `localStorage` (the page itself can write it); built-in defaults only, and the uBO group defaults are set in `scripts/sync-ubo-youtube.mjs` (bundle regenerated at the same uAssets/uBO commits). `src/cosmetic-hide.css` is no longer a web-accessible resource (pages could probe it to detect the extension); the content script gets it from the service worker. Page-visible markers use neutral ids (`Symbol.for("gk.u")`, `"gk.y"`, style ids `gk-*`, no marker properties on page objects), and page-console logging from the YouTube and Kick scripts is off by default.
- Switches for every feature: one registry (`src/settings/features.js`) lists the 13 features (filter lists, threat tier, threat feed, hide rules, Twitch player swap, Twitch directory banners, uBO YouTube scriptlets, YouTube stuck-start reload, YouTube sponsored-tile removal, Kick ad skip, and the clipboard, popup and miner guards that come later) and is the only copy of the Twitch/YouTube/Kick site list (the manifest's exclusions are checked against it). Settings live in two small keys, `settings` (global) and `siteOverrides` (per site); the old `generalEnabled` / `generalAllowedOrigins` are migrated once and kept as derived copies. The popup shows the current site, its own on/off switch ("Allow this page") and that site's features; the new settings page (All settings) lists every feature, the feed status with "Pause threat feed", "Update lists", "Revert lists", an "Allow this domain" box for the threat tier, and the per-site switches. List and threat switches and the hide rules apply at once; the YouTube and Kick page scripts get their switches from a small ISOLATED script and check them before each action (on until told otherwise; nothing is unpatched and no tab is reloaded). The vendored Twitch swap and uBO YouTube scriptlets stay always on (owner decision D-3; only turning the extension off in Chrome stops them). No new permission.
- Signed threat feed client, dormant until configured (`src/feed/config.js` `FEED_ORIGIN` is empty, no key is pinned, no feed host in the manifest): when set up it checks every 3 hours on the `gecko-refresh` alarm (signature first, HTTPS only, no redirects, 15 s timeout, 512 KB cap), replaces its session rules in one step, keeps the last two verified files for rollback, re-applies the saved file on browser start and after updates (or the packed `src/rules/threat-snapshot.json` when it has expired), and honours kill documents and a local "Pause threat feed" switch (storage key `feedPaused`). The popup shows the feed status. New `scripts/feed-keygen.mjs` (private key only to a path outside the repo, never printed) and `scripts/feed-sign.mjs`; steps in `docs/feed-setup.md`. `scripts/release-gate.sh` now allows the `alarms` permission and, once configured, the one feed host.
- Signed threat feed library (`src/feed/`): Ed25519 signature over the exact bytes of `feed.json` checked before anything is parsed, strict format-1 schema (unknown keys rejected, block-only entries, fixed priority, protected stream hosts reject the whole feed, 512 KB cap, serial must increase, 14-day lifetime), a separate kill key that can sign only a kill document, rollback to the stored previous payload, compiled to session rules at 2,000,010. Pinned key lists ship empty. `minimum_chrome_version` is now 137 (Ed25519 in WebCrypto).
- Filter lists protect themselves: a downloaded list is rejected (and its last good copy kept) when it grows or shrinks by more than 25% in one refresh (not on first load), names more than 25 protected stream hosts, or carries an abnormal hide list (more than 30,000 generic rules, a 25% jump, or more than 100 whole-page site rules). Generic hide rules that name no class, id, attribute or custom element (`*`, `body`, `div`) are dropped. The reason shows in the list status. New worker action "Revert lists" goes back to the packed lists and hide rules (button comes with the settings page).
- The packed `general` ruleset now stays enabled after a list refresh (it is the offline floor and holds the stream-site allows); only the lists switch turns it off.
- Filter lists: options are converted faithfully instead of being widened into whole-domain blocks (H-2). `$third-party`/`$first-party` become `domainType`, request types (`$script`, `$ping`, `$subdocument`, ...) become `resourceTypes`, `~type` becomes `excludedResourceTypes`, `$doc` blocks navigations only, `$badfilter` cancels its filter, and anything that cannot be represented (`$domain=`, `$redirect`, `$csp`, ...) drops the filter. Example: `||soundcloud.com^$ping` no longer blocks all of soundcloud.com and its embeds; `s1.wp.com` and `onetrust.com` are no longer whole-domain blocks. One table (`src/general/filter-options.js`) is used by both the packer and the runtime refresh, with a shared JS/Python test fixture. Lists cached by the old parser are refetched; the packed rules stand in until then. Packed at the time: 185,816 whole-domain + 4,030 scoped entries in 2,406 list rules (see the 2026-11-03 repack above).
- Removed: Curben phishing-filter list (OpenPhish-derived), owner decision. Gone from the packed rules, the list refresh, the licence file and the docs; existing installs drop its cached copy and rebuild their rules on the next start or refresh. curbengh's separate urlhaus-filter (URLhaus data) stays. Packed rules re-generated on 2026-11-02: 189,845 domains in 2,374 list rules (was 211,995 in 2,650; Curben was 30,391). Phishing coverage is smaller; Chrome Safe Browsing remains the backstop. Eight lists are downloaded now, not nine.
- Filter lists: refreshed by a `gecko-refresh` alarm every 3 hours (new `alarms` permission) instead of once per browser session; a real download still happens at most every 12 hours. An interrupted or failed refresh no longer blocks the next one for 12 hours (`lastRunAt` is written only after success, `lastAttemptAt` separately; retry after 30 minutes).
- Storage: list run state (`listState`, small) is now separate from each list's parsed payload (`listData:<name>`). Existing data moves over on first start, one list at a time, and the old key is deleted only after the new copy reads back. A 304 no longer rewrites megabytes. Storage write failures (for example the 10 MB quota) are recorded and shown in the popup's list status instead of being dropped.
- YouTube: uBO filters re-synced to uAssets@205b212 (was 69831a8; scriptlets still uBO 1.75.0). Picks up the comment-posting user-agent cleanup and newer inline/prefetch ad edits.

## 0.2.21

- YouTube: a video stuck at 0:00 after its blocked ad (decoy) streams failed recovers sooner. When those streams failed and no video data has loaded, the one automatic reload now comes 7s after the last sign of progress instead of 15s. In replays of a real stuck start, the reload came at about 9s (about 12s when YouTube also sent its usual early "retry later" reply) instead of about 17s, and playback resumed about 2s later.
- A start that has loaded some video data keeps the full 15s wait.
- On those stuck starts, each YouTube "retry later" reply holds the reload for at most 10s, and all such holds end 8s after the first one began, so a steady stream of them can no longer keep the video at 0:00. Elsewhere a recent reply still holds the reload for up to 20s, and the reply watcher now runs whichever order the scripts load in.
- A "retry later" reply from the previous video no longer delays the next video's reload.
- Trade-off: a start that shows no progress for 7s after its ad streams failed is reloaded even if YouTube would have started it by itself a few seconds later.
- Settings in `localStorage["twitch-adblock-yt-opts"]`: `decoyGentleMs` (7000; `0` turns the faster reload off), `decoyWaitHoldMs` (10000), `decoyWaitCapMs` (8000).
- Twitch, Kick, and ordinary-site playback and blocking are unchanged.

## 0.2.20

- Ordinary-site blocking adds five network lists: HaGeZi Pro mini, uBO badware, Dandelion Sprout's Anti-Malware, Curben phishing, and AdGuard Base (EasyList already removed). About 212,000 domains in 2,655 rules.
- List packing no longer turns `$removeparam`, popup-only, redirect, CSP, or site-scoped rules into full domain blocks. `live-video.net` and the other player frame hosts stay off the block list.
- The 12-hour refresh downloads the same nine lists. A failed, empty, or garbage download keeps that list's last good copy.
- Twitch, YouTube, and Kick playback are unchanged.

## 0.2.19

- YouTube: the brief grey player error that flashed on some watch starts (a blocked decoy stream, before the real one plays) is held back. Only an error that appears before playback, within 5s of the start, is hidden, until playback starts or 5s pass. Errors after playback show at once. Turn it off with `{"errorFlash":"off"}` in `localStorage["twitch-adblock-yt-opts"]`.

## 0.2.18

- YouTube starts faster. Clicking to a new video starts in about 0.7-1.0s instead of 1.3-1.6s. Remaining cold-start delay is YouTube's own server-side wait.
- Lighter uBO layer payload: its page observer no longer polls the player on every DOM change, and skips non-watch pages. The duplicate feed/toast style is no longer injected next to youtube-ads.css.
- Twitch: the Browse (/directory) page no longer goes blank when an Ad feedback button has no card around it.
- `scripts/sync-ubo-youtube.mjs` runs on Windows and keeps its local patches on CRLF checkouts. New `scripts/bench-youtube.mjs` load benchmark.

## 0.2.17 (beta)

- YouTube: uBlock Origin's own YouTube filters (uAssets@69831a8, scriptlets from uBO 1.75.0, GPLv3) ported via `scripts/sync-ubo-youtube.mjs`: MAIN-world scriptlets (json-prune*, rpfr/replace-xhr, set-constant, nano-stb, trusted-edit-inbound-object, prevent-dom-bypass), isolated rpnt/rmnt, 2 CSS hides, 4 DNR rules (incl. the decoy `videoplayback?expire=` block). Homemade player ad-field strip and ytInitialPlayerResponse trap stand down when this layer is present; stall reload and doubleclick block kept. Attribution: src/vendor/LICENSE-uBlock.md.
- YouTube: stall reload sooner (~2s, quiet 1.5s, 2nd after 3.5s); doubleclick.net blocked for YouTube initiators.
- YouTube: progress-aware start-stall watchdog (500ms polls; reload only after >=4s from navigation and 3s with no progress; stops permanently once playback starts; 2nd reload >=6s after the 1st; max 2).
- Filter lists: quiet refresh ~5s after browser start (once per session, at most every 12h, per-list `! Expires` respected, ETag/If-Modified-Since), swapped into dynamic DNR rules; bundled ruleset restored on any error. "Update lists" runs the same refresh. New host permissions: easylist.to, pgl.yoyo.org, malware-filter.gitlab.io (list downloads only).
- Cosmetic filtering: EasyList `##`/`#@#` generic + site-specific (incl. `name.*`) element hiding via one `<style>`; procedural/scriptlet rules skipped; selectors sanitized; bundled snapshot refreshed with the lists.

## 0.2.16

- YouTube starts faster. Player requests are no longer marked "no ad". uBlock Origin keeps that switch off too. Ads are still removed from the player response, so the same video plays.
- The page-wide Object.assign hook is gone. It ran on every call YouTube made.
- When a YouTube video server cannot be reached (a name that does not resolve, a 403, or a 5xx), the same request moves to the next server YouTube lists for that video, then to its redirector. A dead server is skipped for 10 minutes. A failed answer is never read or held.
- If every server fails and the video is still at 0:00, the video is reloaded once, and a second time if needed. Never more than twice per video.
- The console says which server failed, which one worked, and how long the start took.
- Twitch, Kick, and ordinary-site blocking are unchanged.

## 0.2.15

- The YouTube start wait on the playback policy is cleared. That wait is how long the picture stays black after the length is already known. The audio target and the request keepalive stay. The server start switch stays on. Nothing seeks or pauses.

## 0.2.14

- The debug switch, Copy debug, and the in-page debug log are removed. Twitch, YouTube, and Kick playback are unchanged.

## 0.2.13

At release this was the only current build: Twitch, YouTube, Kick and ordinary-site blocking were in one zip, with no separate beta download.

- Includes the 0.2.12 work: packed EasyList, EasyPrivacy, Peter Lowe, and urlhaus lists, leftover-box hiding, IMDb sponsored billboards, Twitch directory ads, and Kick in-player skip.
- YouTube's server start switch stays on. Turning it off left the black spinner up. Server ABR stays on, so a video that only has a SABR address still has a stream.
- The "Experiencing interruptions?" toast is hidden in place. Deleting it made YouTube open it again and again. Saved and clipboard toasts stay.
- A paused start that already has picture data is still asked to play once. Nothing seeks or pauses.
- Update lists still only remembers the ask. It does not download a new list. Nothing fetches on its own.

## 0.2.12 (beta)

- EasyList, EasyPrivacy, Peter Lowe, and the urlhaus malware list were packed again. The full uBO stack was not added.
- Stream allows are unchanged: YouTube and Kick stay allow-all frames, Twitch stays a plain allow, video CDNs stay allowed.
- The Update lists button still only remembers the ask. It does not download a new list.
- Stable Latest stays v0.2.3. This beta replaces the 0.2.11 try.

## 0.2.11 (beta)

- IMDb sponsored banners, including the large name-page billboard, are hidden. The slot is on IMDb itself. Amazon’s ad host was already blocked. Posters stay.
- This hide runs with the ordinary-site sheet. Twitch, YouTube, and Kick playback are unchanged.
- Stable Latest stays v0.2.3. This beta replaces the 0.2.10 try.

## 0.2.10 (beta)

- Twitch Browse directory ads (the top banner slot and in-grid Ad cards) are hidden. The player, usher, and gql are not rewritten.
- Amazon’s ad host is no longer let through on Twitch pages. gql.twitch.tv and the video CDNs, including usher on ttvnw.net, stay allowed.
- Stable Latest stays v0.2.3. This beta replaces the 0.2.9 try.

## 0.2.9 (beta)

- Some other videos still sat on a black loading screen after 0.2.8, with the length already known and the player already trying to play. One well-known video was often ready in a couple of seconds on 0.2.8. This beta also clears the video start-buffer target in the playback response, and turns off the server start-buffer switch, including when that switch’s policies arrive as a list. When that switch is present, the player is told not to wait on the server’s bandwidth pick. The video address stays. Nothing seeks or pauses.
- Stable Latest stays v0.2.3. This beta replaces the 0.2.8 try.

## 0.2.8 (beta)

- YouTube’s “Experiencing interruptions?” toast is removed when it appears, including when YouTube puts it back. Other toasts stay. This does not start the picture by itself.
- Some starts still sat on a black loading screen for about 11 seconds after the backoff clear, with the length already known and the player already trying to play. The start-buffer wait in that playback response, and the same wait in the player response, is cleared. A newer playback part no longer hides a later backoff. A paused start that already has picture data is asked to play once. Nothing seeks or pauses.
- Stable Latest stays v0.2.3. This beta replaces the 0.2.7 try.

## 0.2.7 (beta)

- Copy debug prints the loaded extension version. It no longer always says 0.2.3.
- A later YouTube playback policy, and a backoff that arrives before the rest of that part, is still cleared. Picture bytes stay the same length.
- Stable Latest stays v0.2.3. This beta replaces the 0.2.6 try.

## 0.2.6 (beta)

- YouTube search results drop sponsored cards (`searchPyvRenderer`) the same way Home does. The video results stay.
- Leftover ad boxes on ordinary sites can load their hide stylesheet. The file is listed as a web-accessible resource so Chrome can fetch it.
- The YouTube black-spinner fix from stable main is in this beta. A short “Blocking ads” chip shows once per video, then stays hidden until you open another video.
- Three more tracker hosts are blocked on ordinary sites: facebook.net, imasdk.googleapis.com, and fundingchoicesmessages.google.com. Twitch, YouTube, and Kick frames are still allowed through.
- Kick’s own player try is still included. The general list still skips Twitch, YouTube, and Kick. Update lists still only remembers the ask. This does not block every ad. Stable Latest stays v0.2.3.

## 0.2.5 (beta)

- On ordinary websites, many ad servers are blocked and leftover ad boxes are hidden. This does not block every ad.
- Twitch and YouTube playback scripts match stable and were not edited for general blocking. Kick in-player ad skip from v0.2.4 is included; the general list still skips Kick.
- General blocking starts on. The popup can turn it off, allow the open page, or update the lists by hand. Nothing updates in the background.
- The gecko’s eyes glow while general blocking is on.
- This is a new beta. The stable download stays v0.2.3.

## 0.2.3

- On a Twitch tab, the popup answers correctly when the extension is on. Copy debug includes the log from that tab, including the on-screen blocking label when it is showing.
- Debug stays off until you turn it on. Opening the popup does not turn it on.
- Twitch live still uses upstream video-swap-new. YouTube ad stripping stays.

## 0.2.2

- Debug stays off until you turn it on in the popup. Copy debug is still there.
- Twitch live still uses upstream video-swap-new. YouTube ad stripping stays.

## 0.2.1

- The toolbar icon is a gecko head.
- Twitch live still uses upstream video-swap-new. YouTube ad stripping and the temporary debug popup stay.

## 0.2.0

- Twitch live midrolls use the upstream TwitchAdSolutions **video-swap-new** userscript (v1.55), copied unmodified into `src/vendor/` and run as the MAIN-world `document_start` script.
- The hand-written Twitch playlist rewrite (`src/page.js` / `src/playlist.js`) is removed.
- YouTube player/home ad stripping and the temporary debug popup are unchanged.
- MIT license for the vendored script is included in the zip.

## 0.1.22 (beta)

- Live client-side ad cues (a `twitch-maf-ad` marker on a playlist whose segments stay live) now hide that ad player and resume the live video. The player is not reloaded for this, and it does not start a backup swap. If hiding the ad would take the only picture, the ad plays.
- VODs and clips are unchanged.
- The Save your Streak side-nav row is hidden by one stylesheet rule. The rule does not apply when that row contains the video.
- The reload ceiling (2 player reloads in any 60 seconds) and the false-alarm hold are unchanged.
- Debug stays on by default (temporary).

## 0.1.21 (beta)

- Fixes a reload loop on high-resolution (1440p60 source) channels where the player kept going black every few seconds during a midroll. After a swap, the new master was checked on the first rung only. That rung could look clean while the rung the player was on still had the ad, so the swap was undone and redone over and over. The check now follows the rung the ad was seen on.
- A swap that is undone within 15 seconds is treated as a false alarm. The ad then plays on main for 60 seconds, doubling on repeats up to 240 seconds, instead of swapping again. This applies to both ways of leaving the backup.
- Hard ceiling: the player is reloaded at most twice in any rolling 60 seconds, whatever the cause. The ceiling lives in the page's single reload path, so every guard shares it. A reload to leave the backup that the ceiling holds back goes out first once there is room. If the page refuses a reload that a player worker allowed, the worker is told and retries once there is room, so the player is never left on a backup.
- Debug log shows why an ad was detected (`ad-seen`), when the hold applies (`hold`) and when the ceiling blocks a swap (`reload-ceiling`).
- Debug stays on by default (temporary).

## 0.1.20 (beta)

- Midrolls that start after a normal page load are swapped to the backup stream. A clean probe no longer drops the channel session, and a master response that already serves the main stream no longer arms the moving-off guard.
- Backup first: when the adopted backup's playlist is dirty or missing, the next clean backup type is tried before real ads pass through.
- At most two player reloads per break: enter and leave. A backup that gets its own ad plays it through instead of hopping to another type.
- Twitch "maf" ad breaks (one `twitch-maf-ad` DATERANGE on playlists whose segments stay live) lose only that line. Segments and numbering are untouched, and they never start a backup swap or a reload. Debug mode logs "maf-ad tag removed".
- The moving-off guard expires after 10 seconds when no master fetch clears it.
- A stitched ad range that starts just past the newest segment counts as an ad break.
- `stripAds` drops ad slots that live video follows, never lists a live segment twice, and keeps segment numbers steady across refreshes. A break at the live edge passes through until it ends.
- Stream display ad wrappers are hidden unless they hold the video.
- Debug on by default (temporary): a fresh install records the in-memory debug log with no user action. Token redaction and local-only copies are unchanged, and OFF in the popup still turns it off for that tab. The version stays 0.1.20.
- The debug popup moved into `src/`. Copy reads the top frame, and longer token and session query names are redacted.

Earlier versions: see the [releases page](https://github.com/gecko-of-shadow/twitch-adblock/releases) and the git tags.
