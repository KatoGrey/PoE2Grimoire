// Pure Path of Exile 2 Craft Studio Advisor & Rune/Soul Core Gap Optimizer.
// Zero Node or Electron runtime imports so it runs in both main/tests and renderer.

import type {
  GearSlotKey,
  ParsedEquipment,
  Poe2BuildSheet,
  Poe2GearItem,
  PriorityStat
} from './poe2-types'
import type {
  EssenceCatalogEntry,
  OmenCatalogEntry,
  ReferenceCatalog,
  RuneCatalogEntry
} from './reference-types'
import type { Character } from './types'
import { matchesPriorityStat } from '../main/poe2/item-verdict'

export type CraftRisk = 'safe' | 'medium' | 'high'

export interface CraftAffixSlot {
  side: 'prefix' | 'suffix'
  name?: string
  tier?: number
  text: string
  fractured?: boolean
  desecrated?: boolean
  matchesPriority: boolean
}

export interface CraftStep {
  id: string
  title: string
  currency: string
  omen?: string
  essence?: string
  estimatedCost?: number
  risk: CraftRisk
  reason: string
}

export interface CraftPlan {
  item: ParsedEquipment
  corrupted: boolean
  mirrored: boolean
  affixPrecision: 'exact' | 'estimated'
  tip?: string
  prefixes: CraftAffixSlot[]
  suffixes: CraftAffixSlot[]
  maxPrefixes: number
  maxSuffixes: number
  openPrefixes: number
  openSuffixes: number
  matchedSlot?: GearSlotKey
  matchedSlotLabel?: string
  targetName?: string
  matchedPriorities: PriorityStat[]
  missingPriorities: PriorityStat[]
  steps: CraftStep[]
}

export interface RuneGapRecommendation {
  stat: string
  current: number
  target: number
  deficit: number
  severity: 'critical' | 'warn' | 'info'
  recommendedSlot: string
  rune: RuneCatalogEntry
  effectLine: string
  perSocket: number
  socketsNeeded: number
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const normKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function buildRateMap(rates?: Record<string, number>): Map<string, number> {
  const map = new Map<string, number>()
  if (!rates) return map
  for (const [k, v] of Object.entries(rates)) {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      map.set(normKey(k), v)
    }
  }
  return map
}

/**
 * Sum live prices across ALL non-empty ingredients. Returns `undefined` if ANY
 * ingredient is unpriced so a step never displays a misleadingly cheap partial total.
 */
function lookupCost(
  rateMap: Map<string, number>,
  ...names: Array<string | undefined>
): number | undefined {
  const active = names.filter((n): n is string => Boolean(n && n.trim()))
  if (active.length === 0) return undefined
  let total = 0
  for (const name of active) {
    const val = rateMap.get(normKey(name))
    if (val === undefined) return undefined
    total += val
  }
  return Math.round(total * 100) / 100
}

function scaleCost(cost: number | undefined, count: number): number | undefined {
  if (cost === undefined) return undefined
  return Math.round(cost * count * 100) / 100
}

function collectAllMods(item: ParsedEquipment): string[] {
  return [
    ...item.implicits,
    ...item.explicits,
    ...item.fractured,
    ...item.desecrated,
    ...item.enchants,
    ...item.runes
  ]
}

function classifyStatSide(text: string): 'prefix' | 'suffix' | 'either' {
  const lower = text.toLowerCase()
  if (
    /\b(resistance|strength|dexterity|intelligence|all\s+attributes|cast\s+speed|attack\s+speed|critical|regeneration|stun\s+threshold|accuracy|light\s+radius|attribute|life\s+on\s+kill|mana\s+on\s+kill|rarity\s+of\s+items)\b/.test(
      lower
    )
  ) {
    return 'suffix'
  }
  if (
    /\b(maximum\s+life|maximum\s+mana|energy\s+shield|armour|evasion|spell\s+damage|lightning\s+damage|fire\s+damage|cold\s+damage|physical\s+damage|chaos\s+damage|elemental\s+damage|movement\s+speed|level\s+of\s+(?:all\s+)?.*skills?|spirit|adds\s+\d+\s+to\s+\d+)\b/.test(
      lower
    )
  ) {
    return 'prefix'
  }
  return 'either'
}

function maxSocketsForClass(itemClass: string): number {
  const c = itemClass.toLowerCase()
  if (
    /\b(?:body\s+armours?|two\s+hand(?:ed)?|bows?|crossbows?|quarterstaves?|quarterstaff|warstaves?|warstaff|staves?|staff|talismans?)\b/.test(
      c
    )
  ) {
    return 2
  }
  if (
    /\b(?:helmets?|gloves?|boots?|shields?|bucklers?|targes?|focus|foci|wands?|sceptres?|one\s+hand(?:ed)?|spears?|flails?|daggers?|claws?)\b/.test(
      c
    )
  ) {
    return 1
  }
  return 0
}

function qualityCurrencyForClass(itemClass: string): string | undefined {
  const c = itemClass.toLowerCase()
  if (/\b(?:helmets?|body\s+armours?|gloves?|boots?|shields?|bucklers?|targes?)\b/.test(c)) {
    return "Armourer's Scrap"
  }
  if (/\b(?:wands?|staves?|staff|sceptres?|focus|foci)\b/.test(c)) {
    return "Arcanist's Etcher"
  }
  if (
    /\b(?:bows?|crossbows?|maces?|swords?|axes?|spears?|quarterstaves?|quarterstaff|warstaves?|warstaff|flails?|daggers?|claws?|talismans?)\b/.test(
      c
    )
  ) {
    return "Blacksmith's Whetstone"
  }
  return undefined
}

