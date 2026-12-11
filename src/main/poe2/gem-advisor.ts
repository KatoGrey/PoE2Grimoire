// Pure Path of Exile 2 Gem, Support Gem, and Uncut Gem advisor.
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import type {
  GemAdvice,
  GemRef,
  ParsedSkillGem,
  ParsedSupportGem,
  ParsedUncutGem,
  Poe2BuildSheet,
  SkillGroup,
  SkillStep
} from '@shared/poe2-types'
import type { GameDataLookup, ResolvedGemInfo } from '../gamedata/lookup'
import { detectDuplicateSupports, selectSkillStepForLevel } from '../build/sheet'

export interface GemAdvisorOptions {
  characterLevel?: number
  stepIndex?: number
  variantIndex?: number
  checkedGems?: Record<string, boolean>
  lookup: GameDataLookup
}

/* ------------------------------------------------------------------ */
/* Internal Helpers                                                    */
/* ------------------------------------------------------------------ */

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

function normalizeGemName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

function stripTrailingSupportWord(name: string): string {
  return normalizeGemName(name).replace(/\s+support$/i, '').trim()
}

function leafId(id: string): string {
  const trimmed = id.trim()
  const idx = trimmed.lastIndexOf('/')
  return (idx >= 0 ? trimmed.slice(idx + 1) : trimmed).toLowerCase()
}

function resolveEntryByName(name: string, lookup: GameDataLookup): ResolvedGemInfo | undefined {
  const direct = lookup.gemByName(name)
  if (direct) return direct
  const stripped = name.trim().replace(/\s+support$/i, '').trim()
  if (stripped && stripped.toLowerCase() !== name.trim().toLowerCase()) {
    return lookup.gemByName(stripped)
  }
  return undefined
}

function matchesGemRef(
  gem: GemRef,
  entryName: string,
  resolvedEntry: ResolvedGemInfo | undefined
): boolean {
  if (resolvedEntry) {
    const gemIdLower = gem.id.trim().toLowerCase()
    const resolvedIdLower = resolvedEntry.id.trim().toLowerCase()
    if (gemIdLower && resolvedIdLower && gemIdLower === resolvedIdLower) {
      return true
    }
    if (gemIdLower && resolvedIdLower && leafId(gemIdLower) === leafId(resolvedIdLower)) {
      return true
    }
  }

  const normGem = normalizeGemName(gem.name)
  const normEntry = normalizeGemName(entryName)
  if (normGem && normEntry && normGem === normEntry) return true

  const strippedGem = stripTrailingSupportWord(gem.name)
  const strippedEntry = stripTrailingSupportWord(entryName)
  return Boolean(strippedGem && strippedEntry && strippedGem === strippedEntry)
}

function resolveActiveStepIndex(sheet: Poe2BuildSheet, opts: GemAdvisorOptions): number {
  if (sheet.skillSteps.length === 0) return -1
  if (opts.stepIndex !== undefined && Number.isFinite(opts.stepIndex)) {
    return Math.max(0, Math.min(sheet.skillSteps.length - 1, Math.trunc(opts.stepIndex)))
  }
  return selectSkillStepForLevel(sheet.skillSteps, opts.characterLevel)
}

function isGemChecked(
  checkedGems: Record<string, boolean> | undefined,
  variantIndex: number,
  stepIndex: number,
  groupIndex: number,
  groupId: string,
  gemId: string
): boolean {
  if (!checkedGems) return false
  const candidates = [
    `${variantIndex}:${stepIndex}:${groupIndex}:${gemId}`,
    `${stepIndex}:${groupIndex}:${gemId}`,
    `${groupId}:${gemId}`,
    `${variantIndex}:${gemId}`,
    gemId
  ]
  for (const key of candidates) {
    if (Object.prototype.hasOwnProperty.call(checkedGems, key)) {
      return checkedGems[key] === true
    }
  }
  return false
}

function buildSupportUsageMap(groups: SkillGroup[]): Map<string, string[]> {
  const usage = new Map<string, string[]>()
  for (const group of groups) {
    if (group.enabled === false) continue
    const activeName = group.active.name.trim() || group.active.id.trim()
    if (!activeName) continue

    const seenInGroup = new Set<string>()
    for (const sup of group.supports) {
      const key = sup.id.trim().toLowerCase()
      if (!key || seenInGroup.has(key)) continue
      seenInGroup.add(key)
      let list = usage.get(key)
      if (!list) {
        list = []
        usage.set(key, list)
      }
      if (!list.includes(activeName)) {
        list.push(activeName)
      }
    }
  }
  return usage
}

