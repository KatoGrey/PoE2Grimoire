import { recent } from './deal-math'
import { convertPrice, observed, unitName, type EconomyResponse, type EconomyRow } from './economy'

// Legacy recipe data uses Distilled in place of Liquid. Preserve tier words.
const keyFor = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/\bdistilled /, 'liquid ')

const usable = (row: EconomyRow) => !!row.name.trim() && !row.variant && !row.corrupted && observed(row)

/** Prices from different categories share a display unit only when the originating
 * board supplies the conversion. Fetch time is the oldest board in the result. */
export function mergeCraftPrices(
  league: string,
  sources: readonly (EconomyResponse | undefined)[],
  now = Date.now()
) {
  const boards = sources.filter(
    (data): data is EconomyResponse =>
      recent(data, league, now) && /^[a-z][\w-]*$/i.test(data.unit) && data.rows.some(usable)
  )
  const currency = boards.find((data) => data.type === 'Currency')
  const unit = currency?.unit ?? boards[0]?.unit ?? ''
  const mergedRates: Record<string, number> = Object.create(null)
  const seen = new Set<string>()
  let fetched: number | undefined
  for (const board of boards) {
    const rate = board.unit === unit ? 1 : board.rates[unit]
    if (!Number.isFinite(rate) || rate <= 0) continue
    if (board.fetched && (fetched === undefined || board.fetched < fetched)) fetched = board.fetched
    for (const row of board.rows) {
      const key = keyFor(row.name)
      if (seen.has(key)) {
        delete mergedRates[key]
        continue
      }
      seen.add(key)
      if (!usable(row)) continue
      const price = convertPrice(row.price, 1, rate)
      if (price !== undefined) mergedRates[key] = price
    }
  }
  // The denominator may have no listing of its own. An explicitly unusable
  // or ambiguous row still takes precedence over the unit identity.
  const primary = unitName(unit)
  if (currency && primary !== unit && !seen.has(keyFor(primary))) mergedRates[keyFor(primary)] = 1
  return { mergedRates, unit, fetched }
}

export function craftPrice(rates: Record<string, number>, name: string): number | undefined {
  const price = rates[keyFor(name)]
  return Number.isFinite(price) && price > 0 ? price : undefined
}

export function anointCost(rates: Record<string, number>, emotions: readonly { name: string }[]) {
  if (emotions.length !== 3) return
  let total = 0
  for (const emotion of emotions) {
    const price = craftPrice(rates, emotion.name)
    if (price === undefined) return
    total += price
  }
  return Number.isFinite(total) ? total : undefined
}

const amount = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 })
export function formatCraftPrice(value: number, unit: string): string {
  if (!unit.trim() || !Number.isFinite(value) || value <= 0) return '—'
  const label =
    value < 1e-6 || value >= 1e9 ? value.toExponential(2).replace(/\.?0+e/, 'e') : amount.format(value)
  return label + ' ' + unit
}
