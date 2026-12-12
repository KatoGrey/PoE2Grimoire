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
  OmenCatalogEntry,
  ReferenceCatalog,
  RuneCatalogEntry
} from './reference-types'
import { matchEssence } from './craft-base'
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
  /** Amount still missing after the catalog's maximum permitted copies. */
  remaining?: number
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const normKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function buildRateMap(rates?: Record<string, number>): Map<string, number> {
  const map = new Map<string, number>()
  if (!rates) return map
  const seen = new Set<string>()
  for (const [k, v] of Object.entries(rates)) {
    const key = normKey(k)
    if (!key) continue
    if (seen.has(key)) map.delete(key)
    else if (Number.isFinite(v) && v > 0) map.set(key, v)
    seen.add(key)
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
  for (const name of names) {
    if (name === undefined) continue // A plain Regal has no optional omen.
    const val = rateMap.get(normKey(name))
    if (val === undefined) return
    total += val
  }
  return Number.isFinite(total) && total > 0 ? total : undefined
}
function scaleCost(cost:number|undefined,count:number) {
  if(cost===undefined)return
  const total=cost*count
  return Number.isFinite(total)&&total>0?total:undefined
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
    // 3. Normal base crafting path
    steps.push({
      id: 'normal-transmute',
      title: 'Make a Magic base',
      currency: 'Orb of Transmutation',
      estimatedCost: lookupCost(rateMap, 'Orb of Transmutation'),
      risk: 'safe',
      reason: 'Roll one Magic modifier. Copy the result to check which Essence or Regal options fit.'
    })

    const preferPrefixAlch =
      missingPrefix !== undefined &&
      (missingSuffix === undefined ||
        missingPriorities.indexOf(missingPrefix) <= missingPriorities.indexOf(missingSuffix))
    const alchOmen = !missingPrefix && !missingSuffix ? undefined : preferPrefixAlch
      ? findOmenName(catalog.omens, /Sinistral Alchemy/i, 'Omen of Sinistral Alchemy')
      : findOmenName(catalog.omens, /Dextral Alchemy/i, 'Omen of Dextral Alchemy')
    steps.push({
      id: 'normal-alchemy',
      title: alchOmen ? `Roll Rare with ${alchOmen}` : 'Roll a Rare item',
      currency: 'Orb of Alchemy',
      ...(alchOmen ? { omen: alchOmen } : {}),
      estimatedCost: lookupCost(rateMap, 'Orb of Alchemy', alchOmen),
      risk: 'medium',
      reason: !alchOmen ? 'Rolls random modifiers on a Normal base.' : preferPrefixAlch
        ? `Fills the prefix side. Individual modifiers are random.`
        : `Fills the suffix side. Individual modifiers are random.`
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
    const matchedEss = matchEssence(item, missingPriorities, catalog.essences)
    if (matchedEss) {
      steps.push({
        id: 'magic-essence',
        title: `Target ${matchedEss.targetLabel}`,
        currency: matchedEss.essence.name,
        essence: matchedEss.essence.name,
        estimatedCost: lookupCost(rateMap, matchedEss.essence.name),
        risk: 'safe',
        reason: `Adds ${matchedEss.statSummary} to a Magic base on upgrade to Rare. Check existing modifier conflicts before spending.`
      })
    }
    const regalOmen =
      affixPrecision !== 'exact' ? undefined : missingPrefix && (!missingSuffix || missingPriorities.indexOf(missingPrefix) <= missingPriorities.indexOf(missingSuffix))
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
        ? `Adds a random ${/Sinistral/i.test(regalOmen) ? 'prefix' : 'suffix'} on upgrade to Rare.`
        : 'Upgrades a Magic item to Rare with one new random modifier.'
    })
  } else if (affixPrecision !== 'exact') {
    steps.push({
      id: 'rare-verify',
      title: 'Verify the open slots',
      currency: 'None',
      risk: 'safe',
      reason: 'A single modifier can occupy multiple lines. Copy with Ctrl+Alt+C to check the prefix and suffix groups before spending currency.'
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
            : 'Adds one random modifier. This uses an open slot and can block a later craft.'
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
    const rareEss = matchEssence(item, missingPriorities, catalog.essences)
    if (rareEss && [...prefixes,...suffixes].some(m=>!m.fractured)) {
      const matchedPrefixCount = prefixes.filter((p) => p.matchesPriority).length
      const matchedSuffixCount = suffixes.filter((s) => s.matchesPriority).length
      const protectPrefixes = suffixes.some(s=>!s.fractured) && (!prefixes.some(p=>!p.fractured) || matchedPrefixCount>matchedSuffixCount)
      const crystOmen = protectPrefixes
        ? findOmenName(catalog.omens, /Dextral Crystallisation/i, 'Omen of Dextral Crystallisation')
        : findOmenName(catalog.omens, /Sinistral Crystallisation/i, 'Omen of Sinistral Crystallisation')
      steps.push({
        id: 'rare-perfect-essence',
        title: `Replace a modifier for ${rareEss.targetLabel}`,
        currency: rareEss.essence.name,
        essence: rareEss.essence.name,
        omen: crystOmen,
        estimatedCost: lookupCost(rateMap, rareEss.essence.name, crystOmen),
        risk: 'high',
        reason: `Risks losing a random ${protectPrefixes ? 'suffix' : 'prefix'} for ${rareEss.statSummary}. Confirm the item and modifier are eligible first.`
      })
    }

    // A tier number is relative to its own modifier family. It cannot identify
    // the lowest modifier level across different families.
    const candidateDead = [...prefixes,...suffixes].find(m=>!m.fractured&&!m.matchesPriority)

    if (candidateDead) {
      const whittling = findOmenName(catalog.omens, /Whittling/i, 'Omen of Whittling')
      steps.push({
        id: 'rare-whittling',
        title: 'Reroll the lowest-level modifier',
        currency: 'Chaos Orb',
        omen: whittling,
        estimatedCost: lookupCost(rateMap, 'Chaos Orb', whittling),
        risk: 'high',
        reason: 'Whittling selects by modifier level. The copied tiers alone cannot predict which modifier is lost. Check all modifier levels first.'
      })

      const erasureOmen =
        candidateDead.side === 'prefix'
          ? findOmenName(catalog.omens, /Sinistral Erasure/i, 'Omen of Sinistral Erasure')
          : findOmenName(catalog.omens, /Dextral Erasure/i, 'Omen of Dextral Erasure')
      steps.push({
        id: 'rare-erasure',
        title: `Reroll a random ${candidateDead.side}`,
        currency: 'Chaos Orb',
        omen: erasureOmen,
        estimatedCost: lookupCost(rateMap, 'Chaos Orb', erasureOmen),
        risk: 'high',
        reason: `Removes a random ${candidateDead.side} before adding a new modifier. A valuable roll on this side could be lost.`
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
          ? `Matches ${matchedReqCount}/${reqCount} required build stats. Keep a backup before risking a permanent change.`
          : 'Corruption can permanently change the item. Keep a backup and check the possible outcomes before committing.'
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
        // Other lines can reduce this bonus, e.g. Spirit lost per two levels.
        if(effect.stats.length!==1)continue
        const slotIdx = preferredSlots.findIndex((s) => effect.slot.toLowerCase() === s.toLowerCase())
        const slotScore = slotIdx >= 0 ? 120 - slotIdx * 15 : 10
        for (const line of effect.stats) {
          const m=statRe.exec(line.trim())
          if(!m||m.index!==0||m[0].length!==line.trim().length)continue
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
    const needed = Math.max(1, Math.ceil(deficit / match.value))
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
        const needed = Math.max(1, Math.ceil(deficit / match.value))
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
    const needed = Math.max(1, Math.ceil(deficit / match.value))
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
      const needed = Math.max(1, Math.ceil(deficit / match.value))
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

  return recs.map(gap=>{
    const limit=gap.rune.limit?.count
    const socketsNeeded=limit && limit>0 ? Math.min(gap.socketsNeeded,limit) : gap.socketsNeeded
    return {...gap,socketsNeeded,remaining:Math.max(0,gap.deficit-socketsNeeded*gap.perSocket)}
  })
}
