# Setting up the signed threat feed

[← Back to the README](../README.md) · [Threat tier](threat-tier.md)

The extension ships with the feed **dormant**: `FEED_ORIGIN` is empty and no
key is pinned. While dormant it never contacts a feed host; the packed
`threat` ruleset is the threat tier. The feed only ever carries data (block
rules for known-bad hosts); it can never run code.

Open decisions (not made by this build): the feed host name (D-1) and who
signs, by hand or automatically (D-7). The scripts below work for either.

## What the extension does once it is configured

- Every 3 hours (the `gecko-refresh` alarm) it fetches `feed.json.sig`, then
  `feed.json`, from the feed host only: HTTPS, no redirects, 15 s timeout,
  512 KB cap, no cookies, no cache.
- It checks the Ed25519 signature over the exact bytes **before** parsing,
  then a strict schema (see `src/feed/schema.js`). A protected stream host,
  an unknown key, a lower serial, an expired or not-yet-valid file rejects the
  whole file; the previous rules stay.
- It replaces the feed's session rules in one step (priority 2,000,010) and
  keeps the last two verified files for rollback.
- On browser start and after an update it re-applies the saved file (if not
  expired), otherwise the packed snapshot `src/rules/threat-snapshot.json`.
  Since 0.3.29 the release package does not have that file (the feed is not
  set up): to ship it again, take it out of `NOT_PACKED` in
  `scripts/lib/package_files.py` and add it to the required files of the gate.
  Without the file no snapshot rule is applied.
  The snapshot is the packed threat list, so it is not used when the user
  switched off "Known bad sites" (then no feed rules until a valid
  file arrives). A worker wake with the right rules in place changes nothing.
- The popup shows when the last check was. The settings page shows serial, rule
  count, the last problem and paused/killed, under "For troubleshooting", "Last
  list update".

## Steps for the owner (PowerShell, one command at a time)

1. **Make the feed key pair.** Pick a key id (for example `feed-2026-11`) and
   a folder **outside** the repo (for example a USB stick or
   `$env:USERPROFILE\gecko-keys`). The script refuses paths inside the repo and
   never overwrites a file.

   ```
   deno run --allow-read --allow-write scripts\feed-keygen.mjs --key-id feed-2026-11 --out <folder outside the repo>\feed-2026-11.key.json
   ```

   It prints one line like `"feed-2026-11": "<base64 public key>"`. The private
   key goes only into the file. Back that file up offline. The folder for the
   file must already exist and must really be outside the repository (".."
   steps, symbolic links and junctions are resolved before the check).

2. **Optional: make the kill key pair** (a separate key that can sign only
   the kill document `{"format":1,"kill":true,"serial":1,"createdAt":"..."}`):

   ```
   deno run --allow-read --allow-write scripts\feed-keygen.mjs --kind kill --key-id kill-2026-11 --out <folder outside the repo>\kill-2026-11.key.json
   ```

3. **Pin the public keys:** paste the printed lines into `src/feed/keys.js`,
   into `FEED_KEYS` (and `KILL_KEYS` for the kill key).

4. **Choose the feed host**, one host you control that serves static files
   over HTTPS, for example `https://feed.<your domain>`.

5. **Set the origin:** in `src/feed/config.js` set
   `FEED_ORIGIN = "https://feed.<your domain>"` (no path, no trailing slash).

6. **Add the host permission:** in `manifest.json` add
   `"https://feed.<your domain>/*"` to `host_permissions`. The release gate
   allows exactly this one extra host once `FEED_ORIGIN` is set.

7. **List-download allow (3,000,000):** nothing to edit. Once the feed is
   configured, the worker adds the feed host to the list-download allow rule
   so no block rule can stop the extension's own feed download.

8. **Write and sign a feed**, for example `feed.json`:

   ```json
   {"format":1,"serial":1,"createdAt":"2026-11-10T12:00:00Z","notBefore":"2026-11-10T12:00:00Z","notAfter":"2026-11-24T12:00:00Z","dnr":[{"id":1,"requestDomains":["malware-drop.example"]}]}
   ```

   `notAfter` may be at most 14 days after `createdAt` and after `notBefore`;
   `notBefore` may not be more than 1 hour before `createdAt`, and `createdAt`
   may not be more than 1 hour ahead of the browser's clock. `serial` may not
   go above 2,147,483,647 or jump more than 1,000,000 past the last one a
   browser applied (a date-like serial such as 2026111001 is fine). A larger
   jump is accepted only after the browser's stored file has expired, and only
   when that file lived at least 24 hours (`notAfter` - `notBefore`). Publish
   a new file (higher `serial`) before `notAfter`. `scripts/feed-sign.mjs`
   warns when a serial is within 10,000,000 of the cap. Then sign it:

   ```
   deno run --allow-read --allow-write scripts\feed-sign.mjs --key <folder outside the repo>\feed-2026-11.key.json --feed feed.json
   ```

   This writes `feed.json.sig`. The script refuses to sign a file the
   extension would reject.

9. **Upload** `feed.json` and `feed.json.sig` to the root of the feed host.

10. Run the tests (`deno test --no-lock --allow-read --allow-run --allow-env test/`)
    and your own release steps. Load the extension and check that the popup
    says "Threat feed: serial 1, ...".

## Emergency switches

- **Kill (for everyone):** sign a kill document with the KILL key and upload
  it as `feed.json` + `feed.json.sig`. Every client drops the feed rules;
  public lists and the packed threat tier keep running. This is a latch: the
  feed stays off, and nothing signed with the feed key is accepted, until the
  extension itself is updated (ship new pinned keys in that update if the
  feed key was stolen). Clients do not even download the feed meanwhile.
  Kill serials: any increasing number (1, 2, 3 or date-like). They have the
  2,147,483,647 cap but no step limit.
- **Key rotation (recovery):** each browser binds its stored serial to the
  key that signed the file. When an update removes that key from `FEED_KEYS`,
  the browser forgets the old serial and the saved files, so the new key can
  start again at serial 1. The same applies to the kill serial and
  `KILL_KEYS`. This is the only way to recover a feed whose serial reached the
  cap (a stolen key or a typo). While the old key stays pinned, nothing is
  reset, also not after a kill: files signed before the kill stay refused.
- **Pause the feed rules (soft):** publish a normal feed with
  `"killFeed": true`. Clients drop the feed rules; a later feed with a higher
  serial turns them back on.
- **Rollback:** publish a feed with a higher `serial`, an empty `dnr` and
  `"rollbackTo": <earlier serial>`. Clients re-apply that earlier file if they
  still have it (they keep the last two); otherwise they keep their current
  rules.
- **Pause (one browser):** the switch "Get newer bad-site lists between updates"
  on the settings page (it shows only while a feed is set up) drops the feed
  rules without deleting the saved file.

## Never

- Never put a private key in the repo, the extension, the feed host or a
  chat. Only public keys go in `src/feed/keys.js`.
- Never add code to the feed. The client accepts only block rules.
