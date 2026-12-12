# Windows 0.5.1 verification

The local Windows x64 build was tested on December 12, 2026. This is an unsigned private distribution. Use the [quick start](quick-start.md) to set up the overlay or [GeForce NOW](geforce-now.md) for streaming.

## Release checks

| Check | Result |
| --- | --- |
| TypeScript | Passed with no diagnostics |
| Vitest | 874 passing tests in 67 files |
| Electron production build | Passed for the main process, preload, workspace, HUD, companion and item bubble |
| Dependency audit | No production findings. The full development environment reported eight moderate findings and no high or critical findings. |
| Windows installer | Installed over 0.5.0. The application executable, packaged JavaScript archive and OCR reader matched the unpacked distribution by SHA-256. |
| Upgrade data | Character, guide, Library and native build hashes were unchanged. Added defaults for automatic hover, delay and browser streaming. |
| Reader | The packaged reader recognized the generated English Divine Orb sample. |
| Private ZIP | Every included file matched the source by SHA-256. The archive contains the installer, checksum, field guide, quick start and streaming guide. |

The installed process responded after launch. The release package excludes test scripts, player profiles, screenshots and backups. Recreate the Windows distribution with `npm run dist` followed by `.\scripts\share.ps1` in PowerShell. Rebuilt installers may have different hashes.

## What the simulated sessions covered

- Opened the workspace and narrow dock, searched for gems, gear, passive nodes and currency conversions, and exercised pause and resume. Checked a 405-pixel-high simulated game window for reachability.
- Copied a support used by two skills. Checked one link, inspected an unrelated gem and reopened the drawer. Tested a saved total of zero Spirit. Unknown totals remain estimates.
- Simulated a level-20 passive route. Advanced from allocation 25 to 26, used Undo, and checked that the locked map offered no active controls. Tests cover refunds, repeated visits, and planner replacements.
- Checked a stack of three Divine Orbs and rare boots via English item text, including per-item and bulk pricing, asking-price examples, slot comparison and unpriced cases.
- Validated the local data snapshot against 960 ordered anoints and 318 socketables, including 225 with limits. Checked the 12 offline socketables and nine fallback essences against the same data. These counts describe this snapshot only.
- Used a separate profile to export and preview a backup, restore a new guide and pin, preserve a duplicate guide, and reject a malformed plan. Checked local and streaming field guide layouts at 360, 980 and 1100 pixels.

## Remaining live checks

No active PoE 2 or GeForce NOW play session was available during verification. Real chat focus, placement over different game panels, cloud video OCR, clipboard timing with Exiled Exchange 2, official plan subscription and trade execution remain unverified. The passive marker follows recorded progress or an estimated point budget. It cannot tell what the game character actually allocated.

The market presentation was informed by [PoE Overlay price checks](https://www.poeoverlay.com/features/price-checker), the [poe.ninja price index](https://poe.ninja/docs/api) and [GGG Currency Exchange history](https://www.pathofexile.com/developer/docs/reference#currencyexchange). Hourly trades are historical and can include outliers. Player asks come from user-entered or copied comparisons. No automated whispers, seller scraping or live order promises.

[GGG’s developer guidelines](https://www.pathofexile.com/developer/docs) limit screen and clipboard reads to one per manual keypress. Leave experimental hands-free inspection disabled for live play. No claim of approval or compliance is made.
