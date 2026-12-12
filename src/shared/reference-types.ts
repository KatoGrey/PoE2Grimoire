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
  kind: 'Rune' | 'SoulCore' | 'Idol' | 'AbyssalEye' | 'CongealedMist' | 'Talisman' | 'Other'
  kindLabel?: string
  limit?: { group: string; count: number }
  icon?: string
  dropLevel?: number
  effects: RuneEffectEntry[]
}

export interface EssenceModEffect {
  /** Only resolved, deterministic effects expose IDs to crafting recommendations. */
  statIds?: string[]
  category: string
  itemClasses: string[]
  statSummary: string
}

export interface EssenceCatalogEntry {
  id: string
  name: string
  tier: number
  /** Required input rarity. Missing or unsupported item data stays unknown. */
  targetRarity?: 'magic' | 'rare'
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

/** Check whether stock covers a recipe, including repeated ingredients.
 * The recipe's order still determines which passive is granted. */
export function matchesOwnedEmotions(
  entry: Pick<AnointCatalogEntry, 'emotions'>,
  ownedCounts: Record<string, number>
): boolean {
  if (entry.emotions.length !== 3) return false
  const required = new Map<string, number>()
  for (const emo of entry.emotions) {
    required.set(emo.id, (required.get(emo.id) ?? 0) + 1)
  }
  for (const [id, need] of required.entries()) {
    const owned = ownedCounts[id] ?? 0
    if (!Number.isSafeInteger(owned) || owned < need) return false
  }
  return true
}
