import { verdictForSlot, type GearChange } from '@shared/gear-comparison'
import { currencyKey } from '@shared/comparables'
import type { ItemVerdict, ParsedEquipment, PriceInfo } from '@shared/poe2-types'
import { currentQuote, gearStatus, quoteRange } from '@shared/trade'

export function canPlanCraft(item: ParsedEquipment) {
  return !item.unidentified && !item.mirrored && !item.corrupted &&
    (item.rarity === 'rare' || item.rarity === 'magic' || item.rarity === 'normal')
}

// Show the biggest numerical movements in each direction. Keep percentages
// separate from flat changes and never turn an absent roll into a baseline.
export function largestChanges(rows: GearChange[], direction: 1 | -1) {
  const best = new Map<GearChange['unit'], GearChange & { delta: number }>()
  for (const row of rows) {
    const { before, after, delta, unit } = row
    if (delta === undefined || !Number.isFinite(delta) || delta * direction <= 0 ||
        !Number.isFinite(before) || !Number.isFinite(after)) continue
    const previous = best.get(unit)
    if (!previous || Math.abs(previous.delta) < Math.abs(delta)) best.set(unit, { ...row, delta })
  }
  return [...best.values()]
}

const decisions = {
  upgrade: 'Consider swapping',
  craft: 'Check crafting options',
  sidegrade: 'Compare the trade-offs',
  sell: 'Keep your saved gear'
} as const

export function inspectGear(verdict: ItemVerdict) {
  const { comparison: data } = verdictForSlot(verdict)
  const { restriction } = gearStatus(verdict)
  const { item, slot, isTargetUnique, warnings } = verdict
  const scored = !!data?.scored && !item.unidentified && Number.isFinite(verdict.score)
  const saved = !!data?.equippedName
  const compared = saved && scored && Number.isFinite(data?.equippedScore)
  const blocked = !verdict.canEquip || item.unidentified
  const required = data?.priorities.filter(p => p.required) ?? []
  const lost = required.filter(p => p.wasMet && !p.met)
  const risk = restriction ?? warnings.find(w => /requires|cannot|would drop|drops |needs /i.test(w)) ?? warnings[0]
  const caution = blocked || !!warnings.length || !!lost.length
  const basis = item.unidentified ? '' : isTargetUnique ? 'Target unique'
    : data?.basis === 'unique' ? 'Target · ' + (verdict.targetName || 'Different unique')
    : required.length ? required.filter(p => p.met).length + '/' + required.length + ' required'
    : data?.example ? data.example.matched + '/' + data.example.total + ' example mods'
    : scored ? verdict.matchedOptional.length + ' optional matched'
    : 'No guide priorities'

  let badge: string = 'Compare'
  let action: string
  if (item.unidentified) {
    badge = 'Identify first'
    action = ''
  } else if (blocked) {
    badge = restriction ? 'Requires Lv ' + item.requirements.level : 'Cannot equip'
    action = 'Check requirements'
  } else if (!slot) {
    badge = scored ? 'Build fit' : 'Review'
    action = 'No matching gear slot'
  } else if (!saved) {
    badge = scored ? 'Build fit' : 'Compare'
    action = 'No saved item. Save your equipped piece to compare.'
  } else if (!compared) {
    badge = scored ? 'Build fit' : 'Compare'
    action = scored ? 'Saved fit unavailable' : 'Check individual rolls'
  } else {
    badge = verdict.verdict === 'sell' ? 'Skip for build' : verdict.verdict
    action = caution && verdict.verdict === 'upgrade' ? 'Check risks before swapping' : decisions[verdict.verdict]
  }
  return {
    action, badge, basis, scored, compared, saved, lost, risk,
    tone: compared && !blocked ? verdict.verdict : 'neutral',
    confidence: compared && !caution ? 'Moderate confidence' : 'Limited confidence'
  }
}

export function sameCurrency(unit: string, name?: string) {
  return !!name && currencyKey(unit) === currencyKey(name)
}

/** An index currency quoted in itself is only useful with a verified cross rate. */
export function boardValue(row: { name: string; price: number }, unit: string, rates: Record<string, number>) {
  if (!unit || !Number.isFinite(row.price) || row.price <= 0) return
  if (!sameCurrency(unit, row.name)) return Number(row.price.toPrecision(4)) + ' ' + unit
  const ex = rates[row.name]
  if (!sameCurrency('exalted', row.name) && Number.isFinite(ex) && ex > 0) return Number(ex.toPrecision(4)) + ' exalted'
}

function supportedEvidence(price: PriceInfo) {
  if (!price.unit?.trim() ||
      (price.volume !== undefined && !(Number.isFinite(price.volume) && price.volume > 0)) ||
      (price.listings !== undefined && !(Number.isSafeInteger(price.listings) && price.listings > 0)) ||
      (price.matches !== undefined && !(Number.isSafeInteger(price.matches) && price.matches > 0))) return false
  return true
}

export function supportedQuote(price: PriceInfo, name = price.name) {
  const quote = supportedEvidence(price) && quoteRange(price)
  return quote && !sameCurrency(quote.unit, name) ? quote : null
}

/** The index's primary currency is always worth one of itself. Only use a
 * conversion supplied with that same verified price, never the player's ask. */
export function inspectionQuote(price: PriceInfo | undefined, league: string, now: number, name = price?.name) {
  if (!price || !supportedEvidence(price)) return null
  const quote = currentQuote(price, league, now)
  if (!quote || !sameCurrency(quote.unit, name)) return quote
  if (quote.low !== 1 || variantRange(price) || sameCurrency('exalted', name)) return null
  const ex = price.equivalents?.filter(r => sameCurrency(r.unit, 'exalted'))
  if (ex?.length !== 1 || ex[0].low !== ex[0].high || !(ex[0].low > 0)) return null
  const total = ex[0].low * quote.count
  if (!Number.isFinite(total)) return null
  return { ...quote, unit: 'exalted', low: ex[0].low, high: ex[0].high, totalLow: total, totalHigh: total }
}

export function variantRange(price: PriceInfo) {
  return (price.matches ?? 1) > 1 || (price.high !== undefined && price.low !== price.high)
}
