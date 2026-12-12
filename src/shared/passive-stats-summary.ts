// Pure Path of Exile 2 passive tree stat aggregator ("Where You Are Now" vs "Full Build").
// Zero Node or Electron runtime imports so main and renderer can share it directly.

import type { PassiveNodeView } from './poe2-types'

export type PassiveStatCategory = 'attributes' | 'defences' | 'offence'

export interface PassiveStatRow {
  key: string
  label: string
  category: PassiveStatCategory
  unit: 'flat' | 'pct'
  current: number
  planned: number
}

export interface PassiveStatsSummary {
  currentPoints: number
  plannedPoints: number
  hasWeaponSets: boolean
  rows: PassiveStatRow[]
  byCategory: Record<PassiveStatCategory, PassiveStatRow[]>
  keystones: { current: string[]; planned: string[] }
  notables: { current: number; planned: number }
  jewelSockets: { current: number; planned: number }
}

interface StatDef {
  key: string
  label: string
  category: PassiveStatCategory
  unit: 'flat' | 'pct'
}

// These labels match the full English text after "increased" or "reduced".
const DIRECT_MODIFIERS: readonly StatDef[] = [
  { key: 'manaRegen', label: 'Mana Regeneration Rate', category: 'defences', unit: 'pct' },
  { key: 'lifeRegen', label: 'Life Regeneration Rate', category: 'defences', unit: 'pct' },
  { key: 'blockChance', label: 'Block Chance', category: 'defences', unit: 'pct' },
  { key: 'stunThreshold', label: 'Stun Threshold', category: 'defences', unit: 'pct' },
  { key: 'accuracy', label: 'Accuracy Rating', category: 'offence', unit: 'pct' },
  { key: 'stunBuildup', label: 'Stun Buildup', category: 'offence', unit: 'pct' },
  { key: 'freezeBuildup', label: 'Freeze Buildup', category: 'offence', unit: 'pct' },
  { key: 'skillDuration', label: 'Skill Effect Duration', category: 'offence', unit: 'pct' },
  { key: 'areaOfEffect', label: 'Area of Effect', category: 'offence', unit: 'pct' },
  { key: 'cooldownRecovery', label: 'Cooldown Recovery Rate', category: 'offence', unit: 'pct' },
  { key: 'projectileSpeed', label: 'Projectile Speed', category: 'offence', unit: 'pct' },
  { key: 'totemDmg', label: 'Totem Damage', category: 'offence', unit: 'pct' },
  { key: 'attackAreaDmg', label: 'Attack Area Damage', category: 'offence', unit: 'pct' }
]
const DIRECT_KEYS = new Map(DIRECT_MODIFIERS.map(({ label, key }) => [label.toLowerCase(), key]))

