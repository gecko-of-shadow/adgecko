# Blocking audit, December 2026

Round 1: measure and plan. Measured on 2026-12-23 with Adgecko 0.3.32. No blocking behaviour was changed.
Marks: **measured** (a number from a run), **inferred** (follows from the code or a document), **guess**.
Everything ran in a clean, headless Chrome for Testing 159 with throwaway profiles, and in Firefox 162 with the project's own test pages. Behaviour in the owner's own Chrome and Firefox: UNVERIFIED.

## 1. The layers

| Layer | What it does | Data and freshness | Cannot do |
|---|---|---|---|
| Whole-host rules (`src/rules/general-network.json`, dynamic rules) | Block requests to ad, tracker and malware hosts | Packed 2026-12-08, 10 lists. Refreshed in the browser: a check every 3 h, each list after its own `Expires` (12 h at least, 7 days at most) | Never blocks opening a page, except about 1,100 ad landing hosts. A host that a list drops stays blocked by the pack until the next release |
| Address rules (same file, 16,297 rules) | Block by path, such as `/adframe.` | **Only with a release.** EasyPrivacy's address blocks are left out on purpose | No regular expressions, stand-in files, header or parameter rules |
| Own list (`filters/adgecko.txt`) | Emergency host blocks | Live, about every 3 h | Only whole hosts, no exceptions |
| Malware tier (`threat-network.json`, 26,062 hosts) | Blocks pages, frames and scripts of known malware, fake shops and scam hosts. Beats every ad-list exception | URLhaus, uBO badware, Dandelion, HaGeZi Fake. Live, held back when too many hosts change at once | No phishing lists (owner decisions 13 and 18b) |
| Signed feed (`src/feed/`) | Would add signed threat hosts | Off: no address, no keys | - |
| Hide rules (`src/cosmetic.js`) | Hide ad boxes that stay | EasyList and EasyPrivacy, live | No AdGuard or uBO hide rules, no procedural rules, no page scripts ("scriptlets") outside YouTube |
| Ad-blocker walls (last part of `src/cosmetic.js`) | Removes "turn off your ad blocker" layers over a page | Word patterns, release only | A wall that replaces the page |
| Pop-up guard (`src/guards/popups.js`) | Stops `window.open` without a click, after a click on plain content, and a second window in one click | Code, release only | Links, forms and redirects made by a script |
| Clipboard guard (`src/guards/clipboard.js`) | Stops pages that put a dangerous command into the clipboard | Code, release only | Text that the person selects and copies |

**Who wins:** user's "Allow this domain" > malware tier > YouTube rules > stream sites > "Allow this site" > `$important` blocks > list exceptions > list blocks.

**Firefox differs:** its own matcher on `webRequest` with the same rules; it closes pop-up tabs (`firefox/src/popups.js`); it has optional script control; it needs access to all sites.

## 2. Results

### Ads and trackers (measured)
144 pages of 76 fixed sites, chosen before any result: news, Canadian, non-English, shops, recipes, forums, downloads, video, tools, technology and 5 control sites. Four pages were left out because they were empty without a blocker too.

| | No blocker | Adgecko 0.3.32 | uBO Lite | Trial: all EasyPrivacy rules |
|---|---|---|---|---|
| Requests that uBO's full lists would stop and that went out | 40,958 | 720 | 42 | 127 |
| Pages with at least one | 144 | 98 | 21 | 42 |
| Visible ad boxes with a picture, video or frame | 332 | 16 | 21 | not counted |
| Data loaded | 1,118 MB | 604 MB | 574 MB | 578 MB |

- Web sockets are not counted: DevTools does not say that an extension blocked them.
- Reddit showed a bot check in three of the runs, so it proves nothing.
- One recording replayed through each rule engine: Adgecko misses 8.8 % of the 26,949 requests, with refreshed lists 8.6 %, uBO Lite 0.9 %, the trial 4.5 %. So fresher lists alone change almost nothing.

### Pop-ups and redirects (measured, own pages on reserved names)

| Trick | Chrome alone | uBO Lite | Adgecko in Chrome | Adgecko in Firefox |
|---|---|---|---|---|
| Window with no click (three timings) | stopped | stopped | stopped | stopped |
| Click on plain text, `window.open`, at once or after 1 s | opens | opens | **stopped** | stopped |
| Click on plain text, made link | opens | opens | opens | closed |
| Click on plain text, form | opens | opens | opens | closed |
| Invisible link over the page | opens | opens | opens | not tested |
| Second window with a real link | opens | opens | opens | stopped for a button |
| Button that opens an ad window | opens | opens | opens | closed when the lists block that host whole |
| Tab-under | opens | opens | opens | not tested |
| Redirect with no click | opens | opens | opens | not tested |
| Two wanted windows | open | open | open | open |

Firefox: 45 of 45 checks of `scripts/firefox-smoke.mjs --popups` passed.

### Malware, scams and phishing (measured, lists compared as text)

