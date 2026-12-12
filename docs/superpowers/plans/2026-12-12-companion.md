# Fullscreen companion implementation plan

**Goal** Make the existing guide, market, session and trade workflows usable together on a full monitor and next to the game.

**Spec** [Companion design](../../spec.md), extended with a fullscreen dashboard and player-initiated reads as requested.

**Architecture** Use the existing Electron shell and isolated renderers. Keep the fullscreen layout temporary so switching back restores the saved dock or window. Reuse the local Maxroll build and price cache and pass only bounded session summaries to the UI.

**Stack** Electron, React, TypeScript, Windows OCR and Vitest.

## Checks and implementation

- [x] In tests/workspace.test.ts exercise monitor bounds, tool navigation, league history and safe trade destinations. Add shared/workspace.ts and main window controls. Preserve F6 and existing digit shortcuts, add Ctrl+F6.
- [x] Verify a single inspection per manual action with the reader and clipboard tests. Update live/reader.ts, live/inlays.ts and ee2/clipboard-watch.ts. Avoid baseline text reads and screen polling.
- [x] Review PoE Overlay II and published poe.ninja and GGG policies. Integrate the three reviewed modules through shared/ipc.ts, preload and main/app.ts. Keep log reading optional and trade navigation manual.
- [x] Build the responsive home, session HUD, stash calculator and search tools. Review narrow and ultrawide screens in an isolated Electron profile.
- [x] Check tests, typecheck and Windows installer. Preserve the library and verify executable, installed resources and settings.
