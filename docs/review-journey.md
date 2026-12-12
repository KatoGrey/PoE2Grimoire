# Journey research and scope

Reviewed on December 12, 2026 against the 1.0 campaign. This is a source review and a local log-format check. No third-party overlay was installed or operated.

## In-game workflows

- [ePOE Leveling Tracker](https://epoe.io/guides/leveling-tracker) follows the route from Client.txt, allows manual navigation and highlights passive rewards. Journey keeps manual act filters and floats matching rewards above the list so backtracking still works.
- [fyi-overlay](https://www.poe2.fyi/) highlights objectives for the current zone. The Journey HUD pin surfaces a local objective alongside the visit count, deaths and zone clock.
- [PoE2Overlay](https://github.com/maluramichael/poe2overlay) ties zone and level updates to the client log and caches its remote guide. Journey ships a small offline checklist. No downloaded guide, executable inspection or game input is required.
- [P4wny's companion](https://github.com/P4wnyhof/p4wny-poe2-companion) separates leveling help, run timers and economy. Journey uses wall time and a recent-visit list to show where a run took time. It does not estimate XP, profit, active playtime or map completions.

## Checklist evidence

[PoE2 Forge’s 1.0 walkthrough](https://www.poe2forge.com/guides/path-of-exile-2-campaign-walkthrough/) provides route context and bonus values. Cross-checks with PoE2DB include the following.

- [Act 1](https://poe2db.tw/us/Act_1) and [Act 2](https://poe2db.tw/us/Act_2) cover early boss rewards, the lute, Ancient Vows and the letter.
- [Act 3](https://poe2db.tw/us/Act_3) covers the Crypts, Silverfist, Ignagduk, Blackjaw and the blood sacrifice.
- [Act 4](https://poe2db.tw/us/Act_4), [Dark Mists](https://poe2db.tw/us/Dark_Mists) and [Tribal Medicine](https://poe2db.tw/us/Tribal_Medicine) cover island quests and the trials.
- [Act 5](https://poe2db.tw/us/Act_5), [Restoring the Supply](https://poe2db.tw/us/Restoring_the_Supply) and [Dear Veronica](https://poe2db.tw/us/Dear_Veronica) identify the waterwheel and arena quests.
- The list intentionally covers selected rewards. [Act 6 data](https://poe2db.tw/us/Act_6) did not substantiate a permanent bonus. Areas with unclear launch rewards, including the Sisters of Garukhan, are omitted. Bonus lines highlight one benefit and may omit other loot or respec points. Recheck against the game after patches.

## Data flow and limitations

The tracker is off by default. Enabling it checks common Steam, standalone and Epic installation paths. Custom installations can point to a local Client.txt. The tracker opens the file read-only. It keeps the selected path in settings. It never saves a copy of a log line, chat, character identity or run history. Manual reward IDs persist in local storage for each followed build, with a separate default list when no build is followed. These checks are independent of imported planner choices.

A local Steam installation showed scene-source and area generation records, alongside level and death notices. The checks counted matching formats only. Loading placeholders and act screens can appear as scene changes. The parser ignores those, matches anchored English system messages and also supports the older area-entry message. A logged party member's level or death can count. Applying a level to the saved build requires a click.

The latest 256 KiB can restore a last-known zone and level when tracking starts. It never seeds deaths, elapsed time or visits. File replacement or detected truncation re-establishes that baseline, which can miss the first events in a new file. A truncate-and-refill that grows beyond the previous offset between polls may go undetected. Incomplete lines remain on disk until a newline arrives. A run begins on a new event or manual timer start. Time uses the observation clock, includes menus and breaks, and has roughly one poll of precision. Re-entering an identically named zone without a fresh generation marker can merge visits. Disabling tracking clears in-memory session stats.
