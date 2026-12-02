# Stand-in files: measurement (PR 5)

[← Back to the plan](stand-ins.md)

Status: PR 5 of `docs/proposals/stand-ins.md`, section 5. It ships nothing. The headless part ran on 2026-12-02. The owner steps did not run. No result here is from Chrome on the owner's PC: each one is UNVERIFIED there.

The plan names this file `docs/stand-ins-measure-<date>.md`. It is in `docs/proposals/`, next to the plan, because the task of this run asked for that place.

## 1. The probe

- **Script.** `scripts/stand-in-probe.mjs`, with the pure parts in `scripts/lib/stand-in-probe-core.mjs`. Neither file is in the zip. `scripts/lib/package_files.py` derives the package from the manifest, and no manifest key names them.
- **Test.** `test/stand-in-probe.test.js` checks the pure parts: the result of a request, the rule shape of controls C10 and C11, the manifest of a copy, the stand-in files, the request host, the host map.
- **Copies.** The probe copies `manifest.json`, `src/` and `icons/` to new folders in the OS temp folder. It changes only the manifest of each copy. It writes the stand-in files into the copy only. Chrome never loads the repository.
- **No internet.** A local HTTP server on 127.0.0.1 serves the pages. `--host-resolver-rules` maps the page hosts `news.example` and `other.example` and the request host `probe.omtrdc.net` to that server. Every other host name fails. No request reaches a real tracker.
- **Request host.** `omtrdc.net` has a whole-host block in `src/rules/general-network.json` (rule 130, no other condition). The probe checks this at start. `brightline.tv` is not used: its block excludes `xmlhttprequest`, and the fake replies of Part A answer it on cnn.com.
- **Proof of a leak.** A request that reaches the local server has passed Chrome. The server log decides "leaked". The DevTools network log decides "served" (a response from a `chrome-extension://` address) and "blocked" (`net::ERR_BLOCKED_BY_CLIENT`).
- **Rules.** The probe adds the stand-in rules as session rules through the DevTools protocol, in the worker of the copy. Ids 960,001 to 960,005, priority 1000, one rule for each type of the C11 allow-list. The worker of the copy is the real Adgecko worker. It writes only its own session rule ids (the feed range).
- **Profiles.** Each scenario starts Chrome for Testing headless with a new throwaway profile. The probe removes the profiles at the end.

### How to run

```
CHROME_PATH=<Chrome for Testing> node scripts/stand-in-probe.mjs [--out DIR] [--only optional,granted,dynamic,request-only]
CHROME_PATH=<Chrome for Testing> node scripts/stand-in-probe.mjs --owner [--seconds N]
```

- The headless run takes about 2 minutes. It writes `report.json` and `report.md` to `--out` (default: the OS temp folder).
- The two controls run first. If the block control is not blocked, or the leak control does not leak, the run stops: the probe cannot see a block or a leak.
- Exit code: 0 done, 1 a control failed or a scenario could not run, 2 a bad option.
- Run it from a copy of the repository, not while other heavy Chrome runs use the PC.

### Scenarios

| Scenario | Copy | Answers |
|---|---|---|
| `block-control` | The web-accessible entry, no stand-in rule | The probe sees a block |
| `leak-control` | Host access for the page host only, one rule | The probe sees a leak; "a grant for the page host only" |
| `request-only` | Host access for the request host only, one rule | Repeats the measurement of 2026-11-28 |
| `optional` | `optional_host_permissions` for all sites, no grant, five rules | U1, U14 (part) |
| `granted` | `http://*/*` and `https://*/*` in `host_permissions`, five rules | U12, U2, U5, U6, U13 |
| `dynamic-1`, `dynamic-2` | As `granted`, with `use_dynamic_url`; two launches, two page origins | U2, U8 |

## 2. Results

Setup: headless Chrome for Testing 155.0.8059.79, Windows, unpacked copies of release 0.3.8, local server, 2026-12-02. Two full runs gave the same results. All results are UNVERIFIED in Chrome on the owner's PC and for a store install.

### Controls

| Scenario | Request | Result | Server hits |
|---|---|---|---|
| `block-control` | `fetch`, `<script>` | blocked, blocked | 0 |
| `leak-control` (page host only) | `fetch` | leaked | 1 |
| `request-only` (request host only) | `fetch` | leaked | 1 |

