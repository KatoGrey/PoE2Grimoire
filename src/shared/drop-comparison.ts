import { measureGear } from '../main/poe2/gear-measures'
import { copiedItem } from './comparables'
import type { GearChange } from './gear-comparison'
import { GEAR_SLOT_KEYS, type BubblePayload, type GearSlotKey, type ParsedEquipment } from './poe2-types'

export interface DropSelection {
  a?: string
  b?: string
  slot?: GearSlotKey
}

type DropRow = Omit<GearChange, 'after'> & { after?: number }
type Modifier = { source: string; text: string }

function modifiers(item: ParsedEquipment): Modifier[] {
  const buckets = [
    ['Implicit', item.implicits], ['Explicit', item.explicits], ['Fractured', item.fractured],
    ['Desecrated', item.desecrated], ['Enchant', item.enchants], ['Rune', item.runes]
  ] as const
  return buckets.flatMap(([source, lines]) => lines.map(text => ({ source, text })))
}

const lineKey = ({ source, text }: Modifier) => source + ' ' + text.trim().replace(/\s+/g, ' ').toLowerCase()

// A paste can include a second, unreadable roll for a stat already measured.
// Use the shared matcher to identify affected keys only. Never add the placeholder to a total.
function completeMeasures(item: ParsedEquipment) {
  const values = measureGear(item)
  const unread = values.mods.flatMap(line => {
    const roll = /^([+#?\d-][^%\s]*)(%?\s+.+)$/.exec(line)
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
function properties(item: ParsedEquipment) {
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

function dropFor(check: BubblePayload) {
  if (check.source === 'hover') return
  const item = copiedItem(check)
  if (item?.kind !== 'equipment' || item.unidentified || !item.slotCandidates.length) return
  const { id, source, at } = check
  const icon = check.kind === 'inlay' ? check.hint.icon : check.icon
  return { id, source, at, item, icon, lines: modifiers(item), league: check.price?.league, properties: properties(item) }
}

type Drop = NonNullable<ReturnType<typeof dropFor>>

// Asking price, clipboard decorations and the order of lines don't make a second item.
function recentDrops(checks: BubblePayload[], selection: DropSelection) {
  const seen = new Map<string, Drop>()
  for (const check of checks) {
    const drop = dropFor(check)
    if (!drop) continue
    const { item, lines, id } = drop
    const { armour, energyShield, evasion, block } = item.defences ?? {}
    const key = JSON.stringify([
      item.slotCandidates, item.name, item.baseType, item.rarity, item.ilvl, item.quality,
      item.corrupted, item.mirrored, drop.properties, armour, energyShield, evasion, block,
      item.spirit, item.requirements.level,
      lines.map(lineKey).sort()
    ])
    if (!seen.has(key) || id === selection.a || id === selection.b) seen.set(key, drop)
  }
  return [...seen.values()]
}

function compatible(a: Drop, b: Drop) {
  return a.id !== b.id && a.item.slotCandidates.some(slot => b.item.slotCandidates.includes(slot))
}

// History is newest first. Prefer the newest comparable drop as B, with the previous one as A.
function baseline(drops: Drop[]): Drop | undefined {
  for (const b of drops) {
    const a = drops.find(other => compatible(other, b))
    if (a) return a
  }
  return drops[0]
}

function uniqueLines(a: Modifier[], b: Modifier[]) {
  const counts = new Map<string, number>()
  for (const line of b) counts.set(lineKey(line), (counts.get(lineKey(line)) ?? 0) + 1)
  return a.filter(line => {
    const key = lineKey(line)
    const remaining = counts.get(key) ?? 0
    if (!remaining) return true
    counts.set(key, remaining - 1)
    return false
  })
}

// Unlike a recorded gear verdict, these two copies may both be incomplete.
// A missing roll stays unknown, even when we have a value for the other item.
function readings({ item: a, properties: from }: Drop, { item: b, properties: to }: Drop): DropRow[] {
  const first = completeMeasures(a)
  const second = completeMeasures(b)
  const rows: DropRow[] = []
  const add = (label: string, before?: number, after?: number, unit?: '%') => {
    if (!Number.isFinite(before)) before = undefined
    if (!Number.isFinite(after)) after = undefined
    if (before === undefined && after === undefined) return
    const row: DropRow = { label, before, after, unit }
    if (before !== undefined && after !== undefined) row.delta = Math.round((after - before) * 100) / 100
    rows.push(row)
  }

  add('Weapon DPS', from.total, to.total)
  add('Physical DPS', from.physical, to.physical)
  add('Elemental DPS', from.elemental, to.elemental)
  add('Chaos DPS', from.chaos, to.chaos)
  add('Attacks / sec', from.aps, to.aps)
  add('Weapon crit', from.critChance, to.critChance, '%')
  for (const key of new Set([...first.levels.keys(), ...second.levels.keys()])) {
    const title = key ? key.charAt(0).toUpperCase() + key.slice(1) : 'All'
    add(title + ' skills', first.levels.get(key), second.levels.get(key))
  }
  add('Spirit', first.spirit, second.spirit)
  add('Maximum life', first.life, second.life)
  add('Maximum mana', first.mana, second.mana)
  add('Movement speed', first.movement, second.movement, '%')
  add('Energy shield', a.defences?.energyShield, b.defences?.energyShield)
  add('Armour', a.defences?.armour, b.defences?.armour)
  add('Evasion', a.defences?.evasion, b.defences?.evasion)
  add('Block', a.defences?.block, b.defences?.block, '%')
  for (const key of ['fire', 'cold', 'lightning', 'chaos'] as const) {
    add(key[0].toUpperCase() + key.slice(1) + ' res.', first.res[key], second.res[key], '%')
    add('Max ' + key + ' res.', first.maxRes[key], second.maxRes[key], '%')
  }
  add('Strength', first.attr.str, second.attr.str)
  add('Dexterity', first.attr.dex, second.attr.dex)
  add('Intelligence', first.attr.int, second.attr.int)
  add('Spell damage', first.spell, second.spell, '%')
  add('Cast speed', first.cast, second.cast, '%')
  add('Attack speed', first.attack, second.attack, '%')
  add('Sockets', from.sockets, to.sockets)
  return rows
}

export function compareDrops(checks: BubblePayload[], selection: DropSelection = {}) {
  const drops = recentDrops(checks, selection)
  const a = selection.a === undefined ? baseline(drops) : drops.find(drop => drop.id === selection.a)
  const alternatives = a ? drops.filter(drop => compatible(a, drop)) : []
  const b = selection.b === undefined ? alternatives[0] : alternatives.find(drop => drop.id === selection.b)
  const slots = GEAR_SLOT_KEYS.filter(slot =>
    a?.item.slotCandidates.includes(slot) && b?.item.slotCandidates.includes(slot)
  )
  const slot = selection.slot === undefined && slots.length === 1
    ? slots[0] : slots.find(key => key === selection.slot)
  const stale = (selection.a !== undefined && !a) || (selection.b !== undefined && !b) ||
    (selection.slot !== undefined && !slot)
  return {
    drops, a, b, alternatives, slots, slot, stale,
    rows: a && b && slot ? readings(a, b) : [],
    onlyA: a && b && slot ? uniqueLines(a.lines, b.lines) : [],
    onlyB: a && b && slot ? uniqueLines(b.lines, a.lines) : []
  }
}
