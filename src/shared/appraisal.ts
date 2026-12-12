import { validAsk } from './trade'
import { marketLifetime, type EconomyResponse } from './economy'
import { cores, indexFor, recent } from './deal-math'
import type { BubblePayload } from './poe2-types'
import {
  compareEquipment,
  comparisonPlan,
  currencyKey,
  priceSummary,
  priceRoll,
  type ComparisonPlan,
  type Observation,
  type PricedExample
} from './comparables'

type Options = {
  league?: string
  unit?: string
  snapshot?: EconomyResponse
  now?: number
  plan?: ComparisonPlan
  pasted?: PricedExample[]
  omit?: string[]
  includeOutliers?: boolean
}

export function currentSnapshot(snapshot: EconomyResponse | undefined, league: string, now = Date.now()) {
  if (
    !recent(snapshot, league, now) ||
    snapshot.type !== 'Currency' ||
    !/^[a-z-]{1,40}$/i.test(snapshot.unit)
  )
    return
  return snapshot
}

export function rateTable(
  snapshot: EconomyResponse | undefined,
  league: string,
  now = Date.now()
): Record<string, number> {
  const table: Record<string, number> = Object.create(null)
  const current = currentSnapshot(snapshot, league, now)
  if (!current) return table
  // The exchange index resolves published core rates and rejects contradictory or inactive rows.
  // Reading the raw rate table again would re-enable conversions that the index excluded.
  const index = indexFor(current, league, now)
  for (const [unit, name] of Object.entries(cores)) {
    const price = index.get(name)
    if (price && price > 0 && Number.isFinite(1 / price)) table[unit] = 1 / price
  }
  if (!Object.hasOwn(cores, current.unit)) table[currencyKey(current.unit)] = 1
  return table
}

function modeUnit(rows: Observation[]) {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.unit, (counts.get(row.unit) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

export type ReviewedAsk = Observation & { converted?: number }
export function appraiseListings(target: BubblePayload, history: BubblePayload[], options: Options = {}) {
  const {
    league = target.price?.league ?? '',
    plan = comparisonPlan(target),
    snapshot,
    now = Date.now(),
    pasted = [],
    omit = []
  } = options
  const { blocked, rows } = compareEquipment(target, history, plan, league, pasted, now)
  const candidates: ReviewedAsk[] = rows
  const current = currentSnapshot(snapshot, league, now)
  const rates = rateTable(current, league, now)
  for (const row of candidates) {
    if (!row.reason && omit.includes(row.id)) row.reason = 'Skipped'
  }
  const valid = candidates.filter((r) => !r.reason)
  const common = modeUnit(valid)
  const covered = valid.filter((r) => rates[r.unit]).length
  const auto =
    current && rates[currencyKey(current.unit)] && covered >= valid.filter((r) => r.unit === common).length
      ? current.unit
      : common
  const unit = currencyKey(options.unit || auto || 'exalted')
  for (const row of valid) {
    const converted = row.unit === unit ? row.amount : (row.amount / rates[row.unit]) * rates[unit]
    if (!Number.isFinite(converted) || converted <= 0) row.reason = 'Missing rate'
    else row.converted = converted
  }
  const usable = valid.filter((r) => !r.reason)
  // With few listings even a large gap is weak evidence of an outlier. Flag only
  // beyond a threefold difference in a sample of five or more. Never erase rows.
  const preliminary = priceSummary(
    usable.map((r) => r.converted!),
    unit
  )
  const outliers =
    preliminary && preliminary.count >= 5
      ? usable.filter((r) => r.converted! < preliminary.median / 3 || r.converted! > preliminary.median * 3)
      : []
  if (!options.includeOutliers) for (const row of outliers) row.reason = 'Price outlier'
  const matches = candidates.filter((r) => !r.reason)
  const excluded = candidates.filter((r) => r.reason)
  const summary =
    matches.length < 3
      ? null
      : priceSummary(
          matches.map((r) => r.converted!),
          unit
        )
  const selected = plan.filters.filter((f) => f.selected)
  const constrained = new Set(
    selected
      .filter(
        (f) =>
          priceRoll(f) &&
          f.min &&
          f.max &&
          f.value !== undefined &&
          Number(f.max) - Number(f.min) <= Math.abs(f.value) * 0.35
      )
      .map((f) => f.key)
  )
  const spread = summary ? summary.q3 / summary.q1 : 0
  const confidence = !summary
    ? 'Insufficient'
    : summary.count >= 5 &&
        spread <= 1.5 &&
        constrained.size >= 3 &&
        !(outliers.length && options.includeOutliers)
      ? 'Moderate'
      : 'Limited'
  const explanation =
    blocked ||
    (!summary
      ? 'Three matching asks are needed for a median.'
      : summary.count < 5
        ? 'Fewer than five matching asks.'
        : spread > 1.5
          ? 'The middle half of prices spans more than 1.5×.'
          : constrained.size < 3
            ? 'Fewer than three tightly bounded stats.'
            : outliers.length && options.includeOutliers
              ? 'Extreme prices are included.'
              : 'Five or more asks agree on price and at least three selected rolls.')
  let askDifference: number | undefined
  const ask = target.price?.asking
  if (summary && validAsk(ask) && target.at <= now && now - target.at < marketLifetime) {
    const source = currencyKey(ask.unit)
    const converted = (ask.amount / ask.quantity) * (source === unit ? 1 : rates[unit] / rates[source])
    const percent = 100 * (converted / summary.median - 1)
    if (converted > 0 && Number.isFinite(percent)) askDifference = percent
  }
  return {
    unit,
    summary,
    askDifference,
    confidence,
    explanation,
    blocked,
    selected,
    matches,
    excluded,
    outliers: outliers.length
  }
}
