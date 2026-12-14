# Adgecko's own list

`adgecko.txt` is a filter list that this project keeps by hand. Since 0.3.30
the extension downloads it from
`https://raw.githubusercontent.com/gecko-of-shadow/adgecko/main/filters/adgecko.txt`
(source `adgecko_own` in `src/general/update.js`), in Chrome and in Firefox.
A change merged to `main` reaches users without a new version: the next
alarm that finds the copy older than 2.5 hours fetches it (conditional
request), so normally within about 3 hours. It also comes with each 12-hour
list refresh and with **Update lists**.

It is not packed into the release rules. A wrong line is taken back the same
way it came: remove it and merge.

## Rules for a line

- Only `||host^` (blocks the host and its subdomains everywhere). Nothing
  else: no paths, options, exceptions or hide rules. The file is data only.
- A host that serves ads, pop-unders, trackers or malware. Never a site's own
  domain that people open on purpose.
- A comment line above each rule, starting with the date (`! 2026-12-14: ...`):
  what the host is and how it was found.
- Never a protected host (stream, captcha, payment, sign-in, library hosts;
  `src/rules/never-block-captcha.json` and `NEVER_BLOCK_SUFFIXES` in
  `src/general/update.js`). The extension rejects the whole file if it names
  one, and keeps the last good copy.
- At most 5,000 hosts.

`test/own-list.test.js` checks each of these rules, so the pull request fails
on a bad line. The deno suite runs on each pull request.
