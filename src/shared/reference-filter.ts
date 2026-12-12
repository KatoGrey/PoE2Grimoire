import type { AnointRecipe } from './poe2-types'
import type { AnointCatalogEntry, RuneCatalogEntry } from './reference-types'

export function matchingRecipe(entry: AnointCatalogEntry, selected: string[], mode: 'reverse' | 'exact') {
  if (entry.emotions.length !== 3 || selected.length < 3) return false
  if (mode === 'exact') return selected.length === 3 && entry.emotions.every((e, i) => e.id === selected[i])
  // Remove one occurrence at a time. A triple of the same emotion consumes three.
  const remaining = [...selected]
  return entry.emotions.every(({ id }) => {
    const index = remaining.indexOf(id)
    if (index < 0) return false
    remaining.splice(index, 1)
    return true
  })
}

export function amuletTargetKey(entries: AnointCatalogEntry[], target?: AnointRecipe) {
  if (!target) return
  const name = target.passiveName.trim().toLowerCase()
  const recipe = target.emotions.map((e) => e.trim().toLowerCase())
  const matches = entries.filter((e) => {
    if (e.passiveName.toLowerCase() !== name) return false
    if (!recipe.length) return true
    return recipe.length === 3 && e.emotions.every((o, i) =>
      o.id.toLowerCase() === recipe[i] || o.name.toLowerCase() === recipe[i]
    )
  })
  // Strike True and Devastation each occur twice with different effects.
  return matches.length === 1 ? matches[0].passiveKey : undefined
}

export const RUNE_SLOTS = ['All', 'Armour', 'Martial Weapon', 'Wand or Staff', 'Sceptre'] as const
export type SlotTab = (typeof RUNE_SLOTS)[number]

// Exact category keys from soul_core_stat_categories. Quarterstaff is a
// Warstaff, while Caster Weapon covers wands, staves and sceptres.
const caster = ['Caster Weapon', 'Martial Or Caster Weapon']
const slotGroups = {
  Armour: new Set([
    'Armour', 'Body Armour', 'Helmet', 'Gloves', 'Boots', 'Focus', 'Shield', 'Buckler',
    'Buckler or Targe', 'Shield or Buckler', 'Non-parrying Shields'
  ]),
  'Martial Weapon': new Set([
    'Martial Weapon', 'Martial Or Caster Weapon', 'Martial Weapon Wand or Staff', 'Two Handed Weapon',
    'One Hand Mace', 'Two Hand Mace', 'Bow', 'Crossbow', 'Spear', 'Quarterstaff', 'Talisman', 'Dagger',
    'Sword', 'One Hand Sword', 'Two Hand Sword', 'Trap', 'Quarterstaff or Spear', 'Maces or Talisman',
    'Crossbow Bow or Spear', 'One Hand Mace or Quarterstaff'
  ]),
  'Wand or Staff': new Set([
    ...caster, 'Wand or Staff', 'Wand', 'Staff', 'Martial Weapon Wand or Staff', 'Two Handed Weapon'
  ]),
  Sceptre: new Set([...caster, 'Sceptre'])
}

export function runeFitsSlot(slot: string, tab: SlotTab): boolean {
  return tab === 'All' || slot === 'All' || slotGroups[tab].has(slot)
}

export function runeLimitLabel(limit: NonNullable<RuneCatalogEntry['limit']>) {
  const group = limit.group === 'AncientAugment' ? 'Ancient Augment'
    : limit.group === 'AldursLegacyLimit1' ? "Aldur's Legacy" : ''
  return 'Limit ' + limit.count + (group ? ' · ' + group : '')
}
