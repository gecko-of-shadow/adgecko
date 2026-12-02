# Proposal: fake replies and stand-in files

[← Back to the README](../../README.md)

Status: Part A is built and switched on (owner decisions 26 to 29 of 2026-12-01, with the recommended answers; stage A1 table only). The three patches `docs/proposals/gate-fake-replies.patch`, `docs/proposals/fake-replies-wiring.patch` and `docs/proposals/fake-replies-docs.patch` are applied and stay as the record. Part B is a plan only. The other owner decisions in section 4 are open. Code lines refer to `origin/main` at `141df09`. The list counts come from the list cache of 2026-11-14.

## 1. Summary

- **The fault.** Some pages repeat a request without end when the request fails. On a cnn.com article, the page asked for the blocked `cdn-media.brightline.tv/config/v3/1018.json` about 12,000 times in 15 s.
- **Two methods.** Each method makes the page think that the request worked. The owner asked for a plan for both.

| | Part A: fake replies | Part B: stand-in files |
|---|---|---|
| Where | In the page. A page-world script answers the call. | In Chrome. A declarativeNetRequest (DNR) `redirect` rule serves a file of the extension. |
| Covers | `XMLHttpRequest` and `fetch` calls of page scripts | Also script tags, images and media |
| New permission | None | Optional access to all sites, and `web_accessible_resources` |
| Failure when a part is missing | The request goes to the network, and the DNR block stops it | The request can reach the tracker (the leak hazard, section 3.4) |
| List syntax | Scriptlet lines `no-xhr-if` and `no-fetch-if` | Options `redirect=` and `redirect-rule=` |
| State | A prototype build stopped the cnn.com loop | A prototype build stopped the loop with fixed host permissions only |

- **Order.** Part A ships first. It is smaller, it needs no permission, and its failure mode is the block of today. Part B comes after it, and only for what Part A cannot do (owner decision 31).
- **Both parts keep the DNR block.** Neither part removes or narrows a block rule.
- **Real Chrome.** All measurements are from headless Chrome for Testing 155 with unpacked builds. The behaviour in Chrome on the owner's PC is UNVERIFIED for both parts.

## 2. Part A: fake replies in the page

### 2.1 What it is

- Adgecko already runs page-world scripts on all ordinary sites: `src/guards/clipboard.js` and `src/guards/popups.js`. The manifest entry has `"world": "MAIN"`, `document_start` and `all_frames`. It excludes the stream sites.
- Part A adds one more script to that entry: `src/guards/fake-replies.js`. No match pattern changes, so no permission changes.
- On a listed page, the script wraps `XMLHttpRequest` and `fetch`. A call to a listed request host gets a fake reply in the page. The call never reaches the network.
- This is the idea of the uBlock Origin scriptlets `no-xhr-if` and `no-fetch-if`. The list `adguard_base.txt` already has the line `cnn.com##+js(no-xhr-if, brightline.tv)`. Today the general-list code skips scriptlet lines (the header comment of `src/general/cosmetic-parse.js`).
- One term in this plan: a **fake reply** is the answer that the script gives. The **reply table** is the list of page domains and request hosts.

### 2.2 Measured (prototype build, 2026-11-28)

Setup: headless Chrome for Testing 155, unpacked builds, one cnn.com article, `scripts/chrome-live.mjs` group B with a request probe. The prototype script ran only on `*.cnn.com`, in the page world, at `document_start`, in all frames. It matched `brightline.tv` and all its subdomains.

| Build | Requests that the page made to the brightline config address | Requests to `brightline.tv` hosts that reached the network | All page requests in 15 s | Article text | Errors with the script on the stack |
|---|---|---|---|---|---|
| Unchanged | About 12,000 (the loop) | 0 (DNR blocks them) | Not recorded | Not recorded | Not recorded |
| Fake reply, body `{}` | Not recorded | 0 | 113 (121 without Adgecko) | 6,588 characters (6,588 without Adgecko) | 8: "Cannot read properties of undefined (reading 'length')" |
| Fake reply, empty body | Not recorded | 0 (the same network result) | Not recorded | Not recorded | 4: "Unexpected end of JSON input" |

- With a fake reply, the config request and `events.brightline.tv/track` were both absent from the network log.
- With the body `{}`, the screenshot showed the article normally. No run recorded the article for the empty body.
- The errors come from the brightline ad code. That code gets a reply with no ad data. `chrome-live.mjs` counts them as extension errors, because the fake-reply script is on the call stack (section 2.8).

**Not measured (UNVERIFIED).**

| No. | Question |
|---|---|
| UA1 | Does the shipped script work as the prototype did? The prototype breaks the page-world rules (section 2.5). The shipped script is new code. |
| UA2 | Does the loop stop when the flag arrives late? The prototype had no switch. It was always on. |
| UA3 | Does the narrowed host list work? The prototype matched bare `brightline.tv` too (section 2.4). |
| UA4 | The cost on a site that is not in the reply table. The prototype did not run there. |
| UA5 | Does **Allow this site** turn the fake replies off on that site, also in frames? |
| UA6 | The behaviour on discoveryplus.com and hbomax.com. Both need an account. |
| UA7 | The behaviour in real Chrome on the owner's PC. |

### 2.3 Limits

State these limits in `docs/how-it-works.md`.

- **Only page `XMLHttpRequest` and `fetch`.** The script does not answer script tags, images, media, frames, `sendBeacon` or requests from workers. The DNR block handles them as today.
- **Only after the script runs.** A request that starts earlier goes to the network. So does a request that starts before the flag arrives (section 2.6). The DNR block stops it.
- **A page can see the wrapper.** A page can compare `fetch` with a native function. A page can also get an unwrapped `fetch` from a new frame before Chrome injects the script there. Then the request goes to the network, and the DNR block stops it.
- **Errors in ad code.** The ad code gets an empty reply and can throw. Section 2.2 shows 4 to 8 errors on cnn.com. A block also makes ad code fail.
- **Not a security feature.** Part A never applies to threat hosts. It does not replace a block.

### 2.4 The reply table

**Where the entries come from.** The scriptlet lines of the general lists. Counts from the list cache of 2026-11-14:

| Scriptlet | Lines | Lists |
|---|---|---|
| `no-xhr-if` | 85 | `adguard_base.txt` 83, `easyprivacy.txt` 2 |
| `no-fetch-if` | 1 | `easyprivacy.txt` |
| `prevent-fetch` | 407 | `adguard_base.txt` |

- One more line has the word `prevent-xhr`. It is a comment.
- `prevent-fetch` is probably the same scriptlet as `no-fetch-if` under another name (UNVERIFIED against the uBlock Origin source). It is a later source, not a source for the first stages.
- Of the 86 `no-xhr-if` and `no-fetch-if` lines, 43 have one argument that is a plain host name. They name 12 hosts and 478 page domains. One page domain is an entity (`name.*`).
- The other 43 lines have a regular expression, a path, a word such as `adsbygoogle`, or a second argument. They do not convert.

**Rules for an entry.** They follow the rules of Part B (section 3.6).

1. **Only where Adgecko blocks anyway.** Each request host must be under a whole-host block in the packed `general` ruleset. A whole-host block has `requestDomains` and no other condition. Thus a fake reply never adds a block.
2. **Narrow, do not widen.** Bare `brightline.tv` is not blocked for `xmlhttprequest` today (rule 2585). Its subdomains `cdn-media`, `events` and `services` are whole-blocked (rules 1386 and 740). The entry holds those three hosts, not `brightline.tv`.
3. **Host match only.** A request matches when its host is a listed host or a subdomain of it. The script uses no regular expression and no path. This is narrower than the scriptlet, which matches a part of the address.
4. **Page scope stays.** An entry applies only on the page domains of its list line and on their subdomains. The generator drops entity domains.
5. **Never threat hosts.** The generator drops a request host that is in the packed threat set or under a protected host.
6. **Never stream or protected hosts.** No request host under a stream site, a never-block suffix or a captcha host. No page domain under a stream site. The manifest entry also excludes the stream sites.
7. **Exceptions win.** The generator drops a pair of page domain and request host that a packed list `@@` exception covers. It reads the packed exceptions from `src/rules/packed-cross.json`.
8. **Empty body.** One-argument lines give an empty reply with status 200. This is the scriptlet default, and it gave fewer errors in section 2.2. Section 2.2 has the article result only for the body `{}`.

**Stages.**

| Stage | Request hosts | List lines | Page domains | Note |
|---|---|---|---|---|
| A1 | The 3 brightline hosts | 2 | 3: cnn.com, discoveryplus.com, hbomax.com | The measured case. |
| A2 | 8 hosts, for example `ads.adthrive.com`, `v.fwmrm.net`, `tvn.adocean.pl` | 8 | 428 (416 from one `ads.adthrive.com` line) | Owner decision 30. Not measured. |
| A3 | 3 hosts: `pagead2.googlesyndication.com`, `googleads.g.doubleclick.net`, `google-analytics.com` | 33 | 47 | Blocked by the gate today. See below. |

