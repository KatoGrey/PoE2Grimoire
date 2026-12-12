// Pure Path of Exile 2 Reference Data Indexer (Liquid Emotion Anoints, Runes/Soul Cores, Essences, Omens).
// Zero Node or Electron runtime imports so it can be shared and unit-tested cleanly.

import type {
  AnointCatalogEntry,
  EmotionCatalogEntry,
  EssenceCatalogEntry,
  EssenceModEffect,
  OmenCatalogEntry,
  OmenCategory,
  ReferenceCatalog,
  RuneCatalogEntry,
  RuneEffectEntry
} from '@shared/reference-types'
import type { GameDataLookup } from './lookup'
import { passiveStats } from './passive-stats'

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const nonEmpty = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined
const finiteNum = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v)
    ? v
    : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))
      ? Number(v)
      : undefined

function stripMarkup(raw: string): string {
  return raw
    .replace(/\[(?:[^|\]]*\|)?([^\]]+)\]/g, '$1')
    .replace(/\r\n?/g, '\n')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function buildTileMap(iconsSection: unknown): Map<string, string> {
  const tiles = new Map<string, string>()
  if (!isObj(iconsSection)) return tiles
  for (const [k, v] of Object.entries(iconsSection)) {
    if (!Array.isArray(v) || !/^[\w/-]+$/.test(k)) continue
    const url =
      'https://assets-ng.maxroll.gg/poe2planner/game/items/' +
      k.replaceAll('/', '.') +
      '.webp?tiles=' +
      v.length
    v.forEach((leaf, i) => {
      if (typeof leaf === 'string') {
        tiles.set((k + '/' + leaf).toLowerCase(), url + '#tile=' + i)
      }
    })
  }
  return tiles
}

function collectKnownTranslationIds(translations: unknown): Set<string> {
  const ids = new Set<string>()
  if (!Array.isArray(translations)) return ids
  for (const name of ['passive_skill', 'global']) {
    const group = translations.find((x) => isObj(x) && x.name === name)
    const rows = isObj(group) && Array.isArray(group.data) ? group.data : []
    for (const row of rows) {
      if (!isObj(row) || !Array.isArray(row.ids)) continue
      for (const id of row.ids) {
        if (typeof id === 'string') ids.add(id)
      }
    }
  }
  return ids
}

function classifyOmen(id: string, name: string, summary: string): OmenCategory {
  const text = `${id} ${name} ${summary}`.toLowerCase()
  if (/onexalt|\bexaltation\b|exalted\s+orb/.test(text)) return 'exalt'
  if (/onchaos|onannul|\bwhittling\b|\berasure\b|\bannulment\b|\bchaotic\b|chaos\s+orb/.test(text)) {
    return 'chaos'
  }
  if (
    /onalchemy|onregal|onperfectessence|\balchemy\b|\bcoronation\b|\bcrystallisation\b|regal\s+orb/.test(
      text
    )
  ) {
    return 'alchemy'
  }
  if (/onvaal|\bcorruption\b|\bsanctification\b|\bputrefaction\b|vaal\s+orb/.test(text)) return 'vaal'
  if (
    /ondeath|onlowlife|\bamelioration\b|\brefreshment\b|\bresurgence\b|experience\s+loss|low\s+life/.test(
      text
    )
  ) {
    return 'survival'
  }
  return 'other'
}

function mapSoulCoreKind(
  rawType: unknown,
  id: string
): { kind: 'Rune' | 'SoulCore' | 'Talisman'; kindLabel: string } {
  if (typeof rawType === 'string') {
    const t = rawType.toLowerCase()
    if (t === 'rune') return { kind: 'Rune', kindLabel: 'Rune' }
    if (t === 'soulcore' || t === 'soul_core') return { kind: 'SoulCore', kindLabel: 'Soul Core' }
    if (t === 'idol') return { kind: 'Talisman', kindLabel: 'Idol' }
    if (t === 'abyssaleye') return { kind: 'Talisman', kindLabel: 'Abyssal Eye' }
    if (t === 'congealedmist') return { kind: 'Talisman', kindLabel: 'Congealed Mist' }
    return { kind: 'Talisman', kindLabel: 'Talisman' }
  }
  const leaf = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id
  if (/^Rune/i.test(leaf)) return { kind: 'Rune', kindLabel: 'Rune' }
  if (/^SoulCore/i.test(leaf)) return { kind: 'SoulCore', kindLabel: 'Soul Core' }
  return { kind: 'Talisman', kindLabel: 'Talisman' }
}

/* ------------------------------------------------------------------ */
/* Curated Core PoE 2 Fallback Reference Sets (No Cached Game Data)    */
/* ------------------------------------------------------------------ */

