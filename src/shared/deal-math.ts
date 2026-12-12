import { marketLifetime, type EconomyResponse, type EconomyRow } from './economy'
export type Batch = { name: string; quantity: number }
export type PriceIndex = ReadonlyMap<string, number>
const max = 10000000
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const valid = (v: unknown): v is number => positive(v) && Number.isSafeInteger(v) && v <= max
export const cores: Record<string, string> = {
  exalted: 'Exalted Orb',
  divine: 'Divine Orb',
  chaos: 'Chaos Orb',
  mirror: 'Mirror of Kalandra',
  alchemy: 'Orb of Alchemy',
  regal: 'Regal Orb',
  annul: 'Orb of Annulment',
  vaal: 'Vaal Orb'
}
export const unitName = (id: string) => (Object.hasOwn(cores, id) ? cores[id] : id)
export function readCount(text: string) {
  const q = text.trim()
  if (!/^\d{1,12}$/.test(q)) return
  const n = Number(q)
  return valid(n) ? n : undefined
}
export function recent(
  data: EconomyResponse | undefined,
  league: string,
  at = Date.now()
): data is EconomyResponse {
  return (
    !!data &&
    data.league === league &&
    ['fresh', 'cached'].includes(data.status) &&
    positive(data.fetched) &&
    at >= data.fetched &&
    at - data.fetched < marketLifetime
  )
}
export function observed(row: EconomyRow) {
  return (
    positive(row.price) &&
    (row.volume == null || positive(row.volume)) &&
    (row.listings == null || positive(row.listings))
  )
}
// Rates are denominated in the category's primary unit. Never compare two leagues or two vintages.
export function indexFor(data: EconomyResponse | undefined, league: string, at = Date.now()) {
  const index = new Map<string, number>()
  if (!recent(data, league, at) || data.type !== 'Currency' || !data.unit) return index
  const conflicts = new Set<string>()
  for (const row of data.rows) {
    if (!row.name || row.corrupted || row.variant) continue
    if (!observed(row)) {
      conflicts.add(row.name)
      continue
    }
    const old = index.get(row.name)
    if (old !== undefined && old !== row.price) conflicts.add(row.name)
    else index.set(row.name, row.price)
  }
  for (const [unit, rate] of Object.entries(data.rates)) {
    const name = unitName(unit)
    if (name !== unit && positive(rate) && positive(1 / rate)) index.set(name, 1 / rate)
  }
  if (cores[data.unit]) index.set(cores[data.unit], 1)
  for (const name of conflicts) index.delete(name)
  return index
}
export function displayUnits(data: EconomyResponse | undefined, extra: readonly string[]) {
  const names =
    data?.type === 'Currency' ? data.rows.filter((r) => !r.variant && !r.corrupted).map((r) => r.name) : []
  return [
    ...new Set([
      'Divine Orb',
      'Exalted Orb',
      'Chaos Orb',
      ...[...names, ...extra].sort((a, b) => a.localeCompare(b))
    ])
  ]
}
function pct(diff: number, base: number) {
  return Number(((100 * diff) / base).toPrecision(10))
}
export function dealBreakdown(give: Batch[], get: Batch[], index: PriceIndex, unit: string) {
  const rate = index.get(unit)
  if (!positive(rate)) return
  const sum = (side: Batch[]) =>
    side.reduce((acc, { name, quantity }) => {
      const price = index.get(name)
      return valid(quantity) && positive(price) ? acc + price * quantity : NaN
    }, 0) / rate
  const a = sum(give),
    b = sum(get)
  if (!positive(a) || !positive(b)) return
  const delta = Number((b - a).toPrecision(11))
  const percent = pct(delta, a)
  if (!Number.isFinite(percent)) return
  return { give: a, get: b, delta, percent }
}
export function compareExchange(give: Batch, get: Batch, index: PriceIndex) {
  if (!valid(give.quantity) || !valid(get.quantity) || give.name === get.name) return
  const offer = get.quantity / give.quantity
  const a = index.get(give.name),
    b = index.get(get.name)
  if (!positive(a) || !positive(b) || !positive(a / b) || !positive((a / b) * give.quantity)) return { offer }
  return { offer, index: a / b, total: (a / b) * give.quantity, percent: pct(offer - a / b, a / b) }
}
// The ratio in a sell note is what the seller wants divided by how many they provide.
export function listedRatio(give: Batch, get: Batch) {
  if (!valid(give.quantity) || !valid(get.quantity) || give.name === get.name) return
  let x = give.quantity,
    y = get.quantity
  while (y) {
    ;[x, y] = [y, x % y]
  }
  return get.quantity / x + '/' + give.quantity / x
}
export function suggestReceipt(rate: number, give: number) {
  if (!positive(rate) || !valid(give)) return
  const get = Math.round(rate * give)
  return valid(get) && Math.abs(pct(get / give - rate, rate)) <= 2 ? get : undefined
}
// Up to three useful whole-number lots: small, most precise, and at the player's budget.
export function integerPairs(rate: number, limit: number) {
  if (!positive(rate) || !valid(limit)) return []
  const candidates: { give: number; get: number; percent: number }[] = []
  const seen = new Set<number>()
  const add = (give: number) => {
    if (give > limit || seen.has(give)) return
    const get = suggestReceipt(rate, give)
    if (!get) return
    candidates.push({ give, get, percent: pct(get / give - rate, rate) })
    seen.add(give)
  }
  for (let i = 1; i <= Math.min(limit, 1000); i++) add(i)
  // Look in the inverse direction for high-denomination exchanges without scanning millions of units.
  if (rate < 1) {
    const target = Math.floor(limit * rate)
    for (let i = 1; i <= Math.min(target + 1, 1000); i++) add(Math.round(i / rate))
    add(Math.round(target / rate))
  }
  add(limit)
  candidates.sort((a, b) => a.give - b.give)
  if (candidates.length < 2) return candidates
  const best = candidates.reduce((a, b) => (Math.abs(b.percent) < Math.abs(a.percent) ? b : a))
  const small = candidates.find((c) => Math.abs(c.percent) <= 0.25) ?? candidates[0]
  return [...new Set([best, small, candidates[candidates.length - 1]])]
}
