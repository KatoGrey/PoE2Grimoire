# PoE2Grimoire

**Your Maxroll Path of Exile 2 build guides as an in-game Wraeclast overlay** — featuring a live non-activating **Skills (`G`) & Passives (`P`) Companion**, an **Uncut Gem & Support Advisor**, an **Exiled Exchange 2 (`Ctrl+D`) Build Verdict Sidecar**, an interactive **Passive Tree**, and **Click-Through HUD Pins**.

---

## Features

### Fullscreen companion and in-game tools

Press **Ctrl+F6** to open Home on the game display. Press it again to hide the companion. **F6** opens your usual dock or window. Use the expand and restore controls to keep the current tab when changing layouts.

- **Home** shows your active Maxroll step, linked supports with completion checks, gear goals, upcoming passives and recent item checks.
- **Market** lets you browse 24 categories of [poe.ninja](https://poe.ninja/docs/api) estimates, compare trends and convert stacks. Star items in one category and select **Pin to HUD** to follow up to six prices while playing. Choose **Shared price league** to override the default from Exiled Exchange 2, your saved character or Standard. Some leagues have no prices. The app caches categories for an hour and labels stale results.
- **Trade** keeps up to 40 recent item checks for the current session. Save upgrade targets, compare prices and open official PoE 2 listings in your browser. Use EE2 for roll-specific price checks.
- **Journey → Enable tracking** reads zone changes, level notices and deaths from the local English `Client.txt`. Pin your session to see zone reminders. Confirm levels manually because notices can include party members. The 21 campaign reward checks are manual. The tracker keeps chat text and player names out of session history.
- **Stash** values currency counts you enter, keeps snapshots for each league and provides copyable searches. It does not sign into your account or read stash tabs.

### Inspect a tooltip

Turn on **Inspect** in the `G` companion or `F6` panel. Hover a visible English tooltip and press **Shift+F8**. Windows OCR reads one crop near the pointer on demand. The card lets clicks pass through and disappears when you move away. Toggle **Prices** independently for supported currencies and listed uniques.

- Skills and supports show Maxroll artwork and socket order for your current step. Inspect a support for the skills that use it or a piece of gear for slot priorities. For exact modifiers or stack sizes use `Ctrl+C`, which also works with Inspect off when clipboard checks are enabled.
- **Settings → Hover** controls inspection, build hints, adaptive placement and prices. Placement uses game bounds, Windows scaling, nearby text and open Grimoire windows. Drag the companion to override its default position.
- The reader keeps crops in memory and matches text locally. Hidden or stylized names can be misread. Only the league and category are needed for price requests. In line with [GGG’s overlay policy](https://www.pathofexile.com/developer/docs#policy), screen and clipboard text reads require a manual inspection, copy or price-check keypress.

### 1. Live Skills (`G`) & Passives (`P`) Companion Drawer
- Automatically opens beside Path of Exile 2's in-game Skills (`G`) or Passive Tree (`P`) panel using passive key-edge detection (only while PoE 2 is foreground and chat-safe).
- **Skills Mode (`G`):**
  - Selects the matching Maxroll leveling skill step for your character level, with `<` / `>` step controls.
  - Displays Active, Spirit, and Meta skills with ordered **Support Gems (1 → 5)**, attribute colors, support tiers, weapon sets and a Spirit budget where available. Check flagged support restrictions in game, especially when the planner lacks gem data.
  - Click a gem in the companion to check it off. When the same support appears on several skills, each link has its own checkbox. The Build Sheet and Plan shopping list stay synchronized.
- **Passives Mode (`P`):**
  - Highlights your **Next Notable** and **Next Keystone** (`X pts away`).
  - Lists your next 10 passive allocations in order with `STR`/`DEX`/`INT` travel-node picks and Weapon Set `I`/`II` split badges.

### 2. Exiled Exchange 2 (`Ctrl+D`) Sidecar & Clipboard Advisor (`Ctrl+C`)
One `Ctrl+D` press gives you Exiled Exchange 2's market price check AND PoE2Grimoire's Build Verdict side-by-side without overlapping or fighting over hotkeys.
- **Gear Verdict (`UPGRADE` / `CRAFT` / `SIDEGRADE` / `SELL`):**
  - Scores copied equipment (`0–100`) against your active build variant's priority stats, target Uniques, and equipped `My Gear` slot.
  - Displays matched/missing priority stat chips, signed **Resistance (`F`/`C`/`L`/`Ch`)**, **Attribute (`STR`/`DEX`/`INT`)**, **DPS %**, and **ES/Armour/Evasion** deltas, plus cap/requirement warnings.
  - Surfaces hammered-gold **Crafting Hints** when `Ctrl+Alt+C` reveals open Prefix/Suffix slots.
  - One-click **Equip to My Gear** directly from the non-activating sidecar bubble.
- **Skill, Support & Uncut Gem Advisor (`"Cut This Next"`):**
  - Hover any **Uncut Skill, Spirit, or Support Gem** and press `Ctrl+C` (or `Ctrl+D`) to see a ranked list of unchecked gems from your build unlockable at that exact level or tier (`PRIMARY` / `NEXT`, target skill link, and one-click check-off).
  - Hover any **Skill Gem** to see its exact recommended Support Gems (1 → 5), Weapon Set, Spirit cost, and duplicate warnings; hover any **Support Gem** to see which active skill(s) in your build use it.
- **Waystone Danger Checker (`AVOID` / `CAUTION` / `SAFE TO RUN`):**
  - Flags build-breaking modifiers derived from your build's traits (CI, MoM, ES, Armour, Evasion, Leech, Regen, Crit, Elemental/Physical/Chaos damage), synced Exiled Exchange 2 map warning rules, and high-lethality Waystone mods.
- **Automatic Exiled Exchange 2 Sync:**
  - Watches `%APPDATA%\exiled-exchange-2\apt-data\config.json` (read-only) to auto-sync your active league, map warning rules, and hotkeys so PoE2Grimoire automatically detects and warns about any hotkey conflicts.

### 3. Full Wraeclast Build Sheet & Floating HUD Pins
- **Maxroll Capture & Offline Library:** Browse `maxroll.gg/poe2/build-guides` inside the built-in tab; guides, planner profiles, and PoE 2 game data cache locally under `%APPDATA%\PoE2Grimoire\` for offline play. Opt-in Direct Importer is available in Settings (off by default).
- **Build Sheet Views:** Character Paperdoll (Weapon Sets I/II, 2 Flasks, 3 Charms, Runes/Soul Cores, Amulet Anoint, PoE-styled hover tooltips, Res/Attr/Spirit bar), Skills & Rotations, Interactive Canvas Passive Tree (pan/zoom, Weapon Set I/II split, step scrubber), and Plan (Uncut Gem & Gear shopping lists, Variant Transition Diff, Permanent Campaign Quest Rewards, My Gear vs Build).
- **Floating HUD Pins (`F7`):** Click-through translucent Wraeclast cards for Active Skills, Missing Gear Priorities, Campaign Quest Rewards, and Personal/Custom Notes with configurable opacity, scale, width, and anchor position.
- **6 Chrome Accent Themes:** Exalted Gold, Vaal Crimson, Spirit Teal, Storm Sapphire, Chaos Amethyst, and Ritual Viridian (gameplay rarity, attribute, and verdict colors stay locked to authentic PoE 2 semantics).

---

## Default Hotkeys

PoE2Grimoire never binds or intercepts Exiled Exchange 2's default hotkeys (`Ctrl+D`, `Alt+D`, `Shift+Space`, `F5`, `F9`).

| Hotkey | Action |
| --- | --- |
| `F6` | Toggle main PoE2Grimoire overlay panel |
| `Ctrl+F6` | Open fullscreen Home or hide the fullscreen companion |
| `Shift+F8` | Inspect the visible English tooltip once when Inspect is enabled |
| `F7` | Toggle floating HUD Pins |
| `Shift+F6` | Open overlay directly into Quick Search (`Ctrl+K`) |
| `Ctrl+F7` | Toggle Peek click-through mode (hold Peek key to interact) |
| `G` | Auto-toggle Live Skills & Support Gem Companion (in-game, passive) |
| `P` | Auto-toggle Live Passive Tree Next-Steps Companion (in-game, passive) |
| `Ctrl+D` | Exiled Exchange 2 price check + PoE2Grimoire Sidecar Verdict (passive clipboard watch) |
| `Ctrl+C` / `Ctrl+Alt+C` | Inspect any Item, Skill/Support/Uncut Gem, or Waystone (passive clipboard watch) |
| `Ctrl+K` | Global Search inside the overlay (builds, skills, supports, uniques, notables, runes, anoints) |
| `Ctrl+1` – `Ctrl+4` | Switch main overlay tabs (Library, Build, Guide, Maxroll) |
| `Ctrl+5` – `Ctrl+9` | Switch tools (Home, Market, Trade, Journey, Stash) |
| `Esc` | Dismiss Companion drawer or hide docked overlay |

Use Settings to change overlay shortcuts. Inspect and the numbered tab shortcuts are fixed.

---

## How the overlay interacts with PoE 2

- **Zero memory reading:** Never reads or inspects Path of Exile 2 process memory.
- **Zero game injection:** Never injects DLLs or hooks into Path of Exile 2. (`resources/live/noactivate64.dll` only subclasses PoE2Grimoire's own Electron overlay windows to return `MA_NOACTIVATE` on click so PoE 2 keeps focus and audio.)
- **Zero automated gameplay or synthetic input:** Never sends keystrokes, mouse clicks, or macros into Path of Exile 2.
- **Passive observation only:** Reads PoE 2's native clipboard output (`Ctrl+C` / `Ctrl+Alt+C` / `Ctrl+D`) via `GetClipboardSequenceNumber()`, observes `G`/`P`/`Esc` key state passively via read-only `GetAsyncKeyState`, and reads Exiled Exchange 2's local `config.json` read-only.

---

## Building & Testing from Source

Requires **Windows 10/11 (64-bit)** and **Node.js 20+**. The build compiles the local tooltip reader with the Windows .NET Framework compiler and WinRT metadata. Inspect uses Windows OCR with English language support.

```bash
# 1. Install dependencies
npm install

# 2. Typecheck (TypeScript strict mode)
npm run typecheck

# 3. Run unit test suite (Vitest)
npm test

# 4. Run in development mode
npm run dev

# 5. Build production Electron bundles (out/main, out/preload, out/renderer)
npm run build

# 6. Package Windows NSIS installer (dist/PoE2Grimoire-Setup-<version>.exe)
npm run dist
```

### Project Layout

- `src/main/` — Electron main process, Win32 watchers, Maxroll capture/importer, PoE 2 clipboard parser, Gear Verdict, Gem/Uncut Advisor, Waystone Danger Checker, EE2 bridge, and non-activating overlay window managers.
- `src/preload/` — Sandboxed CommonJS preload bridge (`window.poe2`).
- `src/shared/` — Process-agnostic TypeScript domain models, IPC contracts, layout math, and Peek helpers.
- `src/renderer/` — Four Vite renderer bundles: `codex.html` (main overlay shell), `companion.html` (Skills/Passives drawer), `bubble.html` (`Ctrl+D` sidecar), and `hud.html` (click-through HUD pins).
- `native/noactivate/` — C source for `resources/live/noactivate64.dll`.
- `native/hover/` — Windows tooltip reader. Run `resources\live\TooltipReader.exe --self-test` after building to check OCR against a generated sample.
- `tests/` — Vitest test suites covering Maxroll capture, build sheet normalization, passive tree replay, clipboard parsing, gem/item/waystone evaluation, EE2 integration, and renderer UI helpers.

---

## Credits & Legal

- **Path of Exile 2** and all game terminology, item classes, and skill/passive concepts are trademarks of **Grinding Gear Games**. PoE2Grimoire is an independent community tool and is not affiliated with or endorsed by Grinding Gear Games.
- **Maxroll** (`maxroll.gg/poe2`) builds and planner data belong to their respective authors and Maxroll.gg.
- **Exiled Exchange 2** compatibility reads user-local configuration for hotkey deconfliction and sidecar cooperation; PoE2Grimoire is an independent project.
- **Fonts:** Bundled locally under the **SIL Open Font License 1.1 (OFL)**:
  - **Cinzel** (`src/renderer/src/assets/fonts/OFL-Cinzel.txt`)
  - **Alegreya Sans** (`src/renderer/src/assets/fonts/OFL-AlegreyaSans.txt`)
- **License:** [MIT](package.json)
