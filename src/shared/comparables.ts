import type { BubblePayload, PriceInfo } from './poe2-types'
import { checkDetails, officialSearch, statSearch } from './trade'

export interface ComparisonFilter {
  source: string
  text: string
  term: string
  min: string
  max: string
  selected: boolean
}

export interface ComparisonPlan {
  term: string
  traits: string[]
  filters: ComparisonFilter[]
}

function copiedItem(check: BubblePayload) {
  switch (check.kind) {
    case 'equipment':
      return check.verdict.item
    case 'gem':
      return check.entry
    case 'waystone':
      return check.verdict.waystone
    case 'inlay':
      return check.copied
  }
}

// Expand integer rolls outwards. Keep two decimals for fractional values.
// The window is a comparison aid, not a prediction of available tiers.
function limits(value: number | undefined, tolerance: number) {
  if (value === undefined || !Number.isFinite(value)) return { min: '', max: '' }
  const scale = Number.isInteger(value) ? 1 : 100
  const margin = (Math.abs(value) * tolerance) / 100
  const min = Math.floor((value - margin) * scale + 1e-8) / scale
  const max = Math.ceil((value + margin) * scale - 1e-8) / scale
  return { min: String(min), max: String(max) }
}

export function comparisonPlan(check: BubblePayload, tolerance = 10): ComparisonPlan {
  const item = copiedItem(check)
  const filters: ComparisonFilter[] = []
  const traits: string[] = []
  const plan = { term: checkDetails(check).term, traits, filters }
  if (!item || item.kind === 'currency') return plan

  function property(term: string, value: number | undefined, selected = false, window = 0) {
    if (value === undefined || !Number.isFinite(value)) return
    filters.push({ term, text: term + ' · ' + value, source: 'Property', selected, ...limits(value, window) })
  }
  function mods(source: string, lines: string[], pick = false) {
    for (const text of lines) {
      // Do not treat two damage rolls, conditional thresholds or embedded numbers as a single value.
      const numbers = text.match(/[+-]?\d+(?:\.\d+)?/g)
      const roll = numbers?.length === 1 && text.startsWith(numbers[0]) ? Number(numbers[0]) : undefined
      const term = statSearch(text)
      const selected = pick && filters.filter((f) => f.selected).length < 3 && roll !== undefined && roll > 0
      filters.push({ source, text, term, selected, ...limits(roll, tolerance) })
    }
  }
  if ('corrupted' in item) traits.push(item.corrupted ? 'Corrupted' : 'Uncorrupted')
  if (item.kind === 'equipment' || item.kind === 'waystone') {
    plan.term = item.rarity === 'unique' && item.name ? item.name : item.baseType || plan.term
    traits.unshift(item.rarity)
    if (item.kind === 'waystone') {
      property('Waystone Tier', item.tier, true)
      property('Waystone Drop Chance', item.waystoneDropChance, false, tolerance)
      mods('Waystone', item.mods)
    } else {
      if (item.unidentified) traits.push('Unidentified')
      if (item.mirrored) traits.push('Mirrored')
      const rare = item.rarity === 'rare' || item.rarity === 'magic'
      property('DPS', item.weaponDps?.total, rare, tolerance)
      property('Energy Shield', item.defences?.energyShield, false, tolerance)
      property('Evasion', item.defences?.evasion, false, tolerance)
      property('Armour', item.defences?.armour, false, tolerance)
      mods('Fractured', item.fractured, rare)
      mods('Explicit', item.explicits, rare)
      mods('Desecrated', item.desecrated, rare)
      mods('Implicit', item.implicits)
      mods('Enchant', item.enchants)
      mods('Rune', item.runes)
      property('Sockets', item.sockets || undefined)
      property('Quality', item.quality)
    }
    property('Item Level', item.ilvl)
  } else {
    if (item.kind === 'uncut_gem')
      property(item.uncutKind === 'support' ? 'Tier' : 'Gem Level', item.level, true)
    else {
      if (item.kind === 'support_gem') property('Tier', item.tier, true)
      property('Gem Level', item.level, true)
      property('Quality', item.quality, item.quality > 0)
      if (item.kind === 'skill_gem') property('Sockets', item.sockets, true)
    }
  }
  return plan
}

