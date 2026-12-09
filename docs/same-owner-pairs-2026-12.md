# Adgecko's own same-owner site groups, 2026-12-09

Script control of the Firefox build, in balanced mode, runs the scripts of the page's own site and of a site of the same owner (`docs/firefox.md`, section 9). The same-owner groups came from Privacy Badger's list only. This record is about the second source: groups that this project collected itself, for popular sites that Privacy Badger's list does not cover. File: `firefox/rules/script-owners-own.json` (31 groups). Tests: `test/firefox-own-owners.test.js`.

Status: built, UNVERIFIED in Firefox (the tests use the model of a Firefox background page).

## 1. Sources

Used, all public facts:

- What a site loads. A real page load of the site in a browser, with each script and frame request and the document that made it.
- TLS certificates. The names on the certificate that a host of the site, or of the other domain, presents. One certificate that names both sites was asked for by one party that controls both.
- Redirects. The address of the other domain opens the site.
- The owner's own pages (a help page, developer documentation, an engineering blog) that name the other domain as theirs.

Not used:

- Disconnect's entity list (`entities.json`, `services.json`) and lists made from it, also not as a checklist. Its licence is CC BY-NC-SA 4.0, which a GPLv3 add-on cannot ship. Other tracker data sets with a non-commercial licence are out for the same reason.
- Registration records (WHOIS, RDAP). Tried on 2026-12-09: of 11 domains with a registrar record, 10 had a hidden registrant or a proxy service, and the lookup service then refused more requests. A record that names no owner proves nothing.
- A name alone. `examplecdn.com` next to `example.com` is not a proof.

## 2. Method

1. Sites: the 1,000 most visited origins of the Chrome UX Report (the `zakird/crux-top-lists` mirror, bucket 1,000, read on 2026-12-09), one per site: 710 home pages. Adult sites were left out of this run by a name filter, and the `google.<country>` copies.
2. Page loads: a Chrome on the owner's PC (not signed in, no extension, started by the Playwright plugin), 5 pages at a time. Each home page was opened, scrolled once and left for about 8 s. Recorded: each script request and each frame document with the host of the document that asked for it, and the certificate names of each host (`Network.responseReceived`, `securityDetails.sanList`). 109 of the 710 pages showed a bot wall or a short page (fewer than 15 requests); they say nothing.
3. Candidates: a script or frame from another site, asked for by a document of the page's own site, where Privacy Badger's list does not put the two sites in one group, the host is not a known service (`firefox/rules/script-allow.json`), and the packed list rules do not block the host. Hosts that 4 or more sites load, with no certificate that names the loading site, were dropped as shared third parties (consent tools, players, widgets).
4. The rest was read by hand: about 80 candidate pairs where the second domain looked like the site's own. For each, a second visit to the address of the second domain (with and without `www.`) recorded the redirect and the certificate.
5. A pair went into the list only with a proof: a certificate that names both sites and whose other names are the same owner's, a redirect of the second domain to the site, or a page of the owner that names the domain. The proof is in the file, next to what the page load showed.

## 3. The groups