function defaultAffixCapForItem(itemClass: string, rarity: ParsedEquipment['rarity']): number {
  if (rarity === 'normal' || rarity === 'unique') return 0
  if (rarity === 'magic') return 1
  const c = itemClass.toLowerCase()
  if (/\bjewels?\b/.test(c)) return 2
  if (/\b(?:flasks?|charms?)\b/.test(c)) return 1
  return 3
}

function normalizeClassToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\bstaves\b/g, 'staff')
    .replace(/\bfoci\b/g, 'focus')
    .replace(/s\b/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

function itemClassMatchesList(itemClass: string, classes: string[]): boolean {
  if (classes.length === 0) return true
  const norm = normalizeClassToken(itemClass)
  if (!norm) return false
  return classes.some((cls) => {
    const c = normalizeClassToken(cls)
    return c === norm || c.includes(norm) || norm.includes(c)
  })
}

function statKeywords(label: string): string[] {
  const lower = label.toLowerCase()
  const keywords: string[] = []
  if (/movement\s+speed|movement_velocity/.test(lower)) keywords.push('movement speed')
  if (/maximum\s+life|maximum_life/.test(lower)) keywords.push('maximum life', 'life')
  if (/maximum\s+mana|maximum_mana/.test(lower)) keywords.push('maximum mana', 'mana')
  if (/energy\s+shield|energy_shield/.test(lower)) keywords.push('energy shield')
  if (/armour/.test(lower)) keywords.push('armour')
  if (/evasion/.test(lower)) keywords.push('evasion')
  if (/fire.*resistance/.test(lower)) keywords.push('fire resistance')
  if (/cold.*resistance/.test(lower)) keywords.push('cold resistance')
  if (/lightning.*resistance/.test(lower)) keywords.push('lightning resistance')
  if (/chaos.*resistance/.test(lower)) keywords.push('chaos resistance')
  if (/spell\s+damage/.test(lower)) keywords.push('spell damage')
  if (/physical\s+damage/.test(lower)) keywords.push('physical damage')
  if (/fire\s+damage/.test(lower)) keywords.push('fire damage')
  if (/cold\s+damage/.test(lower)) keywords.push('cold damage')
  if (/lightning\s+damage/.test(lower)) keywords.push('lightning damage')
  if (/cast\s+speed/.test(lower)) keywords.push('cast speed')
  if (/attack\s+speed/.test(lower)) keywords.push('attack speed')
  if (/level\s+of.*skills?/.test(lower)) keywords.push('level of', 'spell')
  if (/strength/.test(lower)) keywords.push('strength')
  if (/dexterity/.test(lower)) keywords.push('dexterity')
  if (/intelligence/.test(lower)) keywords.push('intelligence')
  if (/all\s+attributes/.test(lower)) keywords.push('attribute')
  if (/critical/.test(lower)) keywords.push('critical')
  return keywords
}

function essenceRank(ess: EssenceCatalogEntry): number {
  if (ess.targetRarity === 'magic') {
    if (/^Greater\b/i.test(ess.name)) return 3
    if (/^Lesser\b/i.test(ess.name)) return 1
    return 2
  }
  if (/^Perfect\b/i.test(ess.name)) return 3
  return ess.tier === 1 ? 2 : 1
}

function findMatchingEssence(
  item: ParsedEquipment,
  missingPriorities: PriorityStat[],
  essences: EssenceCatalogEntry[],
  targetRarity: 'magic' | 'rare'
): { essence: EssenceCatalogEntry; statSummary: string; targetLabel: string; targetPriority: PriorityStat } | undefined {
  for (const prio of missingPriorities) {
    const keys = statKeywords(`${prio.label} ${prio.id}`)
    if (keys.length === 0) continue

    const candidates: Array<{ essence: EssenceCatalogEntry; statSummary: string; score: number }> = []
    for (const ess of essences) {
      if (ess.targetRarity !== targetRarity) continue
      for (const eff of ess.modEffects) {
        if (!itemClassMatchesList(item.itemClass, eff.itemClasses)) continue
        const summaryLower = eff.statSummary.toLowerCase()
        if (keys.some((k) => summaryLower.includes(k))) {
          candidates.push({ essence: ess, statSummary: eff.statSummary, score: essenceRank(ess) })
        }
      }
    }
    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score || a.essence.name.localeCompare(b.essence.name))
      return {
        essence: candidates[0].essence,
        statSummary: candidates[0].statSummary,
        targetLabel: prio.label,
        targetPriority: prio
      }
    }
  }
  return undefined
}

function findOmenName(omens: OmenCatalogEntry[], matcher: RegExp, fallback: string): string {
  return omens.find((o) => matcher.test(o.name) || matcher.test(o.id))?.name ?? fallback
}