const FALLBACK_EMOTIONS: EmotionCatalogEntry[] = [
  { id: 'Metadata/Items/Currency/DistilledEmotion1', name: 'Diluted Liquid Ire', tier: 1 },
  { id: 'Metadata/Items/Currency/DistilledEmotion2', name: 'Diluted Liquid Guilt', tier: 2 },
  { id: 'Metadata/Items/Currency/DistilledEmotion3', name: 'Diluted Liquid Greed', tier: 3 },
  { id: 'Metadata/Items/Currency/DistilledEmotion4', name: 'Liquid Paranoia', tier: 4 },
  { id: 'Metadata/Items/Currency/DistilledEmotion5', name: 'Liquid Envy', tier: 5 },
  { id: 'Metadata/Items/Currency/DistilledEmotion6', name: 'Liquid Disgust', tier: 6 },
  { id: 'Metadata/Items/Currency/DistilledEmotion7', name: 'Liquid Despair', tier: 7 },
  { id: 'Metadata/Items/Currency/DistilledEmotion8', name: 'Concentrated Liquid Fear', tier: 8 },
  { id: 'Metadata/Items/Currency/DistilledEmotion9', name: 'Concentrated Liquid Suffering', tier: 9 },
  { id: 'Metadata/Items/Currency/DistilledEmotion10', name: 'Concentrated Liquid Isolation', tier: 10 }
]

const EMO = (tier: number): EmotionCatalogEntry =>
  FALLBACK_EMOTIONS[Math.max(0, Math.min(FALLBACK_EMOTIONS.length - 1, tier - 1))]

const FALLBACK_ANOINTS: AnointCatalogEntry[] = [
  {
    passiveKey: 'fallback_pure_power',
    passiveName: 'Pure Power',
    stats: ['2% increased Lightning Damage per 10 Intelligence'],
    anointOnly: false,
    emotions: [EMO(1), EMO(4), EMO(5)]
  },
  {
    passiveKey: 'fallback_wild_storm',
    passiveName: 'Wild Storm',
    stats: ['15% more Maximum Lightning Damage'],
    anointOnly: false,
    emotions: [EMO(3), EMO(5), EMO(7)]
  },
  {
    passiveKey: 'fallback_patient_barrier',
    passiveName: 'Patient Barrier',
    stats: ['60% increased Maximum Energy Shield', '20% slower start of Energy Shield Recharge'],
    anointOnly: false,
    emotions: [EMO(4), EMO(5), EMO(6)]
  },
  {
    passiveKey: 'fallback_polymathy',
    passiveName: 'Polymathy',
    stats: ['10% increased Attributes'],
    anointOnly: false,
    emotions: [EMO(5), EMO(7), EMO(8)]
  },
  {
    passiveKey: 'fallback_blur',
    passiveName: 'Blur',
    stats: ['20% increased Evasion Rating', '4% increased Movement Speed'],
    anointOnly: false,
    emotions: [EMO(2), EMO(4), EMO(5)]
  },
  {
    passiveKey: 'fallback_spaghettification',
    passiveName: 'Spaghettification',
    stats: [
      '3% increased Movement Speed',
      '29% increased Chaos Damage',
      '-13% to Chaos Resistance',
      '23% increased Light Radius'
    ],
    anointOnly: false,
    emotions: [EMO(6), EMO(8), EMO(9)]
  },
  {
    passiveKey: 'fallback_lightning_rod',
    passiveName: 'Lightning Rod',
    stats: ['30% increased Lightning Damage with Attack Skills', 'Lightning Damage with Non-Critical Hits is Lucky'],
    anointOnly: false,
    emotions: [EMO(4), EMO(6), EMO(8)]
  },
  {
    passiveKey: 'fallback_jack_of_all_trades',
    passiveName: 'Jack of all Trades',
    stats: ['2% increased Damage per 5 of your lowest Attribute'],
    anointOnly: false,
    emotions: [EMO(3), EMO(4), EMO(6)]
  },
  {
    passiveKey: 'fallback_arcane_intensity',
    passiveName: 'Arcane Intensity',
    stats: ['3% increased Spell Damage per 100 Maximum Mana'],
    anointOnly: false,
    emotions: [EMO(4), EMO(7), EMO(9)]
  },
  {
    passiveKey: 'fallback_heavy_frost',
    passiveName: 'Heavy Frost',
    stats: ['Hits ignore Elemental Resistances of Frozen Enemies', '20% increased Cold Damage'],
    anointOnly: false,
    emotions: [EMO(2), EMO(6), EMO(7)]
  },
  {
    passiveKey: 'fallback_deserts_scorn',
    passiveName: "Desert's Scorn",
    stats: [
      'Enemies in Ignited Ground take 25% increased Cold Damage',
      'Enemies in Chilled Ground take 25% increased Fire Damage'
    ],
    anointOnly: true,
    emotions: [EMO(5), EMO(8), EMO(10)]
  },
  {
    passiveKey: 'fallback_unstoppable_barrier',
    passiveName: 'Unstoppable Barrier',
    stats: ['20% increased Armour', '+1% to Maximum All Elemental Resistances'],
    anointOnly: false,
    emotions: [EMO(3), EMO(6), EMO(9)]
  }
]