- **Why A3 is separate.** The table is text inside a `.js` file. The gate fails any packed `.js` file that holds a tracker name such as `googlesyndication` (`scripts/release-gate.sh`, the scan after "Ad-network / tracker names"). A3 needs a gate exemption for the table block. Do not hide the names with an encoding.
- **Where the table lives.** A page-world script has no `chrome.*`, and the manifest has no web-accessible resources. Thus the table is inside the script file, between the markers `/*FAKE-REPLY-TABLE-START*/` and `/*FAKE-REPLY-TABLE-END*/`. `src/guards/popups.js` holds its domain data the same way.
- **Curated input.** `scripts/fake-reply-sources.json` (new) lists each accepted list line as text, with its list name. A person adds a line after a look at the site.
- **Generator.** `scripts/build-fake-replies.mjs` (new, Deno, local files only):
  - It reads the curated input and three committed files: `src/rules/general-network.json`, `src/rules/threat-network.json` and `src/rules/packed-cross.json`.
  - It imports `src/settings/features.js` for the stream-site list. No second copy of that list exists.
  - It applies rules 1 to 7 and writes the table block.
  - With the list cache present, `--check-lists` reports a curated line that the lists no longer hold. The cache is not in git, so CI does not run this mode.
- **Not refreshed.** The list refresh does not change the table. Only a reviewed release can. Cost: the table does not follow a list `@@` exception that comes after the pack, until the next release. The result is an over-block of one call on one site, not a leak. The user remedy is **Allow this site**.

### 2.5 The script

`src/guards/fake-replies.js` follows the page-world rules of `CONVENTIONS.md` section 6. The prototype does not: it sets a marker property on each request object and a marker attribute on the page.

1. The file is one `(() => { ... })();`. It adds no global name and uses no `chrome.*`.
2. It captures the built-ins at the top, before any page script runs. The built-ins are `fetch`, the `XMLHttpRequest` methods, `URL` and its getters, `Response`, `Promise`, `Reflect.apply`, `setTimeout`, `Event` and `WeakSet`.
3. It finds the page host. For an `about:blank`, `srcdoc` or `blob:` frame it uses the inherited origin, as `src/settings/flags.js` does.
4. It looks up the page host and each parent domain in the reply table. The lookup uses objects without a prototype.
5. **No entry: the script stops.** It installs no wrapper, asks for no port and adds no listener. This is the case on almost every site.
6. With an entry, the script takes the private flag port and installs the wrappers. The switch value starts as off.
7. Each wrapped call reads the switch at call time.
   - Switch off, a host that is not listed, or a scheme other than `http` and `https`: the script calls the native function. The arguments do not change.
   - Switch on and a listed host: the script gives the fake reply.
8. **Fake `fetch`.** A resolved promise with a `Response`: status 200, empty body.
9. **Fake `XMLHttpRequest`.** A `WeakMap` holds the fake state of each faked request. `send()` sends `loadstart`. After a timer, the request shows `readyState` 2 and then 4, status 200 and an empty text. The script sends `readystatechange` (2), `progress`, `readystatechange` (4), `load` and `loadend`. A second `send()` throws `InvalidStateError`. `abort()` sends `readystatechange`, `abort` and `loadend`, then shows `readyState` 0. The order follows the XMLHttpRequest standard; UNVERIFIED in Chrome.
10. **Fail-open.** An internal error calls the native function. The request then goes to the network, and the DNR block stops it.
11. The script counts nothing, stores nothing and sends nothing. It sends no ping for the toolbar dot.

### 2.6 The switch and the flags

**How the existing guards get their switches.** `src/settings/flags.js` runs in the isolated world on the same pages. It reads `settings` and `siteOverrides` from `chrome.storage.local`. `GeckoFeatures.resolve()` in `src/settings/features.js` gives the state of each feature for the page host. `flags.js` sends the states of the ids in `PAGE_FLAGS` over a private `MessagePort`. The page cannot read or write that port. A storage change sends new states at once.

**Changes for Part A.**

- **Feature entry.** `{ id: "fakeReplies", label: "Answer some blocked ad requests in the page", layer: "main", default: <decision 27>, apply: "live", perSite: true, sites: ["ordinary"], scripts: ["src/guards/fake-replies.js"] }`.
- **`perSite: true` is required.** `resolve()` applies **Allow this site** only to per-site features. No `keepOnAllow`: an allowed site gets no fake reply.
- **Flag value.** `flags.js` sends `fakeReplies` as true only when `resolve()` gives true for `fakeReplies` and for `network`. Without the network block there is nothing to replace. The general switch off makes both false.
- **Off until the port says on.** `popups.js` does the same. Reason: the storage read takes time. A script that is on by default would fake a call on an allowed site before the flag arrives. This is a new exception to the rule "a feature stays on until a flag says off" in `CONVENTIONS.md` section 6.
- **Before the flag arrives.** Calls go to the network. The DNR block stops them, or the allow rule lets them pass. The loop can run for that short time (UA2).
- **Not in the popup `FIXABLE` list** (owner decision 28). A change there changes the **Fix this site** steps and the popup tests.
- **Stream sites.** The script never runs there: the manifest entry excludes them, and `test/settings.test.js` checks the exclusion.
- **Threat hosts.** No table entry names one (section 2.4, rule 5).
- **Storage.** No new key. `settings.features.fakeReplies` is in the existing `settings` object.

### 2.7 On by default?

Recommendation: **on by default, with the stage A1 table only**, after the owner's run in real Chrome passes on cnn.com (owner decision 27).

- For: the fault is measured, and it costs CPU time for every user on that page. An opt-in switch leaves the loop for most users.
- For: no permission, no new address that a site can probe, and no leak path. Every gap ends at the DNR block.
- For: stage A1 acts on 3 page domains and 3 request hosts that are blocked today.
- Against: the script changes `fetch` and `XMLHttpRequest` on those pages for every user. A defect in it reaches all users of those pages.
- Against: the measurement covers one page of one site, in headless Chrome for Testing. No run covers discoveryplus.com or hbomax.com.
- Remedies for a user: the switch on the settings page, and **Allow this site**.
- A default is an owner decision (`CONVENTIONS.md` section 9). Each widening of the table is a new decision (decision 30).

### 2.8 Tests

**Deno tests** (source text with fake globals, as `test/guards.test.js` does):

- `test/fake-replies.test.js`, the script:
  - on a page with no entry, `fetch` and the `XMLHttpRequest` methods are unchanged;
  - switch off: the native function gets the call;
  - switch on and a listed host: the native function gets no call, and the reply has status 200 and an empty body;
  - a subdomain of a listed host matches; bare `brightline.tv` and a look-alike such as `xbrightline.tv` do not;
  - the script reads a relative address, a `URL` object and a `Request` object correctly;
  - an internal error calls the native function;
  - built-ins that the page changes after the script ran do not change the result;
  - a faked request sends `readystatechange`, `load` and `loadend` in this order.
- `test/fake-replies-table.test.js`, the table:
  - the table block equals the generator output for the committed inputs;
  - each request host is under a whole-host block in `general-network.json`;
  - no request host is a threat host, a protected host, a stream host, a never-block host or a captcha host;
  - no page domain is under a stream site;
  - a covered `@@` pair and an entity domain give no entry.
- `test/fake-replies-wiring.test.js`, the wiring (held until the gate patch, section 5):
  - the manifest lists the file only in the guards entry;
  - `flags.js` sends true only with `fakeReplies` and `network` both on, and never in a frame under a stream site;
  - **Allow this site** and the general switch give false;
  - the script starts with the switch off.
- Tests that change: `test/settings.test.js` (`F.IDS`, the list of page-world files), `test/hardening.test.js` (`OWNED_PAGE`), `test/packaging.test.js`.

**Live checks** in `scripts/chrome-live.mjs`, group B (not in CI):

- `B-cnn-fake`: on the cnn.com article, 0 requests to a table host reach the network in 15 s. The article text is at least 90% of the baseline.
- `B-cnn-loop` (exists): no blocked request repeats more than 100 times in 15 s. It fails today and must pass.
- `B-cnn-fake-off`: with the switch off, requests to the table hosts fail with `net::ERR_BLOCKED_BY_CLIENT`. This proves the backstop.
- `F-cnn-fake-allow`: after **Allow this site** on cnn.com, at least one table host answers from its server. No fake reply applies.
- **The error count.** Today the harness counts an error as an extension error when any stack frame is extension code. A page handler that a fake reply calls has such a frame. Change: the harness keeps two lists.
  - A "page error after a fake reply" has page code in the top frame, and every extension frame below it is `fake-replies.js`. The check prints the count and does not fail.
  - Every other error with an extension frame is an extension error. It fails B to F as today. Thus the bar for the other scripts does not change.

