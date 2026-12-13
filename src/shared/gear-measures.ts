import type { ParsedEquipment } from './poe2-types'
import type { GearChange } from './gear-comparison'

const elements = ['fire', 'cold', 'lightning', 'chaos'] as const
const attributes = { strength: 'str', dexterity: 'dex', intelligence: 'int' } as const
type Element = typeof elements[number]
type Attr = typeof attributes[keyof typeof attributes]

export interface GearMeasures {
  mods: string[]
  res: Partial<Record<Element, number>>
  maxRes: Partial<Record<Element, number>>
  attr: Partial<Record<Attr, number>>
  spirit?: number
  levels: Map<string, number>
  life?: number
  mana?: number
  movement?: number
  cast?: number
  attack?: number
  spell?: number
}

function add<K extends string>(into: Partial<Record<K, number>>, key: K, value: number) {
  into[key] = (into[key] ?? 0) + value
}

/**
 * A property like displayed ES or DPS already includes its local modifiers.
 * Derive missing flat stats from exact, unconditional lines, across all modifier buckets.
 * Prefer per-key parser totals when supplied to avoid counting implicit or rune bonuses twice.
 */
function originalMods(item: ParsedEquipment) {
  return [
    ...item.implicits, ...item.explicits, ...item.fractured, ...item.desecrated,
    ...item.enchants, ...item.runes
  ]
}

export function measureGear(item: ParsedEquipment, simulated?: string[]): GearMeasures {
  const mods = simulated ?? originalMods(item)
  const values: GearMeasures = { mods, res: {}, maxRes: {}, attr: {}, levels: new Map() }
  for (const raw of mods) {
    const text = raw.toLowerCase().trim().replace(/\s+/g, ' ')
    const res = /^([+-]?\d+)% to ((?:all )?(?:maximum )?(?:all )?)(?:(elemental|(?:fire|cold|lightning|chaos)(?: and (?:fire|cold|lightning|chaos))?) )?resistances?$/.exec(text)
    if (res) {
      const words = res[3]?.trim()
      const list = !words ? elements : words === 'elemental' ? elements.slice(0, 3) : words.split(' and ') as Element[]
      for (const key of list) add(res[2].includes('maximum') ? values.maxRes : values.res, key, +res[1])
      continue
    }
    const attrs = /^([+-]?\d+) to (all attributes|(?:strength|dexterity|intelligence)(?: and (?:strength|dexterity|intelligence))?)$/.exec(text)
    if (attrs) {
      const list = attrs[2] === 'all attributes'
        ? Object.values(attributes)
        : attrs[2].split(' and ').map(word => attributes[word as keyof typeof attributes])
      for (const key of list) add(values.attr, key, +attrs[1])
      continue
    }
    const level = /^([+-]?\d+) to level of (?:all )?([a-z ]*?)skills?(?: gems?)?$/.exec(text)
    if (level) {
      const category = level[2].trim()
      values.levels.set(category, (values.levels.get(category) ?? 0) + +level[1])
      continue
    }
    const pool = /^([+-]?\d+) to (?:maximum (life|mana|spirit)|(spirit))$/.exec(text)
    if (pool) {
      const key = (pool[2] || pool[3]) as 'life' | 'mana' | 'spirit'
      values[key] = (values[key] ?? 0) + +pool[1]
      continue
    }
    const rate = /^(\d+(?:\.\d+)?)% (increased|reduced) (?:(movement|cast|attack) speed|(spell) damage)$/.exec(text)
    if (rate) {
      const key = (rate[3] || rate[4]) as 'movement' | 'cast' | 'attack' | 'spell'
      values[key] = (values[key] ?? 0) + +rate[1] * (rate[2] === 'increased' ? 1 : -1)
    }
  }
  if (!simulated) {
    Object.assign(values.attr, item.attributes)
    Object.assign(values.res, item.resistances)
    if (item.spirit !== undefined) values.spirit = item.spirit
  } else if (item.spirit !== undefined) {
    // Retain base Spirit on sceptres, changing only the simulated flat bonus.
    const originalBonus = originalMods(item).reduce((sum, mod) => {
      const match = /^([+-]?\d+) to (?:maximum )?spirit$/i.exec(mod)
      return sum + (match ? +match[1] : 0)
    }, 0)
    values.spirit = item.spirit - originalBonus + (values.spirit ?? 0)
  }
  return values
}

/** A general bonus applies to a specific skill category, never the reverse. */
export function skillLevels(values: GearMeasures, label: string): number | undefined {
  const wanted = /level of (?:all )?([a-z ]*?)skills?\b/i.exec(label.toLowerCase())?.[1]?.trim().split(' ') ?? []
  let sum: number | undefined
  for (const [category, level] of values.levels) {
    if (category && !category.split(' ').every(tag => wanted.includes(tag))) continue
    sum = (sum ?? 0) + level
  }
  return sum
}

const names = { fire: 'Fire', cold: 'Cold', lightning: 'Lightning', chaos: 'Chaos' }

