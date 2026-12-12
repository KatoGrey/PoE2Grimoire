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
  limit?: { group: string; count: number }
  icon?: string
  dropLevel?: number
  effects: RuneEffectEntry[]
}

export interface EssenceModEffect {
  statIds?: string[]
  category: string
  itemClasses: string[]
  statSummary: string
}

export interface EssenceCatalogEntry {
  application?: 'magic' | 'rare'
  id: string
  name: string
  tier: number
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