const STAT_DEFS: readonly StatDef[] = [
  // Attributes
  { key: 'str', label: 'Strength', category: 'attributes', unit: 'flat' },
  { key: 'dex', label: 'Dexterity', category: 'attributes', unit: 'flat' },
  { key: 'int', label: 'Intelligence', category: 'attributes', unit: 'flat' },
  { key: 'allAttr', label: 'All Attributes', category: 'attributes', unit: 'flat' },

  // Defences
  { key: 'lifePct', label: 'Maximum Life', category: 'defences', unit: 'pct' },
  { key: 'lifeFlat', label: 'Maximum Life', category: 'defences', unit: 'flat' },
  { key: 'manaPct', label: 'Maximum Mana', category: 'defences', unit: 'pct' },
  { key: 'manaFlat', label: 'Maximum Mana', category: 'defences', unit: 'flat' },
  { key: 'esPct', label: 'Maximum Energy Shield', category: 'defences', unit: 'pct' },
  { key: 'esFlat', label: 'Maximum Energy Shield', category: 'defences', unit: 'flat' },
  { key: 'esRechargeStart', label: 'Faster Start of ES Recharge', category: 'defences', unit: 'pct' },
  { key: 'armourPct', label: 'Armour', category: 'defences', unit: 'pct' },
  { key: 'evasionPct', label: 'Evasion', category: 'defences', unit: 'pct' },
  { key: 'allEleRes', label: 'All Elemental Resistances', category: 'defences', unit: 'pct' },
  { key: 'fireRes', label: 'Fire Resistance', category: 'defences', unit: 'pct' },
  { key: 'coldRes', label: 'Cold Resistance', category: 'defences', unit: 'pct' },
  { key: 'lightningRes', label: 'Lightning Resistance', category: 'defences', unit: 'pct' },
  { key: 'chaosRes', label: 'Chaos Resistance', category: 'defences', unit: 'pct' },
  { key: 'spirit', label: 'Spirit', category: 'defences', unit: 'flat' },

  // Offence
  { key: 'dmgGeneric', label: 'Damage', category: 'offence', unit: 'pct' },
  { key: 'spellDmg', label: 'Spell Damage', category: 'offence', unit: 'pct' },
  { key: 'attackDmg', label: 'Attack Damage', category: 'offence', unit: 'pct' },
  { key: 'eleDmg', label: 'Elemental Damage', category: 'offence', unit: 'pct' },
  { key: 'lightningDmg', label: 'Lightning Damage', category: 'offence', unit: 'pct' },
  { key: 'coldDmg', label: 'Cold Damage', category: 'offence', unit: 'pct' },
  { key: 'fireDmg', label: 'Fire Damage', category: 'offence', unit: 'pct' },
  { key: 'physDmg', label: 'Physical Damage', category: 'offence', unit: 'pct' },
  { key: 'chaosDmg', label: 'Chaos Damage', category: 'offence', unit: 'pct' },
  { key: 'projDmg', label: 'Projectile Damage', category: 'offence', unit: 'pct' },
  { key: 'meleeDmg', label: 'Melee Damage', category: 'offence', unit: 'pct' },
  { key: 'minionDmg', label: 'Minion Damage', category: 'offence', unit: 'pct' },
  { key: 'skillSpeed', label: 'Skill Speed', category: 'offence', unit: 'pct' },
  { key: 'castSpeed', label: 'Cast Speed', category: 'offence', unit: 'pct' },
  { key: 'attackSpeed', label: 'Attack Speed', category: 'offence', unit: 'pct' },
  { key: 'critChance', label: 'Critical Hit Chance', category: 'offence', unit: 'pct' },
  { key: 'spellCritChance', label: 'Spell Critical Hit Chance', category: 'offence', unit: 'pct' },
  { key: 'attackCritChance', label: 'Attack Critical Hit Chance', category: 'offence', unit: 'pct' },
  { key: 'critBonus', label: 'Critical Damage Bonus', category: 'offence', unit: 'pct' },
  { key: 'spellCritBonus', label: 'Spell Critical Damage Bonus', category: 'offence', unit: 'pct' },
  { key: 'attackCritBonus', label: 'Attack Critical Damage Bonus', category: 'offence', unit: 'pct' },
  { key: 'moveSpeed', label: 'Movement Speed', category: 'offence', unit: 'pct' },
  ...DIRECT_MODIFIERS
]

const ATTRIBUTES = { strength: 'str', dexterity: 'dex', intelligence: 'int' }
const RESISTANCES = { fire: 'fireRes', cold: 'coldRes', lightning: 'lightningRes', chaos: 'chaosRes' }

const DAMAGE_TOKEN_MAP: Record<string, string> = {
  spell: 'spellDmg',
  attack: 'attackDmg',
  elemental: 'eleDmg',
  lightning: 'lightningDmg',
  cold: 'coldDmg',
  fire: 'fireDmg',
  physical: 'physDmg',
  chaos: 'chaosDmg',
  projectile: 'projDmg',
  melee: 'meleeDmg',
  minion: 'minionDmg'
}

function addStat(totals: Map<string, number>, key: string, delta: number): void {
  if (!Number.isFinite(delta) || delta === 0) return
  const next = (totals.get(key) ?? 0) + delta
  totals.set(key, Math.round(next * 100) / 100)
}

// Require the entire list to match. "Stun Threshold per Strength" grants no Strength.
function addNamedStats(
  totals: Map<string, number>,
  names: string,
  keys: Record<string, string>,
  value: number
): void {
  const parts = names.split(/\s*,\s*(?:and\s+)?|\s+and\s+/)
  if (parts.every((part) => Object.hasOwn(keys, part))) {
    for (const part of new Set(parts)) addStat(totals, keys[part], value)
  }
}