function formatWeaponSetLabel(weaponSet: 1 | 2 | 'both'): string {
  if (weaponSet === 1) return 'Weapon Set I'
  if (weaponSet === 2) return 'Weapon Set II'
  return 'Both Weapon Sets'
}

function formatDuplicateWarning(
  supportName: string,
  allSkills: string[],
  otherSkills: string[],
  ascendancy: string | undefined,
  fromSupportView = false
): string {
  if (isGemlingLegionnaire(ascendancy)) {
    return `Duplicate support "${supportName}" is linked on ${allSkills.length} skills (${allSkills.join(', ')}) — Gemling Legionnaire allows at most 2 copies.`
  }
  if (fromSupportView) {
    return `Duplicate support "${supportName}" is linked on ${allSkills.join(', ')} — PoE 2 allows only 1 copy per support gem (except Gemling Legionnaire).`
  }
  return `Duplicate support "${supportName}" is also linked on ${otherSkills.join(', ')} — PoE 2 allows only 1 copy per support gem (except Gemling Legionnaire).`
}

function computeGroupSpirit(group: SkillGroup): number {
  let total = group.active.spiritCost ?? 0
  for (const sup of group.supports) {
    if (sup.spiritCost !== undefined && sup.spiritCost > 0) {
      total += sup.spiritCost
    }
  }
  return total
}

function buildRecommendedSupportsForGroup(
  step: SkillStep,
  stepIndex: number,
  group: SkillGroup,
  groupIndex: number,
  sheet: Poe2BuildSheet,
  opts: GemAdvisorOptions,
  warnings: string[]
): NonNullable<GemAdvice['recommendedSupports']> {
  const variantIndex = opts.variantIndex ?? sheet.variantIndex
  const supportUsage = buildSupportUsageMap(step.groups)
  const dupMap = detectDuplicateSupports(step.groups, { ascendancy: sheet.ascendancy })
  const warnedDupIds = new Set<string>()

  const currentSkillName = group.active.name.trim() || group.active.id.trim()

  return group.supports.map((sup, idx) => {
    const canonicalId = sup.id.trim().toLowerCase()
    const allUsers = supportUsage.get(canonicalId) ?? []
    const otherSkills = allUsers.filter((skill) => skill !== currentSkillName)
    const checked = isGemChecked(
      opts.checkedGems,
      variantIndex,
      stepIndex,
      groupIndex,
      group.id,
      sup.id
    )

    if (dupMap.has(canonicalId) && !warnedDupIds.has(canonicalId)) {
      warnedDupIds.add(canonicalId)
      warnings.push(formatDuplicateWarning(sup.name, allUsers, otherSkills, sheet.ascendancy))
    }

    const item: NonNullable<GemAdvice['recommendedSupports']>[number] = {
      id: sup.id,
      name: sup.name,
      attribute: sup.attribute,
      checked,
      socketIndex: idx + 1
    }
    if (sup.tier !== undefined) item.tier = sup.tier
    if (otherSkills.length > 0) item.alsoUsedOn = otherSkills
    if (sup.icon) item.icon = sup.icon
    return item
  })
}

function findMatchingGroupIndex(
  step: SkillStep,
  entryName: string,
  resolvedEntry: ResolvedGemInfo | undefined
): number {
  let disabledMatch = -1
  for (let i = 0; i < step.groups.length; i++) {
    const group = step.groups[i]
    if (!matchesGemRef(group.active, entryName, resolvedEntry)) continue
    if (group.enabled !== false) return i
    if (disabledMatch === -1) disabledMatch = i
  }
  return disabledMatch
}

/* ------------------------------------------------------------------ */
/* Skill Gem Advice                                                    */
/* ------------------------------------------------------------------ */