## 3. Part B: stand-in files (DNR redirect)

### 3.1 What Part B gives after Part A

- A **stand-in file** is a harmless file of the extension. The files are an empty script, empty JSON, empty text, small images and short silent media. Later stages add uBlock Origin shims such as `google-ima.js`.
- A **stand-in rule** is a DNR `redirect` rule with `extensionPath`. Chrome serves the stand-in file instead of an error. This is the DNR form of the uBlock Origin options `redirect=` and `redirect-rule=`.
- Today Adgecko drops all 767 list filter lines that carry these options (section 3.6).
- Part A already covers the brightline case. Part B adds what a page-world script cannot answer: script tags, images and media.
- Part B costs an optional all-sites permission, a `web_accessible_resources` entry and the leak hazard. Owner decision 31 decides if and when to build it.
- The feature is opt-in and off by default.

### 3.2 Measured facts and UNVERIFIED items

**Measured (prototype build, headless Chrome for Testing 155, cnn.com, 2026-11-28).**

1. Rule: priority 1000, `requestDomains` `brightline.tv`, `xmlhttprequest`, redirect to `/src/stand-ins/noop.json`. `web_accessible_resources`: `src/stand-ins/*` for `<all_urls>`.
   - With host permission `*.brightline.tv` only: no redirect. The request and `events.brightline.tv/track` reached the server.
   - With no extra host permission: the same result. The content scripts match all sites, but that access does not count for a DNR redirect.
   - With host permissions `*.brightline.tv` and `*.cnn.com`, rule on `cdn-media.brightline.tv`: Chrome served the file. 2 requests. No loop.
2. A redirect rule that Chrome cannot apply still outranks the priority-1 block. Chrome does not fall back to the block. The request **reaches the real server**. This is the **leak hazard**.
3. No run used the permission model of this plan (an optional grant at run time). That it makes the redirect apply is UNVERIFIED.

**Read from Chromium code or the Chrome documents, not run (UNVERIFIED in a run).**

- `composite_matcher.cc` takes the one highest-priority action across the rules of the extension. It drops a redirect when access is not Allowed. It does not use the lower block.
- For a sub-resource, Chrome needs access to the request address and to the initiator (`web_request_permissions.cc`). For `main_frame` and `sub_frame` it checks the request address only.
- An optional host that was never granted is Denied, not Withheld (`permissions_manager.cc`). Thus a grant for the page host only leaks.
- A redirect needs the target file in `web_accessible_resources`. Chrome compares `matches` with the initiator.
- Chrome applies `use_dynamic_url` to DNR redirect targets. An open Chromium report describes a way around `use_dynamic_url` through DNR redirects: https://issues.chromium.org/issues/513184498 (state UNVERIFIED).
- At the same priority, block beats redirect. Thus a redirect needs a higher priority than the block. That is the case where the leak can happen.
- A redirect rule is an "unsafe" rule. Chrome allows 5,000 session rules.
- Chrome clears session rules at a browser restart and at an extension update or reload. The worker comment "Session rules die with the browser and on extension update" says the same.

**Not known (UNVERIFIED).** PR 5 must measure U1 to U4, U8 and U11 to U14.

| No. | Question | Why it matters |
|---|---|---|
| U1 | Do `permissions.contains` and `permissions.request` for `http://*/*`, `https://*/*` return true **before** any grant, because the content scripts already match all sites? | If yes, the worker cannot detect missing access, and the leak comes back. This blocks Part B. |
| U2 | Does a `use_dynamic_url` entry send `Access-Control-Allow-Origin` for an `XMLHttpRequest` or `fetch` stand-in? Chromium `extension_protocols.cc` suggests it does not. | Without the header, the page gets an error, as with a block. |
| U3 | Does a change in chrome://extensions **Site access** ("On click", "On specific sites") fire `permissions.onRemoved`? Does `permissions.contains` then return false? | If not, the rules stay on while access is limited, and requests leak. |
| U4 | Does an update that adds only `optional_host_permissions` and `web_accessible_resources` show a prompt or disable the extension? | The update experience of every user. |
| U5 | Does a credentialed request (`withCredentials`) accept the stand-in? Chrome sends `*` with no `Access-Control-Allow-Credentials`. | Some pages may fail as with a block. Not a leak. |
| U6 | Do narrower `matches` work? Which MIME type does Chrome send for `.json`, `.mp3`, `.xml`? | Fingerprinting and page behaviour. |
| U7 | Does a page CSP stop a redirected script? Does `noop-1s.mp4` play under range requests? | Worst case is the same as a block. |
| U8 | Can a page read the per-session address id of `use_dynamic_url` from `fetch().url`, `xhr.responseURL`, a resource-timing entry or a service worker? | The id is the same on all sites for one browser session. If a page can read it, two sites can link one user. |
| U9 | Enterprise policy hosts (`runtime_blocked_hosts`), incognito, and opaque initiators. | Possible leak paths that no code control closes. |
| U10 | Store review time for an optional all-sites permission. | Release timing. |
| U11 | A site on the user's list of restricted sites, and "Can't read and change site data" from the toolbar menu. Do `contains` and `onRemoved` show it? | Chrome denies access on that page. Chrome drops the redirect, and the request leaks there. |
| U12 | Which resource types can Chrome redirect to an extension file? | A matched redirect that Chrome cannot apply leaks, also with the full grant. |
| U13 | Does a session rule with `redirect` and `extensionPath` behave as the measured rule did? Does Chrome clear it at restart, update, and disable and enable? | Section 3.3 depends on it. |
| U14 | Does `permissions.remove` work for patterns that equal the content-script matches? Chrome may refuse to remove required hosts. | The off sequence in section 3.3. |

**Note on U1 and U4: the install warning.** The content scripts already match all sites. `docs/STORE-REVIEW-NOTES.md` says that Chrome counts these matches as host access and shows "Read and change all your data on all websites" at install. Thus `optional_host_permissions` for all sites may add no new warning. Then the update shows no prompt (U4, good), and `permissions.request` may show no prompt at all. The same overlap is the danger of U1: Chrome may report the access as held when the redirect still fails. All of this is UNVERIFIED.

### 3.3 Permission model

- **Manifest.** Add `"optional_host_permissions": ["http://*/*", "https://*/*"]`. Do not change `host_permissions`. They stay the list hosts.
- **Why optional and not required.** A granted optional permission gives the worker the same cross-origin `fetch` access as a required one. The difference is for users who do not opt in: their worker gets no new access. A required permission also does not stop the leak, because the user can still limit Site access.
- **One pattern everywhere.** The manifest, `permissions.request`, `contains` and `remove` use the constant `STAND_IN_ORIGINS` in `src/general/stand-ins.js`.
- **No per-site grant.** A per-site grant leaks (section 3.2). Any partial grant counts as "no access".
- **How the user turns it on.**
  1. On the settings page, the user ticks **Stand-in files**.
  2. The click handler calls `chrome.permissions.request({ origins: STAND_IN_ORIGINS })` in the same user gesture.
  3. If Chrome returns true, the page saves `settings.features.standIns = true`.
  4. If Chrome returns false or throws, the page un-ticks the box and saves nothing.
- **How the user turns it off.**
  1. The page saves `settings.features.standIns = false`.
  2. The page sends `{ source: "adgecko-general", type: "standInsOff" }`. The worker removes the stand-in rules and answers after the removal ends.
  3. After that answer, the page calls `chrome.permissions.remove({ origins: STAND_IN_ORIGINS })` (owner decision 37).
  4. If no answer comes, the page does not remove the access, and it shows an error.
  5. If `remove` throws (U14), the switch stays off. The page says that the access is still held. It shows no error that blocks the user.
- **When the access is missing or revoked.** The switch stays on. The effective state is "off: no site access". No stand-in rule exists, and the normal block applies. The page shows the reason and a **Give access** button.
- **Storage keys.**
  - `chrome.storage.local`, `settings.features.standIns`: the user switch, default `false`. It is in the existing feature registry. No new local key.
  - `chrome.storage.session`, `standInsState`: `{ on, reason, at }`. `reason` is one of `"on"`, `"switch-off"`, `"no-access"`, `"network-off"`, `"paused"`, `"error"`. The worker writes it. The settings page reads it.
- **Feature entry.** `{ id: "standIns", label: "Stand-in files", layer: "dnr", default: false, apply: "live", perSite: false, sites: ["ordinary"] }`. It is not in the popup `FIXABLE` list.

