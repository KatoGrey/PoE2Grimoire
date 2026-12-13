// Pure Path of Exile 2 clipboard parser (Ctrl+C and Ctrl+Alt+C).
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import type {
  AdvancedAffixInfo,
  GearSlotKey,
  ParsedClipboardEntry,
  ParsedCurrency,
  ParsedEquipment,
  ParsedSkillGem,
  ParsedSupportGem,
  ParsedUncutGem,
  ParsedWaystone,
  Poe2Rarity
} from '@shared/poe2-types'

/* ------------------------------------------------------------------ */
/* Constants & Lookup Tables                                           */
/* ------------------------------------------------------------------ */

const SECTION_DIVIDER_RE = /^-{6,}$/

const RARITY_MAP: Record<string, Poe2Rarity> = {
  normal: 'normal',
  magic: 'magic',
  rare: 'rare',
  unique: 'unique',
  'unique (foil)': 'unique',
  relic: 'unique',
  currency: 'currency',
  gem: 'gem',
  quest: 'quest'
}

const SLOT_CANDIDATES_BY_CLASS: Record<string, GearSlotKey[]> = {
  // 2H weapons
  staves: ['Weapon', 'Weapon2'],
  staff: ['Weapon', 'Weapon2'],
  warstaves: ['Weapon', 'Weapon2'],
  warstaff: ['Weapon', 'Weapon2'],
  quarterstaves: ['Weapon', 'Weapon2'],
  quarterstaff: ['Weapon', 'Weapon2'],
  talismans: ['Weapon', 'Weapon2'],
  talisman: ['Weapon', 'Weapon2'],
  'two hand maces': ['Weapon', 'Weapon2'],
  'two handed maces': ['Weapon', 'Weapon2'],
  'two hand mace': ['Weapon', 'Weapon2'],
  bows: ['Weapon', 'Weapon2'],
  bow: ['Weapon', 'Weapon2'],
  crossbows: ['Weapon', 'Weapon2'],
  crossbow: ['Weapon', 'Weapon2'],
  'two hand swords': ['Weapon', 'Weapon2'],
  'two handed swords': ['Weapon', 'Weapon2'],
  'two hand sword': ['Weapon', 'Weapon2'],
  'two hand axes': ['Weapon', 'Weapon2'],
  'two handed axes': ['Weapon', 'Weapon2'],
  'two hand axe': ['Weapon', 'Weapon2'],

  // Wands, spears and flails are one-handed but cannot be dual-wielded.
  wands: ['Weapon', 'Weapon2'],
  wand: ['Weapon', 'Weapon2'],
  sceptres: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  sceptre: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one hand maces': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one handed maces': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one hand mace': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  spears: ['Weapon', 'Weapon2'],
  spear: ['Weapon', 'Weapon2'],
  flails: ['Weapon', 'Weapon2'],
  flail: ['Weapon', 'Weapon2'],
  daggers: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  dagger: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  claws: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  claw: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one hand swords': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one handed swords': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one hand sword': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one hand axes': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one handed axes': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
  'one hand axe': ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],

  // Off-hand
  shields: ['Offhand', 'Offhand2'],
  shield: ['Offhand', 'Offhand2'],
  bucklers: ['Offhand', 'Offhand2'],
  buckler: ['Offhand', 'Offhand2'],
  foci: ['Offhand', 'Offhand2'],
  focus: ['Offhand', 'Offhand2'],
  quivers: ['Offhand', 'Offhand2'],
  quiver: ['Offhand', 'Offhand2'],

  // Armour, jewellery, flasks, charms
  helmets: ['Helm'],
  helmet: ['Helm'],
  'body armours': ['BodyArmour'],
  'body armour': ['BodyArmour'],
  gloves: ['Gloves'],
  boots: ['Boots'],
  amulets: ['Amulet'],
  amulet: ['Amulet'],
  rings: ['Ring', 'Ring2'],
  ring: ['Ring', 'Ring2'],
  belts: ['Belt'],
  belt: ['Belt'],
  'life flasks': ['Flask1'],
  'life flask': ['Flask1'],
  'mana flasks': ['Flask2'],
  'mana flask': ['Flask2'],
  charms: ['Charm1', 'Charm2', 'Charm3'],
  charm: ['Charm1', 'Charm2', 'Charm3'],

  // Jewels (no paperdoll GearSlotKey)
  jewels: [],
  jewel: [],
  'time-lost jewels': []
}

const POE2_BODY_SIGNATURE_RE =
  /^(?:Item Level:|Requirements:|Requires:?\s|Quality(?:\s*\([^)]+\))?:|Sockets:|Level:|Gem Level:|(?:(?:Support|Gem)\s+)?Tier:|Waystone Tier:|Waystone Drop Chance:|Stack Size:|Physical Damage:|Elemental Damage:|Chaos Damage:|Armour:|Evasion Rating:|Energy Shield:|Block chance:|Chance to Block:|Attacks per Second:|Critical (?:Hit|Strike) Chance:|Reservation:|Spirit:|Cost:|Cost Multiplier:|Recovers |Consumes |Lasts |Charm Slots:|Corrupted$|Unidentified$|Mirrored$|\{\s*(?:(?:Fractured|Desecrated|Corrupted|Master\s+Crafted|Crafted)\s+)?(?:Prefix|Suffix|Implicit|Enchant|Rune|Unique)\b)|(?:\((?:implicit|rune|enchant|fractured|desecrated|augmented)\))\s*$/i

const TRAILING_TAG_RE =
  /\s*\((augmented|implicit|enchant|rune|fractured|desecrated|crafted|unmet|scourged|unscalable|fire|cold|lightning|chaos|physical)\)\s*$/i

const ROLL_RANGE_RE =
  /(\d+(?:\.\d+)?)\(\s*[+-]?\d+(?:\.\d+)?\s*[-–]\s*[+-]?\d+(?:\.\d+)?\s*\)/g

const CURRENCY_CLASS_RE =
  /^(?:Stackable\s+Currency|Currency|Socketables?|Runes?|Soul\s+Cores?|Augments?|Catalysts?|Distilled\s+Emotions?|Emotions?|Omens?|Essences?|Map\s+Fragments?|Pinnacle\s+Keys?|Breach\s+Splinters?|Splinters?|Quest\s+Items?)$/i

const UNCUT_CLASS_RE = /^Uncut\s+(Skill|Support|Spirit)\s+Gems?$/i
const UNCUT_NAME_RE = /^Uncut\s+(Skill|Support|Spirit)\s+Gem\b/i

const GEM_CLASS_RE = /^(?:(?:Active\s+)?Skill|Spirit|Persistent\s+Buff|Meta)\s+Gems?$/i
const SUPPORT_GEM_CLASS_RE = /^(?:Lineage\s+)?Support\s+Gems?$/i

