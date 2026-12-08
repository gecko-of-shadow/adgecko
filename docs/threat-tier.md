# Threat tier

[← Back to the README](../README.md)

The threat tier blocks hosts that public malware lists name as known-bad. It blocks them on every page, also on Twitch, YouTube and Kick pages. The servers and player hosts of those sites can never be blocked.

UNVERIFIED: the behaviour in Chrome. The tests use a model of the documented rule precedence, not Chrome's code.

## Where the hosts come from

- **Packed:** the static ruleset `threat` (`src/rules/threat-network.json`, enabled by default). `scripts/build-threat-rules.mjs` builds it from the threat lists that `scripts/pack-filter-lists.py` downloads. The packer runs the builder at the end of each run.
- **Refreshed:** the list refresh builds the same set again as dynamic rules (ids 600000 to 609999) from the refreshed lists.
- **Signed feed:** see [feed-setup.md](feed-setup.md). It is dormant until a key and a feed host are configured.

The current pack (`src/rules/threat-meta.json`, packed 2026-12-08 20:45 UTC) has 26,062 hosts in 326 rules.

Lists used (role `malware_threat`): URLhaus (curbengh's urlhaus-filter), uBlock Origin badware, Dandelion Sprout's Anti-Malware List, and since 0.3.21 HaGeZi Fake (scam shops, fake streaming sites, subscription traps; owner decision 47). HaGeZi Fake feeds only this tier (`threatOnly` in `src/general/update.js`, `threat_only` in the packer): its hosts are not in the ordinary list rules too. From each list, only whole-domain filters and `$doc` (navigation) filters count as "this host is bad". Filters with a party or type limit stay in the ordinary list tier with their own scope.

Owner decisions about the sources:

- **One Curben list, URLhaus data, no OpenPhish (#18b, 2026-11-02).** `urlhaus_hosts` is curbengh's urlhaus-filter: abuse.ch URLhaus malware hosts (data CC0 1.0; the repository is CC0 1.0 and MIT). It is the only list from Curben's malware-filter project, and it comes only from `https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt`. It adds malware hosts that the other lists do not have (546 of 548 on 2026-11-02), and direct abuse.ch exports need an Auth-Key. `scripts/lib/curben_check.py` enforces the rule: the release gate and `test/no-openphish.test.js` fail on any other Curben list or mirror, Curben's phishing list, or any OpenPhish source.
- **The OpenPhish section of uBO badware is dropped (2026-11-04).** The packer and the list refresh skip the section of `badware.txt` that has the heading `! openphish`.
- **Smaller phishing coverage (#13, 2026-11-02).** Curben's phishing-filter is not used, because it comes from OpenPhish. Phishing pages are blocked only when uBO badware, the Dandelion Sprout list or the EasyList-family lists name them. Chrome Safe Browsing stays the main protection against phishing pages. The repository ships HaGeZi **Pro mini** (an ads and trackers list) and, since 0.3.21, HaGeZi **Fake** (scam shops; owner decision 47, 2026-12-08), not the HaGeZi threat intelligence lists (TIF), which aggregate many feeds.

## Rule shape and priority

| Rule | Priority | Notes |
| --- | --- | --- |
| Public list blocks | 1 | The ordinary ads and trackers tier |
| **Allow this site** | 10,000 | Does **not** let threat hosts through |
| YouTube and Kick frame `allowAllRequests`, Twitch and player-CDN allows | 2,000,000 | Stream pages keep playing |
| YouTube doubleclick block | 2,000,001 | |
| **Threat blocks** | **2,000,010** | `main_frame, sub_frame, script, xmlhttprequest, ping, media, websocket, other`; 80 hosts for each rule; no initiator condition |
| **Allow this domain** | **2,000,020** | Every resource type, also `main_frame`; storage key `threatAllowDomains` |
| List-download allow | 3,000,000 | The extension's own downloads |

- 2,000,010 is above the stream-site allows. Thus a threat host is also blocked inside YouTube and Kick frames and embeds.
- Stylesheets, fonts and images from a threat host are left to the ordinary lists.
- **Allow this domain** uses `requestDomains`, which also matches subdomains: `example.test` also allows `www.example.test`. It can only allow more.

## Protected hosts

`src/threat/protected-hosts.js` is the one list. The feed validator and the tests use it too. A threat host is rejected when:

- It is equal to or below a protected host, or a parent of one (`google.com` would match `www.google.com`).
- It has one label, or it has two labels and looks like a public suffix (`co.uk`).
- It is an IPv4 address in a private, loopback, link-local, shared (CGNAT) or multicast range.
- The public-suffix data refuses it (see below).

`googleapis.com` and `storage.googleapis.com` are protected only as themselves and their parents. Thus a bucket host such as `<bucket>.storage.googleapis.com` can be blocked, but `fonts.googleapis.com` and `youtubei.googleapis.com` cannot. `gstatic.com` is also a single-service platform (see below), thus each host below it is protected.

**Public suffixes and shared platforms (security review M-3).** `src/threat/psl.js` is generated by `scripts/build-psl-subset.mjs` from a copy of the Public Suffix List that you download (MPL-2.0; now the list of 2026-12-01). Only the service worker and the settings page load it (about 8,750 names, 118 KB). A threat host is rejected when it is:

- A public suffix or a parent of one. Unicode (IDN) suffixes are stored as punycode.
- A shared-hosting, cloud, CDN or big-platform parent from the hand-kept list (`github.io`, `pages.dev`, `amazonaws.com`, `blogspot.com`, `cloudfront.net`, `docs.google.com` and more), or a parent of one. A customer's own host (`evil.github.io`, `d123.cloudfront.net`) can still be blocked.
- A host below a single-service platform (`SERVICE_PLATFORMS`, 33 names: `facebook.com`, `live.com`, `jsdelivr.net` and more). There, the subdomains are the service itself (`www.facebook.com`, `login.live.com`, `cdn.jsdelivr.net`).
- An exact shared service host (`SERVICE_HOSTS`, 12 names: for example `raw.githubusercontent.com`, `js.stripe.com`, `www.recaptcha.net`) or a parent of one. Hosts below them can still be blocked.
- A cloud region name below a private wildcard rule (`REGIONAL_WILDCARD_BASES`: for example `us-west-1.compute.amazonaws.com`). One machine name below a region can still be blocked.

The same check guards the signed feed and the **Allow this domain** box (it refuses `github.io` but accepts `me.github.io`). Without the data file, nothing is accepted. The pack of 2026-11-14 rejected five hosts as public suffixes (`3utilities.com`, `ru.com`, `fastvps-server.com`, `webhop.me`, `cprapid.com`).

**Limit for each refresh.** One list refresh can add 2,500 new threat hosts maximum, and 20 % of the previous set maximum. A larger change keeps the previous rules and shows the reason. The same change (within 10 %) on the next refresh is accepted.

**The ordinary list tier** (priority 1) has related rules:

- It skips ICANN public suffixes (`co.uk`) and non-public IPv4 addresses (security review L-3), at refresh time and in the packer. Private suffixes and shared-platform parents stay up to the lists there.
- It blocks the opening of a page (`main_frame`) only for an explicit `$doc` / `$document` list entry or a plain `$all` entry. A filter with only negated types (`$~script`) never blocks the opening of its host.
- Stream and player hosts, and a small list of affiliate redirectors that people click on purpose (`NAV_EXEMPT` in `src/general/filter-options.js`), never get a navigation block from this tier.
- **Allow this site** in the popup lifts a navigation block for links from that site. **Allow this domain** on the settings page lifts it everywhere, also for a typed address.

## Switches

- The switch is **Block known malware hosts** on the settings page (feature `threatTier`). The master switch also turns the tier off. It is not a per-site switch.
- The lists switch, **Allow this site** and a failed list refresh do not remove threat rules.

## Tests

`test/threat-tier.test.js` runs a small DNR matcher (`test/fixtures/dnr-matcher.js`) over the shipped rule files and the dynamic rules that the worker creates. It checks blocking on ordinary pages, in YouTube and Kick frames, in embeds, on allowed pages and for navigations; the override; that protected hosts and the stream hosts in `test/fixtures/stream-hosts.txt` are never blocked; and the rule limits. `test/psl.test.js` and the two `test/nightly-threat-4-*` and `nightly-threat-5-*` files check the public-suffix and platform rules.
