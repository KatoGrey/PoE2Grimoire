# PoE2Grimoire

A Windows companion for Path of Exile 2. Follow a Maxroll guide, a Path of Building 2 build or a native PoE 2 plan. See your next passive, check support sockets and compare a drop without leaving the game.

[Windows quick start](docs/quick-start.md) · [GeForce NOW](docs/geforce-now.md) · [0.8.1 release notes](docs/releases/v0.8.1.md) · [Build from source](#building--testing-from-source)

<p align="center">
  <img src="docs/screenshots/route.png" width="31%" alt="A pinned map marking the current and next passive">
  <img src="docs/screenshots/stats.png" width="31%" alt="Passive stats for the current position and planned build">
  <img src="docs/screenshots/links.png" width="31%" alt="One support gem showing both linked skills">
</p>

## Install on Windows x64

In the GitHub release assets, choose the **Windows ZIP** for the installer and offline field guide, or the **Setup EXE** alone. Compare the file against the release checksum. The installer is unsigned. Extract the ZIP before opening **START HERE.html**.

Press **F6** to open the dock, **Ctrl+F6** for fullscreen and **Shift+F6** for search. Use **G** and **P** beside the in-game panels. Copy an item with **Ctrl+C** or use **Ctrl+D** with Exiled Exchange 2.

### Performance in 0.8.1

Hidden panels stop refreshing until you open them. The item and companion windows warm up when you start playing, and the HUD waits until you have pins. The tooltip reader releases memory after 90 seconds of inactivity. Inactive Maxroll guides can sleep and restore your place when you return. See [what we measured](docs/verification-0.8.1.md).

### New in 0.8.0

- **Smart Hover** shows the numbers it can read. Try **Settings → Hover → Preview Smart Hover** without starting the game.
- **Build → Gear → Personal goals** tracks up to three minimums per slot. A pair of gloves with 22 Life shows **8 short** against a goal of 30. Missing values stay unknown.
- **Economy → Trade → Recent → Compare drops** compares two copied or pasted items for the same slot. Swap A and B to see what you gain and lose.
- **Home → Build timeline** previews each stage of a multi-stage skill plan. See the gems that move, change level or need a new socket before committing to a switch.

<p align="center">
  <img src="docs/screenshots/hover-goals.png" width="38%" alt="The hover card reads 22 Life, sees a matching melee skill level and leaves cold resistance unknown">
  <img src="docs/screenshots/drop-comparison.png" width="26%" alt="A second pair of gloves gives 40 more Life and 7% less cold resistance">
  <img src="docs/screenshots/build-timeline.png" width="26%" alt="Previewing the next gem setup for Blade Plunge and Blade Conduit">
</p>

### New in 0.7.0

1. On **Home → My Exile**, choose **Pin play HUD**. Your next action and next passive stay visible with the panel closed. **F7** hides the pins. Optional character totals inform gear warnings.
2. In **G**, select a skill and set **Your sockets**. Open **Missing** to see what fits now, what needs another socket or level and which cuts are known. Arrows preview another stage. **Switch to stage** commits it and **Follow my level** returns to automatic selection.
3. In **P**, use **Enlarge** for the map. Follow the direction and next stat, mark your progress or undo the last change. Check point and refund changes before jumping ahead.
4. On **Ctrl+C**, compare an item to your saved slot, inspect the evidence and open that same item in Craft Studio. Stack prices show separate index, completed exchange and asking-price evidence when available.
5. In **Settings → Hover**, choose the local game or either GeForce NOW client. Test recognition locally, pick a side per display and adjust the stream delay. **Settings → Layout** includes three text sizes and blue and amber status colors.

<p align="center">
  <img src="docs/screenshots/stage-preview.png" width="27%" alt="Skills showing a read-only preview of Act 3 while following Act 2">
  <img src="docs/screenshots/navigate.png" width="36%" alt="Passive map with the next path, stat and notable">
  <img src="docs/screenshots/price-evidence.png" width="34%" alt="A four-orb stack with a separate player ask, index price and recent exchange trades">
</p>

### Also available since 0.6.0

- **Import PoB2** in Library accepts compressed codes, pasted XML and local builds. Check the import warnings for unsupported fields. The app does not recreate PoB’s damage calculations.
- **Passive Tree → Stats** compares supported direct bonuses between your saved or estimated allocation and the plan. Switch weapon sets to see their separate contributions.
- **Home → Journey → Session Loot & Pace** tracks deliberately logged drops, missing valuations and Exalted Orbs per hour. Sessions are scoped to league and saved character name. Time includes breaks.
- **Library → Share** saves a single build for a friend. Select the second export option to include personal notes and progress. Importing an existing plan preserves your local copy.

Keep experimental hands-free reading disabled during live play. Use **Shift+F8** for a single manual inspection. See [GGG’s developer guidelines](https://www.pathofexile.com/developer/docs).

## Features

See the [Windows quick start](docs/quick-start.md) for first launch, shortcuts, price checks and cloud play. Press **Shift+F6** to search for **Setup**, **Pin passive route**, a gem, an item or a conversion such as `2 div to ex`. **Ctrl+K** opens the same search inside Grimoire. Pause all overlays from the title bar, search or tray. Resume with the panel shortcut or tray.

### Keep your character in sync

The G companion can focus the exact support you copied, name the skill that uses it or tell you that the gem is outside the current stage. Under **Build → Skills**, set your Spirit total before reservation. A tilde indicates the estimate from the default campaign allowance and your saved gear. A saved total stays fixed until you update it or return to the estimate.

Equipment checkmarks follow the actual target for a slot and profile. A new item reopens the slot, even at the same level. Older checkmarks can only be matched to the saved character’s current target.

Under **Settings → Data**, export a private backup of your guides, character, HUD, appearance and local records. Import previews new builds and keeps duplicates intact. Your character and appearance change only when you select those options. Journey checks merge. Existing ledgers, market preferences, comparisons and price goals take priority. Hotkeys, paths, stream permissions and screen-reading choices stay on each device. A backup can contain personal notes and gear.

### Navigate a native build or a Maxroll tree

In **Library → Build code / file**, select an installed build, open a file or paste native JSON. Preview it and select **Add to Library & view tree**. The original document stays intact. Grimoire resolves its string IDs against the cached Maxroll tree and retains the original JSON for re-export. An initial import may need a game data download. A warning reports incomplete matches. The authored file order is the suggested order, even when the file has no numbered steps.

- **Find me** centers the map on your saved point or level estimate. Select a planned node and choose **I’m here** to mark the path through its step. **Use level** clears the marker. Mark trials separately under your Ascendancy name.
- Pin **Home → Passive route** to keep a small map, current position, next node, refund notice and next landmark visible. It follows the active build. With the HUD unlocked, **Mark taken** advances one allocation and **Undo** returns to your previous position. If the same node appears twice, new markers remember which visit you chose. Older markers keep the previous last-visit behavior.
- The **P** companion shows the nearby route. Hover a row to preview the neighborhood. Click its icon or **Mark taken** to save progress in Grimoire. Click **Auto** to resume using your character level. This never allocates a point in game.
- Scroll to zoom, drag to pan, click the minimap to recenter and search node names or stats. **Fit route** frames the selected path. **Full tree** frames the surrounding graph. The history slider previews the author’s sequence, including refunds. Choose **Return** to resume your marker.
- Import a native plan alongside its Maxroll guide to **Compare builds**. Select a difference to see its location. Atlas has a separate map, including when the guide provides no Atlas recommendations.
- For cloud play, read the [GeForce NOW setup guide](docs/geforce-now.md). A local file on the streaming PC must be uploaded and subscribed to via the official account page to appear in a remote session.

### Copy an item and compare prices

With **Prices** and clipboard checks enabled, hover an item in PoE 2 and use **Ctrl+C**. **Ctrl+D** keeps the Exiled Exchange 2 price check alongside Grimoire. Moving the pointer onto a price card pauses the dismissal timer. Choose **Compare player listings** to open the same item in Trade.

- The [poe.ninja overview](https://poe.ninja/docs/api) provides league estimates, trends, activity and equivalents where available. The card separates one item from the copied stack. It checks base type, corruption and supported variants before quoting a unique. A range can span multiple variants. Old or ambiguous data can leave an item unpriced.
- For supported direct pairs, a separate line shows [GGG’s public Currency Exchange history](https://www.pathofexile.com/developer/docs/reference#currencyexchange). The average divides the amount received by the quantity traded over the last completed hour. The range includes extremes and can contain outliers. Neither source guarantees a live order or a sale. Only league/category requests and the hourly digest timestamp are needed for market data.
- A copied stash note such as `~price 3/10 divine` means 3 Divine Orbs for 10 items. The card shows the asking price separately from the index and completed trades. Build fit measures stat priorities, independently of price.
- **Trade → Paste item** accepts one English item block, from a friend or a saved copy. Preview it and use **Ctrl+Enter**. Try the built-in examples to check the layout. Pasted checks stay in the session and leave your gear and in-game tooltip alone.
- **Player asks** lets you combine prices from other checks with amounts you enter. For example, enter `8 ex`, `18 ex / 2` and `0.5 div` on separate lines. Mixed prices require conversion rates for that league. Save your sample, notes and an optional official search link to recall them when checking those rolls again. Clearing session checks leaves saved comparisons intact.
- **Item filters** shows the base, properties and suggested ranges. For rares, use [Shift+Alt+click in the game](https://www.pathofexile.com/forum/view-thread/3932540) to populate the Market from your item. Review the actual modifiers and select comparable listings. Grimoire does not retrieve live seller offers or send whispers. See the [comparison notes](docs/review-comparables.md).

### Send a Maxroll build to PoE 2

1. Open a PoE 2 guide or planner in **Maxroll** or **Guide**. Choose **PoE 2 Planner**, select the desired profile and check its passive, skill and gear counts. The same button appears in Home, Library and Build.
2. Choose **Save to PoE 2** to write a new [native build file](https://www.pathofexile.com/developer/docs/game#build-planner) in your Windows Documents folder under `My Games\Path of Exile 2\BuildPlanner`. Select it in the game. Name collisions produce numbered files. **Copy code** copies the validated JSON. Review any missing node or gem warnings before saving.
3. **Follow in Grimoire** from the page also sets the overlay's followed build. Saving a native file alone leaves your followed build unchanged. The Library accepts a guide URL or a short planner ID such as `5b9x6007`. Use **Build code / file** to paste native JSON or review a local `.build` file.

### Match the build to your character

Set your level in **Home** or **Build** and choose **Match my level** if you previously picked a step manually. **By level** follows the saved level. Journey level notices require confirmation because party members may appear in the log. A level button in Guide jumps to a matching heading when one is available.

Expand **Next** or **Progression** to preview added skills, changed supports and suggested profiles. Explicit author levels take priority over estimates from act names. Gear and tree sets with clear level ranges switch at their own milestones. You can manually select different quest steps at the same level. The native export places the earlier setup in the skill notes for shared quest levels.

The tree starts with a point budget of level minus one. Adjust it for quest points and refunds in **Progression**. The **P** companion and passive preview use that budget, including the shared cost of weapon sets. A marker takes precedence over the estimate. The overlay does not inspect your actual allocations.

### Fullscreen companion and in-game tools

Press **Ctrl+F6** to open Home on the game display. Press it again to hide the companion. **F6** opens your usual dock or window. Use the expand and restore controls to keep the current tab when changing layouts.

- **Home** shows your active Maxroll step, linked supports with completion checks, gear goals, upcoming passives and recent item checks.
- **Market** lets you browse 24 categories of [poe.ninja](https://poe.ninja/docs/api) estimates, compare trends and convert stacks. Star items in one category and select **Pin to HUD** to follow up to six prices while playing. Choose **Shared price league** to override the default from Exiled Exchange 2, your saved character or Standard. Some leagues have no prices. The app caches categories for an hour and labels stale results.
- **Exchange** compares what you give and receive, supports mixed payments and offers whole-number lots. **Watchlist** groups your favorites across categories. Open Details to set a target for a particular league, item and variant. The local history chart needs two observed hours and keeps up to seven days of currency observations. It has gaps while the app is closed.
- **Trade** keeps up to 40 recent item checks for the current session. Save upgrade targets, compare prices and open official PoE 2 listings in your browser. Use EE2 for roll-specific price checks.
- **Journey → Enable tracking** reads zone changes, level notices and deaths from the local English `Client.txt`. Pin your session to see zone reminders. Confirm levels manually because notices can include party members. The 21 campaign reward checks are manual. The tracker keeps chat text and player names out of session history.
- **Stash** values currency counts you enter, keeps snapshots for each league and provides copyable searches. It does not sign into your account or read stash tabs.

### Smart hover and tooltip inspection

The **Smart Hover** control in the companion or **F6** panel enables manual inspection. Press **Shift+F8** to inspect the current tooltip and scan visible labels once with local Windows OCR. Moving between recognized names reuses their saved locations for up to 45 seconds. Press again after scrolling or moving the camera. Esc, a click or a target change clears the snapshot.

In **Settings → Hover**, you can enable **Scan on Skills / Passives** to scan once on the Skills and Passives panel keys. Increase the delay if the panel is still opening during the scan. Optional **Quick inspect** reads one nearby tooltip on an isolated Left Alt tap. The game also receives these keys. Chat tracking relies on Enter and Esc and can lose sync. Disable inspection while typing or sharing sensitive information.

- Skills and supports show Maxroll artwork and socket order for your current step. Inspect a support for the skills that use it or a piece of gear for slot priorities. For exact modifiers or stack sizes use `Ctrl+C`, which also works with inspection off when clipboard checks are enabled.
- **Settings → Hover** controls inspection, build hints, adaptive placement and prices. Placement uses game bounds, Windows scaling, nearby text and open Grimoire windows. Drag the companion to override its default position.
- The reader keeps crops in memory and matches text locally. Hidden or stylized names can be misread. Only the league and category are needed for price requests. [GGG’s overlay rules](https://www.pathofexile.com/developer/docs) limit screen or clipboard reads to one per manual keypress. **Hands-free Auto Hover** is experimental and off by default. Leave it off for live play. It takes additional local screen readings when the pointer rests.

### 1. Live Skills (`G`) & Passives (`P`) Companion Drawer
- Automatically opens beside Path of Exile 2's in-game Skills (`G`) or Passive Tree (`P`) panel using passive key-edge detection (only while PoE 2 is foreground and chat-safe).
- **Skills Mode (`G`):**
  - Selects the matching Maxroll leveling skill step for your character level, with `<` / `>` step controls.
  - Displays Active, Spirit, and Meta skills with ordered **Support Gems (1 → 5)**, attribute colors, support tiers, weapon sets and a Spirit budget where available. Check flagged support restrictions in game, especially when the planner lacks gem data.
  - Select a skill icon to isolate its links. **Missing** filters by unchecked support gems. Copy a gem in game with the drawer open to see matching skills, including the exact socket order. Choose **All** to restore the list.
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
| `Shift+F8` | Inspect the visible English tooltip once when tooltip inspection is enabled |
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
- **Screen reads** are optional and local. Panel shortcuts, Shift+F8 and a configured Left Alt tap can each trigger a single read. The experimental dwell option also initiates screen reads on pointer rest. Keep it off during live play.
- **Passive observation only:** Reads PoE 2's native clipboard output (`Ctrl+C` / `Ctrl+Alt+C` / `Ctrl+D`) via `GetClipboardSequenceNumber()`, observes `G`/`P`/`Esc` key state passively via read-only `GetAsyncKeyState`, and reads Exiled Exchange 2's local `config.json` read-only.

---

## Building & Testing from Source

Requires **Windows 10/11 (64-bit)** and **Node.js 24**. The build compiles the local tooltip reader with the Windows .NET Framework compiler and WinRT metadata. Inspect uses Windows OCR with English language support.

```bash
# 1. Install the locked dependencies and Electron
npm ci
node node_modules/electron/install.js

# 2. Typecheck (TypeScript strict mode)
npm run typecheck

# 3. Run unit test suite (Vitest)
npm test

# 4. Run in development mode
npm run dev

# 5. Build production Electron bundles (out/main, out/preload, out/renderer)
npm run build

# Optional Windows desktop check using a temporary profile and synthetic items
node scripts/check-overlay.cjs

# 6. Package Windows NSIS installer (dist/PoE2Grimoire-Setup-<version>.exe)
npm run dist

# 7. Create the ZIP and verify its contents
npm run share
```

The share script checks the packaged version and native resources, then verifies every file in the ZIP. See the [offline field guide](docs/start-here.html), [verification report](docs/verification-0.8.1.md) and [release workflow](docs/releasing.md).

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
- The application code is available under the [MIT license](LICENSE). Game content, guide content, fonts and third-party code remain subject to their respective licenses.