function selectBestBuildSlot(
  item: ParsedEquipment,
  sheet: Poe2BuildSheet | null,
  allMods: string[]
): {
  buildSlot?: Poe2GearItem
  matchedPriorities: PriorityStat[]
  missingPriorities: PriorityStat[]
} {
  if (!sheet || sheet.gear.length === 0) {
    return { matchedPriorities: [], missingPriorities: [] }
  }
  const candidates = item.slotCandidates
    .map((slot) => sheet.gear.find((g) => g.slot === slot))
    .filter((g): g is Poe2GearItem => Boolean(g))

  if (candidates.length === 0) return { matchedPriorities: [], missingPriorities: [] }

  let bestSlot = candidates[0]
  let bestScore = -1
  let bestMatched: PriorityStat[] = []
  let bestMissing: PriorityStat[] = []

  for (const candidate of candidates) {
    const allPrios = [...candidate.priority.required, ...candidate.priority.optional]
    const matched: PriorityStat[] = []
    const missing: PriorityStat[] = []
    for (const p of allPrios) {
      if (matchesPriorityStat(p, item, allMods)) matched.push(p)
      else missing.push(p)
    }
    const reqMatched = matched.filter((p) => p.required).length
    const score = reqMatched * 10 + matched.length + (candidate.priority.required.length > 0 ? 2 : 0)
    if (score > bestScore) {
      bestScore = score
      bestSlot = candidate
      bestMatched = matched
      bestMissing = missing
    }
  }

  return {
    buildSlot: bestSlot,
    matchedPriorities: bestMatched,
    missingPriorities: bestMissing
  }
}

function splitModLines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

function hasModInSet(text: string, set: Set<string>): boolean {
  if (set.size === 0) return false
  if (set.has(text.toLowerCase())) return true
  return splitModLines(text).some((line) => set.has(line.toLowerCase()))
}

function modMatchesAnyPriority(text: string, item: ParsedEquipment, priorities: PriorityStat[]): boolean {
  if (priorities.length === 0) return false
  const lines = splitModLines(text)
  if (lines.length === 0) return false
  const singleModItem: ParsedEquipment = {
    ...item,
    sockets: 0,
    implicits: [],
    explicits: lines,
    fractured: [],
    desecrated: [],
    enchants: [],
    runes: [],
    defences: undefined,
    weaponDps: undefined,
    resistances: undefined,
    attributes: undefined,
    spirit: undefined
  }
  return priorities.some((p) => matchesPriorityStat(p, singleModItem, lines))
}

/* ------------------------------------------------------------------ */
/* Main Craft Plan Analyzer                                            */
/* ------------------------------------------------------------------ */