### 3.4 Rules, ids, priority, and the leak hazard

**Session rules from a packed file (owner decision 42).** The first draft used a static ruleset that the worker turns on. This plan uses session rules.

- The release holds the rules in `src/rules/stand-ins-network.json`. No manifest ruleset names this file. Thus `rule_resources` does not change, and the gate's ban on static redirect rules stays as it is.
- The worker reads the file and adds the rules with `updateSessionRules`, only after the access check.
- Why: Chrome clears session rules at each browser start, update and reload (U13). Thus no stand-in rule exists before the worker checks the access. An enabled static ruleset survives a restart, and it can be on with no access.
- The other reasons for a static ruleset still hold. The gate checks every rule in the packed file. The rules take nothing from the dynamic budget of the threat tier. The list refresh cannot add a redirect rule.
- Cost: the worker needs a shape check at run time (C10). The feed uses up to 4,500 of the 5,000 session rules. All stages together give about 254 stand-in rules (estimate of the lists report).
- **Rule ids.** Ids 1 to 999 in the packed file. The id of the session rule is 960,000 plus that id. This range is free. The feed range (700,001 to 704,500) and the dynamic ranges do not overlap it.
- **Priority 1000 for every stand-in rule.**

| Rule | Priority | Effect on a stand-in |
|---|---|---|
| List blocks, list `@@` allows | 1 | The stand-in wins (C8 and C9 handle the allows) |
| **Stand-in redirect** | **1000** | |
| Allow this site | 10,000 | The stand-in does not apply on an allowed site |
| Hard excludes (YouTube, Kick frames, Twitch, video CDNs) | 2,000,000 | The stand-in does not apply |
| YouTube doubleclick block | 2,000,001 | The block wins |
| Threat blocks, signed feed | 2,000,010 | The block wins |
| Allow this domain | 2,000,020 | The allow wins |
| List-download allow | 3,000,000 | Not affected |

- A test asserts `1 < STAND_IN_PRIORITY < 10000 < 2000000 < 2000010`.
- Two filters for the same address and page can name different files (13 such pairs). The generator keeps one file for each pair by a fixed order. A test locks it.

**The hazard.** A stand-in rule has a higher priority than the block. When Chrome cannot apply the redirect, it does nothing with the request. The request reaches the tracker. A stand-in rule without access is worse than no rule.

**Controls.** Each one is required.

| No. | Control |
|---|---|
| C1 | No rule at start. Stand-in rules are session rules, and the manifest has no stand-in ruleset. Gate check G1. |
| C2 | The worker adds the rules only when all are true: `settings.enabled`, `features.network`, `features.standIns`, and `permissions.contains({ origins: STAND_IN_ORIGINS })`. It adds them last, inside `dnrExclusive`. |
| C3 | A stale "on" cannot win. Each off event and each settings change increases a counter. The "on" section reads the counter at its start and again just before the add. If the counter changed, it stops. It also calls `contains` again just before the add. After the add, it reads the rules back and removes them if a condition no longer holds. Reason: a section that passes the 120 s limit of the queue can wake late and write. |
| C4 | `permissions.onRemoved` and `onAdded` listeners at the top level of the worker. On a removal, the worker removes the stand-in rules **at once, outside the queue**. Then it queues a full check. Reason: `dnrExclusive` runs one section at a time, and a section can hold it for up to 120 s. A removal of this id range is safe to repeat, and only the stand-in code writes this range. |
| C5 | A cross-check at each worker start (top-level code), `runtime.onInstalled`, `runtime.onStartup`, each `gecko-refresh` alarm, and each `settings` change. Disable and enable fires neither `onStartup` nor `onInstalled`, so the top-level run is required. |
| C6 | Fail closed. An error or a rejected promise in the check removes the rules. If the removal call fails, the worker tries again. It writes `reason: "error"`, and it tries again at each worker start and alarm. The settings page then tells the user to restart the browser, which clears session rules. |
| C7 | The block underneath stays. The generator emits a rule only when a whole-host block for each request domain is in the packed `general` ruleset. The worker never removes or narrows a block for a stand-in. In dynamic list mode `general` stays on. |
| C8 | No stand-in where a packed list `@@` exception covers the same host. In uBlock Origin an exception also cancels the redirect. |
| C9 | Refreshed exceptions. Before each add and after each list refresh, the worker compares the refreshed `@@` hosts with `src/rules/stand-ins-meta.json`. It leaves out each covered rule. It leaves out the whole merged rule on purpose, also when the exception names one page domain only. |
| C10 | Fixed targets. The only action is `{ "type": "redirect", "redirect": { "extensionPath": "/src/stand-ins/<name>" } }`. `<name>` must be in a fixed table in code. No `url`, `regexSubstitution` or `transform`. A list gives only a token. An unknown token, or a token with `/`, `..`, `?`, `#`, `:` or `%`, drops the stand-in. The generator, gate check G2 and a worker check before each add all enforce this. |
| C11 | A narrow scope on each rule. `requestDomains` is required. `resourceTypes` is required and holds only types from an allow-list: `script` and `xmlhttprequest` in stage 1; `image`, `media` and `stylesheet` later, each only after PR 5 measured it (U12). Never `main_frame`, `sub_frame`, `other`, `ping`, `websocket` or `object`. `excludedInitiatorDomains` holds the stream sites. |
| C12 | The switch follows the general switch and the network switch. The order is fixed: the worker removes the stand-in rules **before** it turns `general` off or deletes the dynamic list rules. A test checks the order. |
| C13 | A live leak test before each release that touches stand-ins (section 5, check group H). |

**Residual leaks that no control closes.**

- The time between a revocation and the end of the removal call. It is one API call (C4). Its length is UNVERIFIED.
- A site that the user restricts for extensions, or sets from the toolbar menu (U11). If PR 5 shows a leak there with no signal, Part B does not ship, or the owner accepts it as a documented leak.
- Hosts that enterprise policy blocks (U9). Chrome denies access there, but `contains` may still say true.
- Incognito and opaque initiators (U9).
- Any case where U1 or U3 turns out badly. Then Part B does not ship until a reliable signal exists.

`docs/permissions-and-privacy.md` must name the residual leaks.

### 3.5 The stand-in files

Folder `src/stand-ins/`. Own files go at the top level. Copied uBlock Origin files come later in `src/stand-ins/ubo/`, with the upstream file names.

| Resource (aliases) | File | Bytes | Source | Licence | Stage |
|---|---|---|---|---|---|
| noop.json (noopjson) | `noop.json`, content `{}` | 2 | Own | GPLv3 (project) | 1 |
| noop.txt (nooptext) | `noop.txt`, one newline | 1 | Own | GPLv3 | 1 |
| noop.js (noopjs, abp-resource:blank-js) | `noop.js`, empty strict-mode function | about 40 | Own | GPLv3 | 1 |
| 1x1.gif (1x1-transparent.gif) | `1x1.gif` | 43 | Own | GPLv3 | 2 |
| 2x2.png, 32x32.png | own transparent PNG, no metadata | under 100 | Own | GPLv3 | 2 |
| noop.css | `/* */` | 6 | Own | GPLv3 | 2 |
| noopvast-2.0, -3.0, -4.0; noop-vmap1.0.xml | `<VAST version="N"></VAST>`; empty VMAP | under 100 | Own | GPLv3 | 2 |
| noop-1s.mp4 (noopmp4-1s) | `ubo/noop-1s.mp4` | 3,753 | uBlock Origin 1.77.4 | GPLv3 (upstream repository) | 2 |
| noop-0.1s.mp3 (noopmp3-0.1s) | `ubo/noop-0.1s.mp3` | 813 | uBlock Origin 1.77.4 | GPLv3 | 2 |
| googlesyndication_adsbygoogle.js | `ubo/googlesyndication_adsbygoogle.js` | 4,217 | uBlock Origin 1.77.4 | GPLv3 | 3 |
| googletagservices_gpt.js | `ubo/googletagservices_gpt.js` | 5,162 | uBlock Origin 1.77.4 | GPLv3 | 3 |
| amazon_apstag.js | `ubo/amazon_apstag.js` | 1,974 | uBlock Origin 1.77.4 | GPLv3 header; it names a Mozilla source (origin UNVERIFIED) | 3 |
| google-analytics_analytics.js (googletagmanager_gtm.js) | `ubo/google-analytics_analytics.js` | 3,695 | uBlock Origin 1.77.4 | GPLv3 | 3 |
| google-ima.js (google-ima3) | `ubo/google-ima.js` | 14,911 | uBlock Origin 1.77.4, from a Mozilla webcompat shim | **MPL-2.0** | 3 |

