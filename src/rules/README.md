# Packed rules and data

Written by `scripts/pack-filter-lists.py`. Do not edit the generated files by hand: change the source and run the writer.

| File | Purpose | Written by |
|------|---------|------------|
| `general-network.json` | Static rules of the `general` ruleset: the list block rules, the URL rules and the stream-site allow rules. | this packer, with `scripts/pack-url-rules.mjs` and `scripts/merge-dnr-rules.py` |
| `dnr-merge-meta.json` | Rule counts, id ranges and host lists of the merge. | `scripts/merge-dnr-rules.py` |
| `meta.json` | Source URLs, hashes and counts of the list pack. | this packer |
| `packed-cross.json` | Cross-list exception and cancel data of each packed list. The list refresh uses a list's part while it has no current copy of that list. | this packer |
| `LICENSES.md` | Licence and terms of each list. | this packer |
| `README.md` | This table. | this packer |
| `cosmetic-rules.json` | Bundled hide rules. | `scripts/pack-cosmetic.mjs` (run by this packer) |
| `threat-network.json` | Static rules of the `threat` ruleset. | `scripts/build-threat-rules.mjs` (run by this packer) |
| `threat-snapshot.json` | Threat host snapshot in feed format. Used only when the feed is set up. | `scripts/build-threat-rules.mjs` |
| `threat-meta.json` | Source URLs, hashes and counts of the threat build. | `scripts/build-threat-rules.mjs` |
| `ubo-youtube-network.json` | Static rules of the `ubo-youtube` ruleset (uBlock Origin YouTube filters). | `scripts/sync-ubo-youtube.mjs` |
| `never-block-captcha.json` | The one list of captcha host suffixes and of essential hosts. Not in the zip. | by hand |
| `CREDIT-EasyList.txt` | Credit for the EasyList data. | by hand |
