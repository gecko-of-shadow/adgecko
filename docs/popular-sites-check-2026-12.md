# False-positive check on popular sites, 2026-12-08

What the rules of 0.3.17 block on popular sites, and which of those blocks break the site. Two checks, both on 2026-12-08, against the static rulesets on `main` at 0.3.17 (`general`, `ubo-youtube`, `threat`: 19,267 rules).

## 1. Host check: the 10,000 most visited sites

- List: the Chrome UX Report top list (the origins that Chrome users open most, in rank buckets), from the `zakird/crux-top-lists` mirror, bucket "top 10,000" (10,000 origins).
- For each origin, `test/fixtures/dnr-matcher.js` decided six requests: the page opened by a typed address and by a link, its own script, request and image from its own page, and its script from another site.
- 115 origins had a block. 64 of them only as a third party (their files inside other sites), which is what the lists mean. Most of the others are the ad and pop-under hosts themselves: they are in the top list because pop-unders open them.
- Two real false positives: `adsense.google.com` (the AdSense publisher dashboard) and `ads.tiktok.com` (TikTok Ads Manager). HaGeZi Pro mini blocks both hosts whole, so the dashboards lose their own files. Fixed in 0.3.20 (section 3).
- The threat tier blocked 6 origins of the list, each a page of a malware list on purpose (for example a fake software download site).

## 2. Page loads: 181 popular sites

- Sites: 181 home pages picked by hand from the top list: shops, news in English, German, French, Spanish and Italian, sport, streaming, social, developer sites, office and cloud tools, banks and payment, travel, jobs, health and government, search, games and technology news.
- How: a visible Chrome (not signed in, no extension) on the owner's PC, started by the Playwright plugin. Each home page was opened, scrolled once and left for about 6 s, and every request was recorded with its type and the frame that made it. Nothing was blocked during the load, so the record also has the requests that only ads make. Then the matcher decided each request against the rules.
- 83,280 requests; 43,250 would be blocked, nearly all of them ad, ad-auction and tracking requests. 570 blocked requests went to a host of the page's own site.
- Those 570 were read one by one. Nearly all are the site's own analytics and ad servers (`smetrics.`, `sgtm.`, tag managers, `/b/ss/` beacons, prebid, consent tools). Most come from EasyPrivacy, EasyList or the uBlock Origin lists, so uBlock Origin with its default lists blocks them too.
- One real false positive: `bleacherreport.com`. HaGeZi Pro mini blocks `prd.api.bleacherreport.com` whole, and that host serves the site's own API: the signed-in state, consent, feature flags and the video playback information. Fixed in 0.3.20 (section 3).
- Bank sites: the device-fingerprint scripts of Citi, Discover, Capital One and Home Depot are blocked, by EasyPrivacy and Peter Lowe's list as in uBlock Origin. A sign-in was not tested (no accounts). UNVERIFIED whether a sign-in needs them.
- 12 sites showed a bot wall or a short page to the test browser (for example amazon.com with 7 requests). Their result says nothing about the rules.

## 3. The fix: this project's own exceptions list

- `scripts/adgecko-exceptions.txt`, read at pack time as the source `adgecko_exceptions` of `scripts/url-rule-sources.json` (only its `@@` lines). Each exception lifts the block of one host on the pages of the site that owns the host, and names the site, what broke and the check that found it.
- In 0.3.20: `prd.api.bleacherreport.com` on `bleacherreport.com`, `adsense.google.com` on itself, `ads.tiktok.com` on itself. Each host stays blocked on every other site.
- `test/own-exceptions.test.js` keeps the list narrow: exceptions only, each scoped to its own site, shipped as an allow rule at the priority of the list rules (so **Allow this site**, the master switch and the threat tier are unchanged), and the host still blocked from another site.

## 4. Open

- HaGeZi Pro mini blocks 73,817 entries that no adblock-format list blocks whole. 4,390 of them are subdomains of a site in the top 10,000 (by registrable domain). This check found one broken site among 181. A wider rule (for example a third-party scope for all of these) would also let the sites' own trackers through; it is an owner decision and was not made.
- Not checked: pages after the home page, sign-in, checkout and video playback.

## 5. How to run the page-load check again

In `browser_run_code_unsafe` of the Playwright plugin on the owner's PC. The test browser there is shared with other work: start an own Chrome and close only that one.

1. Fetch `test/fixtures/dnr-matcher.js` and the three rule files of `src/rules/` from `raw.githubusercontent.com` (`page.request.get`), turn the matcher's `export function` into plain functions and build it with `new Function(text + "; return { evaluate };")`. Cache each rule's `RegExp` (`rule._re ||= urlFilterToRegExp(...)`), or a news site takes minutes.
2. Index the rules by each `requestDomains` entry; the rules without it are tried for every request.
3. Keep the state on `page.context().browser().browserType()` (it survives between calls), start Chrome with `browserType.launch({ channel: "chrome", headless: false })` (a headless Chrome gets bot walls on several shops), and for each site: a new context, a `request` listener that records URL, type (`document` of the main frame = `main_frame`, other frames `sub_frame`; `xhr` and `fetch` = `xmlhttprequest`), the host of the frame that made it and the frame chain; `goto` with `waitUntil: "load"`, one scroll, about 6 s; close the context.
4. Decide each request with `evaluate(candidates, { url, type, initiator, frames })` and keep the blocked ones. Read the blocks of the site's own registrable domain by hand: most are analytics; a break is a request the page needs (an API, its own scripts, sign-in).
5. Close the own Chrome at the end. 181 sites took about 85 minutes.