function parseStatLine(rawLine: string, totals: Map<string, number>): void {
  const line = rawLine.trim().replace(/\.$/, '').replace(/\s+/g, ' ')

  // 1. Minions deal X% increased/reduced Damage
  const minionDmg = /^Minions\s+deal\s+(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+Damage$/i.exec(line)
  if (minionDmg) {
    const val = Number.parseFloat(minionDmg[1]) * (minionDmg[2].toLowerCase() === 'reduced' ? -1 : 1)
    addStat(totals, 'minionDmg', val)
    return
  }

  // Skip other minion-only / totem / ally lines so they don't fold into player stats
  if (/^(?:Minions|Totems|Allies|Companions)\b/i.test(line)) return

  const recharge = /^(\d+(?:\.\d+)?)% (faster|slower) start of Energy Shield Recharge$/i.exec(line)
  if (recharge) {
    addStat(totals, 'esRechargeStart', Number(recharge[1]) * (recharge[2].toLowerCase() === 'slower' ? -1 : 1))
    return
  }

  // 2. Flat signed stats: `+[N] to ...` or `-[N] to ...`
  const flatRes = /^([+-]?\d+(?:\.\d+)?)%\s+to\s+(.+?)\s+Resistances?$/i.exec(line)
  if (flatRes) {
    const val = Number.parseFloat(flatRes[1])
    const body = flatRes[2].toLowerCase()
    if (body === 'all elemental') addStat(totals, 'allEleRes', val)
    else addNamedStats(totals, body, RESISTANCES, val)
    return
  }

  const flatCritBonus = /^([+-]?\d+(?:\.\d+)?)%\s+to\s+Critical\s+(?:Damage\s+Bonus|Strike\s+Multiplier)$/i.exec(line)
  if (flatCritBonus) {
    addStat(totals, 'critBonus', Number.parseFloat(flatCritBonus[1]))
    return
  }

  const flatTo = /^([+-]?\d+(?:\.\d+)?)\s+to\s+(.+)$/i.exec(line)
  if (flatTo) {
    const val = Number.parseFloat(flatTo[1])
    const target = flatTo[2].trim().toLowerCase()

    if (/^all\s+attributes$/.test(target)) {
      addStat(totals, 'allAttr', val)
      return
    }
    if (/^(?:maximum\s+)?spirit$/.test(target)) {
      addStat(totals, 'spirit', val)
      return
    }
    if (/^maximum\s+life$/.test(target)) {
      addStat(totals, 'lifeFlat', val)
      return
    }
    if (/^maximum\s+mana$/.test(target)) {
      addStat(totals, 'manaFlat', val)
      return
    }
    if (/^maximum\s+energy\s+shield$/.test(target)) {
      addStat(totals, 'esFlat', val)
      return
    }
    addNamedStats(totals, target, ATTRIBUTES, val)
    return
  }

  // 3. Percentage increased / reduced stats: `N% increased/reduced <stat>`
  const pctMatch = /^(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(.+)$/i.exec(line)
  if (!pctMatch) return

  const sign = pctMatch[2].toLowerCase() === 'reduced' ? -1 : 1
  const val = Number.parseFloat(pctMatch[1]) * sign
  const body = pctMatch[3].trim().toLowerCase()
  const direct = DIRECT_KEYS.get(body)
  if (direct) {
    addStat(totals, direct, val)
    return
  }

  // Defences (including multi-defence lines like "Armour and Energy Shield", "Armour, Evasion and Energy Shield")
  if (
    /^(?:maximum\s+energy\s+shield|energy\s+shield|armour|evasion(?:\s+rating)?)(?:(?:\s*,\s*|\s+and\s+)(?:maximum\s+energy\s+shield|energy\s+shield|armour|evasion(?:\s+rating)?))*$/.test(
      body
    )
  ) {
    if (/\benergy\s+shield\b/.test(body)) addStat(totals, 'esPct', val)
    if (/\barmour\b/.test(body)) addStat(totals, 'armourPct', val)
    if (/\bevasion\b/.test(body)) addStat(totals, 'evasionPct', val)
    return
  }

  if (/^maximum\s+life$/.test(body)) {
    addStat(totals, 'lifePct', val)
    return
  }
  if (/^maximum\s+mana$/.test(body)) {
    addStat(totals, 'manaPct', val)
    return
  }

  // Movement Speed
  if (/^movement\s+speed$/.test(body)) {
    addStat(totals, 'moveSpeed', val)
    return
  }

  // Speeds (Attack, Cast, Skill, or combined "Attack and Cast Speed")
  if (/^(?:attack|cast|skill)(?:\s+and\s+(?:attack|cast|skill))*\s+speed$/.test(body)) {
    if (/\bskill\b/.test(body)) addStat(totals, 'skillSpeed', val)
    if (/\bcast\b/.test(body)) addStat(totals, 'castSpeed', val)
    if (/\battack\b/.test(body)) addStat(totals, 'attackSpeed', val)
    return
  }

  // Critical Hit / Strike Chance & Critical Damage Bonus
  const critChance = /^critical (?:hit|strike) chance(?: (?:for|with) (spells|attacks))?$/.exec(body)
  if (critChance) {
    const scope = critChance[1]
    const key = scope === 'spells' ? 'spellCritChance' : scope === 'attacks' ? 'attackCritChance' : 'critChance'
    addStat(totals, key, val)
    return
  }
  if (body === 'critical damage bonus') {
    addStat(totals, 'critBonus', val)
    return
  }
  if (body === 'critical spell damage bonus') {
    addStat(totals, 'spellCritBonus', val)
    return
  }
  if (body === 'critical damage bonus for attack damage') {
    addStat(totals, 'attackCritBonus', val)
    return
  }

  // Damage (generic or typed, including multi-type like "Fire and Lightning Damage")
  if (body === 'damage') {
    addStat(totals, 'dmgGeneric', val)
    return
  }
  const dmgMatch = /^(.+?)\s+damage$/.exec(body)
  if (dmgMatch) addNamedStats(totals, dmgMatch[1], DAMAGE_TOKEN_MAP, val)
}

// Route visits preserve the weapon assignment before a refund and reallocation.
type Checkpoint = ReadonlySet<number> | ReadonlyMap<number, PassiveNodeView>

function accumulateNodes(
  nodes: PassiveNodeView[],
  allocated: Checkpoint,
  weaponSet: 1 | 2
): {
  totals: Map<string, number>
  points: number
  hasWeaponSets: boolean
  keystones: string[]
  notables: number
  jewelSockets: number
} {
  const totals = new Map<string, number>()
  const keystones: string[] = []
  const split = [0, 0, 0]
  let notables = 0
  let jewelSockets = 0
  const seen = new Set<number>()

  for (const node of nodes) {
    if (!allocated.has(node.id) || seen.has(node.id)) continue
    seen.add(node.id)

    if (node.kind === 'classStart' || node.kind === 'ascendancyStart' || node.kind === 'mastery') {
      continue
    }

    const set = 'get' in allocated ? allocated.get(node.id)?.weaponSet : node.weaponSet
    split[set ?? 0]++
    if (set && set !== weaponSet) continue
    if (node.kind === 'keystone') {
      if (node.name && !keystones.includes(node.name)) keystones.push(node.name)
    } else if (node.kind === 'notable') {
      notables++
    } else if (node.kind === 'jewel') {
      jewelSockets++
    }

    const choice = node.attributeChoice
    const before = choice && totals.get(choice)
    for (const rawStat of node.stats) {
      // A translated modifier may wrap a condition onto a second line.
      const lines = rawStat.trim().split(/\r?\n/)
      if (lines.length > 1 && lines.some((line) => !/^\s*(?:[+-]?\d|Minions deal )/i.test(line))) continue
      for (const line of lines) parseStatLine(line, totals)
    }
    // Some legacy trees already spell out the selected travel bonus.
    if (choice && totals.get(choice) === before) addStat(totals, choice, 5)
  }

  // Both weapon sets share a point budget, even when viewing the smaller set.
  const points = split[0] + Math.max(split[1], split[2])
  return { totals, points, hasWeaponSets: !!(split[1] || split[2]), keystones, notables, jewelSockets }
}

/**
 * Aggregate allocated passive tree stats comparing the player's current checkpoint
 * (`takenUpToIds`) against the full planned tree (`allPlannedIds`).
 */
export function summarizePassiveTreeStats(
  nodes: PassiveNodeView[],
  takenUpToIds: Checkpoint,
  allPlannedIds: ReadonlySet<number>,
  weaponSet: 1 | 2 = 1
): PassiveStatsSummary {
  const cur = accumulateNodes(nodes, takenUpToIds, weaponSet)
  const full = accumulateNodes(nodes, allPlannedIds, weaponSet)

  const rows: PassiveStatRow[] = []
  const byCategory: Record<PassiveStatCategory, PassiveStatRow[]> = {
    attributes: [],
    defences: [],
    offence: []
  }

  for (const def of STAT_DEFS) {
    const current = cur.totals.get(def.key) ?? 0
    const planned = full.totals.get(def.key) ?? 0
    if (current === 0 && planned === 0) continue
    const row: PassiveStatRow = {
      key: def.key,
      label: def.label,
      category: def.category,
      unit: def.unit,
      current,
      planned
    }
    rows.push(row)
    byCategory[def.category].push(row)
  }

  return {
    currentPoints: cur.points,
    plannedPoints: full.points,
    hasWeaponSets: cur.hasWeaponSets || full.hasWeaponSets,
    rows,
    byCategory,
    keystones: {
      current: cur.keystones,
      planned: full.keystones
    },
    notables: {
      current: cur.notables,
      planned: full.notables
    },
    jewelSockets: {
      current: cur.jewelSockets,
      planned: full.jewelSockets
    }
  }
}
