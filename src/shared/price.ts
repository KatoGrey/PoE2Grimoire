import {
  convertPrice,
  marketLifetime,
  observed,
  stashCategories,
  unitName,
  type EconomyCategory,
  type EconomyData,
  type EconomyRow,
  type EconomyResponse
} from './economy'
import type { ParsedClipboardEntry, PriceInfo } from './poe2-types'

export interface PriceDetails {
  source: 'poe.ninja'
  name: string
  category?: EconomyCategory
  feed?: 'exchange' | 'stash'
  snapshot?: EconomyResponse['status']
  reason?: string
  retryAt?: number
  base?: string
  variant?: string
  corrupted?: boolean
  matches?: number
  volume?: number
  listings?: number
  pair?: string
  pairRate?: number
  change?: number
  samples?: (number | null)[]
  equivalents?: Array<{ unit: string; low: number; high: number }>
  totalLow?: number
  totalHigh?: number
}

export type PriceEvidence = PriceInfo & PriceDetails

// Preserve punctuation, diacritics and digits. Some different items have the
// same letters once the punctuation or level marker has been stripped.
const key = (name: string) =>
  name.normalize('NFC').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase()
export { key as priceKey }

export function exchangeType(name: string, itemClass = ''): EconomyCategory {
  const text = key(name)
  const cls = key(itemClass)
  if (/\bessence of\b/.test(text) || /^essences?$/.test(cls)) return 'Essences'
  if (/\bsoul core\b/.test(text) || /^soul cores?$/.test(cls)) return 'SoulCores'
  if (/\bidol\b/.test(text) || /^idols?$/.test(cls)) return 'Idols'
  if (/^omen of |'s saga$/.test(text) || /^omens?$/.test(cls)) return 'Ritual'
  if (/^(?:(?:concentrated|diluted) )?liquid /.test(text) || /emotions?$/.test(cls)) return 'Delirium'
  if (/\brune\b| of aldur$|^astrid's creativity$/.test(text) || /^runes?$/.test(cls)) return 'Runes'
  if (/ catalyst$|^breach splinter$/.test(text) || /^(?:catalysts?|breach splinters?)$/.test(cls))
    return 'Breach'
  if (/\b(?:cranium|rib|jawbone|collarbone)$/.test(text) || /abyssal bones?/.test(cls)) return 'Abyss'
  if (/\b(?:verisium|alloy|starlit ore)$| crest of the /.test(text)) return 'Verisium'
  if (/\bflux\b|^expedition logbook$/.test(text)) return 'Expedition'
  if (
    /\b(?:forgemark|bloodmark|bloodvial)\b|^(?:crimson (?:leather|copper|iron|silver)|(?:scarlet|incurable) hide|(?:auric|vermilion) gold|sanguine iron|raw bloodstone)$/.test(
      text
    )
  )
    return 'Forgemarks'
  if (
    /\b(?:fragment|splinter|breachstone|reliquary key|fate|simulacrum)\b/.test(text) ||
    /^(?:map fragments?|pinnacle keys?|splinters?)$/.test(cls)
  )
    return 'Fragments'
  if (/^uncut (?:skill|spirit|support) gem\b/.test(text)) return 'UncutGems'
  if (/^(?:socketables?|augments?)$/.test(cls)) return 'Runes'
  return 'Currency'
}

export function uniqueCategory(slot = ''): EconomyCategory {
  if (/ring|belt|amulet/i.test(slot)) return 'UniqueAccessories'
  if (/flask/i.test(slot)) return 'UniqueFlasks'
  if (/charm/i.test(slot)) return 'UniqueCharms'
  if (/jewel/i.test(slot)) return 'UniqueJewels'
  if (/relic/i.test(slot)) return 'UniqueSanctumRelics'
  if (/tablet/i.test(slot)) return 'UniqueTablets'
  if (/boots|gloves|helm|body|offhand|shield|buckler|quiver|focus|foci/i.test(slot)) return 'UniqueArmours'
  return 'UniqueWeapons'
}

/** Undefined means no declaration. A malformed or repeated declaration cannot be priced. */
export function declaredVariant(raw: string): string | null | undefined {
  const declarations = [...raw.matchAll(/^[ \t]*Variant[ \t]*:[ \t]*([^\r\n]*)$/gim)]
  if (!declarations.length) return
  const label = declarations[0][1].trim().replace(/\s+/g, ' ')
  return declarations.length === 1 && label && label.length <= 100 ? label : null
}

export function specialEdition(raw: string) {
  return /^[ \t]*(?:Rarity:[ \t]*(?:Relic|Unique \(Foil\))|Foil Unique)[ \t]*$/im.test(raw)
}

export function corruptedCopy(raw: string) {
  return /^[ \t]*Corrupted[ \t]*$/im.test(raw)
}

// An absent gem level defaults to 1 for build advice. For prices, null means
// the required level is unknown. Undefined means the item is not level-specific.
export function priceLevel(item: ParsedClipboardEntry): number | null | undefined {
  if (item.kind !== 'uncut_gem' && !(item.kind === 'currency' && /^Thaumaturgic Flux\b/i.test(item.name)))
    return
  const title = /^(?:uncut (skill|support|spirit) gem|thaumaturgic flux)(?: \(([^()]+)\))?$/.exec(key(item.name))
  if (!title || (item.kind === 'uncut_gem' && title[1] !== item.uncutKind)) return null
  const declarations = title[2] ? [title[2]] : []
  let requirements = false
  for (const line of item.raw.split(/\r?\n/)) {
    const text = line.trim()
    if (/^-{6,}$/.test(text)) requirements = false
    if (/^Requirements?\s*:/i.test(text)) requirements = true
    if (!requirements && /^(?:(?:Gem |Support )?Tier|(?:Gem )?Level)\s*:/i.test(text))
      declarations.push(text)
  }
  const tiers = ['', 'I', 'II', 'III', 'IV', 'V']
  const max = title[1] === 'support' ? 5 : 20
  let level: number | null = null
  for (const declaration of declarations) {
    const match = /^(?:(?:Gem |Support )?Tier|(?:Gem )?Level)(?:\s*:\s*|\s+)(\d+|I{1,3}|IV|V)$/i.exec(declaration)
    if (!match) return null
    const value = Number(match[1]) || tiers.indexOf(match[1].toUpperCase())
    if (value < 1 || value > max || (level !== null && value !== level)) return null
    level = value
  }
  return level
}

export function priceTarget(item: ParsedClipboardEntry): EconomyCategory | undefined {
  const variant = declaredVariant(item.raw)
  if (specialEdition(item.raw) || variant === null) return
  if (item.kind !== 'equipment' && (variant || corruptedCopy(item.raw))) return
  switch (item.kind) {
    case 'currency':
      if (/^quest\b/i.test(item.itemClass) || /^Rarity:\s*Quest\s*$/im.test(item.raw)) return
      if (priceLevel(item) === null) return
      return exchangeType(item.name, item.itemClass)
    case 'uncut_gem':
      return priceLevel(item) ? 'UncutGems' : undefined
    case 'support_gem':
      if (item.corrupted || item.quality > 0) return
      if (
        item.gemTags.some((tag) => /^lineage$/i.test(tag)) ||
        /['’]/.test(item.name) ||
        /^Item Class:\s*Lineage Support Gems?/im.test(item.raw)
      )
        return 'LineageSupportGems'
      return
    case 'equipment':
      if (item.unidentified || item.mirrored) return
      if (item.rarity === 'normal' && /precursor tablet/i.test(item.itemClass)) return 'PrecursorTablets'
      if (item.rarity !== 'unique') return
      return uniqueCategory(item.slotCandidates[0] || item.itemClass)
  }
}

const stackPattern =
  /^Stack Size:\s*((?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*))\s*\/\s*((?:[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*))$/i
export function copiedStack(item: ParsedClipboardEntry): number | undefined {
  if (item.kind !== 'currency' && item.kind !== 'uncut_gem') return
  const lines = item.raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^Stack Size:/i.test(line))
  let n = item.kind === 'currency' ? item.stackSize : undefined
  let max = item.kind === 'currency' ? item.maxStackSize : undefined
  if (lines.length) {
    const match = lines.length === 1 && lines[0].match(stackPattern)
    if (!match) return
    n = Number(match[1].replaceAll(',', ''))
    max = Number(match[2].replaceAll(',', ''))
  }
  if (!n || !Number.isSafeInteger(n) || n < 1 || (max != null && (!Number.isSafeInteger(max) || max < n)))
    return
  return n
}

export function priceName(item: ParsedClipboardEntry) {
  const level = priceLevel(item)
  if (level && item.kind === 'uncut_gem') {
    const kind = item.uncutKind[0].toUpperCase() + item.uncutKind.slice(1)
    return 'Uncut ' + kind + ' Gem (Level ' + level + ')'
  }
  if (level && item.kind === 'currency') return 'Thaumaturgic Flux (Level ' + level + ')'
  return item.name
}

/** A single current overview is the only source of prices, rates and activity. */
export function priceEvidence(
  league: string,
  item: ParsedClipboardEntry,
  data?: EconomyResponse
): PriceEvidence {
  const category = priceTarget(item)
  const name = priceName(item)
  const stack = copiedStack(item)
  const stash = !!category && Object.hasOwn(stashCategories, category)
  const info: PriceEvidence = {
    name,
    league,
    stack,
    category,
    status: 'missing',
    source: 'poe.ninja',
    feed: category ? (stash ? 'stash' : 'exchange') : undefined,
    base: item.kind === 'equipment' ? item.baseType : undefined,
    corrupted: item.kind === 'equipment' ? item.corrupted : undefined
  }
  const missing = (reason: string): PriceEvidence => ({ ...info, reason })
  if (!category) {
    if (specialEdition(item.raw)) return missing('Foil and relic items require a separate search.')
    if (declaredVariant(item.raw) !== undefined) return missing('Cannot confirm the listed variant.')
    if (priceLevel(item) === null) return missing('Item level or tier is unclear.')
    return missing('No supported market category.')
  }
  if (!data || data.league !== league || data.type !== category)
    return { ...info, status: 'unavailable', reason: 'No matching market snapshot.' }
  info.snapshot = data.status
  info.fetched = data.fetched
  info.retryAt = data.retryAt
  if (data.status === 'empty') {
    return missing(
      data.leagues.length && !data.leagues.includes(league)
        ? 'This league has no market feed.'
        : 'No prices for this category in ' + league + '.'
    )
  }
  if (data.status === 'unavailable' || !data.unit || data.fetched == null || !Number.isFinite(data.fetched))
    return { ...info, status: 'unavailable', reason: 'Market data unavailable.' }
  const age = Date.now() - data.fetched
  if (data.status === 'stale' || age >= marketLifetime || age < 0)
    return {
      ...info,
      status: 'unavailable',
      snapshot: 'stale',
      reason: 'Saved prices expired. Refresh required.'
    }
  let rows = data.rows.filter((row) => key(row.name) === key(name))
  if (!rows.length) return missing('No matching item in this league.')
  if (item.kind === 'equipment') {
    rows = rows.filter((row) => row.base && key(row.base) === key(item.baseType))
    if (!rows.length) return missing('No matching base type.')
    rows = rows.filter((row) => Boolean(row.corrupted) === item.corrupted)
    if (!rows.length) return missing(item.corrupted ? 'No corrupted listings.' : 'Only corrupted listings.')
    rows = rows.filter((row) => row.listings !== 0)
    if (!rows.length) return missing('No active listings.')
    if (new Set(rows.map((row) => key(row.variant || ''))).size !== rows.length)
      return missing('Conflicting prices for the same variant.')
    // Only use a sole named variant if the clipboard explicitly identifies it.
    // Generic words in affixes (e.g. “Fire”) cannot establish the variant.
    const declared = declaredVariant(item.raw)
    if (declared) {
      rows = rows.filter((row) => row.variant && key(row.variant) === key(declared))
      if (!rows.length) return missing('No listing for this variant.')
    } else if (rows.length === 1 && rows[0].variant) return missing('Cannot confirm the listed variant.')
  } else {
    if (rows.length !== 1 || rows[0].variant || rows[0].corrupted || rows[0].ambiguous)
      return missing('Ambiguous exchange item.')
    if (!observed(rows[0])) return missing('No observed exchange volume.')
  }

  return priceFromRows(info, data, rows)
}

/** A visible title can identify a currency or an indicative unique range. It
 * cannot decide between different bases or ordinary and corrupted items. */
export function titleEvidence(info: PriceEvidence, data: EconomyData): PriceEvidence {
  const rows = data.rows.filter((row) => key(row.name) === key(info.name))
  const missing = (reason: string): PriceEvidence => ({ ...info, status: 'missing', reason })
  if (!rows.length) return missing('No matching item in this league.')
  if (info.feed === 'stash') {
    if (
      new Set(rows.map((row) => key(row.base || ''))).size > 1 ||
      new Set(rows.map((row) => row.corrupted)).size > 1
    )
      return missing('Check the exact base and corruption before comparing listings.')
    if (
      rows.some((row) => row.corrupted || row.listings === 0) ||
      new Set(rows.map((row) => key(row.variant || ''))).size !== rows.length ||
      (rows.length === 1 && rows[0].variant)
    )
      return missing('No confirmed price for this roll.')
  } else if (rows.length !== 1 || rows[0].variant || rows[0].corrupted || !observed(rows[0])) {
    return missing('No unambiguous exchange price.')
  }
  return priceFromRows(info, data, rows)
}

function priceFromRows(info: PriceEvidence, data: EconomyData, rows: EconomyRow[]): PriceEvidence {
  const { stack, category, name } = info
  const single = rows.length === 1 ? rows[0] : undefined
  const low = Math.min(...rows.map((row) => row.price))
  const high = Math.max(...rows.map((row) => row.price))
  const equivalents = Object.entries(data.rates).flatMap(([unit, rate]) => {
    if (unit === data.unit) return []
    if (category === 'Currency' && (key(unitName(unit)) === key(name) || key(unit + ' Orb') === key(name)))
      return []
    const lower = convertPrice(low, 1, rate),
      upper = convertPrice(high, 1, rate)
    return lower && upper ? [{ unit, low: lower, high: upper }] : []
  })
  return {
    ...info,
    status: 'quoted',
    unit: data.unit,
    low,
    high,
    equivalents,
    totalLow: stack && convertPrice(low, stack, 1),
    totalHigh: stack && convertPrice(high, stack, 1),
    matches: rows.length,
    variant: single?.variant,
    listings: single?.listings,
    volume: single?.volume,
    pair: single?.pair,
    pairRate: single?.pairRate,
    samples: single?.samples,
    change: single?.change,
    reason: !single
      ? 'Range across listed variants. Check the exact roll.'
      : info.feed === 'stash'
        ? 'Listing estimate. Individual rolls can differ.'
        : undefined
  }
}