- A grant for the page host only leaks. A grant for the request host only leaks. This agrees with section 3.2 of the plan: Chrome needs access to the request address and to the initiator.

### U1: permissions before any grant

- **With `optional_host_permissions` in the manifest and no grant:** `permissions.contains` is `false` for `["http://*/*", "https://*/*"]`, for the page host and for the request host.
- `permissions.getAll().origins` lists `http://*/*` and `https://*/*` all the same. These come from the content-script matches. **The worker must use `contains`, never `getAll`.**
- With a stand-in rule and no grant, `fetch`, `<script>` and `<img>` all reached the server (3 leaks). This is the leak hazard of section 3.4.
- **Without `optional_host_permissions` in the manifest** (the controls): `contains` for all sites is `true`, and the redirect still leaks (`leak-control`). So `contains` is a usable signal only while the manifest declares the optional key. A test of PR 7 must lock this. UNVERIFIED after a real grant (owner step 1).
- `permissions.request` from an extension page, with the user-gesture flag of the DevTools protocol: no answer in 5 s. Chrome seems to wait for a prompt that a headless run cannot show. So the request probably shows a prompt (UNVERIFIED; owner step 1 records it).
- Answer for the stop rule of PR 5: U1 is not bad in this run. The worker can see the missing access.

### U2, U5, U6: headers, credentials, MIME types

| Copy | `Access-Control-Allow-Origin` | `fetch` and `XMLHttpRequest` | With credentials |
|---|---|---|---|
| Without `use_dynamic_url` | `*` | 200, body `{}` | Accepted (`fetch` with `credentials: "include"`, `withCredentials`) |
| With `use_dynamic_url` | none | 200, body `{}` | Accepted |

- U2: with `use_dynamic_url` the response has no CORS header, but the page still got the file. The `fetch` response type was `basic` in both copies. The fear of section 3.2 (an error as with a block) did not happen.
- U5: a credentialed request accepted the stand-in in both copies. Chrome sent no `Access-Control-Allow-Credentials`.
- U6, MIME types: `.json` `application/json`, `.js` `text/javascript`, `.css` `text/css`, `.gif` `image/gif`, `.wav` `audio/wav`. Narrower `matches` and `.mp3`, `.mp4`, `.xml` were not measured (UNVERIFIED).

### U8: the per-session address id of `use_dynamic_url`

- The DevTools log shows two internal redirects: the request address, then `chrome-extension://<per-session id>/…`, then `chrome-extension://<extension id>/…`.
- The page saw the **extension id**, not the per-session id: in `fetch().url`, in `xhr.responseURL`, and in the answer of a service-worker `fetch`.
- No resource-timing entry named the request or an extension address, for `fetch`, `XMLHttpRequest` and `<img>`. This was the same without `use_dynamic_url`. The probe read the entries when the answer came. Control: for each request that reached the server (`leak-control`, `optional`), the entry with the request address was there.
- The per-session id was the same on `news.example` and `other.example` in one session. It changed between the two launches.
- With `use_dynamic_url`, a page `fetch` of `chrome-extension://<extension id>/src/stand-ins/noop.json` failed. Without it, the same `fetch` got the file.
- Meaning: a page cannot read the per-session id in this run, so it cannot link a user across sites with it. But a page that triggers a stand-in learns the extension id. For a store build that id is the same for every user: the page learns "Adgecko with stand-ins is on", as section 3.7 says. Without `use_dynamic_url`, any page learns "Adgecko is installed" by one `fetch`, for every user.
- Not measured: a page `<img>` or `<script>` that reads the address in other ways, and the frames of other sites (UNVERIFIED).

### U12: resource types

With access to all sites, Chrome served the stand-in file for each type of the C11 allow-list. No request reached the server.

| Type | Element | Result | Page saw |
|---|---|---|---|
| `xmlhttprequest` | `fetch`, `XMLHttpRequest`, service-worker `fetch` | served | 200, `{}` |
| `script` | `<script>` | served | `load` |
| `stylesheet` | `<link rel="stylesheet">` | served | `load` |
| `image` | `<img>` | served | `load`, width 1 |
| `media` | `<audio>` | served | `loadedmetadata`, 0.1 s; `currentSrc` keeps the request address |

