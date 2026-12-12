// Pure Path of Exile 2 Waystone Danger Checker (build traits + EE2 map rules + general high-lethality mods).
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import type {
  Ee2MapStat,
  ParsedWaystone,
  Poe2BuildSheet,
  WaystoneRisk,
  WaystoneVerdict
} from '@shared/poe2-types'

export interface BuildTraits {
  hasChaosInoculation: boolean
  hasMindOverMatter: boolean
  hasEldritchBattery: boolean
  hasBloodMagic: boolean
  usesEnergyShield: boolean
  usesArmour: boolean
  usesEvasion: boolean
  usesMana: boolean
  usesLeech: boolean
  usesLifeRegen: boolean
  usesCrit: boolean
  usesAilments: boolean
  damageTypes: {
    elemental: boolean
    fire: boolean
    cold: boolean
    lightning: boolean
    physical: boolean
    chaos: boolean
    minion: boolean
  }
}

type FlaggedMod = WaystoneVerdict['flaggedMods'][number]

/* ------------------------------------------------------------------ */
/* Build Trait Derivation                                              */
/* ------------------------------------------------------------------ */

export function deriveBuildTraits(sheet: Poe2BuildSheet): BuildTraits {
  const keystonesText = sheet.passivesSummary.keystones.join(' ')
  const notablesText = sheet.passivesSummary.notables.join(' ')
  const titleText = `${sheet.title} ${sheet.variantName}`

  const activeStep =
    sheet.skillSteps.length > 0 ? sheet.skillSteps[sheet.skillSteps.length - 1] : undefined
  const groups = activeStep ? activeStep.groups.filter((g) => g.enabled !== false) : []

  const skillNames: string[] = []
  const skillTags = new Set<string>()
  const supportNames: string[] = []

  for (const g of groups) {
    skillNames.push(g.active.name)
    for (const t of g.active.tags ?? []) skillTags.add(t.toLowerCase())
    for (const s of g.supports) {
      supportNames.push(s.name)
      for (const t of s.tags ?? []) skillTags.add(t.toLowerCase())
    }
  }

  const allSkillsText = `${skillNames.join(' ')} ${supportNames.join(' ')}`
  const priorityLabels: string[] = []
  const gearMods: string[] = []

  for (const item of sheet.gear) {
    for (const p of [...item.priority.required, ...item.priority.optional]) {
      priorityLabels.push(p.label)
    }
    gearMods.push(...item.implicits, ...item.explicits, ...item.enchants)
  }

  const prioritiesText = priorityLabels.join(' ')
  const offensivePriorityText = priorityLabels
    .filter((l) => !/\bresistance\b/i.test(l))
    .join(' ')
  const gearModsText = gearMods.join(' ')

  const hasChaosInoculation = /\bchaos\s+inoculation\b/i.test(keystonesText)
  const hasMindOverMatter = /\bmind\s+over\s+matter\b/i.test(keystonesText)
  const hasEldritchBattery = /\beldritch\s+battery\b/i.test(keystonesText)
  const hasBloodMagic = /\bblood\s+magic\b/i.test(keystonesText)

  const esModCount = gearMods.filter((m) => /\benergy\s+shield\b/i.test(m)).length
  const armourModCount = gearMods.filter((m) => /\barmour\b/i.test(m)).length
  const evasionModCount = gearMods.filter((m) => /\bevasion\b/i.test(m)).length

  const usesEnergyShield =
    hasChaosInoculation ||
    hasEldritchBattery ||
    /\b(zealot'?s\s+oath|eternal\s+youth|ghost\s+dance|grim\s+feast)\b/i.test(
      `${keystonesText} ${notablesText} ${allSkillsText}`
    ) ||
    /\benergy\s+shield\b/i.test(`${prioritiesText} ${notablesText} ${titleText}`) ||
    esModCount >= 2

  const usesArmour =
    /\b(iron\s+reflexes|unwavering\s+stance|giant'?s\s+blood)\b/i.test(keystonesText) ||
    /\barmour\b/i.test(`${prioritiesText} ${notablesText} ${titleText}`) ||
    armourModCount >= 2 ||
    (sheet.className.toLowerCase() === 'warrior' && !hasChaosInoculation)

  const usesEvasion =
    /\b(acrobatics|wind\s+dancer|ghost\s+dance)\b/i.test(
      `${keystonesText} ${notablesText} ${allSkillsText}`
    ) ||
    /\bevasion\b/i.test(`${prioritiesText} ${notablesText} ${titleText}`) ||
    evasionModCount >= 2 ||
    ((sheet.className.toLowerCase() === 'ranger' || sheet.className.toLowerCase() === 'huntress') &&
      !/\biron\s+reflexes\b/i.test(keystonesText))

  const usesMana =
    !hasBloodMagic &&
    (hasMindOverMatter ||
      hasEldritchBattery ||
      /\b(archmage|mana\s+tempest|mana\s+remnants|clarity)\b/i.test(
        `${allSkillsText} ${titleText}`
      ) ||
      /\bmana\b/i.test(`${prioritiesText} ${notablesText}`) ||
      skillTags.has('spell'))

  const usesLeech = /\bleech\b/i.test(
    `${allSkillsText} ${notablesText} ${prioritiesText} ${gearModsText} ${titleText}`
  )

  const usesLifeRegen =
    !hasChaosInoculation &&
    /\b(life\s+regeneration|regenerate\s+.*life|blood\s+mage)\b/i.test(
      `${notablesText} ${prioritiesText} ${titleText} ${sheet.ascendancy ?? ''}`
    )

  const usesCrit =
    !/\bresolute\s+technique\b/i.test(keystonesText) &&
    /\bcritical\b/i.test(`${allSkillsText} ${prioritiesText} ${notablesText} ${titleText}`)

  const usesAilments = /\b(ignite|shock|freeze|chill|bleed|bleeding|poison|electrocute|ailment)\b/i.test(
    `${allSkillsText} ${prioritiesText} ${notablesText} ${titleText}`
  )

  const offenseCorpus = `${allSkillsText} ${offensivePriorityText} ${titleText}`
  const fire =
    skillTags.has('fire') ||
    /\b(fire|ignite|burn|incinerate|fireball|flame|ember|pyro|magma|volcanic|solar|detonate\s+dead)\b/i.test(
      offenseCorpus
    )
  const cold =
    skillTags.has('cold') ||
    /\b(cold|frost|ice|freeze|chill|glacial|blizzard|comet|winter|hail)\b/i.test(offenseCorpus)
  const lightning =
    skillTags.has('lightning') ||
    /\b(lightning|shock|arc|spark|storm|thunder|tempest|voltaic|galvanic|electrocute|conduct|orb\s+of\s+storms|ball\s+lightning)\b/i.test(
      offenseCorpus
    )
  const elemental =
    fire || cold || lightning || skillTags.has('elemental') || /\belemental\b/i.test(offenseCorpus)
  const physical =
    skillTags.has('physical') ||
    /\b(physical|bleed|bleeding|impale|brutality|sunder|earthshatter|boneshatter|rolling\s+slam|stampede|mace\s+strike|hammer\s+of\s+the\s+gods|armour\s+breaker|snipe)\b/i.test(
      offenseCorpus
    )
  const chaos =
    skillTags.has('chaos') ||
    /\b(chaos\s+damage|poison|wither|contagion|essence\s+drain|hexblast|dark\s+effigy|despair|toxic|viper)\b/i.test(
      offenseCorpus
    )
  const minion =
    skillTags.has('minion') ||
    /\b(minion|skeleton|skeletal|zombie|raging\s+spirits|spectre|golem|arsonist|reaver|hellhound)\b/i.test(
      offenseCorpus
    )

  return {
    hasChaosInoculation,
    hasMindOverMatter,
    hasEldritchBattery,
    hasBloodMagic,
    usesEnergyShield,
    usesArmour,
    usesEvasion,
    usesMana,
    usesLeech,
    usesLifeRegen,
    usesCrit,
    usesAilments,
    damageTypes: {
      elemental,
      fire,
      cold,
      lightning,
      physical,
      chaos,
      minion
    }
  }
}

/* ------------------------------------------------------------------ */
/* Rule Matchers (Build Traits, EE2 Map Stats, General Lethality)      */
/* ------------------------------------------------------------------ */

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function compileEe2Matcher(rawMatcher: string): RegExp | null {
  const normalized = rawMatcher.trim().replace(/\s+/g, ' ')
  if (!normalized) return null

  let pattern = escapeRegex(normalized)
  // Handle signed numeric placeholders before bare '#'
  pattern = pattern.replace(/\\\+#/g, '\\+?\\d+(?:\\.\\d+)?')
  pattern = pattern.replace(/-#/g, '-\\d+(?:\\.\\d+)?')
  pattern = pattern.replace(/#/g, '[+-]?\\d+(?:\\.\\d+)?')

  const startBoundary = /^[a-z0-9]/i.test(normalized) ? '(?<![a-z0-9])' : '(?<![a-z0-9+-])'
  const endBoundary = '(?![a-z0-9])'

  try {
    return new RegExp(`${startBoundary}${pattern}${endBoundary}`, 'i')
  } catch {
    return null
  }
}

function checkBuildTraitRules(mod: string, traits: BuildTraits): FlaggedMod | null {
  // 1. No Regeneration
  if (/cannot\s+regenerate/i.test(mod)) {
    if (
      traits.usesMana ||
      traits.usesEnergyShield ||
      traits.usesLifeRegen ||
      traits.hasChaosInoculation ||
      traits.hasMindOverMatter
    ) {
      const impacted: string[] = []
      if (traits.hasChaosInoculation || traits.usesEnergyShield) impacted.push('Energy Shield')
      if (traits.hasMindOverMatter || traits.usesMana) impacted.push('Mana')
      if (traits.usesLifeRegen) impacted.push('Life Regen')
      return {
        mod,
        severity: 'avoid',
        reason: `Disables regeneration critical for ${impacted.join(' / ')}`,
        source: 'build'
      }
    }
  }

  // 2. Less Recovery Rate
  if (/less\s+(?:[a-z,\s]{0,30}\s+)?recovery\s+rate/i.test(mod)) {
    if (
      traits.usesMana ||
      traits.usesEnergyShield ||
      traits.usesLifeRegen ||
      traits.hasChaosInoculation ||
      traits.hasMindOverMatter
    ) {
      return {
        mod,
        severity: 'avoid',
        reason: 'Severely cuts Life, Mana, and Energy Shield recovery for your build',
        source: 'build'
      }
    }
  }

  // 3. Elemental Reflect
  if (/monsters?\s+reflect\s+\d+%?\s+of\s+elemental\s+damage/i.test(mod)) {
    if (traits.damageTypes.elemental) {
      return {
        mod,
        severity: 'avoid',
        reason: 'Monsters reflect Elemental Damage — lethal for your elemental build',
        source: 'build'
      }
    }
  }

  // 4. Physical Reflect
  if (/monsters?\s+reflect\s+\d+%?\s+of\s+physical\s+damage/i.test(mod)) {
    if (traits.damageTypes.physical) {
      return {
        mod,
        severity: 'avoid',
        reason: 'Monsters reflect Physical Damage — lethal for your physical build',
        source: 'build'
      }
    }
  }

  // 5. Cannot Leech
  if (/cannot\s+be\s+leeched\s+from|players?\s+cannot\s+leech/i.test(mod)) {
    if (traits.usesLeech) {
      return {
        mod,
        severity: 'avoid',
        reason: 'Disables Leech recovery that your build relies on',
        source: 'build'
      }
    }
  }

  // 6. Less Armour / Less Evasion / Less Energy Shield -> caution
  if (/less\s+armour/i.test(mod) && traits.usesArmour) {
    return {
      mod,
      severity: 'caution',
      reason: 'Reduces your Armour mitigation',
      source: 'build'
    }
  }
  if (/less\s+evasion/i.test(mod) && traits.usesEvasion) {
    return {
      mod,
      severity: 'caution',
      reason: 'Reduces your Evasion defence',
      source: 'build'
    }
  }
  if (/less\s+(?:maximum\s+)?energy\s+shield/i.test(mod) && traits.usesEnergyShield) {
    return {
      mod,
      severity: 'caution',
      reason: 'Reduces your Energy Shield pool',
      source: 'build'
    }
  }
  if (
    /less\s+defences/i.test(mod) &&
    (traits.usesArmour || traits.usesEvasion || traits.usesEnergyShield)
  ) {
    return {
      mod,
      severity: 'caution',
      reason: 'Reduces your Armour, Evasion, and Energy Shield defences',
      source: 'build'
    }
  }

  // 7. Monster reduced extra crit damage / ailment avoidance
  if (/reduced\s+extra\s+damage\s+from\s+critical/i.test(mod) && traits.usesCrit) {
    return {
      mod,
      severity: 'caution',
      reason: 'Significantly reduces your Critical Hit damage',
      source: 'build'
    }
  }
  if (/chance\s+to\s+avoid\s+elemental\s+ailments/i.test(mod) && traits.usesAilments) {
    return {
      mod,
      severity: 'caution',
      reason: 'Reduces reliability of your Elemental Ailments',
      source: 'build'
    }
  }

  return null
}

interface CompiledEe2Rule {
  re: RegExp
  severity: 'avoid' | 'caution'
  matcher: string
}

function compileEe2Rules(rules: Ee2MapStat[] | undefined): CompiledEe2Rule[] {
  if (!rules || rules.length === 0) return []
  const out: CompiledEe2Rule[] = []
  for (const rule of rules) {
    if (rule.decision !== 'danger' && rule.decision !== 'warning') continue
    const re = compileEe2Matcher(rule.matcher)
    if (!re) continue
    out.push({
      re,
      severity: rule.decision === 'danger' ? 'avoid' : 'caution',
      matcher: rule.matcher.trim()
    })
  }
  return out
}

function checkEe2Rules(mod: string, compiledRules: CompiledEe2Rule[]): FlaggedMod | null {
  const normalizedMod = mod.trim().replace(/\s+/g, ' ')
  let best: FlaggedMod | null = null
  for (const rule of compiledRules) {
    if (!rule.re.test(normalizedMod)) continue
    const candidate: FlaggedMod = {
      mod,
      severity: rule.severity,
      reason:
        rule.severity === 'avoid'
          ? `Marked Danger in Exiled Exchange 2 (${rule.matcher})`
          : `Marked Warning in Exiled Exchange 2 (${rule.matcher})`,
      source: 'ee2'
    }
    if (!best || (candidate.severity === 'avoid' && best.severity !== 'avoid')) {
      best = candidate
    }
  }
  return best
}

function checkGeneralLethalityRules(mod: string, traits: BuildTraits): FlaggedMod | null {
  // 1. -#% maximum Player Resistances
  if (
    /-\d+%\s+maximum\s+player\s+resistances/i.test(mod) ||
    /players?\s+have\s+-\d+%\s+to\s+all\s+maximum\s+resistances/i.test(mod)
  ) {
    return {
      mod,
      severity: 'caution',
      reason: 'Lowers maximum resistances — high elemental burst danger',
      source: 'general'
    }
  }

  // 2. Monsters deal/gain #% extra Damage as Fire/Cold/Lightning/Chaos/Physical
  const extraDmgMatch =
    /monsters?\s+(?:deal|gain)\s+\d+%\s+(?:of\s+(?:(?:physical|elemental|chaos)\s+)?damage\s+as\s+)?extra\s+(?:(fire|cold|lightning|chaos|physical)\s+)?damage(?:\s+as\s+(fire|cold|lightning|chaos|physical))?/i.exec(
      mod
    )
  if (extraDmgMatch) {
    const dmgType = (extraDmgMatch[1] ?? extraDmgMatch[2] ?? '').toLowerCase()
    // Chaos Inoculation grants total Chaos Damage immunity
    if (dmgType === 'chaos' && traits.hasChaosInoculation) {
      return null
    }
    return {
      mod,
      severity: 'caution',
      reason: 'Monsters deal extra added damage — elevated burst risk',
      source: 'general'
    }
  }

  // 3. Monsters have #% increased Critical Hit Chance / Critical Damage Bonus
  if (
    /monsters?\s+have\s+\+?\d+%\s+(?:increased\s+)?critical\s+(?:hit|strike)\s+(?:chance|damage\s+bonus|multiplier)/i.test(
      mod
    ) ||
    /\+\d+%\s+to\s+monster\s+critical\s+(?:hit|strike)\s+(?:chance|damage\s+bonus|multiplier)/i.test(
      mod
    )
  ) {
    return {
      mod,
      severity: 'caution',
      reason: 'High monster critical hit threat — watch for spike damage',
      source: 'general'
    }
  }

  // 4. Monster elemental resistance penetration
  if (/monster\s+damage\s+penetrates\s+\d+%\s+(?:elemental\s+)?resistances?/i.test(mod)) {
    return {
      mod,
      severity: 'caution',
      reason: 'Monsters penetrate your elemental resistances',
      source: 'general'
    }
  }

  // 5. Permanent map curses weakening defences
  if (
    /players?\s+are\s+cursed\s+with\s+(?:elemental\s+weakness|vulnerability|temporal\s+chains|enfeeble)/i.test(
      mod
    )
  ) {
    return {
      mod,
      severity: 'caution',
      reason: 'Permanent map curse weakens defences or mobility',
      source: 'general'
    }
  }

  return null
}

/* ------------------------------------------------------------------ */
/* Severity & Source Priority Merging                                  */
/* ------------------------------------------------------------------ */

const SEVERITY_RANK: Record<FlaggedMod['severity'], number> = {
  caution: 1,
  avoid: 2
}

const SOURCE_RANK: Record<FlaggedMod['source'], number> = {
  general: 1,
  build: 2,
  ee2: 3
}

function shouldReplaceFlag(existing: FlaggedMod | undefined, candidate: FlaggedMod): boolean {
  if (!existing) return true
  if (SEVERITY_RANK[candidate.severity] !== SEVERITY_RANK[existing.severity]) {
    return SEVERITY_RANK[candidate.severity] > SEVERITY_RANK[existing.severity]
  }
  return SOURCE_RANK[candidate.source] > SOURCE_RANK[existing.source]
}

/* ------------------------------------------------------------------ */
/* Public Entry Point                                                  */
/* ------------------------------------------------------------------ */

export function checkWaystoneDanger(
  waystone: ParsedWaystone,
  sheet: Poe2BuildSheet,
  ee2MapRules?: Ee2MapStat[]
): WaystoneVerdict {
  const traits = deriveBuildTraits(sheet)
  const compiledEe2 = compileEe2Rules(ee2MapRules)

  const flaggedByKey = new Map<string, FlaggedMod>()
  const flaggedOrder: string[] = []

  const consider = (candidate: FlaggedMod | null): void => {
    if (!candidate) return
    const key = candidate.mod.trim().toLowerCase()
    const existing = flaggedByKey.get(key)
    if (!existing) {
      flaggedOrder.push(key)
      flaggedByKey.set(key, candidate)
    } else if (shouldReplaceFlag(existing, candidate)) {
      flaggedByKey.set(key, candidate)
    }
  }

  for (const mod of waystone.mods) {
    consider(checkBuildTraitRules(mod, traits))
    consider(checkEe2Rules(mod, compiledEe2))
    consider(checkGeneralLethalityRules(mod, traits))
  }

  const flaggedMods: FlaggedMod[] = flaggedOrder.map((k) => flaggedByKey.get(k)!)
  const safeCount = waystone.mods.filter((m) => !flaggedByKey.has(m.trim().toLowerCase())).length

  const avoidCount = flaggedMods.filter((f) => f.severity === 'avoid').length
  const cautionCount = flaggedMods.filter((f) => f.severity === 'caution').length

  let risk: WaystoneRisk = 'safe'
  let headline: string

  if (avoidCount > 0) {
    risk = 'avoid'
    headline = `Avoid Waystone (T${waystone.tier}) — ${avoidCount} build-breaking mod${avoidCount === 1 ? '' : 's'}`
  } else if (cautionCount > 0) {
    risk = 'caution'
    headline = `Caution (T${waystone.tier}) — ${cautionCount} dangerous mod${cautionCount === 1 ? '' : 's'}`
  } else {
    risk = 'safe'
    headline =
      safeCount > 0
        ? `Safe to Run (T${waystone.tier}) — ${safeCount} safe mod${safeCount === 1 ? '' : 's'}`
        : `Safe to Run (T${waystone.tier}) — no modifiers`
  }

  return {
    risk,
    headline,
    waystone,
    flaggedMods,
    safeCount
  }
}
