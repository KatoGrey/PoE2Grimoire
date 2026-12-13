// Pure Path of Exile 2 equipment build-verdict, delta, and crafting-hint engine.
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import {
  GEAR_SLOT_LABELS,
  type GearSlotKey,
  type ItemVerdict,
  type ParsedEquipment,
  type Poe2BuildSheet,
  type Poe2GearItem,
  type PriorityStat,
  type VerdictKind
} from '@shared/poe2-types'
import type { Character } from '@shared/types'
import { verdictForSlot, type GearComparisonData, type GearPriority, type GearVerdict } from '@shared/gear-comparison'
import { completeMeasures, measureGear, gearChanges, skillLevels, type GearMeasures } from '@shared/gear-measures'

export interface ItemVerdictOptions {
  equipped?: Partial<Record<GearSlotKey, ParsedEquipment>>
  character?: Character
  goals?: (slot: GearSlotKey) => PriorityStat[]
  /** Refreshing a recorded copy may change the best slot, but never its goals. */
  recorded?: ItemVerdict
}

const ELE_RES_CAP = 75

const STOPWORDS = new Set([
  'to',
  'of',
  'all',
  'the',
  'with',
  'and',
  'or',
  'for',
  'in',
  'on',
  'by',
  'a',
  'an',
  'from',
  'your',
  'you',
  'base',
  'local',
  'explicit',
  'implicit',
  'pseudo',
  'stat',
  'increased',
  'reduced',
  'more',
  'less',
  'maximum',
  'additional',
  'added',
  'adds',
  'gain',
  'grants',
  'per',
  'chance',
  'rating',
  'rate'
])

/* ------------------------------------------------------------------ */
/* Mod Extraction & Priority Stat Matching                             */
/* ------------------------------------------------------------------ */

function normalizeName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase()
}

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function sumRegexValues(lines: string[], pattern: RegExp): { matched: boolean; total: number } {
  let matched = false
  let total = 0
  for (const line of lines) {
    const m = pattern.exec(line)
    if (!m) continue
    matched = true
    const num = Number.parseFloat(m[1])
    if (Number.isFinite(num)) total += num
  }
  return { matched, total }
}

function sumRangeDamageAverages(lines: string[], pattern: RegExp): { matched: boolean; total: number } {
  let matched = false
  let total = 0
  for (const line of lines) {
    const m = pattern.exec(line)
    if (!m) continue
    matched = true
    const low = Number.parseFloat(m[1])
    const high = Number.parseFloat(m[2])
    if (Number.isFinite(low) && Number.isFinite(high)) {
      total += (low + high) / 2
    }
  }
  return { matched, total }
}