export function analyzeCraftItem(
  item: ParsedEquipment,
  sheet: Poe2BuildSheet | null,
  catalog: ReferenceCatalog,
  rates?: Record<string, number>
): CraftPlan {
  const rateMap = buildRateMap(rates)
  const allMods = collectAllMods(item)
  const { buildSlot, matchedPriorities, missingPriorities } = selectBestBuildSlot(item, sheet, allMods)
  const allPrios = buildSlot ? [...buildSlot.priority.required, ...buildSlot.priority.optional] : []

  const fracturedSet = new Set(item.fractured.map((m) => m.toLowerCase()))
  const desecratedSet = new Set(item.desecrated.map((m) => m.toLowerCase()))

  const isMagic = item.rarity === 'magic'
  const isNormal = item.rarity === 'normal'
  const isUnique = item.rarity === 'unique'
  const defaultCap = defaultAffixCapForItem(item.itemClass, item.rarity)

  let maxPrefixes = defaultCap
  let maxSuffixes = defaultCap
  let affixPrecision: 'exact' | 'estimated' = 'estimated'
  let tip: string | undefined
  let prefixes: CraftAffixSlot[] = []
  let suffixes: CraftAffixSlot[] = []
  let openPrefixes = maxPrefixes
  let openSuffixes = maxSuffixes

  if (isUnique || isNormal) {
    maxPrefixes = 0
    maxSuffixes = 0
    openPrefixes = 0
    openSuffixes = 0
    affixPrecision = 'exact'
  } else if (item.advancedAffixes) {
    affixPrecision = 'exact'
    maxPrefixes = item.advancedAffixes.maxPrefixes
    maxSuffixes = item.advancedAffixes.maxSuffixes
    prefixes = item.advancedAffixes.prefixes.map((p) => ({
      side: 'prefix',
      name: p.name,
      tier: p.tier,
      text: p.text,
      fractured: hasModInSet(p.text, fracturedSet),
      desecrated: hasModInSet(p.text, desecratedSet),
      matchesPriority: modMatchesAnyPriority(p.text, item, allPrios)
    }))
    suffixes = item.advancedAffixes.suffixes.map((s) => ({
      side: 'suffix',
      name: s.name,
      tier: s.tier,
      text: s.text,
      fractured: hasModInSet(s.text, fracturedSet),
      desecrated: hasModInSet(s.text, desecratedSet),
      matchesPriority: modMatchesAnyPriority(s.text, item, allPrios)
    }))
    openPrefixes = Math.max(0, item.advancedAffixes.openPrefixes)
    openSuffixes = Math.max(0, item.advancedAffixes.openSuffixes)
  } else {
    tip = 'Tip: Use Ctrl+Alt+C in PoE 2 for exact Prefix/Suffix tiers'
    const explicitPool = [...item.explicits, ...item.fractured, ...item.desecrated]
    for (const mod of explicitPool) {
      const sideGuess = classifyStatSide(mod)
      const slot: CraftAffixSlot = {
        side: sideGuess === 'suffix' ? 'suffix' : 'prefix',
        text: mod,
        fractured: hasModInSet(mod, fracturedSet),
        desecrated: hasModInSet(mod, desecratedSet),
        matchesPriority: modMatchesAnyPriority(mod, item, allPrios)
      }
      if (sideGuess === 'suffix' && suffixes.length < maxSuffixes) {
        suffixes.push(slot)
      } else if (sideGuess === 'prefix' && prefixes.length < maxPrefixes) {
        prefixes.push(slot)
      } else if (prefixes.length <= suffixes.length && prefixes.length < maxPrefixes) {
        prefixes.push({ ...slot, side: 'prefix' })
      } else if (suffixes.length < maxSuffixes) {
        suffixes.push({ ...slot, side: 'suffix' })
      }
    }
    openPrefixes = Math.max(0, maxPrefixes - prefixes.length)
    openSuffixes = Math.max(0, maxSuffixes - suffixes.length)
  }

  const steps: CraftStep[] = []
  const missingPrefix = missingPriorities.find((p) => classifyStatSide(`${p.label} ${p.id}`) === 'prefix')
  const missingSuffix = missingPriorities.find((p) => classifyStatSide(`${p.label} ${p.id}`) === 'suffix')

  // 1. Corrupted / Mirrored short-circuit
  if (item.corrupted || item.mirrored) {
    steps.push({
      id: 'locked',
      title: item.corrupted ? 'Corrupted — Affixes Locked' : 'Mirrored — Cannot Modify',
      currency: 'None',
      risk: 'safe',
      reason: item.corrupted
        ? 'Corrupted — cannot modify affixes; only Rune/Soul Core sockets if already open.'
        : 'Mirrored items cannot be modified by crafting currency or Runes.'
    })
  } else if (isUnique) {
    // 2. Unique item prep (quality, sockets, Vaal assessment)
    const maxSock = maxSocketsForClass(item.itemClass)
    if (maxSock > item.sockets) {
      const needed = maxSock - item.sockets
      steps.push({
        id: 'unique-sockets',
        title: `Add ${needed} Socket${needed === 1 ? '' : 's'}`,
        currency: "Artificer's Orb",
        estimatedCost: scaleCost(lookupCost(rateMap, "Artificer's Orb"), needed),
        risk: 'safe',
        reason: `Open ${needed} Rune/Soul Core socket${needed === 1 ? '' : 's'} before corrupting or socketing.`
      })
    }
    const qualCurrency = qualityCurrencyForClass(item.itemClass)
    if (qualCurrency && (item.quality ?? 0) < 20) {
      steps.push({
        id: 'unique-quality',
        title: `Quality to 20% (${item.quality ?? 0}% now)`,
        currency: qualCurrency,
        estimatedCost: lookupCost(rateMap, qualCurrency),
        risk: 'safe',
        reason: 'Always cap quality at 20% before any Vaal Orb corruption.'
      })
    }
    const omenCorr = findOmenName(catalog.omens, /Omen of Corruption/i, 'Omen of Corruption')
    steps.push({
      id: 'unique-vaal',
      title: 'Vaal Orb Corruption Check',
      currency: 'Vaal Orb',
      omen: omenCorr,
      estimatedCost: lookupCost(rateMap, 'Vaal Orb', omenCorr),
      risk: 'high',
      reason:
        'Can add a Corrupted Enchantment or an extra socket, but may re-roll or brick rolls. Only Vaal a spare copy of an irreplaceable build-enabling Unique.'
    })
  } else if (isNormal) {
    // 3. Normal base crafting path (PoE 2: Essences cannot target Normal items directly!)
    const magicEss = findMatchingEssence(item, missingPriorities, catalog.essences, 'magic')
    steps.push({
      id: 'normal-transmute',
      title: 'Start Safe with Orb of Transmutation',
      currency: 'Orb of Transmutation',
      estimatedCost: lookupCost(rateMap, 'Orb of Transmutation'),
      risk: 'safe',
      reason: magicEss
        ? `Upgrades this Normal ${item.baseType} to Magic so you can Augment (if 1-mod) and upgrade Magic → Rare with ${magicEss.essence.name} (${magicEss.statSummary}).`
        : 'Low-cost Magic roll to fish for a high-tier priority stat before using a Magic-to-Rare Essence or Regal Orb.'
    })

    const preferPrefixAlch =
      missingPrefix !== undefined &&
      (missingSuffix === undefined ||
        missingPriorities.indexOf(missingPrefix) <= missingPriorities.indexOf(missingSuffix))
    const alchOmen = preferPrefixAlch
      ? findOmenName(catalog.omens, /Sinistral Alchemy/i, 'Omen of Sinistral Alchemy')
      : findOmenName(catalog.omens, /Dextral Alchemy/i, 'Omen of Dextral Alchemy')
    steps.push({
      id: 'normal-alchemy',
      title: `Roll Rare with Orb of Alchemy + ${alchOmen}`,
      currency: 'Orb of Alchemy',
      omen: alchOmen,
      estimatedCost: lookupCost(rateMap, 'Orb of Alchemy', alchOmen),
      risk: 'medium',
      reason: preferPrefixAlch
        ? `Guarantees maximum Prefixes when rolling Rare (targeting ${missingPrefix?.label ?? 'key Prefixes'}).`
        : `Guarantees maximum Suffixes when rolling Rare (targeting ${missingSuffix?.label ?? 'key Suffixes'}).`
    })
  } else if (isMagic) {
    // 4. Magic item crafting path (PoE 2: tier-0 Lesser/Normal/Greater Essences upgrade Magic -> Rare!)
    const modCount = prefixes.length + suffixes.length
    if (modCount < 2) {
      steps.push({
        id: 'magic-augment',
        title: 'Fill Second Magic Affix',
        currency: 'Orb of Augmentation',
        estimatedCost: lookupCost(rateMap, 'Orb of Augmentation'),
        risk: 'safe',
        reason: 'Item has only 1 modifier — safely add a second Magic affix before upgrading to Rare.'
      })
    }
    const matchedEss = findMatchingEssence(item, missingPriorities, catalog.essences, 'magic')
    if (matchedEss) {
      steps.push({
        id: 'magic-essence',
        title: `Upgrade to Rare with ${matchedEss.essence.name}`,
        currency: matchedEss.essence.name,
        essence: matchedEss.essence.name,
        estimatedCost: lookupCost(rateMap, matchedEss.essence.name),
        risk: 'safe',
        reason: `Upgrades Magic → Rare while guaranteeing ${matchedEss.statSummary} for your build.`
      })
    }
    const regalOmen =
      missingPrefix &&
      (!missingSuffix || missingPriorities.indexOf(missingPrefix) <= missingPriorities.indexOf(missingSuffix))
        ? findOmenName(catalog.omens, /Sinistral Coronation/i, 'Omen of Sinistral Coronation')
        : missingSuffix
          ? findOmenName(catalog.omens, /Dextral Coronation/i, 'Omen of Dextral Coronation')
          : undefined
    steps.push({
      id: 'magic-regal',
      title: regalOmen ? `Regal Orb + ${regalOmen}` : 'Upgrade to Rare with Regal Orb',
      currency: 'Regal Orb',
      ...(regalOmen ? { omen: regalOmen } : {}),
      estimatedCost: lookupCost(rateMap, 'Regal Orb', regalOmen),
      risk: 'medium',
      reason: regalOmen
        ? `Converts Magic → Rare and forces the added 3rd mod onto the ${missingPrefix ? 'Prefix' : 'Suffix'} side.`
        : 'Converts your Magic base into a 3-mod Rare to unlock Exalted Orb slamming.'
    })
  } else {
    // 5. Rare item crafting path
    const totalOpen = openPrefixes + openSuffixes
    const bothSidesOpen = openPrefixes > 0 && openSuffixes > 0

    // Targeted Prefix / Suffix Exaltation Omens ONLY make sense when BOTH sides have open slots!
    if (bothSidesOpen && missingPrefix) {
      const sinExalt = findOmenName(catalog.omens, /Sinistral Exaltation/i, 'Omen of Sinistral Exaltation')
      steps.push({
        id: 'rare-sinistral-exalt',
        title: `Target Prefix with ${sinExalt}`,
        currency: 'Exalted Orb',
        omen: sinExalt,
        estimatedCost: lookupCost(rateMap, 'Exalted Orb', sinExalt),
        risk: 'medium',
        reason: `${openPrefixes} open Prefix & ${openSuffixes} open Suffix slots — forces Exalt to roll a Prefix while chasing ${missingPrefix.label}.`
      })
    }

    if (bothSidesOpen && missingSuffix) {
      const dexExalt = findOmenName(catalog.omens, /Dextral Exaltation/i, 'Omen of Dextral Exaltation')
      steps.push({
        id: 'rare-dextral-exalt',
        title: `Target Suffix with ${dexExalt}`,
        currency: 'Exalted Orb',
        omen: dexExalt,
        estimatedCost: lookupCost(rateMap, 'Exalted Orb', dexExalt),
        risk: 'medium',
        reason: `${openPrefixes} open Prefix & ${openSuffixes} open Suffix slots — forces Exalt to roll a Suffix while chasing ${missingSuffix.label}.`
      })
    }

    if (totalOpen >= 2) {
      const greaterExalt = findOmenName(catalog.omens, /Greater Exaltation/i, 'Omen of Greater Exaltation')
      steps.push({
        id: 'rare-greater-exalt',
        title: `Slam 2 Mods with ${greaterExalt}`,
        currency: 'Exalted Orb',
        omen: greaterExalt,
        estimatedCost: lookupCost(rateMap, 'Exalted Orb', greaterExalt),
        risk: 'medium',
        reason: `${totalOpen} open affix slots — adds two modifiers from a single Exalted Orb.`
      })
    }

    if (totalOpen > 0) {
      const singleSideNote =
        openPrefixes > 0 && openSuffixes === 0
          ? 'Suffixes are already full — a plain Exalted Orb is guaranteed to roll a Prefix (no Omen needed).'
          : openSuffixes > 0 && openPrefixes === 0
            ? 'Prefixes are already full — a plain Exalted Orb is guaranteed to roll a Suffix (no Omen needed).'
            : 'Low-cost way to fill open affixes on mid-tier gear before spending expensive Omens.'
      steps.push({
        id: 'rare-exalt',
        title: `Exalt Open Affix (${openPrefixes}P / ${openSuffixes}S open)`,
        currency: 'Exalted Orb',
        estimatedCost: lookupCost(rateMap, 'Exalted Orb'),
        risk: 'safe',
        reason: singleSideNote
      })
    }

    // Rare-tier Perfect Essence deterministic mod replacement (tier >= 1, targetRarity === 'rare')
    const rareEss = findMatchingEssence(item, missingPriorities, catalog.essences, 'rare')
    if (rareEss) {
      const matchedPrefixCount = prefixes.filter((p) => p.matchesPriority).length
      const matchedSuffixCount = suffixes.filter((s) => s.matchesPriority).length
      const protectPrefixes = matchedPrefixCount > matchedSuffixCount && suffixes.some((s) => !s.fractured)
      const crystOmen = protectPrefixes
        ? findOmenName(catalog.omens, /Dextral Crystallisation/i, 'Omen of Dextral Crystallisation')
        : findOmenName(catalog.omens, /Sinistral Crystallisation/i, 'Omen of Sinistral Crystallisation')
      steps.push({
        id: 'rare-perfect-essence',
        title: `Guarantee ${rareEss.targetLabel} with ${rareEss.essence.name}`,
        currency: rareEss.essence.name,
        essence: rareEss.essence.name,
        omen: crystOmen,
        estimatedCost: lookupCost(rateMap, rareEss.essence.name, crystOmen),
        risk: 'high',
        reason: `Removes a random modifier and guarantees ${rareEss.statSummary}. Pair with ${crystOmen} to restrict removal to ${protectPrefixes ? 'Suffixes (protecting Prefixes)' : 'Prefixes (protecting Suffixes)'}.`
      })
    }

    // Weak / low-tier mod cleanup with Omen of Whittling or Sinistral/Dextral Erasure
    const removableMods = [...prefixes, ...suffixes].filter((m) => !m.fractured)
    const weakUnmatched = removableMods.filter(
      (m) => !m.matchesPriority && (m.tier === undefined || m.tier >= 5 || removableMods.length >= 4)
    )
    const lowTierMod = removableMods.find((m) => m.tier !== undefined && m.tier >= 6 && !m.matchesPriority)
    const candidateDead = lowTierMod ?? (missingPriorities.length > 0 ? weakUnmatched[0] : undefined)

    if (candidateDead) {
      const whittling = findOmenName(catalog.omens, /Whittling/i, 'Omen of Whittling')
      steps.push({
        id: 'rare-whittling',
        title: `Replace Low-Tier Mod with ${whittling}`,
        currency: 'Chaos Orb',
        omen: whittling,
        estimatedCost: lookupCost(rateMap, 'Chaos Orb', whittling),
        risk: 'medium',
        reason: `Removes the lowest item-level modifier (candidate: "${candidateDead.text}"${candidateDead.tier ? ` T${candidateDead.tier}` : ''}) and rolls a fresh affix with Chaos Orb.`
      })

      const erasureOmen =
        candidateDead.side === 'prefix'
          ? findOmenName(catalog.omens, /Sinistral Erasure/i, 'Omen of Sinistral Erasure')
          : findOmenName(catalog.omens, /Dextral Erasure/i, 'Omen of Dextral Erasure')
      steps.push({
        id: 'rare-erasure',
        title: `Isolate ${candidateDead.side === 'prefix' ? 'Prefix' : 'Suffix'} with ${erasureOmen}`,
        currency: 'Chaos Orb',
        omen: erasureOmen,
        estimatedCost: lookupCost(rateMap, 'Chaos Orb', erasureOmen),
        risk: 'high',
        reason: `Protects your good ${candidateDead.side === 'prefix' ? 'Suffixes' : 'Prefixes'} by restricting Chaos Orb removal to ${candidateDead.side === 'prefix' ? 'Prefixes' : 'Suffixes'} only.`
      })
    }

    // Missing sockets / quality prep
    const maxSock = maxSocketsForClass(item.itemClass)
    if (maxSock > item.sockets) {
      const needed = maxSock - item.sockets
      steps.push({
        id: 'rare-sockets',
        title: `Add ${needed} Rune Socket${needed === 1 ? '' : 's'}`,
        currency: "Artificer's Orb",
        estimatedCost: scaleCost(lookupCost(rateMap, "Artificer's Orb"), needed),
        risk: 'safe',
        reason: `Item has ${item.sockets}/${maxSock} sockets — add Rune/Soul Core slots for instant build power.`
      })
    }
    const qualCurrency = qualityCurrencyForClass(item.itemClass)
    if (qualCurrency && (item.quality ?? 0) < 20) {
      steps.push({
        id: 'rare-quality',
        title: `Max Quality to 20% (${item.quality ?? 0}% now)`,
        currency: qualCurrency,
        estimatedCost: lookupCost(rateMap, qualCurrency),
        risk: 'safe',
        reason: `Boosts base ${qualCurrency === "Armourer's Scrap" ? 'defences' : 'weapon stats'} cheaply before finishing.`
      })
    }

    // Finished 6-mod Vaal Orb / Omen of Corruption risk assessment
    if (totalOpen === 0) {
      const omenCorr = findOmenName(catalog.omens, /Omen of Corruption/i, 'Omen of Corruption')
      const reqCount = buildSlot?.priority.required.length ?? 0
      const matchedReqCount = matchedPriorities.filter((p) => p.required).length
      const irreplaceable = reqCount > 0 && matchedReqCount >= Math.max(1, reqCount - 1)
      steps.push({
        id: 'rare-vaal',
        title: irreplaceable
          ? 'Vaal Orb Risk Assessment — Hold (Irreplaceable Core Item)'
          : 'Vaal Orb / Omen of Corruption Endgame Gamble',
        currency: 'Vaal Orb',
        omen: omenCorr,
        estimatedCost: lookupCost(rateMap, 'Vaal Orb', omenCorr),
        risk: 'high',
        reason: irreplaceable
          ? `Matches ${matchedReqCount}/${reqCount} required build stats — irreplaceable upgrade; do NOT Vaal without a backup! Risk of bricking outweighs an extra socket or Corrupted Enchantment.`
          : `All affixes filled — strong corruption candidate for +1 Socket or a Corrupted Enchantment. Pair with ${omenCorr} to remove the no-change outcome (higher brick risk).`
      })
    }
  }

  return {
    item,
    corrupted: item.corrupted,
    mirrored: Boolean(item.mirrored),
    affixPrecision,
    ...(tip ? { tip } : {}),
    prefixes,
    suffixes,
    maxPrefixes,
    maxSuffixes,
    openPrefixes,
    openSuffixes,
    ...(buildSlot
      ? {
          matchedSlot: buildSlot.slot,
          matchedSlotLabel: buildSlot.slotLabel,
          targetName: buildSlot.name || buildSlot.baseType
        }
      : {}),
    matchedPriorities,
    missingPriorities,
    steps
  }
}

