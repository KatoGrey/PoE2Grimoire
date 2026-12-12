# Economy review

Reviewed the [PoE 2 economy](https://poe.ninja/poe2/economy), [public API reference](https://poe.ninja/docs/api), and [active league list](https://poe.ninja/poe2/api/economy/leagues) on 12 December 2026.

## What helps during play

1. **Get the league right.** The Market, Stash and tooltip prices share one price league. Auto follows Exiled Exchange 2, then the saved character, then Standard. If an overview is empty, the player can explicitly switch to the current challenge league. Never silently substitute another league’s quote.
2. **Find the item and price the stack.** Filter by words in the item, base and variant. Select a row, enter a quantity and choose the target orb. The league’s primary currency can change. Each positive value in `core.rates` gives target orbs per one primary orb. For instance, 3 items at 40 exalted each at 0.025 divine per exalted give 3 divine.
3. **Show the evidence.** The public feed supports 15 exchange categories and 9 listed-item categories. Exchange volume is denominated in the primary currency. A trend describes the highest-volume pair, so a display-currency conversion does not change it. Stash items instead report listing counts and can have distinct variants. Neither source guarantees an executable sale. Keep specific rolls and rare gear in trade search.
4. **Return to a short list.** Stars and the last category are stored locally per league. Category choices show watch counts. The watch filter only loads the selected category. This avoids a network request for every watched category. No account details or inventory are needed.

## Constraints and observations

- The [API reference](https://poe.ninja/docs/api) permits documented economy overviews. Builds, profiles, character, authentication and other internal endpoints are closed to third parties. Keep build discovery separate from this integration. The in-game quantity calculator and watch filters use the same estimates as the existing tooltip reader.
- League and overview requests run through the app’s main process. Hover and Market reuse in-flight requests and hourly snapshots. The Market view requests one category on open or selection and can request it even with hover prices disabled. Overview refreshes use ETags when present. Timeouts, rate limits and server errors enter backoff. A failed refresh can display a clearly marked older snapshot. A cold start without connectivity has no persisted prices.
- This local build uses direct requests. Before broader distribution, follow the provider’s recommendation to deploy a shared caching backend, set a real maintainer contact using `POE2GRIMOIRE_CONTACT`, and review the current usage guidance. No proxy or maintainer address is bundled.
- During checks the [Standard currency overview](https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Standard&type=Currency) and several item feeds returned successful empty arrays. One empty response omitted the core entirely. The challenge league returned populated [currency](https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Conquerors+of+Wraeclast&type=Currency) and [essence](https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Conquerors+of+Wraeclast&type=Essences) feeds. Some trends had a single sample. Show the reported percentage without inventing a historical curve. Populated stash variants were exercised with fixtures.

## Checks

Run `npm test -- tests/economy.test.ts tests/hover.test.ts tests/inlays.test.ts`. Check a large and narrow panel, change leagues, star one item, search for a variant, try the quantity converter, and return to the original league to verify the watchlist. A refresh stays disabled until the current cache lifetime or the provider's retry delay expires.