function matchTemplatePriority(label: string, allMods: string[], exact = false): { matched: boolean; total?: number } {
  // Build labels may contain the guide's minimum instead of a placeholder.
  const trimmed = normalizeName(label)
    .replace(/^[+-]?\d+(?:\.\d+)?/, '#')
    .replace(/^adds \d+(?:\.\d+)? to \d+(?:\.\d+)?/, 'adds # to #')
  if (!trimmed) return { matched: false }
  if (!/[#{]/.test(trimmed)) return { matched: false }

  let escaped = escapeRegex(trimmed)
  escaped = escaped.replace(/\\\+#/g, '([+-]?\\d+(?:\\.\\d+)?)')
  escaped = escaped.replace(/-#/g, '(-\\d+(?:\\.\\d+)?)')
  escaped = escaped.replace(/#/g, '([+-]?\\d+(?:\\.\\d+)?)')
  escaped = escaped.replace(/\\\{0\\\}/g, '([+-]?\\d+(?:\\.\\d+)?)')

  try {
    const re = new RegExp(exact ? '^' + escaped + '$' : escaped, 'i')
    if (/^adds # to # /.test(trimmed)) return sumRangeDamageAverages(allMods.map(normalizeName), re)
    let matched = false
    let total = 0
    let sawNum = false
    for (const mod of allMods) {
      const m = re.exec(normalizeName(mod))
      if (!m) continue
      matched = true
      if (m[1] !== undefined) {
        const n = Number.parseFloat(m[1])
        if (Number.isFinite(n)) {
          total += n
          sawNum = true
        }
      }
    }
    return sawNum ? { matched, total } : { matched }
  } catch {
    return { matched: false }
  }
}

function matchKeywordFallback(priority: PriorityStat, allMods: string[]): { matched: boolean; total?: number } {
  const cleanedLabel = priority.label
    .replace(/[+#%{}0-9.-]+/g, ' ')
    .trim()
    .toLowerCase()
  const tokens = cleanedLabel
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
  if (tokens.length === 0) return { matched: false }

  const wantsReduced = /\breduced\b/i.test(priority.label)
  const wantsIncreased = /\bincreased\b/i.test(priority.label)

  let matched = false
  let total = 0
  let sawNum = false

  for (const mod of allMods) {
    const modLower = mod.toLowerCase()
    if (wantsIncreased && /\breduced\b/i.test(modLower) && !/\bincreased\b/i.test(modLower)) {
      continue
    }
    if (wantsReduced && /\bincreased\b/i.test(modLower) && !/\breduced\b/i.test(modLower)) {
      continue
    }
    if (tokens.every((t) => modLower.includes(t))) {
      matched = true
      const numMatch = /([+-]?\d+(?:\.\d+)?)/.exec(mod)
      if (numMatch) {
        const n = Number.parseFloat(numMatch[1])
        if (Number.isFinite(n)) {
          total += n
          sawNum = true
        }
      }
    }
  }

  return sawNum ? { matched, total } : { matched }
}

interface PriorityValue {
  met: boolean
  value?: number
}

// A scoped roll has to match the complete condition or skill type. Aggregates
// intentionally represent only unconditional bonuses, not the scoped value.
const scopedStat = /\b(?:while|when|per(?! second\b)|if|during|against|recently|on kill|on hit|(?:to|with|for) (?:attacks?|spells?))\b/i

/** The supplied list may model a replacement rune. Don't reuse stale parsed totals. */
export function matchesPriorityStat(priority: PriorityStat, item: ParsedEquipment, allMods: string[], strict = false): boolean {
  const values = strict ? completeMeasures(item, allMods) : measureGear(item, allMods)
  return measurePriority(priority, item, values, strict).met
}

/** User targets are independent of build scores, including on alternative slots. */
export function checkGoals(
  goals: PriorityStat[], item: ParsedEquipment
): import('@shared/field-read').GoalCheck[] {
  if (!goals.length) return []
  const values = completeMeasures(item)
  return goals.map(goal => {
    let value: number | undefined
    if (!item.unidentified) {
      if (/\bdps$/i.test(goal.label)) {
        const key = /physical/i.test(goal.label) ? 'physical' : /elemental/i.test(goal.label) ? 'elemental'
          : /chaos/i.test(goal.label) ? 'chaos' : 'total'
        value = values.properties[key]
      } else {
        const resistance = /^(fire|cold|lightning|chaos) resistance$/i.exec(goal.label)
        const attribute = /^(str|dex|int)(?:ength|terity|elligence)$/i.exec(goal.label)
        if (resistance) value = values.res[resistance[1].toLowerCase() as keyof typeof values.res]
        else if (attribute) value = values.attr[attribute[1].toLowerCase() as keyof typeof values.attr]
        else value = measurePriority(goal, item, values, true).value
      }
    }
    const met = value !== undefined && value >= (goal.min ?? 1)
    const percent = /resistance|speed|spell damage|block chance/i.test(goal.label)
    return { label: goal.label, min: goal.min ?? 1, met, value, unit: percent ? '%' : undefined }
  })
}

function measurePriority(
  priority: PriorityStat,
  item: ParsedEquipment,
  values: GearMeasures,
  strict = false
): PriorityValue {
  const combined = `${priority.label} ${priority.id} ${priority.statKey ?? ''}`.toLowerCase()
  const labelLower = priority.label.toLowerCase()
  const { attr, properties } = values
  const measured = (matched: boolean, value?: number): PriorityValue => ({
    met: matched && (priority.min === undefined || (value !== undefined && value >= priority.min)),
    value: matched ? value : undefined
  })
  const positive = (value?: number): PriorityValue => ({
    met: value !== undefined && value > 0 && value >= (priority.min ?? 0),
    value
  })
  // Maxroll's trade filter IDs describe the final property shown on the item.
  // A local increase to critical chance, for example, is not the weapon's crit.
  switch (priority.statKey ?? priority.id) {
    case 'filters.weapon_filters.crit': return positive(properties.critChance)
    case 'filters.weapon_filters.aps': return positive(properties.aps)
    case 'filters.weapon_filters.dps': return positive(properties.total)
    case 'filters.weapon_filters.pdps': return positive(properties.physical)
    case 'filters.weapon_filters.edps': return positive(properties.elemental)
    case 'filters.armour_filters.ev': return positive(properties.evasion)
    case 'filters.armour_filters.ar': return positive(properties.armour)
    case 'filters.armour_filters.es': return positive(properties.energyShield)
    case 'filters.armour_filters.block': return positive(properties.block)
  }
  if (scopedStat.test(labelLower)) {
    const exact = matchTemplatePriority(priority.label, values.mods, true)
    if (/^\+/.test(labelLower)) return positive(exact.total)
    return measured(exact.matched, exact.total)
  }
  const allMods = values.mods.filter(mod => !scopedStat.test(mod))

  // A tag like "Strength" or "Spirit" inside a skill label is not an attribute bonus.
  if (/level\s+of\s+(?:all\s+)?.*skills?|skill_gem_level/i.test(combined)) {
    return positive(skillLevels(values, labelLower))
  }
  if (/\bresistances?\b/i.test(labelLower) || /(?:base_|total_|all_)\w*resistance/.test(combined)) {
    const res = /\bmaximum\b|maximum_/.test(combined) ? values.maxRes : values.res
    const types = ['fire', 'cold', 'lightning', 'chaos'] as const
    const requested = types.filter(element => combined.replaceAll('_', ' ').split(/\W+/).includes(element))
    if (requested.length) return positive(Math.min(...requested.map(key => res[key] ?? 0)))
    const group = /elemental/.test(combined) ? types.slice(0, 3) : types
    const vals = group.map(key => res[key] ?? 0)
    if (/\ball\b|all_elemental_resistance/.test(combined)) return positive(Math.min(...vals))
    return positive(vals.reduce((a, b) => a + b, 0))
  }
  if (!/\brequirement|\bper\b|\bincreased\b/.test(combined)) {
    if (/\ball\s+attributes?\b|all_attributes/.test(combined)) {
      return positive(Math.min(attr.str ?? 0, attr.dex ?? 0, attr.int ?? 0))
    }
    const wanted = (['strength', 'dexterity', 'intelligence'] as const)
      .filter(attribute => combined.replaceAll('_', ' ').split(/\W+/).includes(attribute))
    if (wanted.length) return positive(Math.min(...wanted.map(key => attr[key.slice(0, 3) as keyof typeof attr] ?? 0)))
  }
  if (/\bspirit\b/.test(combined) && !/\breservation\b|%/.test(labelLower)) return positive(values.spirit)
  if (/\bmaximum\s+(?:life|mana)\b|maximum_(?:life|mana)/.test(combined) && !/\bper\b/.test(labelLower)) {
    const pool = /maximum[ _]life/.test(combined) ? 'life' : 'mana'
    if (!/increased|reduced|%/.test(labelLower)) return positive(values[pool])
    const pattern = new RegExp('^([+-]?\\d+(?:\\.\\d+)?)% increased maximum ' + pool + '$', 'i')
    const pct = sumRegexValues(allMods, pattern)
    return positive(pct.matched ? pct.total : undefined)
  }
  if (/\b[pe]?dps\b/.test(labelLower)) {
    if (/physical|pdps/.test(labelLower)) return positive(properties.physical)
    if (/elemental|edps/.test(labelLower)) return positive(properties.elemental)
    if (/chaos/.test(labelLower)) return positive(properties.chaos)
    return positive(properties.total)
  }
  if (/\bsockets?\b/.test(labelLower) && !/socketed/.test(labelLower)) return positive(item.sockets)
  if (/\btotal\b/.test(labelLower)) {
    if (/\benergy shield\b/.test(labelLower)) return positive(properties.energyShield)
    if (/\barmour\b/.test(labelLower)) return positive(properties.armour)
    if (/\bevasion\b/.test(labelLower)) return positive(properties.evasion)
  }
  if (/\benergy\s+shield\b|energy_shield/i.test(combined)) {
    if (/\brecharge\b/i.test(combined)) {
      const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+(?:faster|increased)\s+.*energy\s+shield\s+recharge/i)
      return measured(r.matched, r.total)
    }
    const esPctRe =
      /(\d+(?:\.\d+)?)%\s+increased\s+(?:(?:Armour|Evasion)(?:\s*,\s*|\s+and\s+))*(?:maximum\s+)?Energy\s+Shield\b/i
    if (/\bincreased\b|%\s*$/i.test(labelLower) || /_\+%$/i.test(priority.id)) {
      const r = sumRegexValues(allMods, esPctRe)
      return measured(r.matched, r.total)
    }
    const flat = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+maximum\s+Energy\s+Shield\b/i)
    if (flat.matched) return measured(true, flat.total)
    return measured(false)
  }

  // Flat and percentage rolls are distinct even when a build has a minimum.
  if (/\barmour\b/i.test(combined) && !/\bbreak\b/i.test(combined)) {
    const flat = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+Armour\b/i)
    const pct = sumRegexValues(
      allMods,
      /(\d+(?:\.\d+)?)%\s+increased\s+Armour(?:\s*(?:,|and)\s*(?:Evasion|Energy\s+Shield))*\b/i
    )
    if (/\bincreased\b|%/i.test(labelLower)) return measured(pct.matched, pct.total)
    return measured(flat.matched, flat.total)
  }
  if (/\bevasion\b/i.test(combined)) {
    const flat = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+Evasion\s+Rating\b/i)
    const pct = sumRegexValues(
      allMods,
      /(\d+(?:\.\d+)?)%\s+increased\s+(?:Armour(?:\s*,\s*|\s+and\s+))?Evasion(?:\s+Rating)?(?:\s+and\s+Energy\s+Shield)?\b/i
    )
    if (/\bincreased\b|%/i.test(labelLower)) return measured(pct.matched, pct.total)
    return measured(flat.matched, flat.total)
  }

  // Speeds
  if (/\bmovement\s+(?:speed|velocity)\b|movement_velocity/i.test(combined)) return positive(values.movement)
  if (/\bcast\s+speed\b|cast_speed/i.test(combined)) return positive(values.cast)
  if (/\battack\s+speed\b|attack_speed/i.test(combined)) return positive(values.attack)

  // Mana / Life regeneration
  if (/\bmana\s+regeneration\b|mana_regeneration/i.test(combined)) {
    const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+increased\s+Mana\s+Regeneration\s+Rate\b/i)
    return measured(r.matched, r.total)
  }
  if (/\blife\s+regeneration\b|life_regeneration/i.test(combined)) {
    const r = sumRegexValues(allMods, /Regenerate\s+(\d+(?:\.\d+)?)\s+Life\s+per\s+second\b/i)
    return measured(r.matched, r.total)
  }

  // Spell / Elemental / Physical / Chaos Damage & Crit
  if (/\bspell\s+damage\b|spell_damage/i.test(combined)) return positive(values.spell)
  if (/\b(lightning|fire|cold|physical|chaos|elemental)\s+damage\b/i.test(combined)) {
    const typeMatch = /\b(lightning|fire|cold|physical|chaos|elemental)\s+damage\b/i.exec(combined)
    const dmgType = typeMatch![1]
    if (/\bextra\b|\bgain\b/i.test(combined)) {
      const r = sumRegexValues(
        allMods,
        new RegExp(`Gain\\s+(\\d+(?:\\.\\d+)?)%\\s+of\\s+Damage\\s+as\\s+Extra\\s+${dmgType}\\s+Damage`, 'i')
      )
      return measured(r.matched, r.total)
    }
    if (/\badds\b|\bflat\b/i.test(combined)) {
      const r = sumRangeDamageAverages(
        allMods,
        new RegExp(`Adds\\s+(\\d+(?:\\.\\d+)?)\\s+to\\s+(\\d+(?:\\.\\d+)?)\\s+${dmgType}\\s+Damage`, 'i')
      )
      return measured(r.matched, r.total)
    }
    const r = sumRegexValues(
      allMods,
      new RegExp(`(\\d+(?:\\.\\d+)?)%\\s+increased\\s+${dmgType}\\s+Damage\\b`, 'i')
    )
    return measured(r.matched, r.total)
  }
  if (/\bcritical\s+(?:hit|strike)\s+chance\b|critical_strike_chance/i.test(combined)) {
    const flat = /%\s+to\s+critical\b/i.test(labelLower)
    const r = sumRegexValues(allMods, flat
      ? /^([+-]?\d+(?:\.\d+)?)%\s+to\s+Critical\s+(?:Hit|Strike)\s+Chance$/i
      : /^(\d+(?:\.\d+)?)%\s+increased\s+Critical\s+(?:Hit|Strike)\s+Chance$/i)
    return positive(r.matched ? r.total : undefined)
  }
  if (/\bcritical\s+(?:damage\s+bonus|strike\s+multiplier)\b/i.test(combined)) {
    const r = sumRegexValues(
      allMods,
      /([+-]?\d+(?:\.\d+)?)%\s+(?:to\s+|increased\s+)?Critical\s+(?:Damage\s+Bonus|Strike\s+Multiplier)/i
    )
    return measured(r.matched, r.total)
  }

  // Item Rarity
  if (/\brarity\b/i.test(combined)) {
    const r = sumRegexValues(
      allMods,
      /(\d+(?:\.\d+)?)%\s+increased\s+(?:Rarity\s+of\s+Items\s+found|Item\s+Rarity)/i
    )
    return measured(r.matched, r.total)
  }

  // Generic template & keyword fallbacks
  const templateRes = matchTemplatePriority(priority.label, allMods, strict)
  if (templateRes.matched) {
    return measured(true, templateRes.total)
  }

  // Screen reads must not infer an affix from a shared word such as "Life".
  if (strict) return { met: false }
  const keywordRes = matchKeywordFallback(priority, allMods)
  return measured(keywordRes.matched, keywordRes.total)
}

/* ------------------------------------------------------------------ */
/* Slot Evaluation & Scoring                                           */
/* ------------------------------------------------------------------ */

interface SlotScoreBreakdown {
  values: Map<PriorityStat, PriorityValue>
  example?: GearComparisonData['example']
  score: number
  isTargetUnique: boolean
  targetName?: string
  matchedRequired: PriorityStat[]
  missingRequired: PriorityStat[]
  matchedOptional: PriorityStat[]
}

function isTargetUniqueMatch(item: ParsedEquipment, buildSlot: Poe2GearItem | undefined): boolean {
  if (!buildSlot || buildSlot.rarity !== 'unique' || item.rarity !== 'unique') return false
  const target = normalizeName(buildSlot.name)
  const actual = normalizeName(item.name)
  return Boolean(target && actual && target === actual)
}

function computeRankWeights(stats: PriorityStat[]): number[] {
  const n = stats.length
  return stats.map((_, idx) => 1 + (n - 1 - idx) * 0.15)
}

function scoreItemForSlot(
  item: ParsedEquipment,
  buildSlot: Poe2GearItem | undefined,
  measures: GearMeasures
): SlotScoreBreakdown {
  const values = new Map<PriorityStat, PriorityValue>()
  const targetUnique = isTargetUniqueMatch(item, buildSlot)
  const targetName = buildSlot?.name?.trim() || buildSlot?.baseType?.trim() || undefined

  const required = buildSlot?.priority.required ?? []
  const optional = buildSlot?.priority.optional ?? []

  if (item.unidentified) {
    return {
      values,
      score: targetUnique ? 85 : 0,
      isTargetUnique: targetUnique,
      targetName,
      matchedRequired: [],
      missingRequired: [...required],
      matchedOptional: []
    }
  }

  const matchedRequired: PriorityStat[] = []
  const missingRequired: PriorityStat[] = []
  for (const stat of required) {
    const value = measurePriority(stat, item, measures)
    values.set(stat, value)
    if (value.met) matchedRequired.push(stat)
    else missingRequired.push(stat)
  }

  const matchedOptional: PriorityStat[] = []
  for (const stat of optional) {
    const value = measurePriority(stat, item, measures)
    values.set(stat, value)
    if (value.met) matchedOptional.push(stat)
  }

  if (targetUnique) {
    const bonus = Math.min(5, matchedOptional.length * 2 + (item.sockets > 0 ? 2 : 0))
    return {
      values,
      score: Math.min(100, 95 + bonus),
      isTargetUnique: true,
      targetName,
      matchedRequired,
      missingRequired,
      matchedOptional
    }
  }

  const baseTypeMatches =
    Boolean(buildSlot?.baseType) &&
    normalizeName(item.baseType) === normalizeName(buildSlot!.baseType!)
  const baseBonus = baseTypeMatches ? 5 : 0

  let rawScore = 0
  let example: GearComparisonData['example']
  if (required.length > 0 && optional.length > 0) {
    const reqWeights = computeRankWeights(required)
    const reqTotal = reqWeights.reduce((a, b) => a + b, 0)
    const reqHit = required.reduce(
      (sum, stat, i) => (matchedRequired.includes(stat) ? sum + reqWeights[i] : sum),
      0
    )

    const optWeights = computeRankWeights(optional)
    const optTotal = optWeights.reduce((a, b) => a + b, 0)
    const optHit = optional.reduce(
      (sum, stat, i) => (matchedOptional.includes(stat) ? sum + optWeights[i] : sum),
      0
    )

    rawScore = (reqHit / reqTotal) * 70 + (optHit / optTotal) * 25 + baseBonus
  } else if (required.length > 0) {
    const reqWeights = computeRankWeights(required)
    const reqTotal = reqWeights.reduce((a, b) => a + b, 0)
    const reqHit = required.reduce(
      (sum, stat, i) => (matchedRequired.includes(stat) ? sum + reqWeights[i] : sum),
      0
    )
    rawScore = (reqHit / reqTotal) * 90 + (baseTypeMatches ? 10 : 0)
  } else if (optional.length > 0) {
    const optWeights = computeRankWeights(optional)
    const optTotal = optWeights.reduce((a, b) => a + b, 0)
    const optHit = optional.reduce(
      (sum, stat, i) => (matchedOptional.includes(stat) ? sum + optWeights[i] : sum),
      0
    )
    rawScore = (optHit / optTotal) * 90 + (baseTypeMatches ? 10 : 0)
  } else if (buildSlot?.explicits.length && buildSlot.rarity !== 'unique') {
    // An example does not tell us which of its mods the guide considers essential.
    const matched = buildSlot.explicits.filter(label =>
      measurePriority({ id: label, label, required: false, rank: 1 }, item, measures).met
    )
    example = { matched: matched.length, total: buildSlot.explicits.length }
  }

  return {
    values,
    example,
    score: Math.round(Math.max(0, Math.min(100, rawScore))),
    isTargetUnique: false,
    targetName,
    matchedRequired,
    missingRequired,
    matchedOptional
  }
}

/* ------------------------------------------------------------------ */
/* Deltas, Warnings & Crafting Hint                                    */
/* ------------------------------------------------------------------ */

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function computeDeltas(
  item: ParsedEquipment,
  equipped: ParsedEquipment | undefined,
  current: GearMeasures,
  old?: GearMeasures
): ItemVerdict['deltas'] | undefined {
  if (!equipped || !old || equipped.unidentified || item.unidentified) return undefined

  const { res: itemRes, attr: itemAttr } = current
  const { res: eqRes, attr: eqAttr } = old
  const deltas: NonNullable<ItemVerdict['deltas']> = {}

  if (itemRes.fire !== undefined || eqRes.fire !== undefined) {
    deltas.fireRes = (itemRes.fire ?? 0) - (eqRes.fire ?? 0)
  }
  if (itemRes.cold !== undefined || eqRes.cold !== undefined) {
    deltas.coldRes = (itemRes.cold ?? 0) - (eqRes.cold ?? 0)
  }
  if (itemRes.lightning !== undefined || eqRes.lightning !== undefined) {
    deltas.lightningRes = (itemRes.lightning ?? 0) - (eqRes.lightning ?? 0)
  }
  if (itemRes.chaos !== undefined || eqRes.chaos !== undefined) {
    deltas.chaosRes = (itemRes.chaos ?? 0) - (eqRes.chaos ?? 0)
  }

  if (itemAttr.str !== undefined || eqAttr.str !== undefined) {
    deltas.str = (itemAttr.str ?? 0) - (eqAttr.str ?? 0)
  }
  if (itemAttr.dex !== undefined || eqAttr.dex !== undefined) {
    deltas.dex = (itemAttr.dex ?? 0) - (eqAttr.dex ?? 0)
  }
  if (itemAttr.int !== undefined || eqAttr.int !== undefined) {
    deltas.int = (itemAttr.int ?? 0) - (eqAttr.int ?? 0)
  }

  const from = old.properties, to = current.properties
  if (to.total !== undefined && from.total && from.total > 0) {
    deltas.dpsDeltaPct = round1(((to.total - from.total) / from.total) * 100)
  }

  if (to.energyShield !== undefined && from.energyShield !== undefined) {
    deltas.esDelta = to.energyShield - from.energyShield
  }
  if (to.armour !== undefined && from.armour !== undefined) {
    deltas.armourDelta = to.armour - from.armour
  }
  if (to.evasion !== undefined && from.evasion !== undefined) {
    deltas.evasionDelta = to.evasion - from.evasion
  }

  return Object.keys(deltas).length > 0 ? deltas : undefined
}

function cleanStatName(label: string): string {
  const cleaned = label
    .replace(/^[+-]?#?%?\s*(?:to\s+|increased\s+|added\s+)?/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || label.trim()
}

function classifyAffixSide(stat: PriorityStat): 'prefix' | 'suffix' | 'either' {
  const text = `${stat.label} ${stat.id}`.toLowerCase()
  if (
    /\b(resistance|strength|dexterity|intelligence|all\s+attributes|cast\s+speed|attack\s+speed|critical|regeneration|stun\s+threshold|accuracy)\b/i.test(
      text
    )
  ) {
    return 'suffix'
  }
  if (
    /\b(maximum\s+life|maximum\s+mana|energy\s+shield|armour|evasion|spell\s+damage|lightning\s+damage|fire\s+damage|cold\s+damage|physical\s+damage|chaos\s+damage|elemental\s+damage|movement\s+speed|level\s+of\s+all|spirit)\b/i.test(
      text
    )
  ) {
    return 'prefix'
  }
  return 'either'
}

function buildCraftingHint(
  item: ParsedEquipment,
  missingRequired: PriorityStat[],
  unmatchedOptional: PriorityStat[]
): string | undefined {
  if (item.corrupted || item.mirrored || item.unidentified || !item.advancedAffixes) {
    return undefined
  }
  const { prefixes, suffixes, openPrefixes, openSuffixes } = item.advancedAffixes
  if (openPrefixes <= 0 && openSuffixes <= 0) return undefined

  const counts = `${prefixes.length}P/${suffixes.length}S`
  const openParts: string[] = []
  if (openPrefixes > 0) {
    openParts.push(`${openPrefixes} open Prefix${openPrefixes > 1 ? 'es' : ''}`)
  }
  if (openSuffixes > 0) {
    openParts.push(`${openSuffixes} open Suffix${openSuffixes > 1 ? 'es' : ''}`)
  }

  const wanted = [...missingRequired, ...unmatchedOptional]
  const suggestions: string[] = []
  for (const stat of wanted) {
    const side = classifyAffixSide(stat)
    const fits =
      side === 'either' ||
      (side === 'prefix' && openPrefixes > 0) ||
      (side === 'suffix' && openSuffixes > 0)
    if (!fits) continue
    const name = cleanStatName(stat.label)
    if (name && !suggestions.includes(name)) {
      suggestions.push(name)
      if (suggestions.length >= 2) break
    }
  }

  const lookFor = suggestions.length > 0 ? ` (look for ${suggestions.join(' or ')})` : ''
  const action =
    item.rarity === 'magic' ? 'consider Regal Orb → Exalt' : 'safe to Exalt'

  return `${counts} — ${openParts.join(' & ')}${lookFor}; ${action}`
}

type Equipped = NonNullable<ItemVerdictOptions['equipped']>

function weaponSet(slot: string): 1 | 2 | undefined {
  if (slot === 'Weapon' || slot === 'Offhand') return 1
  if (slot === 'Weapon2' || slot === 'Offhand2') return 2
  return undefined
}

interface HandConflict {
  warning: string
  blocked: boolean
}

function handConflict(item: ParsedEquipment, slot: GearSlotKey | undefined, equipped: Equipped): HandConflict | undefined {
  const set = slot && weaponSet(slot)
  if (!set) return
  const mainSlot = set === 1 ? 'Weapon' : 'Weapon2'
  const offSlot = set === 1 ? 'Offhand' : 'Offhand2'
  const main = slot === mainSlot ? item : equipped[mainSlot]
  const off = slot === offSlot ? item : equipped[offSlot]
  if (!main || !off) return
  if (/^sceptres?$/i.test(main.itemClass) && /^sceptres?$/i.test(off.itemClass))
    return { blocked: true, warning: 'Cannot equip two sceptres in the same weapon set.' }
  const claw = /^claws?$/i
  if (claw.test(main.itemClass) !== claw.test(off.itemClass))
    return { blocked: true, warning: 'A claw can only be paired with another claw.' }
  if (/^(?:wands?|spears?|flails?)$/i.test(main.itemClass) &&
      off.slotCandidates.includes('Weapon') && !/^sceptres?$/i.test(off.itemClass))
    return { blocked: true, warning: main.itemClass + ' cannot be dual wielded.' }
  const bow = /^bows?$/i.test(main.itemClass)
  const quiver = /^quivers?$/i.test(off.itemClass)
  const twoHanded = /^(?:two[- ]hand|staff|staves|quartersta|warsta|crossbow|talisman)/i.test(main.itemClass)
  if (!twoHanded && bow === quiver) return
  const other = slot === mainSlot ? off : main
  const name = other.name || other.baseType
  if (bow || quiver) return { blocked: true, warning: 'Cannot pair with ' + name + '. A quiver pairs with a bow.' }
  // The player's active passives are unknown. A guide alone cannot confirm this exception.
  if (/^two[- ]hand(?:ed)? (?:maces?|axes?|swords?)$/i.test(main.itemClass)) {
    return { blocked: false, warning: 'Pairing with ' + name + ' requires Giant’s Blood. Check attribute requirements.' }
  }
  return { blocked: true, warning: 'Cannot pair with ' + name + '. This weapon uses both hands.' }
}

function gearTotals(equipped: Equipped, set: 1 | 2) {
  const attributes = { str: 0, dex: 0, int: 0 }
  const resistances = { fire: 0, cold: 0, lightning: 0, chaos: 0 }
  const maxRes = { ...resistances }
  for (const [slot, item] of Object.entries(equipped)) {
    if (!item || (weaponSet(slot) ?? set) !== set) continue
    const values = measureGear(item)
    for (const key of ['str', 'dex', 'int'] as const) attributes[key] += values.attr[key] ?? 0
    for (const key of ['fire', 'cold', 'lightning', 'chaos'] as const) {
      resistances[key] += values.res[key] ?? 0
      maxRes[key] += values.maxRes[key] ?? 0
    }
  }
  return { attributes, resistances, maxRes }
}

function evaluateWarningsAndEquip(
  item: ParsedEquipment,
  slot: GearSlotKey | undefined,
  equipped: Equipped,
  character: Character | undefined,
  current: GearMeasures,
  old: GearMeasures | undefined,
  conflict: HandConflict | undefined
): { warnings: string[]; canEquip: boolean } {
  const warnings: string[] = []
  let canEquip = true
  if (item.unidentified) {
    canEquip = false
    warnings.push('Unidentified item. Identify it to compare its modifiers.')
  }
  if (item.corrupted) warnings.push('Corrupted — crafting options are limited.')
  if (item.mirrored) warnings.push('Mirrored — cannot be modified.')
  if (conflict) {
    warnings.push(conflict.warning)
    if (conflict.blocked) canEquip = false
  }
  if (!character || item.unidentified) return { warnings, canEquip }

  const { level } = item.requirements
  if (level && character.level > 0 && level > character.level) {
    if (character.level === 1 && !character.className && !character.name)
      warnings.push('Requires level ' + level + '. Set your character level to check.')
    else {
      canEquip = false
      warnings.push('Requires Level ' + level + ' (character is Level ' + character.level + ').')
    }
  }
  if (!slot || conflict || equipped[slot]?.unidentified) return { warnings, canEquip }

  // The app stores set I, and recomputes from saved items on Equip. These are usually
  // gear subtotals, so only use independent character values as a requirement check.
  const saved = gearTotals(equipped, 1)
  const attrs = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' }
  const target = weaponSet(slot)
  const sets: (1 | 2)[] = target ? [target] : equipped.Weapon2 || equipped.Offhand2 ? [1, 2] : [1]
  for (const set of sets) {
    const base = set === 1 ? saved : gearTotals(equipped, 2)
    // The manually entered sheet is for Set I. It is a snapshot and can be
    // stale, so warn on a risky swap without blocking a correction to My Gear.
    const entered = set === 1 ? character.playerStats : undefined
    const prefix = sets.length > 1 || set === 2 ? 'Set ' + (set === 1 ? 'I' : 'II') + ' · ' : ''
    for (const key of ['str', 'dex', 'int'] as const) {
      const attrKnown = character.attributes[key] !== 0 && character.attributes[key] !== saved.attributes[key]
      const manual = entered?.[key]
      const before = manual ?? (base.attributes[key] + (attrKnown ? character.attributes[key] - saved.attributes[key] : 0))
      const available = before - (old?.attr[key] ?? 0)
      const after = available + (current.attr[key] ?? 0)
      const req = item.requirements[key]
      if (req && req > available) {
        const need = 'Requires ' + req + ' ' + attrs[key]
        if (manual !== undefined) {
          warnings.push(prefix + 'My Exile · ' + need + ' (estimated ' + available + ' before equipping). Check your current totals.')
        } else if (attrKnown) {
          canEquip = false
          warnings.push(prefix + need + ' (have ' + available + ' before equipping).')
        } else {
          warnings.push(prefix + need + '. Check your character total before swapping.')
        }
      }
      if (after >= before) continue
      for (const [name, other] of Object.entries(equipped)) {
        if (!other || name === slot || (weaponSet(name) ?? set) !== set) continue
        const needed = other.requirements[key]
        if (!needed || after >= needed || before < needed) continue
        warnings.push(prefix + (manual !== undefined ? 'My Exile · Swapping drops ' : attrKnown ? 'Swapping drops ' : 'Saved gear drops ') +
          attrs[key] + ' to ' + after + ' (' + (other.name || name) + ' needs ' + needed + ').')
      }
    }
    for (const key of ['fire', 'cold', 'lightning', 'chaos'] as const) {
      const manual = old ? entered?.[key] : undefined
      if (manual === undefined && (character.resistances[key] === 0 || character.resistances[key] === saved.resistances[key])) continue
      const before = manual ?? (character.resistances[key] - saved.resistances[key] + base.resistances[key])
      const after = before - (old?.res[key] ?? 0) + (current.res[key] ?? 0)
      const cap = Math.min(90, ELE_RES_CAP + base.maxRes[key] - (old?.maxRes[key] ?? 0) + (current.maxRes[key] ?? 0))
      if (after >= before || after >= cap || (key === 'chaos' && before < cap && (before < 0 || after >= 0))) continue
      const label = key.charAt(0).toUpperCase() + key.slice(1) + ' Resistance'
      warnings.push(prefix + (manual !== undefined ? 'My Exile · ' : '') + label + ' would drop to ' + after + '% (below estimated ' + cap + '% cap).')
    }
  }
  return { warnings: [...new Set(warnings)], canEquip }
}

/* ------------------------------------------------------------------ */
/* Verdict Classification & Public API                                 */
/* ------------------------------------------------------------------ */

const NON_WEAPON_OFFHAND_RE = /\b(shield|shields|buckler|bucklers|targe|targes|focus|foci|quiver|quivers)\b/i
const NON_WEAPON_OFFHAND_MOD_RE = /\b(chance\s+to\s+block|block\s+chance|with\s+bow\s+skills)\b/i

function isNonWeaponOffhandTarget(buildSlot: Poe2GearItem | undefined): boolean {
  if (!buildSlot) return false
  const identity = `${buildSlot.baseType ?? ''} ${buildSlot.name ?? ''} ${buildSlot.icon ?? ''}`
  if (NON_WEAPON_OFFHAND_RE.test(identity)) return true
  const mods = [
    ...buildSlot.implicits,
    ...buildSlot.explicits,
    ...buildSlot.priority.required.map((p) => p.label),
    ...buildSlot.priority.optional.map((p) => p.label)
  ].join(' ')
  return NON_WEAPON_OFFHAND_MOD_RE.test(mods)
}

function assignVerdict(params: {
  item: ParsedEquipment
  breakdown: SlotScoreBreakdown
  equipped?: ParsedEquipment
  equippedBreakdown?: SlotScoreBreakdown
  requiredCount: number
  optionalCount: number
  hasOpenAffix: boolean
  improved: boolean
  deltas?: ItemVerdict['deltas']
}): VerdictKind {
  const {
    item,
    breakdown,
    equipped,
    equippedBreakdown,
    requiredCount,
    optionalCount,
    hasOpenAffix,
    deltas
  } = params

  if (item.unidentified) {
    return breakdown.isTargetUnique ? 'upgrade' : 'sidegrade'
  }

  if (breakdown.isTargetUnique) {
    const alreadyWearingSame =
      equipped !== undefined &&
      equipped.rarity === 'unique' &&
      normalizeName(equipped.name) === normalizeName(item.name)
    if (!alreadyWearingSame) return 'upgrade'
    const scoreDiff = breakdown.score - (equippedBreakdown?.score ?? 0)
    if (
      scoreDiff >= 5 ||
      (deltas?.dpsDeltaPct ?? 0) >= 10 ||
      (deltas?.esDelta ?? 0) >= 30 ||
      (deltas?.armourDelta ?? 0) >= 80 ||
      (deltas?.evasionDelta ?? 0) >= 80
    ) {
      return 'upgrade'
    }
    return 'sidegrade'
  }

  const allRequiredMatched = requiredCount > 0 && breakdown.missingRequired.length === 0
  const strongMatch = allRequiredMatched || breakdown.score >= 65
  const hasEquipped = equipped !== undefined && equippedBreakdown !== undefined
  const scoreDiff = hasEquipped ? breakdown.score - equippedBreakdown.score : breakdown.score

  const meaningfullyBetter =
    !hasEquipped ||
    scoreDiff >= 5 ||
    (breakdown.score >= equippedBreakdown.score &&
      (params.improved ||
        (deltas?.dpsDeltaPct ?? 0) >= 10 ||
        (deltas?.esDelta ?? 0) >= 30 ||
        (deltas?.armourDelta ?? 0) >= 80 ||
        (deltas?.evasionDelta ?? 0) >= 80)) ||
    (allRequiredMatched && equippedBreakdown.missingRequired.length > 0 && scoreDiff >= 0)

  if (strongMatch && meaningfullyBetter) {
    return 'upgrade'
  }

  const promisingForCraft =
    hasOpenAffix &&
    (breakdown.matchedRequired.length >= 1 || breakdown.matchedOptional.length >= 2) &&
    (breakdown.missingRequired.length > 0 ||
      breakdown.matchedOptional.length < optionalCount ||
      !strongMatch)

  if (promisingForCraft) {
    return 'craft'
  }

  // Weak match or misses all required mods without crafting room -> sell
  if (requiredCount > 0 && breakdown.matchedRequired.length === 0) {
    return 'sell'
  }

  if (hasEquipped) {
    if (breakdown.score >= equippedBreakdown.score - 15 && breakdown.score >= 35) {
      return 'sidegrade'
    }
    return 'sell'
  }

  // Empty slot without strong match or crafting room
  if (breakdown.score >= 40) {
    return 'sidegrade'
  }

  return 'sell'
}

function comparePriority(
  priority: PriorityStat,
  current: SlotScoreBreakdown,
  old: SlotScoreBreakdown | undefined
): GearPriority {
  const next = current.values.get(priority)
  const previous = old?.values.get(priority)
  return {
    label: priority.label,
    required: priority.required,
    min: priority.min,
    met: next?.met ?? false,
    wasMet: previous?.met,
    after: next?.value,
    before: previous?.value
  }
}

/** Only use positive, measured, comparable rolls to break a tie in build coverage. */
function improvedRolls(priorities: GearPriority[]): boolean {
  let improved = false
  for (const stat of priorities) {
    if (stat.wasMet && !stat.met) return false
    if (stat.before === undefined || stat.after === undefined || !stat.met || !stat.wasMet) continue
    if (stat.after < stat.before) return false
    if (stat.before > 0 && stat.after * 10 >= stat.before * 11 && !/\b(?:reduced|less)\b/i.test(stat.label)) improved = true
  }
  return improved
}

/** Compare rolls only within matching priorities. Different units never get summed. */
function weakerSavedRolls(a: GearPriority[], b: GearPriority[]) {
  if (a.length !== b.length) return false
  let weaker = false
  for (const [index, left] of a.entries()) {
    const right = b[index]
    if (left.label !== right.label || left.min !== right.min || left.required !== right.required) return false
    if (left.before === undefined || right.before === undefined || /\b(?:reduced|less)\b/i.test(left.label)) continue
    if (left.before > right.before) return false
    if (left.before < right.before) weaker = true
  }
  return weaker
}

function chooseBest(results: GearVerdict[], equipped: Equipped): GearVerdict {
  const order = (value: GearVerdict) => [
    Number(!handConflict(value.item, value.slot, equipped)),
    Number(value.canEquip),
    Number(value.verdict === 'upgrade'),
    Number(Boolean(value.isTargetUnique)),
    Number(value.comparison.scored),
    Number(value.verdict !== 'sell'),
    // Only compare deltas between measured baselines. An unknown slot has no score.
    Number(value.comparison.equippedScore !== undefined),
    value.comparison.equippedScore === undefined ? 0 : value.score - value.comparison.equippedScore,
    Number(value.comparison.basis === 'example'),
    Number(Boolean(value.comparison.equippedName)),
    value.score
  ]
  return results.reduce((best, next) => {
    const bestOrder = order(best)
    for (const [index, rank] of order(next).entries()) {
      if (rank !== bestOrder[index]) return rank > bestOrder[index] ? next : best
    }
    return weakerSavedRolls(next.comparison.priorities, best.comparison.priorities) ? next : best
  })
}

export function eligibleSlots(item: ParsedEquipment, gear: Poe2GearItem[] = []) {
  const weapon = item.slotCandidates.includes('Weapon') || item.slotCandidates.includes('Weapon2')
  return [...new Set(item.slotCandidates)].filter(slot => {
    if (!weapon || (slot !== 'Offhand' && slot !== 'Offhand2')) return true
    // Older recorded checks can contain the pre-correction slot candidates.
    if (/^(?:spears?|flails?|wands?)$/i.test(item.itemClass)) return false
    return !isNonWeaponOffhandTarget(gear.find(g => g.slot === slot))
  })
}

export function evaluateItemVerdict(
  item: ParsedEquipment,
  sheet?: Poe2BuildSheet,
  opts?: ItemVerdictOptions
): GearVerdict {
  const equipped = { ...opts?.character?.equipped, ...opts?.equipped }
  const slots = eligibleSlots(item, sheet?.gear)
  const current = measureGear(item)
  if (!slots.length) return evaluateSlot(item, current, sheet, undefined, equipped, opts?.character)
  const results = slots.map(slot => evaluateSlot(item, current, sheet, slot, equipped, opts?.character))
  for (const result of results) {
    if (opts?.recorded) {
      const previous = verdictForSlot(opts.recorded, result.slot)
      if (previous.slot === result.slot && previous.comparison?.goals) {
        result.comparison.goals = previous.comparison.goals
      }
      continue
    }
    const goals = result.slot && opts?.goals?.(result.slot)
    if (goals?.length) result.comparison.goals = checkGoals(goals, item)
  }
  const best = chooseBest(results, equipped)
  if (results.length > 1) {
    best.alternatives = results.filter(v => v !== best).map(({ item: _item, ...option }) => option)
  }
  return best
}

/** A physical attack plan can lose its desired damage even if the added elemental
 * damage increases total DPS. Spell-only goals don't use weapon DPS as a tie-break. */
function attackFit(
  priorities: GearPriority[],
  weapon: GearMeasures['properties'],
  old?: GearMeasures['properties']
) {
  if (!old) return
  const goals = priorities.map(p => p.label).filter(label => !/\b(?:spells?|minions?)\b/i.test(label))
  if (!goals.some(label => /\b(?:[pe]?dps|attack speed|physical damage|attack damage|damage with attacks)\b/i.test(label))) return
  const goal = goals.find(label => /\b[pe]?dps\b/i.test(label)) ??
    goals.find(label => /\b(?:physical|elemental|chaos) damage\b/i.test(label)) ?? ''
  const key = /physical|pdps/i.test(goal) ? 'physical'
    : /elemental|edps/i.test(goal) ? 'elemental'
    : /chaos/i.test(goal) ? 'chaos' : 'total'
  if (!old[key] || weapon[key] === undefined) return
  const pct = round1(100 * (weapon[key] - old[key]) / old[key])
  return { key, pct }
}

function evaluateSlot(
  item: ParsedEquipment,
  current: GearMeasures,
  sheet: Poe2BuildSheet | undefined,
  slot: GearSlotKey | undefined,
  allEquipped: Equipped,
  character?: Character
): GearVerdict {
  const buildSlot = sheet?.gear.find(gear => gear.slot === slot)
  const equipped = slot && allEquipped[slot]
  const old = equipped && measureGear(equipped)
  const breakdown = scoreItemForSlot(item, buildSlot, current)
  const equippedBreakdown = equipped && old && !equipped.unidentified ? scoreItemForSlot(equipped, buildSlot, old) : undefined
  if (!slot && item.rarity === 'unique' &&
      sheet?.jewels.some(j => j.rarity === 'unique' && normalizeName(j.name) === normalizeName(item.name))) {
    breakdown.isTargetUnique = true
    breakdown.targetName = item.name
    breakdown.score = 95
  }
  const slotLabel = slot ? GEAR_SLOT_LABELS[slot] : undefined
  const required = buildSlot?.priority.required ?? []
  const optional = buildSlot?.priority.optional ?? []
  const unmatchedOptional = optional.filter(s => !breakdown.matchedOptional.includes(s))
  const basis = breakdown.isTargetUnique || buildSlot?.rarity === 'unique' ? 'unique'
    : required.length || optional.length ? 'priorities'
    : buildSlot?.explicits.length ? 'example' : undefined
  const comparison: GearComparisonData = {
    basis,
    example: breakdown.example,
    scored: (basis === 'priorities' || basis === 'unique') && !item.unidentified,
    rows: gearChanges(item, current, equipped, old),
    priorities: [...required, ...optional].map(p => comparePriority(p, breakdown, equippedBreakdown))
  }
  if (equipped) comparison.equippedName = equipped.name || equipped.baseType
  if (comparison.scored && equippedBreakdown) comparison.equippedScore = equippedBreakdown.score
  const deltas = computeDeltas(item, equipped, current, old)
  const craftingHint = buildCraftingHint(item, breakdown.missingRequired, unmatchedOptional)
  const conflict = handConflict(item, slot, allEquipped)
  const { warnings, canEquip } = evaluateWarningsAndEquip(item, slot, allEquipped, character, current, old, conflict)
  const attack = attackFit(comparison.priorities, current.properties, old?.properties)
  if (attack && attack.pct < 0 && (deltas?.dpsDeltaPct ?? 0) >= 0) {
    warnings.push('The build prioritizes ' + attack.key + ' DPS, down ' + Math.abs(attack.pct) + '%.')
  }
  const lostRequired = comparison.priorities.some(p => p.required && p.wasMet && !p.met)
  let verdict: VerdictKind = 'sidegrade'
  if (comparison.scored && !equipped?.unidentified && !conflict) {
    verdict = assignVerdict({
      item,
      breakdown,
      equipped,
      equippedBreakdown,
      requiredCount: required.length,
      optionalCount: optional.length,
      hasOpenAffix: Boolean(craftingHint),
      deltas: { ...deltas, dpsDeltaPct: attack?.pct },
      improved: improvedRolls(comparison.priorities)
    })
    const missingUnique = basis === 'unique' && !breakdown.isTargetUnique
    if (verdict === 'upgrade' && (!canEquip || lostRequired || missingUnique || (attack?.pct ?? 0) < 0)) {
      verdict = 'sidegrade'
    }
  }

  const reasons: string[] = []
  if (breakdown.isTargetUnique) {
    reasons.push(`Target Unique for ${slotLabel ?? 'build'}: ${breakdown.targetName ?? item.name}`)
  }
  if (required.length > 0) {
    if (breakdown.matchedRequired.length > 0) {
      reasons.push(
        `Matches ${breakdown.matchedRequired.length}/${required.length} required stats: ${breakdown.matchedRequired.map((s) => cleanStatName(s.label)).join(', ')}`
      )
    }
    if (breakdown.missingRequired.length > 0) {
      reasons.push(
        `Missing required: ${breakdown.missingRequired.map((s) => cleanStatName(s.label)).join(', ')}`
      )
    }
  }
  if (breakdown.matchedOptional.length > 0) {
    reasons.push(
      `Matches optional: ${breakdown.matchedOptional.map((s) => cleanStatName(s.label)).join(', ')}`
    )
  }
  if (comparison.scored && equippedBreakdown) {
    const diff = breakdown.score - equippedBreakdown.score
    const sign = diff >= 0 ? '+' : ''
    reasons.push(`Score ${breakdown.score} vs equipped ${equippedBreakdown.score} (${sign}${diff})`)
  }
  if (deltas?.dpsDeltaPct !== undefined && deltas.dpsDeltaPct !== 0) {
    const sign = deltas.dpsDeltaPct > 0 ? '+' : ''
    reasons.push(`Weapon DPS ${sign}${deltas.dpsDeltaPct}% vs equipped`)
  }

  let headline: string
  if (!comparison.scored && !item.unidentified) {
    headline = slotLabel ? 'Compare ' + slotLabel + ' with My Gear' : 'No build target'
  } else if (breakdown.isTargetUnique && verdict === 'upgrade') {
    headline = `Target Unique — ${item.name}${slotLabel ? ` (${slotLabel})` : ''}`
  } else if (verdict === 'upgrade') {
    headline = `Upgrade for ${slotLabel ?? 'Build'} (${breakdown.score}/100)`
  } else if (verdict === 'craft') {
    headline = `Craft Candidate for ${slotLabel ?? 'Build'} (${breakdown.score}/100)`
  } else if (verdict === 'sidegrade') {
    headline = item.unidentified
      ? `Unidentified ${slotLabel ?? item.itemClass} — Identify to Evaluate`
      : `Sidegrade for ${slotLabel ?? 'Build'} (${breakdown.score}/100)`
  } else {
    headline = `Skip / Sell${slotLabel ? ` (${slotLabel})` : ''} (${breakdown.score}/100)`
  }

  const result: GearVerdict = {
    comparison,
    verdict,
    headline,
    score: breakdown.score,
    item,
    matchedRequired: breakdown.matchedRequired,
    missingRequired: breakdown.missingRequired,
    matchedOptional: breakdown.matchedOptional,
    warnings,
    reasons,
    canEquip
  }

  if (slot) result.slot = slot
  if (slotLabel) result.slotLabel = slotLabel
  if (breakdown.targetName) result.targetName = breakdown.targetName
  if (breakdown.isTargetUnique) result.isTargetUnique = true
  if (deltas) result.deltas = deltas
  if (craftingHint) result.craftingHint = craftingHint

  return result
}
