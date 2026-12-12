import { officialTrade } from './workspace'
import { verdictForSlot } from './gear-comparison'
import type {
  BubblePayload,
  ItemVerdict,
  ParsedEquipment,
  Poe2GearItem,
  Poe2JewelItem,
  PriceInfo,
  PriorityStat,
  VerdictKind
} from './poe2-types'

export type CheckFilter = 'listed' | 'all' | BubblePayload['kind'] | VerdictKind | 'quoted'

interface CheckDetails {
  name: string
  term: string
  badge: string
  headline: string
  advice: string[]
  mods: string[]
}

function priorityText(stat: PriorityStat) {
  return stat.min === undefined ||
    stat.label
      .match(/-?\d+(?:\.\d+)?/g)
      ?.map(Number)
      .includes(stat.min)
    ? stat.label
    : stat.label + ' ≥ ' + stat.min
}

// The trade filter picker matches labels. Roll thresholds are entered separately.
export function statSearch(label: string) {
  return (
    label
      .trim()
      .replace(/\s+≥\s+-?[\d.]+$/, '')
      .replace(/^Adds [\d.#]+ to [\d.#]+ /i, '')
      .replace(/^[+-]?[\d.#]+%?\s+(?:to\s+)?/i, '')
      .trim() || label
  )
}

function itemMods(item: ParsedEquipment) {
  return [
    ...item.implicits,
    ...item.explicits,
    ...item.fractured,
    ...item.desecrated,
    ...item.enchants,
    ...item.runes
  ]
}

function gearBadge(verdict: ItemVerdict) {
  return verdictForSlot(verdict).comparison?.scored === false ? 'Compare' : verdict.verdict
}

// A rare's generated name usually won't find comparable items. Keep it for display only.
export function checkDetails(check: BubblePayload): CheckDetails {
  switch (check.kind) {
    case 'equipment': {
      const v = check.verdict
      const item = v.item
      return {
        name: item.name || item.baseType,
        term: item.rarity === 'unique' && item.name ? item.name : item.baseType || item.itemClass,
        badge: gearBadge(v),
        headline: v.headline,
        advice: [
          [
            item.rarity,
            item.baseType,
            item.ilvl && 'ilvl ' + item.ilvl,
            item.corrupted && 'Corrupted',
            item.weaponDps && item.weaponDps.total + ' DPS'
          ]
            .filter(Boolean)
            .join(' · '),
          ...v.reasons,
          ...v.warnings,
          ...(v.craftingHint ? [v.craftingHint] : [])
        ],
        mods: itemMods(item)
      }
    }
    case 'gem': {
      const { entry, advice } = check
      return {
        name: entry.name,
        term: entry.name,
        badge: advice.inBuild ? 'In build' : 'Gem',
        headline: advice.headline,
        advice: [
          ...(advice.subheadline ? [advice.subheadline] : []),
          ...(advice.uncutRecommendations ?? []).map((r) => r.name + ' · ' + r.reason),
          ...(advice.recommendedSupports ?? []).map((r) => 'Socket ' + r.socketIndex + ' · ' + r.name),
          ...(advice.usedBySkills ?? []).map((r) => r.skillName + ' · Socket ' + r.socketIndex),
          ...advice.warnings
        ],
        mods: []
      }
    }
    case 'waystone': {
      const { waystone, risk, headline, flaggedMods } = check.verdict
      return {
        name: waystone.name || waystone.baseType,
        term: waystone.baseType || 'Waystone',
        badge: risk,
        headline,
        advice: ['Tier ' + waystone.tier, ...flaggedMods.map((f) => f.mod + ' · ' + f.reason)],
        mods: waystone.mods
      }
    }
    case 'inlay': {
      const item = check.copied?.kind === 'equipment' ? check.copied : undefined
      return {
        name: item?.name || check.hint.name,
        term:
          check.copied?.kind === 'equipment' && check.copied.rarity !== 'unique'
            ? check.copied.baseType
            : check.hint.name,
        badge: 'Market',
        headline: check.hint.caption,
        advice: check.hint.detail ? [check.hint.detail] : [],
        mods: item ? itemMods(item) : []
      }
    }
  }
}

export function quoteRange(price?: PriceInfo) {
  if (price?.status !== 'quoted' || !price.unit || !price.low || !Number.isFinite(price.low) || price.low < 0)
    return null
  const { low, high = low, stack: count = 1, unit } = price
  if (!Number.isFinite(high) || high < low || !Number.isSafeInteger(count) || count < 1) return null
  if (!Number.isFinite(high * count)) return null
  return { low, high, count, totalLow: low * count, totalHigh: high * count, unit }
}

export function validAsk(ask: PriceInfo['asking']): ask is NonNullable<PriceInfo['asking']> {
  return (
    !!ask &&
    Number.isSafeInteger(ask.quantity) &&
    ask.quantity > 0 &&
    Number.isFinite(ask.amount) &&
    ask.amount / ask.quantity > 0 &&
    typeof ask.unit === 'string' &&
    /^[a-z][a-z-]{0,39}$/i.test(ask.unit)
  )
}

export function filterChecks(checks: BubblePayload[], query: string, filter: CheckFilter) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  return checks.filter((check) => {
    if (check.source === 'hover') return false
    if (filter === 'listed') {
      if (!validAsk(check.price?.asking)) return false
    } else if (filter === 'quoted') {
      const exchange = check.price?.exchange?.rows.some(
        (r) => r.volume > 0 && r.average > 0 && Number.isFinite(r.average)
      )
      if (!quoteRange(check.price) && !validAsk(check.price?.asking) && !exchange) return false
    } else if (
      filter !== 'all' &&
      filter !== check.kind &&
      !(filter === 'equipment' && check.copied?.kind === 'equipment') &&
      (check.kind !== 'equipment' || gearBadge(check.verdict) !== filter)
    )
      return false
    if (!terms[0]) return true
    const d = checkDetails(check)
    const text = [
      d.name,
      d.term,
      d.badge,
      d.headline,
      check.kind,
      check.price?.league,
      ...d.advice,
      ...d.mods
    ]
      .join(' ')
      .toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}

export function gearPlan(item: Poe2GearItem | Poe2JewelItem) {
  const required = item.priority.required.map(priorityText)
  const optional = item.priority.optional.map(priorityText)
  if (!item.name && !item.baseType && !required.length && !optional.length && !item.explicits.length)
    return null
  const slot = item.slotLabel.replace(/ (?:\d+|II?|\(Node \d+\))$/, '')
  const term =
    item.rarity === 'unique' && item.name && item.name !== 'Unknown Unique'
      ? item.name
      : item.baseType || slot
  return { item, term, required, optional }
}

const tradeRoot = 'https://www.pathofexile.com/trade2/'
const leaguePattern = /^[\p{L}\p{N}][\p{L}\p{N} _'().-]{0,99}$/u

export function tradePage(league: string) {
  return leaguePattern.test(league.trim())
    ? tradeRoot + 'search/poe2/' + encodeURIComponent(league.trim())
    : ''
}

// Only bookmark public search-result addresses copied by the user.
export function officialSearch(input: string) {
  const match =
    /^https:\/\/(?:www\.)?pathofexile\.com\/trade2\/search\/poe2\/([^/?#]+)\/([A-Za-z0-9_-]+)\/?$/.exec(
      input.trim()
    )
  if (!match) return null
  try {
    const league = decodeURIComponent(match[1]).trim()
    if (!leaguePattern.test(league)) return null
    const url = tradePage(league) + '/' + match[2]
    return officialTrade(url) ? { league, url } : null
  } catch {
    return null
  }
}

export interface TradeTarget {
  id: string
  term: string
  league: string
  notes: string
  url: string
}

export function loadTargets(data: string | null): TradeTarget[] {
  if (!data) return []
  try {
    const rows: unknown = JSON.parse(data)
    if (!Array.isArray(rows)) return []
    const targets = new Map<string, TradeTarget>()
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      const { id, term, notes, league, url } = row
      if (![id, term, notes, league, url].every((s) => typeof s === 'string')) continue
      if (!id || !term.trim() || !leaguePattern.test(league) || targets.has(id)) continue
      const bookmark = officialSearch(url)
      if (url && bookmark?.league !== league) continue
      targets.set(id, { id, term, notes, league, url: bookmark?.url ?? '' })
    }
    return [...targets.values()]
  } catch {
    return []
  }
}

// A comma touching a number on both sides or starting a price may be a decimal separator.
export function ambiguousPriceComma(input: string) {
  return /(?:^|[\d\s;,]),\d/.test(input)
}

// All asking prices must be per item in the same currency. Use a median to limit outliers.
export function listingSummary(input: string, quantity: string) {
  if (ambiguousPriceComma(input)) return null
  const qty = Number(quantity)
  if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(qty) || qty < 1) return null
  const tokens = input.trim().split(/[,\s]+/)
  if (tokens.some((token) => !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token))) return null
  const prices = tokens.map(Number).sort((a, b) => a - b)
  const count = prices.length
  const middle = Math.floor(count / 2)
  const median = count % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2
  if (prices[0] <= 0 || !Number.isFinite(prices[count - 1]) || !Number.isFinite(median * qty)) return null
  return { count, min: prices[0], median, max: prices[count - 1], total: median * qty }
}
