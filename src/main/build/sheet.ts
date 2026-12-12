// Pure Path of Exile 2 build-sheet normalizer (GuideDoc + GameDataLookup -> Poe2BuildSheet).
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import {
  GEAR_SLOT_KEYS,
  GEAR_SLOT_LABELS,
  type AnointRecipe,
  type GearSlotKey,
  type GemKind,
  type GemRef,
  type Poe2BuildSheet,
  type Poe2BuildVariantRef,
  type Poe2GearItem,
  type Poe2JewelItem,
  type Poe2PlannerEquipmentVariantRaw,
  type Poe2PlannerItem,
  type Poe2PlannerSkillGemEntryRaw,
  type Poe2PlannerSkillGroupRaw,
  type Poe2PlannerSkillStepRaw,
  type Poe2PlannerVariant,
  type Poe2PriorityStatRaw,
  type Poe2Rarity,
  type PriorityStat,
  type QuestRewardEntry,
  type ShoppingList,
  type SkillGroup,
  type SkillRotation,
  type SkillRotationGroup,
  type SkillStep
} from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'
import type { GameDataLookup } from '../gamedata/lookup'
import { replayPassiveHistory, selectPassiveVariant } from './passive-tree'

type Obj = Record<string, unknown>

const BASE_CAMPAIGN_SPIRIT = 100

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const nonEmpty = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined
const finiteNum = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return undefined
}

const SLOT_ALIAS_MAP: Record<string, GearSlotKey> = {
  weapon: 'Weapon',
  weapon1: 'Weapon',
  mainhand: 'Weapon',
  offhand: 'Offhand',
  offhand1: 'Offhand',
  weapon2: 'Weapon2',
  mainhand2: 'Weapon2',
  offhand2: 'Offhand2',
  helm: 'Helm',
  helmet: 'Helm',
  bodyarmour: 'BodyArmour',
  body: 'BodyArmour',
  chest: 'BodyArmour',
  gloves: 'Gloves',
  boots: 'Boots',
  amulet: 'Amulet',
  ring: 'Ring',
  ring1: 'Ring',
  ring2: 'Ring2',
  belt: 'Belt',
  flask: 'Flask1',
  flask1: 'Flask1',
  lifeflask: 'Flask1',
  flask2: 'Flask2',
  manaflask: 'Flask2',
  charm: 'Charm1',
  charm1: 'Charm1',
  charm2: 'Charm2',
  charm3: 'Charm3'
}

function normalizeSlotKey(rawKey: string): GearSlotKey | undefined {
  const cleaned = rawKey.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  return SLOT_ALIAS_MAP[cleaned]
}