const WAYSTONE_PROPERTY_RE =
  /^(?:Waystone Tier|Waystone Drop Chance|Item Quantity|Item Rarity|Monster Pack Size|Magic Monsters|Rare Monsters|Revives Available|Delirium|Area Level|Quality):/i

const EQUIPMENT_PROPERTY_RE =
  /^(?:Quality(?:\s*\([^)]+\))?|Armour|Evasion Rating|Energy Shield|Block chance|Chance to Block|Physical Damage|Elemental Damage|Fire Damage|Cold Damage|Lightning Damage|Chaos Damage|Critical Hit Chance|Critical Strike Chance|Attacks per Second|Weapon Range|Reload Time|Spirit|Sockets|Charm Slots|Limited to|Radius):/i

const FLASK_CHARM_PROPERTY_RE =
  /^(?:Recovers\s+\d|Consumes\s+\d|Currently has\s+\d|Lasts\s+\d|Used when\s+)/i

const BOILERPLATE_LINE_RE =
  /^(?:Corrupted|Unidentified|Mirrored|Split|Foil Unique|Note:.*|Place into an allocated Jewel Socket.*|Right click to .*|Used automatically when .*|Can only hold charges .*|Can be Socketed .*|Can be used in a Map Device.*|Hold (?:Alt|Shift) .*|Shift click .*|Cannot use this item.*|Item cannot be modified.*)$/i

/* ------------------------------------------------------------------ */
/* Internal Types                                                      */
/* ------------------------------------------------------------------ */

interface ParsedHeader {
  hasItemClass: boolean
  itemClass: string
  rarity: Poe2Rarity
  name: string
  baseType: string
}

type ModBucket = 'implicit' | 'enchant' | 'rune' | 'fractured' | 'desecrated' | 'explicit'

interface AdvancedHeaderInfo {
  affixSide?: 'prefix' | 'suffix'
  bucket?: Exclude<ModBucket, 'explicit'>
  name?: string
  tier?: number
}

interface PendingAffix {
  side: 'prefix' | 'suffix'
  name?: string
  tier?: number
  lines: string[]
}

/* ------------------------------------------------------------------ */
/* Low-level Parsing Helpers                                           */
/* ------------------------------------------------------------------ */

function normalizeText(text: string): string {
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  return withoutBom.replace(/\r\n?/g, '\n')
}

function splitSections(normalized: string): string[][] {
  const sections: string[][] = []
  let current: string[] = []

  for (const rawLine of normalized.split('\n')) {
    const trimmed = rawLine.trim()
    if (SECTION_DIVIDER_RE.test(trimmed)) {
      if (current.length > 0) {
        sections.push(current)
        current = []
      }
      continue
    }
    if (trimmed.length > 0) {
      current.push(trimmed)
    }
  }

  if (current.length > 0) {
    sections.push(current)
  }

  return sections
}

function parseFiniteInt(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const cleaned = raw.replace(/,/g, '').trim()
  if (!/^[+-]?\d+$/.test(cleaned)) return undefined
  const num = Number.parseInt(cleaned, 10)
  return Number.isFinite(num) ? num : undefined
}

function parseFiniteFloat(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const cleaned = raw.replace(/,/g, '').trim()
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(cleaned)) return undefined
  const num = Number.parseFloat(cleaned)
  return Number.isFinite(num) ? num : undefined
}

function parseRomanOrInt(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim().toUpperCase()
  if (trimmed === 'I') return 1
  if (trimmed === 'II') return 2
  if (trimmed === 'III') return 3
  if (trimmed === 'IV') return 4
  if (trimmed === 'V') return 5
  return parseFiniteInt(trimmed)
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function stripRollRanges(line: string): string {
  return line.replace(ROLL_RANGE_RE, '$1')
}

function extractLineTags(rawLine: string): { text: string; tags: Set<string> } {
  const tags = new Set<string>()
  let text = rawLine.trim()

  while (true) {
    const match = TRAILING_TAG_RE.exec(text)
    if (!match) break
    tags.add(match[1].toLowerCase())
    text = text.slice(0, match.index).trim()
  }

  return { text: stripRollRanges(text).trim(), tags }
}

function parseAdvancedHeader(line: string): AdvancedHeaderInfo | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith('{')) return null

  // Complete `{ ... }` advanced header
  if (trimmed.endsWith('}')) {
    const inner = trimmed.slice(1, -1).trim()
    if (!inner) return null

    // Only inspect the modifier-type prefix before any quoted affix name,
    // tier/rank parenthetical, or dash tag separator so affix names like
    // "of the Rune" or trailing tags cannot misclassify bucket/affixSide.
    const kindPart = inner.split(/["—–(]|\s+-\s+/)[0].trim()

    const info: AdvancedHeaderInfo = {}
    if (/\bPrefix\s+Modifier\b/i.test(kindPart)) {
      info.affixSide = 'prefix'
    } else if (/\bSuffix\s+Modifier\b/i.test(kindPart)) {
      info.affixSide = 'suffix'
    }

    if (/\bFractured\b/i.test(kindPart)) {
      info.bucket = 'fractured'
    } else if (/\bDesecrated\b/i.test(kindPart)) {
      info.bucket = 'desecrated'
    } else if (/\bImplicit\b/i.test(kindPart)) {
      info.bucket = 'implicit'
    } else if (/\bEnchant\b/i.test(kindPart)) {
      info.bucket = 'enchant'
    } else if (/\b(?:Rune|Soul\s+Core)\b/i.test(kindPart)) {
      info.bucket = 'rune'
    }

    const nameMatch = /"([^"]+)"/.exec(inner)
    if (nameMatch) {
      info.name = nameMatch[1].trim()
    }

    const tierMatch = /\(\s*Tier:?\s*(\d+)\s*\)/i.exec(inner)
    if (tierMatch) {
      info.tier = parseFiniteInt(tierMatch[1])
    }

    return info
  }

  // Malformed / truncated unclosed modifier header like `{ Prefix Modifier "Broken`
  if (
    /^\{\s*(?:(?:Fractured|Desecrated|Corrupted|Master\s+Crafted|Crafted|Unique|Implicit|Enchant|Rune|Soul\s+Core)\s+)*(?:Prefix|Suffix|Implicit|Enchant|Unique|Rune)?\s*Modifier\b/i.test(
      trimmed
    )
  ) {
    return {}
  }

  return null
}

function parseSocketsCount(rawValue: string): number {
  const { text } = extractLineTags(rawValue)
  if (!text) return 0

  const asInt = parseFiniteInt(text)
  if (asInt !== undefined && asInt >= 0) return asInt

  const tokens = text.split(/[\s-]+/).filter(Boolean)
  if (tokens.length === 0) return 0

  let count = 0
  for (const token of tokens) {
    if (/^[SRGBWAO]$/i.test(token)) {
      count += 1
    }
  }
  return count
}

