# Windows 0.6.0 verification

The Windows x64 release was checked on December 12, 2026.

| Check | Result |
| --- | --- |
| Clean installation of development dependencies | Passed using Node 24, npm ci and the Electron installer |
| TypeScript and Vitest | 944 tests passed across 72 files, with no TypeScript diagnostics |
| Production dependencies | npm audit --omit=dev reported zero findings |
| Windows package | Production bundles and the unsigned x64 NSIS installer built from tracked files |
| Installation over 0.5.1 | The running app reported 0.6.0.0. The installed EXE, ASAR package, OCR reader and native focus helper matched the unpacked build by SHA-256. |
| Player data | The character, guide, Library, UI state and native plan matched their previous hashes. Two unused automatic update preferences were removed. |
| OCR | Packaged helper recognized the generated Divine Orb sample and an ultrawide viewport sample with Divine Orb and Viper Strike. |
| Packaging | Every file inside the share ZIP was checked against the input file. The app archive had no test harness or player profile. |

## Functional review

- The isolated Electron run opened the passive Stats drawer, added and removed loot, imported a two-variant PoB2 XML build, exported Maxroll and PoB2 shares, reimported a plan and verified that a repeated import kept the existing plan.
- The local data snapshot contained 364 support gems with explicit IDs. All round-tripped through the importer and sheet. All 147 named tier I–III supports displayed their intended tiers. A tier IV name is preserved without a separate badge. Legacy names without explicit IDs can resolve to a current equivalent.
- Passive stat checks covered a cached 5,592-node tree, including threshold and conditional text. The drawer sums supported direct bonuses on the selected route and weapon set. Gear, jewels and unsupported or conditional modifiers are excluded.
- Session loot is recorded manually. The same saved character name in the same league shares a log. Elapsed time includes breaks. Resetting discards the active log after confirmation.
- The standard friend export excludes personal checklist state, profile settings, My Gear and private Library notes. It still contains the original authored plan, which can contain its own notes. Full backups should stay private.

## Limits

Real game and GeForce NOW sessions, live Exiled Exchange 2 window placement, trading and an actual GitHub-hosted Actions run were outside the local verification. Market and OCR results depend on available data and readable English text. See the [quick start](quick-start.md) for manual inspection and pricing guidance.