function normalizeCompactKey(raw: string): string {
  return raw
    .replace(/^poe2\//i, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

function isGemlingLegionnaire(ascendancy: string | undefined): boolean {
  if (!ascendancy) return false
  return normalizeCompactKey(ascendancy) === 'gemlinglegionnaire'
}

/* ------------------------------------------------------------------ */
/* Skill Step Level Parsing & Selection                                */
/* ------------------------------------------------------------------ */

function parseStepLevelRange(
  name: string,
  explicitMin?: number,
  explicitMax?: number
): { minLevel?: number; maxLevel?: number } {
  let minLevel = explicitMin
  let maxLevel = explicitMax

  if (minLevel === undefined) {
    const rangeMatch = /\b(?:level|lvl|lv)\.?\s*(\d+)\s*(?:-|–|—|to)\s*(\d+)\b/i.exec(name)
    if (rangeMatch) {
      minLevel = Number(rangeMatch[1])
      if (maxLevel === undefined) maxLevel = Number(rangeMatch[2])
    } else {
      const plusMatch = /\b(?:level|lvl|lv)\.?\s*(\d+)\s*\+/i.exec(name)
      if (plusMatch) {
        minLevel = Number(plusMatch[1])
      } else {
        const singleMatch = /\b(?:level|lvl|lv)\.?\s*(\d+)\b/i.exec(name)
        if (singleMatch) {
          minLevel = Number(singleMatch[1])
        } else {
          const bareRange = /^\s*(\d+)\s*(?:-|–|—|to)\s*(\d+)\b/i.exec(name)
          if (bareRange) {
            minLevel = Number(bareRange[1])
            if (maxLevel === undefined) maxLevel = Number(bareRange[2])
          } else {
            const barePlus = /^\s*(\d+)\s*\+/i.exec(name)
            if (barePlus) {
              minLevel = Number(barePlus[1])
            } else {
              const lower = name.toLowerCase()
              if (/\b(?:aspirational|min[\s-]?max|pinnacle|uber)\b/.test(lower)) minLevel = 90
              else if (/\b(?:endgame|red\s*maps?|t15)\b/.test(lower)) minLevel = 80
              else if (/\b(?:yellow\s*maps?|mid\s*maps?|midgame)\b/.test(lower)) minLevel = 72
              else if (/\b(?:early\s*maps?|white\s*maps?|maps?|atlas)\b/.test(lower)) minLevel = 65
              else if (/\b(?:cruel\s*act\s*3|act\s*6|interlude)\b/.test(lower)) minLevel = 58
              else if (/\b(?:cruel\s*act\s*2|act\s*5)\b/.test(lower)) minLevel = 52
              else if (/\b(?:cruel\s*act\s*1|act\s*4)\b/.test(lower)) minLevel = 45
              else if (/\b(?:act\s*3|ziggurat)\b/.test(lower)) minLevel = 32
              else if (/\b(?:act\s*2|vastiri)\b/.test(lower)) minLevel = 16
              else if (/\b(?:act\s*1|clearfell|campaign|leveling|starter|league\s*start)\b/.test(lower)) {
                minLevel = 1
              }
            }
          }
        }
      }
    }
  }

  const out: { minLevel?: number; maxLevel?: number } = {}
  if (minLevel !== undefined && Number.isFinite(minLevel)) out.minLevel = minLevel
  if (maxLevel !== undefined && Number.isFinite(maxLevel)) out.maxLevel = maxLevel
  return out
}

/**
 * Pick the highest skill step whose inferred or explicit `minLevel` is <= `level`.
 * Returns `0` when `steps` is empty, `level` is undefined, or `level` is below all steps.
 */
export function selectSkillStepForLevel(steps: SkillStep[], level: number | undefined): number {
  if (steps.length === 0 || level === undefined || !Number.isFinite(level)) return 0

  let bestIndex = -1
  let bestMin = -Infinity

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    const parsed = parseStepLevelRange(step.name, step.minLevel, step.maxLevel)
    const min = parsed.minLevel
    if (min !== undefined && min <= level && min >= bestMin) {
      bestMin = min
      bestIndex = i
    }
  }

  return bestIndex >= 0 ? bestIndex : 0
}

/* ------------------------------------------------------------------ */
/* Duplicate Support Gem Detection (Review Focus #5)                   */
/* ------------------------------------------------------------------ */

/**
 * Detect Support Gems socketed on more than the allowed number of distinct active skills.
 * Ordinary support copies are independent. Keep the legacy check for unclassified gems.
 * Returns a Map from canonical lowercase support gem ID -> ordered distinct active skill names.
 */
export function detectDuplicateSupports(
  groups: SkillGroup[],
  opts?: { ascendancy?: string }
): Map<string, string[]> {
  const maxAllowed = isGemlingLegionnaire(opts?.ascendancy) ? 2 : 1
  const usage = new Map<string, string[]>()

  for (const group of groups) {
    if (group.enabled === false) continue
    const activeName = group.active.name.trim() || group.active.id.trim()
    if (!activeName) continue

    const seenInGroup = new Set<string>()
    for (const support of group.supports) {
      if (support.reusableSupport) continue
      const canonicalId = support.id.trim().toLowerCase()
      if (!canonicalId || seenInGroup.has(canonicalId)) continue
      seenInGroup.add(canonicalId)

      let list = usage.get(canonicalId)
      if (!list) {
        list = []
        usage.set(canonicalId, list)
      }
      if (!list.includes(activeName)) {
        list.push(activeName)
      }
    }
  }

  const duplicates = new Map<string, string[]>()
  for (const [id, skills] of usage.entries()) {
    if (skills.length > maxAllowed) {
      duplicates.set(id, skills)
    }
  }
  return duplicates
}

/* ------------------------------------------------------------------ */
/* Gem & Skill Resolution                                              */
/* ------------------------------------------------------------------ */

function inferSupportTier(
  uncutTier: number | undefined,
  name: string,
  id: string
): 1 | 2 | 3 | undefined {
  if (uncutTier === 1 || uncutTier === 2 || uncutTier === 3) return uncutTier
  if (/\bIII$/i.test(name) || /Three$/i.test(id)) return 3
  if (/\bII$/i.test(name) || /Two$/i.test(id)) return 2
  if (/\bI$/i.test(name) || /One$/i.test(id)) return 1
  return undefined
}

function resolveGemEntry(
  rawEntry: string | Poe2PlannerSkillGemEntryRaw,
  isSupportSlot: boolean,
  lookup: GameDataLookup
): GemRef | undefined {
  const entryObj = typeof rawEntry === 'string' ? undefined : rawEntry
  const rawId =
    typeof rawEntry === 'string'
      ? rawEntry.trim()
      : nonEmpty(rawEntry.id) ?? nonEmpty(rawEntry.name) ?? ''
  if (!rawId) return undefined

  const resolved = lookup.gemById(rawId)
  const acq =
    lookup.gemAcquisition(resolved.id) ??
    lookup.gemAcquisition(rawId) ??
    lookup.gemAcquisition(resolved.name)

  const id = resolved.id || rawId
  const name = (entryObj ? nonEmpty(entryObj.name) : undefined) ?? resolved.name
  const kind: GemKind = isSupportSlot ? 'support' : resolved.kind

  const gem: GemRef = {
    id,
    name,
    kind,
    attribute: resolved.attribute
  }

  const level = entryObj ? finiteNum(entryObj.level) : undefined
  if (level !== undefined) gem.level = level

  const quality = entryObj ? finiteNum(entryObj.quality) : undefined
  if (quality !== undefined) gem.quality = quality

  if (entryObj?.corrupted === true) gem.corrupted = true

  const spiritCost =
    (entryObj ? finiteNum(entryObj.spiritCost ?? entryObj.spirit_cost ?? entryObj.spirit) : undefined) ??
    resolved.spiritCost
  if (spiritCost !== undefined) gem.spiritCost = spiritCost

  const uncutTier = resolved.uncutTier ?? acq?.tier
  if (uncutTier !== undefined) gem.uncutTier = uncutTier

  if (kind === 'support') {
    if (resolved.reusableSupport) gem.reusableSupport = true
    const tier = inferSupportTier(uncutTier, name, id)
    if (tier !== undefined) gem.tier = tier
  }

  const requiredLevel = resolved.requiredLevel ?? acq?.requiredLevel
  if (requiredLevel !== undefined) gem.requiredLevel = requiredLevel

  if (resolved.icon) gem.icon = resolved.icon
  if (resolved.tags.length > 0) gem.tags = resolved.tags

  const description = (entryObj ? nonEmpty(entryObj.description) : undefined) ?? resolved.description
  if (description) gem.description = description

  return gem
}

function resolveWeaponSet(
  rawGroup: Poe2PlannerSkillGroupRaw,
  firstGemObj: Poe2PlannerSkillGemEntryRaw | undefined
): 1 | 2 | 'both' {
  const direct = rawGroup.weaponSet ?? firstGemObj?.weaponSet
  if (direct === 1 || String(direct) === '1') return 1
  if (direct === 2 || String(direct) === '2') return 2
  if (direct === 'both') return 'both'

  const sets = rawGroup.weaponSets ?? (firstGemObj?.weaponSets as unknown)
  if (Array.isArray(sets) && sets.length > 0) {
    if (sets.every((v) => typeof v === 'boolean')) {
      const b1 = Boolean(sets[0])
      const b2 = Boolean(sets[1])
      if (b1 && !b2) return 1
      if (!b1 && b2) return 2
      return 'both'
    }
    const nums = sets.map(finiteNum).filter((n): n is number => n !== undefined)
    const has1 = nums.includes(1)
    const has2 = nums.includes(2)
    if (has1 && !has2) return 1
    if (!has1 && has2) return 2
    return 'both'
  }

  const ws1 = rawGroup.weaponSet1
  const ws2 = rawGroup.weaponSet2
  if (typeof ws1 === 'boolean' || typeof ws2 === 'boolean') {
    if (ws1 === true && ws2 !== true) return 1
    if (ws2 === true && ws1 !== true) return 2
  }

  return 'both'
}

function computeStepSpirit(groups: SkillGroup[]): number {
  let both = 0
  let set1 = 0
  let set2 = 0

  for (const group of groups) {
    if (group.enabled === false) continue
    let groupSpirit = group.active.spiritCost ?? 0
    for (const sup of group.supports) {
      if (sup.spiritCost !== undefined && sup.spiritCost > 0) {
        groupSpirit += sup.spiritCost
      }
    }
    if (groupSpirit <= 0) continue

    if (group.weaponSet === 1) set1 += groupSpirit
    else if (group.weaponSet === 2) set2 += groupSpirit
    else both += groupSpirit
  }

  return both + Math.max(set1, set2)
}

function resolveSkillSteps(
  variant: Poe2PlannerVariant | undefined,
  lookup: GameDataLookup
): SkillStep[] {
  const rawSkills = variant?.skills
  let rawSteps: Poe2PlannerSkillStepRaw[] = []

  if (Array.isArray(rawSkills)) {
    const objects = rawSkills.filter(isObj)
    if (objects.some((o) => Array.isArray(o.skills))) {
      rawSteps = objects as Poe2PlannerSkillStepRaw[]
    } else if (objects.length > 0) {
      rawSteps = [{ name: 'Skills', skills: objects as Poe2PlannerSkillGroupRaw[] }]
    }
  } else if (isObj(rawSkills) && Array.isArray(rawSkills.steps)) {
    rawSteps = rawSkills.steps.filter(isObj) as Poe2PlannerSkillStepRaw[]
  }

  let previousMax: number | undefined
  return rawSteps.map((rawStep, stepIndex) => {
    const name = nonEmpty(rawStep.name) ?? `Step ${stepIndex + 1}`
    const explicitMin = finiteNum(rawStep.minLevel)
    const explicitMax = finiteNum(rawStep.maxLevel)
    const { minLevel, maxLevel } = parseStepLevelRange(name, explicitMin, explicitMax)

    const rawGroups = Array.isArray(rawStep.skills) ? rawStep.skills : []
    const groups: SkillGroup[] = []

    rawGroups.forEach((rawGroup, groupIndex) => {
      if (!isObj(rawGroup)) return
      const rawGems = Array.isArray(rawGroup.gems) ? rawGroup.gems : []
      if (rawGems.length === 0) return

      const active = resolveGemEntry(rawGems[0], false, lookup)
      if (!active) return

      const supports: GemRef[] = []
      for (let i = 1; i < rawGems.length; i++) {
        const sup = resolveGemEntry(rawGems[i], true, lookup)
        if (sup) supports.push(sup)
      }

      const firstGemObj = typeof rawGems[0] === 'string' ? undefined : rawGems[0]
      const weaponSet = resolveWeaponSet(rawGroup, firstGemObj)
      const explicitSockets = finiteNum(rawGroup.sockets) ?? (firstGemObj ? finiteNum(firstGemObj.sockets) : undefined)
      const sockets = explicitSockets ?? Math.max(2, supports.length)
      const enabled = rawGroup.enabled !== false && firstGemObj?.enabled !== false

      const group: SkillGroup = {
        id: `${stepIndex}:${groupIndex}:${active.id}`,
        active,
        supports,
        weaponSet,
        sockets,
        enabled
      }
      const note = nonEmpty(rawGroup.note)
      if (note) group.note = note

      groups.push(group)
    })

    const step: SkillStep = {
      index: stepIndex,
      name,
      groups,
      totalSpirit: computeStepSpirit(groups)
    }
    // A broad label like "Act 1" after "Level 6 to 13" means the rest of that act.
    if (minLevel !== undefined) {
      step.minLevel = explicitMin === undefined && previousMax !== undefined && /^act\s*\d+$/i.test(name)
        ? Math.max(minLevel, previousMax + 1)
        : minLevel
    }
    previousMax = maxLevel
    if (maxLevel !== undefined) step.maxLevel = maxLevel
    return step
  })
}

/* ------------------------------------------------------------------ */
/* Rotations                                                           */
/* ------------------------------------------------------------------ */

function resolveRotations(
  variant: Poe2PlannerVariant | undefined,
  lookup: GameDataLookup
): SkillRotationGroup[] {
  const rawRotations = variant?.skillRotations
  if (!Array.isArray(rawRotations)) return []

  const out: SkillRotationGroup[] = []
  rawRotations.forEach((raw, idx) => {
    if (!isObj(raw)) return
    const title = nonEmpty(raw.title) ?? nonEmpty(raw.name) ?? `Rotation ${idx + 1}`
    const description = nonEmpty(raw.description)
    const steps: SkillRotation[] = []

    const rawSteps = Array.isArray(raw.steps)
      ? raw.steps
      : Array.isArray(raw.skills)
        ? raw.skills
        : []

    for (const entry of rawSteps) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim()
        if (!trimmed) continue
        if (trimmed.includes('/')) {
          const gem = lookup.gemById(trimmed)
          steps.push({ skillId: gem.id, skillName: gem.name })
        } else {
          const byName = lookup.gemByName(trimmed)
          const step: SkillRotation = { skillName: byName?.name ?? trimmed }
          if (byName) step.skillId = byName.id
          steps.push(step)
        }
      } else if (isObj(entry)) {
        const rawEntry = entry as Obj
        const skillId = nonEmpty(rawEntry.skillId)
        const rawSkill = nonEmpty(rawEntry.skill) ?? nonEmpty(rawEntry.name)
        let skillName = ''
        let resolvedId = skillId

        if (skillId) {
          const gem = lookup.gemById(skillId)
          resolvedId = gem.id
          skillName = rawSkill ?? gem.name
        } else if (rawSkill) {
          if (rawSkill.includes('/')) {
            const gem = lookup.gemById(rawSkill)
            resolvedId = gem.id
            skillName = gem.name
          } else {
            const byName = lookup.gemByName(rawSkill)
            if (byName) resolvedId = byName.id
            skillName = byName?.name ?? rawSkill
          }
        }

        if (!skillName) continue
        const step: SkillRotation = { skillName }
        if (resolvedId) step.skillId = resolvedId
        const note = nonEmpty(entry.note)
        if (note) step.note = note
        steps.push(step)
      }
    }

    if (steps.length > 0 || description) {
      const group: SkillRotationGroup = { title, steps }
      if (description) group.description = description
      out.push(group)
    }
  })

  return out
}