- Not shipped: `noop.html` (a frame document; C11 forbids `sub_frame`), `nofab.js`, `chartbeat.js`, `fingerprint2.js`, `prebid-ads.js`, `gemius`.
- Stage 1 needs only `noop.json`, `noop.txt` and `noop.js`. All three are own files.
- Each file must match its pin in `scripts/stand-in-pins.json` byte for byte. A test checks it.
- **Pin file.** A new `scripts/stand-in-pins.json`. Do not use `scripts/vendor-pins.json`: the Twitch update script writes that file whole. For each file: `origin` (`own`, `ubo`, `mozilla-via-ubo`), upstream path, tag, commit, SHA-256, bytes, licence, aliases.
- **uBlock Origin version.** One tag for all copied files: 1.77.4. The YouTube layer stays at 1.75.0. Owner decision 35.
- **Licence files.** They stay outside `src/stand-ins/`, so they are not web-accessible and gate check G7 holds.
  - Stage 1 has only own files and needs no new licence file.
  - Stage 2 adds `src/vendor/LICENSE-stand-ins.md`. It names the upstream tag and points to `src/vendor/LICENSE-uBlock-GPLv3.txt`.
  - Stage 3 adds `src/vendor/LICENSE-MPL-2.0.txt` for `google-ima.js`.
  - Both go into `EXTRA_REQUIRED` in `scripts/lib/package_files.py`. Add one line to `docs/credits.md`.
- **Names of persons.** Write no new name. The copied files keep their upstream licence header, which holds the author's name. The same header is already in `src/vendor/ubo-youtube.js`. Whether `scripts/privacy-check.py` accepts it in a new file is UNVERIFIED.
- **Shims are a separate class.** The page-world rules in `CONVENTIONS.md` section 6 do not fit them: shims add globals such as `googletag` by design.
  - A test fails if an own stand-in file contains a forbidden word. The words are `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`, `eval`, `new Function`, `import(`, `importScripts`, `document.cookie`, `localStorage`, `postMessage`, `chrome.` and a URL literal.
  - For a copied shim, the pin file names each word that the list finds as a known hit. Which words the shims contain is UNVERIFIED.
  - A person reviews each shim (decision 35).

### 3.6 List converter changes

**Counts.** 767 filter lines match `redirect=` or `redirect-rule=` (737 in `adguard_base.txt`). Parsed as options, there are 768: 764 block-side filters and 4 `@@` exceptions. All counts in this section are from the lists report. The generator must count them again.

**Where the change goes.** A new generator `scripts/build-stand-in-rules.mjs` (Deno), modelled on `scripts/build-threat-rules.mjs`.

- It reads local files only: the list cache, and the committed `src/rules/general-network.json` and `src/rules/threat-network.json`.
- It imports `src/general/filter-options.js` and `src/settings/features.js`. Thus it uses the same option parser and the same stream-site list as the extension.
- It writes `src/rules/stand-ins-network.json` and `src/rules/stand-ins-meta.json`.
- `scripts/pack-filter-lists.py` can run it at the end of a pack. A run of the generator alone does not start a list repack.
- **Same snapshot.** The list cache must be the snapshot that produced the committed `general-network.json`. The meta file records the snapshot date of both, and the generator stops when they differ.
- **What CI can test.** The shape of the committed rules, the block coverage against `general-network.json`, and the line fixtures. CI cannot rebuild the file, because the list cache is not in git.
- `convert_line` and `convertLine` do not change. The block rules stay byte-identical. `test/packer-options.test.js` stays: `$redirect=` still gives no block.
- The list refresh makes no stand-in rules.

**Which filters convert.**

| Bucket | Filters | Stage 1 | Later |
|---|---|---|---|
| C: the target host is whole-blocked today | 536 | Host form `\|\|host^$…` only | Stage 2 adds `\|\|host/path` as `urlFilter` |
| D: narrowable to blocked subdomains (brightline) | 23 | Yes, with `requestDomains` narrowed | |
| E: `redirect=` on a host not blocked today | 122 | No | Owner decision 39 |
| F: `redirect=` with no host (path, any address, regex) | 37 | No | No |
| G: `redirect-rule=` on a host not blocked | 4 | No | No |
| B: `redirect-rule=` with no host | 26 | No | Never (DNR has no "only if blocked") |
| A: entity domains (`name.*`) | 16 | Keep only the concrete domains | |

**Stage 1 size.** Stage 1 takes the host-form filters in buckets C and D that use `noop.js`, `noop.txt` or `noop.json`. The lists report counts 47 of them. The two research reports give different totals for host-form filters (70 and 74). PR 6 must count again. The test locks the count that the first build gives.

**Rules for the converter.**

1. **Only where Adgecko blocks anyway.** Each request domain must be under a whole-host block in the packed `general` ruleset. Otherwise the converter narrows the domains to the blocked subdomains, or drops the filter.
2. **`redirect=` and `redirect-rule=` give the same rule.** Because of rule 1, every stand-in replaces a block that exists.
3. **Resource types from the allow-list only (C11).** The converter removes every other type. If no type is left, it drops the filter. It also drops filters with `$document`, `$popup` or `$all`.
4. **Never threat hosts.** Stand-ins come only from the ordinary ad and tracker lists. The converter skips the threat lists and the signed feed. It drops a filter if a request domain is in the packed threat set or under a protected host.
5. **Never protected hosts.** The converter applies `NEVER_BLOCK_SUFFIXES`, the captcha list and the public-suffix checks. `imasdk.googleapis.com` is the one exception: it is blocked today (`NEVER_BLOCK_EXCEPTIONS`). Its stand-in comes only in stage 3.
6. **Exceptions always win (C8).** The converter drops a stand-in whose host or scope a list `@@` filter covers. This holds also for a filter with `$important`. For blocks, `$important` beats an exception. For stand-ins it does not. The result is fewer stand-ins, never a leak or a new block.
7. **Options.** `$domain=` becomes `initiatorDomains` and `excludedInitiatorDomains`. `$3p` and `$1p` become `domainType`. `denyallow` becomes `excludedRequestDomains`. `important` is a known option: the converter ignores it, as `filter-options.js` does today. Any unknown option drops the filter.
8. **Merge.** Filters with the same file, pattern, types, party and excluded domains merge into one rule. A filter with `$domain=` never merges with one without it.
9. **Fixed target table (C10).** The table holds only the files of the current stage.

**Example rule (stage 1).** From `adguard_base.txt`: `||brightline.tv^$3p,xhr,redirect-rule=noop.json`.

```json
{
  "id": 1,
  "priority": 1000,
  "action": { "type": "redirect", "redirect": { "extensionPath": "/src/stand-ins/noop.json" } },
  "condition": {
    "requestDomains": ["cdn-media.brightline.tv", "events.brightline.tv", "services.brightline.tv"],
    "resourceTypes": ["xmlhttprequest"],
    "domainType": "thirdParty",
    "excludedInitiatorDomains": ["twitch.tv", "youtube.com", "kick.com"]
  }
}
```

- The three request domains are the whole-blocked subdomains in `general` today (rules 1386 and 740). The test reads them from `general-network.json`, not from this example.
- This example shows a short `excludedInitiatorDomains`. The full value is the stream-site list.
- This rule has no `initiatorDomains`. It needs access to every page host. That is why only the full grant works.
- Part A answers the same calls in the page first. This rule then matches only where Part A is off.

**Stage 2** adds `||host/path` as `urlFilter`: the generator, `scripts/merge-dnr-rules.py` and the parity fixture. Only paths on whole-blocked hosts convert.

### 3.7 web_accessible_resources and fingerprinting

- **Entry.** Exactly one. `resources` lists each stand-in file by its exact name, with no glob. `matches` is `["<all_urls>"]`.
- **Why `<all_urls>`.** It is the measured value. Narrower values are UNVERIFIED (U6).
- **It ships with the switch.** The entry goes into the manifest in the same PR as the worker and the switch (PR 7), not earlier. An entry without the feature gives every user a probe address and no benefit.
- **`use_dynamic_url` is an open choice (owner decision 36).**
  - Without it, any site can fetch `chrome-extension://<store id>/src/stand-ins/noop.json` and learn that Adgecko is installed. This holds for every user, also with the switch off.
  - With it, Chrome refuses the fixed address (UNVERIFIED, and see the Chromium report in section 3.2).
  - With it, the response may lose its CORS header (U2). Then an `XMLHttpRequest` stand-in fails, as a block does.
  - With it, a page may read the per-session address id (U8). The stage 1 rule has no `initiatorDomains`, so any site can start a request that gets the redirect. The id would then link one user across sites, for users who opted in. That is worse than "Adgecko is installed".
  - PR 5 measures U2 and U8 first. Do not call `use_dynamic_url` the privacy fix before that.