| Public list | Hosts | Covered by the malware tier |
|---|---|---|
| HaGeZi TIF mini, on the list for more than 6 days | 115,488 | 18,628 (16.1 %) |
| HaGeZi TIF mini, added in the last 6 days | 9,700 | 264 (2.7 %) |
| scamblocklist | 922 | 49 (5.3 %) |
| phishing.army | 148,911 | 65 (0.0 %) |
| CERT Polska phishing, younger than 90 days | 64,794 | 12 (0.0 %) |

These lists overlap little with Adgecko's by design. The rows show what is missed, not a fault in the update. abuse.ch's dated data needs an account now, so the age of a URLhaus threat at the first block was not measured.
Delay from the code (inferred): URLhaus and HaGeZi Fake up to about 15 h, Dandelion up to about 30 h, **uBO badware up to about 5.6 days**, always while the browser runs.

### Wrong blocks (measured)

| Page | With Adgecko | With uBO Lite |
|---|---|---|
| bild.de, 2 pages | Only the ad-blocker wall, in 6 of 6 loads | Page opens |
| nationalpost.com, 1 article | About half of the page text is gone, in 3 of 3 loads (probably the comments) | Complete |
| corriere.it, 2 pages | Scrolling locked, in 4 of 4 loads | Not locked |

Tested by allowing one host at a time in the test browser (measured):
- **nationalpost.com:** `1epc8o1tg9zz.com`, blocked by HaGeZi Pro mini. With it allowed the text goes from 6,555 to 15,519 characters. Allowing the comment, tag or ad hosts changes nothing.
- **bild.de:** not `jnt.bild.de`. The page sends the browser to `/adblockwall.html`.
- **corriere.it:** not `piano.io` and not `chartbeat.com`. Not explained. The cookie notice was open; scrolling after an answer was not tested.

For the whitelist session: `1epc8o1tg9zz.com`, and the 103 hosts of section 3.
The Weather Network failed once in the trial with a redirect error of the site and opened in three of three retries.

### Cost

| | Now | Trial: all EasyPrivacy rules | Limit |
|---|---|---|---|
| Static rules in use | 19,410 | 28,024 | 30,000 guaranteed (about 310,000 more were free in the test browser) |
| Dynamic rules | about 3,510 | about 3,510 | 30,000 |
| Package, unpacked | 10,433,070 B | 11,738,751 B | 11,000,000 B, the project's own limit |
| Package, zip | 2.99 MB | 3.24 MB | - |

- The limit in `scripts/release-gate.sh` counts unpacked bytes. A plain repack with today's lists has 10,794,829 B.
- Load time, 10 pages, middle of 3 runs each, added up: 28.8 s without a blocker, 16.5 s with Adgecko, 15.2 s with uBO Lite. The runs vary a lot: Adgecko is faster than no blocker, and the gap to uBO Lite proves nothing.
- Memory, 3 pages open, extension process awake 25 s after the pages (two rounds): 487 MB for the whole browser without a blocker, 559 with uBO Lite, 591 with Adgecko, 720 with the trial. After 100 s the extension process is asleep and Adgecko (510 MB) and the trial (482 MB) are the same within the noise. So the extra memory is a short peak after a start or a list update.

## 3. Causes

| Miss | Why | Mark |
|---|---|---|
| Most of the 720 (at least 562): Google, Facebook, LinkedIn, Pinterest trackers | EasyPrivacy's address rules are not packed | measured |
| About 230 of the replay misses that remain after that | Rule forms the packer drops (`$ping` for all hosts, `from=~site`), and 56 allowed by exceptions that Adgecko packs | measured |
| Address rules get old | They change only with a release | inferred |
| Made links, forms, tab-unders in Chrome | The guard wraps only `window.open` | measured |
| bild.de wall | Probably: uBO's lists switch the wall off with page scripts, which Adgecko does not have. Allowing `jnt.bild.de` did not help | inferred |
| National Post text | HaGeZi Pro mini names a host that the page needs | measured |
| corriere.it scroll lock | Not found | open |
| Hosts that uBO frees stay blocked: 103 of 137 | 0.3.32 was packed before the packer read these lines. After a repack, the live update blocks such a host again (seen with piano.io), because it does not know the freeing lines of uBO's unbreak list | measured |
| New malware hosts late | uBO badware asks for a 5-day interval | inferred |
| Phishing | No phishing list, by owner decision | inferred |

Decision 53 (start the pop-up guard before the settings arrive): in a normal Chrome its own pop-up blocker already stopped every tested case, so it gains nothing there (measured).
Open GitHub issue: only 83 (window freeze), not about blocking.

## 4. Independent check

A second reader recomputed the numbers with own scripts and tried to disprove 13 findings: 5 held, 6 were corrected, 2 were wrong and are out. Corrected: most ad boxes were empty (now only boxes with content count); the static rule total; the National Post text is probably not the article itself; the bild.de cause is only probable. Wrong: "Chrome needs a new permission to close pop-up tabs" and "a new threat arrives within 15 hours from every list".

## 5. Plan, best first