### U13: session rules

| Step | Stand-in rules after the step | A request after the step |
|---|---|---|
| Added in the worker | 5 | served |
| Reload (DevTools `Extensions.loadUnpacked` of the same folder, as the Reload button) | 5 | served |
| Update (version 0.3.8 to 0.3.8.1, then the same reload) | 5 | served |
| Disable and enable (`chrome.management.setEnabled` from a helper extension) | 5 | served |
| Browser restart with the same profile | 0 | blocked |

- A session rule with `redirect` and `extensionPath` behaves as the measured static rule did.
- **Chrome clears session rules at a browser restart. In this run it did not clear them at a reload, an update of the unpacked copy, or a disable and enable.** Section 3.2 of the plan says the opposite, from the Chromium code and the worker comment.
- Effect on the plan: control C1 ("no rule at start") holds only after a browser restart. After an update, a reload or a disable and enable, the old rules act before the worker runs its check. Control C5 (the check at each worker start) must then remove them when the access is gone. The window from the enable to that check is a leak window. Section 3.4 and owner decision 42 must say this.
- A store update installs a new version from a CRX. It was not measured (UNVERIFIED).
- In one headless try, `chrome.runtime.reload()` left the copy disabled (reason "unknown"). The probe uses `Extensions.loadUnpacked` for this reason.

### U14: `permissions.remove`

- Before any grant, `permissions.remove({ origins: ["http://*/*", "https://*/*"] })` failed with "You cannot remove required permissions."
- Chrome counts these patterns as required, because the content scripts match all sites. If the same error comes after a grant (owner step 3), the off sequence of section 3.3 and owner decision 37 do not work: the user cannot give the access back from the settings page. UNVERIFIED after a grant.

## 3. Not answered here

| No. | State | Why |
|---|---|---|
| U1 after a grant | UNVERIFIED | `permissions.request` needs a prompt. A headless run cannot accept it. Owner step 1. |
| U3 | UNVERIFIED | Site access in `chrome://extensions` needs a person. Owner step 2. |
| U4 | UNVERIFIED | An unpacked copy shows no permission prompt at an update. It needs an unlisted store test track (plan, section 5, PR 5, step 4). |
| U11 | UNVERIFIED | The restricted sites and the toolbar menu need a person. Owner step 2. |
| U14 after a grant | UNVERIFIED | Owner step 3. |
| U6 (part), U7, U9, U10 | Not measured | Narrower `matches` and other MIME types (U6), CSP and range requests (U7), policy hosts, incognito and opaque initiators (U9), store review time (U10). Not in the task of this run. |

## 4. Owner steps

Run on the owner's PC, in Chrome for Testing, from a copy of the repository:

```
CHROME_PATH=<Chrome for Testing> node scripts/stand-in-probe.mjs --owner
```

- Chrome opens with a window. It has two tabs: **Stand-in probe** (an extension page of the copy, with buttons) and the web page `http://news.example/page`. The page hosts go to the local server, so no real site is used.
- Every 3 s the terminal prints a line: `contains` for all sites and for the page host, the number of stand-in rules, the result of one `fetch` from the web tab (served, blocked or leaked), and the `onAdded` and `onRemoved` events since the last line.

1. Click **Give access**. Note whether Chrome shows a prompt and its text. Click **Add stand-in rule**. The next line must say `request=served`.
2. In `chrome://extensions`, open the details of the copy. Set Site access to "On click". Wait for two lines. Set it to "On specific sites" with no site. Wait for two lines. Set it back to "On all sites".
3. In `chrome://extensions/sitePermissions`, add `http://news.example` to the sites where extensions are not allowed. Wait for two lines. Remove it again.
4. On the web tab, open the extensions menu of the toolbar and choose "Can't read and change site data" for the copy. Wait for two lines.
5. Click **Remove access**. Note the line in the probe page.
6. Press Ctrl+C. The report is in the OS temp folder (`report.md`, section "owner").

- A line with `request=leaked` is a leak. If a step gives a leak and `contains` still says `true` and no `onRemoved` came, U3 or U11 is bad. Then stop Part B and bring the report to the owner (plan, section 5, PR 5, "Done when").
- U4 is separate: it needs an unlisted store test track with a 0.3.7 install.