- **What stays visible.** A page can see that a response came from an extension. A shim shows "a blocker of the uBlock Origin type". A block is also visible, through `onerror`.
- **Only stand-in files.** No page, icon or settings file is web-accessible. Gate check G6 enforces this.

## 4. Owner decisions needed

PR 1 adds these to `TODO.md` section 2. The numbers continue after 25. The header line of that table says that the numbers are those of `docs/review-2026-11-16/RESULTS.md`. PR 1 changes that line to say that numbers from 26 on belong to this document.

**Part A**

| No. | Decision | Recommended answer | Cost |
|---|---|---|---|
| 26 | Change the frozen `scripts/release-gate.sh` for Part A: `docs/proposals/gate-fake-replies.patch` (section 5, PR 1). | Yes. | A new packed file. The gate text that tests read changes. |
| 27 | Fake replies on by default. | Yes, with the stage A1 table only, after the owner's run in real Chrome passes on cnn.com. | Every user gets a script that changes `fetch` and `XMLHttpRequest` on 3 sites. A defect reaches all users of those sites. No run tested discoveryplus.com or hbomax.com. |
| 28 | Put `fakeReplies` in the popup `FIXABLE` list. | No, for stage A1. | A user can turn it off for one site only with **Allow this site**. A yes changes the **Fix this site** steps and the popup tests. |
| 29 | Reply body for one-argument lines. | Empty body, the scriptlet default. | 4 errors in the cnn.com ad code (8 with `{}`). The article result exists only for `{}`. PR 3 checks the empty body. |
| 30 | Widen the reply table. Stage A2: 8 hosts, 428 page domains. Stage A3: 3 hosts, 47 page domains. | A2: yes, after stage A1 ran in a release, with a live check of a sample of the sites. A3: not now. | A2: a table of about 10 KB in a script that every ordinary page parses; 428 sites that no run tested. A3: a gate exemption for tracker names in the table block. |

**Part B**

| No. | Decision | Recommended answer | Cost |
|---|---|---|---|
| 31 | Build Part B after Part A? | Run the measurement (PR 5) now; it ships nothing. Decide on PR 6 and later after the PR 5 result and one release with Part A. | Without Part B, script, image and media stand-ins and the shims stay out. With it: the costs of decisions 32 to 41. |
| 32 | Change the frozen gate for Part B: `docs/proposals/gate-stand-ins.patch` (section 5, PR 6). | Yes, but only after PR 5 settles U1, U3 and U11. | A larger gate. Tests that read the gate text change. |
| 33 | Add `optional_host_permissions` `http://*/*`, `https://*/*`. This reverses a hard rule of the gate: "no optional permissions of any kind (they could be requested later without a new install-time warning)". `CONCERNS.md` records the same rule. | Yes, optional hosts only, never `optional_permissions`. The answer to the rule's reason: the gate fixes the exact pattern, and the only request is in the click handler of the settings page. | A later request with no new warning becomes possible for this one pattern. Whether Chrome shows a prompt at the request is UNVERIFIED (note in section 3.2). Store review may take longer (U10). |
| 34 | Stand-in files off by default. | Off. The user turns it on in settings. | Few users get stand-in files. |
| 35 | Copy uBlock Origin files (media in stage 2, shims in stage 3). | Yes. Copy byte for byte from 1.77.4, with the pin file, a weekly drift job, and a person's review at each update. Keep the YouTube layer on 1.75.0 for now. | Two upstream tags in the repository. About 30 KB of page code in five shims. `google-ima.js` is MPL-2.0. |
| 36 | `use_dynamic_url`. | Decide after PR 5 measured U2 and U8. If a page can read the per-session address id: ship without `use_dynamic_url`, or do not ship Part B. | Without it: any site can detect Adgecko for every user. With it and a readable address id: sites can link a user who opted in, for one browser session. |
| 37 | When the user turns the switch off, also call `permissions.remove`. | Yes, if U14 allows it. | The user must grant again to turn it on. |
| 38 | Tracker-name scan of the gate for the shims. Three shims contain tracker names (google-ima.js 5 lines, adsbygoogle 1, gpt 1). | An exemption for each file, by path and SHA-256 from the pin file. No stripped copies. | A gate exemption. A stripped copy is not byte-identical and has no clean pin. |
| 39 | Bucket E: `redirect=` on hosts that Adgecko does not block today (122 filters). | No. This feature never adds a block. | 122 filters stay dropped. |
| 40 | Exclude the stream-site pages from every stand-in rule. | Yes. Twitch has only a `requestDomains` allow and runs the frozen vendored script. | Stand-ins do not help on stream pages. |
| 41 | `google-ima.js` on `imasdk.googleapis.com` (116 filters). The host is blocked today, under a never-block suffix. | Stage 3 only, after decisions 35 and 38. | 15 KB of MPL-2.0 page code that runs on video sites. |
| 42 | Hold the stand-in rules as session rules that the worker adds from a packed file, not as a static ruleset (section 3.4). | Yes, if U13 holds. | A shape check in the worker at run time. The rules share the 5,000 session rules with the feed. After each browser start, no stand-in applies until the worker ran its check. |

## 5. Work breakdown

**Rules for every PR.**

- A PR passes the three commands in `CLAUDE.md`: the Deno tests, the gate with `VERDICT: CLEAN`, and the privacy check after the commit.
- A PR corrects the codebase map in the same PR.
- **Held changes.** A change that needs a gate change comes in two PRs, as `CONVENTIONS.md` section 9 says.
  - The first PR holds the gate patch in `docs/proposals/`, the code that no manifest key names, and the tests with `ignore: true` and a reason. `CHANGELOG.md` records the held item. It passes CI with the gate of today.
  - After the decision, the second PR applies the patch, changes the manifest and turns the tests on.
- **Why held code passes.** The package holds only the files that `scripts/lib/package_files.py` derives from the manifest, the worker imports and the pages. In repository mode the gate checks only its `REQUIRED` list. `test/packaging.test.js` checks only the derived list. The code scans of the gate read every `.js` file in `src/`, also a held one.
- **Document strings that tests read** (`TESTING.md` section 7). Keep them in each edit:
  - `README.md` and `docs/permissions-and-privacy.md`: "Read and change all your data on all websites", "fresh install downloads the lists at once".
  - `docs/permissions-and-privacy.md`: the heading `### Site access`, `ytStartTimes`, "off by default". Not permitted: "5 to 30 minutes after install".
  - `docs/STORE-REVIEW-NOTES.md`: "host permission justification", "video-swap-new 1.55, vendored unchanged", "call that runs, at line 169", "`getWasmWorkerJs` (line 208)".
  - `docs/how-it-works.md`: the four pack numbers, "plain `$all` filter", "Malware blocking only", ") v1.55, copied unmodified".
  - `docs/credits.md`: "video-swap-new v1.55, MIT".

### Part A

**PR 1: fake replies, held part** (passes CI with the gate of today)

- `src/guards/fake-replies.js` with the stage A1 table. No manifest change.
- `scripts/fake-reply-sources.json` and `scripts/build-fake-replies.mjs`.
- `docs/proposals/gate-fake-replies.patch` for `scripts/release-gate.sh`:
  - `REQUIRED` and `ALLOWED_RE`: add `src/guards/fake-replies.js`;
  - the list of files with no extension API (gate section 4): add the file.
- Tests: `test/fake-replies.test.js` and `test/fake-replies-table.test.js` run. `test/fake-replies-wiring.test.js` waits with `ignore: true`. `test/hardening.test.js`: add the file to `OWNED_PAGE`.
- `TODO.md`: decisions 26 to 42. `CHANGELOG.md`: the held item.
- Codebase map: `STRUCTURE.md` (the new files), `CONVENTIONS.md` section 8 (the generator row).

**PR 2: fake replies, switched on** (after decisions 26 to 29; the owner applies the gate patch)

- `manifest.json`: add the file to the `js` list of the guards entry. Nothing else.
- `src/settings/features.js`: the `fakeReplies` entry. `src/settings/flags.js`: the id in `PAGE_FLAGS`, and the "both on" rule of section 2.6.
- `src/settings.html` shows the new switch through the feature list. No new code path.
- Tests: turn on `test/fake-replies-wiring.test.js`. Change `test/settings.test.js` and `test/packaging.test.js`. Check `test/no-background-fetch.test.js` and the gate's address scan: the file holds the word `fetch` and host names. That both pass is UNVERIFIED.
- Docs: `docs/how-it-works.md` (a new section with the limits of section 2.3), `docs/permissions-and-privacy.md` (what runs in the page; the script sends nothing), `docs/STORE-REVIEW-NOTES.md` (the purpose of the page-world scripts), `docs/credits.md` (the idea comes from the uBlock Origin scriptlets; the script copies no code), `CHANGELOG.md`.
- Codebase map: `ARCHITECTURE.md` sections 2, 10, 12 and 16; `CONVENTIONS.md` section 6 (the file list and the new exception) and section 7.

