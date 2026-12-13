# PoE2Grimoire 0.8.1 performance checks

## What changed

Idle overlays skip building and sending repeated snapshots. The dock gets one final update when it closes and the current state when it opens. Timers for elapsed time, loot pace and update age stop in hidden windows. Enabled companion and item windows warm up during play, and the HUD waits for pins. Unused windows can close five minutes after they are no longer needed.

Read-only guide pages can release their browser process after 90 seconds in the background. The app keeps navigation history and the current scroll position in memory. Input, playback and planner interactions can keep a page alive. A sleeping page needs to reload when opened, which can take longer on a slow connection. Saved builds remain available locally.

The tooltip reader runs below normal CPU priority, writes pixels directly into the Windows recognition bitmap when supported and exits after 90 seconds without another scan. The next request starts it again. No recognition resolution or polling interval was reduced.

## Measurements on Windows x64

The isolated profile used the same two guides, game data and synthetic equipment checks for both builds. Network access was blocked for these tests. The 0.8.0 baseline was the local build before the performance changes.

| Isolated check | 0.8.0 baseline | 0.8.1 |
| --- | ---: | ---: |
| Desktop windows / Electron processes | 4 / 7 | 1 / 4 |
| Desktop summed working set | 826 MiB | 537 MiB |
| Desktop private bytes | 553 MiB | 398 MiB |
| Windows with game present, no HUD pins | 4 | 3 |
| Full snapshots built for 30 hidden updates | 30 | 0 |
| Renderer messages for those updates | 150 | 0 |
| Serialized arguments across those messages | 9,961,680 bytes | 0 bytes |
| Reader peak working set over six synthetic 5120 × 1440 scans | 267 MiB | 152 MiB |

The hidden update test populated 40 checks and requested a refresh every 32 ms with no open panels, notifications or other commands. The byte count measures serialized message arguments in the test harness. The scan test recognized both labels at the same coordinates, including negative monitor offsets. The first and repeat item renders were also exercised. These checks do not establish an improvement in input latency.

### Installed app

A separate observation used the installed app while the game stayed open. Each sample series covered 30 one-second intervals. Only the installed Grimoire processes and their own tooltip helper were counted.

| Average across samples | 0.7.3 | 0.8.1 |
| --- | ---: | ---: |
| Processes | 8 | 6 |
| Summed working set | 1,424 MiB | 676 MiB |
| Private bytes | 1,154 MiB | 619 MiB |

A further 70 samples over 77 seconds on 0.8.1 ranged from 651.8 to 657.1 MiB of summed working set. Mean CPU use in that follow-up was 2.7% of one logical core. The older session had been running for about 25 minutes and retained a web renderer. The newer one had recently restarted. Summed working sets can count shared memory multiple times. Private bytes measure committed private memory, which may include paged-out data. The figures show the observed sessions and cannot predict a sustained reduction over a long play session. Game frame times were not recorded, so the cause of any individual stutter is still unknown.

## Regression coverage

- TypeScript passed. All 1,156 tests in 94 files passed.
- The Electron check covered lazy startup, skills and passives, both GeForce NOW configurations, preview items, pasted comparisons and swapping columns. A separate exercise covered item copies, waking the dock with all 40 checks and updating a hidden HUD pin.
- The isolated browser test kept the page alive during a brief tab switch and observed the detached renderer close after 90.2 seconds. Reopening restored the original scroll position within a pixel, Back and Forward worked, and a form with unsaved input stayed loaded.
- Packaged Windows checks passed on a clean profile and a two-build profile. All 43 Duelist skill and support references resolved. All nine displayed icons loaded. The planner preview contained 133 passives, 10 skills and 16 supports.
- The installed app archive, executable and reader matched the tested binaries. All 155 installer payload files matched the unpacked package by SHA-256. The ZIP contents and checksums passed verification.
- The GeForce NOW checks used simulated settings. They did not include a remote streaming session.

## Repeat a local sample

Run this from the repository in Windows PowerShell while the installed app is running.

```powershell
.\scripts\measure-overlay.ps1 -Seconds 60 | Format-Table
```

For a nondefault installation, supply `-InstallFolder` with the folder containing `PoE2Grimoire.exe`. The script reads process counters only and makes no changes to the game, app or saved profile. A value of 100 for `PercentOfOneCore` means the equivalent of one logical CPU. Samples flagged `ProcessesChanged` can undercount CPU from new or retired processes. Compare similar areas and actions after the same warm-up time, including a visit to a guide followed by two minutes with the dock closed.