/** Local item DPS from the damage properties, never character or skill DPS. */
export function weaponDamage(propState: {
  aps?: number; physAvg: number; eleAvg: number; chaosAvg: number; critChance?: number
}): ParsedEquipment['weaponDps'] {
  let weaponDps: ParsedEquipment['weaponDps']
  if (
    propState.aps !== undefined &&
    propState.aps > 0 &&
    (propState.physAvg > 0 || propState.eleAvg > 0 || propState.chaosAvg > 0)
  ) {
    weaponDps = {
      physical: round1(propState.physAvg * propState.aps),
      elemental: round1(propState.eleAvg * propState.aps),
      chaos: round1(propState.chaosAvg * propState.aps),
      total: round1((propState.physAvg + propState.eleAvg + propState.chaosAvg) * propState.aps),
      aps: propState.aps
    }
    if (propState.critChance !== undefined) weaponDps.critChance = propState.critChance
  }
  return weaponDps
}

function parseDamageRangesAverage(rawValue: string): number {
  let sum = 0
  const re = /(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/g
  let match: RegExpExecArray | null
  while ((match = re.exec(rawValue)) !== null) {
    const min = parseFiniteFloat(match[1])
    const max = parseFiniteFloat(match[2])
    if (min !== undefined && max !== undefined) {
      sum += (min + max) / 2
    }
  }
  return sum
}

function parseRequirements(
  section: string[],
  target: { level?: number; str?: number; dex?: number; int?: number }
): boolean {
  if (section.length === 0) return false
  const first = section[0]

  // Single-line form: `Requires: Level 58, 133 Int` or `Requires Level 58, 133 Int`
  const singleMatch = /^Requires:?\s+(.+)$/i.exec(first)
  if (singleMatch) {
    const body = singleMatch[1]
    const lvl = /\bLevel\s+(\d+)/i.exec(body)
    if (lvl) target.level = parseFiniteInt(lvl[1])
    const str = /(\d+)\s+(?:Str|Strength)\b/i.exec(body)
    if (str) target.str = parseFiniteInt(str[1])
    const dex = /(\d+)\s+(?:Dex|Dexterity)\b/i.exec(body)
    if (dex) target.dex = parseFiniteInt(dex[1])
    const intVal = /(\d+)\s+(?:Int|Intelligence)\b/i.exec(body)
    if (intVal) target.int = parseFiniteInt(intVal[1])
    return true
  }

  if (!/^Requirements:$/i.test(first)) return false

  for (let i = 1; i < section.length; i++) {
    const line = section[i]
    let m = /^Level:\s*(\d+)/i.exec(line)
    if (m) {
      target.level = parseFiniteInt(m[1])
      continue
    }
    m = /^(?:Str|Strength):\s*(\d+)/i.exec(line)
    if (m) {
      target.str = parseFiniteInt(m[1])
      continue
    }
    m = /^(?:Dex|Dexterity):\s*(\d+)/i.exec(line)
    if (m) {
      target.dex = parseFiniteInt(m[1])
      continue
    }
    m = /^(?:Int|Intelligence):\s*(\d+)/i.exec(line)
    if (m) {
      target.int = parseFiniteInt(m[1])
    }
  }
  return true
}

function hasAnyRequirement(req: {
  level?: number
  str?: number
  dex?: number
  int?: number
}): boolean {
  return (
    req.level !== undefined ||
    req.str !== undefined ||
    req.dex !== undefined ||
    req.int !== undefined
  )
}

function parseItemLevel(section: string[]): number | undefined {
  for (const line of section) {
    const m = /^Item Level:\s*(\d+)/i.exec(line)
    if (m) return parseFiniteInt(m[1])
  }
  return undefined
}

function isOnlyMetadataLines(section: string[], re: RegExp): boolean {
  return section.length > 0 && section.every((line) => re.test(line))
}

function isReminderLine(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.startsWith('(') && trimmed.endsWith(')')
}

function inferItemClassFromBase(baseType: string, rarity: Poe2Rarity): string {
  const lower = baseType.toLowerCase()
  if (rarity === 'gem') return 'Skill Gems'
  if (rarity === 'currency') return 'Stackable Currency'
  if (/\bwaystone\b/.test(lower)) return 'Waystones'
  if (/\blife flask\b/.test(lower)) return 'Life Flasks'
  if (/\bmana flask\b/.test(lower)) return 'Mana Flasks'
  if (/\bcharm\b/.test(lower)) return 'Charms'
  if (/\bamulet\b/.test(lower)) return 'Amulets'
  if (/\bring\b/.test(lower)) return 'Rings'
  if (/\bbelt\b/.test(lower)) return 'Belts'
  if (/\bquarterstaff\b/.test(lower)) return 'Quarterstaves'
  if (/\btalisman\b/.test(lower)) return 'Talismans'
  if (/\bstaff\b/.test(lower)) return 'Staves'
  if (/\bcrossbow\b/.test(lower)) return 'Crossbows'
  if (/\bbow\b/.test(lower)) return 'Bows'
  if (/\bquiver\b/.test(lower)) return 'Quivers'
  if (/\bwand\b/.test(lower)) return 'Wands'
  if (/\bsceptre\b/.test(lower)) return 'Sceptres'
  if (/\bbuckler\b/.test(lower)) return 'Bucklers'
  if (/\bshield\b/.test(lower)) return 'Shields'
  if (/\bfocus\b/.test(lower)) return 'Foci'
  if (/\bspear\b/.test(lower)) return 'Spears'
  if (/\bflail\b/.test(lower)) return 'Flails'
  if (/\bdagger\b/.test(lower)) return 'Daggers'
  if (/\bclaw\b/.test(lower)) return 'Claws'
  return ''
}

export function resolveSlotCandidates(itemClass: string): GearSlotKey[] {
  const key = itemClass.trim().toLowerCase().replace(/^(one|two)-hand/, '$1 hand')
  const mapped = SLOT_CANDIDATES_BY_CLASS[key]
  return mapped ? [...mapped] : []
}

/* ------------------------------------------------------------------ */
/* Header Validation                                                   */
/* ------------------------------------------------------------------ */

function parseHeader(sections: string[][]): ParsedHeader | null {
  if (sections.length < 2) return null
  const headerLines = sections[0]
  if (!headerLines || headerLines.length < 2) return null

  let idx = 0
  let hasItemClass = false
  let itemClass = ''

  const classMatch = /^Item Class:\s*(.+)$/i.exec(headerLines[0])
  if (classMatch) {
    const rawClass = classMatch[1].trim()
    if (!rawClass || /[{}\n]|https?:\/\//i.test(rawClass)) return null
    hasItemClass = true
    itemClass = rawClass
    idx = 1
  }

  if (idx >= headerLines.length) return null
  const rarityMatch = /^Rarity:\s*(.+)$/i.exec(headerLines[idx])
  if (!rarityMatch) return null

  const rarity = RARITY_MAP[rarityMatch[1].trim().toLowerCase()]
  if (!rarity) return null
  idx += 1

  const nameLines = headerLines.slice(idx)
  if (nameLines.length === 0) return null

  const name = nameLines[0].trim()
  if (!name || /^(?:https?:\/\/|\{|\/\/)/i.test(name)) return null

  const baseType = (nameLines.length >= 2 ? nameLines[1] : nameLines[0]).trim()

  // Without `Item Class:`, require recognizable PoE 2 body structure to prevent false positives.
  if (!hasItemClass) {
    const hasBodySignature = sections
      .slice(1)
      .some((section) => section.some((line) => POE2_BODY_SIGNATURE_RE.test(line)))
    if (!hasBodySignature) return null
    itemClass = inferItemClassFromBase(baseType, rarity)
  }

  return { hasItemClass, itemClass, rarity, name, baseType }
}

/* ------------------------------------------------------------------ */
/* Category Parsers                                                    */
/* ------------------------------------------------------------------ */

function detectUncutKind(itemClass: string, name: string): 'skill' | 'support' | 'spirit' | null {
  const classMatch = UNCUT_CLASS_RE.exec(itemClass)
  if (classMatch) {
    return classMatch[1].toLowerCase() as 'skill' | 'support' | 'spirit'
  }
  const nameMatch = UNCUT_NAME_RE.exec(name)
  if (nameMatch) {
    return nameMatch[1].toLowerCase() as 'skill' | 'support' | 'spirit'
  }
  return null
}

function parseUncutGem(
  raw: string,
  header: ParsedHeader,
  sections: string[][],
  uncutKind: 'skill' | 'support' | 'spirit'
): ParsedUncutGem {
  let level: number | undefined

  for (let i = 1; i < sections.length; i++) {
    for (const line of sections[i]) {
      const lvlMatch = /^(?:Gem\s+)?Level:\s*(\d+)/i.exec(line)
      if (lvlMatch) {
        level = parseFiniteInt(lvlMatch[1])
        break
      }
      const tierMatch = /^(?:(?:Support|Gem)\s+)?Tier:\s*(\d+|I{1,3}|IV|V)\b/i.exec(line)
      if (tierMatch) {
        level = parseRomanOrInt(tierMatch[1])
        break
      }
    }
    if (level !== undefined) break
  }

  if (level === undefined) {
    const nameLvlMatch = /\((?:Level|Tier):?\s*(\d+|I{1,3}|IV|V)\)/i.exec(header.name)
    if (nameLvlMatch) {
      level = parseRomanOrInt(nameLvlMatch[1])
    }
  }

  return {
    kind: 'uncut_gem',
    raw,
    name: header.name,
    uncutKind,
    level: level ?? 1
  }
}

function parseGemTags(section: string[] | undefined): string[] {
  if (!section || section.length === 0) return []
  const first = section[0]
  if (first.includes(':') || first.endsWith('.')) return []

  const parts = first.split(',').map((t) => t.trim()).filter(Boolean)
  if (parts.length === 0) return []

  for (const part of parts) {
    if (part.length > 30 || !/^[A-Za-z][A-Za-z0-9 -]*$/.test(part)) {
      return []
    }
    if (part.split(/\s+/).length > 3) return []
  }

  return parts
}

function parseGemCommon(sections: string[][]): {
  gemTags: string[]
  level?: number
  quality: number
  corrupted: boolean
  spiritCost?: number
  sockets?: number
  tier?: 1 | 2 | 3
  requirements?: { level?: number; str?: number; dex?: number; int?: number }
} {
  const gemTags = parseGemTags(sections[1])
  let level: number | undefined
  let quality = 0
  let corrupted = false
  let spiritCost: number | undefined
  let sockets: number | undefined
  let tier: 1 | 2 | 3 | undefined
  const requirements: { level?: number; str?: number; dex?: number; int?: number } = {}

  for (let i = 1; i < sections.length; i++) {
    const section = sections[i]
    if (parseRequirements(section, requirements)) continue

    for (const line of section) {
      if (/^Corrupted$/i.test(line)) {
        corrupted = true
        continue
      }

      const lvlMatch = /^Level:\s*(\d+)/i.exec(line)
      if (lvlMatch && level === undefined) {
        level = parseFiniteInt(lvlMatch[1])
        continue
      }

      const qualMatch = /^Quality:\s*\+?(\d+)%/i.exec(line)
      if (qualMatch) {
        const q = parseFiniteInt(qualMatch[1])
        if (q !== undefined) quality = q
        continue
      }

      const resMatch = /^Reservation:\s*(\d+)\s*Spirit\b/i.exec(line)
      if (resMatch) {
        spiritCost = parseFiniteInt(resMatch[1])
        continue
      }

      const spiritMatch = /^Spirit:\s*(\d+)/i.exec(line)
      if (spiritMatch && spiritCost === undefined) {
        spiritCost = parseFiniteInt(spiritMatch[1])
        continue
      }

      const sockMatch = /^Sockets:\s*(.+)$/i.exec(line)
      if (sockMatch) {
        const parsed = parseSocketsCount(sockMatch[1])
        if (parsed > 0) sockets = parsed
        continue
      }

      const tierMatch = /^(?:(?:Support|Gem)\s+)?Tier:\s*(\d+|I{1,3})\b/i.exec(line)
      if (tierMatch) {
        const parsedTier = parseRomanOrInt(tierMatch[1])
        if (parsedTier === 1 || parsedTier === 2 || parsedTier === 3) {
          tier = parsedTier
        }
      }
    }
  }

  return {
    gemTags,
    level,
    quality,
    corrupted,
    spiritCost,
    sockets,
    tier,
    requirements: hasAnyRequirement(requirements) ? requirements : undefined
  }
}

function parseSupportGem(
  raw: string,
  header: ParsedHeader,
  sections: string[][]
): ParsedSupportGem {
  const common = parseGemCommon(sections)

  let tier = common.tier
  if (tier === undefined) {
    const romanSuffix = /\s+(I{1,3})$/.exec(header.name)
    if (romanSuffix) {
      const parsed = parseRomanOrInt(romanSuffix[1])
      if (parsed === 1 || parsed === 2 || parsed === 3) {
        tier = parsed
      }
    }
  }

  const result: ParsedSupportGem = {
    kind: 'support_gem',
    raw,
    name: header.name,
    quality: common.quality,
    corrupted: common.corrupted,
    gemTags: common.gemTags,
    isSupport: true
  }

  if (common.level !== undefined) result.level = common.level
  if (tier !== undefined) result.tier = tier
  if (common.requirements) result.requirements = common.requirements

  return result
}

function parseSkillGem(
  raw: string,
  header: ParsedHeader,
  sections: string[][]
): ParsedSkillGem {
  const common = parseGemCommon(sections)

  const hasMetaTag = common.gemTags.some((t) => t.toLowerCase() === 'meta')
  let gemKind: 'active' | 'spirit' | 'meta' = 'active'
  if (hasMetaTag || /^Meta\s+Gems?$/i.test(header.itemClass)) {
    gemKind = 'meta'
  } else if (
    /^(?:Spirit|Persistent\s+Buff)\s+Gems?$/i.test(header.itemClass) ||
    common.spiritCost !== undefined
  ) {
    gemKind = 'spirit'
  }

  const result: ParsedSkillGem = {
    kind: 'skill_gem',
    raw,
    name: header.name,
    gemKind,
    level: common.level ?? 1,
    quality: common.quality,
    corrupted: common.corrupted,
    gemTags: common.gemTags,
    isSupport: false
  }

  if (common.spiritCost !== undefined) result.spiritCost = common.spiritCost
  if (common.sockets !== undefined) result.sockets = common.sockets
  if (common.requirements) result.requirements = common.requirements

  return result
}

function isWaystone(header: ParsedHeader, sections: string[][]): boolean {
  if (/^Waystones?$/i.test(header.itemClass)) return true
  if (/^Waystone\b/i.test(header.baseType)) return true
  return sections
    .slice(1)
    .some((sec) => sec.some((line) => /^Waystone Tier:\s*\d+/i.test(line)))
}

function parseWaystone(
  raw: string,
  header: ParsedHeader,
  sections: string[][]
): ParsedWaystone {
  let tier: number | undefined
  let ilvl: number | undefined
  let corrupted = false
  let waystoneDropChance: number | undefined
  let prefixesCount = 0
  let suffixesCount = 0
  let sawAdvancedAffix = false
  let explicitPrefixCount: number | undefined
  let explicitSuffixCount: number | undefined
  let unidentified = false
  let sawExplicitModsSection = false
  const mods: string[] = []

  for (let i = 1; i < sections.length; i++) {
    const section = sections[i]

    if (isOnlyMetadataLines(section, /^Item Level:/i)) {
      ilvl = parseItemLevel(section)
      continue
    }

    if (section.every((line) => WAYSTONE_PROPERTY_RE.test(line))) {
      for (const line of section) {
        const tierMatch = /^Waystone Tier:\s*(\d+)/i.exec(line)
        if (tierMatch) {
          tier = parseFiniteInt(tierMatch[1])
          continue
        }
        const dropMatch = /^Waystone Drop Chance:\s*\+?(\d+)%/i.exec(line)
        if (dropMatch) {
          waystoneDropChance = parseFiniteInt(dropMatch[1])
        }
      }
      continue
    }

    if (section.every((line) => BOILERPLATE_LINE_RE.test(line))) {
      for (const line of section) {
        if (/^Corrupted$/i.test(line)) corrupted = true
        else if (/^Unidentified$/i.test(line)) unidentified = true
      }
      continue
    }

    const hasModTagsOrHeaders = section.some(
      (l) =>
        parseAdvancedHeader(l) !== null ||
        /\((?:implicit|enchant|rune|fractured|desecrated)\)\s*$/i.test(l)
    )
    if (
      header.rarity === 'unique' &&
      !hasModTagsOrHeaders &&
      (sawExplicitModsSection || unidentified || isLikelyFlavorTextSection(section))
    ) {
      continue
    }

    let inReminderBlock = false
    let currentHeader: AdvancedHeaderInfo | null = null
    let sectionAddedExplicitMod = false

    for (const line of section) {
      if (inReminderBlock) {
        if (line.endsWith(')')) inReminderBlock = false
        continue
      }
      if (/^Corrupted$/i.test(line)) {
        corrupted = true
        continue
      }
      if (/^Unidentified$/i.test(line)) {
        unidentified = true
        continue
      }
      if (BOILERPLATE_LINE_RE.test(line) || isReminderLine(line)) continue
      if (line.startsWith('(') && !line.endsWith(')')) {
        inReminderBlock = true
        continue
      }

      const tierMatch = /^Waystone Tier:\s*(\d+)/i.exec(line)
      if (tierMatch) {
        tier = parseFiniteInt(tierMatch[1])
        continue
      }
      const dropMatch = /^Waystone Drop Chance:\s*\+?(\d+)%/i.exec(line)
      if (dropMatch) {
        waystoneDropChance = parseFiniteInt(dropMatch[1])
        continue
      }
      if (WAYSTONE_PROPERTY_RE.test(line)) continue

      const prefLine = /^Prefixes:\s*(\d+)/i.exec(line)
      if (prefLine) {
        explicitPrefixCount = parseFiniteInt(prefLine[1])
        continue
      }
      const sufLine = /^Suffixes:\s*(\d+)/i.exec(line)
      if (sufLine) {
        explicitSuffixCount = parseFiniteInt(sufLine[1])
        continue
      }

      const advHeader = parseAdvancedHeader(line)
      if (advHeader) {
        currentHeader = advHeader
        if (advHeader.affixSide === 'prefix') {
          prefixesCount += 1
          sawAdvancedAffix = true
        } else if (advHeader.affixSide === 'suffix') {
          suffixesCount += 1
          sawAdvancedAffix = true
        }
        continue
      }

      const { text, tags } = extractLineTags(line)
      if (text) {
        mods.push(text)
        const isTaggedSpecial =
          tags.has('enchant') ||
          tags.has('implicit') ||
          tags.has('rune') ||
          tags.has('fractured') ||
          tags.has('desecrated') ||
          currentHeader?.bucket !== undefined
        if (!isTaggedSpecial) {
          sectionAddedExplicitMod = true
        }
      }
    }

    if (sectionAddedExplicitMod) {
      sawExplicitModsSection = true
    }
  }

  if (tier === undefined) {
    const baseTierMatch = /\bTier\s+(\d+)\b/i.exec(header.baseType) ?? /\bTier\s+(\d+)\b/i.exec(header.name)
    if (baseTierMatch) {
      tier = parseFiniteInt(baseTierMatch[1])
    }
  }

  const result: ParsedWaystone = {
    kind: 'waystone',
    raw,
    name: header.name,
    baseType: header.baseType,
    rarity: header.rarity,
    tier: tier ?? 1,
    corrupted,
    mods
  }

  if (ilvl !== undefined) result.ilvl = ilvl
  if (waystoneDropChance !== undefined) result.waystoneDropChance = waystoneDropChance
  if (sawAdvancedAffix) {
    result.prefixesCount = prefixesCount
    result.suffixesCount = suffixesCount
  } else {
    if (explicitPrefixCount !== undefined) result.prefixesCount = explicitPrefixCount
    if (explicitSuffixCount !== undefined) result.suffixesCount = explicitSuffixCount
  }

  return result
}

function isCurrencyLike(header: ParsedHeader): boolean {
  if (CURRENCY_CLASS_RE.test(header.itemClass)) return true
  if (header.rarity === 'currency' || header.rarity === 'quest') {
    return resolveSlotCandidates(header.itemClass).length === 0
  }
  return false
}

function parseCurrency(
  raw: string,
  header: ParsedHeader,
  sections: string[][]
): ParsedCurrency {
  let stackSize: number | undefined
  let maxStackSize: number | undefined
  const descriptionParts: string[] = []

  for (let i = 1; i < sections.length; i++) {
    const section = sections[i]
    const sectionDescLines: string[] = []

    for (const line of section) {
      const stackMatch = /^Stack Size:\s*([\d,]+)\s*\/\s*([\d,]+)/i.exec(line)
      if (stackMatch) {
        stackSize = parseFiniteInt(stackMatch[1])
        maxStackSize = parseFiniteInt(stackMatch[2])
        continue
      }
      if (/^(?:Item Level|Note):/i.test(line)) continue
      if (/^(?:Corrupted|Shift click to unstack\.?)$/i.test(line)) continue
      sectionDescLines.push(line)
    }

    if (sectionDescLines.length > 0) {
      descriptionParts.push(sectionDescLines.join('\n'))
    }
  }

  const result: ParsedCurrency = {
    kind: 'currency',
    raw,
    name: header.name,
    itemClass: header.itemClass || 'Stackable Currency'
  }

  if (stackSize !== undefined) result.stackSize = stackSize
  if (maxStackSize !== undefined) result.maxStackSize = maxStackSize
  if (descriptionParts.length > 0) {
    result.description = descriptionParts.join('\n')
  }

  return result
}

/* ------------------------------------------------------------------ */
/* Equipment Stat Extraction (Resistances, Attributes, Spirit, Affixes)*/
/* ------------------------------------------------------------------ */

function extractEquipmentStats(
  allMods: string[],
  propertySpirit?: { value: number; augmented: boolean }
): {
  resistances?: ParsedEquipment['resistances']
  attributes?: ParsedEquipment['attributes']
  spirit?: number
} {
  const res: { fire?: number; cold?: number; lightning?: number; chaos?: number } = {}
  const attr: { str?: number; dex?: number; int?: number } = {}
  let modSpirit = 0
  let sawModSpirit = false

  const addRes = (kind: string, val: number): void => {
    const k = kind.toLowerCase()
    if (k === 'fire') res.fire = (res.fire ?? 0) + val
    else if (k === 'cold') res.cold = (res.cold ?? 0) + val
    else if (k === 'lightning') res.lightning = (res.lightning ?? 0) + val
    else if (k === 'chaos') res.chaos = (res.chaos ?? 0) + val
  }

  const addAttr = (kind: string, val: number): void => {
    const k = kind.toLowerCase()
    if (k === 'strength') attr.str = (attr.str ?? 0) + val
    else if (k === 'dexterity') attr.dex = (attr.dex ?? 0) + val
    else if (k === 'intelligence') attr.int = (attr.int ?? 0) + val
  }

  for (const mod of allMods) {
    let m = /^([+-]\d+)%\s+to\s+all\s+Elemental\s+Resistances$/i.exec(mod)
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) {
        addRes('fire', val)
        addRes('cold', val)
        addRes('lightning', val)
      }
      continue
    }

    m = /^([+-]\d+)%\s+to\s+all\s+Resistances$/i.exec(mod)
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) {
        addRes('fire', val)
        addRes('cold', val)
        addRes('lightning', val)
        addRes('chaos', val)
      }
      continue
    }

    m = /^([+-]\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+and\s+(Fire|Cold|Lightning|Chaos)\s+Resistances$/i.exec(
      mod
    )
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) {
        addRes(m[2], val)
        addRes(m[3], val)
      }
      continue
    }

    m = /^([+-]\d+)%\s+to\s+(Fire|Cold|Lightning|Chaos)\s+Resistance$/i.exec(mod)
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) addRes(m[2], val)
      continue
    }

    m = /^([+-]\d+)\s+to\s+all\s+Attributes$/i.exec(mod)
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) {
        addAttr('strength', val)
        addAttr('dexterity', val)
        addAttr('intelligence', val)
      }
      continue
    }

    m = /^([+-]\d+)\s+to\s+(Strength|Dexterity|Intelligence)\s+and\s+(Strength|Dexterity|Intelligence)$/i.exec(
      mod
    )
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) {
        addAttr(m[2], val)
        addAttr(m[3], val)
      }
      continue
    }

    m = /^([+-]\d+)\s+to\s+(Strength|Dexterity|Intelligence)$/i.exec(mod)
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) addAttr(m[2], val)
      continue
    }

    m = /^([+-]\d+)\s+to\s+(?:maximum\s+)?Spirit$/i.exec(mod)
    if (m) {
      const val = parseFiniteInt(m[1])
      if (val !== undefined) {
        modSpirit += val
        sawModSpirit = true
      }
    }
  }

  let spirit: number | undefined
  if (propertySpirit !== undefined) {
    spirit = propertySpirit.augmented ? propertySpirit.value : propertySpirit.value + modSpirit
  } else if (sawModSpirit) {
    spirit = modSpirit
  }

  return {
    resistances: Object.keys(res).length > 0 ? res : undefined,
    attributes: Object.keys(attr).length > 0 ? attr : undefined,
    spirit
  }
}