| # | Change | Benefit | Risk | Effort | Reaches users |
|---|---|---|---|---|---|
| 1 | **Stop the live update from blocking hosts that uBO frees again**, then repack with today's lists | Repairs up to 103 wrong blocks | Low | Small | Release |
| 2 | **Pack EasyPrivacy's address rules**, without about 300 that touch cookie notices, bot checks, log-ins or players | Trackers that get out: 720 to about 130 | Medium | Medium | Release |
| 3 | **Chrome: stop made links, forms and tab-unders**, and close the tab when the new page is a listed ad host | The most visible gap | Medium: a wanted window could close | Medium | Release |
| 4 | **Check uBO badware daily** instead of every 5 days | Malware hosts up to 4 days sooner | Very low | Very small | Release |
| 5 | Teach the packer `from=~site` and third-party `$ping` | About 155 more requests in the replay | Low to medium | Medium | Release |
| 6 | Refresh address rules in the browser | New ad paths without a release | Medium | Large | Release, live after that |

For each step: a test that fails first, `scripts/block-bench.mjs` before and after, kept only when it blocks more and breaks nothing new. Undo: revert the one commit and release; step 2 is one entry in `scripts/url-rule-sources.json`.
No step needs a new browser permission, a new outside service or a new list licence.

1. How tested: a unit test with a list that blocks a host and a pack that frees it; then a page load with a full refresh.
2. How tested: the 144 pages, plus the bot-check and cookie-notice pages by hand. Needs the owner's yes for the package limit in the frozen `scripts/release-gate.sh`: 11,000,000 to 12,500,000 unpacked bytes (the zip grows from about 3.0 to 3.2 MB).
   It costs a short memory peak of about 130 MB after a list update, and nothing at rest.
3. How tested: `scripts/block-bench-popups.mjs`, where the two wanted windows must still open. That Chrome can close the tab with no new permission is read in its documentation, not tried.
4. How tested: a unit test on the interval.

**Order with the whitelist session:** both change `src/general/update.js` and the packed rules. The whitelist work is already in progress, so it goes first. Step 1 is about allowing and sits in the same code, so it fits best in that session.

**Not recommended**
- Phishing lists. Coverage is nearly zero, but it is an owner decision, the browser's own protection does this job, and lists that are hours old come late. OpenPhish data stays out.
- HaGeZi TIF: 125,000 hosts and more, wrong blocks not measured.
- scamblocklist (MIT, 922 hosts): small gain, and a new download address.
- More hide rules: Adgecko and uBO Lite are already about equal (16 and 21 boxes with content).
- Page scripts for walls like bild.de: a new class of code in every page, for few sites.
- Starting the pop-up guard before its settings (decision 53): no gain in a normal Chrome.
- Stand-in files and parameter rules: they need access to all sites (open decisions 33 and 52). Regular-expression rules were not measured.

### Results of steps 1 to 5 (2026-12-25)

Built on `feat/blocking-audit`, after 0.3.34. Not released. UNVERIFIED in the owner's own Chrome and Firefox.

| Step | Before | After |
|---|---|---|
| 1. Hosts that uBO frees and a full refresh blocks again (137 in all) | 55 | 1 |
| 1, 2, 5. Recorded requests that uBO blocks and Adgecko misses (26,949, lists of 2026-12-25) | 2,314 (8.6%) | 1,053 (3.9%) |
| 1, 2, 5. Recorded requests that only Adgecko blocks | 898 | 843 |
| 2. Same 144 pages, loaded the same night: requests that uBO would stop | 684 on 99 pages | 129 on 43 pages |
| 2. Visible ad boxes on them | 110 | 111 |
| 3. Pop-up tricks that open (15; the audit had 13) | 9 | 1 (redirect without a click) |
| 3. Wanted windows that open (11) | 11 | 11 |
| 4. Longest wait for uBO's scam list | 5 days | 1 day |
| Package, unpacked | 10.5 MB | 11.8 MB (limit now 12.5 MB) |

- About 500 rules of EasyPrivacy stay out, not 300: one bot-check file on each of about 130 shops, and reddit and Ketch files that pages need, came on top.
- No cookie notice, bot check or log-in script was newly blocked on the 144 pages. Five sites were looked at by eye: the notices of Walmart and Spiegel and the log-in of AliExpress show.
- The page count of step 2 was made before the last fixes of step 3, which do not change what is blocked.
- Still open: an ad window beside an ordinary link in the same tab, a real button that opens an ad host on no list, and `noopener` windows.

## 6. Not measured
Log-ins, shopping carts and cookie choices; real pop-up sites; page loads in Firefox; the owner's own browsers; the age of single URLhaus threats; the exact number for step 2 without the 300 rules.

## 7. Repeat it
`scripts/block-bench.mjs` (page loads and replay), `scripts/block-bench-popups.mjs` (pop-up tricks), `scripts/block-bench-sites.json` (the fixed sites), `scripts/lib/bench-guard.mjs` (one browser, 3 tabs, 4 GB free). The raw recordings hold full addresses and stay outside the repository.