/* ------------------------------------------------------------------ */
/* Equipment, Priority Stats, Anoints & Jewels                         */
/* ------------------------------------------------------------------ */

function parseRarity(raw: Poe2PlannerItem): Poe2Rarity {
  if (nonEmpty(raw.unique)) return 'unique'
  const r = raw.rarity
  if (typeof r === 'number') {
    if (r === 0) return 'normal'
    if (r === 1) return 'magic'
    if (r === 2) return 'rare'
    if (r === 3) return 'unique'
    if (r === 4) return 'gem'
    if (r === 5) return 'currency'
    if (r === 6) return 'quest'
  }
  if (typeof r === 'string') {
    const s = r.trim().toLowerCase()
    if (
      s === 'normal' ||
      s === 'magic' ||
      s === 'rare' ||
      s === 'unique' ||
      s === 'currency' ||
      s === 'gem' ||
      s === 'quest'
    ) {
      return s
    }
  }
  return 'rare'
}

function isCorruptedItem(raw: Poe2PlannerItem): boolean {
  if (raw.corrupted === true) return true
  if (Array.isArray(raw.flags)) {
    return raw.flags.some((f) => typeof f === 'string' && /corrupt/i.test(f))
  }
  if (isObj(raw.flags)) {
    return raw.flags.corrupted === true
  }
  return false
}

function looksLikeStatId(text: string): boolean {
  return !/\s/.test(text) && (text.includes('_') || text.includes('.'))
}

function resolveModList(rawList: unknown, lookup: GameDataLookup): string[] {
  if (!Array.isArray(rawList)) return []
  const out: string[] = []
  for (const entry of rawList) {
    if (typeof entry === 'string') {
      const trimmed = entry.trim()
      if (!trimmed) continue
      out.push(looksLikeStatId(trimmed) ? lookup.modLabel(trimmed) : trimmed)
    } else if (isObj(entry)) {
      const text = nonEmpty(entry.text) ?? nonEmpty(entry.label)
      if (text) {
        out.push(text)
      } else {
        const id = nonEmpty(entry.id)
        if (id) {
          const val =
            finiteNum(entry.value) ??
            finiteNum(entry.min) ??
            (Array.isArray(entry.values) ? finiteNum(entry.values[0]) : undefined)
          out.push(lookup.modLabel(id, val))
        }
      }
    }
  }
  return out
}

function resolveItemMods(
  raw: Poe2PlannerItem,
  baseImplicits: string[] | undefined,
  uniqueStats: string[] | undefined,
  lookup: GameDataLookup
): { implicits: string[]; explicits: string[]; enchants: string[] } {
  const modsObj = isObj(raw.mods) ? raw.mods : undefined
  const modsArr = Array.isArray(raw.mods) ? raw.mods : undefined

  const implicits = [
    ...resolveModList(raw.implicits, lookup),
    ...resolveModList(modsObj?.implicit ?? modsObj?.implicits, lookup)
  ]
  if (implicits.length === 0 && baseImplicits && baseImplicits.length > 0) {
    implicits.push(...baseImplicits)
  }

  const statsExplicit: string[] = []
  if (Array.isArray(raw.stats)) {
    statsExplicit.push(...resolveModList(raw.stats, lookup))
  } else if (isObj(raw.stats)) {
    for (const [statId, rawVal] of Object.entries(raw.stats)) {
      if (typeof rawVal === 'string' && rawVal.trim() !== '' && finiteNum(rawVal) === undefined) {
        statsExplicit.push(rawVal.trim())
      } else {
        const val = finiteNum(rawVal)
        if (val !== undefined) statsExplicit.push(lookup.modLabel(statId, val))
      }
    }
  }

  const explicits = [
    ...resolveModList(raw.explicits, lookup),
    ...resolveModList(raw.fractured, lookup),
    ...resolveModList(raw.desecrated, lookup),
    ...resolveModList(modsArr, lookup),
    ...resolveModList(modsObj?.explicit ?? modsObj?.explicits, lookup),
    ...resolveModList(modsObj?.fractured, lookup),
    ...resolveModList(modsObj?.desecrated, lookup),
    ...statsExplicit
  ]
  if (explicits.length === 0 && uniqueStats && uniqueStats.length > 0) {
    explicits.push(...uniqueStats)
  }

  const enchants = [
    ...resolveModList(raw.enchants, lookup),
    ...resolveModList(modsObj?.enchant ?? modsObj?.enchants, lookup)
  ]

  return { implicits, explicits, enchants }
}

function resolveRunesAndSockets(
  raw: Poe2PlannerItem,
  lookup: GameDataLookup
): {
  runes: Array<{ id: string; name: string; effect?: string; icon?: string }>
  sockets: number
} {
  const runes: Array<{ id: string; name: string; effect?: string; icon?: string }> = []
  const rawSockets = Array.isArray(raw.sockets) ? raw.sockets : []

  for (const sock of rawSockets) {
    let runeId: string | undefined
    let explicitEffect: string | undefined

    if (typeof sock === 'string') {
      runeId = nonEmpty(sock)
    } else if (isObj(sock)) {
      const rawSock = sock as Obj
      runeId = nonEmpty(rawSock.id) ?? nonEmpty(rawSock.item) ?? nonEmpty(rawSock.rune)
      explicitEffect = nonEmpty(rawSock.effect) ?? nonEmpty(rawSock.text) ?? nonEmpty(rawSock.mod)
    }

    if (!runeId) continue
    const base = lookup.itemBase(runeId)
    const entry: { id: string; name: string; effect?: string; icon?: string } = {
      id: runeId,
      name: base.name
    }
    const effect = explicitEffect ?? base.implicits?.[0]
    if (effect) entry.effect = effect
    if (base.icon) entry.icon = base.icon
    runes.push(entry)
  }

  if (runes.length === 0 && Array.isArray(raw.runes)) {
    for (const r of raw.runes) {
      const runeId = nonEmpty(r)
      if (!runeId) continue
      const base = lookup.itemBase(runeId)
      const entry: { id: string; name: string; effect?: string; icon?: string } = {
        id: runeId,
        name: base.name
      }
      const effect = base.implicits?.[0]
      if (effect) entry.effect = effect
      if (base.icon) entry.icon = base.icon
      runes.push(entry)
    }
  }

  const explicitCount = typeof raw.sockets === 'number' && Number.isFinite(raw.sockets) ? raw.sockets : finiteNum(raw.socketCount)
  const sockets = Math.max(explicitCount ?? 0, rawSockets.length, runes.length)

  return { runes, sockets }
}

