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
  { key: 'critBonus', label: 'Critical Damage Bonus', category: 'offence', unit: 'pct' },
  { key: 'moveSpeed', label: 'Movement Speed', category: 'offence', unit: 'pct' }
]

const SKIP_LINE_RE = /\b(?:per\s+\d+|per\s+[a-z]+\s+on|enemies\b|against\s+|nearby\s+enemies|while\s+you\s+have\s+no|for\s+each\b|by\s+enemies)\b/i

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

function parseStatLine(rawLine: string, totals: Map<string, number>): void {
  const line = rawLine.trim().replace(/\.$/, '')
  if (!line || SKIP_LINE_RE.test(line)) return
  if (/any\s+attribute|choose\s+/i.test(line)) return

  // 1. Minions deal X% increased/reduced Damage
  const minionDmg = /^Minions\s+deal\s+(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+Damage$/i.exec(line)
  if (minionDmg) {
    const val = Number.parseFloat(minionDmg[1]) * (minionDmg[2].toLowerCase() === 'reduced' ? -1 : 1)
    addStat(totals, 'minionDmg', val)
    return
  }

  // Skip other minion-only / totem / ally lines so they don't fold into player stats
  if (/^(?:Minions|Totems|Allies|Companions)\b/i.test(line)) return

  // 2. Flat signed stats: `+[N] to ...` or `-[N] to ...`
  const flatRes = /^([+-]?\d+(?:\.\d+)?)%\s+to\s+(.+?)\s+Resistances?$/i.exec(line)
  if (flatRes) {
    const val = Number.parseFloat(flatRes[1])
    const body = flatRes[2].toLowerCase()
    if (/\bmaximum\b/.test(body)) return
    if (/all\s+elemental/.test(body)) {
      addStat(totals, 'allEleRes', val)
      return
    }
    if (/\bfire\b/.test(body)) addStat(totals, 'fireRes', val)
    if (/\bcold\b/.test(body)) addStat(totals, 'coldRes', val)
    if (/\blightning\b/.test(body)) addStat(totals, 'lightningRes', val)
    if (/\bchaos\b/.test(body)) addStat(totals, 'chaosRes', val)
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
    if (/\b(?:strength|dexterity|intelligence)\b/.test(target)) {
      if (/\bstrength\b/.test(target)) addStat(totals, 'str', val)
      if (/\bdexterity\b/.test(target)) addStat(totals, 'dex', val)
      if (/\bintelligence\b/.test(target)) addStat(totals, 'int', val)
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
    return
  }

  // 3. Percentage increased / reduced stats: `N% increased/reduced <stat>`
  const pctMatch = /^(\d+(?:\.\d+)?)%\s+(increased|reduced)\s+(.+)$/i.exec(line)
  if (!pctMatch) return

  const sign = pctMatch[2].toLowerCase() === 'reduced' ? -1 : 1
  const val = Number.parseFloat(pctMatch[1]) * sign
  const body = pctMatch[3].trim().toLowerCase()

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
  if (/^critical\s+(?:hit|strike)\s+chance(?:\s+(?:for\s+spells|with\s+attacks))?$/.test(body)) {
    addStat(totals, 'critChance', val)
    return
  }
  if (/^critical\s+damage\s+bonus$/.test(body)) {
    addStat(totals, 'critBonus', val)
    return
  }

  // Damage (generic or typed, including multi-type like "Fire and Lightning Damage")
  if (body === 'damage') {
    addStat(totals, 'dmgGeneric', val)
    return
  }
  const dmgMatch = /^(.+?)\s+damage$/.exec(body)
  if (dmgMatch) {
    const qualifiers = dmgMatch[1]
      .split(/\s*(?:,|and)\s+/)
      .map((q) => q.trim())
      .filter(Boolean)
    const keys = qualifiers
      .map((q) => DAMAGE_TOKEN_MAP[q])
      .filter((k): k is string => Boolean(k))
    if (keys.length === qualifiers.length && keys.length > 0) {
      for (const k of new Set(keys)) addStat(totals, k, val)
    }
  }
}

function accumulateNodes(
  nodes: PassiveNodeView[],
  idSet: Set<number>
): {
  totals: Map<string, number>
  points: number
  keystones: string[]
  notables: number
  jewelSockets: number
} {
  const totals = new Map<string, number>()
  const keystones: string[] = []
  let points = 0
  let notables = 0
  let jewelSockets = 0
  const seen = new Set<number>()

  for (const node of nodes) {
    if (!idSet.has(node.id) || seen.has(node.id)) continue
    seen.add(node.id)

    if (node.kind === 'classStart' || node.kind === 'ascendancyStart' || node.kind === 'mastery') {
      continue
    }

    points++
    if (node.kind === 'keystone') {
      if (node.name && !keystones.includes(node.name)) keystones.push(node.name)
    } else if (node.kind === 'notable') {
      notables++
    } else if (node.kind === 'jewel') {
      jewelSockets++
    }

    if (node.attributeChoice === 'str') addStat(totals, 'str', 5)
    else if (node.attributeChoice === 'dex') addStat(totals, 'dex', 5)
    else if (node.attributeChoice === 'int') addStat(totals, 'int', 5)

    for (const rawStat of node.stats) {
      for (const subline of rawStat.split('\n')) {
        parseStatLine(subline, totals)
      }
    }
  }

  return { totals, points, keystones, notables, jewelSockets }
}

/**
 * Aggregate allocated passive tree stats comparing the player's current checkpoint
 * (`takenUpToIds`) against the full planned tree (`allPlannedIds`).
 */
export function summarizePassiveTreeStats(
  nodes: PassiveNodeView[],
  takenUpToIds: Set<number>,
  allPlannedIds: Set<number>
): PassiveStatsSummary {
  const cur = accumulateNodes(nodes, takenUpToIds)
  const full = accumulateNodes(nodes, allPlannedIds)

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