function getAffixLimits(itemClass: string, rarity: Poe2Rarity): {
  maxPrefixes: number
  maxSuffixes: number
} {
  const lowerClass = itemClass.toLowerCase()
  if (lowerClass.includes('flask') || lowerClass.includes('charm')) {
    return { maxPrefixes: 1, maxSuffixes: 1 }
  }
  if (rarity === 'magic') {
    return { maxPrefixes: 1, maxSuffixes: 1 }
  }
  if (rarity === 'rare') {
    if (lowerClass.includes('jewel')) {
      return { maxPrefixes: 2, maxSuffixes: 2 }
    }
    return { maxPrefixes: 3, maxSuffixes: 3 }
  }
  return { maxPrefixes: 0, maxSuffixes: 0 }
}

interface EquipmentPropertyState {
  quality?: number
  sockets: number
  defences: NonNullable<ParsedEquipment['defences']>
  physAvg: number
  eleAvg: number
  chaosAvg: number
  aps?: number
  critChance?: number
  propertySpirit?: { value: number; augmented: boolean }
}

function consumeEquipmentPropertyLine(line: string, state: EquipmentPropertyState): boolean {
  let m = /^Quality(?:\s*\([^)]+\))?:\s*\+?(\d+)%/i.exec(line)
  if (m) {
    state.quality = parseFiniteInt(m[1])
    return true
  }
  m = /^Sockets:\s*(.+)$/i.exec(line)
  if (m) {
    state.sockets = parseSocketsCount(m[1])
    return true
  }
  m = /^Armour:\s*(\d+)/i.exec(line)
  if (m) {
    state.defences.armour = parseFiniteInt(m[1])
    return true
  }
  m = /^Evasion Rating:\s*(\d+)/i.exec(line)
  if (m) {
    state.defences.evasion = parseFiniteInt(m[1])
    return true
  }
  m = /^Energy Shield:\s*(\d+)/i.exec(line)
  if (m) {
    state.defences.energyShield = parseFiniteInt(m[1])
    return true
  }
  m = /^(?:Block chance|Chance to Block):\s*(\d+)%/i.exec(line)
  if (m) {
    state.defences.block = parseFiniteInt(m[1])
    return true
  }
  m = /^Physical Damage:\s*(.+)$/i.exec(line)
  if (m) {
    state.physAvg += parseDamageRangesAverage(m[1])
    return true
  }
  m = /^(?:Elemental|Fire|Cold|Lightning) Damage:\s*(.+)$/i.exec(line)
  if (m) {
    state.eleAvg += parseDamageRangesAverage(m[1])
    return true
  }
  m = /^Chaos Damage:\s*(.+)$/i.exec(line)
  if (m) {
    state.chaosAvg += parseDamageRangesAverage(m[1])
    return true
  }
  m = /^Attacks per Second:\s*(\d+(?:\.\d+)?)/i.exec(line)
  if (m) {
    state.aps = parseFiniteFloat(m[1])
    return true
  }
  m = /^Critical (?:Hit|Strike) Chance:\s*(\d+(?:\.\d+)?)%/i.exec(line)
  if (m) {
    state.critChance = parseFiniteFloat(m[1])
    return true
  }
  m = /^Spirit:\s*(\d+)/i.exec(line)
  if (m) {
    const val = parseFiniteInt(m[1])
    if (val !== undefined) {
      state.propertySpirit = { value: val, augmented: /\(augmented\)/i.test(line) }
    }
    return true
  }
  return EQUIPMENT_PROPERTY_RE.test(line) || FLASK_CHARM_PROPERTY_RE.test(line)
}