/* ------------------------------------------------------------------ */
/* Rune & Soul Core Gap Optimizer                                      */
/* ------------------------------------------------------------------ */

interface RuneMatch {
  rune: RuneCatalogEntry
  slot: string
  line: string
  value: number
}

function runeTierBonus(name: string): number {
  if (/^Perfect\b/i.test(name)) return 40
  if (/^Greater\b/i.test(name)) return 30
  if (/^Lesser\b/i.test(name)) return 10
  return 20
}

function findBestRuneForStat(
  runes: RuneCatalogEntry[],
  statRe: RegExp,
  preferredSlots: string[],
  charLevel: number
): RuneMatch | undefined {
  const maxLevel = charLevel + 5

  const search = (allowLimited: boolean, enforceLevel: boolean): RuneMatch | undefined => {
    const candidates: Array<RuneMatch & { score: number }> = []
    for (const rune of runes) {
      if (!allowLimited && rune.limit) continue
      const dropLvl = rune.dropLevel ?? 1
      if (enforceLevel && dropLvl > maxLevel) continue

      for (const effect of rune.effects) {
        const slotIdx = preferredSlots.findIndex((s) => effect.slot.toLowerCase() === s.toLowerCase())
        const slotScore = slotIdx >= 0 ? 120 - slotIdx * 15 : 10
        for (const line of effect.stats) {
          const m = statRe.exec(line)
          if (!m) continue
          const val = Number.parseFloat(m[1])
          if (!Number.isFinite(val) || val <= 0) continue

          const kindPref = rune.kind === 'Rune' ? 20 : 12
          const tierPref = runeTierBonus(rune.name)
          const levelPenalty = dropLvl > maxLevel ? -200 - (dropLvl - maxLevel) : 0
          const score = slotScore + kindPref + tierPref + levelPenalty + Math.min(val, 40) * 0.5
          candidates.push({ rune, slot: effect.slot, line, value: val, score })
        }
      }
    }
    if (candidates.length === 0) return undefined
    candidates.sort((a, b) => b.score - a.score || b.value - a.value || a.rune.name.localeCompare(b.rune.name))
    const best = candidates[0]
    return { rune: best.rune, slot: best.slot, line: best.line, value: best.value }
  }

  // 1. Unrestricted + level-eligible (standard path)
  // 2. Unrestricted ignoring dropLevel (e.g. Soul Core of Tacati / Azcapa for low-level character)
  // 3. Only if zero unrestricted socketables exist for this stat, allow limit-restricted
  return search(false, true) ?? search(false, false) ?? search(true, true) ?? search(true, false)
}