**PR 3: live checks for Part A**

- `scripts/chrome-live.mjs`: the four checks and the two error lists of section 2.8. `TESTING.md`: the check list.
- **Owner step.** Run group B and F in real Chrome on the PC. Then remove the UNVERIFIED marks that the run proved. Decision 27 takes effect only after this run.

**PR 4: stage A2** (only after decision 30)

- More lines in `scripts/fake-reply-sources.json`, the new table block, and a live check for a sample of the sites.

### Part B

PR 5 ships nothing and can run at any time. PRs 6 to 10 wait for decision 31.

**PR 5: measurement only**

- **Built, headless part run on 2026-12-02.** Results: `docs/proposals/stand-ins-measure-2026-12-02.md`. The owner steps did not run. Main results, headless only, UNVERIFIED on the owner's PC:
  - U1: with `optional_host_permissions` and no grant, `permissions.contains` is `false`. `getAll()` still lists all sites.
  - U13: session rules stayed after a reload, an update of the unpacked copy, and a disable and enable. Only a browser restart cleared them. This differs from section 3.2.
  - U14: `permissions.remove` for the all-site patterns failed before a grant: "You cannot remove required permissions."
  - U8: the page saw the extension id, not the per-session id.
- **Files.** `scripts/stand-in-probe.mjs` (new, not in the zip). `docs/stand-ins-measure-<date>.md` (new). The probe copies the repository to the OS temp folder and changes the manifest of the copy. It never changes the repository manifest.
- **Headless.**
  - U1: on a copy with only `optional_host_permissions`, read `permissions.contains` and `permissions.getAll()` before any grant. Do the brightline requests leak?
  - U2, U5, U6: requests for `noop.json`, with and without `use_dynamic_url`, with and without credentials. Record the response headers and the MIME type.
  - U8: read `fetch().url`, `xhr.responseURL`, the resource-timing entries and a service worker fetch, with and without `use_dynamic_url`.
  - U12: for each type in the allow-list of C11, a blocked host with fixed host permissions. No response may come from the server.
  - U13: the same rule as a session rule. Then a reload, and a disable and enable.
  - A grant for the page host only.