function adviseForSkillGem(
  entry: ParsedSkillGem,
  sheet: Poe2BuildSheet,
  opts: GemAdvisorOptions
): GemAdvice {
  const activeStepIndex = resolveActiveStepIndex(sheet, opts)
  if (activeStepIndex < 0) {
    return {
      kind: 'skill_gem',
      headline: `${entry.name} — Build has no skill steps`,
      inBuild: false,
      skillName: entry.name,
      warnings: []
    }
  }

  const activeStep = sheet.skillSteps[activeStepIndex]
  const resolvedEntry = resolveEntryByName(entry.name, opts.lookup)
  const groupIndex = findMatchingGroupIndex(activeStep, entry.name, resolvedEntry)

  if (groupIndex >= 0) {
    const group = activeStep.groups[groupIndex]
    const warnings: string[] = []
    if (group.enabled === false) {
      warnings.push(`${group.active.name} is disabled in ${activeStep.name}.`)
    }

    const recommendedSupports = buildRecommendedSupportsForGroup(
      activeStep,
      activeStepIndex,
      group,
      groupIndex,
      sheet,
      opts,
      warnings
    )

    const groupSpirit = computeGroupSpirit(group)
    const effectiveReserved =
      activeStep.totalSpirit > 0 ? activeStep.totalSpirit : groupSpirit || entry.spiritCost || 0
    if (sheet.spiritBudget.total > 0 && effectiveReserved > sheet.spiritBudget.total) {
      warnings.push(
        `Spirit reservation (${effectiveReserved}) exceeds build Spirit budget (${sheet.spiritBudget.total}).`
      )
    }

    const remainingCount = recommendedSupports.filter((s) => !s.checked).length
    const supportWord = recommendedSupports.length === 1 ? 'Support' : 'Supports'
    const headline =
      recommendedSupports.length > 0
        ? `${group.active.name} — ${recommendedSupports.length} Linked ${supportWord}`
        : `${group.active.name} — In Build`

    const statusPart =
      recommendedSupports.length === 0
        ? 'No linked supports required'
        : remainingCount === 0
          ? `All ${recommendedSupports.length} supports socketed`
          : `${remainingCount} of ${recommendedSupports.length} supports remaining`

    const advice: GemAdvice = {
      kind: 'skill_gem',
      headline,
      subheadline: `${statusPart} · ${formatWeaponSetLabel(group.weaponSet)} · ${activeStep.name}`,
      stepName: activeStep.name,
      inBuild: true,
      skillName: group.active.name,
      gemId: group.active.id,
      weaponSet: group.weaponSet,
      recommendedSupports,
      warnings
    }

    const spiritCost = group.active.spiritCost ?? entry.spiritCost
    if (spiritCost !== undefined) advice.spiritCost = spiritCost
    if (group.note) advice.note = group.note
    return advice
  }

  // Check later steps
  for (let i = activeStepIndex + 1; i < sheet.skillSteps.length; i++) {
    const futureStep = sheet.skillSteps[i]
    const futureIdx = findMatchingGroupIndex(futureStep, entry.name, resolvedEntry)
    if (futureIdx < 0) continue

    const futureGroup = futureStep.groups[futureIdx]
    const warnings: string[] = []
    const recommendedSupports = buildRecommendedSupportsForGroup(
      futureStep,
      i,
      futureGroup,
      futureIdx,
      sheet,
      opts,
      warnings
    )

    const advice: GemAdvice = {
      kind: 'skill_gem',
      headline: `Used later in ${futureStep.name}`,
      subheadline: `${futureGroup.active.name} is not active in ${activeStep.name} yet — keep for ${futureStep.name}`,
      stepName: futureStep.name,
      inBuild: true,
      skillName: futureGroup.active.name,
      gemId: futureGroup.active.id,
      weaponSet: futureGroup.weaponSet,
      recommendedSupports,
      warnings
    }

    const spiritCost = futureGroup.active.spiritCost ?? entry.spiritCost
    if (spiritCost !== undefined) advice.spiritCost = spiritCost
    if (futureGroup.note) advice.note = futureGroup.note
    return advice
  }

  // Check earlier steps for informative subheadline while keeping inBuild: false
  for (let i = activeStepIndex - 1; i >= 0; i--) {
    const earlierStep = sheet.skillSteps[i]
    const earlierIdx = findMatchingGroupIndex(earlierStep, entry.name, resolvedEntry)
    if (earlierIdx >= 0) {
      return {
        kind: 'skill_gem',
        headline: `${entry.name} — Replaced after ${earlierStep.name}`,
        subheadline: `No longer used in ${activeStep.name}`,
        stepName: activeStep.name,
        inBuild: false,
        skillName: entry.name,
        warnings: []
      }
    }
  }

  return {
    kind: 'skill_gem',
    headline: `${entry.name} — Not in active build`,
    subheadline: `Not listed in ${activeStep.name}`,
    stepName: activeStep.name,
    inBuild: false,
    skillName: entry.name,
    warnings: []
  }
}