/** Only changed numbers are shown. Unknown baselines and unidentified equipment aren't zero rolls. */
export function gearChanges(
  item: ParsedEquipment,
  current: GearMeasures,
  equipped?: ParsedEquipment,
  prior?: GearMeasures
): GearChange[] {
  if (item.unidentified || equipped?.unidentified) return []
  const rows: GearChange[] = []
  const addRow = (label: string, from?: number, to?: number, unit?: '%') => {
    if ((from ?? 0) === (to ?? 0)) return
    const after = to ?? 0
    const row: GearChange = { label, after }
    if (unit) row.unit = unit
    if (equipped) {
      row.before = from ?? 0
      row.delta = Math.round((after - row.before) * 100) / 100
    }
    rows.push(row)
  }

  const oldWeapon = equipped?.weaponDps
  const weapon = item.weaponDps
  if (weapon && (!equipped || oldWeapon)) {
    addRow('Weapon DPS', oldWeapon?.total, weapon.total)
    addRow('Physical DPS', oldWeapon?.physical, weapon.physical)
    addRow('Elemental DPS', oldWeapon?.elemental, weapon.elemental)
    addRow('Chaos DPS', oldWeapon?.chaos, weapon.chaos)
    addRow('Attacks / sec', oldWeapon?.aps, weapon.aps)
    if (!equipped || (weapon.critChance !== undefined && oldWeapon?.critChance !== undefined))
      addRow('Weapon crit', oldWeapon?.critChance, weapon.critChance, '%')
  }
  for (const key of new Set([...current.levels.keys(), ...(prior?.levels.keys() ?? [])])) {
    const title = key ? key.charAt(0).toUpperCase() + key.slice(1) : 'All'
    addRow(title + ' skills', prior?.levels.get(key), current.levels.get(key))
  }
  addRow('Spirit', prior?.spirit, current.spirit)
  addRow('Maximum life', prior?.life, current.life)
  addRow('Maximum mana', prior?.mana, current.mana)
  addRow('Movement speed', prior?.movement, current.movement, '%')
  addRow('Energy shield', equipped?.defences?.energyShield, item.defences?.energyShield)
  addRow('Armour', equipped?.defences?.armour, item.defences?.armour)
  addRow('Evasion', equipped?.defences?.evasion, item.defences?.evasion)
  addRow('Block', equipped?.defences?.block, item.defences?.block, '%')
  for (const key of elements) {
    addRow(names[key] + ' res.', prior?.res[key], current.res[key], '%')
    addRow('Max ' + key + ' res.', prior?.maxRes[key], current.maxRes[key], '%')
  }
  addRow('Strength', prior?.attr.str, current.attr.str)
  addRow('Dexterity', prior?.attr.dex, current.attr.dex)
  addRow('Intelligence', prior?.attr.int, current.attr.int)
  addRow('Spell damage', prior?.spell, current.spell, '%')
  addRow('Cast speed', prior?.cast, current.cast, '%')
  addRow('Attack speed', prior?.attack, current.attack, '%')
  addRow('Sockets', equipped?.sockets, item.sockets)
  return rows
}

// A paste can include a second, unreadable roll for a stat already measured.
// Use the shared matcher to identify affected keys only. Never add the placeholder to a total.
export function completeMeasures(item: ParsedEquipment) {
  const values = measureGear(item)
  const unread = values.mods.flatMap(line => {
    const roll = /^([+#?\d-][^%\s]*)(%?\s+.+)$/.exec(line.replace(/\s+\((?:rune|implicit|crafted|augmented|enchant|fractured|desecrated)\)$/i, ''))
    return roll && !/^[+-]?\d+(?:\.\d+)?$/.test(roll[1]) ? ['0' + roll[2]] : []
  })
  if (!unread.length) return values
  const affected = measureGear({ ...item, spirit: undefined }, unread)
  for (const key of ['life', 'mana', 'spirit', 'movement', 'attack', 'cast', 'spell'] as const) {
    if (affected[key] !== undefined) delete values[key]
  }
  for (const group of ['attr', 'res', 'maxRes'] as const) {
    for (const key of Object.keys(affected[group])) Reflect.deleteProperty(values[group], key)
  }
  for (const key of affected.levels.keys()) values.levels.delete(key)
  return values
}

// The clipboard parser defaults omitted socket and damage properties to zero
// and sums any readable ranges. Check the original properties for completeness.
export function completeProperties(item: ParsedEquipment) {
  const weapon = item.weaponDps
  let sockets: number | undefined = item.sockets || undefined
  let aps = weapon?.aps
  let nonzero = false
  const seen = new Set<string>()
  const unread = new Set<string>()
  for (const raw of item.raw.split(/\r\n?|\n/)) {
    const line = raw.trim().toLowerCase().replace(/\s*\((?:augmented|fire|cold|lightning|physical|chaos)\)/g, '')
    if (line.startsWith('sockets:')) {
      sockets = /^sockets:\s*(?:\d+|[srgbwao](?:[-\s]+[srgbwao])*)$/.test(line) ? item.sockets : undefined
      continue
    }
    if (line.startsWith('attacks per second:')) {
      const rate = /^attacks per second:\s*(\d+(?:\.\d+)?)$/.exec(line)
      aps = rate && Number.isFinite(+rate[1]) && +rate[1] > 0 ? +rate[1] : undefined
      continue
    }
    const damage = /^(physical|chaos|elemental|fire|cold|lightning) damage:\s*(.*)$/.exec(line)
    if (!damage) continue
    const kind = ['fire', 'cold', 'lightning'].includes(damage[1]) ? 'elemental' : damage[1]
    seen.add(kind)
    for (const range of damage[2].split(',')) {
      const pair = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/.exec(range.trim())
      if (!pair || !Number.isFinite(+pair[2]) || +pair[1] > +pair[2]) unread.add(kind)
      else if (+pair[2] > 0) nonzero = true
    }
  }
  // The parser omits weaponDps when all readable ranges are zero. Check unread
  // ranges per component below, and across all components for the total.
  const zero = aps && seen.size && !nonzero ? 0 : undefined
  const component = (key: 'physical' | 'elemental' | 'chaos') => {
    if (!aps || unread.has(key)) return
    return seen.has(key) ? weapon?.[key] ?? zero : weapon?.[key] || undefined
  }
  return {
    sockets, aps, critChance: weapon?.critChance,
    total: aps && !unread.size ? weapon?.total ?? zero : undefined,
    physical: component('physical'), elemental: component('elemental'), chaos: component('chaos')
  }
}
