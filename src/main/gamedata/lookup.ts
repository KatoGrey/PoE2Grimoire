// Pure Path of Exile 2 game-data lookup and graceful metadata-ID humanization.
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import type { AnointRecipe, GemKind, Poe2Attribute, Poe2GameDataKind } from '@shared/poe2-types'
import { PLANNER_CLASSES } from '@shared/classes'
import { canonicalGemId } from '../maxroll/preview-gems'

type Obj = Record<string, unknown>

import {passiveStats} from './passive-stats'
const ICON_BASE = 'https://assets-ng.maxroll.gg/poe2/icons/'
const TRADE_FILTERS:Record<string,string>={
  'filters.weapon_filters.crit':'Critical Hit Chance',
  'filters.weapon_filters.edps':'Elemental DPS',
  'filters.weapon_filters.pdps':'Physical DPS',
  'filters.weapon_filters.dps':'Total DPS',
  'filters.weapon_filters.aps':'Attacks per Second',
  'filters.armour_filters.ev':'Evasion Rating',
  'filters.armour_filters.es':'Energy Shield',
  'filters.armour_filters.ar':'Armour',
  'filters.armour_filters.block':'Block Chance'
}
const ASCENDANCY_BG_BASE = 'https://assets-ng.maxroll.gg/images/poe2/ascendancy-bkg/'

const MINOR_WORDS = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'or',
  'per',
  'the',
  'to',
  'with'
])

const ROMAN_TIER_WORDS: Record<string, string> = {
  one: 'I',
  two: 'II',
  three: 'III',
  four: 'IV',
  five: 'V',
  '1': 'I',
  '2': 'II',
  '3': 'III',
  '4': 'IV',
  '5': 'V'
}

const RUNE_TIER_WORDS = new Set(['Lesser', 'Greater', 'Grand', 'Major', 'Minor'])

interface ClassAscendancyEntry {
  className: string
  ascendancy?: string
}

export interface ResolvedGemInfo {
  description?: string
  reusableSupport?: boolean
  id: string
  name: string
  kind: GemKind
  attribute: Poe2Attribute
  spiritCost?: number
  uncutTier?: number
  requiredLevel?: number
  icon?: string
  tags: string[]
}

export interface ResolvedItemBase {
  id: string
  name: string
  itemClass?: string
  icon?: string
  implicits?: string[]
}

export interface ResolvedPassiveNode {
  id: number
  name: string
  stats: string[]
  isNotable?: boolean
  isKeystone?: boolean
  isClassStart?: boolean
  isAscendancy?: boolean
  isAscendancyStart?: boolean
  isGenericAttribute?: boolean
  isJustIcon?: boolean
  ascendancyName?: string
  icon?: string
}

export interface GemAcquisitionInfo {
  uncutKind: 'skill' | 'support' | 'spirit'
  tier?: number
  requiredLevel?: number
}

export interface ResolvedUniqueInfo {
  id: string
  name: string
  base?: string
  stats?: string[]
  flavour?: string
  icon?: string
}

export interface AscendancyLabel {
  className: string
  ascendancy?: string
  bgUrl?: string
}

export interface GameDataLookup {
  humanizeMetadataId(id: string): string
  gemById(id: string): ResolvedGemInfo
  gemByName(name: string): ResolvedGemInfo | undefined
  gemAcquisition(idOrName: string): GemAcquisitionInfo | undefined
  itemBase(id: string): ResolvedItemBase
  uniqueById(id: string): ResolvedUniqueInfo | undefined
  modLabel(statId: string, value?: number): string
  anointRecipe(passiveIdOrName: string | number): AnointRecipe | undefined
  passiveNode(id: number): ResolvedPassiveNode | undefined
  ascendancyLabel(raw: string | undefined): AscendancyLabel
  iconUrl(key: string | undefined): string | undefined
}

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const nonEmpty = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined)
const finiteNum = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined

