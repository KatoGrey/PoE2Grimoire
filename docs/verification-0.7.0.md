# Windows verification for 0.7.0

Checked on a Windows x64 development machine using a separate data folder. The normal installation and active player profile were left in place.

| Check | Observed result |
| --- | --- |
| `npm run typecheck` | Passed with no TypeScript diagnostics |
| `npm test -- --maxWorkers=6` | 1,010 tests across 83 files passed |
| `npm audit --omit=dev` | Zero findings for production dependencies |
| `npm run dist` and `npm run share` | Built the unsigned x64 installer. All five ZIP entries matched the source files. Independently verified both SHA-256 digests. |
| Application archive | Checked version, main entry, preload and four renderer pages. The archive excluded the desktop test harness, profile records, research folder and source maps. |
| Packaged executable | Launched the unpacked application with an empty isolated profile in test mode. It reported 0.7.0, an empty Library, five destinations, four loaded renderer pages and a successful 1440p sample through the renderer bridge. |
| Packaged OCR reader | Both generated labels were recognized at compressed 1080p and 1440p and on the 5120 × 1440 sample. |

## Repeatable desktop checks

Use a separate test profile with a cached leveling guide. For the navigation checks, use a level in the middle of the guide so there is a stage on each side. This run used a level 20 character in Act 2.

1. Pin the play HUD from Home and confirm that the stage, support, socket number and estimated next point appear. Unpin it, enter a resistance and check that the value survives a state refresh.
2. In the Skills drawer, preview Act 3 and verify that Act 2 remains active. Go back, preview again, explicitly switch and select Follow my level. The active stage returned to Act 2. Reducing a skill to one support socket moved later supports into the shopping list’s Later section. Selecting Viper Strike survived closing and reopening the drawer.
3. Mark the next passive, then undo. The original position and confirmation state returned. Enlarge the drawer and compare it to the full tree. Export a native plan to memory, reimport it as a separate build and open its tree. All 143 passive entries mapped and the source guide remained in the Library. Entries can include refunds and repeated visits.
4. Feed an English rare item with an ask to the clipboard handler. With no saved boots, the card indicated limited evidence. Craft Studio opened the correct item. A four-orb stack showed an Exalted conversion, historical exchange price, copied ask and totals. See the [price card](screenshots/price-evidence.png).
5. Switch between the local and browser clients in Settings. Test all three sample frames. Enable larger text, blue and amber status colors and reduced motion. Verify the applied settings in the renderer.
6. Check Home at 1920 × 1080, 2560 × 1440, 3440 × 1440, 5120 × 2160, 3840 × 2160 at 125%, 1920 × 1080 at 150%, 600 × 900 at 120%, 420 × 700 and 420 × 550 at 120%. With emulated window metrics, all five destinations and the first recommendation were visible without scrolling. The measured navigation and content sections had no horizontal overflow.

## Remaining live checks

The desktop run used isolated Electron windows, saved guide data, generated images and simulated clipboard arrivals. It did not install over an existing copy, launch a live game, invoke Exiled Exchange 2, or connect to a GeForce NOW stream. Test focus retention, client-specific hotkeys, tooltip alignment, live price availability and streaming compression in actual sessions. The synthetic OCR test checks the reader and cannot establish streaming compatibility or a particular game's UI scale.
