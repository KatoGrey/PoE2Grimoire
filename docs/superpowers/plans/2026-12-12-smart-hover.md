# Smart hover and icon artwork implementation plan

**Goal** Give the player build and price information beside the item they are inspecting, even with the guide closed.

**Architecture** Keep game reading local. Use the existing Maxroll game dictionary, a small Windows OCR process and a click-through Electron bubble. Fetch only public league snapshots and match names locally.

**Tech stack** TypeScript, React, Electron, Windows OCR, .NET Framework, Vitest.

**Spec** [PoE2Grimoire](../../spec.md) with the requested optional on-screen tooltip reader.

## Constraints and review focus
No input injection or game memory access. Check wrong sprite versions, skipped or repeated OCR results, DPI changes, unavailable league quotes, and interactions with Exiled Exchange 2.

### 1. Art and guide hover cards
- [x] Add tests in tests/inlays.test.ts for the live atlas and equipment note shapes. Run npm test -- tests/inlays.test.ts to reproduce missing images.
- [x] Resolve skill, support and inventory artwork and descriptions in gamedata/lookup.ts and build/sheet.ts. Use one shared icon component and viewport-bounded hover cards.
- [x] Verify against the Shadow build in Electron and commit.

### 2. Local recognition and prices
- [x] Test currency and unique price joins, ambiguous names, league isolation, hover matching and constrained placement in tests/hover.test.ts and tests/hover-reader.test.ts.
- [x] Add src/main/live/market.ts and hover.ts, a locally built Windows OCR reader, and integrate the existing bubble and clipboard path. Respect independent controls and cancel outdated results.
- [x] Check OCR with a test frame, test the live public feed, verify the visible result and commit.

### 3. Delivery
- [x] Run npm test, npm run typecheck and npm run dist. Close only the old Grimoire instance, install locally, and verify the running version and saved profile.
