import type { ParsedEquipment, Poe2GearItem, PriorityStat } from './poe2-types'
import type { EssenceCatalogEntry } from './reference-types'

const fixedSlots: Partial<Record<Poe2GearItem['slot'], string>> = {
  Helm: 'Helmet',
  BodyArmour: 'Body Armour',
  Gloves: 'Gloves',
  Boots: 'Boots',
  Amulet: 'Amulet',
  Ring: 'Ring',
  Ring2: 'Ring',
  Belt: 'Belt'
}

/** Build options describe a clean crafting base. Pasted items carry their actual rolls. */
export function craftTemplate(gear: Poe2GearItem): ParsedEquipment {
  const unique = gear.rarity === 'unique'
  return {
    kind: 'equipment',
    raw: '',
    itemClass: gear.itemClass || fixedSlots[gear.slot] || 'Unknown class',
    rarity: unique ? 'unique' : 'normal',
    name: unique ? gear.name : gear.baseType || gear.name,
    baseType: gear.baseType || gear.name,
    slotCandidates: [gear.slot],
    quality: unique ? (gear.quality ?? 0) : 0,
    sockets: unique ? (gear.sockets ?? 0) : 0,
    runes: [],
    enchants: [],
    requirements: {},
    implicits: [...gear.implicits],
    explicits: unique ? [...gear.explicits] : [],
    fractured: [],
    desecrated: [],
    corrupted: unique && Boolean(gear.corrupted)
  }
}

function classKey(raw: string) {
  return raw
    .toLowerCase()
    .trim()
    .replace(/\bfoci\b/g, 'focus')
    .replace(/\bstaves\b/g, 'staff')
    .replace(/\bquarterstaves\b/g, 'warstaff')
    .replace(/\bquarterstaffs?\b/g, 'warstaff')
    .replace(/\bhanded\b/g, 'hand')
    .replace(/\btraps?\b/g, 'traptool')
    .replace(/[^a-z0-9]/g, '')
    .replace(/(?<!s)s$/, '')
}

/** Only trust class and stat identities supplied by the catalog. An overlapping
 * word (life leech vs maximum life) or a similar item class is insufficient. */
export function matchEssence(
  item: ParsedEquipment,
  priorities: PriorityStat[],
  catalog: EssenceCatalogEntry[]
) {
  if ((item.rarity !== 'magic' && item.rarity !== 'rare') || item.corrupted || item.mirrored) return
  const target = classKey(item.itemClass)
  if (!target) return
  const eligible = catalog.filter((e) => e.targetRarity === item.rarity)
  const rank = (candidate: EssenceCatalogEntry) =>
    /^Greater /.test(candidate.name) ? 2 : /^Lesser /.test(candidate.name) ? 0 : 1
  eligible.sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name))
  for (const p of priorities) {
    if (!p.id) continue
    for (const essence of eligible) {
      const effect = essence.modEffects.find(
        (e) => e.statIds?.includes(p.id) && e.itemClasses.some((c) => classKey(c) === target)
      )
      if (effect) return { essence, statSummary: effect.statSummary, targetLabel: p.label }
    }
  }
}