- **Owner steps (headful, on the owner's PC).** `permissions.request` needs a click, and a headless run cannot accept a prompt.
  1. Grant the access. Check that Chrome serves the stand-in file and that the loop is gone. Record whether Chrome showed a prompt.
  2. Set Site access to "On click", then to "On specific sites". Add a site to the restricted list. Set "Can't read and change site data" from the toolbar. The probe logs `onAdded`, `onRemoved` and `contains` after each step, and whether a request leaked (U3, U11).
  3. Call `permissions.remove` (U14).
  4. U4: update an installed 0.3.7 to a build with the two new manifest keys. An unpacked copy cannot show a permission prompt on update. Use an unlisted store test track. A packed build with a local update address needs an enterprise policy on Windows (UNVERIFIED). If neither is possible, U4 stays UNVERIFIED and goes to section 6, R9.
- **Done when.** U1, U2, U3, U8 and U11 to U14 have an answer, and U4 has an answer or a recorded reason. If U1, U3 or U11 is bad, stop and bring the result to the owner.

**PR 6: stage 1 files and generator, held part** (passes CI with the gate of today)

- `src/stand-ins/noop.json`, `noop.txt`, `noop.js`. `scripts/stand-in-pins.json`.
- `scripts/build-stand-in-rules.mjs`. `src/rules/stand-ins-network.json` and `src/rules/stand-ins-meta.json` (generated, with `*_at_utc`). No manifest change, so the package does not change.
- `src/general/stand-ins.js` (pure, no extension API): `STAND_IN_ORIGINS`, `STAND_IN_PRIORITY`, `effectiveState(settings, hasAccess)`, `coveredRuleIds(meta, allowHosts)`, `ruleShapeOk(rule)`.
- `docs/proposals/gate-stand-ins.patch`, one patch:
  - `ALLOWED_MANIFEST_KEYS`: add `web_accessible_resources` and `optional_host_permissions`.
  - Keep the ban on `optional_permissions`. Allow `optional_host_permissions` only when it equals `["http://*/*", "https://*/*"]`.
  - The ban on `redirect` in static rulesets does not change. `modifyHeaders` stays forbidden everywhere.
  - `REQUIRED` and `ALLOWED_RE`: the three stand-in files, the two rule files and `src/general/stand-ins.js`.
  - The namespace table: add `permissions` for `src/general-background.js` and `src/settings.js`. Add `src/general/stand-ins.js` to the files with no extension API.
  - New checks on `src/rules/stand-ins-network.json`:
    - G1: no manifest ruleset names the file, and every rule in it is a `redirect`.
    - G2: `action.redirect` has exactly one key, `extensionPath`, under `/src/stand-ins/`. The file exists.
    - G3: priority is exactly 1000. Ids are 1 to 999.
    - G4: `requestDomains` and `resourceTypes` are present and not empty. Every type is in the allow-list of the stage.
    - G5: no request domain is under a stream host, a never-block suffix (except `NEVER_BLOCK_EXCEPTIONS`), a captcha host or a threat host. Every rule has the stream sites in `excludedInitiatorDomains`. The gate reads the stream-site list from the text of `src/settings/features.js`. A test proves that this gives the registry list.
    - G6: `web_accessible_resources` is exactly one entry, with exact file names under `src/stand-ins/`.
    - G7: each file in that entry is used by at least one rule and agrees with `scripts/stand-in-pins.json`.
    - G8: `declarativeNetRequestWithHostAccess` stays forbidden.
- Tests that run:
  - `test/stand-ins-files.test.js`: the bytes and the pin of each file agree; the forbidden-word list of section 3.5.
  - `test/stand-ins-rules.test.js`, with list lines as fixtures:
    - the brightline line gives the rule of section 3.6, with the request domains read from `general-network.json`;
    - bucket B, E, F and G lines give nothing;
    - a line with `$document` or `$popup` gives nothing; the converter removes a type outside the allow-list;
    - a threat host, a protected host and a never-block host give nothing;
    - an `@@` exception removes the rule, also for a filter with `$important`;
    - hostile tokens (`../x`, `noop.js?a`, `http:x`, `%2e`, an unknown name) give nothing;
    - every committed rule is covered by a whole-host block in `general` (C7);
    - priority 1000, ids 1 to 999, and the locked rule count.
  - `test/dnr.test.js`: add the stand-in rule file to the sets of the stream-host check. `test/final-dnr-fields.test.js`: check the field limits of the file. `test/meta-counts.test.js`: the new meta file.
- Codebase map: `STRUCTURE.md`, `CONVENTIONS.md` section 8.

**PR 7: worker, switch, permission and web-accessible entry** (after decisions 32 to 37 and 42; the owner applies the gate patch)

- `manifest.json`: `optional_host_permissions` and the one `web_accessible_resources` entry.
- `src/general-background.js`:
  - `importScripts` of `src/general/stand-ins.js`;
  - `permissions.onAdded` and `onRemoved` at the top level, with the removal outside the queue (C4);
  - `syncStandIns()` inside `dnrExclusive`, with the counter and the second `contains` (C3). It runs at top level, and from `syncFromSettings`, `onInstalled`, `onStartup`, the alarm, and before `applyEnabled(false)` (C12);
  - the shape check before each `updateSessionRules` (C10);
  - the `standInsOff` message, answered after the removal;
  - writes `standInsState`.
- `src/general/update.js` stays free of extension API. After a swap it calls a function from `deps` for the C9 check.
- `src/settings/features.js`: the `standIns` entry. `src/settings.js`, `src/settings.html`: the request in the click handler, the undo on refusal, the off sequence of section 3.3, the state line, **Give access**.
- `scripts/lib/package_files.py`: read the `web_accessible_resources` file names. Add `gif|xml|mp4|mp3` to `LOCAL_REF` (`png` and `css` are there).
- Tests: `test/stand-ins-switch.test.js`, with the worker model and a fake Chrome:
  - no add of a stand-in rule while `contains` is false;
  - with a queue section held open, `onRemoved` still removes the rules at once;
  - an "on" section that wakes after an "off" adds nothing (C3);
  - a thrown `contains` removes the rules; the worker repeats a failed removal;
  - the general switch off, or `network` off, removes the rules before `general` goes off (C12);
  - a rule with a wrong shape stops the add;
  - no message type and no storage key adds a stand-in rule, except `syncStandIns` after `contains` returned true;
  - a refused request leaves `features.standIns` false;
  - the page calls `permissions.remove` only after the `standInsOff` answer;
  - a covered rule is left out (C9);
  - `1 < STAND_IN_PRIORITY < 10000 < 2000000 < 2000010`.
- Tests that change: `test/settings.test.js` (`F.IDS`), `test/youtube.test.js` (the exact `optional_host_permissions` value; the exact web-accessible entry), `test/hardening.test.js` (the exact entry instead of none), `test/packaging.test.js`, `test/release-tooling.test.js`. The zip test compares with the derived list, as `test/packaging.test.js` does.
- Docs:
  - `docs/permissions-and-privacy.md`: the sentences "The list hosts above are the only host permissions" and "it has no web-accessible resources". A new subsection **Stand-in files (off by default)** with the residual leaks.
  - `docs/STORE-REVIEW-NOTES.md`: a justification for the optional hosts and for the web-accessible entry.
  - `README.md`: the permissions line. `CHANGELOG.md`.
- Codebase map: `ARCHITECTURE.md` sections 4, 6, 7 and 9 (the key `standInsState`); `CONVENTIONS.md` section 6 ("The manifest has no web-accessible resources") and section 7; `CONCERNS.md` ("no optional permissions").

**PR 8: live checks for Part B**

- `scripts/chrome-live.mjs`, new group **H**, and `TESTING.md`.
- **How it reaches each state.** A headless run cannot accept a permission prompt. The script builds temporary copies in the OS temp folder.
  - The "granted" copy has the site patterns in `host_permissions`. This is the measured setup.
  - The "leak control" copy has the real manifest. The harness adds one stand-in session rule directly, through the debugger protocol, in the worker of that copy. The shipped worker gets no test hook.
  - The real build runs as it is, with `settings.features.standIns = true` written to storage and no grant.
- **Checks.** "Rule requests" are requests that match the rule: its `requestDomains`, its `resourceTypes` and its `domainType`.
  - `H-served` (granted copy): on cnn.com with Part A switched off, each rule request gets its response from a `chrome-extension://` address. At most 5 such requests in 15 s.
  - `H-leak-control` (leak-control copy): at least one rule request gets a response from the server. If not, group H fails, because the harness cannot see a leak.
  - `H-no-leak-off` (real build, switch on, no grant): zero rule requests get a server response; each fails with `net::ERR_BLOCKED_BY_CLIENT`; `standInsState.reason` is `"no-access"`; `getSessionRules` holds no stand-in rule.
  - `H-allow-site` (granted copy): after **Allow this site** on cnn.com, Chrome serves no stand-in file.
  - `H-no-leak-revoked` (owner, headful): grant, then remove the access in chrome://extensions with no reload. Chrome blocks the next rule requests.
  - `H-restricted` (owner, headful): the states of U11.
  - `X`: no worker errors.
- **Owner release step.** Run the matrix of section 6, R1, in real Chrome before each release that touches stand-ins.

**PR 9: stage 2** (after stage 1 ran on the owner's PC)

- `urlFilter` path support in the generator, `scripts/merge-dnr-rules.py` and the parity fixture.
- The own images, CSS and XML files. The copied `noop-1s.mp4` and `noop-0.1s.mp3`. `src/vendor/LICENSE-stand-ins.md`.
- Check the zip size first. The zip is about 7.82 MB, and the gate cap is 8 MB.

**PR 10: stage 3** (after decisions 35, 38 and 41)

- `scripts/update-stand-ins.mjs`, modelled on `scripts/update-twitch-vendor.mjs`:
  - `--allow-net=raw.githubusercontent.com,api.github.com` only;
  - it reads the files as data;
  - it stops on CR bytes, text that is not UTF-8, or a missing licence header;
  - it has a `--check` mode.
- A weekly drift workflow, like `.github/workflows/ubo-youtube-drift.yml`.
- The five shims in `src/stand-ins/ubo/`, `src/vendor/LICENSE-MPL-2.0.txt`, and the scan exemptions for each file.
- `docs/UPDATING-DEPENDENCIES.md`: the update and review steps.

## 6. Risks and open questions

**Part A**

- **RA1. The measurement used only a prototype.** The shipped script is new code with a switch and a narrowed table (UA1 to UA3). The owner's run in PR 3 is the proof.
- **RA2. A defect breaks a site for all users.** The script changes `fetch` and `XMLHttpRequest` on the listed pages. Mitigations: 3 page domains in stage A1, fail-open, the unit tests, and the switch.
- **RA3. Page errors.** Ad code throws after an empty reply. A page that depends on that code can also fail. The live check compares the article with the baseline.
- **RA4. Detection.** A page can see the wrapper or go around it. Then the block applies, as today.
- **RA5. Table drift.** A list can drop a scriptlet line or add an exception after the pack. The table follows only at the next release. `--check-lists` reports a dropped line.
- **RA6. Cost on every site.** Each ordinary frame parses the script and does one lookup. Stage A1 is small. Stage A2 adds about 10 KB of table text (UA4).

**Part B**

- **R1. Leak through a gap in access detection.** This is the main risk (U1, U3, U9, U11). PR 5 must settle U1, U3 and U11 before any rule ships.
  - Each release with stand-ins needs a live run of these states: not granted; granted; revoked during the session; Site access "On click"; Site access "On specific sites"; a restricted site; "Can't read and change site data" from the toolbar; incognito allowed; an update with the grant held; a browser restart with the grant held.
  - Expected result: no rule request reaches a blocked host in any state. The loop stays gone when granted.
  - The fake Chrome of the unit tests proves nothing about Chrome. The clearing of session rules at update and restart is in this matrix for that reason.
- **R2. Residual leak windows.** One window is left: from a revocation to the end of the removal call (C4). The session rules close the window at browser start, if U13 holds.
- **R3. Enterprise policy hosts.** Chrome denies access to them, but the worker may think it has access. That causes a leak on those hosts only. No fix in code. The privacy document names it.
- **R4. CORS with `use_dynamic_url` (U2).** It can make an `XMLHttpRequest` stand-in fail. The result is the same as a block, not a leak.
- **R5. The refreshed lists drift from the packed lists.** C9 covers new `@@` exceptions. A host that the refreshed lists stop blocking stays blocked by `general` in dynamic mode.
- **R6. Shims are page code.** A defect can break sites. A hostile page can see or change the shims. Mitigations: copy byte for byte, pin, review, stage 3 only.
- **R7. Fingerprinting and linking.** Without `use_dynamic_url`, sites can detect Adgecko. With it, a readable per-session address id can link a user across sites (U8). Decision 36.
- **R8. Store review.** An optional all-sites permission may lengthen the review (U10).
- **R9. Update behaviour (U4).** If the update disables the extension until the user accepts, all users lose blocking for a time. The note in section 3.2 says why this is not probable. It stays UNVERIFIED until the store test track run.
- **R10. Licence.** `google-ima.js` stays MPL-2.0 inside a GPLv3 package. The reading of MPL-2.0 section 3.3 is UNVERIFIED legal advice. The MPL origin of `amazon_apstag.js` is UNVERIFIED.
- **R11. Package size.** The zip is near the 8 MB cap. Stage 2 media adds about 4.5 KB.
- **R12. Session rule budget.** The feed and the stand-ins share 5,000 session rules. A full feed (4,500) and all stages (about 254) fit. The worker stops the add if the sum passes the limit.

**Open questions**

- **Q1.** Must `$important` on a redirect filter beat a list `@@` exception (239 filters carry `$important`)? This plan says no (section 3.6, rule 6).
- **Q2.** Must the popup show that fake replies or stand-ins are on for a site? This plan says no. The settings page shows the state.
- **Q3.** Later sources for the reply table: `prevent-fetch` (407 lines) and lines with a reply argument. They need a new look at the argument forms.

## 7. Out of scope

- **Other scriptlets.** The general lists hold about 4,400 scriptlet lines. Part A uses only `no-xhr-if` and `no-fetch-if` lines with one plain host argument. All other scriptlets change page objects in ways that need a separate plan and review.
- **Scriptlet arguments that are not a host**: regular expressions, paths, words, and a second argument.
- A table that the list refresh changes. A fake-reply entry or a stand-in rule comes only with a reviewed release.
- Filters that add a new block (buckets E, F, G) and `redirect-rule=` with no host (bucket B).
- Entity domains (`name.*`) beyond their concrete domains.
- `noop.html` and any stand-in for `sub_frame` or `main_frame`.
- `$removeparam`, `$csp`, `$replace` and other options that need `modifyHeaders` or a redirect `transform`. The gate forbids `modifyHeaders`.
- Fake replies or stand-ins for threat hosts, or any use of them to soften a threat block.
- Counting or logging hits. The extension sends nothing about fake replies or stand-ins. "What it transmits" in `docs/permissions-and-privacy.md` stays true.
