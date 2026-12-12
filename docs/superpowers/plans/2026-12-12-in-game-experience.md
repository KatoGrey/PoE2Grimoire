# In-game experience implementation plan

> **For agentic workers:** Use parallel agents for independent UI work, then verify the integrated app.

**Goal** — Reduce the steps required to act on a guide, drop or level while playing.

**Architecture** — Keep the current Electron bridge, native windows and saved tab IDs. Build the interaction rules as pure TypeScript, render them in React, and test the assembled windows in an isolated profile.

**Tech stack** — Windows x64, Electron, React, TypeScript, Vitest.

**Spec** — The v0.7 usability audit covers play, planning, trading, guide previews, route recovery, prices, inspection, My Exile, five destinations, accessibility, cloud setup and testing.

## Global constraints

Keep native focus and privacy protections. Use existing key presses, game logs and manual inputs. No game input automation. Keep cloud inspection manual and preserve the original profile.

## Review focus

- Previewing another stage must leave the active plan untouched.
- Undo must return to the right visit to a repeated node.
- A listed ask must never stand in for a verified trade.
- Missing character data must not produce fabricated recommendations.
- Switching windows or clients must stop inspection of the old target.

### 1. Skills drawer and shopping
- [x] Add tests for manual preview, two sockets, missing links and re-opening a selected skill.
- [x] Run the failing tests, then update Companion and LinkChooser with scoped capacity, preserved selection, next supports, acquisition hints and preview actions.
- [x] Run the skills tests and review a short window.

### 2. Passive navigation
- [x] Test multi-step jumps, auto progress and repeated visits.
- [x] Add route recovery, explicit confirmation, centering, navigation and milestone hints in the passive tree, route card and P drawer.
- [x] Run route tests and inspect the map with a guide and a native plan.

### 3. Pricing and equipment
- [x] Test missing baselines, stale data, stack and asking prices.
- [x] Separate summary, comparison, evidence and explanation in Bubble, GearComparison and PricePanel.
- [x] Verify copied item actions and the automated hover behavior checks.

### 4. Play, planning, trading and accessibility
- [x] Test five groups against all existing tab IDs and deep links. Test unknown stats and recommendations.
- [x] Update App, Home, Settings and scoped styles. Rank actionable advice from the saved character, current stage, journey, loot and gear. Keep navigation reachable in narrow windows.
- [x] Verify shortcuts, large text, color cues and reduced motion.

### 5. Smart Hover and streaming
- [x] Test a failed manual inspection and an unlinked stream.
- [x] Add feedback, local calibration, display placement, recognition cues and client-specific help through existing settings, reader and inlay paths.
- [x] Verify recognition with the packaged helper and simulated stream frames.

### 6. Distribution and usability
- [x] Run npm run typecheck, npm test, npm run dist and npm run share.
- [x] Test isolated Electron windows at desktop and ultrawide dimensions. Record reproducible checks and separate untested live scenarios.
- [x] Review diffs and commit the working version locally with release notes.

[Verification report](../../verification-0.7.0.md) and [release notes](../../releases/v0.7.0.md). Live game, EE2 and cloud sessions remain separate field checks.