/* ------------------------------------------------------------------ */
/* Uncut Gem Advice                                                    */
/* ------------------------------------------------------------------ */

function resolveRequiredSupportTier(gem: GemRef, lookup: GameDataLookup): 1 | 2 | 3 {
  if (gem.tier === 1 || gem.tier === 2 || gem.tier === 3) return gem.tier
  if (gem.uncutTier === 1 || gem.uncutTier === 2 || gem.uncutTier === 3) return gem.uncutTier
  const acq = lookup.gemAcquisition(gem.id) ?? lookup.gemAcquisition(gem.name)
  if (acq?.tier === 1 || acq?.tier === 2 || acq?.tier === 3) return acq.tier
  if (/\bIII$/i.test(gem.name) || /Three$/i.test(gem.id)) return 3
  if (/\bII$/i.test(gem.name) || /Two$/i.test(gem.id)) return 2
  if (/\bI$/i.test(gem.name) || /One$/i.test(gem.id)) return 1
  if (gem.requiredLevel === 1 || gem.requiredLevel === 2 || gem.requiredLevel === 3) {
    return gem.requiredLevel
  }
  return 1
}

// Approximate PoE 2 character level thresholds for Uncut Skill/Spirit Gem levels 1..20.
const UNCUT_GEM_CHAR_LEVEL_THRESHOLDS: readonly number[] = [
  1, 6, 10, 14, 18, 22, 26, 31, 36, 41, 46, 52, 58, 64, 68, 72, 76, 78, 84, 90
]

function charLevelToUncutGemLevel(requiredLevel: number): number {
  if (!Number.isFinite(requiredLevel) || requiredLevel <= 1) return 1
  for (let i = UNCUT_GEM_CHAR_LEVEL_THRESHOLDS.length - 1; i >= 0; i--) {
    if (requiredLevel >= UNCUT_GEM_CHAR_LEVEL_THRESHOLDS[i]) {
      return i + 1
    }
  }
  return 1
}

function resolveRequiredUncutLevel(gem: GemRef, lookup: GameDataLookup): number {
  if (gem.uncutTier !== undefined && Number.isFinite(gem.uncutTier)) return gem.uncutTier
  const acq = lookup.gemAcquisition(gem.id) ?? lookup.gemAcquisition(gem.name)
  if (acq?.tier !== undefined && Number.isFinite(acq.tier)) return acq.tier
  if (gem.requiredLevel !== undefined && Number.isFinite(gem.requiredLevel)) {
    return charLevelToUncutGemLevel(gem.requiredLevel)
  }
  if (acq?.requiredLevel !== undefined && Number.isFinite(acq.requiredLevel)) {
    return charLevelToUncutGemLevel(acq.requiredLevel)
  }
  return 1
}

function matchesUncutActiveKind(gem: GemRef, uncutKind: 'skill' | 'spirit'): boolean {
  if (uncutKind === 'skill') return gem.kind === 'active'
  return gem.kind === 'spirit' || gem.kind === 'meta'
}

interface RankedUncutCandidate {
  rec: NonNullable<GemAdvice['uncutRecommendations']>[number]
  sortBucket: number
  order: number
}