function resolveAnoint(
  raw: Poe2PlannerItem,
  enchants: string[],
  lookup: GameDataLookup
): AnointRecipe | undefined {
  let target: string | number | undefined = raw.anoint
  if (target === undefined) {
    for (const ench of enchants) {
      const m = /^Allocates\s+(.+)$/i.exec(ench)
      if (m) {
        target = m[1].trim()
        break
      }
    }
  }
  if (target === undefined || target === '' || target === 0) return undefined

  if (isObj(target)) {
    const passiveId = finiteNum(target.passiveId ?? target.id) ?? 0
    const passiveName = nonEmpty(target.passiveName ?? target.name) ?? `Passive ${passiveId}`
    const emotions = Array.isArray(target.emotions)
      ? target.emotions.filter((e): e is string => typeof e === 'string' && e.trim() !== '')
      : []
    return { passiveId, passiveName, emotions }
  }

  const recipe = lookup.anointRecipe(target)
  if (recipe) return recipe

  const numId = finiteNum(target)
  const node = numId !== undefined ? lookup.passiveNode(numId) : undefined
  const passiveName =
    node?.name ??
    (typeof target === 'string' && !/^\d+$/.test(target.trim())
      ? lookup.humanizeMetadataId(target)
      : `Passive ${numId ?? target}`)

  const fallback: AnointRecipe = {
    passiveId: numId ?? 0,
    passiveName,
    emotions: []
  }
  if (node && node.stats.length > 0) fallback.stats = node.stats
  return fallback
}

function resolvePriorityList(
  entries: Array<string | Poe2PriorityStatRaw> | undefined,
  required: boolean,
  lookup: GameDataLookup
): PriorityStat[] {
  if (!Array.isArray(entries)) return []
  const out: PriorityStat[] = []

  entries.forEach((entry, idx) => {
    if (typeof entry === 'string') {
      const id = entry.trim()
      if (!id) return
      const stat: PriorityStat = {
        id,
        label: lookup.modLabel(id),
        required,
        rank: idx + 1,
        statKey: id
      }
      if (id.includes('.')) stat.tradeStatId = id
      out.push(stat)
    } else if (isObj(entry)) {
      const id = nonEmpty(entry.id) ?? `stat_${idx + 1}`
      const min = finiteNum(entry.min) ?? finiteNum(entry.value)
      const rank = finiteNum(entry.rank) ?? idx + 1
      const label = nonEmpty(entry.text) ?? lookup.modLabel(id, min)
      const stat: PriorityStat = {
        id,
        label,
        required,
        rank,
        statKey: id
      }
      if (min !== undefined) stat.min = min
      const tradeStatId = nonEmpty(entry.tradeStatId) ?? (id.includes('.') ? id : undefined)
      if (tradeStatId) stat.tradeStatId = tradeStatId
      out.push(stat)
    }
  })

  out.sort((a, b) => a.rank - b.rank)
  return out
}

function selectEquipmentVariant(variant: Poe2PlannerVariant | undefined): {
  slotMetadata?: Obj
  items: Record<string, string | number>
  priority: NonNullable<Poe2PlannerEquipmentVariantRaw['priority']>
} {
  const eq = variant?.equipment
  if (!eq) return { items: {}, priority: {} }

  if (Array.isArray(eq.variants) && eq.variants.length > 0) {
    const activeIdx = finiteNum(eq.active)
    const chosen =
      activeIdx !== undefined && activeIdx >= 0 && activeIdx < eq.variants.length
        ? eq.variants[activeIdx]
        : eq.variants[0]
    return {
      slotMetadata: isObj(chosen?.slotMetadata) ? chosen.slotMetadata : undefined,
      items: isObj(chosen?.items) ? (chosen.items as Record<string, string | number>) : {},
      priority: isObj(chosen?.priority)
        ? (chosen.priority as NonNullable<Poe2PlannerEquipmentVariantRaw['priority']>)
        : {}
    }
  }

  return {
    items: isObj(eq.items) ? eq.items : {},
    priority: isObj(eq.priority) ? eq.priority : {}
  }
}

function resolveGearAndJewels(
  variant: Poe2PlannerVariant | undefined,
  itemsMap: Record<string, Poe2PlannerItem>,
  lookup: GameDataLookup
): { gear: Poe2GearItem[]; jewels: Poe2JewelItem[] } {
  const eq = selectEquipmentVariant(variant)

  const slotItemRefs = new Map<GearSlotKey, string>()
  const extraJewelRefs: Array<{ itemId: string; nodeId?: number }> = []

  for (const [rawSlot, rawRef] of Object.entries(eq.items)) {
    if (rawRef === undefined || rawRef === null || rawRef === '') continue
    const refStr = String(rawRef)
    const canonicalSlot = normalizeSlotKey(rawSlot)
    if (canonicalSlot) {
      slotItemRefs.set(canonicalSlot, refStr)
    } else if (/^jewel\d*$/i.test(rawSlot.trim())) {
      extraJewelRefs.push({ itemId: refStr })
    }
  }

  const slotPriorities = new Map<
    GearSlotKey,
    { required?: Array<string | Poe2PriorityStatRaw>; optional?: Array<string | Poe2PriorityStatRaw> }
  >()
  for (const [rawSlot, pri] of Object.entries(eq.priority)) {
    const canonicalSlot = normalizeSlotKey(rawSlot)
    if (canonicalSlot && isObj(pri)) {
      slotPriorities.set(canonicalSlot, pri)
    }
  }

  const gear: Poe2GearItem[] = GEAR_SLOT_KEYS.map((slot) => {
    const itemId = slotItemRefs.get(slot)
    const raw = itemId !== undefined ? itemsMap[itemId] : undefined
    const rawPri = slotPriorities.get(slot)
    const priority = {
      required: resolvePriorityList(rawPri?.required, true, lookup),
      optional: resolvePriorityList(rawPri?.optional, false, lookup)
    }
    const weaponSet: 1 | 2 | undefined =
      slot === 'Weapon' || slot === 'Offhand'
        ? 1
        : slot === 'Weapon2' || slot === 'Offhand2'
          ? 2
          : undefined

    if (!raw) {
      const empty: Poe2GearItem = {
        slot,
        slotLabel: GEAR_SLOT_LABELS[slot],
        name: '',
        rarity: 'normal',
        implicits: [],
        explicits: [],
        enchants: [],
        runes: [],
        sockets: 0,
        priority
      }
      if (weaponSet !== undefined) empty.weaponSet = weaponSet
      return empty
    }

    const rarity = parseRarity(raw)
    const uniqueKey = nonEmpty(raw.unique) ?? (rarity === 'unique' ? nonEmpty(raw.name) : undefined)
    const uniqueInfo = uniqueKey ? lookup.uniqueById(uniqueKey) : undefined
    const baseInfo = nonEmpty(raw.base) ? lookup.itemBase(raw.base!) : undefined
    const baseType = baseInfo?.name ?? uniqueInfo?.base
    const name =
      rarity === 'unique'
        ? uniqueInfo?.name ?? nonEmpty(raw.name) ?? baseType ?? 'Unknown Unique'
        : nonEmpty(raw.name) ?? baseType ?? ''

    const { implicits, explicits, enchants } = resolveItemMods(
      raw,
      baseInfo?.implicits,
      uniqueInfo?.stats,
      lookup
    )
    const { runes, sockets } = resolveRunesAndSockets(raw, lookup)
    const anoint = resolveAnoint(raw, enchants, lookup)

    const item: Poe2GearItem = {
      slot,
      slotLabel: GEAR_SLOT_LABELS[slot],
      itemId,
      name,
      rarity,
      implicits,
      explicits,
      enchants,
      runes,
      sockets,
      priority
    }

    if (baseType) item.baseType = baseType
    const ilvl = finiteNum(raw.ilvl)
    if (ilvl !== undefined) item.ilvl = ilvl
    const quality = finiteNum(raw.quality)
    if (quality !== undefined) item.quality = quality
    if (isCorruptedItem(raw)) item.corrupted = true
    const icon = lookup.iconUrl(nonEmpty(raw.icon)) ?? uniqueInfo?.icon ?? baseInfo?.icon
    if (icon) item.icon = icon
    if (anoint) item.anoint = anoint
    if (weaponSet !== undefined) item.weaponSet = weaponSet
    const flavor = nonEmpty(raw.flavor ?? raw.flavour) ?? uniqueInfo?.flavour
    if (flavor) item.flavor = flavor
    const meta = eq.slotMetadata?.[slot]
    const notes = nonEmpty(raw.notes ?? raw.note) ?? (isObj(meta) ? noteText(meta.notes) : undefined)
    if (notes) item.notes = notes

    return item
  })

  // Collect jewels from passive tree sockets + any equipment jewel keys
  const passiveVariant = selectPassiveVariant(variant)
  const jewelRefs: Array<{ itemId: string; nodeId?: number }> = []
  if (passiveVariant && isObj(passiveVariant.jewels)) {
    for (const [nodeKey, itemRef] of Object.entries(passiveVariant.jewels)) {
      if (itemRef === undefined || itemRef === null || itemRef === '') continue
      const nodeId = finiteNum(nodeKey)
      jewelRefs.push({ itemId: String(itemRef), nodeId })
    }
  }
  jewelRefs.push(...extraJewelRefs)

  const jewels: Poe2JewelItem[] = []
  for (const ref of jewelRefs) {
    const raw = itemsMap[ref.itemId]
    if (!raw) continue

    const rarity = parseRarity(raw)
    const uniqueKey = nonEmpty(raw.unique) ?? (rarity === 'unique' ? nonEmpty(raw.name) : undefined)
    const uniqueInfo = uniqueKey ? lookup.uniqueById(uniqueKey) : undefined
    const baseInfo = nonEmpty(raw.base) ? lookup.itemBase(raw.base!) : undefined
    const baseType = baseInfo?.name ?? uniqueInfo?.base
    const name =
      rarity === 'unique'
        ? uniqueInfo?.name ?? nonEmpty(raw.name) ?? baseType ?? 'Unknown Jewel'
        : nonEmpty(raw.name) ?? baseType ?? 'Jewel'

    const { implicits, explicits, enchants } = resolveItemMods(
      raw,
      baseInfo?.implicits,
      uniqueInfo?.stats,
      lookup
    )
    const { runes, sockets } = resolveRunesAndSockets(raw, lookup)

    const jewel: Poe2JewelItem = {
      slot: 'Jewel',
      slotLabel: ref.nodeId !== undefined ? `Jewel (Node ${ref.nodeId})` : 'Jewel',
      itemId: ref.itemId,
      name,
      rarity,
      implicits,
      explicits,
      enchants,
      runes,
      sockets,
      priority: { required: [], optional: [] }
    }

    if (ref.nodeId !== undefined) jewel.nodeId = ref.nodeId
    if (baseType) jewel.baseType = baseType
    const ilvl = finiteNum(raw.ilvl)
    if (ilvl !== undefined) jewel.ilvl = ilvl
    const quality = finiteNum(raw.quality)
    if (quality !== undefined) jewel.quality = quality
    if (isCorruptedItem(raw)) jewel.corrupted = true
    const icon = lookup.iconUrl(nonEmpty(raw.icon)) ?? uniqueInfo?.icon ?? baseInfo?.icon
    if (icon) jewel.icon = icon
    const flavor = nonEmpty(raw.flavor ?? raw.flavour) ?? uniqueInfo?.flavour
    if (flavor) jewel.flavor = flavor
    const notes = nonEmpty(raw.notes ?? raw.note)
    if (notes) jewel.notes = notes

    jewels.push(jewel)
  }

  return { gear, jewels }
}