export function validRange(filter: ComparisonFilter) {
  const { min, max } = filter
  return (
    [min, max].every((v) => !v || (/^-?(?:\d+|\d*\.\d+)$/.test(v) && Number.isFinite(Number(v)))) &&
    (!min || !max || Number(min) <= Number(max))
  )
}

export function filterNotes(plan: ComparisonPlan, league: string) {
  const lines = [[plan.term.trim(), ...plan.traits, league].join(' · ')]
  if (!plan.term.trim()) return ''
  for (const f of plan.filters) {
    if (!f.selected) continue
    if (!validRange(f)) return ''
    const { min, max } = f
    const suffix =
      min && max
        ? min === max
          ? ' = ' + min
          : ' ' + min + ' – ' + max
        : min
          ? ' ≥ ' + min
          : max
            ? ' ≤ ' + max
            : ''
    lines.push(f.source + ' · ' + f.term + suffix)
  }
  return lines.join('\n')
}

const currencyAliases: Record<string, string> = {
  ex: 'exalted',
  exalt: 'exalted',
  exalts: 'exalted',
  div: 'divine',
  divs: 'divine',
  divines: 'divine',
  c: 'chaos',
  reg: 'regal'
}

export function currencyKey(value: string) {
  const key = value
    .trim()
    .toLowerCase()
    .replace(/\s+orbs?$/, '')
  return Object.hasOwn(currencyAliases, key) ? currencyAliases[key] : key
}

export interface AskSummary {
  low: number
  q1: number
  median: number
  q3: number
  high: number
  count: number
  unit: string
}

function positive(value: number) {
  return Number.isFinite(value) && value > 0
}

export function nearbyAsks(check: BubblePayload, history: BubblePayload[]) {
  const item = copiedItem(check),
    league = check.price?.league
  if (!league || item?.kind !== 'equipment' || item.unidentified || item.mirrored) return []
  const plan = comparisonPlan(check)
  const selected = plan.filters.filter((f) => f.selected)
  if (item.rarity !== 'unique' && selected.length < 2) return []
  const seen = new Set([comparisonKey(check, league)])
  const result: Array<{ id: string; name: string; unit: string; amount: number }> = []
  for (const row of history) {
    const candidate = copiedItem(row),
      ask = row.price?.asking
    if (
      !ask ||
      row.id === check.id ||
      row.price?.league !== league ||
      candidate?.kind !== 'equipment' ||
      candidate.unidentified ||
      candidate.mirrored
    )
      continue
    if (
      candidate.rarity !== item.rarity ||
      candidate.baseType !== item.baseType ||
      candidate.corrupted !== item.corrupted
    )
      continue
    if (item.rarity === 'unique' && candidate.name !== item.name) continue
    const identity = comparisonKey(row, league)
    if (seen.has(identity)) continue
    seen.add(identity)
    const filters = comparisonPlan(row, 0).filters
    if (
      selected.some(
        (f) =>
          !filters.some(
            (other) =>
              other.source === f.source &&
              other.term === f.term &&
              other.min !== '' &&
              Number(other.min) >= Number(f.min) &&
              Number(other.min) <= Number(f.max)
          )
      )
    )
      continue
    result.push({
      id: row.id,
      name: candidate.name,
      unit: currencyKey(ask.unit),
      amount: ask.amount / ask.quantity
    })
  }
  return result
}

export function copiedAsk(ask: PriceInfo['asking']) {
  if (
    !ask ||
    !positive(ask.amount) ||
    !Number.isSafeInteger(ask.quantity) ||
    ask.quantity <= 0 ||
    !/^[a-z-]{1,40}$/i.test(ask.unit)
  )
    return ''
  return ask.amount + ' ' + currencyKey(ask.unit) + (ask.quantity === 1 ? '' : ' / ' + ask.quantity)
}

