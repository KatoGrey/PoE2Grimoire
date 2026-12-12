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

export interface ItemVerdictOptions {
  equipped?: Partial<Record<GearSlotKey, ParsedEquipment>>
  character?: Character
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

function collectAllMods(item: ParsedEquipment): string[] {
  return [
    ...item.implicits,
    ...item.explicits,
    ...item.fractured,
    ...item.desecrated,
    ...item.enchants,
    ...item.runes
  ]
}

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

function getEffectiveResistances(item: ParsedEquipment, allMods: string[]): {
  fire?: number
  cold?: number
  lightning?: number
  chaos?: number
} {
  if (item.resistances) return item.resistances
  const out: { fire?: number; cold?: number; lightning?: number; chaos?: number } = {}
  const add = (k: 'fire' | 'cold' | 'lightning' | 'chaos', v: number): void => {
    out[k] = (out[k] ?? 0) + v
  }
  for (const mod of allMods) {
    let m = /^([+-]?\d+)%\s+to\s+all\s+Elemental\s+Resistances$/i.exec(mod)
    if (m) {
      const val = Number.parseInt(m[1], 10)
      add('fire', val)
      add('cold', val)
      add('lightning', val)
      continue
    }
    m = /^([+-]?\d+)%\s+to\s+all\s+Resistances$/i.exec(mod)
    if (m) {
      const val = Number.parseInt(m[1], 10)
      add('fire', val)
      add('cold', val)
      add('lightning', val)
      add('chaos', val)
      continue
    }
    m = /^([+-]?\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+and\s+(Fire|Cold|Lightning|Chaos)\s+Resistances$/i.exec(
      mod
    )
    if (m) {
      const val = Number.parseInt(m[1], 10)
      add(m[2].toLowerCase() as 'fire' | 'cold' | 'lightning' | 'chaos', val)
      add(m[3].toLowerCase() as 'fire' | 'cold' | 'lightning' | 'chaos', val)
      continue
    }
    m = /^([+-]?\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+Resistance$/i.exec(mod)
    if (m) {
      add(m[2].toLowerCase() as 'fire' | 'cold' | 'lightning' | 'chaos', Number.parseInt(m[1], 10))
    }
  }
  return out
}

function getEffectiveAttributes(item: ParsedEquipment, allMods: string[]): {
  str?: number
  dex?: number
  int?: number
} {
  if (item.attributes) return item.attributes
  const out: { str?: number; dex?: number; int?: number } = {}
  const add = (k: 'str' | 'dex' | 'int', v: number): void => {
    out[k] = (out[k] ?? 0) + v
  }
  for (const mod of allMods) {
    let m = /^([+-]?\d+)\s+to\s+all\s+Attributes$/i.exec(mod)
    if (m) {
      const val = Number.parseInt(m[1], 10)
      add('str', val)
      add('dex', val)
      add('int', val)
      continue
    }
    m = /^([+-]?\d+)\s+to\s+(Strength|Dexterity|Intelligence)\s+and\s+(Strength|Dexterity|Intelligence)$/i.exec(
      mod
    )
    if (m) {
      const val = Number.parseInt(m[1], 10)
      const mapAttr = (w: string): 'str' | 'dex' | 'int' =>
        w.toLowerCase().startsWith('str') ? 'str' : w.toLowerCase().startsWith('dex') ? 'dex' : 'int'
      add(mapAttr(m[2]), val)
      add(mapAttr(m[3]), val)
      continue
    }
    m = /^([+-]?\d+)\s+to\s+(Strength|Dexterity|Intelligence)$/i.exec(mod)
    if (m) {
      const k = m[2].toLowerCase().startsWith('str')
        ? 'str'
        : m[2].toLowerCase().startsWith('dex')
          ? 'dex'
          : 'int'
      add(k, Number.parseInt(m[1], 10))
    }
  }
  return out
}

function getEffectiveSpirit(item: ParsedEquipment, allMods: string[]): number | undefined {
  if (item.spirit !== undefined) return item.spirit
  const res = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+(?:maximum\s+)?Spirit\b/i)
  return res.matched ? res.total : undefined
}

function meetsMin(matched: boolean, value: number | undefined, min: number | undefined): boolean {
  if (!matched) return false
  if (min === undefined) return true
  if (value === undefined) return true
  return value >= min
}

function matchSkillLevelPriority(labelLower: string, allMods: string[]): { matched: boolean; total: number } {
  const reqMatch = /level\s+of\s+(?:all\s+)?([a-z\s]*?)skills?\b/i.exec(labelLower)
  const reqTokens = reqMatch
    ? reqMatch[1]
        .trim()
        .split(/\s+/)
        .filter((t) => t && t !== 'gem' && t !== 'gems')
    : []

  let matched = false
  let total = 0

  for (const mod of allMods) {
    const m = /([+-]?\d+)\s+to\s+Level\s+of\s+(?:all\s+)?([a-z\s]*?)Skills?\b/i.exec(mod)
    if (!m) continue
    const modTokens = m[2]
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)

    // "+# to Level of all Skills" boosts every skill category.
    // "+# to Level of all Spell Skills" boosts "Lightning Spell Skills".
    // "+# to Level of all Lightning Spell Skills" boosts "Lightning Skills" and "Spell Skills".
    const compatible =
      reqTokens.length === 0
        ? modTokens.length === 0
        : modTokens.length === 0 ||
          modTokens.every((t) => reqTokens.includes(t)) ||
          reqTokens.every((t) => modTokens.includes(t))

    if (compatible) {
      matched = true
      const n = Number.parseInt(m[1], 10)
      if (Number.isFinite(n)) total += n
    }
  }

  return { matched, total }
}

function matchTemplatePriority(label: string, allMods: string[]): { matched: boolean; total?: number } {
  const trimmed = label.trim()
  if (!trimmed) return { matched: false }
  if (!/[#{]/.test(trimmed)) return { matched: false }

  let escaped = escapeRegex(trimmed)
  escaped = escaped.replace(/\\\+#/g, '([+-]?\\d+(?:\\.\\d+)?)')
  escaped = escaped.replace(/-#/g, '(-\\d+(?:\\.\\d+)?)')
  escaped = escaped.replace(/#/g, '([+-]?\\d+(?:\\.\\d+)?)')
  escaped = escaped.replace(/\\\{0\\\}/g, '([+-]?\\d+(?:\\.\\d+)?)')

  try {
    const re = new RegExp(escaped, 'i')
    let matched = false
    let total = 0
    let sawNum = false
    for (const mod of allMods) {
      const m = re.exec(mod)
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

export function matchesPriorityStat(
  priority: PriorityStat,
  item: ParsedEquipment,
  allMods: string[]
): boolean {
  const combined = `${priority.label} ${priority.id} ${priority.statKey ?? ''}`.toLowerCase()
  const labelLower = priority.label.toLowerCase()
  const res = getEffectiveResistances(item, allMods)
  const attr = getEffectiveAttributes(item, allMods)

  // 1. Resistances (using composite-aware extracted resistances; keep Maximum Resistances distinct)
  if (/\bmaximum\b/i.test(combined) && /\bresistances?\b/i.test(combined)) {
    if (/\ball\b|\belemental\b/i.test(combined)) {
      const r = sumRegexValues(
        allMods,
        /([+-]?\d+)%\s+to\s+(?:all\s+maximum\s+(?:Elemental\s+)?|maximum\s+(?:all\s+)?Elemental\s+)Resistances?\b/i
      )
      return meetsMin(r.matched, r.total, priority.min)
    }
    if (/\bchaos\b/i.test(combined)) {
      const r = sumRegexValues(allMods, /([+-]?\d+)%\s+to\s+maximum\s+Chaos\s+Resistance\b/i)
      return meetsMin(r.matched, r.total, priority.min)
    }
    for (const elem of ['fire', 'cold', 'lightning'] as const) {
      if (new RegExp(`\\b${elem}\\b`, 'i').test(combined)) {
        const r = sumRegexValues(
          allMods,
          new RegExp(
            `([+-]?\\d+)%\\s+to\\s+(?:maximum\\s+${elem}\\s+Resistance|all\\s+maximum\\s+(?:Elemental\\s+)?Resistances?)\\b`,
            'i'
          )
        )
        return meetsMin(r.matched, r.total, priority.min)
      }
    }
  }
  if (!/\bmaximum\b/i.test(combined)) {
    if (/\ball\s+elemental\s+resistances?\b|all_elemental_resistance/i.test(combined)) {
      const vals = [res.fire ?? 0, res.cold ?? 0, res.lightning ?? 0]
      const minEle = Math.min(...vals)
      const explicitAll = sumRegexValues(allMods, /([+-]?\d+)%\s+to\s+all\s+(?:Elemental\s+)?Resistances/i)
      if (explicitAll.matched) return meetsMin(true, explicitAll.total, priority.min)
      return meetsMin(minEle > 0, minEle, priority.min)
    }
    if (/\belemental\s+resistances?\b|total_elemental_resistance/i.test(combined)) {
      const totalEle = (res.fire ?? 0) + (res.cold ?? 0) + (res.lightning ?? 0)
      return meetsMin(totalEle > 0, totalEle, priority.min)
    }
    if (/\bfire\b.*\bresistance\b/i.test(combined)) {
      return meetsMin((res.fire ?? 0) > 0, res.fire, priority.min)
    }
    if (/\bcold\b.*\bresistance\b/i.test(combined)) {
      return meetsMin((res.cold ?? 0) > 0, res.cold, priority.min)
    }
    if (/\blightning\b.*\bresistance\b/i.test(combined)) {
      return meetsMin((res.lightning ?? 0) > 0, res.lightning, priority.min)
    }
    if (/\bchaos\b.*\bresistance\b/i.test(combined)) {
      return meetsMin((res.chaos ?? 0) > 0, res.chaos, priority.min)
    }
  }

  // 2. Attributes
  if (/\ball\s+attributes?\b|all_attributes/i.test(combined)) {
    const explicitAll = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+all\s+Attributes/i)
    if (explicitAll.matched) return meetsMin(true, explicitAll.total, priority.min)
    const minAttr = Math.min(attr.str ?? 0, attr.dex ?? 0, attr.int ?? 0)
    return meetsMin(minAttr > 0, minAttr, priority.min)
  }
  if (/\bstrength\b/i.test(combined) && !/\brequirement/i.test(combined)) {
    return meetsMin((attr.str ?? 0) > 0, attr.str, priority.min)
  }
  if (/\bdexterity\b/i.test(combined) && !/\brequirement/i.test(combined)) {
    return meetsMin((attr.dex ?? 0) > 0, attr.dex, priority.min)
  }
  if (/\bintelligence\b/i.test(combined) && !/\brequirement/i.test(combined)) {
    return meetsMin((attr.int ?? 0) > 0, attr.int, priority.min)
  }

  // 3. Spirit
  if (/\bspirit\b/i.test(combined) && !/\breservation\b/i.test(combined)) {
    const spirit = getEffectiveSpirit(item, allMods)
    return meetsMin(spirit !== undefined && spirit > 0, spirit, priority.min)
  }

  // 4. Skill gem levels
  if (/level\s+of\s+(?:all\s+)?.*skills?|skill_gem_level/i.test(combined)) {
    const r = matchSkillLevelPriority(labelLower, allMods)
    return meetsMin(r.matched, r.total, priority.min)
  }

  // 5. Pools: Maximum Life / Mana / Energy Shield
  if (/\bmaximum\s+life\b|maximum_life/i.test(combined)) {
    const r = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+maximum\s+Life\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\bmaximum\s+mana\b|maximum_mana/i.test(combined)) {
    const r = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+maximum\s+Mana\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\benergy\s+shield\b|energy_shield/i.test(combined)) {
    if (/\brecharge\b/i.test(combined)) {
      const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+(?:faster|increased)\s+.*energy\s+shield\s+recharge/i)
      return meetsMin(r.matched, r.total, priority.min)
    }
    const esPctRe =
      /(\d+(?:\.\d+)?)%\s+increased\s+(?:(?:Armour|Evasion)(?:\s*,\s*|\s+and\s+))*(?:maximum\s+)?Energy\s+Shield\b/i
    if (/\bincreased\b|%\s*$/i.test(labelLower) || /_\+%$/i.test(priority.id)) {
      const r = sumRegexValues(allMods, esPctRe)
      return meetsMin(r.matched, r.total, priority.min)
    }
    const flat = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+maximum\s+Energy\s+Shield\b/i)
    if (flat.matched) return meetsMin(true, flat.total, priority.min)
    const pct = sumRegexValues(allMods, esPctRe)
    if (pct.matched && !/\bmaximum\b/i.test(labelLower)) return meetsMin(true, pct.total, priority.min)
    return false
  }

  // 6. Armour & Evasion
  if (/\barmour\b/i.test(combined) && !/\bbreak\b/i.test(combined)) {
    const flat = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+Armour\b/i)
    const pct = sumRegexValues(
      allMods,
      /(\d+(?:\.\d+)?)%\s+increased\s+Armour(?:\s*(?:,|and)\s*(?:Evasion|Energy\s+Shield))*\b/i
    )
    if (/\bincreased\b|%/i.test(labelLower)) return meetsMin(pct.matched, pct.total, priority.min)
    if (flat.matched) return meetsMin(true, flat.total, priority.min)
    return meetsMin(pct.matched, pct.total, priority.min)
  }
  if (/\bevasion\b/i.test(combined)) {
    const flat = sumRegexValues(allMods, /([+-]?\d+)\s+to\s+Evasion\s+Rating\b/i)
    const pct = sumRegexValues(
      allMods,
      /(\d+(?:\.\d+)?)%\s+increased\s+(?:Armour(?:\s*,\s*|\s+and\s+))?Evasion(?:\s+Rating)?(?:\s+and\s+Energy\s+Shield)?\b/i
    )
    if (/\bincreased\b|%/i.test(labelLower)) return meetsMin(pct.matched, pct.total, priority.min)
    if (flat.matched) return meetsMin(true, flat.total, priority.min)
    return meetsMin(pct.matched, pct.total, priority.min)
  }

  // 7. Speeds
  if (/\bmovement\s+(?:speed|velocity)\b|movement_velocity/i.test(combined)) {
    const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+increased\s+Movement\s+Speed\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\bcast\s+speed\b|cast_speed/i.test(combined)) {
    const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+increased\s+Cast\s+Speed\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\battack\s+speed\b|attack_speed/i.test(combined)) {
    const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+increased\s+Attack\s+Speed\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }

  // 8. Mana / Life regeneration
  if (/\bmana\s+regeneration\b|mana_regeneration/i.test(combined)) {
    const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+increased\s+Mana\s+Regeneration\s+Rate\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\blife\s+regeneration\b|life_regeneration/i.test(combined)) {
    const r = sumRegexValues(allMods, /Regenerate\s+(\d+(?:\.\d+)?)\s+Life\s+per\s+second\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }

  // 9. Spell / Elemental / Physical / Chaos Damage & Crit
  if (/\bspell\s+damage\b|spell_damage/i.test(combined)) {
    const r = sumRegexValues(allMods, /(\d+(?:\.\d+)?)%\s+increased\s+Spell\s+Damage\b/i)
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\b(lightning|fire|cold|physical|chaos|elemental)\s+damage\b/i.test(combined)) {
    const typeMatch = /\b(lightning|fire|cold|physical|chaos|elemental)\s+damage\b/i.exec(combined)
    const dmgType = typeMatch![1]
    if (/\bextra\b|\bgain\b/i.test(combined)) {
      const r = sumRegexValues(
        allMods,
        new RegExp(`Gain\\s+(\\d+(?:\\.\\d+)?)%\\s+of\\s+Damage\\s+as\\s+Extra\\s+${dmgType}\\s+Damage`, 'i')
      )
      return meetsMin(r.matched, r.total, priority.min)
    }
    if (/\badds\b|\bflat\b/i.test(combined)) {
      const r = sumRangeDamageAverages(
        allMods,
        new RegExp(`Adds\\s+(\\d+(?:\\.\\d+)?)\\s+to\\s+(\\d+(?:\\.\\d+)?)\\s+${dmgType}\\s+Damage`, 'i')
      )
      return meetsMin(r.matched, r.total, priority.min)
    }
    const r = sumRegexValues(
      allMods,
      new RegExp(`(\\d+(?:\\.\\d+)?)%\\s+increased\\s+${dmgType}\\s+Damage\\b`, 'i')
    )
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\bcritical\s+(?:hit|strike)\s+chance\b|critical_strike_chance/i.test(combined)) {
    const r = sumRegexValues(
      allMods,
      /([+-]?\d+(?:\.\d+)?)%\s+(?:increased\s+)?Critical\s+(?:Hit|Strike)\s+Chance/i
    )
    return meetsMin(r.matched, r.total, priority.min)
  }
  if (/\bcritical\s+(?:damage\s+bonus|strike\s+multiplier)\b/i.test(combined)) {
    const r = sumRegexValues(
      allMods,
      /([+-]?\d+(?:\.\d+)?)%\s+(?:to\s+|increased\s+)?Critical\s+(?:Damage\s+Bonus|Strike\s+Multiplier)/i
    )
    return meetsMin(r.matched, r.total, priority.min)
  }

  // 10. Item Rarity
  if (/\brarity\b/i.test(combined)) {
    const r = sumRegexValues(
      allMods,
      /(\d+(?:\.\d+)?)%\s+increased\s+(?:Rarity\s+of\s+Items\s+found|Item\s+Rarity)/i
    )
    return meetsMin(r.matched, r.total, priority.min)
  }

  // 11. Generic template & keyword fallbacks
  const templateRes = matchTemplatePriority(priority.label, allMods)
  if (templateRes.matched) {
    return meetsMin(true, templateRes.total, priority.min)
  }

  const keywordRes = matchKeywordFallback(priority, allMods)
  return meetsMin(keywordRes.matched, keywordRes.total, priority.min)
}

/* ------------------------------------------------------------------ */
/* Slot Evaluation & Scoring                                           */
/* ------------------------------------------------------------------ */

interface SlotScoreBreakdown {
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
  buildSlot: Poe2GearItem | undefined
): SlotScoreBreakdown {
  const allMods = collectAllMods(item)
  const targetUnique = isTargetUniqueMatch(item, buildSlot)
  const targetName = buildSlot?.name?.trim() || buildSlot?.baseType?.trim() || undefined

  const required = buildSlot?.priority.required ?? []
  const optional = buildSlot?.priority.optional ?? []

  if (item.unidentified) {
    return {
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
    if (matchesPriorityStat(stat, item, allMods)) matchedRequired.push(stat)
    else missingRequired.push(stat)
  }

  const matchedOptional: PriorityStat[] = []
  for (const stat of optional) {
    if (matchesPriorityStat(stat, item, allMods)) matchedOptional.push(stat)
  }

  if (targetUnique) {
    const bonus = Math.min(5, matchedOptional.length * 2 + (item.sockets > 0 ? 2 : 0))
    return {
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
  } else {
    // Fallback heuristic when build slot has no priority stat entries configured.
    let heuristic = baseTypeMatches ? 20 : 0
    if (buildSlot && buildSlot.explicits.length > 0) {
      let overlap = 0
      for (const targetLine of buildSlot.explicits) {
        const fakeStat: PriorityStat = {
          id: targetLine,
          label: targetLine,
          required: false,
          rank: 1
        }
        if (matchesPriorityStat(fakeStat, item, allMods)) overlap++
      }
      heuristic += (overlap / buildSlot.explicits.length) * 65
    } else {
      const res = getEffectiveResistances(item, allMods)
      const resSum = (res.fire ?? 0) + (res.cold ?? 0) + (res.lightning ?? 0) + (res.chaos ?? 0)
      heuristic += Math.min(30, resSum / 3)
      if (item.weaponDps && item.weaponDps.total > 0) heuristic += Math.min(35, item.weaponDps.total / 15)
      if (item.defences?.energyShield) heuristic += Math.min(25, item.defences.energyShield / 20)
      if (item.defences?.armour) heuristic += Math.min(25, item.defences.armour / 40)
      if (item.defences?.evasion) heuristic += Math.min(25, item.defences.evasion / 40)
    }
    rawScore = heuristic
  }

  return {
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
  equipped: ParsedEquipment | undefined
): ItemVerdict['deltas'] | undefined {
  if (!equipped) return undefined

  const itemMods = collectAllMods(item)
  const eqMods = collectAllMods(equipped)
  const itemRes = getEffectiveResistances(item, itemMods)
  const eqRes = getEffectiveResistances(equipped, eqMods)
  const itemAttr = getEffectiveAttributes(item, itemMods)
  const eqAttr = getEffectiveAttributes(equipped, eqMods)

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

  if (item.weaponDps && equipped.weaponDps && equipped.weaponDps.total > 0) {
    deltas.dpsDeltaPct = round1(
      ((item.weaponDps.total - equipped.weaponDps.total) / equipped.weaponDps.total) * 100
    )
  }

  if (item.defences?.energyShield !== undefined || equipped.defences?.energyShield !== undefined) {
    deltas.esDelta = (item.defences?.energyShield ?? 0) - (equipped.defences?.energyShield ?? 0)
  }
  if (item.defences?.armour !== undefined || equipped.defences?.armour !== undefined) {
    deltas.armourDelta = (item.defences?.armour ?? 0) - (equipped.defences?.armour ?? 0)
  }
  if (item.defences?.evasion !== undefined || equipped.defences?.evasion !== undefined) {
    deltas.evasionDelta = (item.defences?.evasion ?? 0) - (equipped.defences?.evasion ?? 0)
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

function evaluateWarningsAndEquip(
  item: ParsedEquipment,
  slot: GearSlotKey | undefined,
  equipped: ParsedEquipment | undefined,
  deltas: ItemVerdict['deltas'] | undefined,
  opts?: ItemVerdictOptions
): { warnings: string[]; canEquip: boolean } {
  const warnings: string[] = []
  let canEquip = true

  if (item.unidentified) {
    canEquip = false
    warnings.push('Unidentified — identify item to evaluate affixes.')
  }
  if (item.corrupted) {
    warnings.push('Corrupted — cannot be crafted or modified further.')
  }
  if (item.mirrored) {
    warnings.push('Mirrored — cannot be modified further.')
  }

  const character = opts?.character
  if (!character) return { warnings, canEquip }

  // Level requirement check
  if (
    item.requirements.level !== undefined &&
    character.level > 0 &&
    item.requirements.level > character.level
  ) {
    canEquip = false
    warnings.push(`Requires Level ${item.requirements.level} (character is Level ${character.level}).`)
  }

  // Attribute requirements check (item's own attributes don't count toward equipping itself)
  const hasCharacterAttrs =
    character.attributes.str > 0 || character.attributes.dex > 0 || character.attributes.int > 0
  if (hasCharacterAttrs) {
    const eqMods = equipped ? collectAllMods(equipped) : []
    const eqAttr = equipped ? getEffectiveAttributes(equipped, eqMods) : {}
    const availStr = character.attributes.str - (eqAttr.str ?? 0)
    const availDex = character.attributes.dex - (eqAttr.dex ?? 0)
    const availInt = character.attributes.int - (eqAttr.int ?? 0)

    if (item.requirements.str !== undefined && availStr < item.requirements.str) {
      canEquip = false
      warnings.push(`Requires ${item.requirements.str} Strength (have ${availStr}).`)
    }
    if (item.requirements.dex !== undefined && availDex < item.requirements.dex) {
      canEquip = false
      warnings.push(`Requires ${item.requirements.dex} Dexterity (have ${availDex}).`)
    }
    if (item.requirements.int !== undefined && availInt < item.requirements.int) {
      canEquip = false
      warnings.push(`Requires ${item.requirements.int} Intelligence (have ${availInt}).`)
    }

    // Check if losing attributes on swap breaks other equipped items' requirements
    const postStr = character.attributes.str + (deltas?.str ?? 0)
    const postDex = character.attributes.dex + (deltas?.dex ?? 0)
    const postInt = character.attributes.int + (deltas?.int ?? 0)
    const allEquipped: Partial<Record<GearSlotKey, ParsedEquipment>> = {
      ...character.equipped,
      ...opts?.equipped
    }

    const attrDefs: Array<{
      key: 'str' | 'dex' | 'int'
      label: string
      delta: number
      post: number
    }> = [
      { key: 'str', label: 'Strength', delta: deltas?.str ?? 0, post: postStr },
      { key: 'dex', label: 'Dexterity', delta: deltas?.dex ?? 0, post: postDex },
      { key: 'int', label: 'Intelligence', delta: deltas?.int ?? 0, post: postInt }
    ]

    for (const def of attrDefs) {
      if (def.delta >= 0) continue
      let maxOtherReq = 0
      let blockerName = ''
      for (const [otherSlot, otherItem] of Object.entries(allEquipped) as Array<
        [GearSlotKey, ParsedEquipment | undefined]
      >) {
        if (!otherItem || otherSlot === slot) continue
        const req = otherItem.requirements[def.key]
        if (req !== undefined && req > maxOtherReq) {
          maxOtherReq = req
          blockerName = otherItem.name || GEAR_SLOT_LABELS[otherSlot]
        }
      }
      if (maxOtherReq > 0 && def.post < maxOtherReq) {
        warnings.push(
          `Swapping drops ${def.label} to ${def.post} (below ${maxOtherReq} required by ${blockerName}).`
        )
      }
    }
  }

  // Resistance cap checks (75% elemental cap)
  const hasCharacterRes =
    character.resistances.fire !== 0 ||
    character.resistances.cold !== 0 ||
    character.resistances.lightning !== 0 ||
    character.resistances.chaos !== 0

  if (hasCharacterRes && deltas) {
    const eleChecks: Array<{ label: string; current: number; delta: number | undefined }> = [
      { label: 'Fire Resistance', current: character.resistances.fire, delta: deltas.fireRes },
      { label: 'Cold Resistance', current: character.resistances.cold, delta: deltas.coldRes },
      {
        label: 'Lightning Resistance',
        current: character.resistances.lightning,
        delta: deltas.lightningRes
      }
    ]
    for (const check of eleChecks) {
      if (check.delta !== undefined && check.delta < 0) {
        const after = check.current + check.delta
        if (after < ELE_RES_CAP) {
          warnings.push(
            `Equipping drops ${check.label} to ${after}% (below ${ELE_RES_CAP}% cap).`
          )
        }
      }
    }
    if (deltas.chaosRes !== undefined && deltas.chaosRes < 0) {
      const afterChaos = character.resistances.chaos + deltas.chaosRes
      if (character.resistances.chaos >= ELE_RES_CAP && afterChaos < ELE_RES_CAP) {
        warnings.push(
          `Equipping drops Chaos Resistance to ${afterChaos}% (below ${ELE_RES_CAP}% cap).`
        )
      } else if (character.resistances.chaos >= 0 && afterChaos < 0) {
        warnings.push(`Equipping drops Chaos Resistance to ${afterChaos}%.`)
      }
    }
  }

  return { warnings, canEquip }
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

function pickBestSlot(
  item: ParsedEquipment,
  sheet: Poe2BuildSheet,
  getEquipped: (slot: GearSlotKey) => ParsedEquipment | undefined
): {
  slot?: GearSlotKey
  buildSlot?: Poe2GearItem
  equipped?: ParsedEquipment
  breakdown: SlotScoreBreakdown
  equippedBreakdown?: SlotScoreBreakdown
} {
  if (item.slotCandidates.length === 0) {
    // Check if it matches a target unique Jewel in the build
    const jewelMatch =
      item.rarity === 'unique'
        ? sheet.jewels.find(
            (j) => j.rarity === 'unique' && normalizeName(j.name) === normalizeName(item.name)
          )
        : undefined
    return {
      breakdown: {
        score: jewelMatch ? 95 : 0,
        isTargetUnique: Boolean(jewelMatch),
        targetName: jewelMatch?.name,
        matchedRequired: [],
        missingRequired: [],
        matchedOptional: []
      }
    }
  }

  interface CandidateEval {
    slot: GearSlotKey
    buildSlot?: Poe2GearItem
    equipped?: ParsedEquipment
    hasBuildTarget: boolean
    breakdown: SlotScoreBreakdown
    equippedBreakdown?: SlotScoreBreakdown
    upgradeDelta: number
    order: number
  }

  // For 1H weapons, skip Offhand/Offhand2 slots whose build target is a Shield/Focus/Buckler/Quiver.
  const isWeaponCandidate =
    item.slotCandidates.includes('Weapon') || item.slotCandidates.includes('Weapon2')
  const eligibleCandidates = isWeaponCandidate
    ? item.slotCandidates.filter((slot) => {
        if (slot !== 'Offhand' && slot !== 'Offhand2') return true
        const buildSlot = sheet.gear.find((g) => g.slot === slot)
        return !isNonWeaponOffhandTarget(buildSlot)
      })
    : item.slotCandidates
  const candidateSlots = eligibleCandidates.length > 0 ? eligibleCandidates : item.slotCandidates

  const evals: CandidateEval[] = candidateSlots.map((slot, order) => {
    const buildSlot = sheet.gear.find((g) => g.slot === slot)
    const equipped = getEquipped(slot)
    const breakdown = scoreItemForSlot(item, buildSlot)
    const equippedBreakdown = equipped ? scoreItemForSlot(equipped, buildSlot) : undefined
    const hasBuildTarget = Boolean(
      buildSlot &&
        (buildSlot.name.trim() !== '' ||
          Boolean(buildSlot.baseType?.trim()) ||
          buildSlot.priority.required.length > 0 ||
          buildSlot.priority.optional.length > 0)
    )
    const upgradeDelta =
      equippedBreakdown !== undefined
        ? breakdown.score - equippedBreakdown.score
        : breakdown.score + 15

    return {
      slot,
      buildSlot,
      equipped,
      hasBuildTarget,
      breakdown,
      equippedBreakdown,
      upgradeDelta,
      order
    }
  })

  evals.sort((a, b) => {
    // 1. Exact target unique match always wins
    if (a.breakdown.isTargetUnique !== b.breakdown.isTargetUnique) {
      return a.breakdown.isTargetUnique ? -1 : 1
    }
    // 2. Prefer slots where the build specifies a target item or priority stats
    if (a.hasBuildTarget !== b.hasBuildTarget) {
      return a.hasBuildTarget ? -1 : 1
    }
    // 3. Pick the slot with the highest upgrade delta (weaker equipped piece / empty slot)
    if (a.upgradeDelta !== b.upgradeDelta) {
      return b.upgradeDelta - a.upgradeDelta
    }
    // 4. Tie-break: weaker currently equipped piece, then higher item score, then slot order
    const aEq = a.equippedBreakdown?.score ?? -1
    const bEq = b.equippedBreakdown?.score ?? -1
    if (aEq !== bEq) return aEq - bEq
    if (a.breakdown.score !== b.breakdown.score) return b.breakdown.score - a.breakdown.score
    return a.order - b.order
  })

  const best = evals[0]
  return {
    slot: best.slot,
    buildSlot: best.buildSlot,
    equipped: best.equipped,
    breakdown: best.breakdown,
    equippedBreakdown: best.equippedBreakdown
  }
}

function assignVerdict(params: {
  item: ParsedEquipment
  breakdown: SlotScoreBreakdown
  equipped?: ParsedEquipment
  equippedBreakdown?: SlotScoreBreakdown
  requiredCount: number
  optionalCount: number
  hasOpenAffix: boolean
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
      ((deltas?.dpsDeltaPct ?? 0) >= 10 ||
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

export function evaluateItemVerdict(
  item: ParsedEquipment,
  sheet: Poe2BuildSheet,
  opts?: ItemVerdictOptions
): ItemVerdict {
  const getEquipped = (slot: GearSlotKey): ParsedEquipment | undefined =>
    opts?.equipped?.[slot] ?? opts?.character?.equipped?.[slot]

  const chosen = pickBestSlot(item, sheet, getEquipped)
  const { slot, buildSlot, equipped, breakdown, equippedBreakdown } = chosen
  const slotLabel = slot ? GEAR_SLOT_LABELS[slot] : undefined

  const required = buildSlot?.priority.required ?? []
  const optional = buildSlot?.priority.optional ?? []
  const unmatchedOptional = optional.filter((s) => !breakdown.matchedOptional.includes(s))

  const deltas = computeDeltas(item, equipped)
  const craftingHint = buildCraftingHint(item, breakdown.missingRequired, unmatchedOptional)
  const hasOpenAffix = craftingHint !== undefined

  const { warnings, canEquip } = evaluateWarningsAndEquip(item, slot, equipped, deltas, opts)

  const verdict = assignVerdict({
    item,
    breakdown,
    equipped,
    equippedBreakdown,
    requiredCount: required.length,
    optionalCount: optional.length,
    hasOpenAffix,
    deltas
  })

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
  if (equipped && equippedBreakdown) {
    const diff = breakdown.score - equippedBreakdown.score
    const sign = diff >= 0 ? '+' : ''
    reasons.push(`Score ${breakdown.score} vs equipped ${equippedBreakdown.score} (${sign}${diff})`)
  }
  if (deltas?.dpsDeltaPct !== undefined && deltas.dpsDeltaPct !== 0) {
    const sign = deltas.dpsDeltaPct > 0 ? '+' : ''
    reasons.push(`Weapon DPS ${sign}${deltas.dpsDeltaPct}% vs equipped`)
  }

  let headline: string
  if (breakdown.isTargetUnique && verdict === 'upgrade') {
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

  const result: ItemVerdict = {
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
