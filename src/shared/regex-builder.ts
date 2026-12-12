// Pure Path of Exile 2 Build-Tailored Vendor, Stash & Waystone Regex Generator.
// Strictly enforces PoE 2's 250-character search box limit. Zero Node/Electron imports.

import type { Ee2MapStat, Poe2BuildSheet } from './poe2-types'
import { deriveBuildTraits } from '../main/poe2/waystone-check'

export const POE2_REGEX_MAX_LEN = 250

export interface RegexPreset {
  id: 'vendor' | 'waystones' | 'salvage' | 'bases'
  title: string
  subtitle: string
  includeTerms: string[]
  excludeTerms: string[]
  pattern: string
  length: number
  truncated: boolean
}

export interface ComposedRegex {
  pattern: string
  length: number
  maxLen: number
  truncated: boolean
}

export interface RegexChip {
  id: string
  label: string
  term: string
  mode: 'include' | 'exclude'
}

export interface RegexChipGroup {
  id: string
  title: string
  chips: RegexChip[]
}

export const REGEX_CHIP_GROUPS: readonly RegexChipGroup[] = [
  {
    id: 'vendor-stats',
    title: 'Vendor & Gear Highlights',
    chips: [
      { id: 'ms', label: 'Movement Speed', term: 'movement speed', mode: 'include' },
      { id: 'gem-lvl', label: '+Level of Skills', term: 'to level of', mode: 'include' },
      { id: 'spirit', label: 'Spirit', term: 'spirit', mode: 'include' },
      { id: 'spell', label: 'Spell Damage', term: 'spell damage', mode: 'include' },
      { id: 'cast', label: 'Cast Speed', term: 'cast speed', mode: 'include' },
      { id: 'atk', label: 'Attack Speed', term: 'attack speed', mode: 'include' },
      { id: 'phys', label: 'Physical Damage', term: 'physical damage', mode: 'include' },
      { id: 'life', label: 'Maximum Life', term: 'maximum life', mode: 'include' },
      { id: 'es', label: 'Energy Shield', term: 'energy shield', mode: 'include' },
      { id: 'res', label: 'Resistances', term: 'resistance', mode: 'include' },
      { id: 'rarity', label: 'Item Rarity', term: 'rarity of items', mode: 'include' }
    ]
  },
  {
    id: 'salvage',
    title: 'Salvage & Sockets',
    chips: [
      { id: 'superior', label: 'Superior', term: 'superior', mode: 'include' },
      { id: 'sockets', label: 'Sockets', term: 'sockets', mode: 'include' },
      { id: 'quality', label: 'Quality', term: 'quality', mode: 'include' }
    ]
  },
  {
    id: 'waystone-danger',
    title: 'Exclude Waystone Danger Mods',
    chips: [
      { id: 'ex-ele-ref', label: 'No Ele Reflect', term: 'reflect.*elemental', mode: 'exclude' },
      { id: 'ex-phys-ref', label: 'No Phys Reflect', term: 'reflect.*physical', mode: 'exclude' },
      { id: 'ex-no-regen', label: 'No Cannot Regen', term: 'cannot reg', mode: 'exclude' },
      { id: 'ex-less-rec', label: 'No Less Recovery', term: 'less rec', mode: 'exclude' },
      { id: 'ex-max-res', label: 'No -Max Res', term: 'maximum.*res', mode: 'exclude' },
      { id: 'ex-pen', label: 'No Res Pen', term: 'penetrates', mode: 'exclude' },
      { id: 'ex-leech', label: 'No Cannot Leech', term: 'cannot.*leech', mode: 'exclude' },
      { id: 'ex-crit', label: 'No Monster Crit', term: 'critical', mode: 'exclude' },
      { id: 'ex-curse', label: 'No Temporal Chains', term: 'temporal chains', mode: 'exclude' },
      { id: 'ex-es', label: 'No Less ES', term: 'less.*energy shield', mode: 'exclude' },
      { id: 'ex-ev', label: 'No Less Evasion', term: 'less evasion', mode: 'exclude' },
      { id: 'ex-ar', label: 'No Less Armour', term: 'less armour', mode: 'exclude' }
    ]
  }
]

/* ------------------------------------------------------------------ */
/* Escaping & Composing                                                */
/* ------------------------------------------------------------------ */