// A price names the entire lot. One seller contributes one observation regardless of stack size.
// rates map one primary unit to that many units of the named currency.
export function askAnalysis(input: string, unit: string, rates: Record<string, number>) {
  const output = currencyKey(unit)
  const lookup = new Map(Object.entries(rates).map(([key, rate]) => [currencyKey(key), rate]))
  const prices: number[] = []
  const errors: string[] = []
  const tokens = input
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((s) => (/^[\d.\s]+$/.test(s) ? s.split(/\s+/) : [s]))
  for (const [index, token] of tokens.entries()) {
    const text = token.replace(/^(?:Note:\s*)?~(?:price|b\/o)\s+/i, '')
    const match =
      /^(\d+(?:\.\d+)?|\.\d+)(?:\s*\/\s*(\d+))?(?:\s*([a-z][a-z-]*(?:\s+orbs?)?))?(?:\s*(?:\/|\sfor\s)\s*(\d+))?$/i.exec(
        text
      )
    const count = Number(match?.[2] || match?.[4] || 1)
    const price = Number(match?.[1]) / count
    const label = 'Ask ' + (index + 1) + ' · '
    if (!match || (match[2] && match[4]) || !Number.isSafeInteger(count) || count <= 0 || !positive(price)) {
      errors.push(label + 'Check price and whole lot size.')
      continue
    }
    const from = currencyKey(match[3] || output)
    const sourceRate = lookup.get(from) ?? 0
    const targetRate = lookup.get(output) ?? 0
    const converted = from === output ? price : (price / sourceRate) * targetRate
    if (!positive(converted) || (from !== output && (!positive(sourceRate) || !positive(targetRate)))) {
      errors.push(label + 'No rate for ' + from + ' → ' + output + '.')
      continue
    }
    prices.push(converted)
  }

  prices.sort((a, b) => a - b)
  const count = prices.length
  function percentile(p: number) {
    const position = (count - 1) * p
    const i = Math.floor(position)
    return prices[i] + (prices[Math.ceil(position)] - prices[i]) * (position - i)
  }
  const summary: AskSummary | null =
    !count || errors.length
      ? null
      : {
          low: prices[0],
          q1: percentile(0.25),
          median: percentile(0.5),
          q3: percentile(0.75),
          high: prices[count - 1],
          count,
          unit: output
        }
  return { prices, errors, summary }
}

export interface ComparisonRecord {
  note: string
  url: string
  asks: string
  unit: string
  at: number
  summary: AskSummary | null
}

// Stable across sessions, repeated copies, build changes and different stack counts.
// Use a compact local key instead of persisting the raw clipboard payload.
export function comparisonKey(check: BubblePayload, league: string) {
  const item = copiedItem(check)
  const plan = comparisonPlan(check, 0)
  const identity = JSON.stringify([
    league,
    item?.kind,
    item?.name,
    plan.term,
    plan.traits,
    item && 'baseType' in item ? item.baseType : undefined,
    plan.filters.map((f) => [f.source, f.text])
  ])
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < identity.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(identity.charCodeAt(i))) * 0x100000001b3n)
  }
  return 'grimoire.comparison.v1.' + hash.toString(16)
}

export function readComparison(raw: string | null, league: string): ComparisonRecord | null {
  if (!raw) return null
  try {
    const { note, url, asks, unit, at, summary } = JSON.parse(raw)
    if (
      typeof note !== 'string' ||
      note.length > 1000 ||
      typeof asks !== 'string' ||
      asks.length > 2000 ||
      typeof unit !== 'string' ||
      !/^[a-z-]{1,40}$/.test(unit) ||
      !positive(at) ||
      typeof url !== 'string' ||
      (url && officialSearch(url)?.league !== league)
    )
      return null
    if (summary !== null) {
      const values = [summary.low, summary.q1, summary.median, summary.q3, summary.high]
      if (
        summary.unit !== unit ||
        !Number.isSafeInteger(summary.count) ||
        summary.count < 1 ||
        !values.every((n, i) => positive(n) && (i === 0 || n >= values[i - 1]))
      )
        return null
    }
    return { note, url, asks, unit, at, summary }
  } catch {
    return null
  }
}
