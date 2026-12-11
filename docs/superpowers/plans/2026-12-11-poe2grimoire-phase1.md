# PoE2Grimoire Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a complete, runnable, visually authentic Path of Exile 2 desktop overlay (`PoE2Grimoire`) with Maxroll PoE 2 guide/planner capture, PoE 2 Build Sheet (Paperdoll, Skills & Support Gems, Interactive Passive Tree, Plan), the live in-game Skills & Support Gem Companion (`G` key + Uncut/Skill/Support Gem clipboard advisor), and Exiled Exchange 2 `Ctrl+D` sidecar Build Verdict + Waystone Danger bubbles.

**Architecture:** Electron + React 19 + TypeScript (`electron-vite`) desktop overlay modeled on `C:\Dev\D4Grimoire` with clean separation between pure testable domain modules (`src/shared/`, `src/main/maxroll/`, `src/main/poe2/`, `src/main/ee2/`, `src/main/build/`), Electron/Win32 window & passive clipboard/key watchers (`src/main/win32.ts`, `src/main/windows/`, `src/main/live/`), and Wraeclast-themed renderer views (`src/renderer/src/`). All live game features are 100% read-only (no memory reads, no input injection, no DLL injection into PoE 2).

**Tech Stack:** Electron 45, React 19, TypeScript 5.9 (strict), electron-vite 6, Vite 8, Vitest 5, koffi 3.4, zod 4, native `noactivate64.dll` (ported from `C:\Dev\D4Grimoire\native\noactivate`).

