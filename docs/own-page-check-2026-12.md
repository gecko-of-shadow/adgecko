# Pages that lose their own files, 2026-12-23

Which pages break because a list blocks the address of the page itself, what was done about it, and what is still open. Checked with 0.3.32 in a Chromium test browser: not signed in, no window, a new profile for each run. UNVERIFIED in an everyday Chrome or Firefox, and behind a sign-in.

## 1. What goes wrong

Two of the lists (HaGeZi Pro mini, Peter Lowe) are made for DNS blockers and name whole hosts. A site's own domain is blocked only inside other sites since 0.3.17. A **subdomain** entry stays a block everywhere, also on the subdomain's own page. A tracker lives on such a host as a rule, but some are pages that people open: sign-in pages and dashboards. The page opens and then has no scripts, styles or pictures.

## 2. How the pages were found

1. The top million origins of the Chrome UX Report were checked against the rules: would the page lose its own script, picture or request? 175 origins (32 in the top 100,000) are pages on a subdomain that only a DNS-style list names. Some of them are ad or junk hosts, so this is not a count of broken sites.
2. 45 of these pages and 30 big sites were opened side by side in a clean browser and with Adgecko and its refreshed lists. Blocked requests, text, form fields and a picture of the page were compared.

## 3. Result: 13 broken pages

| Page | Without its own files | With an exception for itself |
|---|---|---|
| `app.optimizely.com`, `analytics.ringcentral.com`, `partners.agoda.com` | Blank | Same as the clean browser |
| `app.erpflex.com.br` | Sign-in form missing | Same as the clean browser |
| `app.clientify.com` | Logo, styling and the Google button missing | Same as the clean browser |
| `ads.apple.com`, `ads.microsoft.com`, `admob.google.com`, `metrika.yandex.ru`, `analytics.naver.com`, `member.insight.rakuten.co.jp`, `blog.with2.net` | Layout or pictures missing | Same as the clean browser |
| `app.dub.co` | Sign-in form missing | Not needed: the list has dropped it. Only the outdated packed copy blocked it (section 5) |

The 30 big sites had no proven break. The separate tracker hosts of these pages (for example `logx.optimizely.com`, `mc.yandex.ru`, `rat.rakuten.co.jp`) stayed blocked with the exceptions in place.

## 4. The fix: exceptions that arrive without a release

- `filters/adgecko-exceptions.txt`, downloaded like Adgecko's own list, about every three hours. The rules for a line are in [`filters/README.md`](../filters/README.md).
- A line lifts the block of one host on the pages of the site that owns it, and nowhere else. The rule has the priority of the list rules, so malware blocks, the stream-site rules, `$important` list rules and the user's own choices still win.
- What it lets through: a tracker that is served from that same host, while you are on that site.
- One wrong line rejects the whole file, and the last good copy stays.
- Checked in the built extension on 2026-12-23, in a test browser: all 12 pages load all their own files. `app.optimizely.com`, `ads.apple.com` and `app.erpflex.com.br` were also tried from another site and stay blocked there. The file itself was handed to the browser from this branch, because it is not on `main` yet.

## 5. Outdated blocks

The packed copy of the lists stayed on next to the downloaded lists. When the lists dropped a host, the packed copy went on blocking it until the next release.

- Measured with the lists of 2026-12-23 against the pack of 2026-12-08: 4.5% of the packed hosts are no longer named as they were. 2,972 of them were blocked everywhere. Only 20 belong to sites in the top 10,000. `app.dub.co` is one.
- Fixed after 0.3.33: once newer copies of all public lists are in, the packed domain rules are switched off, one by one. The packed URL rules and the malware rules stay on. Anything unclear keeps them on: a list that never arrived, a copy older than the package, or more than 15% of the packed hosts gone at once.
- Seen in the test browser with the built extension: 2,778 packed rules off, the sign-in form of `app.dub.co` is back, and the four ad and tracker hosts and the packed URL rule that were tried stay blocked. After a browser restart the browser had switched all packed rules on again; the extension switches them off within 6 seconds. UNVERIFIED in Firefox: there only a model of the browser was used.
- `test/outdated-packed-blocks.test.js`. With the real lists, `app.dub.co`, `links.lootlabs.gg` and `rybbit.screener.in` are free after the refresh.
- Limit: the package does not say which list a packed host came from. So while one public list has **never** arrived on an install, all packed rules stay on, not only the ones of that list. A list that fails later is no problem: its own last copy is used.
- The list server of AdGuard Base answers a browser without a window with "403". That explains the failures in the test runs here; it says nothing about an everyday browser. Plain connections to it also timed out several times that day.

**First try in an everyday Chrome (2026-12-23): `app.dub.co` was still broken.** The rule above is right, but the lists did not arrive reliably. Each cause was reproduced in the test browser with the build of that day:

| What happens | Before | Now |
|---|---|---|
| One list server takes the connection and never answers | Chrome ended the extension's worker during the wait. No list was stored: "Packed lists" after 97 s, and nothing started the download again | The server is given up after 15 s and the next address is asked. AdGuard Base has a second address, AdGuard's own repository on GitHub. Old blocks off after 26 s |
| One list server refuses (403) | Old blocks stay on, next try 12 hours later | Second address. If a list still has no copy, it is asked for again after about 30 minutes, then every 3 hours |
| The extension is reloaded during its first download | The download did not start again until an alarm | It starts again at once, three times at most. Old blocks off within 10 s |

- Which one of them happened in the everyday Chrome is not known: its stored state was not read. The page was also opened within about two minutes of loading the extension; a normal first download took 11 s in the test browser.
- The settings page now shows it: "Outdated blocks: off." or "Outdated blocks: still on."
- `test/outdated-packed-blocks.test.js`, the tests that start with "lists arrive".

## 6. Open

- `api`, `cdn` and other working parts of big sites that a DNS-style list names: 76 of them belong to sites in the top 10,000. None was seen to break its site.
- No result: `hbomax.com`, `hulu.com`, `v.qq.com` and four more did not load in the test browser.
- Own files blocked, but no visible damage: `ads.spotify.com`, `www.bestbuy.com`. Not judged: `console.bce.baidu.com`, `pay.wiapy.com`, `checkout.perfectpay.com.br`, `ee.kobotoolbox.org`, `app.pendo.io`.
- 41 exceptions that the public lists added after the pack of 2026-12-08 have a path or options. Those are packed only, so they wait for the next pack.