function extractSpiritFromGear(gear: Poe2GearItem[]): number {
  const spiritRe = /(?:^|\s|\+)(\d+)\s+to\s+(?:Maximum\s+)?Spirit\b/i
  let shared = 0
  let set1 = 0
  let set2 = 0

  for (const item of gear) {
    if (!item.name && !item.baseType) continue
    let itemSpirit = 0
    const lines = [
      ...item.implicits,
      ...item.explicits,
      ...item.enchants,
      ...item.runes.map((r) => r.effect).filter((e): e is string => Boolean(e))
    ]
    for (const line of lines) {
      const m = spiritRe.exec(line)
      if (m) itemSpirit += Number(m[1])
    }
    if (itemSpirit <= 0) continue

    if (item.weaponSet === 1) set1 += itemSpirit
    else if (item.weaponSet === 2) set2 += itemSpirit
    else shared += itemSpirit
  }

  return shared + Math.max(set1, set2)
}

/* ------------------------------------------------------------------ */
/* Quest Rewards (PoE 2 questMods mapping)                             */
/* ------------------------------------------------------------------ */

function mapQuestRewardToken(rawId: string, rawChoice: string, lookup: GameDataLookup): QuestRewardEntry {
  const combined = `${rawId} ${rawChoice}`
  const lower = combined.toLowerCase()

  // 1. Act 2 Valley of the Titans — Ancient Medallion
  if (/medallion/i.test(combined)) {
    let choice = 'Ancient Medallion'
    let reward = 'Permanent Medallion Buff'
    if (/charm/i.test(lower)) {
      choice = 'Charm Charges'
      reward = '30% increased Charm Charges gained'
    } else if (/mana/i.test(lower)) {
      choice = 'Mana Recovery'
      reward = '30% increased Mana Recovery from Flasks'
    } else if (/life/i.test(lower)) {
      choice = 'Life Recovery'
      reward = '15% increased Life Recovery from Flasks'
    } else if (rawChoice) {
      choice = lookup.humanizeMetadataId(rawChoice)
      reward = choice
    }
    return {
      id: rawId,
      act: 'Act 2',
      quest: 'Valley of the Titans (Ancient Medallion)',
      choice,
      reward
    }
  }

  // 2. Act 3 / Cruel — Servi's Venom Draught
  if (/snakeladypotion|venom[_ ]?draught/i.test(combined)) {
    let act = 'Act 3'
    let choice = 'Venom Draught'
    let reward = 'Permanent Venom Draught Buff'
    if (/stun/i.test(lower)) {
      choice = 'Stun Threshold'
      reward = '25% increased Stun Threshold'
    } else if (/ailment/i.test(lower)) {
      choice = 'Elemental Ailment Threshold'
      reward = '30% increased Elemental Ailment Threshold'
    } else if (/mana/i.test(lower)) {
      choice = 'Mana Regeneration'
      reward = '25% increased Mana Regeneration Rate'
    } else if (/chaos/i.test(lower)) {
      act = 'Act 3 (Cruel)'
      choice = 'Chaos Resistance'
      reward = '+10% to Chaos Resistance'
    } else if (/attr/i.test(lower)) {
      act = 'Act 3 (Cruel)'
      choice = 'All Attributes'
      reward = '+5 to All Attributes'
    } else if (/slow/i.test(lower)) {
      act = 'Act 3 (Cruel)'
      choice = 'Reduced Slow Potency'
      reward = '15% reduced Slowing Potency of Debuffs on You'
    } else if (rawChoice) {
      choice = lookup.humanizeMetadataId(rawChoice)
      reward = choice
    }
    return {
      id: rawId,
      act,
      quest: 'The Slithering Dead (Venom Draught)',
      choice,
      reward
    }
  }

  // 3. Act 4 — Goddess of Justice (Justice Scale)
  if (/justicescale|justice[_ ]?scale/i.test(combined)) {
    let choice = rawChoice ? lookup.humanizeMetadataId(rawChoice) : 'Justice Scale'
    let reward = choice
    if (/life/i.test(lower)) {
      choice = 'Life Flask Recovery'
      reward = '25% increased Life Recovery from Flasks'
    } else if (/mana/i.test(lower)) {
      choice = 'Mana Flask Recovery'
      reward = '25% increased Mana Recovery from Flasks'
    }
    return {
      id: rawId,
      act: 'Act 4',
      quest: 'Goddess of Justice (Justice Scale)',
      choice,
      reward
    }
  }

  // 4. Act 4 — Tribal Totem
  if (/act4totem|totem/i.test(combined)) {
    let choice = rawChoice ? lookup.humanizeMetadataId(rawChoice) : 'Act 4 Totem'
    let reward = choice
    if (/spirit/i.test(lower)) {
      choice = 'Spirit'
      reward = '+30 to Maximum Spirit'
    } else if (/life/i.test(lower)) {
      choice = 'Maximum Life'
      reward = '+20 to Maximum Life'
    } else if (/mana/i.test(lower)) {
      choice = 'Maximum Mana'
      reward = '+20 to Maximum Mana'
    } else if (/fire/i.test(lower)) {
      choice = 'Fire Resistance'
      reward = '+10% to Fire Resistance'
    } else if (/cold/i.test(lower)) {
      choice = 'Cold Resistance'
      reward = '+10% to Cold Resistance'
    } else if (/lightning/i.test(lower)) {
      choice = 'Lightning Resistance'
      reward = '+10% to Lightning Resistance'
    } else if (/chaos/i.test(lower)) {
      choice = 'Chaos Resistance'
      reward = '+10% to Chaos Resistance'
    }
    return {
      id: rawId,
      act: 'Act 4',
      quest: 'Act 4 Totem',
      choice,
      reward
    }
  }

  // 5. Act 4 — Halls of the Dead Tattoos (1, 2, 3)
  const tattooMatch = /tattoo\s*([123])/i.exec(combined)
  if (tattooMatch) {
    const num = tattooMatch[1]
    const stripped = rawId.replace(/^QuestFlagRewardPassiveTattoo[123]_?/i, '')
    const suffix = `${stripped} ${rawChoice}`.trim()
    const suffixLower = suffix.toLowerCase()
    let choice = suffix ? lookup.humanizeMetadataId(suffix) : `Tattoo ${num}`
    let reward = choice
    if (/lightning/i.test(suffixLower)) {
      choice = 'Lightning Resistance'
      reward = '+5% to Lightning Resistance'
    } else if (/cold/i.test(suffixLower)) {
      choice = 'Cold Resistance'
      reward = '+5% to Cold Resistance'
    } else if (/fire/i.test(suffixLower)) {
      choice = 'Fire Resistance'
      reward = '+5% to Fire Resistance'
    } else if (/chaos/i.test(suffixLower)) {
      choice = 'Chaos Resistance'
      reward = '+5% to Chaos Resistance'
    } else if (/(?:^|[^a-z])dex(?:terity)?(?:$|[^a-z])/i.test(suffixLower)) {
      choice = 'Dexterity'
      reward = '+5 to Dexterity'
    } else if (/(?:^|[^a-z])int(?:elligence)?(?:$|[^a-z])/i.test(suffixLower)) {
      choice = 'Intelligence'
      reward = '+5 to Intelligence'
    } else if (/(?:^|[^a-z])str(?:ength)?(?:$|[^a-z])/i.test(suffixLower)) {
      choice = 'Strength'
      reward = '+5 to Strength'
    }
    return {
      id: rawId,
      act: 'Act 4',
      quest: `Halls of the Dead (Tattoo ${num})`,
      choice,
      reward
    }
  }

  // 6. Permanent Boss Campaign Rewards
  if (/king[_ ]?in[_ ]?the[_ ]?mists|kinginthemists/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 1',
      quest: 'The King in the Mists',
      choice: 'Gembloom Skull',
      reward: '+30 to Maximum Spirit'
    }
  }
  if (/candlemass/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 1',
      quest: 'Candlemass, the Living Rite',
      choice: 'Essence of the First Ones',
      reward: '+20 to Maximum Life'
    }
  }
  if (/beira/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 1',
      quest: 'Beira of the Rotten Pack',
      choice: 'Head of the Winter Wolf',
      reward: '+10% to Cold Resistance'
    }
  }
  if (/kabala/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 2',
      quest: 'Kabala, Constrictor Queen',
      choice: 'Book of Specialisation',
      reward: '+2 Weapon Set Passive Skill Points'
    }
  }
  if (/garukhan/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 2',
      quest: 'Sisters of Garukhan',
      choice: 'Shrine of Garukhan',
      reward: '+10% to Lightning Resistance'
    }
  }
  if (/silverfist/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 3',
      quest: 'Mighty Silverfist',
      choice: 'Book of Specialisation',
      reward: '+2 Weapon Set Passive Skill Points'
    }
  }
  if (/ignagduk/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 3',
      quest: 'Ignagduk, the Bog Witch',
      choice: 'Gembloom Skull',
      reward: '+30 to Maximum Spirit'
    }
  }
  if (/blackjaw/i.test(combined)) {
    return {
      id: rawId,
      act: 'Act 3',
      quest: 'Blackjaw, the Remnant',
      choice: 'Flame Core',
      reward: '+10% to Fire Resistance'
    }
  }

  // Generic humanized fallback for future patch quest flags (Review Focus #4)
  const actMatch = /\bact\s*([1-6])\b/i.exec(combined)
  const act = actMatch ? `Act ${actMatch[1]}` : 'Campaign'
  const strippedId = rawId.replace(/^QuestFlagRewardPassive/i, '')
  const quest = lookup.humanizeMetadataId(strippedId || rawId) || 'Quest Reward'
  const choice = rawChoice ? lookup.humanizeMetadataId(rawChoice) : quest
  return {
    id: rawId,
    act,
    quest,
    choice,
    reward: choice
  }
}