function isPropertiesSection(section: string[]): boolean {
  if (section.length === 0) return false
  let propertyCount = 0
  let inReminderBlock = false
  for (const line of section) {
    if (inReminderBlock) {
      if (line.endsWith(')')) inReminderBlock = false
      continue
    }
    if (isReminderLine(line)) continue
    if (line.startsWith('(') && !line.endsWith(')')) {
      inReminderBlock = true
      continue
    }
    if (
      EQUIPMENT_PROPERTY_RE.test(line) ||
      FLASK_CHARM_PROPERTY_RE.test(line) ||
      /^Grants Skill:/i.test(line)
    ) {
      propertyCount += 1
    } else {
      return false
    }
  }
  return propertyCount > 0
}

function isLikelyFlavorTextSection(section: string[]): boolean {
  if (section.length === 0) return false
  const first = section[0]
  const last = section[section.length - 1]
  return first.startsWith('"') && last.endsWith('"')
}

function parseEquipment(
  raw: string,
  header: ParsedHeader,
  sections: string[][]
): ParsedEquipment {
  let ilvl: number | undefined
  let corrupted = false
  let unidentified = false
  let mirrored = false
  let anoint: string | undefined

  const requirements: ParsedEquipment['requirements'] = {}
  const runes: string[] = []
  const enchants: string[] = []
  const implicits: string[] = []
  const explicits: string[] = []
  const fractured: string[] = []
  const desecrated: string[] = []

  const propState: EquipmentPropertyState = {
    sockets: 0,
    defences: {},
    physAvg: 0,
    eleAvg: 0,
    chaosAvg: 0
  }

  const pendingAffixes: PendingAffix[] = []
  let sawExplicitSection = false

  for (let i = 1; i < sections.length; i++) {
    const section = sections[i]

    if (parseRequirements(section, requirements)) continue

    if (isOnlyMetadataLines(section, /^Item Level:/i)) {
      ilvl = parseItemLevel(section)
      continue
    }

    if (isOnlyMetadataLines(section, /^Sockets:/i)) {
      const m = /^Sockets:\s*(.+)$/i.exec(section[0])
      if (m) propState.sockets = parseSocketsCount(m[1])
      continue
    }

    if (isPropertiesSection(section)) {
      let inReminderBlock = false
      for (const line of section) {
        if (inReminderBlock) {
          if (line.endsWith(')')) inReminderBlock = false
          continue
        }
        if (isReminderLine(line)) continue
        if (line.startsWith('(') && !line.endsWith(')')) {
          inReminderBlock = true
          continue
        }
        if (/^Grants Skill:/i.test(line)) {
          const { text } = extractLineTags(line)
          if (text) implicits.push(text)
          continue
        }
        consumeEquipmentPropertyLine(line, propState)
      }
      continue
    }

    if (section.every((line) => BOILERPLATE_LINE_RE.test(line))) {
      for (const line of section) {
        if (/^Corrupted$/i.test(line)) corrupted = true
        else if (/^Unidentified$/i.test(line)) unidentified = true
        else if (/^Mirrored$/i.test(line)) mirrored = true
      }
      continue
    }

    // Unique flavor text appears after explicit mods (or on unidentified uniques) and contains no tags/affix headers.
    const hasModTagsOrHeaders = section.some(
      (line) =>
        parseAdvancedHeader(line) !== null ||
        /\((?:implicit|enchant|rune|fractured|desecrated)\)\s*$/i.test(line)
    )
    if (
      header.rarity === 'unique' &&
      !hasModTagsOrHeaders &&
      (sawExplicitSection || unidentified || isLikelyFlavorTextSection(section))
    ) {
      continue
    }

    let currentHeader: AdvancedHeaderInfo | null = null
    let currentAffix: PendingAffix | null = null
    let sectionAddedExplicit = false
    let sectionConsumedProperty = false
    let inReminderBlock = false

    for (const rawLine of section) {
      if (inReminderBlock) {
        if (rawLine.endsWith(')')) inReminderBlock = false
        continue
      }
      if (/^Corrupted$/i.test(rawLine)) {
        corrupted = true
        continue
      }
      if (/^Unidentified$/i.test(rawLine)) {
        unidentified = true
        continue
      }
      if (/^Mirrored$/i.test(rawLine)) {
        mirrored = true
        continue
      }
      if (BOILERPLATE_LINE_RE.test(rawLine) || isReminderLine(rawLine)) continue
      if (rawLine.startsWith('(') && !rawLine.endsWith(')')) {
        inReminderBlock = true
        continue
      }
      if (/^Item Level:/i.test(rawLine)) {
        const parsedIlvl = parseItemLevel([rawLine])
        if (parsedIlvl !== undefined) ilvl = parsedIlvl
        continue
      }
      if (consumeEquipmentPropertyLine(rawLine, propState)) {
        sectionConsumedProperty = true
        continue
      }

      const advHeader = parseAdvancedHeader(rawLine)
      if (advHeader) {
        currentHeader = advHeader
        if (advHeader.affixSide) {
          currentAffix = {
            side: advHeader.affixSide,
            name: advHeader.name,
            tier: advHeader.tier,
            lines: []
          }
          pendingAffixes.push(currentAffix)
        } else {
          currentAffix = null
        }
        continue
      }

      const { text, tags } = extractLineTags(rawLine)
      if (!text) continue

      let bucket: ModBucket = 'explicit'
      if (tags.has('enchant') || currentHeader?.bucket === 'enchant') {
        bucket = 'enchant'
      } else if (tags.has('rune') || currentHeader?.bucket === 'rune') {
        bucket = 'rune'
      } else if (
        tags.has('implicit') ||
        currentHeader?.bucket === 'implicit' ||
        /^Grants Skill:/i.test(text)
      ) {
        bucket = 'implicit'
      } else if (tags.has('fractured') || currentHeader?.bucket === 'fractured') {
        bucket = 'fractured'
      } else if (tags.has('desecrated') || currentHeader?.bucket === 'desecrated') {
        bucket = 'desecrated'
      }

      switch (bucket) {
        case 'enchant': {
          enchants.push(text)
          const allocMatch = /^Allocates\s+(.+)$/i.exec(text)
          if (allocMatch) anoint = allocMatch[1].trim()
          break
        }
        case 'rune':
          runes.push(text)
          break
        case 'implicit':
          implicits.push(text)
          break
        case 'fractured':
          fractured.push(text)
          break
        case 'desecrated':
          desecrated.push(text)
          break
        case 'explicit':
          explicits.push(text)
          sectionAddedExplicit = true
          break
      }

      if (currentAffix && (bucket === 'explicit' || bucket === 'fractured' || bucket === 'desecrated')) {
        currentAffix.lines.push(text)
      }
    }

    if (sectionAddedExplicit && !sectionConsumedProperty) {
      sawExplicitSection = true
    }
  }

  let advancedAffixes: AdvancedAffixInfo | undefined
  if (pendingAffixes.length > 0) {
    const prefixes: AdvancedAffixInfo['prefixes'] = []
    const suffixes: AdvancedAffixInfo['suffixes'] = []

    for (const entry of pendingAffixes) {
      const item: { name?: string; tier?: number; text: string } = {
        text: entry.lines.join('\n')
      }
      if (entry.name !== undefined) item.name = entry.name
      if (entry.tier !== undefined) item.tier = entry.tier

      if (entry.side === 'prefix') prefixes.push(item)
      else suffixes.push(item)
    }

    const { maxPrefixes, maxSuffixes } = getAffixLimits(header.itemClass, header.rarity)
    advancedAffixes = {
      prefixes,
      suffixes,
      maxPrefixes,
      maxSuffixes,
      openPrefixes: Math.max(0, maxPrefixes - prefixes.length),
      openSuffixes: Math.max(0, maxSuffixes - suffixes.length)
    }
  }

  const weaponDps = weaponDamage(propState)

  const { resistances, attributes, spirit } = extractEquipmentStats(
    [...implicits, ...explicits, ...enchants, ...runes, ...fractured, ...desecrated],
    propState.propertySpirit
  )

  const result: ParsedEquipment = {
    kind: 'equipment',
    raw,
    itemClass: header.itemClass,
    rarity: header.rarity,
    name: header.name,
    baseType: header.baseType,
    slotCandidates: resolveSlotCandidates(header.itemClass),
    sockets: propState.sockets,
    runes,
    enchants,
    requirements,
    implicits,
    explicits,
    fractured,
    desecrated,
    corrupted
  }

  if (ilvl !== undefined) result.ilvl = ilvl
  if (propState.quality !== undefined) result.quality = propState.quality
  if (anoint !== undefined) result.anoint = anoint
  if (unidentified) result.unidentified = true
  if (mirrored) result.mirrored = true
  if (advancedAffixes) result.advancedAffixes = advancedAffixes
  if (weaponDps) result.weaponDps = weaponDps
  if (Object.keys(propState.defences).length > 0) result.defences = propState.defences
  if (resistances) result.resistances = resistances
  if (attributes) result.attributes = attributes
  if (spirit !== undefined) result.spirit = spirit

  return result
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function isPoe2ClipboardText(text: string): boolean {
  if (typeof text !== 'string' || text.trim().length === 0) return false
  try {
    const normalized = normalizeText(text)
    const sections = splitSections(normalized)
    return parseHeader(sections) !== null
  } catch {
    return false
  }
}

export function parsePoe2Clipboard(text: string): ParsedClipboardEntry | null {
  if (typeof text !== 'string' || text.trim().length === 0) return null

  try {
    const normalized = normalizeText(text)
    const sections = splitSections(normalized)
    const header = parseHeader(sections)
    if (!header) return null

    // 1. Uncut Gems (checked before Currency & Skill Gems)
    const uncutKind = detectUncutKind(header.itemClass, header.name)
    if (uncutKind) {
      return parseUncutGem(text, header, sections, uncutKind)
    }

    // 2. Support Gems (checked before Skill Gems because supports like Clarity reserve Spirit)
    const firstSectionTags = parseGemTags(sections[1])
    const hasSupportTag = firstSectionTags.some((t) => t.toLowerCase() === 'support')
    if (
      SUPPORT_GEM_CLASS_RE.test(header.itemClass) ||
      (header.rarity === 'gem' && hasSupportTag)
    ) {
      return parseSupportGem(text, header, sections)
    }

    // 3. Skill / Spirit / Meta Gems
    if (header.rarity === 'gem' || GEM_CLASS_RE.test(header.itemClass)) {
      return parseSkillGem(text, header, sections)
    }

    // 4. Waystones
    if (isWaystone(header, sections)) {
      return parseWaystone(text, header, sections)
    }

    // 5. Currency, Runes, Soul Cores, Distilled Emotions, Catalysts
    if (isCurrencyLike(header)) {
      return parseCurrency(text, header, sections)
    }

    // 6. Equipment (Weapons, Armour, Offhand, Jewellery, Flasks, Charms, Jewels)
    return parseEquipment(text, header, sections)
  } catch {
    return null
  }
}
