# Windows verification for 0.8.0

The test environment used Windows x64, isolated profiles, two cached guides, synthetic gear and English tooltip text. The installed application and game stayed in place.

## Automated checks

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test -- --maxWorkers=5` | 1,145 tests in 91 files passed |
| `node scripts/check-overlay.cjs` | The four Electron pages opened. Three practice scenes, both cloud settings, two pasted items, the unread defence row and swapping columns passed. |
| `npm run dist` and `npm run share` | Built the unsigned Windows x64 installer. All five ZIP entries matched the input files. Both SHA-256 digests were verified separately. |
| Installer contents | Compared every file in the embedded application archive to the unpacked application by SHA-256. The test harness and test data were excluded from the application bundle. |
| Packaged application | An empty profile and a profile with two guides opened. Both reported 0.8.0 and loaded the four renderer pages. All three saved goals survived restart. |
| Duelist art | All 43 gem references in two variants of one Duelist guide resolved to 18 distinct sprite references. All nine images visible in the active skill panel decoded. |
| Packaged tooltip reader | Both labels were recognized from generated 1080p and 1440p compressed frames and a 5120 × 1440 test viewport. |

## Player flows

- **Smart Hover** recognized eight stats from a Torn Gloves tooltip. When a second recognition pass lost the Life number, the screen estimate kept the other seven readings and marked Life as unread.
- **Wrapped conditions** referring to a shield or bow left the following Life roll readable. The conditional resistance bonus did not meet the unconditional goal.
- **Gear goals** displayed 22 Life against a minimum of 30 as eight short. A matching melee skill roll reached the target. A missing cold resistance value stayed unknown.
- **Save to My Gear** changed the comparison baseline and preserved the historic verdict and goals through both Compare listings and Craft Studio. Neither route duplicated the check.
- **Compare drops** displayed +40 Life and −7% cold resistance in one direction and reversed the signs after swapping. An incomplete Energy Shield value left the delta blank. The goal filters kept different slots separate.
- **Home** previewed upcoming sockets and gems. The timeline, comparison and Smart Hover cards were checked in the narrow dock or fullscreen as applicable.

## Limits

No live gameplay, real GeForce NOW stream, public update, or in-place installation was performed. Screen readings remain estimates. Use the game's full English item text for trading decisions when available.
