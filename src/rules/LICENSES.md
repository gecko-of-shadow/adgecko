# Third-party filter list licenses

This directory ships **trimmed / converted** copies of public filter lists
for Chrome MV3 `declarativeNetRequest`. Full upstream lists are not reproduced.

Packed at: `2026-12-25T06:43:54Z` (UTC).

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
- SHA-256 of downloaded bytes: `95b7ff14410c964fda51dfe5fbed1b39bceb91bc975be4215e8805fb6db7879e`
- License / terms: Peter Lowe's list - free for personal/non-commercial use; credit required. See https://pgl.yoyo.org/as/ (check page for current terms).

### urlhaus_hosts

- URL: `https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-hosts-online.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `c5bba2ac331df249594a6a75f994d4e1a73bb756b54e01b39369e6e56d2b6499`
- License / terms: urlhaus-filter by curbengh (malware-filter project) - repository CC0 1.0 and MIT License; URLhaus data by abuse.ch - CC0 1.0 (not endorsed by abuse.ch). The one Curben list we use (owner decision #18b): URLhaus malware data only. https://gitlab.com/malware-filter/urlhaus-filter

### easylist

- URL: `https://easylist.to/easylist/easylist.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `fab383c05f436eacf05bb8402e36e3c7a5d093e35579e86705a91f8ee32ad009`
- License / terms: EasyList - dual-licensed GNU GPL-3.0-or-later OR CC BY-SA 3.0-or-later. Credit: "The EasyList authors". https://easylist.to/pages/licence.html

### easyprivacy

- URL: `https://easylist.to/easylist/easyprivacy.txt`
- Role: `privacy`
- SHA-256 of downloaded bytes: `5de53edd0f24f24d019cbf824b08c0333f37dc53801eee4bbb7cbe0eefe66ade`
- License / terms: EasyPrivacy - same EasyList dual license (GPL-3.0-or-later OR CC BY-SA 3.0-or-later). Credit: "The EasyList authors".

### hagezi_pro_mini

- URL: `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/pro.mini.txt`
- Role: `ads_trackers`
- SHA-256 of downloaded bytes: `e311d85d5fe6564847c19d076784af817549ab1678c4e01ea44a330afc27830f`
- License / terms: HaGeZi DNS Blocklists (Pro mini) - GPL-3.0 (repository LICENSE, checked 2026-11-02). Credit: HaGeZi. https://github.com/hagezi/dns-blocklists

### ublock_badware

- URL: `https://ublockorigin.github.io/uAssets/filters/badware.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `d3158078e7cebeccf638cf7a338010c07f889644de64b8a56242bc278cddf1ea`
- License / terms: uBlock Origin badware filters (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-11-02). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### dandelion_antimalware

- URL: `https://raw.githubusercontent.com/DandelionSprout/adfilt/master/Dandelion%20Sprout%27s%20Anti-Malware%20List.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `58791b18e547d4e5bb52577d44800bc4093c8cfce010f0ea9a7497d04735e489`
- License / terms: Dandelion Sprout's Anti-Malware List - Dandelicence v1.4 (use and redistribution with or without changes and with or without commercial purpose; keep the licence text or a link to it; checked 2026-11-02): https://github.com/DandelionSprout/adfilt/blob/master/LICENSE.md. Credit: Dandelion Sprout.

### hagezi_fake

- URL: `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/fake.txt`
- Role: `malware_threat`
- SHA-256 of downloaded bytes: `19e2525d0198a301fe5b931befa90c349c7992407e9812c383b0519834df09fc`
- License / terms: HaGeZi DNS Blocklists (Fake) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: HaGeZi. https://github.com/hagezi/dns-blocklists

### adguard_base

- URL: `https://filters.adtidy.org/extension/ublock/filters/2_without_easylist.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `a5b22a72a39bda355ae90050708bfe4b1b48a2b5403d68aa2330b1ab7cab8fe0`
- License / terms: AdGuard Base filter (EasyList already removed) - GPL-3.0 (AdguardFilters repository LICENSE, checked 2026-11-02). Credit: AdGuard. https://github.com/AdguardTeam/AdguardFilters

## Sources read for URL rules only

These lists are downloaded when the rules are packed. The extension does not download them.
Only their network filters are used, as URL rules in `general-network.json`.

### ublock_filters

- URL: `https://ublockorigin.github.io/uAssets/filters/filters.min.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `7af4a544bb7963b34e614d42d8cbc6d4c13daf6af72df9ae115df0e71602ed4a`
- License / terms: uBlock filters (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### ublock_unbreak

- URL: `https://ublockorigin.github.io/uAssets/filters/unbreak.min.txt`
- Role: `unbreak`
- SHA-256 of downloaded bytes: `ad48a6b92b0d29c7261b3c10ba81d44d74bd0c26c30688078f1f797ca6fbdb8d`
- License / terms: uBlock filters - Unbreak (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### ublock_quick_fixes

- URL: `https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt`
- Role: `ads`
- SHA-256 of downloaded bytes: `a6bcb6e1309317126ca0b9018c8fb53f86611ecbd78ce7ebc1d36873a44d4c16`
- License / terms: uBlock filters - Quick fixes (uAssets) - GPL-3.0 (repository LICENSE, checked 2026-12-08). Credit: Raymond Hill and uBlock Origin contributors. https://github.com/uBlockOrigin/uAssets

### easylist_notifications

- URL: `https://ublockorigin.github.io/uAssets/thirdparties/easylist-notifications.txt`
- Role: `annoyances`
- SHA-256 of downloaded bytes: `0f37a0923a0f8bc7e3318cbc774d926b78b0ad21228e68a8b60e6007d6f6b069`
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
