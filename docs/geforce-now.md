# Play Path of Exile 2 on GeForce NOW

Run PoE2Grimoire alongside either the GeForce NOW **Windows desktop app** or a **browser stream (`play.geforcenow.com`)** in Chrome, Edge, Brave, Opera, or Firefox on the same PC.

## Option A: Windows Desktop App

1. Right-click the PoE2Grimoire tray icon and choose **Settings → Hover**. Enable **GeForce NOW · Windows** and **Smart Hover** (hands-free auto hover or **Shift+F8**).
2. Start Path of Exile 2 in GeForce NOW. Wait until the game is visible, then click in the stream.
3. Return to Grimoire’s settings within one minute. **PoE 2 detected** means you are ready. If you see **Confirm this stream**, select **Link this PoE 2 session** only if you just focused the running game. A generic GeForce NOW title can also belong to its launcher.

## Option B: Browser Stream (`play.geforcenow.com`)

1. Open **Settings → Hover** and enable both **GeForce NOW · Windows** and **GeForce NOW in Browser (Chrome / Edge / Brave / Opera / Firefox)**.
2. Launch Path of Exile 2 on `play.geforcenow.com` in Chrome, Edge, Brave, Opera, or Firefox and click inside the active stream window.
3. Return to Grimoire’s settings within one minute. Browser sessions always require explicit confirmation: click **Link this PoE 2 session** to bind that exact browser window handle (`HWND`).
4. Switching away to another browser tab (YouTube, Maxroll, Trade, etc.) changes the window title and immediately pauses/revokes capture — non-GeForce-NOW tabs are never captured. Re-link if you reopen the browser window.

**Unlink session** before changing games in a manually linked window. The link stays in memory and applies only to that exact window, process, and title. If you see **Waiting for stream**, restore the game window, focus it again, and check that it is at least 480 × 270 pixels. Unrecognized captions and other named games are ignored.

## Smart Hover, OCR Intelligence & Companions

- Follow a build and choose the correct variant in Grimoire. Set your character level manually — local game log tracking pauses while GeForce NOW mode is on.
- With **Hands-free Auto Hover** enabled, simply rest your cursor over a currency item, unique, Uncut Gem, Waystone, rare/magic gear piece, or passive tree Notable/Keystone for instant on-hover build guidance and poe.ninja price estimates.
- You can also use **Shift+F8** for manual full-viewport scans, **Smart hover · G / P** to scan Skills or Passives on open (increase **Panel delay** if your stream loads slowly), or **Quick inspect · Left Alt** for a single local read.
- Close chat, sign-in dialogs, and the NVIDIA overlay before inspecting. Grimoire reads visible pixels locally in memory; compression and very small type can occasionally affect English OCR accuracy.

[NVIDIA supports pasting local text into a stream](https://nvidia.custhelp.com/app/answers/detail/a_id/5364). Because clipboard sync is one-way from PC to cloud, Grimoire skips clipboard checks for linked streams and evaluates hovered rare gear modifiers, Waystone danger mods, Uncut Gems, and Passive Tree nodes directly from OCR tooltips.

## Use a native build in the cloud

1. Review the build, selected variant, and conversion warnings in **Build Planner**.
2. Select **GeForce NOW · Export**. Grimoire saves a `.build` copy in Downloads and opens the [official upload page](https://pathofexile2.com/my-account/builds/upload).
3. Sign in on the official site with your game account. Review the upload options, choose the exported file, and subscribe to the guide. Open the game’s Build Planner to select it. [GGG explains how subscriptions reach the game](https://www.pathofexile.com/forum/view-thread/3972505/page/1).

You control the upload. **Save to PoE 2** writes to this PC’s game folder, which the cloud machine cannot access.