function adviseForUncutGem(
  entry: ParsedUncutGem,
  sheet: Poe2BuildSheet,
  opts: GemAdvisorOptions
): GemAdvice {
  const activeStepIndex = resolveActiveStepIndex(sheet, opts)
  const levelLabel = entry.uncutKind === 'support' ? `Tier ${entry.level}` : `Level ${entry.level}`

  if (activeStepIndex < 0) {
    return {
      kind: 'uncut_gem',
      headline: `No build ${entry.uncutKind} gems available (${levelLabel})`,
      inBuild: false,
      uncutRecommendations: [],
      warnings: []
    }
  }

  const activeStep = sheet.skillSteps[activeStepIndex]
  const variantIndex = opts.variantIndex ?? sheet.variantIndex
  const candidates: RankedUncutCandidate[] = []
  const seenKeys = new Set<string>()
  let orderCounter = 0

  // Determine the primary enabled group for this uncut gem kind in the active step.
  let primaryGroupIndex = -1
  for (let i = 0; i < activeStep.groups.length; i++) {
    const g = activeStep.groups[i]
    if (g.enabled === false) continue
    if (entry.uncutKind === 'support') {
      primaryGroupIndex = i
      break
    }
    if (matchesUncutActiveKind(g.active, entry.uncutKind)) {
      primaryGroupIndex = i
      break
    }
  }

  const allowTwoCopies = isGemlingLegionnaire(sheet.ascendancy)

  const collectFromStep = (step: SkillStep, stepIndex: number, isUpcoming: boolean): void => {
    for (let groupIndex = 0; groupIndex < step.groups.length; groupIndex++) {
      const group = step.groups[groupIndex]
      if (group.enabled === false) continue

      if (entry.uncutKind === 'support') {
        for (const sup of group.supports) {
          const reqTier = resolveRequiredSupportTier(sup, opts.lookup)
          if (reqTier > entry.level) continue

          const dedupeKey = allowTwoCopies
            ? `${sup.id.trim().toLowerCase()}::${group.active.id.trim().toLowerCase()}`
            : sup.id.trim().toLowerCase()
          if (seenKeys.has(dedupeKey)) continue
          seenKeys.add(dedupeKey)

          const checked = isGemChecked(
            opts.checkedGems,
            variantIndex,
            stepIndex,
            groupIndex,
            group.id,
            sup.id
          )
          const acq = opts.lookup.gemAcquisition(sup.id) ?? opts.lookup.gemAcquisition(sup.name)

          let priority: 'primary' | 'secondary' | 'optional'
          let sortBucket: number
          let reason: string

          if (isUpcoming) {
            priority = 'optional'
            sortBucket = checked ? 4 : 2
            reason = checked
              ? `Upcoming (${step.name}): Already checked for ${group.active.name}`
              : `Upcoming (${step.name}): Cut ${sup.name} → link to ${group.active.name}`
          } else if (checked) {
            priority = 'optional'
            sortBucket = 3
            reason = `Already socketed on ${group.active.name}`
          } else if (groupIndex === primaryGroupIndex) {
            priority = 'primary'
            sortBucket = 0
            reason = `Cut ${sup.name} → link to ${group.active.name}`
          } else {
            priority = 'secondary'
            sortBucket = 1
            reason = `Cut ${sup.name} → link to ${group.active.name}`
          }

          const rec: NonNullable<GemAdvice['uncutRecommendations']>[number] = {
            gemId: sup.id,
            name: sup.name,
            kind: 'support',
            attribute: sup.attribute,
            tier: reqTier,
            targetSkill: group.active.name,
            priority,
            checked,
            reason
          }
          const reqLvl = sup.requiredLevel ?? acq?.requiredLevel
          if (reqLvl !== undefined) rec.requiredLevel = reqLvl
          if (sup.icon) rec.icon = sup.icon

          candidates.push({ rec, sortBucket, order: orderCounter++ })
        }
      } else {
        const active = group.active
        if (!matchesUncutActiveKind(active, entry.uncutKind)) continue

        const reqCutLevel = resolveRequiredUncutLevel(active, opts.lookup)
        if (reqCutLevel > entry.level) continue

        const dedupeKey = active.id.trim().toLowerCase()
        if (seenKeys.has(dedupeKey)) continue
        seenKeys.add(dedupeKey)

        const checked = isGemChecked(
          opts.checkedGems,
          variantIndex,
          stepIndex,
          groupIndex,
          group.id,
          active.id
        )
        const acq = opts.lookup.gemAcquisition(active.id) ?? opts.lookup.gemAcquisition(active.name)

        let priority: 'primary' | 'secondary' | 'optional'
        let sortBucket: number
        let reason: string

        if (isUpcoming) {
          priority = 'optional'
          sortBucket = checked ? 4 : 2
          reason = checked
            ? `Upcoming (${step.name}): Already checked (${active.name})`
            : `Upcoming (${step.name}): Cut ${active.name}`
        } else if (checked) {
          priority = 'optional'
          sortBucket = 3
          reason = `Already checked — upgrade ${active.name} to Level ${entry.level}`
        } else if (groupIndex === primaryGroupIndex) {
          priority = 'primary'
          sortBucket = 0
          reason = `Cut ${active.name} (${step.name})`
        } else {
          priority = 'secondary'
          sortBucket = 1
          reason = `Cut ${active.name} (${step.name})`
        }

        const rec: NonNullable<GemAdvice['uncutRecommendations']>[number] = {
          gemId: active.id,
          name: active.name,
          kind: active.kind,
          attribute: active.attribute,
          priority,
          checked,
          reason
        }
        const reqLvl = active.requiredLevel ?? acq?.requiredLevel
        if (reqLvl !== undefined) rec.requiredLevel = reqLvl
        if (active.icon) rec.icon = active.icon

        candidates.push({ rec, sortBucket, order: orderCounter++ })
      }
    }
  }

  // Always scan the active step first.
  collectFromStep(activeStep, activeStepIndex, false)

  // If the active step has no unchecked eligible gems left, also check upcoming steps.
  const hasUncheckedActive = candidates.some((c) => !c.rec.checked)
  if (!hasUncheckedActive) {
    for (let i = activeStepIndex + 1; i < sheet.skillSteps.length; i++) {
      collectFromStep(sheet.skillSteps[i], i, true)
    }
  }

  candidates.sort((a, b) => a.sortBucket - b.sortBucket || a.order - b.order)
  const uncutRecommendations = candidates.map((c) => c.rec)
  const firstUnchecked = uncutRecommendations.find((r) => !r.checked)

  let headline: string
  let subheadline: string | undefined

  if (firstUnchecked) {
    headline = firstUnchecked.targetSkill
      ? `Cut ${firstUnchecked.name} → ${firstUnchecked.targetSkill}`
      : `Cut Next: ${firstUnchecked.name}`
    const uncheckedCount = uncutRecommendations.filter((r) => !r.checked).length
    subheadline = `${uncheckedCount} unchecked ${entry.uncutKind} gem${uncheckedCount === 1 ? '' : 's'} unlock at ${levelLabel} · ${activeStep.name}`
  } else if (uncutRecommendations.length > 0) {
    headline = `All ${levelLabel} ${entry.uncutKind} gems checked`
    subheadline =
      entry.uncutKind === 'support'
        ? `Save for higher-tier steps or alternate skills · ${activeStep.name}`
        : `Use to upgrade an existing gem to ${levelLabel} · ${activeStep.name}`
  } else {
    headline = `No build ${entry.uncutKind} gems unlock at ${levelLabel}`
    subheadline = `Active step: ${activeStep.name}`
  }

  const advice: GemAdvice = {
    kind: 'uncut_gem',
    headline,
    stepName: activeStep.name,
    inBuild: uncutRecommendations.length > 0,
    uncutRecommendations,
    warnings: []
  }
  if (subheadline) advice.subheadline = subheadline
  return advice
}