function normalizeKey(raw: string): string {
  return raw
    .replace(/^poe2\//i, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function toSlug(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function splitIdentifierWords(raw: string): string[] {
  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
  return spaced.split(/\s+/).filter(Boolean)
}

function formatWords(words: string[]): string {
  return words
    .map((word, index) => {
      if (/^(?:I|II|III|IV|V)$/.test(word)) return word
      const lower = word.toLowerCase()
      if (index > 0 && MINOR_WORDS.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

function formatStatWords(raw: string): string {
  const cleaned = raw.replace(/^(?:base_|local_)/i, '')
  const words = cleaned.split(/[_\s-]+/).filter(Boolean)
  return formatWords(words)
}

function humanizeSnakeStat(raw: string): string {
  if (/^all_skill_gem_level_\+$/i.test(raw)) {
    return '+# to Level of all Skills'
  }
  const gemLevel = /^(.+)_skill_gem_level_\+$/i.exec(raw)
  if (gemLevel) {
    return `+# to Level of all ${formatStatWords(gemLevel[1])} Skills`
  }
  const resist = /^(?:base_|local_)?(.+)_damage_resistance_%$/i.exec(raw)
  if (resist) {
    return `+#% to ${formatStatWords(resist[1])} Resistance`
  }
  const maxPool = /^(?:base_|local_)?maximum_(life|mana|energy_shield|spirit)$/i.exec(raw)
  if (maxPool) {
    return `+# to Maximum ${formatStatWords(maxPool[1])}`
  }
  const attr = /^additional_(strength|dexterity|intelligence|all_attributes)$/i.exec(raw)
  if (attr) {
    return `+# to ${formatStatWords(attr[1])}`
  }
  const incPct = /^(?:base_|local_)?(.+)_\+%$/i.exec(raw)
  if (incPct) {
    return `#% increased ${formatStatWords(incPct[1])}`
  }
  const pct = /^(?:base_|local_)?(.+)_pct$/i.exec(raw)
  if (pct) {
    return `#% ${formatStatWords(pct[1])}`
  }
  const suffixPct = /^(?:base_|local_)?(.+)_%$/i.exec(raw)
  if (suffixPct) {
    return `+#% ${formatStatWords(suffixPct[1])}`
  }
  const suffixPlus = /^(?:base_|local_)?(.+)_\+$/i.exec(raw)
  if (suffixPlus) {
    return `+# ${formatStatWords(suffixPlus[1])}`
  }
  return formatStatWords(raw)
}

function humanizeGemLeaf(leaf: string, fromGemPath: boolean): string {
  const isSupportLeaf = /^Support(?:Gem)?(?:[A-Z_]|$)/.test(leaf) || /_support\b/i.test(leaf)
  let body = leaf.replace(/^(?:SupportGem|SkillGem|SpiritGem|MetaGem)/i, '')
  if (body === leaf && fromGemPath) {
    body = leaf.replace(/^(?:Support|Gem)(?=[A-Z_])/, '')
  }
  if (!body) body = leaf
  const words = splitIdentifierWords(body)
  if (isSupportLeaf && words.length >= 2) {
    const last = words[words.length - 1].toLowerCase()
    const roman = ROMAN_TIER_WORDS[last]
    if (roman) {
      words[words.length - 1] = roman
    }
  }
  return formatWords(words)
}

function humanizeRuneOrSoulCore(leaf: string): string | undefined {
  const runeMatch = /^Rune([A-Z].+)$/.exec(leaf)
  if (runeMatch) {
    const words = splitIdentifierWords(runeMatch[1])
    if (words.length >= 2 && RUNE_TIER_WORDS.has(words[words.length - 1])) {
      const tier = words.pop()!
      return formatWords([tier, ...words, 'Rune'])
    }
    return formatWords([...words, 'Rune'])
  }
  const soulCoreMatch = /^SoulCore([A-Z].+)$/.exec(leaf)
  if (soulCoreMatch) {
    const words = splitIdentifierWords(soulCoreMatch[1])
    if (words.length >= 2 && RUNE_TIER_WORDS.has(words[words.length - 1])) {
      const tier = words.pop()!
      return formatWords([tier, ...words, 'Soul', 'Core'])
    }
    if (words.length > 0 && words[0].toLowerCase() === 'of') {
      return formatWords(['Soul', 'Core', ...words])
    }
    return `Soul Core of ${formatWords(words)}`
  }
  return undefined
}

/**
 * Convert raw PoE 2 metadata paths, gem IDs, rune IDs, or snake_case stat keys
 * into clean player-readable fallback labels.
 */
export function humanizeMetadataId(id: string): string {
  const trimmed = id.trim()
  if (!trimmed) return ''

  if (trimmed.includes('/')) {
    const leaf = trimmed.slice(trimmed.lastIndexOf('/') + 1)
    if (!leaf) return trimmed

    const runeLabel = humanizeRuneOrSoulCore(leaf)
    if (runeLabel) return runeLabel

    const isGemPath = /\/gems\//i.test(trimmed)
    if (isGemPath || /^(?:SupportGem|SkillGem|SpiritGem|MetaGem)[A-Z]/.test(leaf)) {
      return humanizeGemLeaf(leaf, isGemPath)
    }

    return formatWords(splitIdentifierWords(leaf))
  }

  if (trimmed.includes('_')) {
    return humanizeSnakeStat(trimmed)
  }

  const runeLabel = humanizeRuneOrSoulCore(trimmed)
  if (runeLabel) return runeLabel

  if (/^(?:SupportGem|SkillGem|SpiritGem|MetaGem)[A-Z]/.test(trimmed)) {
    return humanizeGemLeaf(trimmed, false)
  }

  return formatWords(splitIdentifierWords(trimmed))
}

/** Resolve a PoE 2 class or ascendancy name/slug without requiring loaded game data. */
export function resolvePoe2Ascendancy(
  raw: string | undefined,
  extraTable?: Map<string, ClassAscendancyEntry>
): AscendancyLabel {
  const cleaned = nonEmpty(raw)?.replace(/^poe2\//i, '').trim()
  if (!cleaned) return { className: 'Unknown' }

  const key = normalizeKey(cleaned)
  const hit = extraTable?.get(key) ?? BUILTIN_ASCENDANCY_MAP.get(key)
  if (hit) {
    if (hit.ascendancy) {
      return {
        className: hit.className,
        ascendancy: hit.ascendancy,
        bgUrl: `${ASCENDANCY_BG_BASE}${toSlug(hit.ascendancy)}.webp`
      }
    }
    return { className: hit.className }
  }

  return { className: formatWords(splitIdentifierWords(cleaned)) }
}

const BUILTIN_ASCENDANCY_MAP = new Map<string, ClassAscendancyEntry>()
for (const [classId, className, ascendancies] of PLANNER_CLASSES) {
  BUILTIN_ASCENDANCY_MAP.set(normalizeKey(classId), { className })
  BUILTIN_ASCENDANCY_MAP.set(normalizeKey(className), { className })
  for (const [id, ascendancy] of Object.entries(ascendancies)) {
    BUILTIN_ASCENDANCY_MAP.set(normalizeKey(id), { className, ascendancy })
    BUILTIN_ASCENDANCY_MAP.set(normalizeKey(ascendancy), { className, ascendancy })
  }
}

export function formatIconUrl(key: string | undefined): string | undefined {
  const trimmed = nonEmpty(key)
  if (!trimmed) return undefined
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  const cleaned = trimmed.replace(/^\/+/, '')
  if (!cleaned) return undefined
  return cleaned.toLowerCase().endsWith('.webp') ? `${ICON_BASE}${cleaned}` : `${ICON_BASE}${cleaned}.webp`
}

function inferGemKindFromId(id: string): GemKind {
  const leaf = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id
  if (/^Support(?:Gem)?(?:[A-Z_]|$)/.test(leaf) || /SupportGem/i.test(leaf) || /_support\b/i.test(leaf)) {
    return 'support'
  }
  if (/(?:MetaGem|CastOn|CastWhile)/i.test(leaf)) return 'meta'
  if (/(?:SpiritGem|Persistent|Aura|Herald|Blasphemy)/i.test(leaf)) return 'spirit'
  return 'active'
}

function inferItemClassFromId(id: string): string | undefined {
  const lower = id.toLowerCase()
  if (lower.includes('/soulcores/')) {
    const leaf = id.slice(id.lastIndexOf('/') + 1)
    if (leaf.startsWith('Rune')) return 'Rune'
    if (leaf.startsWith('SoulCore')) return 'Soul Core'
    return 'Soul Core'
  }
  if (lower.includes('/gems/')) return 'Gem'
  if (lower.includes('/staves/')) return 'Staff'
  if (lower.includes('/wands/')) return 'Wand'
  if (lower.includes('/bows/')) return 'Bow'
  if (lower.includes('/crossbows/')) return 'Crossbow'
  if (lower.includes('/helmets/')) return 'Helmet'
  if (lower.includes('/bodyarmours/')) return 'Body Armour'
  if (lower.includes('/gloves/')) return 'Gloves'
  if (lower.includes('/boots/')) return 'Boots'
  if (lower.includes('/amulets/')) return 'Amulet'
  if (lower.includes('/rings/')) return 'Ring'
  if (lower.includes('/belts/')) return 'Belt'
  if (lower.includes('/flasks/')) return 'Flask'
  if (lower.includes('/charms/')) return 'Charm'
  if (lower.includes('/jewels/')) return 'Jewel'
  return undefined
}

function parseAttribute(raw: unknown, entry?: Obj): Poe2Attribute {
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase()
    if (s === 'str' || s === 'strength' || s === 'r' || s === 'red') return 'str'
    if (s === 'dex' || s === 'dexterity' || s === 'g' || s === 'green') return 'dex'
    if (s === 'int' || s === 'intelligence' || s === 'b' || s === 'blue') return 'int'
    if (s === 'none' || s === 'w' || s === 'white') return 'none'
  }
  if (typeof raw === 'number') {
    if (raw === 1) return 'str'
    if (raw === 2) return 'dex'
    if (raw === 3) return 'int'
  }
  if (entry) {
    const req = isObj(entry.stat_requirements) ? entry.stat_requirements : isObj(entry.requirements) ? entry.requirements : entry
    const str = finiteNum(req.str ?? req.strength) ?? 0
    const dex = finiteNum(req.dex ?? req.dexterity) ?? 0
    const int = finiteNum(req.int ?? req.intelligence) ?? 0
    const max = Math.max(str, dex, int)
    if (max > 0) {
      if (str === max && str > dex && str > int) return 'str'
      if (dex === max && dex > str && dex > int) return 'dex'
      if (int === max && int > str && int > dex) return 'int'
    }
  }
  return 'none'
}

function parseUncutKind(raw: unknown): 'skill' | 'support' | 'spirit' | undefined {
  if (typeof raw !== 'string') return undefined
  const lower = raw.trim().toLowerCase()
  if (lower.includes('support')) return 'support'
  if (lower.includes('spirit') || lower.includes('meta') || lower.includes('persistent')) return 'spirit'
  if (lower.includes('skill') || lower.includes('active')) return 'skill'
  return undefined
}

/** Map the split Maxroll tree fields once for both the sheet and the canvas. */
export function normalizePassiveSkill(entry: Obj): Obj & { isGenericAttribute?: boolean } {
  const asc = nonEmpty(entry.ascendancy)
  // Split Maxroll trees use the same choice map for travel nodes and other variants.
  // Legacy numeric trees may have no variant information at all.
  const hasVariantInfo = typeof entry.skill_id === 'string' || typeof entry.variant_type === 'string'
  return {
    ...entry,
    isGenericAttribute: hasVariantInfo ? entry.variant_type === 'GenericAttribute' : undefined,
    isClassStart: entry.isClassStart ?? Array.isArray(entry.starting_node),
    isAscendancyStart: entry.isAscendancyStart ?? entry.is_ascendancy_root,
    isNotable: entry.isNotable ?? entry.is_notable,
    isKeystone: entry.isKeystone ?? entry.is_keystone,
    isJewelSocket: entry.isJewelSocket ?? entry.is_jewel_socket,
    ascendancyName: entry.ascendancyName ?? (asc ? resolvePoe2Ascendancy(asc).ascendancy ?? asc : undefined)
  }
}

function iterEntries(section: unknown): Array<[string, Obj]> {
  const out: Array<[string, Obj]> = []
  if (Array.isArray(section)) {
    for (let i = 0; i < section.length; i++) {
      const item = section[i]
      if (!isObj(item)) continue
      const key = nonEmpty(item.id) ?? (typeof item.id === 'number' ? String(item.id) : nonEmpty(item.name) ?? String(i))
      out.push([key, item])
    }
  } else if (isObj(section)) {
    for (const [k, v] of Object.entries(section)) {
      if (isObj(v)) out.push([k, v])
    }
  }
  return out
}

function stringList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
}

function applyTemplateValue(template: string, value: number | undefined): string {
  if (value === undefined) return template
  if (/\+#/.test(template)) {
    const signed = value >= 0 ? `+${value}` : `${value}`
    return template.replace(/\+#/g, signed).replace(/#/g, String(value))
  }
  if (template.includes('#')) {
    return template.replace(/#/g, String(value))
  }
  if (template.includes('{0}')) {
    return template.replace(/\{0\}/g, String(value))
  }
  return `${template}: ${value}`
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

export function createGameDataLookup(bundle: Partial<Record<Poe2GameDataKind, unknown>>): GameDataLookup {
  const data = isObj(bundle.data) ? bundle.data : {}
  const tree = isObj(bundle.tree) ? bundle.tree : {}
  const tradeStats = isObj(bundle.tradeStats) ? bundle.tradeStats : {}

  /* 1. Icons & Gem Tags tables */
  const iconsMap = new Map<string, string>()
  const tiles = new Map<string, string>()
  if (isObj(data.icons)) {
    for (const [k, v] of Object.entries(data.icons)) {
      if (Array.isArray(v) && /^[\w/-]+$/.test(k)) {
        // The game dictionary lists tiles in row order, sixteen per row.
        // Include a deterministic tile-order hash so CDN & Chromium caches bust whenever Maxroll shifts any tile.
        const url =
          'https://assets-ng.maxroll.gg/poe2planner/game/items/' +
          k.replaceAll('/', '.') +
          '.webp?tiles=' +
          v.length +
          '&h=' +
          hashTileList(v)
        v.forEach((leaf, i) => {
          if (typeof leaf === 'string') tiles.set((k + '/' + leaf).toLowerCase(), url + '#tile=' + i)
        })
        continue
      }
      const s = nonEmpty(v) ?? (isObj(v) ? nonEmpty(v.path) ?? nonEmpty(v.icon) ?? nonEmpty(v.url) : undefined)
      if (s) iconsMap.set(k, s)
    }
  }

  const resolveIcon = (raw: unknown): string | undefined => {
    const key = nonEmpty(raw)
    if (!key) return undefined
    const mapped = iconsMap.get(key) ?? key
    return tiles.get(mapped.toLowerCase()) ?? formatIconUrl(mapped)
  }

  const inventoryIcon = (entry: Obj): string | undefined => {
    const file = isObj(entry.visual_identity) ? nonEmpty(entry.visual_identity.dds_file) : undefined
    return file ? tiles.get(file.toLowerCase()) : undefined
  }

  const gemTagsMap = new Map<string, string>()
  if (isObj(data.gem_tags)) {
    for (const [k, v] of Object.entries(data.gem_tags)) {
      const label = nonEmpty(v) ?? (isObj(v) ? nonEmpty(v.name) ?? nonEmpty(v.label) : undefined)
      if (label) {
        gemTagsMap.set(k, label)
        gemTagsMap.set(k.toLowerCase(), label)
      }
    }
  }

  const mapTags = (raw: unknown): string[] => {
    const rawTags = stringList(raw)
    const seen = new Set<string>()
    const out: string[] = []
    for (const t of rawTags) {
      const label = gemTagsMap.get(t) ?? gemTagsMap.get(t.toLowerCase()) ?? formatWords(splitIdentifierWords(t))
      if (label && !seen.has(label)) {
        seen.add(label)
        out.push(label)
      }
    }
    return out
  }

  /* 2. Characters / Ascendancies augmented from data.min.json */
  const ascendancyTable = new Map<string, ClassAscendancyEntry>(BUILTIN_ASCENDANCY_MAP)
  for (const [classKey, ch] of iterEntries(data.characters)) {
    const className = nonEmpty(ch.name) ?? nonEmpty(ch.id)
    if (!className) continue
    ascendancyTable.set(normalizeKey(classKey), { className })
    ascendancyTable.set(normalizeKey(className), { className })
    const idKey = nonEmpty(ch.id)
    if (idKey) ascendancyTable.set(normalizeKey(idKey), { className })
    const ascList = ch.ascendancies ?? ch.ascendancy_classes
    for (const [ascKey, asc] of iterEntries(ascList)) {
      const ascName = nonEmpty(asc.name) ?? nonEmpty(asc.id)
      if (!ascName || ascName.startsWith('[DNT-UNUSED]')) continue
      ascendancyTable.set(normalizeKey(ascKey), { className, ascendancy: ascName })
      ascendancyTable.set(normalizeKey(ascName), { className, ascendancy: ascName })
      const ascId = nonEmpty(asc.id)
      if (ascId) ascendancyTable.set(normalizeKey(ascId), { className, ascendancy: ascName })
    }
  }

  /* 3. Gem Acquisition table */
  const acqByKey = new Map<string, GemAcquisitionInfo>()
  const indexAcq = (idOrName: string, entry: Obj, defaultKind?: 'skill' | 'support' | 'spirit'): void => {
    const uncutKind =
      parseUncutKind(entry.uncutKind ?? entry.kind ?? entry.type ?? entry.category) ??
      defaultKind ??
      (inferGemKindFromId(idOrName) === 'support'
        ? 'support'
        : inferGemKindFromId(idOrName) === 'spirit' || inferGemKindFromId(idOrName) === 'meta'
          ? 'spirit'
          : 'skill')
    const tier = finiteNum(entry.tier ?? entry.uncutTier ?? entry.uncutLevel ?? entry.level)
    const requiredLevel = finiteNum(entry.requiredLevel ?? entry.reqLevel ?? entry.required_level ?? entry.minLevel)
    const info: GemAcquisitionInfo = { uncutKind }
    if (tier !== undefined) info.tier = tier
    if (requiredLevel !== undefined) info.requiredLevel = requiredLevel

    const keys = [idOrName, nonEmpty(entry.id), nonEmpty(entry.name), nonEmpty(entry.base_item)]
    for (const k of keys) {
      if (!k) continue
      acqByKey.set(k, info)
      acqByKey.set(k.toLowerCase(), info)
      if (k.includes('/')) {
        const leaf = k.slice(k.lastIndexOf('/') + 1)
        if (leaf) acqByKey.set(leaf.toLowerCase(), info)
      }
      const humanized = humanizeMetadataId(k).toLowerCase()
      if (humanized && !acqByKey.has(humanized)) acqByKey.set(humanized, info)
    }
  }

  const rawAcq = bundle.gemAcquisition
  if (Array.isArray(rawAcq)) {
    for (const [k, entry] of iterEntries(rawAcq)) indexAcq(k, entry)
  } else if (isObj(rawAcq)) {
    const categorizedKeys: Array<[string, 'skill' | 'support' | 'spirit']> = [
      ['skills', 'skill'],
      ['skill', 'skill'],
      ['active', 'skill'],
      ['supports', 'support'],
      ['support', 'support'],
      ['spirit', 'spirit'],
      ['spirits', 'spirit'],
      ['spirit_gems', 'spirit']
    ]
    let matchedCategory = false
    for (const [bucket, kind] of categorizedKeys) {
      const sub = rawAcq[bucket]
      if (Array.isArray(sub) || isObj(sub)) {
        // Distinguish a category bucket from a gem literally named "skill" by checking nested object values.
        const values = Array.isArray(sub) ? sub : Object.values(sub)
        if (values.length > 0 && values.every((v) => isObj(v))) {
          matchedCategory = true
          for (const [k, entry] of iterEntries(sub)) indexAcq(k, entry, kind)
        }
      }
    }
    if (!matchedCategory) {
      for (const [k, entry] of iterEntries(rawAcq)) indexAcq(k, entry)
    }
  }

  const findAcq = (idOrName: string): GemAcquisitionInfo | undefined => {
    const trimmed = idOrName.trim()
    if (!trimmed) return undefined
    const direct = acqByKey.get(trimmed) ?? acqByKey.get(trimmed.toLowerCase())
    if (direct) return direct
    if (trimmed.includes('/')) {
      const leaf = trimmed.slice(trimmed.lastIndexOf('/') + 1).toLowerCase()
      const byLeaf = acqByKey.get(leaf)
      if (byLeaf) return byLeaf
    }
    const humanized = humanizeMetadataId(trimmed).toLowerCase()
    return humanized ? acqByKey.get(humanized) : undefined
  }

  /* 4. Gems index (active_skills, granted_effects, gem items) */
  const gemsById = new Map<string, ResolvedGemInfo>()
  const gemsByLowerId = new Map<string, ResolvedGemInfo>()
  const gemsByName = new Map<string, ResolvedGemInfo>()

  const isMetadataId = (value: string): boolean => /^Metadata\//i.test(value)

  const registerGem = (rawKey: string, entry: Obj, hintKind?: GemKind): void => {
    const baseItem = nonEmpty(entry.base_item)
    const id = nonEmpty(entry.id) ?? baseItem ?? rawKey
    const name = nonEmpty(entry.name) ?? nonEmpty(entry.display_name) ?? (humanizeMetadataId(id) || 'Unknown Gem')
    const skillGem = isObj(entry.skill_gem) ? entry.skill_gem : undefined
    const effectTags = Array.isArray(skillGem?.effects)
      ? skillGem.effects.filter(isObj).flatMap(effect => stringList(effect.tags))
      : []
    const tags = mapTags(entry.gem_tags ?? (effectTags.length ? effectTags : entry.tags))
      .map(t => t.replace(/^\[(?:[^|\]]+\|)?([^\]]+)\]$/, '$1'))
    const lowerTags = new Set([...tags, ...effectTags].map((t) => t.toLowerCase()))
    const spiritCost = finiteNum(entry.spiritCost ?? entry.spirit_cost ?? entry.spirit ?? entry.reservation)
    const acq = findAcq(id) ?? (baseItem ? findAcq(baseItem) : undefined) ?? findAcq(name)

    let kind: GemKind
    if (
      entry.support === true ||
      entry.is_support === true ||
      entry.kind === 'support' ||
      hintKind === 'support' ||
      lowerTags.has('support') ||
      (typeof entry.item_class === 'string' && /support/i.test(entry.item_class)) ||
      inferGemKindFromId(id) === 'support'
    ) {
      kind = 'support'
    } else if (
      entry.is_meta === true ||
      entry.kind === 'meta' ||
      lowerTags.has('meta') ||
      inferGemKindFromId(id) === 'meta'
    ) {
      kind = 'meta'
    } else if (
      entry.is_spirit === true ||
      entry.kind === 'spirit' ||
      (spiritCost !== undefined && spiritCost > 0) ||
      lowerTags.has('persistent') ||
      lowerTags.has('spirit') ||
      acq?.uncutKind === 'spirit' ||
      inferGemKindFromId(id) === 'spirit'
    ) {
      kind = 'spirit'
    } else {
      kind = hintKind ?? 'active'
    }

    const attribute = parseAttribute(entry.attribute ?? entry.primary_attribute ?? entry.color, skillGem ?? entry)
    const effect = Array.isArray(skillGem?.effects) ? skillGem.effects.find(isObj) : undefined
    const grant = effect && isObj(data.granted_effects) ? data.granted_effects[String(effect.granted_effect)] : undefined
    const active = isObj(grant) && isObj(data.active_skills) ? data.active_skills[String(grant.active_skill)] : undefined
    const art = nonEmpty(skillGem?.support_image) ?? (isObj(active) ? nonEmpty(active.icon) : undefined)
    const icon = (art && tiles.get(art.toLowerCase())) || inventoryIcon(entry) || resolveIcon(entry.icon ?? entry.icon_dds ?? entry.image)
    const description = nonEmpty(effect?.support_text) ?? (isObj(active) ? nonEmpty(active.description) : undefined)
    const craftingLevel = finiteNum(skillGem?.crafting_level)
    const uncutTier = finiteNum(entry.uncutTier ?? entry.tier) ??
      (craftingLevel && craftingLevel > 0 ? craftingLevel : acq?.tier)
    const requiredLevel = finiteNum(entry.requiredLevel ?? entry.required_level ?? entry.reqLevel) ?? acq?.requiredLevel

    const prev =
      gemsById.get(id) ??
      gemsByLowerId.get(id.toLowerCase()) ??
      (baseItem ? gemsById.get(baseItem) ?? gemsByLowerId.get(baseItem.toLowerCase()) : undefined)
    const canonicalId = isMetadataId(id) ? id : prev && isMetadataId(prev.id) ? prev.id : prev?.id ?? id
    const merged: ResolvedGemInfo = {
      id: canonicalId,
      name: nonEmpty(entry.name) ?? nonEmpty(entry.display_name) ?? prev?.name ?? name,
      kind: prev && prev.kind !== 'active' && kind === 'active' ? prev.kind : kind,
      attribute: attribute !== 'none' ? attribute : prev?.attribute ?? 'none',
      tags: tags.length > 0 ? tags : prev?.tags ?? []
    }
    if (kind === 'support' && effectTags.length && !lowerTags.has('lineage') && !lowerTags.has('persistent')) {
      merged.reusableSupport = true
    }
    if (description) merged.description = description.replace(/\[(?:[^|\]]*\|)?([^\]]+)\]/g, '$1')
    const finalSpirit = spiritCost ?? prev?.spiritCost
    if (finalSpirit !== undefined) merged.spiritCost = finalSpirit
    const finalTier = uncutTier ?? prev?.uncutTier
    if (finalTier !== undefined) merged.uncutTier = finalTier
    const finalReq = requiredLevel ?? prev?.requiredLevel
    if (finalReq !== undefined) merged.requiredLevel = finalReq
    const finalIcon = icon ?? prev?.icon
    if (finalIcon !== undefined) merged.icon = finalIcon

    const canWrite = (existing: ResolvedGemInfo | undefined): boolean =>
      !existing || !isMetadataId(existing.id) || isMetadataId(merged.id)

    if (canWrite(gemsById.get(merged.id))) {
      gemsById.set(merged.id, merged)
      gemsByLowerId.set(merged.id.toLowerCase(), merged)
    }
    if (canWrite(gemsByLowerId.get(rawKey.toLowerCase()))) {
      gemsByLowerId.set(rawKey.toLowerCase(), merged)
    }
    if (merged.id.includes('/')) {
      const leaf = merged.id.slice(merged.id.lastIndexOf('/') + 1).toLowerCase()
      if (leaf && canWrite(gemsByLowerId.get(leaf))) gemsByLowerId.set(leaf, merged)
    }
    if (baseItem && canWrite(gemsById.get(baseItem))) {
      gemsById.set(baseItem, merged)
      gemsByLowerId.set(baseItem.toLowerCase(), merged)
    }
    const nameKey = merged.name.toLowerCase()
    if (canWrite(gemsByName.get(nameKey))) {
      gemsByName.set(nameKey, merged)
    }
  }

  const grantedEffectsMap = isObj(data.granted_effects) ? data.granted_effects : {}
  const activeSkillsMap = isObj(data.active_skills) ? data.active_skills : {}

  const mergeGemLinks = (entry: Obj): Obj => {
    const geKey = nonEmpty(entry.granted_effect)
    const geRaw = geKey && isObj(grantedEffectsMap[geKey]) ? (grantedEffectsMap[geKey] as Obj) : undefined
    const asKey = nonEmpty(entry.active_skill) ?? (geRaw ? nonEmpty(geRaw.active_skill) : undefined)
    const asRaw = asKey && isObj(activeSkillsMap[asKey]) ? (activeSkillsMap[asKey] as Obj) : undefined
    if (!geRaw && !asRaw) return entry
    const { id: _asId, ...asRest } = asRaw ?? {}
    const { id: _geId, ...geRest } = geRaw ?? {}
    return {
      ...asRest,
      ...geRest,
      ...entry
    }
  }

  // Register least-specific to most-specific so canonical Metadata/ item entries take precedence.
  for (const [k, entry] of iterEntries(data.active_skills)) {
    registerGem(k, entry, 'active')
  }
  for (const [k, entry] of iterEntries(data.granted_effects)) {
    registerGem(k, mergeGemLinks(entry))
  }
  for (const [k, entry] of iterEntries(data.items)) {
    const cls = nonEmpty(entry.item_class ?? entry.itemClass) ?? ''
    if (/\/gems\//i.test(k) || /gem/i.test(cls) || entry.granted_effect !== undefined) {
      registerGem(k, mergeGemLinks(entry))
    }
  }

  /* 5. Item Bases index */
  const itemsById = new Map<string, ResolvedItemBase>()
  const itemsByLower = new Map<string, ResolvedItemBase>()

  const registerItemBase = (rawKey: string, entry: Obj): void => {
    const id = nonEmpty(entry.id) ?? rawKey
    const name = nonEmpty(entry.name) ?? nonEmpty(entry.display_name) ?? (humanizeMetadataId(id) || 'Unknown Item')
    const itemClass = nonEmpty(entry.item_class ?? entry.itemClass ?? entry.class ?? entry.type) ?? inferItemClassFromId(id)
    const icon = inventoryIcon(entry) ?? resolveIcon(entry.icon ?? entry.icon_dds ?? entry.image)
    const implicits = stringList(entry.implicits)
    const resolved: ResolvedItemBase = { id, name }
    if (itemClass) resolved.itemClass = itemClass
    if (icon) resolved.icon = icon
    if (implicits.length > 0) resolved.implicits = implicits

    itemsById.set(id, resolved)
    itemsByLower.set(id.toLowerCase(), resolved)
    itemsByLower.set(rawKey.toLowerCase(), resolved)
    if (icon && !itemsByLower.has(name.toLowerCase())) itemsByLower.set(name.toLowerCase(), resolved)
    if (id.includes('/')) {
      const leaf = id.slice(id.lastIndexOf('/') + 1).toLowerCase()
      if (leaf && !itemsByLower.has(leaf)) itemsByLower.set(leaf, resolved)
    }
  }

  for (const [k, entry] of iterEntries(data.item_templates)) registerItemBase(k, entry)
  for (const [k, entry] of iterEntries(data.items)) registerItemBase(k, entry)

  /* 6. Uniques index */
  const uniquesByKey = new Map<string, ResolvedUniqueInfo>()
  const indexUniquesSource = (source: unknown): void => {
    const unwrapped = isObj(source) && (isObj(source.uniques) || Array.isArray(source.uniques)) ? source.uniques : source
    for (const [k, entry] of iterEntries(unwrapped)) {
      const id = nonEmpty(entry.id) ?? k
      const name = nonEmpty(entry.name) ?? humanizeMetadataId(id)
      if (!name) continue
      const unique: ResolvedUniqueInfo = { id, name }
      const base = nonEmpty(entry.base ?? entry.baseType ?? entry.base_type ?? entry.item_base)
      if (base) unique.base = base
      const stats = stringList(entry.stats ?? entry.mods ?? entry.explicits)
      if (stats.length > 0) unique.stats = stats
      const flavour = nonEmpty(entry.flavour ?? entry.flavor ?? entry.flavour_text)
      if (flavour) unique.flavour = flavour
      const icon = resolveIcon(entry.icon ?? entry.image)
      if (icon) unique.icon = icon

      uniquesByKey.set(id, unique)
      uniquesByKey.set(id.toLowerCase(), unique)
      uniquesByKey.set(k.toLowerCase(), unique)
      uniquesByKey.set(name.toLowerCase(), unique)
    }
  }
  indexUniquesSource(data.uniques)
  indexUniquesSource(bundle.uniques)

  /* 7. Mod / Trade Stat labels */
  const statTemplates = new Map<string, string>()
  const indexStatMap = (section: unknown): void => {
    if (Array.isArray(section)) {
      for (const item of section) {
        if (!isObj(item)) continue
        const id = nonEmpty(item.id)
        const text = nonEmpty(item.text ?? item.label ?? item.description ?? item.name)
        if (id && text) {
          statTemplates.set(id, text)
          statTemplates.set(id.toLowerCase(), text)
        }
      }
      return
    }
    if (!isObj(section)) return
    for (const [k, v] of Object.entries(section)) {
      const text =
        nonEmpty(v) ??
        (isObj(v) ? nonEmpty(v.text ?? v.label ?? v.description ?? v.name) : undefined)
      if (text) {
        statTemplates.set(k, text)
        statTemplates.set(k.toLowerCase(), text)
      }
    }
  }

  indexStatMap(data.mods)
  indexStatMap(data.stats)
  indexStatMap(data.stat_descriptions)
  indexStatMap(tradeStats.strings)
  indexStatMap(tradeStats.pseudo)
  indexStatMap(tradeStats.stats)

  // Support GGG/Maxroll trade_stats.json grouped `types: [{ label, entries: [{ id, text }] }]`
  const tradeTypeGroups = Array.isArray(tradeStats.types)
    ? tradeStats.types
    : isObj(tradeStats.types)
      ? Object.values(tradeStats.types)
      : []
  for (const group of tradeTypeGroups) {
    if (isObj(group) && group.entries !== undefined) {
      indexStatMap(group.entries)
    }
  }

  // Resolve aliases after base stat templates so `alias -> targetStatId` resolves to the target's template.
  if (isObj(tradeStats.aliases)) {
    for (const [alias, target] of Object.entries(tradeStats.aliases)) {
      const targetStr =
        nonEmpty(target) ?? (isObj(target) ? nonEmpty(target.id ?? target.text ?? target.label) : undefined)
      if (!targetStr) continue
      const resolved = statTemplates.get(targetStr) ?? statTemplates.get(targetStr.toLowerCase()) ?? targetStr
      statTemplates.set(alias, resolved)
      statTemplates.set(alias.toLowerCase(), resolved)
    }
  }

  /* 8. Liquid Emotions & Passive Nodes & Anoint Recipes */
  const emotionNames = new Map<string, string>()
  if (Array.isArray(data.liquid_emotions)) {
    data.liquid_emotions.forEach((item, idx) => {
      const label = nonEmpty(item) ?? (isObj(item) ? nonEmpty(item.name ?? item.id) : undefined)
      if (!label) return
      emotionNames.set(String(idx), label)
      if (isObj(item) && nonEmpty(item.id)) {
        emotionNames.set(String(item.id), label)
        emotionNames.set(String(item.id).toLowerCase(), label)
      }
    })
  } else if (isObj(data.liquid_emotions)) {
    for (const [k, v] of Object.entries(data.liquid_emotions)) {
      const label = nonEmpty(v) ?? (isObj(v) ? nonEmpty(v.name ?? v.label ?? v.id) : undefined)
      if (!label) continue
      emotionNames.set(k, label)
      emotionNames.set(k.toLowerCase(), label)
      if (isObj(v) && nonEmpty(v.id)) {
        emotionNames.set(String(v.id), label)
        emotionNames.set(String(v.id).toLowerCase(), label)
      }
    }
  }

  const resolveEmotion = (raw: unknown): string | undefined => {
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return emotionNames.get(String(raw)) ?? `Emotion ${raw}`
    }
    const s = nonEmpty(raw)
    if (!s) return undefined
    return emotionNames.get(s) ?? emotionNames.get(s.toLowerCase()) ?? humanizeMetadataId(s)
  }

  const describePassive=passiveStats(data.translations)
  const passiveNodes = new Map<number, ResolvedPassiveNode>()
  const anointById = new Map<number, AnointRecipe>()
  const anointByName = new Map<string, AnointRecipe>()

  const registerPassive = (rawKey: string, entry: Obj): void => {
    const id = finiteNum(entry.id) ?? finiteNum(rawKey) ?? finiteNum(entry.skill)
    if (id === undefined) return
    const prev = passiveNodes.get(id)

    const name = nonEmpty(entry.name) ?? prev?.name ?? `Passive ${id}`
    const stats = isObj(entry.stats) ? describePassive(entry.stats) : stringList(entry.stats)
    if (typeof entry.granted_skill==='string')stats.push('Grants '+humanizeMetadataId(entry.granted_skill).replace(/^Skill Gem (Ascendancy )?/i,''))
    const mergedStats = stats.length > 0 ? stats : prev?.stats ?? []

    const node: ResolvedPassiveNode = {
      id,
      name,
      stats: mergedStats
    }
    const isNotable = entry.isNotable === true || entry.notable === true || prev?.isNotable === true
    const isKeystone = entry.isKeystone === true || entry.keystone === true || prev?.isKeystone === true
    const isClassStart =
      entry.isClassStart === true ||
      entry.classStart === true ||
      entry.classStartIndex !== undefined ||
      prev?.isClassStart === true
    const isAscendancyStart =
      entry.isAscendancyStart === true || entry.ascendancyStart === true || prev?.isAscendancyStart === true
    const ascendancyName = nonEmpty(entry.ascendancyName ?? entry.ascendancy) ?? prev?.ascendancyName
    const isAscendancy =
      entry.isAscendancy === true || isAscendancyStart || Boolean(ascendancyName) || prev?.isAscendancy === true
    const icon = resolveIcon(entry.icon) ?? prev?.icon

    if (isNotable) node.isNotable = true
    if (isKeystone) node.isKeystone = true
    if (isClassStart) node.isClassStart = true
    if (isAscendancy) node.isAscendancy = true
    if (isAscendancyStart) node.isAscendancyStart = true
    const isGenericAttribute = entry.isGenericAttribute ?? prev?.isGenericAttribute
    if (typeof isGenericAttribute === 'boolean') node.isGenericAttribute = isGenericAttribute
    if (entry.is_just_icon === true || prev?.isJustIcon) node.isJustIcon = true
    if (ascendancyName) node.ascendancyName = ascendancyName
    if (icon) node.icon = icon

    passiveNodes.set(id, node)

    const rawRecipe = entry.recipe ?? entry.emotions ?? entry.liquid_emotions ?? entry.oils ?? entry.anoint
    if (Array.isArray(rawRecipe) && rawRecipe.length > 0) {
      const emotions = rawRecipe.map(resolveEmotion).filter((e): e is string => Boolean(e))
      if (emotions.length > 0) {
        const recipe: AnointRecipe = {
          passiveId: id,
          passiveName: node.name,
          emotions
        }
        if (node.stats.length > 0) recipe.stats = node.stats
        anointById.set(id, recipe)
        anointByName.set(node.name.toLowerCase(), recipe)
      }
    }
  }

  const passiveSkillsByKey = new Map<string, Obj>()
  for (const [k, entry] of iterEntries(tree.passive_skills)) {
    passiveSkillsByKey.set(k, entry)
    const numId = finiteNum(entry.id ?? entry.skill)
    if (numId !== undefined) passiveSkillsByKey.set(String(numId), entry)
  }

  const mergePassiveSkillRef = (entry: Obj): Obj => {
    const skillRef = nonEmpty(entry.skill_id) ?? finiteNum(entry.skill)
    if (skillRef === undefined) return entry
    const referenced = passiveSkillsByKey.get(String(skillRef))
    if (!referenced) return entry
    const { id: _skillId, ...rest } = referenced
    return { ...rest, ...entry }
  }

  const passiveTreeNodes = isObj(tree.passive_tree) ? tree.passive_tree.nodes : undefined
  const atlasTreeNodes = isObj(tree.atlas_passive_tree) ? tree.atlas_passive_tree.nodes : undefined
  const atlasSubTreeNodes: unknown[] = []
  if (isObj(tree.atlas_sub_trees)) {
    for (const sub of Object.values(tree.atlas_sub_trees)) {
      if (isObj(sub) && sub.nodes !== undefined) atlasSubTreeNodes.push(sub.nodes)
    }
  } else if (Array.isArray(tree.atlas_sub_trees)) {
    for (const sub of tree.atlas_sub_trees) {
      if (isObj(sub) && sub.nodes !== undefined) atlasSubTreeNodes.push(sub.nodes)
    }
  }

  for (const source of [tree.nodes, passiveTreeNodes, atlasTreeNodes, ...atlasSubTreeNodes]) {
    for (const [k, entry] of iterEntries(source)) registerPassive(k, normalizePassiveSkill(mergePassiveSkillRef(entry)))
  }
  for (const [k, entry] of iterEntries(tree.passive_skills)) {
    registerPassive(k, entry)
  }

  // Optional external anoint recipe table in data.min.json
  const extraAnoints = data.anoints ?? data.anoint_recipes
  if (isObj(extraAnoints)) {
    for (const [k, v] of Object.entries(extraAnoints)) {
      const id = finiteNum(k)
      if (id === undefined) continue
      const list = Array.isArray(v) ? v : isObj(v) && Array.isArray(v.emotions) ? v.emotions : undefined
      if (!list || list.length === 0) continue
      const emotions = list.map(resolveEmotion).filter((e): e is string => Boolean(e))
      if (emotions.length === 0) continue
      const node = passiveNodes.get(id)
      const passiveName = (isObj(v) ? nonEmpty(v.passiveName ?? v.name) : undefined) ?? node?.name ?? `Passive ${id}`
      const recipe: AnointRecipe = { passiveId: id, passiveName, emotions }
      if (node && node.stats.length > 0) recipe.stats = node.stats
      anointById.set(id, recipe)
      anointByName.set(passiveName.toLowerCase(), recipe)
    }
  }

  /* 9. Public GameDataLookup implementation */
  const lookup: GameDataLookup = {
    humanizeMetadataId,

    gemById(id: string): ResolvedGemInfo {
      const trimmed = canonicalGemId(id.trim())
      if (trimmed) {
        const hit = gemsById.get(trimmed) ?? gemsByLowerId.get(trimmed.toLowerCase())
        if (hit) return hit
        if (trimmed.includes('/')) {
          const leafHit = gemsByLowerId.get(trimmed.slice(trimmed.lastIndexOf('/') + 1).toLowerCase())
          if (leafHit) return leafHit
        }
        const humanized = humanizeMetadataId(trimmed)
        const nameHit = humanized ? gemsByName.get(humanized.toLowerCase()) : undefined
        if (nameHit) return nameHit
      }

      const fallbackName = humanizeMetadataId(trimmed) || 'Unknown Gem'
      const acq = findAcq(trimmed) ?? findAcq(fallbackName)
      let kind = inferGemKindFromId(trimmed)
      if (kind === 'active' && acq?.uncutKind === 'support') kind = 'support'
      if (kind === 'active' && acq?.uncutKind === 'spirit') kind = 'spirit'

      const fallback: ResolvedGemInfo = {
        id: trimmed || id,
        name: fallbackName,
        kind,
        attribute: 'none',
        tags: []
      }
      if (acq?.tier !== undefined) fallback.uncutTier = acq.tier
      if (acq?.requiredLevel !== undefined) fallback.requiredLevel = acq.requiredLevel
      return fallback
    },

    gemByName(name: string): ResolvedGemInfo | undefined {
      const trimmed = name.trim().toLowerCase()
      if (!trimmed) return undefined
      return gemsByName.get(trimmed)
    },

    gemAcquisition(idOrName: string): GemAcquisitionInfo | undefined {
      const trimmed = canonicalGemId(idOrName.trim())
      const direct = findAcq(trimmed)
      if (direct) return direct
      if (!trimmed) return undefined
      const gem =
        gemsById.get(trimmed) ??
        gemsByLowerId.get(trimmed.toLowerCase()) ??
        gemsByName.get(trimmed.toLowerCase())
      if (!gem) return undefined
      const viaGem = findAcq(gem.id) ?? findAcq(gem.name)
      if (viaGem) return viaGem
      if (gem.uncutTier !== undefined || gem.requiredLevel !== undefined) {
        const uncutKind: GemAcquisitionInfo['uncutKind'] =
          gem.kind === 'support' ? 'support' : gem.kind === 'spirit' || gem.kind === 'meta' ? 'spirit' : 'skill'
        const info: GemAcquisitionInfo = { uncutKind }
        if (gem.uncutTier !== undefined) info.tier = gem.uncutTier
        if (gem.requiredLevel !== undefined) info.requiredLevel = gem.requiredLevel
        return info
      }
      return undefined
    },

    itemBase(id: string): ResolvedItemBase {
      const trimmed = id.trim()
      if (trimmed) {
        const hit = itemsById.get(trimmed) ?? itemsByLower.get(trimmed.toLowerCase())
        if (hit) return hit
        if (trimmed.includes('/')) {
          const leafHit = itemsByLower.get(trimmed.slice(trimmed.lastIndexOf('/') + 1).toLowerCase())
          if (leafHit) return leafHit
        }
      }
      const itemClass = inferItemClassFromId(trimmed)
      const fallback: ResolvedItemBase = {
        id: trimmed || id,
        name: humanizeMetadataId(trimmed) || 'Unknown Item'
      }
      if (itemClass) fallback.itemClass = itemClass
      return fallback
    },

    uniqueById(id: string): ResolvedUniqueInfo | undefined {
      const trimmed = id.trim()
      if (!trimmed) return undefined
      return uniquesByKey.get(trimmed) ?? uniquesByKey.get(trimmed.toLowerCase())
    },

    modLabel(statId: string, value?: number): string {
      const trimmed = statId.trim()
      const template =
        (trimmed ? statTemplates.get(trimmed) ?? statTemplates.get(trimmed.toLowerCase()) : undefined) ??
        (Object.hasOwn(TRADE_FILTERS,trimmed)?TRADE_FILTERS[trimmed]:undefined) ??
        (humanizeMetadataId(trimmed.replace(/^pseudo\.pseudo_/,'').replace(/^filters\.[a-z_]+\./,'')) || 'Unknown Stat')
      return applyTemplateValue(template, value)
    },

    anointRecipe(passiveIdOrName: string | number): AnointRecipe | undefined {
      if (typeof passiveIdOrName === 'number') {
        return anointById.get(passiveIdOrName)
      }
      const trimmed = passiveIdOrName.trim()
      if (!trimmed) return undefined
      if (/^\d+$/.test(trimmed)) {
        const byNum = anointById.get(Number(trimmed))
        if (byNum) return byNum
      }
      return anointByName.get(trimmed.toLowerCase())
    },

    passiveNode(id: number): ResolvedPassiveNode | undefined {
      return passiveNodes.get(id)
    },

    ascendancyLabel(raw: string | undefined): AscendancyLabel {
      return resolvePoe2Ascendancy(raw, ascendancyTable)
    },

    iconUrl(key: string | undefined): string | undefined {
      return formatIconUrl(key)
    }
  }

  return lookup
}