| Sites | Owner | Proof |
|---|---|---|
| `aajtak.in`, `tosshub.com` | Living Media India (India Today Group) | certificate |
| `agoda.com`, `agoda.net` | Agoda | certificate, redirect |
| `asos.com`, `asosglobal.com` | ASOS | certificate |
| `bestbuy.com`, `bbystatic.com` | Best Buy | certificate |
| `bild.de`, `bildstatic.de` | Axel Springer (BILD) | certificate |
| `elmundo.es`, `uecdn.es` | Unidad Editorial | certificate |
| `elconfidencial.com`, `ecestaticos.com` | El Confidencial (Titania) | certificate |
| `homedepot.com`, `thdstatic.com`, `thdws.com` | The Home Depot | certificate |
| `hotpepper.jp`, `hotp.jp` | Recruit | certificate |
| `jcpenney.com`, `static-jcpenney.com`, `jcp.com` | JCPenney (Catalyst Brands) | certificate, redirect |
| `lavanguardia.com`, `mundodeportivo.com`, `grupogodo.com` | Grupo Godó | certificate |
| `letras.mus.br`, `sscdn.co` | Studio Sol | certificate, redirect |
| `letterboxd.com`, `ltrbxd.com` | Letterboxd | redirect |
| `lowes.com`, `lowescdn.com` | Lowe's | certificate |
| `merriam-webster.com`, `cdn-mw.com` | Merriam-Webster | certificate |
| `myntra.com`, `myntassets.com` | Myntra | certificate |
| `naukri.com`, `naukimg.com` | Info Edge (India) | certificate |
| `nikkansports.com`, `nipc.jp` | Nikkan Sports News | certificate |
| `programme-tv.net`, `pmdstatic.net` | Prisma Media | certificate |
| `quora.com`, `quoracdn.net` | Quora | certificate |
| `rakuten.co.jp`, `r10s.jp` | Rakuten Group | certificate |
| `uol.com.br`, `jsuol.com.br`, `uol.com` | UOL (Universo Online) | certificate, redirect |
| `wayground.com`, `quizizz.com` | Wayground (the new name of Quizizz) | certificate, redirect |
| `whatsapp.com`, `whatsapp.net` | WhatsApp (Meta) | certificate, redirect |
| `wowhead.com`, `zamimg.com` | Wowhead (ZAM Network) | certificate |
| `sahibinden.com`, `shbdn.com` | sahibinden.com | redirect |
| `sportybet.com`, `sporty.net` | SportyBet | redirect |
| `vg.no`, `schibsted.tech` | Schibsted Media (VG) | certificate |
| `prisa.com`, `prisamedia.com` | PRISA | redirect |
| `pixiv.net`, `pximg.net` | pixiv | owner-page |
| `dailymotion.com`, `dmcdn.net` | Dailymotion | owner-page |

Details of each proof (the host, the certificate subject, the number of names, the redirect or the page address): the `proof` and `seen` fields of the file.

A group that names a site of one of Privacy Badger's groups joins that group: `uecdn.es` with `elmundo.es` also works on `marca.com`, `tosshub.com` on the India Today Group sites, `prisamedia.com` on `elpais.com` and `as.com`.

## 4. Rules for a new group

- Whole sites only (registrable domains), each of one owner.
- A recorded page load (`seen`) and one proof or more (`proof`): `certificate`, `redirect` or `owner-page`.
- A certificate counts only when its other names are the same owner's. A certificate of a delivery network or of a hosting company names many owners and proves nothing.
- Never a host where anyone can put a file (the `USER_CONTENT` list of `scripts/sync-firefox-owners.mjs`), never a delivery network that many owners share, never a library CDN. The test has the lists.
- Nothing that Privacy Badger's list already has, and no group that would join two of its groups.
- An image host of the owner that also serves pictures that users sent (`quoracdn.net`, `pximg.net`, `dmcdn.net`) is allowed, as `twimg.com` is in Privacy Badger's list: a browser does not run a picture as a script. A host that serves other files of users is not allowed (next section, `rbxcdn.com`).
- The filter lists still come first: a same-owner allow never lifts a list block.

## 5. Left out

Seen in the page loads, the second domain looks like the site's own, and no proof was found. They stay blocked in balanced mode until the user allows them or a proof is found:

- By name only: `spotify.com` / `spotifycdn.com`, `temu.com` / `kwcdn.com`, `flipkart.com` and `shopsy.in` / `flixcart.com`, `coupang.com` / `coupangcdn.com`, `fiverr.com` / `fiverrcdn.com`, `zalando.de` / `ztat.net`, `indiamart.com` / `imimg.com`, `makemytrip.com` / `mmtcdn.com`, `bookmyshow.com` / `bmscdn.com`, `cookpad.com` / `cpcdn.com`, `goodreads.com` / `gr-assets.com`, `accuweather.com` / `awxcdn.com`, `adobe.com` / `adobeccstatic.com`, `capcut.com` / `capcutstatic.com`, `bilibili.tv` / `bstarstatic.com`, `poki.com` / `poki-cdn.com`, `note.com` / `st-note.com`, `jw.org` / `jw-cdn.org`, `globo.com` / `globovideos.com`, `gismeteo.ru` / `gismeteo.st`, `filmweb.pl` / `fwcdn.pl`, `divar.ir` / `divarcdn.com`, `wattpad.com` / `wp-e.net`, `zedge.net` / `zobj.net`, `redbus.in` / `rdbuz.com`, `jusbrasil.com.br` / `jusbr.com`, `tabletki.ua` / `cdntbl.com`, `bikewale.com` / `aeplcdn.com`, `dzen.ru` / `dzeninfra.ru`, `ok.ru` / `cdn-vk.ru`, `xvideos.com` / `xvideos-cdn.com`, `xnxx.com` / `xnxx-cdn.com`.
- Media groups: `corriere.it` and `gazzetta.it` / `rcsobjects.it`, `repubblica.it` / `gedistatic.it`, `ilmessaggero.it` / `cedscdn.it`, `abc.es` / `vocstatic.com`, `expressen.se` / `bonniernews.se`, `dagbladet.no` / `aller.com`, `jutarnji.hr` / `hanzamedia.hr`, `sport24.gr` / `24media.gr`, `t-online.de` / `stroeerws.de`, `aftonbladet.se` / `schibsted.tech` (the shared certificate of `aftonbladet.se` and `vg.no` also names sites of another company), `seznam.cz` and `novinky.cz` / `sdn.cz`.
- `roblox.com` / `rbxcdn.com`: Roblox's help page names the domain, but it also serves files that users made. Left out by the rule of section 4.
- `speedtest.net` / `ziffstatic.com`: one certificate names both, but the owner of the site may be changing. Left out.
- `amazon.com.be`: the public suffix data of the build gives `com.be` as its site, so a group would cover every `com.be` site. Left out; this is a fault of the suffix subset to look at.
- `seznam.cz` / `im.cz`: proven by a certificate, but the host is the owner's ad server. Left out.

## 6. Not covered

- The 109 sites with a bot wall, and each site after its home page: sign-in, checkout and video pages can use more domains.
- Adult sites (left out of this run).
- Sites below rank 1,000.
- A check in a real Firefox with balanced mode on these sites (UNVERIFIED).

## 7. How to run it again

In `browser_run_code_unsafe` of the Playwright plugin on the owner's PC. The test browser there is shared with other work: start an own Chrome and close only that one.

1. Read the site list in a page (`fetch` of `current.csv.gz` from the `zakird/crux-top-lists` mirror on `raw.githubusercontent.com`, `DecompressionStream`), keep the wanted bucket and one origin per site.
2. Keep the state on `page.context().browser().browserType()`. Start Chrome with `browserType.launch({ channel: "chrome", headless: false })` and the arguments `--window-position=-32000,-32000`, `--disable-backgrounding-occluded-windows` and `--disable-renderer-backgrounding` (the windows stay off the screen and the pages still load as visible pages).
3. For each site: a new context, a `request` listener (resource type `script`: the frame's address is the asking document; type `document` in a frame that is not the main frame: the parent frame's address), a DevTools session with `Network.enable` for the certificate names, `goto` with `waitUntil: "load"` and 25 s, one scroll, 8 s, close the context. Start the loop without waiting for it and ask for the progress in later calls. 710 sites took about 27 minutes.
4. Reduce in the same process (the full record is too large to return): read `firefox/rules/script-owners.json`, `script-allow.json` and `src/rules/general-network.json` from `raw.githubusercontent.com`, and keep the pairs of step 3 of section 2.
5. For each candidate: open `https://<domain>/` and `https://www.<domain>/` and record the final address and the certificate names of the document.
6. Close the own Chrome.
