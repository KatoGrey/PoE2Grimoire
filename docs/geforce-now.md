# Play Path of Exile 2 on GeForce NOW

Run PoE2Grimoire alongside either the GeForce NOW **Windows desktop app** or a **browser stream (`play.geforcenow.com`)** in Chrome, Edge, Brave, Opera, or Firefox on the same PC.

## Option A: Windows Desktop App

1. Right-click the PoE2Grimoire tray icon and choose **Settings → Hover**. Choose **GFN app** and enable **Tooltip inspection** for manual inspection with **Shift+F8**. You can also choose **GFN app** on the Setup screen.
2. Start Path of Exile 2 in GeForce NOW. Wait until the game is visible, then click in the stream.
3. Return to Grimoire’s settings within one minute. **Stream detected** means you are ready. If you see **Confirm this stream**, select **Link this PoE 2 session** only if you just focused the running game. A generic GeForce NOW title can also belong to its launcher.

## Option B: Browser Stream (`play.geforcenow.com`)

1. Open **Settings → Hover** and choose **GFN browser**. Enable **Tooltip inspection**.
2. Launch Path of Exile 2 on `play.geforcenow.com` in Chrome, Edge, Brave, Opera, or Firefox and click inside the active stream window.
3. Return to Grimoire’s settings within one minute. Browser sessions require explicit confirmation. Click **Link this PoE 2 session** to bind that exact browser window handle (`HWND`).
4. Keep the stream in a dedicated browser window. Switching to a different window title can invalidate the link. A window title alone cannot identify the contents of every page. Unlink before using the same window for anything private.

**Unlink session** before changing games in a manually linked window. The link stays in memory and applies only to that exact window, process, and title. If you see **Waiting for stream**, restore the game window, focus it again, and check that it is at least 480 × 270 pixels. Unrecognized captions and other named games are ignored.

## Check your stream

Under **Settings → Hover** select a compressed 1080p or 1440p sample, then **Run test**. This checks Windows recognition on generated labels. It cannot verify an actual stream. Select a monitor and choose **Left**, **Best fit** or **Right**. Grimoire can move the card if its preferred spot would cover the tooltip.

If a tooltip arrives late, increase **Shift+F8 delay** in small steps. Keep the pointer still while Grimoire reads the tooltip. The last manual scan shows timing and whether the text matched. For **No readable text**, let the image settle and try again. For **No match**, check the English tooltip and your active build. Choose **Local PC** when you return to a local installation.

## Smart Hover and the companion

- Follow a build and choose the correct variant in Grimoire. Set your character level manually — local game log tracking pauses while GeForce NOW mode is on.
- Use **Shift+F8** for one inspection of a visible English tooltip. Leave experimental **Hands-free Auto Hover** off in live sessions. [GGG’s overlay rules](https://www.pathofexile.com/developer/docs) limit screen and clipboard reads to one per manual keypress.
- You can also use **Scan on Skills / Passives** to scan Skills or Passives on open (increase **Panel delay** if your stream loads slowly), or **Quick inspect · Left Alt** for a single local read.
- Close chat, sign-in dialogs, and the NVIDIA overlay before inspecting. Grimoire reads visible pixels locally in memory; compression and very small type can occasionally affect English OCR accuracy.

[NVIDIA supports pasting local text into a stream](https://nvidia.custhelp.com/app/answers/detail/a_id/5364). Grimoire skips clipboard checks for linked streams. Use **Economy → Trade → Paste item** for a copy supplied by a friend. OCR can identify some gear modifiers, Waystone risks, Uncut Gems and passive nodes from visible English text. Confirm the result on screen.

## Use a native build in the cloud

1. Review the build, selected variant, and conversion warnings in **Build Planner**.
2. Select **GeForce NOW · Export**. Grimoire saves a `.build` copy in Downloads and opens the [official upload page](https://pathofexile2.com/my-account/builds/upload).
3. Sign in on the official site with your game account. Review the upload options, choose the exported file, and subscribe to the guide. Open the game’s Build Planner to select it. [GGG explains how subscriptions reach the game](https://www.pathofexile.com/forum/view-thread/3972505/page/1).

You control the upload. **Save to PoE 2** writes to this PC’s game folder, which the cloud machine cannot access.
