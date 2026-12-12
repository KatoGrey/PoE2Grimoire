# Planner companion 0.5

Goal — Make the in-game overlay useful while spending a passive point, checking loot and playing on a Windows stream. Preserve existing local data.

- [x] Verify Maxroll node coordinates, icon sheets, stat translations and allocation history against cached planner data. Add regression fixtures.
- [x] Build an interactive, searchable map with a saved checkpoint, step preview, minimap, next nodes and separate Ascendancy view. Use one progression model for the map and P drawer.
- [x] Load a native .build into an independent library build. Preserve the source and provide a cloud planner handoff.
- [x] Enable opt-in Windows GeForce NOW detection and session binding. Test focus loss and foreground guards.
- [x] Restore pointer hints from single, intentional OCR snapshots, with invalidation and local controls.
- [x] Review scoped changes. Verify in an isolated profile at dock and fullscreen sizes. Run tests, typecheck, dependency audit, package and check the local installer. Back up saved data and verify preservation after update.

## Verification record

- 457 tests passed across 33 files. TypeScript and the x64 NSIS build succeeded.
- The isolated desktop profile resolved 143 native passives, 24 nodes in each weapon set, 111 regular points and 8 trial points. Its linked Maxroll profile shared 141 node IDs. Confirmed a P drawer marker and a separate Ascendancy marker. Tested local export, picker and cloud export without uploading a file.
- The packaged helper read both synthetic fixtures, including two labels in a 5120 × 1440 frame on a negative-coordinate monitor. GeForce NOW and in-game focus logic were exercised with test doubles. No live game or stream was available.
- The production dependency audit reported zero issues. The full development audit reported eight moderate entries through the unused Squirrel installer chain. The NSIS build used updated tar, minimatch and Electron asar packages.
- Verified installed executable, archive and OCR helper hashes against packaged files. Character, saved guide, library and native plan were unchanged. Existing settings retained their values. Smart hover panel scans, Left Alt and GeForce NOW were added as opt-in settings.
