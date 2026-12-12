import type { ParsedEquipment, Poe2GearItem, PriorityStat } from './poe2-types'
import type { EssenceCatalogEntry } from './reference-types'

const FIXED_SLOT_ITEM_CLASS: Partial<Record<Poe2GearItem['slot'], string>> = {
  Helm: 'Helmets',
  BodyArmour: 'Body Armours',
  Gloves: 'Gloves',
  Boots: 'Boots',
  Amulet: 'Amulets',
  Ring: 'Rings',
  Ring2: 'Rings',
  Belt: 'Belts',
  Flask1: 'Flasks',
  Flask2: 'Flasks',
  Charm1: 'Charms',
  Charm2: 'Charms',
  Charm3: 'Charms'
}

/**
 * Infer a PoE 2 `itemClass` for a build gear template. Fixed non-weapon/offhand
 * slots return their slot class immediately so names like `"Energy Shield Body Armour"`
 * or `"Spiked Gloves"` can never be misclassified by weapon/offhand base patterns.
 */
export function inferTemplateItemClass(
  gear: Pick<Poe2GearItem, 'slot' | 'slotLabel' | 'baseType' | 'name'>
): string {
  const fixed = FIXED_SLOT_ITEM_CLASS[gear.slot]
  if (fixed) return fixed

  const base = (gear.baseType?.trim() || gear.name || '').toLowerCase()
  if (/\bcrossbows?\b/.test(base)) return 'Crossbows'
  if (/\b(?:short|long|recurve|composite|warden|zealot|dualstring)?bows?\b/.test(base)) return 'Bows'
  if (/\b(?:quartersta(?:ff|ves)|warsta(?:ff|ves))\b/.test(base)) return 'Quarterstaves'
  if (/\b(?:staff|staves)\b/.test(base)) return 'Staves'
  if (/\b(?:great(?:hammer|maul|mace|club)|two[\s-]?hand(?:ed)?\s+maces?|mauls?|hammers?)\b/.test(base)) {
    return 'Two Hand Maces'
  }
  if (/\bsceptres?\b/.test(base)) return 'Sceptres'
  if (/\b(?:maces?|clubs?|morningstars?)\b/.test(base)) return 'One Hand Maces'
  if (/\b(?:greatswords?|two[\s-]?hand(?:ed)?\s+swords?)\b/.test(base)) return 'Two Hand Swords'
  if (/\b(?:swords?|blades?|rapiers?|scimitars?)\b/.test(base)) return 'One Hand Swords'
  if (/\b(?:greataxes?|two[\s-]?hand(?:ed)?\s+axes?)\b/.test(base)) return 'Two Hand Axes'
  if (/\b(?:axes?|hatchets?|cleavers?)\b/.test(base)) return 'One Hand Axes'
  if (/\b(?:daggers?|dirks?|kris|knives|knife)\b/.test(base)) return 'Daggers'
  if (/\bclaws?\b/.test(base)) return 'Claws'
  if (/\b(?:spears?|lances?|pikes?|halberds?|glaives?)\b/.test(base)) return 'Spears'
  if (/\bflails?\b/.test(base)) return 'Flails'
  if (/\btalismans?\b/.test(base)) return 'Talismans'
  if (/\bwands?\b/.test(base)) return 'Wands'
  if (/\bquivers?\b/.test(base)) return 'Quivers'
  if (/\bbucklers?\b/.test(base)) return 'Bucklers'
  if (/\b(?:shields?|targes?|aegis)\b/.test(base)) return 'Shields'
  if (/\b(?:focus|foci)\b/.test(base)) return 'Foci'

  return 'Unknown class'
}


/** Build options describe a clean crafting base. Pasted items carry their actual rolls. */
export function craftTemplate(gear: Poe2GearItem): ParsedEquipment {
  const unique = gear.rarity === 'unique'
  return {
    kind: 'equipment',
    raw: '',
    itemClass: gear.itemClass?.trim() || inferTemplateItemClass(gear),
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
