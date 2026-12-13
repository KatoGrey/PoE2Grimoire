# PoE2Grimoire Field Guide Implementation Plan

> **For agentic workers** Use subagent-driven development for the independent views and tests, then integrate and review together.

**Goal** Help a player decide what to keep and what to do next without having to leave the game or decipher a diagnostic.

**Architecture** English tooltip lines and copied equipment use different input paths. Only a copied or pasted item can become a saved gear comparison. Local stat goals and the guide remain distinct. The timeline reads existing progress and uses the same actions as the current build sheet.

**Tech stack** TypeScript, Electron, React, Windows text recognition, Vitest

**Spec** See [the companion design](../../spec.md) and the following scope for this release. A player hovering Torn Gloves with no author priorities must still see readable numbers. A player choosing between two copies needs a direct comparison. A player approaching a stage boundary needs to know what changes.

## Global constraints

Use existing app styles, a narrow dock and fullscreen. Preserve existing character data and the opt-in settings. No new game inputs or unattended scans. Keep personal information local. No new dependencies.

## Review focus

* Never mark an unread stat as absent.
* Do not combine two adjacent tooltips or a comparison with itself.
* Keep different builds, variants, rings and weapon sets separate.
* A stage preview cannot change the active build.
* Teardown, profile changes and missing data must not leave stale advice on screen.

### Task 1: Compare drops

**Files** Modify `src/renderer/src/views/Trade.tsx`, create `src/shared/drop-comparison.ts`, a component, scoped CSS and `tests/drop-comparison.test.ts`.

- [x] Prove failures for incompatible equipment, identical copies, ambiguous slots, stale checks, unknown rolls and signed deltas.
- [x] Build a same-slot comparison of recent checks with selectable A and B, a swap action, clearly sourced gains and losses, and distinct raw affixes. Use parsed equipment and shared measures. Do not invent prices or character DPS.
- [x] Run `npm test -- tests/drop-comparison.test.ts` and review both width extremes.

### Task 2: Personal gear goals

**Files** Create `src/shared/hunt.ts`, goals editor and scoped CSS. Update `src/shared/types.ts`, `src/main/settings.ts`, `src/renderer/src/views/build/Paperdoll.tsx`, test in `tests/hunt.test.ts`.

- [x] Test validation, switching guide, variant and slot, duplicate and malformed goals, reset, persistence.
- [x] Implement `huntPriorities(settings: Settings, key: string, variant: number, slot: GearSlotKey): PriorityStat[]` with clean labels, minimums, scoped settings and a compact editable UI. No changes to guide priorities or scores.
- [x] Run `npm test -- tests/hunt.test.ts` and check existing settings normalization.

### Task 3: Build timeline

**Files** Modify `src/renderer/src/views/Home.tsx`. Create the timeline component, styles, `src/shared/stage-timeline.ts` and `tests/stage-timeline.test.ts`.

- [x] Test stage transitions, moved and repeated supports, manual selection, final stage and disabled groups.
- [x] Add an actionable, collapsible timeline. Show changes to active skills and supports with real icons and level milestones. Keep preview read-only and link to the existing guide actions.
- [x] Run `npm test -- tests/stage-timeline.test.ts` and review empty and long plans.

### Task 4: Smart Hover, copy and inspection practice

**Files** Add a pure gear reader, tooltip evidence and views. Integrate in `src/main/live/inlays.ts`, `src/main/app.ts`, `src/renderer/src/hud/Bubble.tsx` and Settings. Test in `tests/field-read.test.ts`.

- [x] Reproduce the English glove example, no goals, actual Windows line splits, ambiguous digits, adjacent columns, hidden modifiers, stage changes and cached names.
- [x] Show a short set of visible stat values, source-specific guide or personal matches and a plain language next action appropriate to the client. Use the clipboard comparison to establish exact numeric outcomes. Keep scans ephemeral.
- [x] Verify in a local preview and isolated Windows overlay using the captured tooltip. Verify updates on changes of item or goal.
- [x] Run typecheck, full tests and production build. Inspect screenshots.
- [ ] Verify the packaged app in an isolated profile and verify installer hashes. Prepare 0.8.0 for local use.
