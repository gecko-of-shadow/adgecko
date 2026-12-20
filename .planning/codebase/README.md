# Codebase map

Analysis date: 2026-11-16
Commit: 5cd4ab6 (version 0.3.6)

This map describes the Adgecko source tree, browser integrations, tests and release process.

## Documents

| File | Subject |
|---|---|
| `ARCHITECTURE.md` | Parts, content scripts, DNR priorities and id ranges, worker, messages, storage keys, settings model |
| `CONVENTIONS.md` | Module patterns, naming, page-world rules, release gate rules, generated and frozen files |
| `STRUCTURE.md` | File inventory, release zip content, where to add new code |
| `INTEGRATIONS.md` | Filter lists, fetch policy, signed feed, vendored upstreams, GitHub Actions |
| `STACK.md` | Languages, Chrome APIs, permissions, tools, scripts, pins |
| `TESTING.md` | Commands, test methods, fixtures, tests that read documents, privacy check |
| `CONCERNS.md` | Technical debt and risks, sorted by impact |

## How the map was made and checked

- The first map covered commit `b01e6a5` (version 0.3.5).
- This version describes commit `5cd4ab6` (version 0.3.6). It is a rewrite: shorter, with no line numbers and no repeated tables.
- Checked for this version: the manifest, the rule files, the pack metadata, the pins, the package list and the test inventory were read by scripts. The constants and the named functions were found again in the source. The full test suite ran: 884 passed, 0 failed, 9 ignored.
- Not checked: behaviour in Chrome. No run on the owner's PC was done. The word UNVERIFIED marks such statements.
- The map is outside the release ZIP.