/* ------------------------------------------------------------------ */
/* Support Gem Advice                                                  */
/* ------------------------------------------------------------------ */

function findSupportUsageInStep(
  step: SkillStep,
  stepIndex: number,
  entryName: string,
  resolvedEntry: ResolvedGemInfo | undefined,
  variantIndex: number,
  checkedGems: Record<string, boolean> | undefined
): {
  matchedGem?: GemRef
  usedBySkills: NonNullable<GemAdvice['usedBySkills']>
} {
  let matchedGem: GemRef | undefined
  const usedBySkills: NonNullable<GemAdvice['usedBySkills']> = []

  for (let groupIndex = 0; groupIndex < step.groups.length; groupIndex++) {
    const group = step.groups[groupIndex]
    if (group.enabled === false) continue

    for (let supIndex = 0; supIndex < group.supports.length; supIndex++) {
      const sup = group.supports[supIndex]
      if (!matchesGemRef(sup, entryName, resolvedEntry)) continue

      if (!matchedGem) matchedGem = sup
      const checked = isGemChecked(
        checkedGems,
        variantIndex,
        stepIndex,
        groupIndex,
        group.id,
        sup.id
      )
      usedBySkills.push({
        skillId: group.active.id,
        skillName: group.active.name,
        weaponSet: group.weaponSet,
        checked,
        socketIndex: supIndex + 1
      })
      break
    }
  }

  return { matchedGem, usedBySkills }
}