const FALLBACK_RUNES: RuneCatalogEntry[] = [
  {
    id: 'Metadata/Items/SoulCores/RuneFireLesser',
    name: 'Lesser Desert Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 5,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 4 to 7 Fire Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 10% of Damage as Extra Fire Damage'] },
      { slot: 'Armour', stats: ['+10% to Fire Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneFire',
    name: 'Desert Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 31,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 7 to 11 Fire Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 14% of Damage as Extra Fire Damage'] },
      { slot: 'Armour', stats: ['+14% to Fire Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneFireGreater',
    name: 'Greater Desert Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 52,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 13 to 20 Fire Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 18% of Damage as Extra Fire Damage'] },
      { slot: 'Armour', stats: ['+18% to Fire Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneFirePerfect',
    name: 'Perfect Desert Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 65,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 18 to 28 Fire Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 22% of Damage as Extra Fire Damage'] },
      { slot: 'Armour', stats: ['+22% to Fire Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneColdLesser',
    name: 'Lesser Glacial Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 5,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 4 to 6 Cold Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 10% of Damage as Extra Cold Damage'] },
      { slot: 'Armour', stats: ['+10% to Cold Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneCold',
    name: 'Glacial Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 31,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 6 to 10 Cold Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 14% of Damage as Extra Cold Damage'] },
      { slot: 'Armour', stats: ['+14% to Cold Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneColdGreater',
    name: 'Greater Glacial Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 52,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 12 to 18 Cold Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 18% of Damage as Extra Cold Damage'] },
      { slot: 'Armour', stats: ['+18% to Cold Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneColdPerfect',
    name: 'Perfect Glacial Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 65,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 16 to 24 Cold Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 22% of Damage as Extra Cold Damage'] },
      { slot: 'Armour', stats: ['+22% to Cold Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneLightningLesser',
    name: 'Lesser Storm Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 5,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 1 to 12 Lightning Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 10% of Damage as Extra Lightning Damage'] },
      { slot: 'Armour', stats: ['+10% to Lightning Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneLightning',
    name: 'Storm Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 31,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 1 to 20 Lightning Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 14% of Damage as Extra Lightning Damage'] },
      { slot: 'Armour', stats: ['+14% to Lightning Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneLightningGreater',
    name: 'Greater Storm Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 52,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 1 to 36 Lightning Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 18% of Damage as Extra Lightning Damage'] },
      { slot: 'Armour', stats: ['+18% to Lightning Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneLightningPerfect',
    name: 'Perfect Storm Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 65,
    effects: [
      { slot: 'Martial Weapon', stats: ['Adds 1 to 50 Lightning Damage'] },
      { slot: 'Wand or Staff', stats: ['Gain 22% of Damage as Extra Lightning Damage'] },
      { slot: 'Armour', stats: ['+22% to Lightning Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneStrengthLesser',
    name: 'Lesser Robust Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 5,
    effects: [{ slot: 'All', stats: ['+6 to Strength'] }]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneStrengthPerfect',
    name: 'Perfect Robust Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 65,
    effects: [{ slot: 'All', stats: ['+14 to Strength'] }]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneDexterityLesser',
    name: 'Lesser Adept Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 5,
    effects: [{ slot: 'All', stats: ['+6 to Dexterity'] }]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneDexterityPerfect',
    name: 'Perfect Adept Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 65,
    effects: [{ slot: 'All', stats: ['+14 to Dexterity'] }]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneIntelligenceLesser',
    name: 'Lesser Resolve Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 5,
    effects: [{ slot: 'All', stats: ['+6 to Intelligence'] }]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneIntelligencePerfect',
    name: 'Perfect Resolve Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 65,
    effects: [{ slot: 'All', stats: ['+14 to Intelligence'] }]
  },
  {
    id: 'Metadata/Items/SoulCores/RunePhysical',
    name: 'Iron Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 12,
    effects: [
      { slot: 'Martial Weapon', stats: ['20% increased Physical Damage'] },
      { slot: 'Armour', stats: ['20% increased Armour, Evasion and Energy Shield'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RunePhysicalGreater',
    name: 'Greater Iron Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 50,
    effects: [
      { slot: 'Martial Weapon', stats: ['25% increased Physical Damage'] },
      { slot: 'Armour', stats: ['25% increased Armour, Evasion and Energy Shield'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneLife',
    name: 'Body Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 16,
    effects: [
      { slot: 'Martial Weapon', stats: ['Leeches 2.5% of Physical Damage as Life'] },
      { slot: 'Armour', stats: ['+30 to maximum Life'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneMana',
    name: 'Mind Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 16,
    effects: [
      { slot: 'Martial Weapon', stats: ['Leeches 2% of Physical Damage as Mana'] },
      { slot: 'Armour', stats: ['+25 to maximum Mana'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneLifeRegen',
    name: 'Rebirth Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 20,
    effects: [
      { slot: 'Martial Weapon', stats: ['Gain 20 Life per Enemy Killed'] },
      { slot: 'Armour', stats: ['Regenerate 0.3% of Life per second'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneManaRegen',
    name: 'Inspiration Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 20,
    effects: [
      { slot: 'Martial Weapon', stats: ['Gain 16 Mana per Enemy Killed'] },
      { slot: 'Armour', stats: ['15% increased Mana Regeneration Rate'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneStun',
    name: 'Stone Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 24,
    effects: [
      { slot: 'Martial Weapon', stats: ['Causes 25% increased Stun Buildup'] },
      { slot: 'Armour', stats: ['+60 to Stun Threshold'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/RuneAccuracy',
    name: 'Vision Rune',
    kind: 'Rune',
    kindLabel: 'Rune',
    dropLevel: 24,
    effects: [
      { slot: 'Martial Weapon', stats: ['+80 to Accuracy Rating'] },
      { slot: 'Armour', stats: ['10% increased Life and Mana Recovery from Flasks'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/SoulCoreChaos',
    name: 'Soul Core of Tacati',
    kind: 'SoulCore',
    kindLabel: 'Soul Core',
    dropLevel: 55,
    effects: [
      { slot: 'Martial Weapon', stats: ['15% chance to Poison on Hit with this weapon'] },
      { slot: 'Armour', stats: ['+7% to Chaos Resistance'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/SoulCoreAllRes',
    name: 'Soul Core of Citaqualotl',
    kind: 'SoulCore',
    kindLabel: 'Soul Core',
    dropLevel: 60,
    effects: [
      { slot: 'Martial Weapon', stats: ['30% increased Elemental Damage with Attacks'] },
      { slot: 'Armour', stats: ['+5% to all Elemental Resistances'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/SoulCoreAttributes',
    name: 'Soul Core of Azcapa',
    kind: 'SoulCore',
    kindLabel: 'Soul Core',
    dropLevel: 65,
    effects: [
      { slot: 'Martial Weapon', stats: ['+15 to Spirit'] },
      { slot: 'Armour', stats: ['10% increased Rarity of Items found'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/SoulCoreStr',
    name: 'Soul Core of Atmohua',
    kind: 'SoulCore',
    kindLabel: 'Soul Core',
    dropLevel: 55,
    effects: [
      { slot: 'Martial Weapon', stats: ['Convert 20% of Requirements to Strength'] },
      { slot: 'Armour', stats: ['+10 to Strength'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/SoulCoreDex',
    name: 'Soul Core of Cholotl',
    kind: 'SoulCore',
    kindLabel: 'Soul Core',
    dropLevel: 55,
    effects: [
      { slot: 'Martial Weapon', stats: ['Convert 20% of Requirements to Dexterity'] },
      { slot: 'Armour', stats: ['+10 to Dexterity'] }
    ]
  },
  {
    id: 'Metadata/Items/SoulCores/SoulCoreInt',
    name: 'Soul Core of Zantipi',
    kind: 'SoulCore',
    kindLabel: 'Soul Core',
    dropLevel: 55,
    effects: [
      { slot: 'Martial Weapon', stats: ['Convert 20% of Requirements to Intelligence'] },
      { slot: 'Armour', stats: ['+10 to Intelligence'] }
    ]
  }
]

const FALLBACK_ESSENCES: EssenceCatalogEntry[] = [
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceLife',
    name: 'Essence of the Body',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Armour or Belt', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt'], statSummary: '+(50–69) to maximum Life' },
      { category: 'Jewellery', itemClasses: ['Ring', 'Amulet'], statSummary: '+(40–55) to maximum Life' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyPerfectEssenceLife',
    name: 'Perfect Essence of the Body',
    tier: 1,
    targetRarity: 'rare',
    modEffects: [
      { category: 'Armour or Belt', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt'], statSummary: '+(85–109) to maximum Life' },
      { category: 'Jewellery', itemClasses: ['Ring', 'Amulet'], statSummary: '+(65–84) to maximum Life' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceMana',
    name: 'Essence of the Mind',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Armour or Jewellery', itemClasses: ['Helmet', 'Gloves', 'Boots', 'Belt', 'Ring', 'Amulet'], statSummary: '+(45–65) to maximum Mana' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceDefences',
    name: 'Essence of Enhancement',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Armour', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Focus', 'TowerShield'], statSummary: '(35–55)% increased Armour, Evasion or Energy Shield' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceSpeed',
    name: 'Essence of Haste',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Boots', itemClasses: ['Boots'], statSummary: '(15–25)% increased Movement Speed' },
      { category: 'Weapons & Gloves', itemClasses: ['Gloves', 'Bow', 'Crossbow', 'Wand', 'Staff'], statSummary: '(10–16)% increased Attack or Cast Speed' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyPerfectEssenceSpeed',
    name: 'Perfect Essence of Haste',
    tier: 1,
    targetRarity: 'rare',
    modEffects: [
      { category: 'Boots', itemClasses: ['Boots'], statSummary: '(25–30)% increased Movement Speed' },
      { category: 'Weapons & Gloves', itemClasses: ['Gloves', 'Bow', 'Crossbow', 'Wand', 'Staff'], statSummary: '(17–22)% increased Attack or Cast Speed' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceFire',
    name: 'Essence of Flames',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Armour & Jewellery', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Ring', 'Amulet'], statSummary: '+(24–35)% to Fire Resistance' },
      { category: 'Weapons', itemClasses: ['Wand', 'Staff', 'Bow', 'Crossbow', 'One Hand Mace', 'Two Hand Mace'], statSummary: 'Added Fire Damage / increased Fire Damage' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyPerfectEssenceFire',
    name: 'Perfect Essence of Flames',
    tier: 1,
    targetRarity: 'rare',
    modEffects: [
      { category: 'Armour & Jewellery', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Ring', 'Amulet'], statSummary: '+(36–45)% to Fire Resistance' },
      { category: 'Weapons', itemClasses: ['Wand', 'Staff', 'Bow', 'Crossbow', 'One Hand Mace', 'Two Hand Mace'], statSummary: 'Added Fire Damage / increased Fire Damage' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceCold',
    name: 'Essence of Ice',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Armour & Jewellery', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Ring', 'Amulet'], statSummary: '+(24–35)% to Cold Resistance' },
      { category: 'Weapons', itemClasses: ['Wand', 'Staff', 'Bow', 'Crossbow', 'One Hand Mace', 'Two Hand Mace'], statSummary: 'Added Cold Damage / increased Cold Damage' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceLightning',
    name: 'Essence of Electricity',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Armour & Jewellery', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Ring', 'Amulet'], statSummary: '+(24–35)% to Lightning Resistance' },
      { category: 'Weapons', itemClasses: ['Wand', 'Staff', 'Bow', 'Crossbow', 'One Hand Mace', 'Two Hand Mace'], statSummary: 'Added Lightning Damage / increased Lightning Damage' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceChaos',
    name: 'Essence of Ruin',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Armour & Jewellery', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Ring', 'Amulet'], statSummary: '+(13–19)% to Chaos Resistance' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceAttributes',
    name: 'Essence of the Infinite',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Equipment', itemClasses: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Ring', 'Amulet'], statSummary: '+(16–24) to Strength, Dexterity or Intelligence' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssenceCaster',
    name: 'Essence of Sorcery',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Caster Weapons', itemClasses: ['Wand', 'Staff', 'Focus', 'Amulet'], statSummary: '(40–65)% increased Spell Damage / +Level of Spell Skills' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyPerfectEssenceCaster',
    name: 'Perfect Essence of Sorcery',
    tier: 1,
    targetRarity: 'rare',
    modEffects: [
      { category: 'Caster Weapons', itemClasses: ['Wand', 'Staff', 'Focus', 'Amulet'], statSummary: '(70–95)% increased Spell Damage / +Level of Spell Skills' }
    ]
  },
  {
    id: 'Metadata/Items/Currency/CurrencyEssencePhysical',
    name: 'Essence of Abrasion',
    tier: 0,
    targetRarity: 'magic',
    modEffects: [
      { category: 'Martial Weapons', itemClasses: ['Bow', 'Crossbow', 'One Hand Mace', 'Two Hand Mace', 'Warstaff', 'Spear'], statSummary: '(50–75)% increased Physical Damage' }
    ]
  }
]

const FALLBACK_OMENS: OmenCatalogEntry[] = [
  {
    id: 'Metadata/Items/Currency/OmenOnExaltAddPrefixes',
    name: 'Omen of Sinistral Exaltation',
    category: 'exalt',
    summary: 'Your next Exalted Orb will add only Prefix modifiers.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnExaltAddSuffixes',
    name: 'Omen of Dextral Exaltation',
    category: 'exalt',
    summary: 'Your next Exalted Orb will add only Suffix modifiers.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnExaltAddTwoMods',
    name: 'Omen of Greater Exaltation',
    category: 'exalt',
    summary: 'Your next Exalted Orb will add two modifiers instead of one.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnChaosLowestLevelMod',
    name: 'Omen of Whittling',
    category: 'chaos',
    summary: 'Your next Chaos Orb will remove the lowest-level modifier.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnChaosPrefix',
    name: 'Omen of Sinistral Erasure',
    category: 'chaos',
    summary: 'Your next Chaos Orb will remove only Prefix modifiers.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnChaosSuffix',
    name: 'Omen of Dextral Erasure',
    category: 'chaos',
    summary: 'Your next Chaos Orb will remove only Suffix modifiers.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnAlchemyMaximumPrefixes',
    name: 'Omen of Sinistral Alchemy',
    category: 'alchemy',
    summary: 'Your next Orb of Alchemy grants the maximum number of Prefix modifiers.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnAlchemyMaximumSuffixes',
    name: 'Omen of Dextral Alchemy',
    category: 'alchemy',
    summary: 'Your next Orb of Alchemy grants the maximum number of Suffix modifiers.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnVaalRemoveDoNothingOutcome',
    name: 'Omen of Corruption',
    category: 'vaal',
    summary: 'Removes the no-change outcome from your next Vaal Orb.'
  },
  {
    id: 'Metadata/Items/Currency/OmenOnDeathPreventExpLoss',
    name: 'Omen of Amelioration',
    category: 'survival',
    summary: 'Reduces experience lost on death by 75%.'
  }
]

/* ------------------------------------------------------------------ */
/* Public Builder                                                      */
/* ------------------------------------------------------------------ */

export function buildReferenceCatalog(
  dataJson: unknown,
  treeJson: unknown,
  lookup: GameDataLookup
): ReferenceCatalog {
  const data = isObj(dataJson) ? dataJson : {}
  const tree = isObj(treeJson) ? treeJson : {}
  const items = isObj(data.items) ? data.items : {}
  const tiles = buildTileMap(data.icons)
  const describeStats = passiveStats(data.translations)
  const knownTransIds = collectKnownTranslationIds(data.translations)

  const resolveItemIcon = (id: string, entry?: Obj): string | undefined => {
    const baseIcon = lookup.itemBase(id).icon
    if (baseIcon) return baseIcon
    const vi = entry && isObj(entry.visual_identity) ? nonEmpty(entry.visual_identity.dds_file) : undefined
    if (vi) {
      const tile = tiles.get(vi.toLowerCase())
      if (tile) return tile
      return lookup.iconUrl(vi)
    }
    const direct = entry ? nonEmpty(entry.icon ?? entry.icon_dds ?? entry.image) : undefined
    if (direct) return tiles.get(direct.toLowerCase()) ?? lookup.iconUrl(direct)
    return undefined
  }

  const resolvePassiveIcon = (raw: unknown): string | undefined => {
    const key = nonEmpty(raw)
    if (!key) return undefined
    return tiles.get(key.toLowerCase()) ?? lookup.iconUrl(key)
  }

  const formatStatRecord = (raw: unknown): string[] => {
    if (Array.isArray(raw)) {
      return raw.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => stripMarkup(s))
    }
    if (!isObj(raw)) return []
    const numericEntries: Array<[string, number]> = []
    for (const [k, v] of Object.entries(raw)) {
      const n = finiteNum(v)
      if (n !== undefined) numericEntries.push([k, n])
    }
    if (numericEntries.length === 0) return []

    const translated = describeStats(raw)
    const out = [...translated]

    // Append fallback labels for any stat keys not covered by translations.
    if (translated.length === 0) {
      for (const [k, n] of numericEntries) {
        out.push(lookup.modLabel(k, n))
      }
    } else {
      for (const [k, n] of numericEntries) {
        if (!knownTransIds.has(k)) {
          out.push(lookup.modLabel(k, n))
        }
      }
    }
    return [...new Set(out.map((line) => stripMarkup(line)).filter(Boolean))]
  }

  const formatEssenceMod = (modId: string): string => {
    const modsMap = isObj(data.mods) ? data.mods : {}
    const mod = isObj(modsMap[modId]) ? (modsMap[modId] as Obj) : undefined
    if (!mod || !Array.isArray(mod.stats) || mod.stats.length === 0) {
      return lookup.modLabel(modId)
    }
    const parts: string[] = []
    const minMap: Record<string, number> = {}
    const maxMap: Record<string, number> = {}
    const statList: Array<{ id: string; min: number; max: number }> = []
    for (const s of mod.stats) {
      if (!isObj(s)) continue
      const sid = nonEmpty(s.id)
      const min = finiteNum(s.min)
      const max = finiteNum(s.max) ?? min
      if (!sid || min === undefined || max === undefined) continue
      minMap[sid] = min
      maxMap[sid] = max
      statList.push({ id: sid, min, max })
    }
    if (statList.length === 0) return lookup.modLabel(modId)

    const allFixed = statList.every((s) => s.min === s.max)
    if (allFixed) {
      return formatStatRecord(minMap).join(', ') || lookup.modLabel(modId)
    }

    // Try multi-stat translation (e.g. Adds {0} to {1} Damage) by comparing min vs max outputs.
    const minTranslated = describeStats(minMap)
    const maxTranslated = describeStats(maxMap)
    if (minTranslated.length > 0 && minTranslated.length === maxTranslated.length) {
      const merged: string[] = []
      for (let i = 0; i < minTranslated.length; i++) {
        const a = stripMarkup(minTranslated[i])
        const b = stripMarkup(maxTranslated[i])
        if (a === b) {
          merged.push(a)
          continue
        }
        const numsB = b.match(/[+-]?\d+(?:\.\d+)?/g) ?? []
        let idx = 0
        const combined = a.replace(/[+-]?\d+(?:\.\d+)?/g, (tokA) => {
          const tokB = numsB[idx++]
          if (!tokB || tokA === tokB) return tokA
          const sign = tokA.startsWith('+') && !tokB.startsWith('-') ? '+' : ''
          const cleanA = tokA.replace(/^\+/, '')
          const cleanB = tokB.replace(/^\+/, '')
          return `${sign}(${cleanA}–${cleanB})`
        })
        merged.push(combined)
      }
      if (merged.length > 0) return merged.join(', ')
    }

    // Format individual range mods cleanly when translation didn't cover the stat set.
    for (const s of statList) {
      const rangeStr = s.min === s.max ? String(s.min) : `(${s.min}–${s.max})`
      const template = lookup.modLabel(s.id)
      if (template.includes('#')) {
        parts.push(stripMarkup(template.replace(/#/g, rangeStr)))
      } else {
        parts.push(stripMarkup(`${template} ${rangeStr}`))
      }
    }
    return parts.join(', ')
  }

  /* 1. Liquid Emotions & Anoints (data.blight_recipes + tree.passive_skills) */
  const emotionById = new Map<string, EmotionCatalogEntry>()
  const ensureEmotion = (id: string, entry?: Obj): EmotionCatalogEntry => {
    const existing = emotionById.get(id)
    if (existing) return existing
    const item = entry ?? (isObj(items[id]) ? (items[id] as Obj) : undefined)
    const name =
      (item ? nonEmpty(item.name) : undefined) ?? lookup.itemBase(id).name ?? lookup.humanizeMetadataId(id)
    const rawTier = item ? finiteNum(item.oil_tier) : undefined
    const idNum = /(?:Endgame)?DistilledEmotion(\d+)/i.exec(id)
    const fallbackTier = idNum
      ? /Endgame/i.test(id)
        ? 10 + Number(idNum[1])
        : Number(idNum[1])
      : 99
    const tier = rawTier ?? fallbackTier
    const icon = resolveItemIcon(id, item)
    const built: EmotionCatalogEntry = {
      id,
      name,
      tier,
      ...(icon ? { icon } : {})
    }
    emotionById.set(id, built)
    return built
  }

  // Scan all DistilledEmotion items in data.items (even ones not appearing in recipes)
  for (const [id, rawItem] of Object.entries(items)) {
    if (!isObj(rawItem)) continue
    if (/DistilledEmotion\d+$/i.test(id) || finiteNum(rawItem.oil_tier) !== undefined) {
      ensureEmotion(id, rawItem)
    }
  }

  const passiveSkills = isObj(tree.passive_skills) ? tree.passive_skills : {}
  const anoints: AnointCatalogEntry[] = []

  if (Array.isArray(data.blight_recipes)) {
    for (const rawRecipe of data.blight_recipes) {
      if (!isObj(rawRecipe)) continue
      const passiveKey = nonEmpty(rawRecipe.passive)
      const oilsRaw = Array.isArray(rawRecipe.oils) ? rawRecipe.oils : []
      if (!passiveKey || oilsRaw.length === 0) continue

      const emotions = oilsRaw
        .map((o) => nonEmpty(o))
        .filter((o): o is string => Boolean(o))
        .map((o) => ensureEmotion(o))
      if (emotions.length === 0) continue

      const skill = isObj(passiveSkills[passiveKey]) ? (passiveSkills[passiveKey] as Obj) : undefined
      const passiveName = (skill ? nonEmpty(skill.name) : undefined) ?? lookup.humanizeMetadataId(passiveKey)
      const stats = skill ? formatStatRecord(skill.stats) : []
      const icon = skill ? resolvePassiveIcon(skill.icon) : undefined
      const anointOnly = skill?.is_anointment_only === true || /^DeliriumAnoint_/i.test(passiveKey)

      anoints.push({
        passiveKey,
        passiveName,
        ...(icon ? { icon } : {}),
        stats,
        anointOnly,
        emotions
      })
    }
  }

  const emotions = [...emotionById.values()].sort(
    (a, b) => a.tier - b.tier || a.name.localeCompare(b.name)
  )

  /* 2. Runes & Soul Cores (Metadata/Items/SoulCores/*) */
  const runes: RuneCatalogEntry[] = []
  for (const [id, rawItem] of Object.entries(items)) {
    if (!isObj(rawItem)) continue
    if (!id.startsWith('Metadata/Items/SoulCores/')) continue
    if (rawItem.item_class === 'QuestItem') continue
    const soulCore = isObj(rawItem.soul_core) ? rawItem.soul_core : undefined
    if (!soulCore || !isObj(soulCore.stats)) continue

    const name = nonEmpty(rawItem.name) ?? lookup.itemBase(id).name
    const { kind, kindLabel } = mapSoulCoreKind(soulCore.type, id)
    const limit = nonEmpty(soulCore.limit)
    const icon = resolveItemIcon(id, rawItem)
    const dropLevel = finiteNum(rawItem.drop_level)

    const effects: RuneEffectEntry[] = []
    for (const [slot, slotObj] of Object.entries(soulCore.stats)) {
      if (!isObj(slotObj)) continue
      const stats = formatStatRecord(slotObj.stats)
      const bondedStats = formatStatRecord(slotObj.bondedStats)
      if (stats.length === 0 && bondedStats.length === 0) continue
      effects.push({
        slot,
        stats,
        ...(bondedStats.length > 0 ? { bondedStats } : {})
      })
    }
    if (effects.length === 0) continue

    runes.push({
      id,
      name,
      kind,
      kindLabel,
      ...(limit ? { limit } : {}),
      ...(icon ? { icon } : {}),
      ...(dropLevel !== undefined ? { dropLevel } : {}),
      effects
    })
  }
  runes.sort((a, b) => a.kind.localeCompare(b.kind) || (a.dropLevel ?? 0) - (b.dropLevel ?? 0) || a.name.localeCompare(b.name))

  /* 3. Essences (data.essences + data.essence_categories) */
  const essences: EssenceCatalogEntry[] = []
  const essenceCategories = isObj(data.essence_categories) ? data.essence_categories : {}
  if (isObj(data.essences)) {
    for (const [id, rawEss] of Object.entries(data.essences)) {
      if (!isObj(rawEss)) continue
      const itemEntry = isObj(items[id]) ? (items[id] as Obj) : undefined
      const name = (itemEntry ? nonEmpty(itemEntry.name) : undefined) ?? lookup.itemBase(id).name
      const tier = finiteNum(rawEss.tier) ?? 0
      const targetRarity: 'magic' | 'rare' = tier === 0 ? 'magic' : 'rare'
      const icon = resolveItemIcon(id, itemEntry)
      const modsRaw = Array.isArray(rawEss.mods) ? rawEss.mods : []
      const modEffects: EssenceModEffect[] = []

      for (const m of modsRaw) {
        if (!isObj(m)) continue
        const catKey = nonEmpty(m.type)
        if (!catKey) continue
        const explicitText = nonEmpty(m.text)
        const modId = nonEmpty(m.mod)
        const displayModId = nonEmpty(m.display_mod)
        const randomMods = Array.isArray(m.random_mods)
          ? m.random_mods.filter((rm): rm is string => typeof rm === 'string' && rm.trim() !== '')
          : []
        if (!explicitText && !modId && !displayModId && randomMods.length === 0) continue

        const catObj = isObj(essenceCategories[catKey]) ? (essenceCategories[catKey] as Obj) : undefined
        const category = catObj && nonEmpty(catObj.text) ? stripMarkup(catObj.text as string) : lookup.humanizeMetadataId(catKey)
        const itemClasses =
          catObj && Array.isArray(catObj.item_classes)
            ? catObj.item_classes.filter((c): c is string => typeof c === 'string')
            : []

        let statSummary: string
        if (explicitText) {
          statSummary = stripMarkup(explicitText)
        } else if (modId) {
          statSummary = formatEssenceMod(modId)
        } else if (displayModId) {
          statSummary = formatEssenceMod(displayModId)
        } else {
          statSummary = randomMods
            .slice(0, 3)
            .map((rm) => formatEssenceMod(rm))
            .filter(Boolean)
            .join(' / ')
        }

        modEffects.push({ category, itemClasses, statSummary })
      }

      essences.push({
        id,
        name,
        tier,
        targetRarity,
        ...(icon ? { icon } : {}),
        modEffects
      })
    }
  }
  essences.sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name))

  /* 4. Omens (data.items with item_class === 'Omen' && id.includes('Omen')) */
  const omens: OmenCatalogEntry[] = []
  for (const [id, rawItem] of Object.entries(items)) {
    if (!isObj(rawItem)) continue
    if (rawItem.item_class !== 'Omen' || !id.includes('Omen')) continue
    const name = nonEmpty(rawItem.name) ?? lookup.itemBase(id).name
    const props = isObj(rawItem.properties) ? rawItem.properties : undefined
    const rawDesc = props ? nonEmpty(props.description) : undefined
    const summary = rawDesc ? stripMarkup(rawDesc) : 'Active from inventory when triggered.'
    const icon = resolveItemIcon(id, rawItem)
    const category = classifyOmen(id, name, summary)
    omens.push({
      id,
      name,
      ...(icon ? { icon } : {}),
      category,
      summary
    })
  }
  omens.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))

  const hasLiveData =
    anoints.length > 0 || runes.length > 0 || essences.length > 0 || omens.length > 0

  return {
    source: hasLiveData ? 'gamedata' : 'fallback',
    emotions: emotions.length > 0 ? emotions : FALLBACK_EMOTIONS,
    anoints: anoints.length > 0 ? anoints : FALLBACK_ANOINTS,
    runes: runes.length > 0 ? runes : FALLBACK_RUNES,
    essences: essences.length > 0 ? essences : FALLBACK_ESSENCES,
    omens: omens.length > 0 ? omens : FALLBACK_OMENS
  }
}