export function solveSocketGaps(
  character: Character,
  runes: RuneCatalogEntry[],
  sheet?: Poe2BuildSheet | null
): RuneGapRecommendation[] {
  const recs: RuneGapRecommendation[] = []
  const hasCI =
    sheet?.passivesSummary.keystones.some((k) => /\bchaos\s+inoculation\b/i.test(k)) ?? false

  // 1. Elemental Resistances (75% cap)
  const eleTargets: Array<{
    stat: string
    current: number
    re: RegExp
  }> = [
    {
      stat: 'Fire Resistance',
      current: character.resistances.fire,
      re: /\+?(\d+(?:\.\d+)?)%\s+to\s+(?:Fire|all\s+Elemental)\s+Resistances?/i
    },
    {
      stat: 'Cold Resistance',
      current: character.resistances.cold,
      re: /\+?(\d+(?:\.\d+)?)%\s+to\s+(?:Cold|all\s+Elemental)\s+Resistances?/i
    },
    {
      stat: 'Lightning Resistance',
      current: character.resistances.lightning,
      re: /\+?(\d+(?:\.\d+)?)%\s+to\s+(?:Lightning|all\s+Elemental)\s+Resistances?/i
    }
  ]

  for (const elem of eleTargets) {
    if (elem.current >= 75) continue
    const deficit = 75 - elem.current
    const match = findBestRuneForStat(
      runes,
      elem.re,
      ['All', 'Armour', 'Body Armour', 'Helmet', 'Boots', 'Gloves'],
      character.level
    )
    if (!match) continue
    const needed = match.rune.limit ? 1 : Math.max(1, Math.ceil(deficit / match.value))
    recs.push({
      stat: elem.stat,
      current: elem.current,
      target: 75,
      deficit,
      severity: deficit >= 25 ? 'critical' : 'warn',
      recommendedSlot: match.slot,
      rune: match.rune,
      effectLine: match.line,
      perSocket: match.value,
      socketsNeeded: needed
    })
  }

  // 2. Chaos Resistance (< 0% campaign or < 50% endgame, skipped for Chaos Inoculation)
  if (!hasCI) {
    const chaosTarget = character.level >= 65 ? 50 : 0
    if (character.resistances.chaos < chaosTarget) {
      const deficit = chaosTarget - character.resistances.chaos
      const match = findBestRuneForStat(
        runes,
        /\+?(\d+(?:\.\d+)?)%\s+to\s+Chaos\s+Resistance/i,
        ['All', 'Armour', 'Body Armour', 'Helmet', 'Boots', 'Gloves'],
        character.level
      )
      if (match) {
        const needed = match.rune.limit ? 1 : Math.max(1, Math.ceil(deficit / match.value))
        recs.push({
          stat: 'Chaos Resistance',
          current: character.resistances.chaos,
          target: chaosTarget,
          deficit,
          severity: character.resistances.chaos < 0 ? 'critical' : 'warn',
          recommendedSlot: match.slot,
          rune: match.rune,
          effectLine: match.line,
          perSocket: match.value,
          socketsNeeded: needed
        })
      }
    }
  }

  // 3. Attribute Deficits against Equipped Gear Requirements
  let reqStr = 0
  let reqDex = 0
  let reqInt = 0
  for (const eq of Object.values(character.equipped)) {
    if (!eq?.requirements) continue
    reqStr = Math.max(reqStr, eq.requirements.str ?? 0)
    reqDex = Math.max(reqDex, eq.requirements.dex ?? 0)
    reqInt = Math.max(reqInt, eq.requirements.int ?? 0)
  }

  const attrChecks: Array<{ stat: string; current: number; target: number; re: RegExp }> = [
    {
      stat: 'Strength',
      current: character.attributes.str,
      target: reqStr,
      re: /\+?(\d+)\s+to\s+(?:Strength|all\s+Attributes)\b/i
    },
    {
      stat: 'Dexterity',
      current: character.attributes.dex,
      target: reqDex,
      re: /\+?(\d+)\s+to\s+(?:Dexterity|all\s+Attributes)\b/i
    },
    {
      stat: 'Intelligence',
      current: character.attributes.int,
      target: reqInt,
      re: /\+?(\d+)\s+to\s+(?:Intelligence|all\s+Attributes)\b/i
    }
  ]

  for (const attr of attrChecks) {
    if (attr.target <= 0 || attr.current >= attr.target) continue
    const deficit = attr.target - attr.current
    const match = findBestRuneForStat(
      runes,
      attr.re,
      ['All', 'Armour', 'Body Armour', 'Helmet', 'Gloves', 'Boots', 'Martial Weapon'],
      character.level
    )
    if (!match) continue
    const needed = match.rune.limit ? 1 : Math.max(1, Math.ceil(deficit / match.value))
    recs.push({
      stat: attr.stat,
      current: attr.current,
      target: attr.target,
      deficit,
      severity: 'warn',
      recommendedSlot: match.slot,
      rune: match.rune,
      effectLine: match.line,
      perSocket: match.value,
      socketsNeeded: needed
    })
  }

  // 4. Spirit Deficit (character reserved or build spirit budget exceeds total)
  const spiritNeed = Math.max(character.spirit.reserved, sheet?.spiritBudget.reserved ?? 0)
  if (spiritNeed > character.spirit.total) {
    const deficit = spiritNeed - character.spirit.total
    const match = findBestRuneForStat(
      runes,
      /\+?(\d+)\s+to\s+(?:maximum\s+)?Spirit\b/i,
      ['All', 'Martial Weapon', 'Armour', 'Body Armour', 'Sceptre', 'Wand or Staff'],
      character.level
    )
    if (match) {
      const needed = match.rune.limit ? 1 : Math.max(1, Math.ceil(deficit / match.value))
      recs.push({
        stat: 'Spirit',
        current: character.spirit.total,
        target: spiritNeed,
        deficit,
        severity: 'critical',
        recommendedSlot: match.slot,
        rune: match.rune,
        effectLine: match.line,
        perSocket: match.value,
        socketsNeeded: needed
      })
    }
  }

  return recs
}

/* ------------------------------------------------------------------ */
/* Template Item Class Inference (Build Gear -> Craft Studio)          */
/* ------------------------------------------------------------------ */

const FIXED_SLOT_ITEM_CLASS: Partial<Record<GearSlotKey, string>> = {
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

const WEAPON_OFFHAND_FALLBACK_CLASS: Partial<Record<GearSlotKey, string>> = {
  Weapon: 'Wands',
  Weapon2: 'Wands',
  Offhand: 'Foci',
  Offhand2: 'Foci'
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

  const base = `${gear.baseType ?? ''} ${gear.name ?? ''}`.toLowerCase()
  if (/\bcrossbows?\b/.test(base)) return 'Crossbows'
  if (/\b(?:short|long|recurve|composite|warden|zealot|dualstring)?bows?\b/.test(base)) return 'Bows'
  if (/\b(?:quarterstaf(?:f|ves)|warstaf(?:f|ves))\b/.test(base)) return 'Quarterstaves'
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

  return WEAPON_OFFHAND_FALLBACK_CLASS[gear.slot] ?? gear.slotLabel
}
