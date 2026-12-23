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
| `app.dub.co` | Sign-in form missing | Not needed: the list has dropped it. Only the outdated packed copy still blocks it (section 5) |

The 30 big sites had no proven break. The separate tracker hosts of these pages (for example `logx.optimizely.com`, `mc.yandex.ru`, `rat.rakuten.co.jp`) stayed blocked with the exceptions in place.

## 4. The fix: exceptions that arrive without a release

- `filters/adgecko-exceptions.txt`, downloaded like Adgecko's own list, about every three hours. The rules for a line are in [`filters/README.md`](../filters/README.md).
- A line lifts the block of one host on the pages of the site that owns it, and nowhere else. The rule has the priority of the list rules, so malware blocks, the stream-site rules, `$important` list rules and the user's own choices still win.
- What it lets through: a tracker that is served from that same host, while you are on that site.
- One wrong line rejects the whole file, and the last good copy stays.

## 5. Open

- `api`, `cdn` and other working parts of big sites that a DNS-style list names: 76 of them belong to sites in the top 10,000. None was seen to break its site.
- No result: `hbomax.com`, `hulu.com`, `v.qq.com` and four more did not load in the test browser.
- Own files blocked, but no visible damage: `ads.spotify.com`, `www.bestbuy.com`. Not judged: `console.bce.baidu.com`, `pay.wiapy.com`, `checkout.perfectpay.com.br`, `ee.kobotoolbox.org`, `app.pendo.io`.
- 41 exceptions that the public lists added after the pack of 2026-12-08 have a path or options. Those are packed only, so they wait for the next pack.
