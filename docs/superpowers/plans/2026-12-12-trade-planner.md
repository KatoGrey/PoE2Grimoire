# Price checks and level-aware build planning

**Goal** Connect a copied item with meaningful price evidence and carry an author's progression from Maxroll to the game.

**Spec** [Grimoire design](../../spec.md), with one manual input per inspection and no changes to existing game files.

**Approach** Use typed shared models, the existing Electron IPC boundary, local Windows Documents discovery and the current league's public price feeds. Keep manual steps separate from inferred levels. Work locally.

## Checks and delivery

- [x] In tests/progression.test.ts assert level 15, 16, 32 and 33 boundaries, gear switches, explicit steps, and overrides. Connect src/shared/progression.ts to main/build/sheet.ts, app.ts, renderer Home, Build, HUD and Skills. Keep the passive preview an estimate and allow manual adjustment.
- [x] In tests/native-planner.test.ts verify native skill intervals, translated tree IDs, mismatched data and collision-free writes to a temporary directory. Expose main/build/native-planner.ts preview, copy and save from Maxroll, Library and Build. Test short links, imported JSON and a missing profile. Never overwrite existing plans.
- [x] In tests/price.test.ts, tests/comparables.test.ts and tests/inspection.test.ts verify variant selection, stale quotes, mixed currencies, unsupported rolls, stacks and clipboard formatting. Render the same evidence in Bubble and Trade using @shared/price and @shared/comparables. Preserve league and item identity through asynchronous results.
- [x] Verify with npm test, npm run typecheck, isolated Electron tests at narrow and fullscreen sizes, then npm run dist. Compare installed files and confirm existing profile and game plans remain intact.