function adviseForSupportGem(
  entry: ParsedSupportGem,
  sheet: Poe2BuildSheet,
  opts: GemAdvisorOptions
): GemAdvice {
  const activeStepIndex = resolveActiveStepIndex(sheet, opts)
  if (activeStepIndex < 0) {
    return {
      kind: 'support_gem',
      headline: `${entry.name} — Build has no skill steps`,
      inBuild: false,
      usedBySkills: [],
      warnings: []
    }
  }

  const activeStep = sheet.skillSteps[activeStepIndex]
  const variantIndex = opts.variantIndex ?? sheet.variantIndex
  const resolvedEntry = resolveEntryByName(entry.name, opts.lookup)

  const activeMatch = findSupportUsageInStep(
    activeStep,
    activeStepIndex,
    entry.name,
    resolvedEntry,
    variantIndex,
    opts.checkedGems
  )

  if (activeMatch.usedBySkills.length > 0) {
    const warnings: string[] = []
    const maxAllowed = isGemlingLegionnaire(sheet.ascendancy) ? 2 : 1
    const matchedName = activeMatch.matchedGem?.name ?? entry.name

    if (activeMatch.usedBySkills.length > maxAllowed) {
      const skillNames = activeMatch.usedBySkills.map((u) => u.skillName)
      warnings.push(
        formatDuplicateWarning(matchedName, skillNames, skillNames.slice(1), sheet.ascendancy, true)
      )
    }

    const headline =
      activeMatch.usedBySkills.length === 1
        ? `${matchedName} → Link to ${activeMatch.usedBySkills[0].skillName} (Socket ${activeMatch.usedBySkills[0].socketIndex})`
        : `${matchedName} → Used on ${activeMatch.usedBySkills.map((u) => u.skillName).join(', ')}`

    const checkedCount = activeMatch.usedBySkills.filter((u) => u.checked).length
    const subheadline =
      checkedCount === activeMatch.usedBySkills.length
        ? `Already socketed · ${activeStep.name}`
        : `Needed in ${activeStep.name}`

    const advice: GemAdvice = {
      kind: 'support_gem',
      headline,
      subheadline,
      stepName: activeStep.name,
      inBuild: true,
      usedBySkills: activeMatch.usedBySkills,
      warnings
    }
    if (activeMatch.matchedGem) advice.gemId = activeMatch.matchedGem.id
    return advice
  }

  // Check later steps
  for (let i = activeStepIndex + 1; i < sheet.skillSteps.length; i++) {
    const futureStep = sheet.skillSteps[i]
    const futureMatch = findSupportUsageInStep(
      futureStep,
      i,
      entry.name,
      resolvedEntry,
      variantIndex,
      opts.checkedGems
    )
    if (futureMatch.usedBySkills.length === 0) continue

    const skillNames = futureMatch.usedBySkills.map((u) => u.skillName)
    const advice: GemAdvice = {
      kind: 'support_gem',
      headline: `Used later in ${futureStep.name}`,
      subheadline: `Link to ${skillNames.join(', ')} in ${futureStep.name}`,
      stepName: futureStep.name,
      inBuild: true,
      usedBySkills: futureMatch.usedBySkills,
      warnings: []
    }
    if (futureMatch.matchedGem) advice.gemId = futureMatch.matchedGem.id
    return advice
  }

  return {
    kind: 'support_gem',
    headline: `${entry.name} — Not used in active build`,
    subheadline: `Not linked in ${activeStep.name}`,
    stepName: activeStep.name,
    inBuild: false,
    usedBySkills: [],
    warnings: []
  }
}

/* ------------------------------------------------------------------ */
/* Public Entry Point                                                  */
/* ------------------------------------------------------------------ */

export function adviseForGem(
  entry: ParsedSkillGem | ParsedSupportGem | ParsedUncutGem,
  sheet: Poe2BuildSheet,
  opts: GemAdvisorOptions
): GemAdvice {
  switch (entry.kind) {
    case 'skill_gem':
      return adviseForSkillGem(entry, sheet, opts)
    case 'uncut_gem':
      return adviseForUncutGem(entry, sheet, opts)
    case 'support_gem':
      return adviseForSupportGem(entry, sheet, opts)
  }
}
