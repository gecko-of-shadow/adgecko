# Proposal: release gate cleanup (concern M6)

[← Back to the README](../../README.md)

Status: a proposal. The gate `scripts/release-gate.sh` is frozen, so the owner must approve it (owner decision 43 in `TODO.md`). The patch is `docs/proposals/gate-cleanup.patch`. It is a unified diff against the gate at `3e9f2dc` (release 0.3.8). The gate itself is not changed on this branch.

## 1. Summary

Concern M6 in `.planning/codebase/CONCERNS.md` has five rows. The patch fixes four of them, and one more PASS line of the same kind:

- The Twitch conflict version is no longer a literal. Section 6 reads it from `scripts/vendor-pins.json`.
- The fixed scratch files in `/tmp` are gone. Each run has its own folder from `mktemp -d`.
- Four lines that printed PASS with no check are removed or changed.
- Old comments now describe the current design.

Not in the patch: the fifth row. The Deno tests still run two times in CI (job `tests` and gate section 5). That is a workflow change, not a gate change.

## 2. The changes

| No. | Change | Why | Risk |
|---|---|---|---|
| 1 | Section 6 reads `twitch.conflict_version` from `"$ROOT/scripts/vendor-pins.json"`. The value must be a whole number. If the file is missing or the value is not a number, the gate prints FAIL. | `scripts/update-twitch-vendor.mjs` writes the pin. Before, the owner had to edit the gate by hand after each Twitch update. `$ROOT` is the checkout, as for `scripts/frozen-pins.json`: a zip has no `scripts/` folder. | The literal was a second, independent copy of the number. Now the pin is the only copy. The SHA-256 pin in `scripts/frozen-pins.json` and `test/vendor-pin.test.js` still tie the vendored file to the pin. An unreadable pin gives two FAIL lines (the read and the parse check). |
| 2 | One scratch folder for each run: `GATE_TMP="$(mktemp -d /tmp/gate-scratch.XXXXXX)"`, removed by `trap ... EXIT`. The six files `gate-popup.txt`, `gate-danger-raw.txt`, `gate-danger.txt`, `gate-fn.txt`, `gate-id.txt` and `gate-track.txt` move into it. | Two gate runs at the same time on one machine used the same files and could mix their results. The Deno log and the fuzz file already used `mktemp`. | Low. The trap runs at each exit, also after a failed check. The trap is the only one in the gate. |
| 3 | Removed: `PASS  Kick video host live-video.net included from beta/IVS read-only pass`, with its old comment. | No check. The lines above it already require `live-video.net` in the rules and in a high-priority allow rule. | None. The real check stays. |
| 4 | Removed: `PASS  ad-server names permitted inside src/rules/ only`. | No check. A real check (tracker names in packaged non-JS files outside `src/rules/`) fails today: `src/vendor/ubo-youtube-meta.json` names `google-analytics.com` three times (filter data, measured on 2026-12-02). An exemption for that file is a policy choice for the owner. | None. The JS scan above it stays. The owner can ask for the real check with an exemption later. |
| 5 | Removed: `PASS  youtube malformed JSON covered by deno suite`. | No check. It printed PASS when `test/` was present, also when the Deno tests failed. Section 5 already gives the result of the whole suite, `test/youtube.test.js` included. | None. |
| 6 | Changed: `PASS  repo mode: allowlist checked on shippable paths only` is now `SKIP  strict file allowlist (repo mode: only the shippable paths are checked)`. | No check. In repo mode the strict allow-list does not run. SKIP is the correct word. M6 does not name this line, but it is of the same kind. | None. A SKIP does not change the verdict. |
| 7 | Comments: the header ("General-adblock beta (Phase 0)", "refuses ... background workers"), the playback list ("YouTube is the beta script"), section 2 ("No host access"), the FAIL text "(Phase 0 default On)", the outbound host list ("Manual list Update (popup fetch)"), and the tracker scan comment. The unused variable `skip_parts` is removed. | They described an older design. The extension has one service worker, host access to the filter-list hosts, and no manual list update in the popup. | None. Comments and output text only. |
| 8 | The outbound host list no longer names `easylist.to` and `pgl.yoyo.org` a second time. `raw.githubusercontent.com` stays. | Each host was in the list two times. | None. The set of allowed hosts is the same. |

These strings stay the same, because tests read them: `REQUIRED`, `ALLOWED_RE`, `ALLOWED_MANIFEST_KEYS`, the `CHECK_BYTES` lines, `curben_check.py`, `"malware-filter.gitlab.io", "ublockorigin.github.io",`, the three fake-replies strings, `PASS  permissions are storage` and `no obvious identity/secret strings`.

## 3. How it was checked

All checks ran on a scratch copy with the patch applied. The full gate was not run.

- `git apply --check` of the patch against the gate at `3e9f2dc`: no error.
- `bash -n` on the patched gate: no syntax error.
- The pin read alone: the value 23 for the current pin; an empty value for a missing file and for a value that is not a number.
- Section 6 of the patched gate alone, three times: PASS with the current pin; FAIL with a pin of 24; two FAIL lines with no pin file.
- Single test files on the patched copy: `release-tooling` (12 passed, 2 ignored; its two gate tests ran the patched gate on a package copy, and the test runs the gate of its own checkout, and the clean copy gave `VERDICT: CLEAN`), `vendor-pin` (5 passed), `packaging` (4 passed), `license` (3 passed), `fake-replies-wiring` (7 passed), `no-openphish` (12 passed).
- After these runs, no `gate-scratch.*` folder was left in `/tmp`.

UNVERIFIED: a full gate run with the patch (section 5 runs the whole Deno suite), CI on Linux, and the release workflow.

## 4. The test change on this branch

`test/vendor-pin.test.js` checked that the gate holds the literal `"ourTwitchAdSolutionsVersion = 23"`. After the patch, that test would fail. The test now passes with either form: a literal equal to the pin, or the read of `scripts/vendor-pins.json` with no number literal. It passes on the gate of today and on the patched gate.

## 5. When the patch is applied

Change these texts in the same pull request. They describe the literal and are true until then:

- `.planning/codebase/CONVENTIONS.md` section 7, row 6: "The number is a literal in the gate."
- `docs/UPDATING-DEPENDENCIES.md`, "Section 6 fails if upstream changed `ourTwitchAdSolutionsVersion`".
- `scripts/lib/twitch-vendor.mjs`, `GATE_NOTES.conflict` (it also names line 774), and the note in `scripts/update-twitch-vendor.mjs` that prints it.
- `.planning/codebase/CONCERNS.md`, M6: mark the fixed rows.
- `test/vendor-pin.test.js` can then require the read form only.

The proposed patch is `docs/proposals/gate-cleanup.patch`. The [testing guide](../../.planning/codebase/TESTING.md#1-commands) lists the validation commands.
