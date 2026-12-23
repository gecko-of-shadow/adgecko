# Adgecko's own list and its exceptions

Two files, both live as soon as they are on `main`: `adgecko.txt` adds blocks,
`adgecko-exceptions.txt` lifts one where it breaks a page. Never mix them: one
exception in `adgecko.txt` makes the extension reject that whole file.

## The list of blocks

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

### Rules for a line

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

## The exceptions

`adgecko-exceptions.txt` (source `adgecko_allow`) lets a page load its own
files where a block list names the page's own address. The extension reads it
the same way and at the same times as the list of blocks, since the version
after 0.3.32. Older versions do not read it. It is not packed either.

### Rules for a line

- Only `@@||host^$domain=site`. The host must belong to the site (the same
  registrable domain), so the block stays on every other site. Name the
  narrowest page that needs it: `$domain=app.shop.example`, not
  `$domain=shop.example`, when only the app breaks.
- Only when a page was seen broken without it and working with it. A blocked
  request alone is no reason: most of them are trackers.
- A comment line above it, starting with the date (`! 2026-12-23: ...`): what
  broke and the check that found it.
- Never a protected host (as above), a parent of one, or a hosting platform.
- At most 500 lines and 64 KB.

The extension checks each of these except the comment. One wrong line rejects
the whole file, and the last good copy stays. An exception never lifts a
malware block, a stream-site rule or an `$important` list rule. A line whose
host no list blocks any more does nothing; remove it when you see it.

`test/live-exceptions.test.js` checks the file on each pull request.