function resolveQuestRewards(
  questMods: unknown,
  lookup: GameDataLookup
): QuestRewardEntry[] {
  if (!questMods) return []
  const out: QuestRewardEntry[] = []

  if (Array.isArray(questMods)) {
    questMods.forEach((entry, idx) => {
      if (typeof entry === 'string' && entry.trim()) {
        out.push(mapQuestRewardToken(entry.trim(), '', lookup))
      } else if (isObj(entry)) {
        const id = nonEmpty(entry.id) ?? nonEmpty(entry.flag) ?? `quest_${idx + 1}`
        const explicitQuest = nonEmpty(entry.quest)
        const explicitReward = nonEmpty(entry.reward)
        if (explicitQuest && explicitReward) {
          out.push({
            id,
            act: nonEmpty(entry.act) ?? 'Campaign',
            quest: explicitQuest,
            choice: nonEmpty(entry.choice) ?? explicitReward,
            reward: explicitReward
          })
        } else {
          const choiceStr = nonEmpty(entry.choice) ?? nonEmpty(entry.value) ?? ''
          out.push(mapQuestRewardToken(id, choiceStr, lookup))
        }
      }
    })
    return out
  }

  if (isObj(questMods)) {
    for (const [key, val] of Object.entries(questMods)) {
      if (val === false || val === 0 || val === null || val === undefined || val === '') continue
      const choiceStr = typeof val === 'string' ? val.trim() : ''
      out.push(mapQuestRewardToken(key, choiceStr, lookup))
    }
  }

  return out
}

/* ------------------------------------------------------------------ */
/* Shopping List                                                       */
/* ------------------------------------------------------------------ */