**Spec:** [docs/spec.md](file:///C:/Dev/PoE2Grimoire/docs/spec.md)

## Global Constraints

- Target Windows 10/11 64-bit and PoE 2 window (`POEWindowClass`, title `Path of Exile 2`, executables `PathOfExileSteam.exe`, `PathOfExile.exe`, `PathOfExile_x64.exe`).
- Zero game memory reads, zero synthetic input injection, zero game-process hooking.
- Reuse `noactivate64.dll` for HUD, Companion Drawer, and Sidecar Verdict windows so clicks never activate the window or steal PoE 2 keyboard focus/audio.
- Never register or swallow Exiled Exchange 2's hotkeys (`Ctrl+D`, `Alt+D`, `Shift+Space`, `F5`, `F9`, or custom bindings read from `%APPDATA%\exiled-exchange-2\apt-data\config.json`). Default PoE2Grimoire hotkeys: `F6`, `F7`, `Shift+F6`, `Ctrl+F7`.
- Maxroll capture is passive-first inside the built-in `WebContentsView`; Direct Importer is opt-in and off by default.
- TypeScript `strict: true`; every pure module has Vitest unit tests; `npm run typecheck`, `npm test`, and `npm run build` must pass before completion.
- Visual design uses Wraeclast basalt/obsidian + aged bronze/brass styling, locked PoE rarity/gem/attribute colors, and 6 PoE 2 accent themes (`Exalted Gold` default).

## Review Focus

1. **Clipboard race with Exiled Exchange 2 (`restoreClipboard: true` or rapid `Ctrl+D` spam):** If a user enables `restoreClipboard` in EE2 or hits `Ctrl+D` on two items back-to-back, the watcher must deduplicate identical clipboard sequence numbers, capture PoE 2 item text immediately on sequence-number change before restoration, and never pop a bubble for non-PoE2 text (URLs, code, chat).
2. **Chat typing vs. `G` / `P` companion key detection:** Pressing `G` or `P` while typing in PoE 2 chat (`Enter` pressed) or while another app is focused must NOT pop the Skills/Passives companion; the key-edge detector must gate on `game.foreground && !chatLikelyOpen` (tracking `Enter` toggle + `Esc` reset + click-dismiss) and allow instant manual override/disable in Settings.
3. **PoE 2 clipboard format variations (Standard vs. `Ctrl+Alt+C` Advanced, Corrupted, Uncut Gems, Waystones, Charms, Flasks, Desecrated/Fractured mods):** Parser must cleanly handle all PoE 2 item classes, strip `{ Prefix Modifier ... }` headers while extracting affix counts/tiers, distinguish `Uncut Skill Gem` / `Uncut Support Gem` / `Uncut Spirit Gem` with level/tier, and never crash on unknown lines.
4. **Maxroll PoE 2 schema drift & partial game data:** A build opened before `data.min.json` or `tree405.json` finishes caching (or with missing icon/mod IDs or new patch nodes) must gracefully render readable fallback labels from metadata IDs (`Metadata/Items/Gems/SupportGemArcaneTempoTwo` → `Arcane Tempo II`) rather than crashing or showing blank cards.
5. **Duplicate Support Gem rule & Weapon Set skills:** PoE 2 normally disallows using the same Support Gem on two different skills (except Gemling Legionnaire); the Skills Companion and Gem Advisor must surface cross-skill usage clearly and keep Weapon Set I / II labels accurate when a skill is bound to a specific weapon set.

---

## File Structure

```
C:\Dev\PoE2Grimoire\
├── package.json
├── tsconfig.json
├── electron.vite.config.ts
├── vitest.config.ts
├── resources/
│   ├── icon.ico / icon.png / tray.png
│   └── live/noactivate64.dll
├── native/noactivate/noactivate.c
├── src/
│   ├── shared/
│   │   ├── types.ts                # Core PoE2 types, Settings, Character, LibraryEntry, GuideDoc, HudState
│   │   ├── poe2-types.ts           # Poe2BuildSheet, SkillGroup, GearSlot, PriorityStat, PassiveView, Verdict
│   │   ├── maxroll-url.ts          # Parse maxroll.gg/poe2/build-guides/* & /poe2/planner/* URLs
│   │   ├── layout.ts               # Screen presets & display fit (ported from D4Grimoire)
│   │   ├── peek.ts                 # Peek mode hold-key state machine
│   │   ├── ipc.ts                  # Typed IPC invoke & push contracts
│   │   └── tabs.ts                 # Tab keys & Ctrl+1-4 navigation
│   ├── main/
│   │   ├── index.ts                # Electron entry & single-instance lock
│   │   ├── app.ts                  # Main orchestrator wiring windows, capture, clipboard, companions, IPC
│   │   ├── paths.ts                # App data & resource path helpers
│   │   ├── store.ts                # Atomic JsonStore
│   │   ├── settings.ts             # Settings normalization & EE2 hotkey conflict checks
│   │   ├── library.ts              # Build library & per-build checklist/gem-progress store
│   │   ├── win32.ts                # koffi user32/kernel32 (POEWindowClass, GetClipboardSequenceNumber, GetAsyncKeyState)
│   │   ├── no-activate.ts          # Native noactivate64.dll subclass wrapper
│   │   ├── game-watch.ts           # PoE 2 running/foreground/rect monitor
│   │   ├── hotkeys.ts              # Global hotkey manager with EE2 conflict avoidance
│   │   ├── tray.ts                 # System tray
│   │   ├── maxroll/
│   │   │   ├── capture.ts          # Remix loaderData & PoE 2 planner JSON -> GuideDoc
│   │   │   └── importer.ts         # Opt-in direct fetcher for PoE 2 guides, planners, game data
│   │   ├── gamedata/
│   │   │   ├── store.ts            # Local cache for data.min.json, tree405.json, gemAcquisition, trade_stats, uniques
│   │   │   └── lookup.ts           # Gem/item/mod/stat/node/anoint resolution + graceful metadata-ID fallbacks
│   │   ├── build/
│   │   │   ├── sheet.ts            # GuideDoc + GameData -> Poe2BuildSheet (gear, skills, rotations, questMods, shoppingList)
│   │   │   ├── passive-tree.ts     # Build passive tree graph, orbit coordinates, step history, weapon-set split
│   │   │   └── diff.ts             # Variant-to-variant diff (gear, skills, passives)
│   │   ├── poe2/
│   │   │   ├── clipboard-parser.ts # Full PoE 2 item/gem/uncut/waystone clipboard parser (normal + Ctrl+Alt+C)
│   │   │   ├── gem-advisor.ts      # Skill Gem -> linked Supports; Uncut Gem(lvl) -> ranked gems to cut; Support -> target skill
│   │   │   ├── item-verdict.ts     # Item vs Maxroll slot priority + My Gear + resist/attr delta + crafting hint
│   │   │   └── waystone-check.ts   # Waystone danger mod detector (build traits + EE2 map warnings)
│   │   ├── ee2/
│   │   │   ├── config-reader.ts    # Read/watch %APPDATA%/exiled-exchange-2/apt-data/config.json
│   │   │   └── clipboard-watch.ts  # Passive GetClipboardSequenceNumber + Ctrl+D detection & sidecar dispatch
│   │   ├── live/
│   │   │   └── panel-companion.ts  # Passive G/P key-edge watcher (chat-safe) for Skills & Passives HUD drawer
│   │   ├── web/
│   │   │   ├── pane.ts             # Sandboxed Maxroll WebContentsView + passive poe2 network tap
│   │   │   ├── page-scripts.ts     # Compact CSS, ad-slot CSS, TOC & Remix context reader
│   │   │   └── blocker.ts          # Optional ad/tracker blocker
│   │   └── windows/
│   │       ├── codex.ts            # Main docked/windowed overlay panel
│   │       ├── hud.ts              # Floating HUD pins window (noactivate)
│   │       ├── companion.ts        # Live Skills / Passives Companion drawer (noactivate)
│   │       └── bubble.ts           # Ctrl+D / Ctrl+C Sidecar Verdict & Gem Advisor bubble (noactivate, EE2-aware placement)
│   ├── preload/
│   │   └── index.ts                # Context-bridged typed API for renderer windows
│   └── renderer/
│       ├── codex.html / hud.html / companion.html / bubble.html
│       └── src/
│           ├── styles/             # Wraeclast design tokens, basalt/brass chrome, PoE tooltips, HUD/bubble CSS
│           ├── components/         # PoeTooltip, SocketPips, GemBadge, AttributePill, ResBar, Shell chrome
│           ├── views/
│           │   ├── Library.tsx     # Build cards with Ascendancy backdrops, paste URL, My Character quick bar
│           │   ├── Build.tsx       # Build header, variant tabs, sub-tabs (Gear / Skills / Tree / Plan / Notes)
│           │   ├── build/
│           │   │   ├── Paperdoll.tsx       # PoE 2 inventory paperdoll (Weapon Set I/II, Charms, Flasks, Runes, Anoint)
│           │   │   ├── SkillsView.tsx      # Leveling step picker, linked Active/Spirit/Meta + Support chains, Rotations
│           │   │   ├── PassiveTreeView.tsx # Canvas pan/zoom Passive + Ascendancy tree with step scrubber
│           │   │   └── PlanView.tsx        # Uncut Gem shopping list, Gear/Rune list, Variant Diff, Quest Rewards, My Gear
│           │   ├── Palette.tsx     # Ctrl+K search (builds, skills, supports, uniques, notables, anoints)
│           │   ├── Settings.tsx    # Layout, Accent themes, Hotkeys (with EE2 conflict badges), Companion & EE2 settings
│           │   └── WebPane.tsx     # Guide & Maxroll browser chrome + section jump bar + Add to Grimoire
│           ├── hud/
│           │   ├── Hud.tsx         # Click-through HUD pins
│           │   ├── Companion.tsx   # Live G-key Skills & Support Gem Companion + P-key Passive Steps Companion
│           │   └── Bubble.tsx      # Ctrl+D Sidecar Verdict (Item / Gem / Uncut Gem / Waystone) with quick actions
│           └── lib/                # IPC bridge, formatters, keyboard shortcuts
└── tests/
    ├── maxroll-url.test.ts
    ├── maxroll-capture.test.ts
    ├── gamedata-lookup.test.ts
    ├── build-sheet.test.ts
    ├── passive-tree.test.ts
    ├── clipboard-parser.test.ts
    ├── gem-advisor.test.ts
    ├── item-verdict.test.ts
    ├── waystone-check.test.ts
    ├── ee2-config-reader.test.ts
    ├── ee2-clipboard-watch.test.ts
    └── panel-companion.test.ts
```

---

### Task 1: Project Scaffold, Tooling & Shared Types

**Files:**
- Create: `C:\Dev\PoE2Grimoire\package.json`
- Create: `C:\Dev\PoE2Grimoire\tsconfig.json`
- Create: `C:\Dev\PoE2Grimoire\electron.vite.config.ts`
- Create: `C:\Dev\PoE2Grimoire\vitest.config.ts`
- Create: `C:\Dev\PoE2Grimoire\.gitignore`
- Create: `C:\Dev\PoE2Grimoire\src\shared\types.ts`
- Create: `C:\Dev\PoE2Grimoire\src\shared\poe2-types.ts`
- Create: `C:\Dev\PoE2Grimoire\src\shared\maxroll-url.ts`
- Create: `C:\Dev\PoE2Grimoire\src\shared\ipc.ts`
- Create: `C:\Dev\PoE2Grimoire\src\shared\layout.ts`
- Create: `C:\Dev\PoE2Grimoire\src\shared\peek.ts`
- Create: `C:\Dev\PoE2Grimoire\src\shared\tabs.ts`
- Copy: `native/noactivate/noactivate.c` and `resources/live/noactivate64.dll` from `C:\Dev\D4Grimoire`
- Test: `C:\Dev\PoE2Grimoire\tests\maxroll-url.test.ts`

**Interfaces:**
- Produces:
  - `parseMaxrollPoe2Url(raw: string): ParsedMaxrollUrl | null` (`{ kind: 'guide', slug } | { kind: 'planner', id, variant? } | { kind: 'other', url }`)
  - All shared types: `Poe2Accent` (`'exalted' | 'vaal' | 'spirit' | 'storm' | 'chaos' | 'ritual'`), `Settings`, `DEFAULT_SETTINGS`, `GuideDoc`, `Poe2BuildSheet`, `SkillStep`, `SkillGroup`, `GemRef`, `GearSlotKey`, `Poe2GearItem`, `PriorityStat`, `PassiveTreeViewModel`, `ParsedClipboardEntry`, `GemAdvice`, `ItemVerdict`, `WaystoneVerdict`, `Ee2Status`, `CompanionState`, `BubblePayload`, `Invokes`, `Pushes`.

- [ ] **Step 1: Initialize git repo, scaffold config files, copy `noactivate64.dll` + C source, and install dependencies**

Create `package.json` (productName `PoE2Grimoire`, appId `VoyageCode.PoE2Grimoire`, same dependency versions as `D4Grimoire`), `tsconfig.json`, `electron.vite.config.ts` (4 renderer entries: `codex.html`, `hud.html`, `companion.html`, `bubble.html`), `vitest.config.ts`, and `.gitignore`. Run `git init` and `npm install`.

- [ ] **Step 2: Write the failing test for `parseMaxrollPoe2Url`**

```ts
import { describe, expect, it } from 'vitest'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'

describe('parseMaxrollPoe2Url', () => {
  it('parses PoE 2 guide URLs', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide'))
      .toEqual({ kind: 'guide', slug: 'arc-stormweaver-build-guide' })
  })
  it('parses PoE 2 planner URLs with optional 1-based variant hash', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/planner/ir20u90w#2'))
      .toEqual({ kind: 'planner', id: 'ir20u90w', variant: 1 })
  })
  it('rejects D4 and non-Maxroll URLs', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/d4/build-guides/foo')).toBeNull()
    expect(parseMaxrollPoe2Url('https://example.com/poe2/planner/abc')).toBeNull()
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/maxroll-url.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 4: Implement shared types and `parseMaxrollPoe2Url`**

Create `src/shared/poe2-types.ts`, `src/shared/types.ts`, `src/shared/maxroll-url.ts`, `src/shared/ipc.ts`, `src/shared/layout.ts`, `src/shared/peek.ts`, and `src/shared/tabs.ts`.

- [ ] **Step 5: Run tests & typecheck**

Run: `npx vitest run tests/maxroll-url.test.ts` and `npm run typecheck`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: scaffold PoE2Grimoire project and shared PoE 2 types"
```

---

### Task 2: Maxroll PoE 2 Capture, Importer & GameData Store

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\main\maxroll\capture.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\maxroll\importer.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\gamedata\store.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\gamedata\lookup.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\maxroll-capture.test.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\gamedata-lookup.test.ts`

**Interfaces:**
- Consumes: `GuideDoc`, `Poe2PlannerData`, `parseMaxrollPoe2Url` from `@shared/*`
- Produces:
  - `guideFromLoaderData(loaderData: unknown, url: string, now: number): GuideDoc | null`
  - `guideFromPlannerResponse(raw: unknown, url: string, now: number): GuideDoc | null`
  - `Importer` class (`importUrl(url)`, `fetchGameData()`) targeting `maxroll.gg/poe2/*`, `planners.maxroll.gg/profiles/poe2/*`, and `assets-ng.maxroll.gg/poe2planner/game/*`
  - `GameDataStore` class (`load()`, `ingest(kind, json)`, `lookup(): GameDataLookup`)
  - `GameDataLookup` interface: `gemById(id)`, `gemByName(name)`, `gemAcquisition(id)`, `itemBase(id)`, `modLabel(statId, value?)`, `anointRecipe(passiveId)`, `passiveNode(id)`, `iconUrl(key)`, `humanizeMetadataId(id)`

- [ ] **Step 1: Write failing tests for Maxroll PoE 2 capture and graceful metadata-ID fallback**

Test `guideFromPlannerResponse` with real PoE 2 planner shape (`profiles[]` with `equipment.variants`, `skills.steps`, `passives.variants`, `questMods`, `skillRotations`, `lootfilterLinks`, `items`), `guideFromLoaderData` with Remix `branch-posts` guide payload, malformed payloads returning `null`, and `GameDataLookup.gemById` resolving both loaded `data.min.json` entries and graceful humanized fallbacks (`Metadata/Items/Gems/SupportGemArcaneTempoTwo` → `Arcane Tempo II`, `Metadata/Items/Gems/SkillGemArc` → `Arc`) when `data.min.json` is empty or missing a new patch gem (Review Focus #4).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/maxroll-capture.test.ts tests/gamedata-lookup.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `capture.ts`, `importer.ts`, `store.ts`, and `lookup.ts`**

Implement pure normalization for PoE 2 planner profiles, Remix guide extraction, disk-cached `GameDataStore` storing `data.min.json`, `tree405.json`, `gemAcquisition.min.json`, `trade_stats.json`, `uniques.json`, and `GameDataLookup` with `humanizeMetadataId` fallback.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/maxroll-capture.test.ts tests/gamedata-lookup.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/main/maxroll src/main/gamedata tests/maxroll-capture.test.ts tests/gamedata-lookup.test.ts
git commit -m "feat: add Maxroll PoE 2 capture, importer, and game data lookup"
```

---

### Task 3: PoE 2 Build Sheet, Passive Tree & Variant Diff Engine

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\main\build\sheet.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\build\passive-tree.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\build\diff.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\build-sheet.test.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\passive-tree.test.ts`

**Interfaces:**
- Consumes: `GuideDoc`, `GameDataLookup`
- Produces:
  - `buildPoe2Sheet(doc: GuideDoc, variantIndex: number, lookup: GameDataLookup): Poe2BuildSheet`
  - `selectSkillStepForLevel(steps: SkillStep[], level: number | undefined): number`
  - `detectDuplicateSupports(groups: SkillGroup[]): Map<string, string[]>` (maps support gem ID → active skill names using it, Review Focus #5)
  - `buildPassiveTreeView(doc: GuideDoc, variantIndex: number, treeData: unknown, stepIndex?: number): PassiveTreeViewModel`
  - `diffVariants(a: Poe2BuildSheet, b: Poe2BuildSheet): VariantDiff`

- [ ] **Step 1: Write failing tests for `buildPoe2Sheet`, duplicate-support detection, Weapon Set assignment, and `buildPassiveTreeView`**

Assert:
- `buildPoe2Sheet` resolves all 17 PoE 2 slots (`Weapon`, `Offhand`, `Weapon2`, `Offhand2`, `Helm`, `BodyArmour`, `Gloves`, `Boots`, `Amulet`, `Ring`, `Ring2`, `Belt`, `Flask1`, `Flask2`, `Charm1`–`3`), extracts `priority.required` + `priority.optional`, resolves rune sockets and amulet anoint recipe, builds `skillSteps` with active + linked supports + `weaponSet` (1/2/both), computes Spirit budget, maps `questMods`, and generates grouped Uncut Gem + Gear shopping list.
- `selectSkillStepForLevel` parses `"Level 2: Clearfell"`, `"Level 3 to 5"`, `"Level 22+"` step names and picks the highest matching step for a character level.
- `detectDuplicateSupports` flags a support gem linked to 2 different active skills (Review Focus #5).
- `buildPassiveTreeView` replays `history[]` (`add`, `remove`, `set1`, `set2`), attaches `attributes` (`STR`/`DEX`/`INT` on travel nodes), and computes bounded 2D canvas coordinates + connections.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/build-sheet.test.ts tests/passive-tree.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `sheet.ts`, `passive-tree.ts`, and `diff.ts`**

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/build-sheet.test.ts tests/passive-tree.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/main/build tests/build-sheet.test.ts tests/passive-tree.test.ts
git commit -m "feat: add PoE 2 build sheet, passive tree model, and variant diff"
```

---

### Task 4: PoE 2 Clipboard Parser (Gear, Gems, Uncut Gems, Waystones)

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\main\poe2\clipboard-parser.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\clipboard-parser.test.ts`

**Interfaces:**
- Consumes: `@shared/poe2-types`
- Produces:
  - `isPoe2ClipboardText(text: string): boolean`
  - `parsePoe2Clipboard(text: string): ParsedClipboardEntry | null`
    - Discriminated union by `kind`:
      - `'equipment'` (slot candidates, itemClass, rarity, name, baseType, ilvl, quality, sockets, runes, requirements, implicits, explicits, fractured, corrupted, advancedAffixes: `{ prefixes, suffixes, openPrefixes, openSuffixes }`, weaponDps?, defences?)
      - `'skill_gem'` (name, level, quality, corrupted, spiritCost?, gemTags, isSupport: false)
      - `'support_gem'` (name, level, quality, tier?, gemTags, isSupport: true)
      - `'uncut_gem'` (`uncutKind: 'skill' | 'support' | 'spirit'`, `level: number`)
      - `'waystone'` (name, tier, rarity, mods, waystoneDropChance?)
      - `'currency'` (name, stackSize?)

- [ ] **Step 1: Write failing tests covering all PoE 2 clipboard item formats (Review Focus #1 & #3)**

Include fixtures for:
- Standard `Ctrl+C` Rare Staff with Runes & Corrupted tag
- Advanced `Ctrl+Alt+C` Rare Body Armour with `{ Prefix Modifier "Seraphim's" (Tier: 2) }` and `{ Suffix Modifier ... }` proving prefix/suffix count & open-slot calculation
- Unique Amulet with Allocated Passive (`Allocates ...`)
- Active Skill Gem (`Item Class: Skill Gems`, `Arc`, `Level: 11`), Spirit Gem (`Archmage`, `Reservation: 100 Spirit`), Support Gem (`Item Class: Support Gems`, `Arcane Tempo`)
- `Uncut Skill Gem` (Level 7), `Uncut Support Gem` (Level 2), `Uncut Spirit Gem` (Level 8)
- Rare Waystone (Tier 12) with multiple dangerous map modifiers
- Non-PoE2 clipboard strings (URLs, code snippets, empty strings) returning `null` cleanly

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/clipboard-parser.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `clipboard-parser.ts`**

Split on `--------` sections, parse `Item Class:` header, handle `\r\n` and `\n`, parse `{ Prefix/Suffix Modifier ... (Tier: N) }` lines when present, extract numeric mod values for DPS/resist/attribute calculations, and classify Uncut/Skill/Support/Waystone/Equipment entries cleanly.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/clipboard-parser.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/main/poe2/clipboard-parser.ts tests/clipboard-parser.test.ts
git commit -m "feat: implement PoE 2 clipboard parser for gear, gems, uncut gems, and waystones"
```

---

### Task 5: Gem Advisor, Item Verdict & Waystone Danger Engines

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\main\poe2\gem-advisor.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\poe2\item-verdict.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\poe2\waystone-check.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\gem-advisor.test.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\item-verdict.test.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\waystone-check.test.ts`

**Interfaces:**
- Consumes: `Poe2BuildSheet`, `ParsedClipboardEntry`, `GameDataLookup`, `CharacterGearState`, `Ee2MapStat[]`
- Produces:
  - `adviseForGem(entry: ParsedSkillGem | ParsedSupportGem | ParsedUncutGem, sheet: Poe2BuildSheet, opts: { characterLevel?: number; checkedGems: Record<string, boolean>; lookup: GameDataLookup }): GemAdvice`
  - `evaluateItemVerdict(item: ParsedEquipment, sheet: Poe2BuildSheet, opts: { equipped?: Record<GearSlotKey, ParsedEquipment>; character?: Character }): ItemVerdict`
  - `checkWaystoneDanger(waystone: ParsedWaystone, sheet: Poe2BuildSheet, ee2MapRules?: Ee2MapStat[]): WaystoneVerdict`

- [ ] **Step 1: Write failing tests for all three engines**

Assert:
- `adviseForGem` on `SkillGem` (`Arc`) returns exact ordered Support Gems from active step, marks already-checked supports, flags supports already used on another skill (Review Focus #5), and includes Weapon Set & step name.
- `adviseForGem` on `Uncut Support Gem (Level 2)` returns unchecked Tier I–II build supports ranked by primary skill first, with target skill name (`"Cut Arcane Tempo II → link to Arc"`).
- `adviseForGem` on `Support Gem` returns which skill(s) in the build want it (or `"Not used in this build"`).
- `evaluateItemVerdict` matches copied item's mods against Maxroll `priority.required` & `priority.optional`, returns `'upgrade' | 'craft' | 'sidegrade' | 'sell'`, reports matched vs missing priority stats, calculates resistance/attribute deltas vs equipped slot, and produces an open-prefix/suffix crafting hint when `Ctrl+Alt+C` affix counts are present.
- `checkWaystoneDanger` flags build-incompatible mods (e.g., `Less Recovery Rate` / `Players cannot Regenerate` for Mana/ES builds, `Reflect`, `-Max Res`) merged with EE2's configured `maps.selectedStats`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/gem-advisor.test.ts tests/item-verdict.test.ts tests/waystone-check.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `gem-advisor.ts`, `item-verdict.ts`, and `waystone-check.ts`**

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/gem-advisor.test.ts tests/item-verdict.test.ts tests/waystone-check.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/main/poe2/gem-advisor.ts src/main/poe2/item-verdict.ts src/main/poe2/waystone-check.ts tests/gem-advisor.test.ts tests/item-verdict.test.ts tests/waystone-check.test.ts
git commit -m "feat: add Gem Advisor, Maxroll Item Verdict, and Waystone Danger engines"
```

---

### Task 6: Exiled Exchange 2 Bridge, Passive Clipboard Watcher & Skills (`G`) Companion Watcher

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\main\ee2\config-reader.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\ee2\clipboard-watch.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\live\panel-companion.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\ee2-config-reader.test.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\ee2-clipboard-watch.test.ts`
- Test: `C:\Dev\PoE2Grimoire\tests\panel-companion.test.ts`

**Interfaces:**
- Consumes: `parsePoe2Clipboard`, `Win32` interface (`keyDown`, `clipboardSequenceNumber`)
- Produces:
  - `readEe2Config(path?: string): Ee2ConfigSummary | null` (extracts `leagueId`, `hotkeys: string[]`, `priceCheckHotkeys: string[]`, `restoreClipboard`, `mapStats`, `windowTitle`)
  - `findHotkeyConflicts(grimoireHotkeys: Record<string, string>, ee2: Ee2ConfigSummary | null): HotkeyConflict[]`
  - `ClipboardWatcher` class: polls `GetClipboardSequenceNumber()` (only while PoE 2 or EE2 is foreground), detects whether `Ctrl+D` / `Alt+D` was recently pressed (`source: 'ee2-ctrl-d' | 'ctrl-c'`), deduplicates by sequence number, ignores non-PoE2 clipboard text, emits `'entry'` with `{ entry, source, cursor }` (Review Focus #1).
  - `PanelCompanionWatcher` class: chat-safe passive key-edge detector for `G` (Skills panel) and `P` (Passives panel) — tracks `Enter` chat state and `Esc` close, only fires when `game.foreground` is true and `!chatOpen`, emits `'toggle'` / `'close'` (Review Focus #2).

- [ ] **Step 1: Write failing tests for EE2 config parsing, hotkey conflict detection, clipboard sequence deduplication, and chat-safe `G`/`P` key watching**

Pin Review Focus #1 (duplicate seq numbers ignored, non-PoE2 text ignored, `Ctrl+D` tagged as `ee2-ctrl-d` for offset placement) and Review Focus #2 (pressing `Enter` then `g` while chatting does NOT toggle Skills Companion; pressing `Enter` again exits chat and then `g` toggles it; `Esc` closes companion and clears chat).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run tests/ee2-config-reader.test.ts tests/ee2-clipboard-watch.test.ts tests/panel-companion.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `config-reader.ts`, `clipboard-watch.ts`, and `panel-companion.ts`**

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run tests/ee2-config-reader.test.ts tests/ee2-clipboard-watch.test.ts tests/panel-companion.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/main/ee2 src/main/live tests/ee2-config-reader.test.ts tests/ee2-clipboard-watch.test.ts tests/panel-companion.test.ts
git commit -m "feat: add Exiled Exchange 2 bridge, clipboard watcher, and chat-safe G/P companion"
```

---

### Task 7: Electron Main Shell, Win32 Overlay Windows & Maxroll PoE 2 WebPane

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\main\paths.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\store.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\settings.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\library.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\win32.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\no-activate.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\game-watch.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\hotkeys.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\tray.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\web\blocker.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\web\page-scripts.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\web\pane.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\windows\codex.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\windows\hud.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\windows\companion.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\windows\bubble.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\app.ts`
- Create: `C:\Dev\PoE2Grimoire\src\main\index.ts`
- Create: `C:\Dev\PoE2Grimoire\src\preload\index.ts`

**Interfaces:**
- Consumes: All modules from Tasks 1–6
- Produces: Complete Electron main process with typed IPC (`Invokes` / `Pushes`), 4 managed windows (`CodexWindow`, `HudWindow`, `CompanionWindow`, `BubbleWindow` with EE2-aware opposite-side placement), and passive `WebPane` network tap matching:
  - `assets-ng\.maxroll\.gg/poe2planner/game/(data\.min|tree\d+|endgame\d*|gemAcquisition\.min|trade_stats|uniques)\.json`
  - `planners\.maxroll\.gg/profiles/(?:load/)?poe2/([a-z0-9]+)`
  - `maxroll\.gg/poe2/build-guides/[^?#]+\?[^#]*_data=`

- [ ] **Step 1: Port & adapt Win32 (`POEWindowClass` + `GetClipboardSequenceNumber`), `no-activate.ts`, `game-watch.ts`, `store.ts`, `settings.ts`, `library.ts`, `hotkeys.ts`, and `tray.ts`**

Ensure `win32.ts` supports both `PathOfExileSteam.exe` and `PathOfExile.exe` / `PathOfExile_x64.exe`, exposes `clipboardSequenceNumber(): number` via `user32.GetClipboardSequenceNumber`, and lazily loads `koffi` so unit tests stay pure.

- [ ] **Step 2: Implement `WebPane` (`pane.ts`, `page-scripts.ts`, `blocker.ts`) for `maxroll.gg/poe2`**

Use `persist:maxroll-poe2` session, passive CDP/webRequest response capture for PoE 2 planner & game data JSONs, and clean compact CSS.

- [ ] **Step 3: Implement `CodexWindow`, `HudWindow`, `CompanionWindow`, and `BubbleWindow`**

`BubbleWindow` accepts `source: 'ee2-ctrl-d' | 'ctrl-c'`: when `ee2-ctrl-d`, offset horizontally to the opposite half of the screen / safe right-or-left anchor so it sits cleanly beside Exiled Exchange 2's popup without covering it. `CompanionWindow` docks cleanly to the right edge of PoE 2's Skills (`G`) panel (or user-dragged anchor) with `noactivate64.dll`.

- [ ] **Step 4: Wire `PoE2GrimoireApp` (`app.ts`), `index.ts`, and sandboxed `preload/index.ts`**

Connect IPC handlers for Library CRUD, variant switch, gear checklist, gem check-off (`toggleGemChecked`), `equipCopiedItem`, `syncEe2Config`, Companion toggle, HUD pins, and Search.

- [ ] **Step 5: Run typecheck & unit tests**

Run: `npm run typecheck` and `npm test`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/main src/preload
git commit -m "feat: implement PoE 2 Electron shell, Win32 watchers, WebPane, and overlay windows"
```

---

### Task 8: Wraeclast Theme System & Main Overlay UI (Library, Build Sheet, Paperdoll, Skills, Passive Tree, Plan, Settings)

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\renderer\codex.html`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\main.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\App.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\styles\tokens.css`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\styles\base.css`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\styles\poe-chrome.css`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\styles\build.css`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\components\PoeTooltip.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\components\GemBadge.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\components\ResAttrBar.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\Library.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\Build.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\build\Paperdoll.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\build\SkillsView.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\build\PassiveTreeView.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\build\PlanView.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\Palette.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\Settings.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\views\WebPane.tsx`
- Copy fonts (`Cinzel-Variable.ttf`, `AlegreyaSans-*.ttf`) and base icons into `src/renderer/src/assets/`

**Interfaces:**
- Consumes: `window.poe2` preload bridge (`Invokes` / `Pushes`), `Poe2BuildSheet`, `PassiveTreeViewModel`
- Produces: Complete Wraeclast-styled React UI for the main docked/windowed panel.

- [ ] **Step 1: Build Wraeclast design tokens (`tokens.css`, `poe-chrome.css`) and reusable PoE 2 components (`PoeTooltip`, `GemBadge`, `ResAttrBar`)**

Implement basalt/obsidian surfaces, hammered bronze borders, ornate rarity tooltip headers (Normal/Magic/Rare/Unique/Gem), STR/DEX/INT socket rings, Spirit badge, and the 6 PoE 2 accent themes (`exalted`, `vaal`, `spirit`, `storm`, `chaos`, `ritual`).

- [ ] **Step 2: Build `Library.tsx`, `WebPane.tsx`, `Palette.tsx`, and `Settings.tsx`**

Include Ascendancy backdrop banners on build cards, paste Maxroll URL input, live Exiled Exchange 2 status panel in Settings (showing detected league, detected EE2 hotkeys, conflict indicators, and `G`/`P` Companion toggle & keybind).

- [ ] **Step 3: Build `Build.tsx` with `Paperdoll.tsx`, `SkillsView.tsx`, `PassiveTreeView.tsx`, and `PlanView.tsx`**

- `Paperdoll`: Weapon Set I/II toggle, 2 Flasks, 3 Charms, Rune pips, Amulet Anoint badge, hover `PoeTooltip`, checklist ticks, and `ResAttrBar`.
- `SkillsView`: Leveling step selector, Active/Spirit/Meta + ordered Support Gem chains with check-off checkboxes, Spirit reservation counter, duplicate-support warnings, and Clear / Single-Target rotations.
- `PassiveTreeView`: Interactive pan/zoom Canvas rendering `tree405.json` nodes/edges/orbits, lit taken path, Weapon Set I/II split highlights, Ascendancy focus jump, allocation step scrubber, and node stat inspector.
- `PlanView`: Uncut Gem shopping list (grouped by Uncut Skill / Spirit / Support Tier), Gear/Unique/Rune shopping list, Variant Diff, Quest Reward choices, and My Gear vs Build.

- [ ] **Step 4: Build & typecheck**

Run: `npm run typecheck` and `npm run build`
Expected: PASS with zero errors

- [ ] **Step 5: Commit**

```bash
git add src/renderer
git commit -m "feat: build Wraeclast-themed main overlay UI, paperdoll, skills, and passive tree"
```

---

### Task 9: Live In-Game Overlay Renderers (Skills Companion Drawer, `Ctrl+D` Sidecar Bubble, HUD Pins) & End-to-End Verification

**Files:**
- Create: `C:\Dev\PoE2Grimoire\src\renderer\hud.html`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\companion.html`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\bubble.html`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\hud\Hud.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\hud\Companion.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\hud\Bubble.tsx`
- Create: `C:\Dev\PoE2Grimoire\src\renderer\src\styles\hud.css`
- Create: `C:\Dev\PoE2Grimoire\README.md`

**Interfaces:**
- Consumes: `window.poe2` pushes (`hud:update`, `companion:update`, `bubble:update`) and invokes (`toggleGemChecked`, `equipCopiedItem`, `dismissBubble`, `openBuildSection`)
- Produces: Three polished, Wraeclast-styled non-activating overlay windows that work live over Path of Exile 2 alongside Exiled Exchange 2.

- [ ] **Step 1: Implement `Companion.tsx` (Live `G` Skills & Support Gem Companion + `P` Passive Next-Steps)**

Compact, high-contrast basalt/brass card showing:
- Active step badge (auto-matched to character level, with `<` / `>` step arrows)
- Every Active/Spirit/Meta skill with its ordered **Support Gems** (STR/DEX/INT colored pills, tier badge, socket count)
- One-click non-activating check-off for each gem + "Missing Supports" summary + Spirit budget bar
- In `passives` mode (`P`): next 10 allocation steps, STR/DEX/INT travel node picks, and next Notable/Keystone

- [ ] **Step 2: Implement `Bubble.tsx` (Exiled Exchange 2 `Ctrl+D` / `Ctrl+C` Sidecar)**

Renders four tailored PoE 2 card layouts:
- **Equipment Verdict:** Verdict pill (`UPGRADE` / `CRAFT` / `SIDEGRADE` / `SELL`), slot match, matched vs missing Maxroll priority stats, resistance/attribute delta pills, open prefix/suffix crafting hint, and one-click `Equip to My Gear` button.
- **Skill Gem Advisor:** Exact recommended Support Gems (1→5) for that skill, already-checked ticks, duplicate-support callouts, Weapon Set badge.
- **Uncut Gem Advisor:** `"Cut This Next"` ranked list of build gems unlockable at the exact Uncut Gem level/tier, with target skill links.
- **Waystone Danger:** Safe / Caution / Avoid badge with highlighted build-breaking and EE2-flagged modifiers.

- [ ] **Step 3: Implement `Hud.tsx` (Floating Pins) and `README.md`**

- [ ] **Step 4: Run full verification suite (`typecheck`, `test`, `build`, and live Electron smoke launch)**

Run:
1. `npm run typecheck`
2. `npm test`
3. `npm run build`
4. Smoke-launch the built Electron app headless/briefly to verify all 4 renderer bundles load cleanly without console/preload errors.

- [ ] **Step 5: Commit**

```bash
git add src/renderer README.md
git commit -m "feat: add live Skills Companion drawer, Ctrl+D EE2 sidecar bubble, and HUD pins"
```

---

## Phase 2 Roadmap (Next Plan, after Phase 1 is verified)
1. Live `Client.txt` / `LatestClient.txt` Watcher (auto character level/class/zone + Campaign permanent-buff Zone HUD).
2. Native PoE 2 `BuildPlanner/*.build` bi-directional import & export.
3. One-click `pathofexile.com/trade2` upgrade query builder (using `trade_stats.json` + EE2's synced league).
4. `.filter` Loot Filter installer/manager (`Documents\My Games\Path of Exile 2\`).
5. Path of Building (PoE2) build code & local XML import.
6. Ask Claude (PoE 2 build-aware assistant + screenshot paste) & Pinnable PoE 2 Cheat Sheets (Distilled Emotion anoints, Runes/Soul Cores, Campaign Buffs, Trials).