function escapeLiteralTerm(raw: string): string {
  // Replace double quotes so we never break the enclosing PoE 2 quoted search token,
  // and escape regex metacharacters so arbitrary user text always compiles cleanly.
  return raw
    .replace(/"/g, '')
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function sanitizeRawToken(raw: string): string {
  return raw.replace(/"/g, '').trim()
}

function joinBudgetedGroup(terms: string[], prefix: string, budget: number): { token: string; truncated: boolean } {
  if (terms.length === 0 || budget < prefix.length + 3) {
    return { token: '', truncated: terms.length > 0 }
  }
  const innerBudget = budget - 2 - prefix.length // quotes + optional '!'
  const kept: string[] = []
  let used = 0
  let truncated = false

  for (const term of terms) {
    const sep = kept.length > 0 ? 1 : 0
    if (used + sep + term.length <= innerBudget) {
      kept.push(term)
      used += sep + term.length
    } else {
      truncated = true
      if (kept.length === 0 && innerBudget >= 3) {
        let slice = term.slice(0, innerBudget)
        // Never end on an unescaped trailing backslash
        let backslashes = 0
        for (let i = slice.length - 1; i >= 0 && slice[i] === '\\'; i--) backslashes++
        if (backslashes % 2 === 1) slice = slice.slice(0, -1)
        if (slice) kept.push(slice)
      }
      break
    }
  }

  if (kept.length === 0) return { token: '', truncated: true }
  return { token: `"${prefix}${kept.join('|')}"`, truncated }
}

function dedupeCombinedTerms(rawTerms: string[], literalTerms: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of rawTerms) {
    const cleaned = sanitizeRawToken(raw)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cleaned)
  }
  for (const lit of literalTerms) {
    const cleaned = escapeLiteralTerm(lit)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(cleaned)
  }
  return out
}

function composeTokens(inc: string[], exc: string[], maxLen: number): ComposedRegex {
  const limit = Math.max(10, Math.min(POE2_REGEX_MAX_LEN, Math.trunc(maxLen)))

  if (inc.length === 0 && exc.length === 0) {
    return { pattern: '', length: 0, maxLen: limit, truncated: false }
  }

  // Try fitting both groups in full first
  const fullInc = inc.length > 0 ? `"${inc.join('|')}"` : ''
  const fullExc = exc.length > 0 ? `"!${exc.join('|')}"` : ''
  const full = [fullInc, fullExc].filter(Boolean).join(' ')
  if (full.length <= limit) {
    return { pattern: full, length: full.length, maxLen: limit, truncated: false }
  }

  // Over budget: share budget cleanly between include and exclude groups
  let incBudget = limit
  let excBudget = 0
  if (inc.length > 0 && exc.length > 0) {
    const desiredExc = Math.min(fullExc.length, Math.floor((limit - 1) * 0.45))
    excBudget = Math.max(12, desiredExc)
    incBudget = limit - 1 - excBudget
  } else if (exc.length > 0) {
    incBudget = 0
    excBudget = limit
  }

  const incBuilt = inc.length > 0 ? joinBudgetedGroup(inc, '', incBudget) : { token: '', truncated: false }
  const remainingForExc =
    exc.length > 0 ? limit - (incBuilt.token ? incBuilt.token.length + 1 : 0) : 0
  const excBuilt =
    exc.length > 0 ? joinBudgetedGroup(exc, '!', remainingForExc) : { token: '', truncated: false }

  const pattern = [incBuilt.token, excBuilt.token].filter(Boolean).join(' ')
  return {
    pattern,
    length: pattern.length,
    maxLen: limit,
    truncated: incBuilt.truncated || excBuilt.truncated || pattern.length < full.length
  }
}

export interface MixedRegexInput {
  rawInclude?: string[]
  literalInclude?: string[]
  rawExclude?: string[]
  literalExclude?: string[]
  maxLen?: number
}

/**
 * Compose a valid PoE 2 search regex mixing intentional raw regex tokens (from preset/danger chips)
 * with escaped free-text literal terms, strictly enforcing PoE 2's 250-character search box cap.
 */
export function composeMixedRegex(input: MixedRegexInput): ComposedRegex {
  const inc = dedupeCombinedTerms(input.rawInclude ?? [], input.literalInclude ?? [])
  const exc = dedupeCombinedTerms(input.rawExclude ?? [], input.literalExclude ?? [])
  return composeTokens(inc, exc, input.maxLen ?? POE2_REGEX_MAX_LEN)
}

/**
 * Compose a valid PoE 2 search regex (`"a|b" "!c|d"`), escaping unsafe regex metacharacters
 * and strictly enforcing the 250-character PoE 2 search box cap.
 */
export function composeCustomRegex(
  includeTerms: string[],
  excludeTerms: string[],
  maxLen = POE2_REGEX_MAX_LEN
): ComposedRegex {
  return composeMixedRegex({ literalInclude: includeTerms, literalExclude: excludeTerms, maxLen })
}

/* ------------------------------------------------------------------ */
/* Build-Tailored Presets                                              */
/* ------------------------------------------------------------------ */

function extractEe2DangerToken(matcher: string): string | undefined {
  const cleaned = matcher
    .replace(/[+-]?#%?/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
  if (!cleaned) return undefined
  // Keep compact, recognizable phrase fragments so we fit well inside 250 chars
  if (/temporal\s+chains/.test(cleaned)) return 'temporal chains'
  if (/elemental\s+weakness/.test(cleaned)) return 'elemental weakness'
  if (/vulnerability/.test(cleaned)) return 'vulnerability'
  if (/enfeeble/.test(cleaned)) return 'enfeeble'
  if (/cannot\s+regenerate/.test(cleaned)) return 'cannot reg'
  if (/less\s+.*recovery/.test(cleaned)) return 'less rec'
  if (/reflect.*elemental/.test(cleaned)) return 'reflect.*elemental'
  if (/reflect.*physical/.test(cleaned)) return 'reflect.*physical'
  if (/cannot.*leech/.test(cleaned)) return 'cannot.*leech'
  if (/maximum.*resistance/.test(cleaned)) return 'maximum.*res'
  if (/penetrat/.test(cleaned)) return 'penetrates'
  const words = cleaned.split(' ').filter((w) => w.length >= 4)
  if (words.length === 0) return undefined
  return escapeLiteralTerm(words.slice(0, 2).join(' '))
}

function buildVendorTokens(sheet: Poe2BuildSheet | null): string[] {
  const tokens: string[] = ['movement speed', 'to level of']
  if (!sheet) {
    tokens.push('spirit', 'maximum life', 'energy shield', 'resistance', 'cast speed', 'attack speed')
    return tokens
  }

  const traits = deriveBuildTraits(sheet)
  const prioCorpus = sheet.gear
    .flatMap((g) => [...g.priority.required, ...g.priority.optional])
    .map((p) => p.label.toLowerCase())
    .join(' ')

  if (/spell|wand|staff|focus/i.test(prioCorpus) || traits.usesMana) {
    tokens.push('spell damage')
  }
  if (/cast\s+speed/i.test(prioCorpus)) tokens.push('cast speed')
  if (/attack\s+speed/i.test(prioCorpus) || traits.damageTypes.physical) tokens.push('attack speed')
  if (traits.damageTypes.physical || /physical\s+damage/i.test(prioCorpus)) tokens.push('physical damage')
  if (traits.damageTypes.lightning || /lightning/i.test(prioCorpus)) tokens.push('lightning')
  if (traits.damageTypes.fire || /fire\s+damage/i.test(prioCorpus)) tokens.push('fire damage')
  if (traits.damageTypes.cold || /cold\s+damage/i.test(prioCorpus)) tokens.push('cold damage')
  if (traits.damageTypes.minion || /minion/i.test(prioCorpus)) tokens.push('minion')
  if (sheet.spiritBudget.reserved > 0 || /spirit/i.test(prioCorpus)) tokens.push('spirit')
  if (traits.usesEnergyShield) tokens.push('energy shield')
  if (!traits.hasChaosInoculation) tokens.push('maximum life')
  if (traits.usesEvasion) tokens.push('evasion')
  if (traits.usesArmour) tokens.push('armour')
  if (traits.usesMana) tokens.push('maximum mana')
  tokens.push('resistance')

  return tokens
}

function buildSafeWaystoneExclusions(
  sheet: Poe2BuildSheet | null,
  ee2MapRules?: Ee2MapStat[]
): string[] {
  const excludes: string[] = []
  if (!sheet) {
    excludes.push('reflect', 'cannot reg', 'less rec', 'maximum.*res', 'penetrates')
  } else {
    const traits = deriveBuildTraits(sheet)
    if (traits.damageTypes.elemental) excludes.push('reflect.*elemental')
    if (traits.damageTypes.physical) excludes.push('reflect.*physical')
    if (
      traits.usesMana ||
      traits.usesEnergyShield ||
      traits.usesLifeRegen ||
      traits.hasChaosInoculation ||
      traits.hasMindOverMatter
    ) {
      excludes.push('cannot reg', 'less rec')
    }
    if (traits.usesLeech) excludes.push('cannot.*leech')
    excludes.push('maximum.*res', 'penetrates')
    if (traits.usesEnergyShield) excludes.push('less.*energy shield')
    if (traits.usesEvasion) excludes.push('less evasion')
    if (traits.usesArmour) excludes.push('less armour')
    if (traits.usesCrit) excludes.push('extra damage from crit')
    if (traits.usesAilments) excludes.push('avoid elemental ailments')
  }

  if (ee2MapRules && ee2MapRules.length > 0) {
    for (const rule of ee2MapRules) {
      if (rule.decision !== 'danger') continue
      const tok = extractEe2DangerToken(rule.matcher)
      if (tok) excludes.push(tok)
    }
  }

  return excludes
}

function buildCraftBaseTokens(sheet: Poe2BuildSheet | null): string[] {
  if (sheet) {
    const bases = sheet.gear
      .filter((g) => g.rarity !== 'unique' && g.slot !== 'Flask1' && g.slot !== 'Flask2')
      .map((g) => g.baseType?.trim())
      .filter((b): b is string => Boolean(b))
    const uniqueBases = [...new Set(bases)]
    if (uniqueBases.length > 0) {
      return uniqueBases
    }
  }
  return [
    'Siphoning Wand',
    'Dualstring Bow',
    'Expert',
    'Solar Amulet',
    'Breach Ring',
    'Prismatic Ring',
    'Satin Slippers'
  ]
}

export function buildVendorRegexPresets(
  sheet: Poe2BuildSheet | null,
  ee2MapRules?: Ee2MapStat[]
): RegexPreset[] {
  const buildLabel = sheet ? `${sheet.title}` : 'General PoE 2'

  const vendorTerms = buildVendorTokens(sheet)
  const vendorComposed = composeMixedRegex({ rawInclude: vendorTerms })

  const waystoneExcludes = buildSafeWaystoneExclusions(sheet, ee2MapRules)
  const waystoneComposed = composeMixedRegex({ rawExclude: waystoneExcludes })

  const salvageTerms = ['superior', 'sockets', 'quality']
  const salvageComposed = composeMixedRegex({ rawInclude: salvageTerms })

  const baseTerms = buildCraftBaseTokens(sheet)
  const basesComposed = composeMixedRegex({ literalInclude: baseTerms })

  return [
    {
      id: 'vendor',
      title: 'Vendor Leveling & Upgrades',
      subtitle: `Highlights Boots MS, Gem Levels & priority stats for ${buildLabel}`,
      includeTerms: vendorTerms,
      excludeTerms: [],
      pattern: vendorComposed.pattern,
      length: vendorComposed.length,
      truncated: vendorComposed.truncated
    },
    {
      id: 'waystones',
      title: 'Safe Waystones (Exclude Danger Mods)',
      subtitle: sheet
        ? `Excludes build-breaking mods for ${sheet.ascendancy || sheet.className}${ee2MapRules?.some((r) => r.decision === 'danger') ? ' + EE2 danger rules' : ''}`
        : 'Excludes Reflect, No Regen, Less Recovery, -Max Res & Penetration',
      includeTerms: [],
      excludeTerms: waystoneExcludes,
      pattern: waystoneComposed.pattern,
      length: waystoneComposed.length,
      truncated: waystoneComposed.truncated
    },
    {
      id: 'salvage',
      title: 'Quality & Socket Salvage',
      subtitle: 'Finds vendor/stash items to salvage for Artificer Shards, Scraps & Whetstones',
      includeTerms: salvageTerms,
      excludeTerms: [],
      pattern: salvageComposed.pattern,
      length: salvageComposed.length,
      truncated: salvageComposed.truncated
    },
    {
      id: 'bases',
      title: 'High-Value Craft Bases',
      subtitle: sheet
        ? `Matches rare base item types from ${sheet.title}`
        : 'Popular high-value PoE 2 endgame crafting bases',
      includeTerms: baseTerms,
      excludeTerms: [],
      pattern: basesComposed.pattern,
      length: basesComposed.length,
      truncated: basesComposed.truncated
    }
  ]
}