function buildShoppingList(
  skillSteps: SkillStep[],
  gear: Poe2GearItem[],
  jewels: Poe2JewelItem[]
): ShoppingList {
  const skillGemsMap = new Map<string, ShoppingList['uncutSkillGems'][number]>()
  const spiritGemsMap = new Map<string, ShoppingList['uncutSpiritGems'][number]>()
  const supportGemsMap = new Map<string, ShoppingList['uncutSupportGems'][number]>()

  for (const step of skillSteps) {
    for (const group of step.groups) {
      if (group.enabled === false) continue
      const active = group.active
      const activeKey = active.id.toLowerCase()
      const uncutLevel = active.uncutTier ?? active.level ?? 1

      if (active.kind === 'spirit' || active.kind === 'meta') {
        if (!spiritGemsMap.has(activeKey)) {
          const item: ShoppingList['uncutSpiritGems'][number] = {
            gemId: active.id,
            name: active.name,
            uncutLevel,
            attribute: active.attribute,
            usedInStep: step.name
          }
          if (active.spiritCost !== undefined) item.spiritCost = active.spiritCost
          if (active.icon) item.icon = active.icon
          spiritGemsMap.set(activeKey, item)
        }
      } else {
        if (!skillGemsMap.has(activeKey)) {
          const item: ShoppingList['uncutSkillGems'][number] = {
            gemId: active.id,
            name: active.name,
            uncutLevel,
            attribute: active.attribute,
            usedInStep: step.name
          }
          if (active.icon) item.icon = active.icon
          skillGemsMap.set(activeKey, item)
        }
      }

      for (const sup of group.supports) {
        const supKey = sup.id.toLowerCase()
        const existing = supportGemsMap.get(supKey)
        if (!existing) {
          const item: ShoppingList['uncutSupportGems'][number] = {
            gemId: sup.id,
            name: sup.name,
            tier: sup.tier ?? 1,
            attribute: sup.attribute,
            forSkills: [active.name]
          }
          if (sup.icon) item.icon = sup.icon
          supportGemsMap.set(supKey, item)
        } else if (!existing.forSkills.includes(active.name)) {
          existing.forSkills.push(active.name)
        }
      }
    }
  }

  const uncutSkillGems = Array.from(skillGemsMap.values()).sort(
    (a, b) => a.uncutLevel - b.uncutLevel || a.name.localeCompare(b.name)
  )
  const uncutSpiritGems = Array.from(spiritGemsMap.values()).sort(
    (a, b) => a.uncutLevel - b.uncutLevel || a.name.localeCompare(b.name)
  )
  const uncutSupportGems = Array.from(supportGemsMap.values()).sort(
    (a, b) => a.tier - b.tier || a.name.localeCompare(b.name)
  )

  const uniques: ShoppingList['uniques'] = []
  const runesMap = new Map<string, ShoppingList['runes'][number]>()
  const emotionsMap = new Map<string, ShoppingList['emotions'][number]>()
  const rareBases: ShoppingList['rareBases'] = []

  for (const item of gear) {
    if (item.rarity === 'unique' && item.name) {
      const entry: ShoppingList['uniques'][number] = {
        slot: item.slot,
        name: item.name
      }
      if (item.baseType) entry.baseType = item.baseType
      if (item.icon) entry.icon = item.icon
      uniques.push(entry)
    } else if (item.rarity === 'rare' && (item.baseType || item.name)) {
      rareBases.push({
        slot: item.slot,
        baseType: item.baseType ?? item.name,
        priorityPreview: [...item.priority.required, ...item.priority.optional]
          .slice(0, 3)
          .map((p) => p.label)
      })
    }

    for (const rune of item.runes) {
      const key = rune.id.toLowerCase()
      const existing = runesMap.get(key)
      if (!existing) {
        const entry: ShoppingList['runes'][number] = {
          id: rune.id,
          name: rune.name,
          count: 1,
          slots: [item.slot]
        }
        if (rune.icon) entry.icon = rune.icon
        runesMap.set(key, entry)
      } else {
        existing.count++
        if (!existing.slots.includes(item.slot)) existing.slots.push(item.slot)
      }
    }

    if (item.anoint && item.anoint.emotions.length > 0) {
      for (const emotionName of item.anoint.emotions) {
        const key = emotionName.toLowerCase()
        const existing = emotionsMap.get(key)
        if (!existing) {
          emotionsMap.set(key, {
            name: emotionName,
            count: 1,
            forAnoint: item.anoint.passiveName
          })
        } else {
          existing.count++
        }
      }
    }
  }

  for (const jewel of jewels) {
    if (jewel.rarity === 'unique' && jewel.name) {
      const entry: ShoppingList['uniques'][number] = {
        slot: 'Jewel',
        name: jewel.name
      }
      if (jewel.baseType) entry.baseType = jewel.baseType
      if (jewel.icon) entry.icon = jewel.icon
      uniques.push(entry)
    }
  }

  return {
    uncutSkillGems,
    uncutSpiritGems,
    uncutSupportGems,
    uniques,
    runes: Array.from(runesMap.values()),
    emotions: Array.from(emotionsMap.values()),
    rareBases
  }
}

/* ------------------------------------------------------------------ */
/* Atlas, Loot Filters & Notes                                         */
/* ------------------------------------------------------------------ */

function resolveAtlasNodes(
  variant: Poe2PlannerVariant | undefined,
  lookup: GameDataLookup
): Array<{ id: number; name: string; stats?: string[] }> {
  const atlasVariants = variant?.atlas?.variants
  if (!Array.isArray(atlasVariants) || atlasVariants.length === 0) return []
  const activeIdx = finiteNum(variant?.atlas?.active)
  const chosen =
    activeIdx !== undefined && activeIdx >= 0 && activeIdx < atlasVariants.length
      ? atlasVariants[activeIdx]
      : atlasVariants[0]
  if (!chosen) return []

  const nodeIds = new Set<number>()
  if (Array.isArray(chosen.nodes)) {
    for (const id of chosen.nodes) {
      const n = finiteNum(id)
      if (n !== undefined) nodeIds.add(n)
    }
  }
  if (Array.isArray(chosen.history)) {
    for (const step of chosen.history) {
      if (Array.isArray(step.remove)) {
        for (const id of step.remove) {
          const n = finiteNum(id)
          if (n !== undefined) nodeIds.delete(n)
        }
      }
      if (Array.isArray(step.add)) {
        for (const id of step.add) {
          const n = finiteNum(id)
          if (n !== undefined) nodeIds.add(n)
        }
      }
    }
  }

  return Array.from(nodeIds).map((id) => {
    const resolved = lookup.passiveNode(id)
    const out: { id: number; name: string; stats?: string[] } = {
      id,
      name: resolved?.name ?? `Atlas Node ${id}`
    }
    if (resolved && resolved.stats.length > 0) out.stats = resolved.stats
    return out
  })
}

function resolveLootfilterLinks(
  raw: Array<string | { name?: string; url?: string; strictness?: string }> | undefined
): Array<{ name: string; url: string }> {
  if (!Array.isArray(raw)) return []
  const out: Array<{ name: string; url: string }> = []
  for (const entry of raw) {
    if (typeof entry === 'string') {
      const url = nonEmpty(entry)
      if (!url) continue
      const name = /filterblade/i.test(url)
        ? 'FilterBlade Loot Filter'
        : /pathofexile\.com/i.test(url)
          ? 'PoE Account Loot Filter'
          : 'Loot Filter'
      out.push({ name, url })
    } else if (isObj(entry)) {
      const url = nonEmpty(entry.url)
      if (!url) continue
      const name =
        nonEmpty(entry.name) ??
        (nonEmpty(entry.strictness) ? `Loot Filter (${entry.strictness})` : 'Loot Filter')
      out.push({ name, url })
    }
  }
  return out
}

function noteText(v: unknown): string | undefined {
  if (isObj(v) && isObj(v.root) && Array.isArray(v.root.children)) {
    const read = (node: unknown, depth = 0): string => {
      if (!isObj(node) || depth > 10) return ''
      if (typeof node.text === 'string') return node.text
      return Array.isArray(node.children) ? node.children.map(c => read(c, depth + 1)).join('') : ''
    }
    return v.root.children.map(p => read(p)).join('\n').trim() || undefined
  }
  if (typeof v === 'string' && v.trim() !== '') return v.trim()
  if (Array.isArray(v)) {
    const lines = v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
    return lines.length > 0 ? lines.join('\n') : undefined
  }
  return undefined
}

function resolveNotes(
  doc: GuideDoc,
  variant: Poe2PlannerVariant | undefined
): Poe2BuildSheet['notes'] {
  const notes: Poe2BuildSheet['notes'] = {}
  const sources: Obj[] = []

  if (isObj(variant?.notes)) sources.push(variant.notes)
  if (isObj(variant?.widgetNotes)) sources.push(variant.widgetNotes)
  if (isObj(doc.profile?.data.globalNotes)) sources.push(doc.profile.data.globalNotes)
  if (isObj(doc.profile?.data.noteLists)) sources.push(doc.profile.data.noteLists)

  const pick = (...keys: string[]): string | undefined => {
    for (const src of sources) {
      for (const k of keys) {
        const text = noteText(src[k])
        if (text) return text
      }
    }
    return undefined
  }

  const pickSection = (pattern: RegExp): string | undefined => {
    if (!Array.isArray(doc.guideSections)) return undefined
    const sec = doc.guideSections.find((s) => pattern.test(`${s.id} ${s.title}`) && s.text.trim() !== '')
    return sec?.text.trim()
  }

  const summary = pick('summary', 'intro', 'overview', 'general') ?? pickSection(/\b(?:summary|overview|intro)\b/i)
  const leveling = pick('leveling', 'campaign') ?? pickSection(/\b(?:leveling|campaign)\b/i)
  const gear = pick('gear', 'equipment') ?? pickSection(/\b(?:gear|equipment)\b/i)
  const skills = pick('skills', 'gems') ?? pickSection(/\b(?:skills?|gems?)\b/i)
  const passives = pick('passives', 'tree') ?? pickSection(/\b(?:passives?|tree)\b/i)
  const endgame = pick('endgame', 'maps', 'atlas') ?? pickSection(/\b(?:endgame|maps?|atlas)\b/i)

  if (summary) notes.summary = summary
  if (leveling) notes.leveling = leveling
  if (gear) notes.gear = gear
  if (skills) notes.skills = skills
  if (passives) notes.passives = passives
  if (endgame) notes.endgame = endgame

  return notes
}

