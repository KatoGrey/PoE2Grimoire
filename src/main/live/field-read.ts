import { GEAR_SLOT_LABELS } from '@shared/poe2-types'
import type { FieldRead } from '@shared/field-read'
import { checkGoals, eligibleSlots } from '../poe2/item-verdict'
import { gearChanges, completeMeasures } from '@shared/gear-measures'
import { resolveSlotCandidates } from '../poe2/clipboard-parser'
import { gearColumn, readGearTooltip } from './field-measures'
import { evaluateOcrGearMods } from './ocr-intelligence'
import type { InlayHint, ParsedEquipment, GearSlotKey, Poe2GearItem, PriorityStat } from '@shared/poe2-types'
import type { TextLine } from './hover'

export { readGearTooltip }

export interface GearContext {
  gear: Poe2GearItem[]
  goals?: (slot: GearSlotKey) => PriorityStat[]
  equipped?: Partial<Record<GearSlotKey, ParsedEquipment>>
  cloud: boolean
  canCopy?: boolean
  cached?: boolean
  knownBase?: (name: string) => boolean
}
type Base = { name: string; itemClass?: string; icon?: string }

/** Magic names include a prefix, a suffix, or both. Never guess a partial
 * name from prose, a cached ground label, or a lone stat. */
function affixedBase(raw: string, known: (text: string) => boolean) {
  const text = raw.trim()
  if (text.length > 78 || !/^[a-z][a-z'’ -]+$/i.test(text)) return
  const prefix = text.replace(/\s+of\s+(?:[a-z'’-]+\s+){0,3}[a-z'’-]+$/i, '')
  const stripped = prefix.replace(/^[a-z'’-]+\s+/i, '')
  return [prefix, stripped].find(name => name !== text && name.length > 3 && known(name))
}

function equipmentTitle(known: (text: string) => boolean) {
  return (text: string) => known(text) || !!affixedBase(text, known)
}

export function magicBase(title: TextLine, lines: TextLine[], known: (text: string) => boolean) {
  const candidate = affixedBase(title.text, known)
  if (!candidate) return
  const property = /^(?:requires|requirements|item level|quality|energy shield|armour|evasion(?: rating)?|physical damage|attacks per second|spirit)\s*:?\s*(?:level\s*)?\+?\d/i
  if (gearColumn(title, lines, equipmentTitle(known)).slice(0, 8).some(line => property.test(line.text.trim()))) return candidate
}

function targetFor(gear: Poe2GearItem | undefined, item: ParsedEquipment) {
  if (!gear || item.unidentified) return { guide: [] }
  const priority = gear.priority.required.length + gear.priority.optional.length
  const sample = !priority && gear.rarity !== 'unique' ? gear.explicits : []
  if (!priority && !sample.length) return { guide: [] }
  const target = priority ? gear : {
    ...gear, priority: { required: [], optional: sample.map((label, rank) => ({ id: label, label, rank, required: false })) }
  }
  const match = evaluateOcrGearMods(item.baseType, target, item)
  const labels = match ? [...match.matchedRequired, ...match.matchedOptional].map(p => {
    const name = p.label.replace(/^[+-]?(?:#|\d+(?:\.\d+)?)?%?\s*(?:to\s+)?/i, '').trim()
    return name.charAt(0).toUpperCase() + name.slice(1)
  }) : []
  const basis: FieldRead['basis'] = priority ? 'priority' : 'example'
  return { basis, guide: [...new Set(labels)].slice(0, 3) }
}

function rowRank(label: string) {
  if (label === 'Weapon DPS' || label.endsWith(' skills')) return 0
  if (/speed|life|spirit/i.test(label)) return 1
  if (/res\.|spell damage/i.test(label)) return 2
  if (/^Increased |chance|accuracy/i.test(label)) return 4
  return 3
}

/** A glance card is deliberately separate from the copied-item verdict. Never
 * turn an unobserved mod into a loss, a failed requirement or a sale price. */
export function gearHint(base: Base, title: TextLine, lines: TextLine[], context: GearContext): InlayHint | undefined {
  const boundary = context.knownBase && equipmentTitle(context.knownBase)
  const { item, rows, incomplete } = readGearTooltip(title, context.cached ? [] : lines, boundary)
  item.baseType = item.name = base.name
  item.itemClass = base.itemClass ?? ''
  item.slotCandidates = resolveSlotCandidates(item.itemClass)
  const slots = eligibleSlots(item, context.gear)
  if (!slots.length) return
  const candidates = slots.map(slot => {
    const gear = context.gear.find(g => g.slot === slot)
    const goalList = context.goals?.(slot) ?? []
    const goals = checkGoals(goalList, item)
    const target = targetFor(gear, item)
    const equipped = context.equipped?.[slot]
    // Prefer the same base, then personal targets and observed guide matches.
    const weight = Number(gear?.baseType === base.name || gear?.name === base.name) * 8 +
      (goals.length ? 16 : 0) + goals.filter(g => g.met).length * 4 +
      target.guide.length + Number(!!gear?.name) + Number(!!equipped)
    return { slot, gear, goals, ...target, equipped, weight }
  }).sort((a,b) => b.weight - a.weight)
  const { slot, gear, goals, basis, guide, equipped } = candidates[0]
  const name = gear?.name || gear?.baseType
  if (!rows.length && !name && !goals.length && !item.unidentified && !guide.length) return
  const field: FieldRead = {
    status: item.unidentified ? 'hidden' : rows.length || guide.length ? 'values' : 'label',
    rows: [], incomplete, goals: item.unidentified ? [] : goals, basis, guide, cloud: context.cloud, canCopy: context.canCopy,
    cached: context.cached
  }
  if (!incomplete && equipped && !equipped.unidentified && !item.unidentified) {
    const saved = gearChanges(equipped, completeMeasures(equipped))
    for (const row of rows) {
      const old = saved.find(g => g.label === row.label && g.unit === row.unit)
      if (old && old.after !== row.value) {
        row.delta = Math.round(100 * (row.value - old.after)) / 100
        field.compared = equipped.name || equipped.baseType
      }
    }
  }
  field.rows = rows.sort((a,b) => rowRank(a.label) - rowRank(b.label))
  const other = candidates.find(c => c.slot !== slot && c.goals.length)
  if (other) field.alternate = GEAR_SLOT_LABELS[other.slot]
  const caption = GEAR_SLOT_LABELS[slot] + (name ? ' · Guide ' + name : '')
  return {
    name: base.name, icon: base.icon, caption, field,
    tone: basis === 'priority' && guide.length >= 2 ? 'good' : undefined,
    detail: gear?.notes?.trim() || undefined
  }
}
