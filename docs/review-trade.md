# Trade desk review

Reviewed 12 December 2026. The comparison uses the tools’ published descriptions. Price accuracy was outside its scope.

| Reference | Player need | Grimoire response |
| --- | --- | --- |
| [PoE Overlay II](https://www.poeoverlay.com/poe2) describes estimates, modifier impact, variant matching, saved searches and live listings. | Check a drop and revisit its market context later. | Keep the last 40 manual checks during the session. Display the league, source and time of a supplied estimate, including both ends of a stack range. Save targets with notes and official search links. |
| [Exiled Exchange 2 quick start](https://github.com/Kvan7/Exiled-Exchange-2/blob/master/docs/quick-start.md) explains how players pick relevant stat filters for a price check. | Compare similar rolls and discard irrelevant ones. | Search checked items by mod, base or verdict. Copy a modifier name, a base type or a unique name. Review required and optional stats from the followed Maxroll variant. |
| [GGG’s third-party policy and available resources](https://www.pathofexile.com/developer/docs) set conditions on reading screen and clipboard data and limit integrations to supported resources. The [API reference](https://www.pathofexile.com/developer/docs/reference) lists currency exchange data and does not document a PoE 2 item listing search API. | Get to a real listing without handing over an account or automating trades. | The desk consumes existing inspection results. It performs no screen capture, clipboard reads or API requests. Trade opens a public page in the system browser on a click. |

## Player workflow

1. Copy an item in game with Ctrl+C when clipboard checks are enabled. Recent checks depend on the active build, enabled advice types and available price coverage. A gear score measures build fit. The price shown for supported items is an estimate from the existing poe.ninja cache.
2. Choose **Copy term** and open **PoE 2 Trade**. Paste the term and select filters manually. Click a stat to copy its search text, then enter its minimum separately. The public [Standard search page](https://www.pathofexile.com/trade2/search/poe2/Standard) illustrates the [league-specific link format](https://poe2.evergamer.com/trade-site-links-for-every-league). The website may require sign-in. Grimoire does not submit a search or read listings.
3. Save a target from Recent or Upgrades. Under Saved, expand it and choose **Edit** to record a budget or paste an official results link ending in a search ID. The link determines the saved league. Search IDs can expire. Notes and search terms remain available for rebuilding filters.
4. Enter comparable per-item asking prices in one currency under Compare. Separate values with spaces or commas, using a decimal point for fractions. The median limits the effect of outliers. The total multiplies that median by the chosen quantity. Asking prices alone cannot establish a sale price.

## Data and limitations

Saved targets stay in the local app profile. Each records a search term, league, notes and an optional link. Clearing session history leaves those saved targets intact. No trade cookies, requests to internal endpoints, automatic whispers, sales model or in-game buying are part of this feature. The app’s existing manual inspection pipeline is responsible for observing the one-read-per-manual-keypress rule and explaining its data use. GGG has not endorsed this tool.
