# Comparing a copied item with player listings

Reviewed 12 December 2026.

## Getting a matching search

[GGG’s 0.5.0 patch notes](https://www.pathofexile.com/forum/view-thread/3932540) describe the quickest way to fill Market filters for an owned item. In town or your hideout, hold Shift and Alt and click the item. For rare gear, turn individual modifiers on or off to see how they change the available listings. The shortcut runs in the game. Grimoire sends no keypresses.

For a browser search, open **Trade → Recent**, choose the copied item, and expand **Compare player listings**. Under **Item filters**, copy the unique name or base, then click a stat to copy its search term. Enter each limit separately. The copied checklist is a reference for the player. A saved official search result link lets you reopen a search for the same league with one click. If the search has expired, clear the link and build a new search.

[GGG’s API reference](https://www.pathofexile.com/developer/docs/reference) documents hourly aggregate currency history. It provides no PoE 2 item listing search endpoint or documented browser query format for filling arbitrary stat filters. To respect [GGG’s available resources and overlay rules](https://www.pathofexile.com/developer/docs), the comparison panel accepts existing inspection data and player-entered prices. It does not read the clipboard or screen, collect cookies, send search payloads, scrape results or automate a trade.

## Choosing comparable listings

- Confirm the league, base, rarity, corruption and relevant rolls. The [Mobalytics trade guide](https://mobalytics.gg/poe-2/guides/poe2-trade-site) explains trade filters and stack pricing.
- The default comparison uses a ±10% window for simple numeric rolls, rounded outward. Gem levels and waystone tiers stay exact. A damage range or a multi-part modifier needs manual judgment, so its bounds start blank.
- On rare and magic equipment, the initial selection uses up to three positive numeric stats, starting with DPS and fractured rolls when available. Choose the stats that matter to buyers. The selection makes no prediction about a modifier’s value.

## Interpreting prices

Use one listing per line or separate listings with commas. Use decimal points and omit thousands separators. The selected currency applies to bare prices and the resulting summary. Mixed currencies require rates supplied by the matching league’s market snapshot.

| Example | Unit asking price |
| --- | --- |
| 8 ex | 8 exalted |
| 18 ex / 2 | 9 exalted |
| 1/4 divine | 0.25 divine |
| ~price 3 chaos | 3 chaos |

The desk divides the total by the lot size and converts each listing before computing the median. Each listing counts once. The range spans the lowest and highest asks, and the middle half uses linearly interpolated quartiles. Missing rates or invalid entries suspend the summary until corrected. These figures summarize the entered asks and cannot establish actual sales.

**Save comparison** stores the entered prices, unit, summary, timestamp, note and optional official results link locally. Matching uses the league, item and parsed rolls. Repeated copies and different stack counts reuse the same record. Identical rolls on two items may share a note. The inspection bubble shows the saved figures with their timestamp. The editor recalculates the entered prices using current supplied rates. **Remove** deletes the saved comparison separately from recent session history.