/* ------------------------------------------------------------------ */
/* Main Entry Point: buildPoe2Sheet                                    */
/* ------------------------------------------------------------------ */

export function buildPoe2Sheet(
  doc: GuideDoc,
  variantIndex: number,
  lookup: GameDataLookup
): Poe2BuildSheet {
  const profile = doc.profile
  const profiles = profile?.data.profiles ?? []
  const warnings: string[] = []

  // Build visible variant list while preserving original indices into profile.data.profiles
  const visibleVariants: Poe2BuildVariantRef[] = []
  profiles.forEach((p, idx) => {
    if (p.hidden) return
    const asc =
      typeof p.ascendancy === 'string'
        ? lookup.ascendancyLabel(p.ascendancy).ascendancy ?? p.ascendancy
        : typeof p.class === 'string'
          ? lookup.ascendancyLabel(p.class).ascendancy
          : undefined
    const ref: Poe2BuildVariantRef = { index: idx, name: p.name || `Variant ${idx + 1}` }
    const lvl = finiteNum(p.level)
    if (lvl !== undefined) ref.level = lvl
    if (asc) ref.ascendancy = asc
    visibleVariants.push(ref)
  })

  if (visibleVariants.length === 0 && profiles.length > 0) {
    profiles.forEach((p, idx) => {
      const ref: Poe2BuildVariantRef = { index: idx, name: p.name || `Variant ${idx + 1}` }
      const lvl = finiteNum(p.level)
      if (lvl !== undefined) ref.level = lvl
      visibleVariants.push(ref)
    })
  }

  let resolvedIndex = 0
  let variant: Poe2PlannerVariant | undefined
  if (profiles.length > 0) {
    if (variantIndex >= 0 && variantIndex < profiles.length) {
      resolvedIndex = variantIndex
      variant = profiles[variantIndex]
    } else if (
      doc.defaultVariant !== undefined &&
      doc.defaultVariant >= 0 &&
      doc.defaultVariant < profiles.length
    ) {
      resolvedIndex = doc.defaultVariant
      variant = profiles[doc.defaultVariant]
    } else {
      resolvedIndex = visibleVariants[0]?.index ?? 0
      variant = profiles[resolvedIndex]
    }
  } else {
    warnings.push('No planner data attached to this guide yet.')
  }

  // Class & Ascendancy resolution
  const rawAsc =
    (typeof variant?.ascendancy === 'string' ? variant.ascendancy : undefined) ??
    doc.ascendancy ??
    profile?.ascendancy
  const rawCls =
    (typeof variant?.class === 'string' ? variant.class : undefined) ??
    doc.className ??
    profile?.class

  const ascInfo = rawAsc ? lookup.ascendancyLabel(rawAsc) : undefined
  const clsInfo = rawCls ? lookup.ascendancyLabel(rawCls) : undefined

  const className =
    (clsInfo && clsInfo.className !== 'Unknown' ? clsInfo.className : undefined) ??
    (ascInfo && ascInfo.className !== 'Unknown' ? ascInfo.className : undefined) ??
    'Unknown'
  const ascendancy = ascInfo?.ascendancy ?? clsInfo?.ascendancy ?? nonEmpty(rawAsc)

  const itemsMap = profile?.data.items ?? {}
  const { gear, jewels } = resolveGearAndJewels(variant, itemsMap, lookup)
  const skillSteps = resolveSkillSteps(variant, lookup)
  const rotations = resolveRotations(variant, lookup)
  const questRewards = resolveQuestRewards(variant?.questMods, lookup)
  const atlasNodes = resolveAtlasNodes(variant, lookup)

  // Active/final step drives duplicateSupports and spiritBudget
  const activeStep = skillSteps.length > 0 ? skillSteps[skillSteps.length - 1] : undefined
  const dupMap = activeStep
    ? detectDuplicateSupports(activeStep.groups, { ascendancy })
    : new Map<string, string[]>()
  const duplicateSupports: Record<string, string[]> = Object.fromEntries(dupMap.entries())

  const supportNamesById = new Map<string, string>()
  if (activeStep) {
    for (const group of activeStep.groups) {
      if (group.enabled === false) continue
      for (const support of group.supports) {
        const canonicalId = support.id.trim().toLowerCase()
        if (canonicalId && !supportNamesById.has(canonicalId) && support.name.trim()) {
          supportNamesById.set(canonicalId, support.name.trim())
        }
      }
    }
  }

  for (const [supportId, skills] of dupMap.entries()) {
    const supportName = supportNamesById.get(supportId) ?? lookup.gemById(supportId).name
    const ruleHint = isGemlingLegionnaire(ascendancy)
      ? 'check restrictions for Gemling Legionnaire'
      : 'check restrictions on this support'
    warnings.push(
      `Duplicate support "${supportName}" used on ${skills.join(', ')} (${ruleHint}).`
    )
  }

  const totalSpiritPool = BASE_CAMPAIGN_SPIRIT + extractSpiritFromGear(gear)
  const reservedSpirit = activeStep?.totalSpirit ?? 0
  if (reservedSpirit > totalSpiritPool) {
    warnings.push(
      `Spirit reserved (${reservedSpirit}) exceeds estimated Spirit pool (${totalSpiritPool}).`
    )
  }

  // Passives summary via shared history replayer
  const passiveVariant = selectPassiveVariant(variant)
  const passiveReplay = replayPassiveHistory(passiveVariant, {
    describeNode: (id) => {
      const node = lookup.passiveNode(id)
      if (!node) return undefined
      return {
        name: node.name,
        isKeystone: node.isKeystone,
        isNotable: node.isNotable,
        isClassStart: node.isClassStart,
        isAscendancy: node.isAscendancy,
        isAscendancyStart: node.isAscendancyStart,
        ascendancyName: node.ascendancyName
      }
    }
  })

  const keystones: string[] = []
  const notables: string[] = []
  const seenKeystones = new Set<string>()
  const seenNotables = new Set<string>()
  for (const id of passiveReplay.allocatedIds) {
    const node = lookup.passiveNode(id)
    if (!node) continue
    if (node.isKeystone) {
      if (!seenKeystones.has(node.name)) {
        seenKeystones.add(node.name)
        keystones.push(node.name)
      }
    } else if (node.isNotable) {
      if (!seenNotables.has(node.name)) {
        seenNotables.add(node.name)
        notables.push(node.name)
      }
    }
  }

  const shoppingList = buildShoppingList(skillSteps, gear, jewels)
  const notes = resolveNotes(doc, variant)

  const sheet: Poe2BuildSheet = {
    key: doc.key,
    title: nonEmpty(doc.title) ?? nonEmpty(profile?.name) ?? 'Untitled Build',
    className,
    level: finiteNum(variant?.level) ?? 1,
    variantIndex: resolvedIndex,
    variantName: nonEmpty(variant?.name) ?? 'Default',
    variants: visibleVariants,
    lootfilterLinks: resolveLootfilterLinks(profile?.data.lootfilterLinks),
    skillSteps,
    duplicateSupports,
    rotations,
    gear,
    jewels,
    spiritBudget: { total: totalSpiritPool, reserved: reservedSpirit },
    passivesSummary: {
      totalPoints: passiveReplay.totalPoints,
      ascendancyPoints: passiveReplay.ascendancyPoints,
      weaponSet1Points: passiveReplay.weaponSet1Ids.length,
      weaponSet2Points: passiveReplay.weaponSet2Ids.length,
      keystones,
      notables,
      attributePicks: passiveReplay.attributeTotals,
      allocatedIds: passiveReplay.allocatedIds
    },
    atlasNodes,
    questRewards,
    shoppingList,
    notes,
    warnings
  }

  const plannerId = nonEmpty(doc.plannerId) ?? nonEmpty(profile?.id)
  if (plannerId) sheet.plannerId = plannerId
  const author = nonEmpty(doc.author) ?? nonEmpty(profile?.user?.username)
  if (author) sheet.author = author
  if (ascendancy) sheet.ascendancy = ascendancy
  const patch = nonEmpty(doc.patch) ?? nonEmpty(profile?.patch)
  if (patch) sheet.patch = patch
  const updated = nonEmpty(doc.updated) ?? nonEmpty(profile?.date?.slice(0, 10))
  if (updated) sheet.updated = updated
  const gggBuildId = nonEmpty(variant?.gggBuildId)
  if (gggBuildId) sheet.gggBuildId = gggBuildId

  return sheet
}
