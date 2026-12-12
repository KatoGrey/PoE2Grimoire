// Shared Path of Exile 2 Reference Catalog contracts (Anoints, Liquid Emotions, Runes/Soul Cores, Essences, Omens).
// Zero Node or Electron runtime imports so main, preload, and renderers can share cleanly.

export interface EmotionCatalogEntry {
  id: string
  name: string
  icon?: string
  tier: number
}

export interface AnointCatalogEntry {
  passiveKey: string
  passiveName: string
  icon?: string
  stats: string[]
  anointOnly: boolean
  emotions: EmotionCatalogEntry[]
}

export interface RuneEffectEntry {
  slot: string
  stats: string[]
  bondedStats?: string[]
}

export interface RuneCatalogEntry {
  id: string
  name: string
  kind: 'Rune' | 'SoulCore' | 'Talisman'
  /** Player-facing subtype label (e.g. 'Rune', 'Soul Core', 'Idol', 'Abyssal Eye', 'Congealed Mist'). */
  kindLabel?: string
  /** Optional socketable equip limit group from PoE 2 game data (e.g. 'GenericLimit1', 'AldursLegacyLimit1'). */
  limit?: string
  icon?: string
  dropLevel?: number
  effects: RuneEffectEntry[]
}

export interface EssenceModEffect {
  category: string
  itemClasses: string[]
  statSummary: string
}

export interface EssenceCatalogEntry {
  id: string
  name: string
  tier: number
  /** PoE 2 Essence target rarity: tier 0 (Lesser/Normal/Greater) = 'magic' -> Rare; tier >= 1 (Perfect/Corrupted/Abyss) = 'rare' replace. */
  targetRarity: 'magic' | 'rare'
  icon?: string
  modEffects: EssenceModEffect[]
}

export type OmenCategory = 'exalt' | 'chaos' | 'alchemy' | 'vaal' | 'survival' | 'other'

export interface OmenCatalogEntry {
  id: string
  name: string
  icon?: string
  category: OmenCategory
  summary: string
}

export interface ReferenceCatalog {
  source: 'gamedata' | 'fallback'
  emotions: EmotionCatalogEntry[]
  anoints: AnointCatalogEntry[]
  runes: RuneCatalogEntry[]
  essences: EssenceCatalogEntry[]
  omens: OmenCatalogEntry[]
}

/**
 * Multiset check for Liquid Emotion reverse matching:
 * every emotion ID required by the recipe must have owned quantity >= required multiplicity
 * (so `Ire + Ire + Greed` requires at least 2× Ire and 1× Greed).
 */
export function matchesOwnedEmotions(
  entry: Pick<AnointCatalogEntry, 'emotions'>,
  ownedCounts: Record<string, number>
): boolean {
  if (!entry.emotions.length) return false
  let hasAnyOwned = false
  for (const qty of Object.values(ownedCounts)) {
    if (qty > 0) {
      hasAnyOwned = true
      break
    }
  }
  if (!hasAnyOwned) return false

  const required = new Map<string, number>()
  for (const emo of entry.emotions) {
    required.set(emo.id, (required.get(emo.id) ?? 0) + 1)
  }
  for (const [id, need] of required.entries()) {
    if ((ownedCounts[id] ?? 0) < need) return false
  }
  return true
}
