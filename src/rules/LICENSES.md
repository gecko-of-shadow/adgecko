# Third-party filter list licenses

This directory ships **trimmed / converted** copies of public filter lists
for Chrome MV3 `declarativeNetRequest`. Full upstream lists are not reproduced.

Packed at: `2026-12-08T20:45:07Z` (UTC).

## Required credit

> Filter lists derived from **The EasyList authors** (EasyList / EasyPrivacy).

Additional credits: **Peter Lowe** (ad/tracking server list);
**abuse.ch URLhaus** data via **urlhaus-filter** / malware-filter packaging.

## The one Curben list (owner decision #18b)

`urlhaus_hosts` is curbengh's urlhaus-filter (malware-filter project):
URLhaus malware-host data from abuse.ch (CC0 1.0); the urlhaus-filter
repository is CC0 1.0 and MIT. It is the only list from that project that
Adgecko uses, fetched only from
`https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt`.
No phishing-feed data: the project's phishing list stays dropped (owner
decisions #13 and #18b). `scripts/lib/curben_check.py` enforces this in the
release gate and the tests.

## Sources

### peter_lowe

- URL: `https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext`
- Role: `ads_trackers`
- SHA-256 of downloaded bytes: `cc4ea07436574b5760713ba314c81f09f3857fc9f912b8e9ddf7e79b934e4fce`
- License / terms: Peter Lowe's list - free for personal/non-commercial use; credit required. See https://pgl.yoyo.org/as/ (check page for current terms).

### urlhaus_hosts

- URL: `https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `7dc221ba6a0d522e722f6eeb65dc9fca1bd914bab10630ccb20a2f3af7314d7a`
- License / terms: urlhaus-filter by curbengh (malware-filter project) - repository CC0 1.0 and MIT License; URLhaus data by abuse.ch - CC0 1.0 (not endorsed by abuse.ch). The one Curben list we use (owner decision #18b): URLhaus malware data only. https://gitlab.com/malware-filter/urlhaus-filter

### easylist

- URL: `https://easylist.to/easylist/easylist.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `e5eda87ce37c63cb1e97e898d59bfe22d6adb1bd0ce79d7f6b4629dea9310e11`
- License / terms: EasyList - dual-licensed GNU GPL-3.0-or-later OR CC BY-SA 3.0-or-later. Credit: "The EasyList authors". https://easylist.to/pages/licence.html

### easyprivacy

- URL: `https://easylist.to/easylist/easyprivacy.txt`
- Role: `privacy`
- SHA-256 of downloaded bytes: `54fa20a2e55dc8c0fcb4fc5ae03687a50dbec7803222aa82c6c390e1694ddd04`
- License / terms: EasyPrivacy - same EasyList dual license (GPL-3.0-or-later OR CC BY-SA 3.0-or-later). Credit: "The EasyList authors".

### hagezi_pro_mini

- URL: `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.mini.txt`
- Role: `ads_trackers`
- SHA-256 of downloaded bytes: `97e3cb01717e3116273b67c113469369a287c8526a0f1fb1f76c5b96937b8a25`
- License / terms: HaGeZi DNS Blocklists (Pro mini) - GPL-3.0 (repository LICENSE, checked 2026-11-02). Credit: HaGeZi. https://github.com/hagezi/dns-blocklists

### ublock_badware

- URL: `https://ublockorigin.github.io/uAssets/filters/badware.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `f3e5949dd433e51b42ec27df53a1836e6498d092a12cfa9fcd3a534d87bc4975`
- License / terms: uBlock Origin badware filters (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-11-02). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### dandelion_antimalware

- URL: `https://raw.githubusercontent.com/DandelionSprout/adfilt/master/Dandelion%20Sprout%27s%20Anti-Malware%20List.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `58791b18e547d4e5bb52577d44800bc4093c8cfce010f0ea9a7497d04735e489`
- License / terms: Dandelion Sprout's Anti-Malware List - Dandelicence v1.4 (use and redistribution with or without changes and with or without commercial purpose; keep the licence text or a link to it; checked 2026-11-02): https://github.com/DandelionSprout/adfilt/blob/master/LICENSE.md. Credit: Dandelion Sprout.

### hagezi_fake

- URL: `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/fake.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `2a904f918a879003566b9b4fae785788d318a34028b253a9fe7f6032c23f9112`
- License / terms: HaGeZi DNS Blocklists (Fake) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: HaGeZi. https://github.com/hagezi/dns-blocklists

### adguard_base

- URL: `https://filters.adtidy.org/extension/ublock/filters/2_without_easylist.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `0d60288657ea37a66193d1c9fc3099fb2e60dd1a11f726a29eb0770a8fdd7f4e`
- License / terms: AdGuard Base filter (EasyList already removed) - GPL-3.0 (AdguardFilters repository LICENSE, checked 2026-11-02). Credit: AdGuard. https://github.com/AdguardTeam/AdguardFilters

## Sources read for URL rules only

These lists are downloaded when the rules are packed. The extension does not download them.
Only their network filters are used, as URL rules in `general-network.json`.

### ublock_filters

- URL: `https://ublockorigin.github.io/uAssets/filters/filters.min.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `897de8bf4ba11fe9923274d5898f582733e8a949db203f43c77fe5f6dc4e3243`
- License / terms: uBlock filters (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### ublock_unbreak

- URL: `https://ublockorigin.github.io/uAssets/filters/unbreak.min.txt`
- Role: `unbreak`
- SHA-256 of downloaded bytes: `2070a40bc8f0e0edd44d206e5915bf84541ac830c7a373a311845df48f9e5a1a`
- License / terms: uBlock filters - Unbreak (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### ublock_quick_fixes

- URL: `https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `a68e58759192a7369249a3e60996e36b3802f1d305d610f81cb68c332056ae65`
- License / terms: uBlock filters - Quick fixes (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### easylist_notifications

- URL: `https://ublockorigin.github.io/uAssets/thirdparties/easylist-notifications.txt`
- Role: `annoyances`
- SHA-256 of downloaded bytes: `756ab0e3fd884d16c5c36b1a813531e756e1c3eb2d2d1016ac9552dee4acaea2`
- License / terms: EasyList - Notifications (Fanboy's Notifications Blocking List) - same EasyList dual license (GPL-3.0-or-later OR CC BY-SA 3.0-or-later). Credit: "The EasyList authors". https://easylist.to/pages/licence.html

## How we use them

- Network blocking in `general-network.json` (domain -> DNR `requestDomains`), from all lists.
- URL rules in `general-network.json` (a filter with a URL pattern, or a list exception with a
  path or options -> DNR `urlFilter`), from the lists in `scripts/url-rule-sources.json`
  (built by `scripts/pack-url-rules.mjs`).
- The malware and threat lists also go into the `threat` ruleset in `threat-network.json`
  (built by `scripts/build-threat-rules.mjs`).
- At run time the extension downloads new copies of the lists and puts them in dynamic
  DNR rules. See `docs/permissions-and-privacy.md`.
- Hide rules (`##`) from easylist, easyprivacy in `cosmetic-rules.json` (built by `scripts/pack-cosmetic.mjs`).
- Twitch / YouTube / Kick (and related player hosts) are stripped from block targets here;
  the DNR agent still must add higher-priority allow rules for those sites.

## License choice for EasyList material

Redistributed under **GPL-3.0-or-later** (EasyList dual-license option),
with attribution to The EasyList authors. Modified (trimmed/converted) work.
The rules mix EasyList material with GPL-3.0 lists, and the project code is GPL-3.0.
