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

function hashTileList(entries: readonly unknown[]): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < entries.length; i++) {
    const s = typeof entries[i] === 'string' ? (entries[i] as string) : ''
    for (let j = 0; j < s.length; j++) {
      hash ^= s.charCodeAt(j)
      hash = Math.imul(hash, 0x01000193)
    }
    hash ^= 0x1f
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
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
      v.length +
      '&h=' +
      hashTileList(v)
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

function mapSoulCoreKind(rawType: unknown, id: string): RuneCatalogEntry['kind'] {
  const raw = nonEmpty(rawType)?.replace(/[_ ]/g, '').toLowerCase()
  if (raw) {
    switch (raw) {
      case 'rune': return 'Rune'
      case 'soulcore': return 'SoulCore'
      case 'idol': return 'Idol'
      case 'abyssaleye': return 'AbyssalEye'
      case 'congealedmist': return 'CongealedMist'
      case 'talisman': return 'Talisman'
      default: return 'Other'
    }
  }
  const leaf = id.slice(id.lastIndexOf('/') + 1)
  if (/^Rune/i.test(leaf)) return 'Rune'
  if (/^SoulCore/i.test(leaf)) return 'SoulCore'
  return 'Other'
}

function essenceTarget(id: string, item: Obj | undefined, tier: number | undefined): EssenceCatalogEntry['targetRarity'] {
  if (!item) return
  const text = isObj(item.properties) ? nonEmpty(item.properties.description) : undefined
  if (text) {
    const description = stripMarkup(text)
    if (/upgrades? a magic item to a rare item/i.test(description)) return 'magic'
    if (/removes a random modifier and augments a rare item/i.test(description)) return 'rare'
    return
  }
  // Older item records sometimes lack descriptions. Only infer from a known
  // Essence family with an explicit, compatible tier. Alloys need their text.
  if (!nonEmpty(item.name)) return
  const family = /^Metadata\/Items\/Currency\/Currency(Lesser|Greater|Perfect|Corrupted)?Essence[A-Za-z0-9]+$/.exec(id)
  if (!family) return
  if (tier === 0 && family[1] !== 'Perfect' && family[1] !== 'Corrupted') return 'magic'
  if ((tier === 1 || tier === 2) && family[1] !== 'Lesser' && family[1] !== 'Greater') return 'rare'
}

// Small offline subset verified against the 405 catalog. Only base effects
// are included. Anoint recipes require a matching item and passive catalog.
function coreSocketable(
  key: string,
  name: string,
  level: number,
  effects: Record<string, string>
): RuneCatalogEntry {
  return {
    id: 'Metadata/Items/SoulCores/' + key,
    name,
    dropLevel: level,
    kind: key.startsWith('Rune') ? 'Rune' : 'SoulCore',
    kindLabel: key.startsWith('Rune') ? 'Rune' : 'Soul Core',
    effects: Object.entries(effects).map(([slot, stat]) => ({ slot, stats: [stat] }))
  }
}

function elementRune(
  element: string,
  name: string,
  damage: string,
  greater = false
): RuneCatalogEntry {
  return coreSocketable(
    'Rune' + element + (greater ? 'Greater' : ''),
    (greater ? 'Greater ' : '') + name + ' Rune',
    greater ? 52 : 31,
    {
      'Martial Weapon': 'Adds ' + damage + ' ' + element + ' Damage',
      'Wand or Staff': 'Gain ' + (greater ? 16 : 14) + '% of Damage as Extra ' + element + ' Damage',
      Armour: '+' + (greater ? 18 : 14) + '% to ' + element + ' Resistance'
    }
  )
}

const FALLBACK_RUNES: RuneCatalogEntry[] = [
  elementRune('Fire', 'Desert', '7 to 11'),
  elementRune('Cold', 'Glacial', '6 to 10'),
  elementRune('Lightning', 'Storm', '1 to 20'),
  elementRune('Fire', 'Desert', '13 to 16', true),
  elementRune('Cold', 'Glacial', '9 to 15', true),
  elementRune('Lightning', 'Storm', '1 to 30', true),
  coreSocketable('RuneEnhance', 'Iron Rune', 31, {
    'Martial Weapon': '16% increased Physical Damage',
    'Wand or Staff': '40% increased Spell Damage',
    Armour: '16% increased Armour, Evasion and Energy Shield'
  }),
  coreSocketable('RuneStrength', 'Robust Rune', 31, { All: '+9 to Strength' }),
  coreSocketable('RuneDexterity', 'Adept Rune', 31, { All: '+9 to Dexterity' }),
  coreSocketable('RuneIntelligence', 'Resolve Rune', 31, { All: '+9 to Intelligence' }),
  coreSocketable('SoulCoreChaos', 'Soul Core of Tacati', 35, {
    'Martial Weapon': '25% increased Magnitude of Poison you inflict',
    Armour: '+13% to Chaos Resistance'
  }),
  coreSocketable('SoulCoreLight', 'Soul Core of Azcapa', 35, {
    'Martial Weapon': '+15 to Spirit',
    Gloves: '10% increased Quantity of Gold Dropped by Slain Enemies'
  })
]

// Offline mode keeps only class and stat facts. Ranges are version-dependent.
const resistClasses = ['Helmet','Body Armour','Gloves','Boots','TowerShield','Ring','Amulet','Belt','Buckler','Focus','Targe','CrestShield']
function basicEssence(id:string,name:string,itemClasses:string[],stat:string,statSummary:string):EssenceCatalogEntry{
  return {id:'Metadata/Items/Currency/CurrencyEssence'+id,name:'Essence of '+name,tier:0,targetRarity:'magic',
    modEffects:[{category:'Equipment',itemClasses,statSummary,statIds:[stat]}]}
}
const FALLBACK_ESSENCES: EssenceCatalogEntry[] = [
  basicEssence('Life','the Body',resistClasses.filter(c=>c!=='Focus'),'base_maximum_life','Maximum Life'),
  basicEssence('Mana','the Mind',['Boots','Gloves','Helmet','Belt','Ring','Amulet'],'base_maximum_mana','Maximum Mana'),
  basicEssence('FireResist','Insulation',resistClasses,'base_fire_damage_resistance_%','Fire Resistance'),
  basicEssence('ColdResist','Thawing',resistClasses,'base_cold_damage_resistance_%','Cold Resistance'),
  basicEssence('LightningResist','Grounding',resistClasses,'base_lightning_damage_resistance_%','Lightning Resistance'),
  basicEssence('Chaos','Ruin',resistClasses,'base_chaos_damage_resistance_%','Chaos Resistance'),
  basicEssence('Speed','Haste',['One Hand Sword','One Hand Axe','One Hand Mace','Two Hand Sword','Two Hand Axe','Two Hand Mace','Spear','Warstaff','Dagger','Flail','Talisman','Bow','Crossbow','TrapTool'],'local_attack_speed_+%','Attack Speed'),
  basicEssence('SpeedCaster','Alacrity',['Focus','Wand','Staff'],'base_cast_speed_+%','Cast Speed'),
  basicEssence('Rarity','Opulence',['Helmet','Ring','Amulet','Boots','Gloves'],'base_item_found_rarity_+%','Rarity of Items Found')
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
  for (const [id, item] of Object.entries(items)) {
    if (!isObj(item)) continue
    const name = nonEmpty(item.name)
    const rawTier = finiteNum(item.oil_tier)
    if (!name || (!/DistilledEmotion\d+$/i.test(id) && rawTier === undefined)) continue
    const idNum = /(?:Endgame)?DistilledEmotion(\d+)/i.exec(id)
    const fallbackTier = idNum
      ? /Endgame/i.test(id)
        ? 10 + Number(idNum[1])
        : Number(idNum[1])
      : 99
    const tier = rawTier ?? fallbackTier
    const icon = resolveItemIcon(id, item)
    emotionById.set(id, { id, name, tier, ...(icon ? { icon } : {}) })
  }

  const passiveSkills = isObj(tree.passive_skills) ? tree.passive_skills : {}
  const byOrder = new Map<string, AnointCatalogEntry | null>()
  const byPassive = new Map<string, string | null>()

  if (Array.isArray(data.blight_recipes)) {
    for (const rawRecipe of data.blight_recipes) {
      if (!isObj(rawRecipe)) continue
      const passiveKey = nonEmpty(rawRecipe.passive)
      const oilsRaw = Array.isArray(rawRecipe.oils) ? rawRecipe.oils : []
      if (!passiveKey || oilsRaw.length !== 3) continue
      const emotions = oilsRaw.map((o) => emotionById.get(o)).filter((e): e is EmotionCatalogEntry => !!e)
      if (emotions.length !== 3) continue
      const skill = passiveSkills[passiveKey]
      if (!isObj(skill)) continue
      const passiveName = nonEmpty(skill.name)
      if (!passiveName) continue
      // The same three ingredients in a different order can mean another
      // notable. Drop contradictory records rather than guessing which is valid.
      const order = JSON.stringify(oilsRaw)
      const previous = byPassive.get(passiveKey)
      byPassive.set(passiveKey, previous === undefined || previous === order ? order : null)
      if (byOrder.has(order)) {
        if (byOrder.get(order)?.passiveKey !== passiveKey) byOrder.set(order, null)
        continue
      }
      const stats = formatStatRecord(skill.stats)
      const icon = resolvePassiveIcon(skill.icon)
      const anointOnly = skill.is_anointment_only === true || /^DeliriumAnoint_/i.test(passiveKey)
      byOrder.set(order, {
        passiveKey,
        passiveName,
        ...(icon ? { icon } : {}),
        stats,
        anointOnly,
        emotions
      })
    }
  }

  const anoints = [...byOrder.values()].filter(
    (entry): entry is AnointCatalogEntry => !!entry && byPassive.get(entry.passiveKey) !== null
  )
  const emotions = [...emotionById.values()].sort(
    (a, b) => a.tier - b.tier || a.name.localeCompare(b.name)
  )

  /* 2. Runes & Soul Cores (Metadata/Items/SoulCores/*) */
  const runes: RuneCatalogEntry[] = []
  const limits = isObj(data.soul_core_limits) ? data.soul_core_limits : {}
  const types = isObj(data.soul_core_types) ? data.soul_core_types : {}
  for (const [id, rawItem] of Object.entries(items)) {
    if (!isObj(rawItem)) continue
    if (!id.startsWith('Metadata/Items/SoulCores/')) continue
    if (rawItem.item_class === 'QuestItem') continue
    const soulCore = isObj(rawItem.soul_core) ? rawItem.soul_core : undefined
    if (!soulCore || !isObj(soulCore.stats)) continue

    const name = nonEmpty(rawItem.name) ?? lookup.itemBase(id).name
    const kind = mapSoulCoreKind(soulCore.type, id)
    const type = types[kind]
    const label = isObj(type) ? nonEmpty(type.text) : undefined
    const group = nonEmpty(soulCore.limit)
    const rawLimit = group ? limits[group] : undefined
    const count = isObj(rawLimit) ? finiteNum(rawLimit.limit) : undefined
    const limit = group && count && Number.isSafeInteger(count) && count > 0 ? { group, count } : undefined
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
      kindLabel: label ? stripMarkup(label) : kind.replace(/([a-z])([A-Z])/g, '$1 $2'),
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
      const rawTier = finiteNum(rawEss.tier)
      const tier = rawTier ?? 0
      const targetRarity = essenceTarget(id, itemEntry, rawTier)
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

        // Display mods and random pools describe possible outcomes. Only a
        // resolved fixed mod provides IDs for guaranteed craft suggestions.
        const fixed = modId && !explicitText && !displayModId &&
          m.random_mods === undefined && m.random_weights === undefined
        const mod = fixed && isObj(data.mods) ? data.mods[modId] : undefined
        const statIds = isObj(mod) && Array.isArray(mod.stats)
          ? mod.stats.flatMap((s) => {
              if (!isObj(s) || finiteNum(s.min) === undefined) return []
              const id = nonEmpty(s.id)
              return id ? [id] : []
            })
          : []
        modEffects.push({ category, itemClasses, statSummary, statIds })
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
    emotions,
    anoints,
    runes: hasLiveData ? runes : FALLBACK_RUNES,
    essences: essences.length > 0 ? essences : FALLBACK_ESSENCES,
    omens: omens.length > 0 ? omens : FALLBACK_OMENS
  }
}
