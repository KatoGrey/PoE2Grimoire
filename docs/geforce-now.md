# Play Path of Exile 2 on GeForce NOW

Run PoE2Grimoire and the GeForce NOW **Windows desktop app** on the same PC. Browser streams are unsupported. You can still use the planner and build library separately.

## Link the game

1. Right-click the PoE2Grimoire tray icon and choose **Settings → Hover**. Enable **GeForce NOW · Windows** and **Inspect tooltip**.
2. Start Path of Exile 2 in GeForce NOW. Wait until the game is visible, then click in the stream.
3. Return to Grimoire’s settings within one minute. **PoE 2 detected** means you are ready. If you see **Confirm this stream**, select **Link this PoE 2 session** only if you just focused the running game. A generic GeForce NOW title can also belong to its launcher.
4. Return to the stream. Hover a fully visible English tooltip, then press **Shift+F8**. Check the selected league under **Built-in prices** before relying on estimates. Compression and small type can confuse text recognition.

**Unlink session** before changing games in a manually linked window. The link stays in memory and applies only to that window, process and title. Reconnects may require a new link. If you see **Waiting for stream**, restore the game window, focus it again and check that it is at least 480 × 270 pixels. Unrecognized captions and other named games are ignored.

## Use the companions

- Follow a build and choose the correct variant in Grimoire. Set your character level manually. Local game log tracking pauses while GeForce NOW mode is on.
- Enable the panel companion under **Settings → Keys & HUD** and **Smart hover** under **Hover**. Press **G** for Skills or **P** for Passives with the default bindings. Each panel key triggers one scan. Hover recognized names for build hints. If the stream loads slowly, increase **Panel delay**.
- Press **Shift+F8** to refresh after scrolling. Optional **Quick inspect** lets you tap **Left Alt** for one nearby tooltip. The game also receives that key.
- Close chat, sign-in dialogs and the NVIDIA overlay before inspecting. Grimoire reads visible pixels locally. It cannot tell what a remote overlay covers inside the same stream window. Screen reads follow a keypress, in line with [GGG’s third-party guidance](https://www.pathofexile.com/developer/docs).

[NVIDIA supports pasting local text into a stream](https://nvidia.custhelp.com/app/answers/detail/a_id/5364). The documented clipboard support is one-way, so Grimoire skips clipboard checks for the linked stream, including Exiled Exchange 2 handoffs. A visual estimate may miss modifiers or variants that a local item copy would include.

## Use a native build in the cloud

1. Review the build, selected variant and conversion warnings in **Build Planner**.
2. Select **GeForce NOW · Export**. Grimoire saves a `.build` copy in Downloads and opens the [official upload page](https://pathofexile2.com/my-account/builds/upload).
3. Sign in on the official site with your game account. Review the upload options, choose the exported file and subscribe to the guide. Open the game’s Build Planner to select it. [GGG explains how subscriptions reach the game](https://www.pathofexile.com/forum/view-thread/3972505/page/1).

You control the upload. **Save to PoE 2** writes to this PC’s game folder, which the cloud machine cannot access.
