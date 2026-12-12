# Market, trade and controls

The Windows overlay should help a player decide whether to keep an item and what an offer is worth, without losing the game window. Keep actions deliberate, market sources named, and all local preferences scoped to the correct league and character. No automatic gameplay or undocumented trade API.

## Work and acceptance checks

- [ ] Test representative currency exchange and player listing data against their documented units, league, freshness, variant identity and volume. Guard missing data and large stacks.
- [ ] Build a two-way exchange calculator, bulk ratios and mixed payments. Show the source behind each comparison and distinguish historical trades, index estimates and entered offers.
- [ ] Rework Market for keyboard search, direct inspection, favorites across categories, trends, and tracking price thresholds with an unobtrusive in-app cue.
- [ ] Extend copied-item comparisons with roll-aware player samples and clear explanations when reliable prices are scarce. Check My Gear comparisons for alternate slots, attack damage and attributes.
- [ ] Improve quick navigation and dock usability, information hierarchy, focus behavior, empty states and narrow layouts. Add practical controls for managing game interruptions.
- [ ] Validate with TypeScript, Vitest, dependency audit, UI checks on isolated profiles at high and low scale. Review changes independently and correct issues. Integrate on local main without overwriting the parallel work. Build and verify a private Windows distribution.
