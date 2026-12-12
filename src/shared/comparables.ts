import { marketLifetime } from './economy'
import type { BubblePayload, PriceInfo } from './poe2-types'
import { ambiguousPriceComma, checkDetails, officialSearch, statSearch, validAsk } from './trade'

export interface ComparisonFilter {
  source: string
  text: string
  term: string
  min: string
  max: string
  selected: boolean
  /** Keep the numeric template separate from the abbreviated search term. */
  key?: string
  value?: number
}

export interface ComparisonPlan {
  term: string
  traits: string[]
  filters: ComparisonFilter[]
}

export function copiedItem(check: BubblePayload) {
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

// Suggest relevant filters, never a price multiplier. Keep original order for the editor
// and the persisted identity. A player can replace any of these choices.
function suggestRolls(filters: ComparisonFilter[]) {
  const priority = (f: ComparisonFilter) => {
    if (f.term === 'DPS') return 100
    if (/level of|movement speed|\bspirit\b/i.test(f.term)) return 90
    if (/maximum life|maximum energy shield|attack speed|cast speed|critical hit/i.test(f.term)) return 80
    if (f.source === 'Fractured') return 75
    if (/resistance|physical damage|spell damage/i.test(f.term)) return 70
    if (f.source === 'Property') return 40
    return 50
  }
  const seen = new Set<string>()
  const choices = filters.filter(
    (f) =>
      f.value !== undefined &&
      f.value > 0 &&
      ['Explicit', 'Fractured', 'Desecrated', 'Property'].includes(f.source) &&
      !['Sockets', 'Quality'].includes(f.term)
  )
  for (const filter of choices.sort((a, b) => priority(b) - priority(a))) {
    if (seen.size === 3) break
    if (!filter.key || seen.has(filter.key)) continue
    seen.add(filter.key)
    filter.selected = true
  }
}

export function comparisonPlan(check: BubblePayload, tolerance = 10): ComparisonPlan {
  return comparisonPlanFor(copiedItem(check), checkDetails(check).term, tolerance)
}

function comparisonPlanFor(
  item: ReturnType<typeof copiedItem>,
  term: string,
  tolerance: number
): ComparisonPlan {
  const filters: ComparisonFilter[] = []
  const traits: string[] = []
  const plan = { term, traits, filters }
  if (!item || item.kind === 'currency') return plan

  function property(term: string, value: number | undefined, selected = false, window = 0) {
    if (value === undefined || !Number.isFinite(value)) return
    filters.push({
      term,
      text: term + ' · ' + value,
      source: 'Property',
      selected,
      value,
      key: 'Property:' + term,
      ...limits(value, window)
    })
  }
  function mods(source: string, lines: string[]) {
    for (const text of lines) {
      // A declared variant is item identity even if the clipboard parser kept it as an affix.
      if (/^Variant:/i.test(text.trim())) continue
      // Do not treat two damage rolls, conditional thresholds or embedded numbers as a single value.
      const numbers = text.match(/[+-]?\d+(?:\.\d+)?/g)
      const roll = numbers?.length === 1 && text.startsWith(numbers[0]) ? Number(numbers[0]) : undefined
      const term = statSearch(text)
      const key =
        source +
        ':' +
        (roll === undefined ? text : '#' + text.slice(numbers![0].length))
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ')
      const exact = /\blevel of\b/i.test(term)
      filters.push({
        source,
        text,
        term,
        key,
        value: roll,
        selected: false,
        ...limits(roll, exact ? 0 : tolerance)
      })
    }
  }
  if (item.kind === 'equipment') {
    if (specialEdition(item.raw)) traits.push('Foil or relic')
    const variant = declaredVariant(item.raw)
    if (variant === null) traits.push('Ambiguous variant')
    else if (variant) traits.push('Variant · ' + variant)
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
      mods('Fractured', item.fractured)
      mods('Explicit', item.explicits)
      mods('Desecrated', item.desecrated)
      mods('Implicit', item.implicits)
      mods('Enchant', item.enchants)
      mods('Rune', item.runes)
      property('Sockets', item.sockets || undefined)
      property('Quality', item.quality)
      if (rare) suggestRolls(filters)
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

export type PricedExample = {
  id: string
  at: number
  league: string
  item: import('./poe2-types').ParsedEquipment
  /** Explicit metadata retained after discarding the pasted block. */
  variant?: string
  asking: NonNullable<PriceInfo['asking']>
}
export type RollMatch = {
  term: string
  target?: number
  value?: number
  text: string
  matches: boolean
}
export type Observation = {
  id: string
  at: number
  name: string
  unit: string
  amount: number
  pasted: boolean
  askText: string
  rolls: RollMatch[]
  reason?: string
}

function equipmentPlan(item: PricedExample['item']) {
  return comparisonPlanFor(item, item.baseType, 0)
}

// Ignore clipboard decoration, asking price, stack count and line ordering. Keep
// the generated name so separately copied items with the same rolls can count.
function signature(item: PricedExample['item'], plan: ComparisonPlan) {
  return JSON.stringify([
    item.name,
    item.baseType,
    item.rarity,
    item.corrupted,
    plan.filters.map((f) => f.source + ' ' + f.text).sort()
  ])
}

const clean = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
function compareRolls(selected: ComparisonFilter[], actual: ComparisonFilter[]): RollMatch[] {
  const available = [...actual]
  return selected.map((f) => {
    const matching = (other: ComparisonFilter) => !!f.key && f.key === other.key
    const inRange = (other: ComparisonFilter) =>
      matching(other) &&
      (!f.min || (other.value !== undefined && other.value >= Number(f.min))) &&
      (!f.max || (other.value !== undefined && other.value <= Number(f.max)))
    const match = available.findIndex(inRange)
    const observed = match < 0 ? actual.find(matching) : available.splice(match, 1)[0]
    return {
      term: f.term,
      target: f.value,
      value: observed?.value,
      text: observed?.text ?? 'Missing',
      matches: match >= 0
    }
  })
}

/** Undefined means no declaration. A malformed or repeated declaration cannot be priced. */
export function declaredVariant(raw: string): string | null | undefined {
  const declarations = [...raw.matchAll(/^[ \t]*Variant:[ \t]*([^\r\n]*)$/gim)]
  if (!declarations.length) return
  const label = declarations[0][1].trim().replace(/\s+/g, ' ')
  return declarations.length === 1 && label && label.length <= 100 ? label : null
}

export function specialEdition(raw: string) {
  return /^(?:Rarity:\s*(?:Relic|Unique \(Foil\))|Foil Unique)\s*$/im.test(raw)
}

export function priceRoll(filter: ComparisonFilter) {
  return (
    filter.value !== undefined &&
    !!(filter.min || filter.max) &&
    !['Item Level', 'Quality', 'Sockets'].includes(filter.term)
  )
}

export function compareEquipment(
  check: BubblePayload,
  history: BubblePayload[],
  plan: ComparisonPlan,
  league: string,
  pasted: PricedExample[] = [],
  now?: number
) {
  const item = copiedItem(check)
  const rows: Observation[] = []
  const blocked = (reason: string) => ({ rows, blocked: reason })
  if (item?.kind !== 'equipment' || !['unique', 'rare', 'magic'].includes(item.rarity))
    return blocked('Choose a rare, magic or unique item.')
  if (specialEdition(item.raw)) return blocked('Foil and relic items require a separate search.')
  const variant = declaredVariant(item.raw)
  if (variant === null) return blocked('Check the item’s variant before comparing.')
  if (!item.baseType || item.unidentified || item.mirrored || check.source === 'hover')
    return blocked('A comparable needs identified, unmirrored gear with a known base.')
  if (!league || (check.price?.league && league !== check.price.league))
    return blocked('Use the league of this check.')
  const selected = plan.filters.filter((f) => f.selected)
  if (selected.some((f) => !validRange(f) || !f.key))
    return blocked('Fix the selected ranges before comparing.')
  const pricedRolls = selected.filter(priceRoll)
  if (item.rarity !== 'unique' && new Set(pricedRolls.map((f) => f.key)).size < 2)
    return blocked('Choose at least two numeric rolls with limits.')
  if (
    selected.some(
      (f) =>
        f.value !== undefined && ((f.min && Number(f.min) > f.value) || (f.max && Number(f.max) < f.value))
    )
  )
    return blocked('Adjust any range that excludes your roll.')
  const identity = signature(item, equipmentPlan(item))
  const seen = new Set<string>()

  const copied = (check.price?.league ? history : []).flatMap((row) => {
    const candidate = copiedItem(row)
    if (row.source === 'hover' || row.id === check.id || candidate?.kind !== 'equipment') return []
    return [
      {
        id: row.id,
        at: row.at,
        league: row.price?.league,
        asking: row.price?.asking,
        item: candidate,
        variant: declaredVariant(candidate.raw),
        pasted: row.source === 'paste'
      }
    ]
  })
  const observations = [...copied, ...pasted.map((r) => ({ ...r, pasted: true }))].sort((a, b) => b.at - a.at)
  for (const record of observations) {
    const { id, at, asking: ask, item: other } = record
    const otherVariant = record.pasted ? record.variant ?? declaredVariant(other.raw) : record.variant
    const askText = copiedAsk(ask)
    const row: Observation = {
      id,
      at,
      name: other.name || other.baseType,
      unit: validAsk(ask) ? currencyKey(ask.unit) : '',
      askText,
      amount: ask && askText ? ask.amount / ask.quantity : 0,
      pasted: record.pasted,
      rolls: []
    }
    rows.push(row)
    if (!ask) row.reason = 'No asking price'
    else if (!askText || !positive(row.amount)) row.reason = 'Invalid asking price'
    else if (now !== undefined && (!Number.isFinite(at) || at <= 0 || at > now || now - at >= marketLifetime))
      row.reason = 'Expired'
    else if (specialEdition(other.raw)) row.reason = 'Foil or relic'
    else if (!record.league) row.reason = 'Unknown league'
    else if (record.league !== league) row.reason = 'Different league'
    else if (other.unidentified || other.mirrored)
      row.reason = other.unidentified ? 'Unidentified' : 'Mirrored'
    else if (other.rarity !== item.rarity) row.reason = 'Different rarity'
    else if (clean(other.itemClass) !== clean(item.itemClass)) row.reason = 'Different class'
    else if (clean(other.baseType) !== clean(item.baseType)) row.reason = 'Different base'
    else if (other.corrupted !== item.corrupted) row.reason = 'Different corruption'
    else if (otherVariant === null) row.reason = 'Invalid variant'
    else if (clean(otherVariant ?? '') !== clean(variant ?? '')) row.reason = 'Different or missing variant'
    else if (item.rarity === 'unique' && clean(item.name) !== clean(other.name))
      row.reason = 'Different unique'
    else {
      const otherPlan = equipmentPlan(other)
      const key = signature(other, otherPlan)
      if (key === identity) row.reason = 'Same item'
      else if (seen.has(key)) row.reason = 'Duplicate'
      else {
        seen.add(key)
        row.rolls = compareRolls(selected, otherPlan.filters)
        const failed = row.rolls.find((r) => !r.matches)
        if (failed) row.reason = failed.term + (failed.text === 'Missing' ? ' missing' : ' outside range')
      }
    }
  }
  return { rows, blocked: '' }
}

export function nearbyAsks(check: BubblePayload, history: BubblePayload[]) {
  const latest = Math.max(check.at, ...history.map((c) => c.at))
  const { rows } = compareEquipment(
    check,
    history,
    comparisonPlan(check),
    check.price?.league ?? '',
    [],
    latest
  )
  return rows.filter((r) => !r.reason).map(({ id, name, amount, unit }) => ({ id, name, amount, unit }))
}

export function copiedAsk(ask: PriceInfo['asking']) {
  if (!validAsk(ask)) return ''
  return ask.amount + ' ' + currencyKey(ask.unit) + (ask.quantity === 1 ? '' : ' / ' + ask.quantity)
}

export function parseAsk(token: string, output = '') {
  const text = token.trim().replace(/^(?:Note:\s*)?~(?:price|b\/o)\s+/i, '')
  const match =
    /^(\d+(?:\.\d+)?|\.\d+)(?:\s*\/\s*(\d+))?(?:\s*([a-z][a-z-]*(?:\s+orbs?)?))?(?:\s*(?:\/|\sfor\s)\s*(\d+))?$/i.exec(
      text
    )
  if (!match || (match[2] && match[4])) return
  const unit = currencyKey(match[3] || output)
  const amount = Number(match[1])
  const quantity = Number(match[2] || match[4] || 1)
  if (!unit || !positive(amount / quantity) || !Number.isSafeInteger(quantity) || quantity <= 0) return
  return { amount, quantity, unit }
}

// A price names the entire lot. One seller contributes one observation regardless of stack size.
// rates map one primary unit to that many units of the named currency.
export function askAnalysis(input: string, unit: string, rates: Record<string, number>) {
  const output = currencyKey(unit)
  const lookup = new Map(Object.entries(rates).map(([key, rate]) => [currencyKey(key), rate]))
  const prices: number[] = []
  const errors: string[] = []
  let missingRates = 0
  const usedRates: Record<string, number> = Object.create(null)
  if (ambiguousPriceComma(input)) {
    return {
      prices,
      missingRates,
      usedRates,
      errors: ['Use a decimal point and omit thousands separators. Put each ask on a new line.'],
      summary: null
    }
  }
  const tokens = input
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((s) => (/^[\d.\s]+$/.test(s) ? s.split(/\s+/) : [s]))
  for (const [index, token] of tokens.entries()) {
    const parsed = parseAsk(token, output)
    const label = 'Ask ' + (index + 1) + ' · '
    if (!parsed) {
      errors.push(label + 'Check price and whole lot size.')
      continue
    }
    const from = parsed.unit
    const price = parsed.amount / parsed.quantity
    const sourceRate = lookup.get(from) ?? 0
    const targetRate = lookup.get(output) ?? 0
    const converted = from === output ? price : (price / sourceRate) * targetRate
    if (!positive(converted) || (from !== output && (!positive(sourceRate) || !positive(targetRate)))) {
      missingRates++
      errors.push(label + 'No rate for ' + from + ' → ' + output + '.')
      continue
    }
    if (from !== output) {
      usedRates[from] = sourceRate
      usedRates[output] = targetRate
    }
    prices.push(converted)
  }

  prices.sort((a, b) => a - b)
  const summary = errors.length ? null : priceSummary(prices, output)
  return { prices, errors, summary, missingRates, usedRates }
}

export function priceSummary(values: number[], output: string): AskSummary | null {
  const prices = [...values].sort((a, b) => a - b)
  const count = prices.length
  function percentile(p: number) {
    const position = (count - 1) * p
    const i = Math.floor(position)
    return prices[i] + (prices[Math.ceil(position)] - prices[i]) * (position - i)
  }
  return !count || !prices.every(positive)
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
}

export interface ComparisonRecord {
  note: string
  url: string
  asks: string
  unit: string
  at: number
  summary: AskSummary | null
  basis?: { at: number; league: string; rates: Record<string, number> }
}

// Stable across sessions, repeated copies, build changes and different stack counts.
// Use a compact local key instead of persisting the raw clipboard payload.
export function comparisonKey(check: BubblePayload, league: string) {
  const item = copiedItem(check)
  const plan = comparisonPlan(check, 0)
  const variant = item?.kind === 'equipment' ? declaredVariant(item.raw) : undefined
  const identity = JSON.stringify([
    league,
    item?.kind,
    item?.name,
    plan.term,
    // Keep existing keys for items without a variant. Ambiguous records are local to this check.
    variant === undefined ? plan.traits : plan.traits.map(clean),
    ...(variant === null ? [check.id] : []),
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
    const { note, url, asks, unit, at, summary, basis } = JSON.parse(raw)
    if (
      typeof note !== 'string' ||
      note.length > 1000 ||
      typeof asks !== 'string' ||
      asks.length > 2000 ||
      typeof unit !== 'string' ||
      !/^[a-z-]{1,40}$/.test(unit) ||
      !positive(at) ||
      at > Date.now() ||
      typeof url !== 'string' ||
      (url && officialSearch(url)?.league !== league)
    )
      return null
    const saved = { note, url: officialSearch(url)?.url ?? '', asks, unit, at }
    if (!summary) return !asks.trim() && summary === null ? { ...saved, summary: null } : null
    // Older versions split decimal commas into two prices. Preserve notes for correction.
    if (ambiguousPriceComma(asks)) return { ...saved, summary: null }
    // Validate historical conversions only against the rate table available at save time.
    // Keep legacy notes and source amounts if the old exchange rate is unavailable.
    const usable =
      basis &&
      basis.league === league &&
      positive(basis.at) &&
      basis.at <= at &&
      at - basis.at < marketLifetime &&
      basis.rates &&
      typeof basis.rates === 'object' &&
      !Array.isArray(basis.rates)
    const parsed = askAnalysis(asks, unit, usable ? basis.rates : {})
    if (
      !asks.trim() ||
      parsed.errors.length !== parsed.missingRates ||
      parsed.prices.length + parsed.errors.length !== summary.count
    )
      return null
    if (parsed.missingRates) return { ...saved, summary: null }
    const calculated = parsed.summary
    if (
      !calculated ||
      summary.unit !== unit ||
      calculated.median !== summary.median ||
      calculated.low !== summary.low ||
      calculated.high !== summary.high ||
      calculated.q1 !== summary.q1 ||
      calculated.q3 !== summary.q3
    )
      return null
    const converted = Object.keys(parsed.usedRates).length > 0
    return {
      ...saved,
      summary: calculated,
      ...(converted ? { basis: { at: basis.at, league, rates: parsed.usedRates } } : {})
    }
  } catch {
    return null
  }
}
