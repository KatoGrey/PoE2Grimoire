# PoE2Grimoire — Design & Technical Specification

> Your Maxroll Path of Exile 2 build guides as an in-game Wraeclast overlay — with a live Skills & Support Gem companion, Exiled Exchange 2 `Ctrl+D` build-verdict sidecar, interactive Passive Tree, and Campaign Copilot.

## 1. Goals & Product Philosophy

PoE2Grimoire adapts the battle-tested Electron + React + TypeScript + `koffi` Win32 overlay architecture of `D4Grimoire` (`C:\Dev\D4Grimoire`) into a native **Path of Exile 2** companion built around PoE 2's build and trading systems.

1. **Game interaction.** The app runs outside the game process and sends no synthetic input. [GGG’s guidelines](https://www.pathofexile.com/developer/docs) limit screen and clipboard reads to one per manual keypress. Keep experimental hands-free inspection disabled for live play. Inputs include the following.
   - Passive Windows clipboard inspection (`WM_CLIPBOARDUPDATE` / clipboard watcher) on PoE 2's native `Ctrl+C` / `Ctrl+Alt+C` item/gem copy — which automatically rides alongside Exiled Exchange 2's `Ctrl+D`!
   - Passive `GetAsyncKeyState` read-only edge detection for overlay hotkeys, Peek hold key, and optional in-game panel companions (`G` Skills, `P` Passives).
   - Read-only tailing of PoE 2's official `Client.txt` / `LatestClient.txt` log file.
   - Reading Exiled Exchange 2's `%APPDATA%\exiled-exchange-2\apt-data\config.json` for league & hotkey deconfliction.
   - Reading/writing PoE 2's official `Documents\My Games\Path of Exile 2\BuildPlanner\*.build` JSON and `.filter` files.
2. **Unmistakably Path of Exile 2:** Dark Wraeclast basalt & hammered-brass UI, carved double-bevel tooltip frames, authentic PoE rarity/gem/attribute colors, Ascendancy backdrops, and socket-link visuals.
3. **Flawless in-game Skills & Support Gem guidance:** Opening your in-game Skills panel (`G`) or pressing `Ctrl+C` / `Ctrl+D` on any Skill Gem, Support Gem, or Uncut Gem immediately surfaces exact linked Support Gems, socket order (2→5), Spirit budget, Weapon Set assignment, and which Uncut Gems to engrave next for your current character level & Maxroll build step.
4. **Seamless Exiled Exchange 2 (`Ctrl+D`) synergy:** One `Ctrl+D` keypress gives you Exiled Exchange 2's market price check AND PoE2Grimoire's non-activating Build Verdict sidecar side-by-side without overlapping or fighting over hotkeys.

---

## 2. Global Constraints

- **Platform:** Windows 10/11 64-bit, targeting `Path of Exile 2` (`PathOfExileSteam.exe`, `PathOfExile.exe`, `PathOfExile_x64.exe`, window class `POEWindowClass`, window title `Path of Exile 2`).
- **Tech Stack:** Electron 45+, React 19, TypeScript 5.9 (`strict: true`), `electron-vite`, `vitest`, `koffi`, `zod`, `electron-updater`.
- **Native focus safety:** Reuse `noactivate64.dll` (C source in `native/noactivate/noactivate.c`) so HUD cards, Skills/Passives companions, and `Ctrl+D` verdict bubbles accept clicks (`MA_NOACTIVATE`) without ever stealing keyboard focus or audio from PoE 2.
- **Offline-first saved builds:** Captured Maxroll guide/planner payloads and game data (`data.min.json`, `tree405.json`, `gemAcquisition.min.json`, `trade_stats.json`, `uniques.json`) are cached locally under `%APPDATA%\PoE2Grimoire\` so saved builds and live verdicts work offline.
- **Maxroll compliance:** Primary ingestion is the passive network tap inside the built-in `WebContentsView` (`maxroll.gg/poe2`) as the player opens a guide. Optional Direct Importer (`planners.maxroll.gg/profiles/poe2/:id`) is opt-in via Settings (off by default, matching D4Grimoire).
- **Exiled Exchange 2 non-interference:** Never bind or swallow EE2's configured hotkeys (`Ctrl+D`, `Alt+D`, `Shift+Space`, `F5`, `F9`, or any custom keys read from EE2's `config.json`). Default PoE2Grimoire hotkeys: `F6` (panel), `F7` (HUD pins), `Shift+F6` (search), `Ctrl+F7` (Peek mode).

---

## 3. Visual Identity — Wraeclast Theme System

### Palette & Typography
- **Fonts:** `Cinzel` (display/headers, matching PoE's Fontin-inspired engraved serif aesthetic) + `Alegreya Sans` (high-legibility UI body & stat lines over semi-transparent stone) + tabular numerals for DPS/resists/levels.
- **Surfaces:** Basalt & obsidian layers (`#070709`, `#0d0d11`, `#14141a`, `#1c1b22`, `#25232d`) with weathered bronze/brass borders (`#3a3022`, `#5e4c32`, `#8c7248`, `#c7a568`).
- **Locked Gameplay Semantics (never recolored by accent theme):**
  - Rarity: Normal `#c8c8c8`, Magic `#8888ff`, Rare `#ffff77`, Unique `#af6025`, Gem `#1ba29b`, Currency `#aa9e82`, Quest `#4ae63a`.
  - Attributes & Sockets: STR `#d64545`, DEX `#52c468`, INT `#4e93f0`, Spirit `#e3b65c`, Corrupted/Vaal `#d20000`, Fractured `#a29162`.
  - Verdicts: Upgrade `#52c468`, Craft/Sidegrade `#e3b65c`, Sell/Skip `#8e8982`, Danger/Gap `#e04646`.
- **Accent Themes (chrome only):**
  1. **Exalted Gold** (default — `#c7a568` / `#f0cf8e`)
  2. **Vaal Crimson** (`#c42832` / `#f2545c`)
  3. **Spirit Teal** (`#1ba29b` / `#52d6ce`)
  4. **Storm Sapphire** (`#3b82d6` / `#7cb4ff`)
  5. **Chaos Amethyst** (`#8b52d6` / `#be8cff`)
  6. **Ritual Viridian** (`#3ea860` / `#72db93`)
- **Tooltip & Panel Chrome:** Authentic PoE double-header tooltip bars (left/right ornate endcaps per rarity), subtle radial Ascendancy backdrop art (`assets-ng.maxroll.gg/images/poe2/ascendancy-bkg/<ascendancy>.webp`) in Build headers & Library cards, and rune/socket pips rendered directly on gear slots.

---

## 4. Data Architecture & Maxroll PoE 2 Pipeline

### Verified Maxroll PoE 2 Sources
- **Guide Pages:** `https://maxroll.gg/poe2/build-guides/<slug>` → Remix `window.__remixContext.state.loaderData['branch-posts'].post` (title, slug, TOC, embedded planner IDs, notes/FAQ/changelog).
- **Planner Profiles:** `https://planners.maxroll.gg/profiles/poe2/<id>` → JSON with `data` containing:
  - `profiles[]` (variants: e.g. `Campaign`, `Maps`, `Endgame`, `Aspirational`, `Min-Max`), each with:
    - `class`, `ascendancy`, `level`
    - `equipment.variants[].items` (slot → itemId) and `equipment.variants[].priority` (`required[]` + `optional[]` ranked stat IDs per slot!)
    - `skills.steps[]` (leveling skill steps like `"Level 2: Clearfell"`, `"Maps"`, each holding `skills[]` with `gems[]` where `gems[0]` is Active/Spirit/Meta and `gems[1..]` are ordered linked Support Gems, plus `weaponSet?: 1 | 2`)
    - `passives.variants[]` (`history[]` allocation steps `{ add, remove, set1, set2 }`, `attributes` map of travel node ID → `0=STR | 1=DEX | 2=INT`, `jewels`, `masteries`, `notes`)
    - `atlas.variants[]` (Atlas passive tree)
    - `questMods` (permanent campaign choices: Medallion, Venom Draught, Justice Scale, Act 4 Totem, Tattoos)
    - `skillRotations[]` (Clear / Single Target rotations)
    - `gggBuildId`
  - `items` (map of itemId → `{ base, ilvl, quality, flags, sockets, rarity, stats, mods }`)
  - `lootfilterLinks` (FilterBlade / PoE account filter link)
- **Game Data (captured passively from WebPane or fetched by opt-in Importer):**
  - `https://assets-ng.maxroll.gg/poe2planner/game/data.min.json` (`active_skills`, `granted_effects`, `items`, `mods`, `essences`, `liquid_emotions`, `gem_tags`, `icons`, `characters`)
  - `https://assets-ng.maxroll.gg/poe2planner/game/tree405.json` (`passive_skills`, `passive_tree`, `atlas_passive_tree`, `atlas_sub_trees`)
  - `https://assets-ng.maxroll.gg/poe2planner/game/gemAcquisition.min.json` (Uncut Gem level / tier requirements per gem)
  - `https://assets-ng.maxroll.gg/poe2planner/game/trade_stats.json` (official Trade 2 stat IDs)
  - `https://assets-ng.maxroll.gg/poe2planner/game/uniques.json`

### Normalized Internal Build Model (`Poe2BuildSheet`)
- `meta`: title, author, className, ascendancy, level, variantName, variants[], gggBuildId, lootfilterLink
- `skillSteps`: ordered leveling steps (`name`, `minLevel?`, `groups[]`), where each `SkillGroup` has:
  - `active`: `{ id, name, kind: 'active' | 'spirit' | 'meta', spiritCost?, level, quality, corrupted, attribute, icon, uncutTier? }`
  - `supports`: ordered array of `{ id, name, level, quality, attribute, tier: 1 | 2 | 3, icon, requiredLevel? }`
  - `weaponSet`: `1 | 2 | 'both'`
- `rotations`: Clear / Single-Target combo cards
- `gear`: all PoE 2 slots (`Weapon`, `Offhand`, `Weapon2`, `Offhand2`, `Helm`, `BodyArmour`, `Gloves`, `Boots`, `Amulet`, `Ring`, `Ring2`, `Belt`, `Flask1`, `Flask2`, `Charm1`, `Charm2`, `Charm3`, `Jewels[]`) with resolved item tooltip data, runes/soul cores, amulet anoint (Distilled Emotions recipe), and `priority: { required: PriorityStat[], optional: PriorityStat[] }`
- `passives`: full ordered node allocation list, step boundaries, attribute travel-node picks (`STR`/`DEX`/`INT`), ascendancy nodes, weapon-set I/II split nodes, jewel sockets
- `atlas`: endgame Atlas passive allocations
- `questRewards`: resolved permanent campaign reward picks from `questMods`
- `shoppingList`: missing Uncut Skill/Spirit/Support Gems (grouped by tier), Uniques, Runes/Soul Cores, Distilled Emotions, and key rare bases

---

## 5. Core Features & Live In-Game Companions

### Phase 1 (Core App + Live Skills/Supports Companion + Exiled Exchange 2 Sidecar)

1. **Overlay Shell & Window Management**
   - Docked edge panel (`F6`), Peek click-through mode (`Ctrl+F7` + hold key), Window mode (2nd monitor), multi-monitor & ultrawide presets, system tray, backup/restore.
   - Three non-activating overlay windows (`noactivate64.dll`):
     - **HUD Pin Stack** (`F7` toggle)
     - **Live Companion Drawer** (auto-pops beside PoE 2's Skills `G` or Passive Tree `P` panel, or pinned manually)
     - **Sidecar Verdict Bubble** (pops on `Ctrl+D` / `Ctrl+C` clipboard item/gem/waystone copy, smartly offset away from Exiled Exchange 2's popup!)

2. **Maxroll PoE 2 Browser, Capture & Library**
   - `Library`, `Build`, `Guide`, `Maxroll` (`maxroll.gg/poe2/build-guides`) tabs, `Ctrl+K` global search (builds, skills, supports, uniques, passive notables, runes, anoints), variant switcher + variant diff.

3. **PoE 2 Build Sheet UI**
   - **Character Paperdoll:** Authentic PoE 2 slot layout (Weapon Set I/II toggle, 2 Flasks, 3 Charms, Runes/Soul Core pips, Amulet Anoint badge, PoE-styled hover tooltips, list view toggle, gear checklist, and Resistance/Attribute/Spirit summary bar).
   - **Skills & Support Gems View:** Step selector (e.g., `Level 2: Clearfell` → `Endgame`), linked gem chains with socket count indicators (2→5), STR/DEX/INT color rings, Spirit reservation total, Weapon Set badges, duplicate-support detector, Skill Rotations, and check-off state (`gemProgress`) per build.
   - **Interactive Passive & Ascendancy Tree:** HTML5 Canvas pan/zoom renderer using `tree405.json` coordinates & orbit arcs, lit taken path, Weapon Set I (amber) vs II (cyan) split coloring, Ascendancy sub-tree focus, step scrubber (`history[]`), attribute choice badges on travel nodes, and node hover inspector.
   - **Plan Tab:** Uncut Gem shopping list (by gem tier), Gear/Unique/Rune shopping list, Variant Diff, Quest Rewards checklist, My Gear vs Build comparison.

4. **Flawless In-Game Skills & Support Gem Companion (Signature Feature)**
   - **A. Auto-Companion when opening Skills (`G`) in PoE 2:**
     - Passive key-edge watcher (configurable keybind, default `G`, active only when PoE 2 is foreground and not typing in chat) toggles a sleek, non-activating **Skills & Supports Companion** card docked cleanly to the right edge of the Skills window.
     - Automatically selects the matching **Maxroll Skill Step** for the player's current character level (from `Client.txt` or My Character).
     - Displays every active/spirit/meta skill with its exact linked **Support Gems** in socket priority order, highlights **unchecked/missing supports**, shows **Spirit budget**, and lets the player tick off gems directly on the HUD without losing focus in PoE 2.
     - Pressing `G` again or `Esc` dismisses it smoothly.
   - **B. Instant Clipboard Gem & Uncut Gem Advisor (`Ctrl+C` or `Ctrl+D`):**
     - Hover an **Active/Spirit/Meta Skill Gem** in your Skills (`G`) panel or Inventory and press `Ctrl+C` (or `Ctrl+D`):
       - Immediately shows its exact recommended **Support Gems (Sockets 1→5)** from your active build, which ones you still need, Weapon Set assignment, and any build note for that skill.
     - Hover an **Uncut Skill / Support / Spirit Gem (Level X)** and press `Ctrl+C` (or `Ctrl+D`):
       - Parses the exact Uncut Gem kind and Level/Tier (`Level 7`, `Tier II`, etc.).
       - Cross-references `gemAcquisition.min.json` + your active build's unchecked gems and pops an immediate **"Cut This Next"** ranked list of every gem from your build unlockable at that exact level/tier!
     - Hover a **Support Gem** and press `Ctrl+C` / `Ctrl+D`:
       - Immediately tells you **which Active Skill(s)** in your build use it, whether you already have it socketed, or if it's unused by your build.

5. **Exiled Exchange 2 (`Ctrl+D`) Sidecar & PoE 2 Item Parser**
   - **Full PoE 2 Clipboard Parser:** Parses PoE 2's exact clipboard format (`Item Class:`, `Rarity:`, `Item Level:`, `Quality:`, `Sockets:`, `Rune/Soul Core` enchants, `Requirements:`, `Implicit`/`Explicit`/`Fractured`/`Desecrated`/`Corrupted`, `Waystone Tier`, `Gem Level`, `Uncut` tier, plus `Ctrl+Alt+C` mod tiers & affix types Prefix/Suffix).
   - **Exiled Exchange 2 Integration (`ee2-bridge.ts`):**
     - Watches `%APPDATA%\exiled-exchange-2\apt-data\config.json` to auto-sync:
       - `leagueId` (active league)
       - EE2 hotkeys (`overlayKey`, `price-check` hotkeys, `commands[]`) for automatic conflict detection & display in Settings
       - EE2 map warning stats (`maps.selectedStats`)
     - Passive `WM_CLIPBOARDUPDATE` listener (via lightweight native/Win32 hook or high-speed sequence-number `GetClipboardSequenceNumber()` poll at 60ms while PoE 2 is foreground — zero interference with EE2, works even if user later enables `restoreClipboard: true`!).
     - Smart non-overlapping placement: when triggered via `Ctrl+D` (EE2 price check), anchors the Build Verdict sidecar cleanly to the opposite edge/anchor of the cursor so EE2's market panel and PoE2Grimoire's Build Verdict are both readable simultaneously.
   - **Gear Verdict Engine:**
     - Scores copied item against the active build variant's `equipment.priority` (`required` + `optional` stats), target unique/base, socket count, weapon DPS / armour / ES, and the player's equipped slot in `My Gear`.
     - Computes **Resistance & Attribute deltas** (warns if equipping breaks a resistance cap or gem STR/DEX/INT requirement).
     - Computes **Crafting Hint** when `Ctrl+Alt+C` shows open Prefix/Suffix slots (e.g., *"2P/2S — Open Prefix for +Spell Damage or Mana; safe to Exalt"*).
     - One-click **Equip to My Gear** directly on the non-activating bubble.
   - **Waystone Danger Checker:**
     - Copying any Waystone immediately flags build-breaking mods (derived from build traits like Chaos Inoculation / Mind Over Matter / Leech / Elemental / Physical + EE2's map danger list + custom user rules).

---

### Phase 2 (Campaign Copilot, Native `.build` Sync, Trade 2, Filters, PoB2, Ask Claude)

6. **Live `Client.txt` / `LatestClient.txt` Watcher & Campaign Copilot**
   - Auto-detects PoE 2 Steam/Standalone log path; tails new lines incrementally.
   - Parses `Generating level <N> area "<AreaId>"` and `: <CharName> (<Class>) is now level <L>` (auto-updates Character Name, Class, Level, and current Act/Zone!).
   - **Zone Companion HUD:** Shows permanent campaign rewards in the current zone (+30 Spirit bosses, +10% Resists, +2 Weapon Set Skill Points, Venom Draught, Medallion, Tattoos, Trials) matched against the guide's `questMods`, with persistent completion tracking.
   - **Level-up Milestone Toast/Pin:** Alerts when your level unlocks the next Maxroll `skills.steps[]` transition or key unique level requirement.
   - **Passive Tree Companion (`P` key):** Same passive key-edge auto-drawer as Skills (`G`), showing your next 10 passive steps + STR/DEX/INT travel node choices + next Notable/Keystone.

7. **Native PoE 2 In-Game `BuildPlanner/*.build` Sync**
   - Imports existing `.build` files from `Documents\My Games\Path of Exile 2\BuildPlanner\`.
   - One-click **"Sync to In-Game Planner"** exports the active Maxroll variant into PoE 2's official `.build` JSON format so the in-game passive tree highlights your route natively.

8. **One-Click Trade 2 Query Builder**
   - Uses Maxroll's `trade_stats.json` + EE2's synced `leagueId` to generate pre-filled `https://www.pathofexile.com/trade2/search/poe2/<league>` URLs directly from any gear slot's `priority` stats (or from the `Ctrl+D` sidecar's "Find Better on Trade 2" button), factoring in your missing resistances/attributes.

9. **Loot Filter Manager (`.filter`)**
   - Reads `lootfilterLinks` from the Maxroll build, lists installed `.filter` files in `Documents\My Games\Path of Exile 2\`, and lets you install/update filters or open FilterBlade/PoE account filters directly.

10. **Path of Building (PoE2) Import & Sync**
    - Imports PoB2 build codes (base64 + zlib XML) or local XML files from `Documents\Path of Building (PoE2)\Builds\` as either a library build or your "My Character" gear/tree snapshot.

11. **Ask Claude & Pinnable PoE 2 Cheat Sheets**
    - Port of D4Grimoire's Claude Agent SDK assistant, pre-wired with PoE 2 build tools (active build, `My Gear`, last `Ctrl+D` copied item, passive tree, resistance/Spirit gaps, web search, pasted screenshots).
    - Pinnable reference cards: Permanent Campaign Buffs checklist, Distilled Emotion Anoint table (sourced from `data.min.json`'s `liquid_emotions`), Runes & Soul Cores table, and Trial of the Sekhemas / Chaos boon/affliction guide.
