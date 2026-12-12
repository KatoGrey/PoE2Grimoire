export {
  exchangeCurrencies,
  type ExchangeRequest,
  type ExchangeResponse,
  type ExchangeRate
} from './exchange'

// Documented PoE 2 overview types, grouped by endpoint.
export const exchangeCategories = {
  Currency: 'Currency',
  Fragments: 'Fragments',
  Abyss: 'Abyssal Bones',
  UncutGems: 'Uncut Gems',
  LineageSupportGems: 'Lineage Gems',
  Essences: 'Essences',
  SoulCores: 'Soul Cores',
  Idols: 'Idols',
  Runes: 'Runes',
  Ritual: 'Omens',
  Expedition: 'Expedition',
  Delirium: 'Liquid Emotions',
  Breach: 'Catalysts',
  Verisium: 'Verisium',
  Forgemarks: 'Forgemarks & Bloodmarks'
}
export const stashCategories = {
  UniqueWeapons: 'Unique Weapons',
  UniqueArmours: 'Unique Armours',
  UniqueAccessories: 'Unique Accessories',
  UniqueFlasks: 'Unique Flasks',
  UniqueCharms: 'Unique Charms',
  UniqueJewels: 'Unique Jewels',
  UniqueSanctumRelics: 'Unique Relics',
  UniqueTablets: 'Unique Tablets',
  PrecursorTablets: 'Precursor Tablets'
}
export const categories = { ...exchangeCategories, ...stashCategories }
export const marketLifetime = 3600000
export type EconomyCategory = keyof typeof categories
export type EconomyRequest = { league: string; type: EconomyCategory }
export interface EconomyRow {
  icon?: string
  id: string
  name: string
  price: number
  base?: string
  variant?: string
  corrupted?: boolean
  /** A core currency with duplicate or contradictory source evidence. */
  ambiguous?: boolean
  listings?: number
  volume?: number
  pair?: string
  /** Most-traded paired currency per one item. Independent of display conversion. */
  pairRate?: number
  change?: number
  samples: (number | null)[]
}
export interface EconomyData {
  unit: string
  rates: Record<string, number>
  rows: EconomyRow[]
}
export interface EconomyResponse extends EconomyRequest, EconomyData {
  leagues: string[]
  status: 'fresh' | 'cached' | 'stale' | 'empty' | 'unavailable'
  fetched?: number
  retryAt?: number
}
export type EconomySort = 'name' | 'price' | 'change' | 'activity'
export type MarketPreferences = {
  type: EconomyCategory
  watch: Partial<Record<EconomyCategory, string[]>>
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
const label = (value: unknown) => (typeof value === 'string' ? value.trim() || undefined : undefined)
export const isCategory = (value: unknown): value is EconomyCategory =>
  typeof value === 'string' && Object.hasOwn(categories, value)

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
export function observed(row: EconomyRow) {
  return (
    !row.ambiguous &&
    finite(row.price) &&
    row.price > 0 &&
    (row.volume == null || (finite(row.volume) && row.volume > 0)) &&
    (row.listings == null || (finite(row.listings) && row.listings > 0))
  )
}

export function parseEconomy(data: unknown): EconomyData {
  const rows: EconomyRow[] = []
  const rates: Record<string, number> = {}
  const empty = { unit: '', rates, rows }
  if (!object(data) || !object(data.core) || !Array.isArray(data.lines)) return empty
  const unit = label(data.core.primary)
  if (!unit || !/^[\w-]+$/.test(unit)) return empty
  if (object(data.core.rates)) {
    for (const [key, value] of Object.entries(data.core.rates)) {
      if (/^[a-z][\w-]*$/i.test(key) && finite(value) && value > 0) rates[key] = value
    }
  }
  rates[unit] = 1
  const declared = new Set(Object.keys(rates))
  const secondary = label(data.core.secondary)
  if (secondary) declared.add(secondary)
  const names = new Map<unknown, string | null>()
  for (const items of [data.core.items, data.items]) {
    if (!Array.isArray(items)) continue
    for (const item of items) {
      if (!object(item) || item.id == null) continue
      const name = label(item.name)
      if (!name) continue
      if (items === data.core.items && typeof item.id === 'string') declared.add(item.id)
      const previous = names.get(item.id)
      names.set(item.id, previous === undefined || previous === name ? name : null)
    }
  }
  for (const line of data.lines) {
    if (!object(line) || !finite(line.primaryValue) || line.primaryValue <= 0) continue
    if (line.corrupted != null && typeof line.corrupted !== 'boolean') continue
    if (line.variant != null && typeof line.variant !== 'string') continue
    if (line.baseType != null && typeof line.baseType !== 'string') continue
    if (line.volumePrimaryValue != null && (!finite(line.volumePrimaryValue) || line.volumePrimaryValue < 0))
      continue
    if (
      line.listingCount != null &&
      (!finite(line.listingCount) || !Number.isSafeInteger(line.listingCount) || line.listingCount < 0)
    )
      continue
    const metadata = names.get(line.id)
    const listed = label(line.name)
    if (metadata === null || (listed && metadata && listed !== metadata)) continue
    const name = listed || metadata
    if (!name) continue
    if (typeof line.id === 'string' && Object.hasOwn(cores, line.id) && cores[line.id] !== name) continue
    const variant = label(line.variant)
    const base = label(line.baseType)
    const corrupted = line.corrupted === true
    const id = label(line.detailsId) || label(line.id) || String(line.itemId ?? line.id ?? name)
    const trend = line.sparkline ?? line.sparkLine
    const samples =
      object(trend) && Array.isArray(trend.data) ? trend.data.map((v) => (finite(v) ? v : null)) : []
    const pair = label(line.maxVolumeCurrency)
    // maxVolumeRate reports items per paired orb. Keep its reciprocal separate
    // from primaryValue, which uses the league's primary currency.
    const rate =
      pair && finite(line.maxVolumeRate) && line.maxVolumeRate > 0 ? 1 / line.maxVolumeRate : undefined
    rows.push({
      id: [id, base, variant, corrupted ? 'corrupted' : ''].filter(Boolean).join('|'),
      name,
      base,
      variant,
      corrupted,
      price: line.primaryValue,
      volume:
        finite(line.volumePrimaryValue) && line.volumePrimaryValue >= 0 ? line.volumePrimaryValue : undefined,
      listings: finite(line.listingCount) && line.listingCount >= 0 ? line.listingCount : undefined,
      pair,
      pairRate: finite(rate) ? rate : undefined,
      change: object(trend) && finite(trend.totalChange) ? trend.totalChange : undefined,
      samples
    })
  }
  // Published core rates can be rounded or lag behind this board. Keep them
  // for categories without currency rows. Count raw matches too, so rejecting
  // a malformed duplicate above cannot silently make another price trustworthy.
  for (const [id, name] of Object.entries(cores)) {
    const metadata = names.get(id)
    const conflict = metadata !== undefined && metadata !== name
    const candidates = data.lines.filter(
      (line) => object(line) && (line.id === id || label(line.name) === name || names.get(line.id) === name)
    )
    if (!candidates.length && !conflict) continue
    const matches = rows.filter((row) => row.name === name)
    const [row] = matches
    if (
      conflict ||
      candidates.length !== 1 ||
      matches.length !== 1 ||
      row.variant ||
      row.corrupted ||
      (id === unit && row.price !== 1)
    ) {
      for (const match of matches) match.ambiguous = true
    }
    if (id === unit || !declared.has(id)) continue
    if (row && observed(row) && finite(1 / row.price)) rates[id] = 1 / row.price
    else delete rates[id]
  }
  return { unit, rates, rows }
}

// core.rates maps one primary orb to this many target orbs.
export function convertPrice(price: number, quantity: number, rate?: number): number | undefined {
  if (!finite(rate) || rate <= 0 || !finite(quantity) || quantity <= 0 || !finite(price) || price <= 0)
    return undefined
  if (rate === 1 / price) return quantity
  const value = price * quantity * rate
  return Number.isFinite(value) && value > 0 ? value : undefined
}

export function filterEconomy(
  rows: EconomyRow[],
  query: string,
  sort: EconomySort,
  ascending: boolean,
  watch?: string[]
): EconomyRow[] {
  const terms = query.toLowerCase().trim().split(/\s+/)
  const selected = watch && new Set(watch)
  const value = (row: EconomyRow) => (sort === 'activity' ? (row.listings ?? row.volume) : row[sort])
  return rows
    .filter((row) => {
      if (selected && !selected.has(row.id)) return false
      const text = [row.name, row.base, row.variant, row.corrupted ? 'corrupted' : ''].join(' ').toLowerCase()
      return terms.every((term) => text.includes(term))
    })
    .sort((a, b) => {
      const x = value(a),
        y = value(b)
      if (x == null || y == null) return Number(x == null) - Number(y == null)
      const delta =
        typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
      return delta * (ascending ? 1 : -1) || a.name.localeCompare(b.name)
    })
}

export function readMarketPreferences(raw: string | null): MarketPreferences {
  const result: MarketPreferences = { type: 'Currency', watch: {} }
  if (!raw) return result
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return result
  }
  if (!object(data)) return result
  if (isCategory(data.type)) result.type = data.type
  if (object(data.watch)) {
    for (const [type, ids] of Object.entries(data.watch)) {
      if (!isCategory(type) || !Array.isArray(ids)) continue
      result.watch[type] = [...new Set(ids.filter((id) => typeof id === 'string' && id))]
    }
  }
  return result
}
