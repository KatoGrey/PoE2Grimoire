// Pure OCR tooltip intelligence for Path of Exile 2 (Uncut Gems, Waystones, Passive Tree, Rare Gear).
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import type {
  Ee2MapStat,
  InlayHint,
  ParsedEquipment,
  ParsedUncutGem,
  ParsedWaystone,
  PassiveNodeView,
  PassiveTreeViewModel,
  Poe2BuildSheet,
  Poe2GearItem,
  PriorityStat,
  WaystoneVerdict
} from '@shared/poe2-types'
import { adviseForGem, type GemAdvisorOptions } from '../poe2/gem-advisor'
import { matchesPriorityStat } from '../poe2/item-verdict'
import { checkWaystoneDanger } from '../poe2/waystone-check'
import { stackLabel, type Box, type Point, type TextLine } from './hover'
import { marketKey } from './market'

const MAX_TOOLTIP_CURSOR_DIST = 650

const ROMAN_LEVEL: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5
}

const TRAILING_MOD_TAG_RE =
  /\s*\((?:augmented|implicit|enchant|rune|fractured|desecrated|crafted|unmet|scourged|unscalable|fire|cold|lightning|chaos|physical)\)\s*$/i

const NON_MOD_METADATA_RE =
  /^(?:(?:item\s+class|rarity|item\s+level|requirements?|quality(?:\s*\([^)]+\))?|sockets?|stack\s+size|waystone\s+tier|waystone\s+drop\s+chance|monster\s+level|revives?\s+available|item\s+quantity|item\s+rarity|monster\s+pack\s+size|physical\s+damage|elemental\s+damage|chaos\s+damage|armour|evasion(?:\s+rating)?|energy\s+shield|block\s+chance|chance\s+to\s+block|attacks\s+per\s+second|critical\s+(?:hit|strike)\s+chance|weapon\s+range|spirit|reservation|cost(?:\s+multiplier)?|charm\s+slots)\s*:|(?:requires?\s+level|requires?\s*:|recovers\s+|consumes\s+|lasts\s+|can\s+be\s+used\s+in|right\s+click|left\s+click|shift\s+click|place\s+into|travel\s+to|cannot\s+use\s+this\s+item|hold\s+alt|click\s+to)|(?:corrupted|unidentified|mirrored)$)/i

const PASSIVE_STAT_HINT_RE =
  /(?:[+-]?\d+%?.*\b(?:increased|more|reduced|less|to\b|chance|gain|damage|life|mana|energy\s+shield|armour|evasion|resistance|speed|critical|spirit|skill|ailment|block|stun|leech|recoup|regenerat|curse|minion|aura|flask|charm|attribute|strength|dexterity|intelligence|accuracy|range|area|radius|projectile|duration|cooldown|effect|penetration|armour\s+break|exposure|shock|ignite|chill|freeze|bleed|poison|electrocute)|\b(?:notable|keystone|ascendancy|allocated|unallocated|distilled|anoint|cannot\s+be|always|instead|ignore|taken\s+from|counts?\s+as|converted\s+to)\b)/i

export interface OcrUncutGemMatch {
  entry: ParsedUncutGem
  title: TextLine
  bodyLines: TextLine[]
}

export interface OcrWaystoneResult {
  hint: InlayHint
  verdict: WaystoneVerdict
  waystone: ParsedWaystone
  title: TextLine
}

export interface OcrPassiveNodeResult {
  hint: InlayHint
  node: PassiveNodeView
  title: TextLine
}

export interface OcrGearModEvaluation {
  matchedRequired: PriorityStat[]
  missingRequired: PriorityStat[]
  matchedOptional: PriorityStat[]
  matchedCount: number
  summary: string
  tone?: 'good'
}

function distToBox(cursor: Point, box: Box): number {
  const dx = Math.max(box.x - cursor.x, 0, cursor.x - (box.x + box.width))
  const dy = Math.max(box.y - cursor.y, 0, cursor.y - (box.y + box.height))
  return Math.hypot(dx, dy)
}

/** Collect OCR lines that sit inside the tooltip column below a detected header line. */
export function collectTooltipBodyLines(title: TextLine, lines: TextLine[]): TextLine[] {
  const cx = title.x + title.width / 2
  const halfW = Math.max(title.width * 1.45, title.height * 16, 260)
  const maxDown = Math.max(title.height * 30, 560)
  return lines
    .filter((l) => {
      if (l === title) return false
      if (l.y < title.y + title.height * 0.25 || l.y > title.y + maxDown) return false
      const lcx = l.x + l.width / 2
      return Math.abs(lcx - cx) <= halfW
    })
    .sort((a, b) => a.y - b.y || a.x - b.x)
}

function parseTierOrLevelNumber(raw: string): number | undefined {
  const cleaned = raw.trim().toLowerCase()
  if (/^\d{1,2}$/.test(cleaned)) {
    const n = Number.parseInt(cleaned, 10)
    return Number.isFinite(n) && n > 0 ? n : undefined
  }
  return ROMAN_LEVEL[cleaned]
}

function clampUncutLevel(kind: ParsedUncutGem['uncutKind'], level: number | undefined): number {
  const max = kind === 'support' ? 3 : 20
  if (!level || !Number.isFinite(level)) return 1
  return Math.max(1, Math.min(max, Math.round(level)))
}

function cleanOcrModLine(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(TRAILING_MOD_TAG_RE, '')
    .replace(/[.,;]+$/, '')
    .trim()
}

function shortPriorityLabel(stat: PriorityStat): string {
  const cleaned = stat.label
    .replace(/^[+-]?#?%?\s*(?:to\s+|increased\s+|added\s+)?/i, '')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || stat.label.trim()
}

/* ------------------------------------------------------------------ */
/* 1. Uncut Gem OCR Parser & Hint Builder                              */
/* ------------------------------------------------------------------ */

const UNCUT_TITLE_RE =
  /^uncut\s+(skill|support|spirit)\s+gem(?:\s+(?:\(?(?:level|lv\.?|tier)\s*:?\s*(\d{1,2}|i{1,3})\)?|(i{1,3})))?$/i

const UNCUT_BODY_LEVEL_RE =
  /^(?:(?:gem|support)\s+)?(?:level|lv\.?|tier)\s*:?\s*(\d{1,2}|i{1,3})(?:\s*\([^)]*\))?$|^\(\s*(?:level|lv\.?|tier)\s*:?\s*(\d{1,2}|i{1,3})\s*\)$/i

/**
 * Detect an Uncut Skill / Support / Spirit Gem tooltip near the cursor and extract
 * its gem level (1..20) or support tier (1..3) without confusing it with Item Level.
 */
export function parseOcrUncutGem(lines: TextLine[], cursor: Point): OcrUncutGemMatch | null {
  let best: { title: TextLine; uncutKind: ParsedUncutGem['uncutKind']; inlineLevel?: number; dist: number } | undefined

  for (const l of lines) {
    const stripped = stackLabel(l.text)?.name ?? l.text.trim()
    const normalized = stripped.replace(/\s+/g, ' ').trim()
    const m = UNCUT_TITLE_RE.exec(normalized)
    if (!m) continue
    const dist = distToBox(cursor, l)
    if (dist > MAX_TOOLTIP_CURSOR_DIST) continue
    const uncutKind = m[1].toLowerCase() as ParsedUncutGem['uncutKind']
    const inlineLevel = parseTierOrLevelNumber(m[2] ?? m[3] ?? '')
    if (!best || dist < best.dist) {
      best = { title: l, uncutKind, inlineLevel, dist }
    }
  }

  if (!best) return null

  const bodyLines = collectTooltipBodyLines(best.title, lines)
  let extractedLevel = best.inlineLevel

  if (extractedLevel === undefined) {
    for (const body of bodyLines) {
      const text = body.text.trim().replace(/\s+/g, ' ')
      if (/^item\s+level\b/i.test(text) || /^requires?\s+level\b/i.test(text)) continue
      const lm = UNCUT_BODY_LEVEL_RE.exec(text)
      if (!lm) continue
      const parsed = parseTierOrLevelNumber(lm[1] ?? lm[2] ?? '')
      if (parsed !== undefined) {
        extractedLevel = parsed
        break
      }
    }
  }

  const level = clampUncutLevel(best.uncutKind, extractedLevel)
  const displayKind =
    best.uncutKind === 'support' ? 'Support' : best.uncutKind === 'spirit' ? 'Spirit' : 'Skill'
  const name = `Uncut ${displayKind} Gem`

  const entry: ParsedUncutGem = {
    kind: 'uncut_gem',
    raw: [best.title.text, ...bodyLines.map((b) => b.text)].join('\n'),
    name,
    uncutKind: best.uncutKind,
    level
  }

  return { entry, title: best.title, bodyLines }
}

/** Turn a parsed OCR Uncut Gem match into an InlayHint backed by `adviseForGem`. */
export function buildOcrUncutGemHint(
  match: OcrUncutGemMatch,
  sheet: Poe2BuildSheet,
  opts: GemAdvisorOptions
): InlayHint {
  const { entry } = match
  const advice = adviseForGem(entry, sheet, opts)
  const title =
    entry.uncutKind === 'support'
      ? `Uncut Support Gem (Tier ${entry.level})`
      : entry.uncutKind === 'spirit'
        ? `Uncut Spirit Gem (Lv ${entry.level})`
        : `Uncut Skill Gem (Lv ${entry.level})`

  const stepLabel = advice.stepName || 'Active Build'
  const recs = advice.uncutRecommendations ?? []
  const top = recs.slice(0, 4)
  const firstUnchecked = recs.find((r) => !r.checked)

  let caption: string
  let tone: InlayHint['tone']
  let detail: string | undefined

  if (firstUnchecked) {
    caption = `Cut this next · ${stepLabel}`
    tone = 'good'
    detail = firstUnchecked.reason
  } else if (recs.length > 0) {
    caption = `All checked · ${stepLabel}`
    tone = 'warn'
    detail = advice.subheadline ?? advice.headline
  } else {
    caption = `No matches · ${stepLabel}`
    detail = advice.subheadline ?? advice.headline
  }

  const links = top.map((r, i) => ({
    name: r.name,
    icon: r.icon,
    socket: i + 1
  }))

  const icon = opts.lookup.itemBase(entry.name).icon ?? top[0]?.icon

  return {
    name: title,
    caption,
    ...(icon ? { icon } : {}),
    ...(tone ? { tone } : {}),
    ...(links.length > 0 ? { links } : {}),
    ...(detail ? { detail } : {})
  }
}

/* ------------------------------------------------------------------ */
/* 2. Waystone OCR Parser & Danger Checker                             */
/* ------------------------------------------------------------------ */

const WAYSTONE_TITLE_RE = /^waystone\s*\(\s*tier\s+(\d{1,2})\s*\)$/i
const WAYSTONE_TIER_LINE_RE = /^waystone\s+tier\s*:?\s*(\d{1,2})$/i

/**
 * Detect a Waystone tooltip near the cursor, gather its modifier lines, run
 * `checkWaystoneDanger`, and return a tone-accented InlayHint.
 */
export function parseOcrWaystone(
  lines: TextLine[],
  cursor: Point,
  sheet: Poe2BuildSheet,
  ee2Rules?: Ee2MapStat[]
): OcrWaystoneResult | null {
  let best: { title: TextLine; tier: number; dist: number; isHeader: boolean } | undefined

  for (const l of lines) {
    const text = l.text.trim().replace(/\s+/g, ' ')
    const headerMatch = WAYSTONE_TITLE_RE.exec(text)
    const propMatch = !headerMatch ? WAYSTONE_TIER_LINE_RE.exec(text) : null
    const m = headerMatch ?? propMatch
    if (!m) continue
    const tier = Number.parseInt(m[1], 10)
    if (!Number.isFinite(tier) || tier < 1 || tier > 30) continue
    const dist = distToBox(cursor, l)
    if (dist > MAX_TOOLTIP_CURSOR_DIST) continue
    const isHeader = Boolean(headerMatch)
    // Prefer the Waystone (Tier N) header line over the Waystone Tier: N property line
    // when both belong to the same tooltip.
    if (
      !best ||
      (isHeader && !best.isHeader && Math.abs(dist - best.dist) < 120) ||
      (isHeader === best.isHeader && dist < best.dist) ||
      dist + 120 < best.dist
    ) {
      best = { title: l, tier, dist, isHeader }
    }
  }

  if (!best) return null

  const bodyLines = collectTooltipBodyLines(best.title, lines)
  const mods: string[] = []
  let prevLine: TextLine | undefined

  for (const bl of bodyLines) {
    const cleaned = cleanOcrModLine(bl.text)
    if (cleaned.length < 6) continue
    if (WAYSTONE_TITLE_RE.test(cleaned) || WAYSTONE_TIER_LINE_RE.test(cleaned)) continue
    if (NON_MOD_METADATA_RE.test(cleaned)) {
      prevLine = undefined
      continue
    }
    if (/^\d+(?:\.\d+)?%?$/.test(cleaned)) continue
    // Join wrapped continuation lines that begin with a lowercase letter directly below the previous line.
    if (
      prevLine &&
      mods.length > 0 &&
      /^[a-z]/.test(cleaned) &&
      bl.y - (prevLine.y + prevLine.height) <= Math.max(prevLine.height, bl.height) * 1.4
    ) {
      mods[mods.length - 1] = `${mods[mods.length - 1]} ${cleaned}`
    } else {
      mods.push(cleaned)
    }
    prevLine = bl
  }

  const name = `Waystone (Tier ${best.tier})`
  const waystone: ParsedWaystone = {
    kind: 'waystone',
    raw: [best.title.text, ...bodyLines.map((b) => b.text)].join('\n'),
    name,
    baseType: name,
    rarity: mods.length >= 3 ? 'rare' : mods.length > 0 ? 'magic' : 'normal',
    tier: best.tier,
    corrupted: bodyLines.some((b) => /^corrupted$/i.test(b.text.trim())),
    mods
  }

  const verdict = checkWaystoneDanger(waystone, sheet, ee2Rules)
  const avoidMods = verdict.flaggedMods.filter((f) => f.severity === 'avoid')
  const cautionMods = verdict.flaggedMods.filter((f) => f.severity === 'caution')

  let caption: string
  let tone: NonNullable<InlayHint['tone']>
  let detail: string

  if (verdict.risk === 'avoid') {
    tone = 'bad'
    caption = `AVOID WAYSTONE · ${avoidMods.length} danger ${avoidMods.length === 1 ? 'mod' : 'mods'}`
    detail = verdict.flaggedMods
      .slice(0, 3)
      .map((f) => `${f.severity === 'avoid' ? '✕' : '⚠'} ${f.mod}`)
      .join(' · ')
  } else if (verdict.risk === 'caution') {
    tone = 'warn'
    caption = `CAUTION · ${cautionMods.length} warning ${cautionMods.length === 1 ? 'mod' : 'mods'}`
    detail = cautionMods
      .slice(0, 3)
      .map((f) => `⚠ ${f.mod}`)
      .join(' · ')
  } else {
    tone = 'good'
    caption = `SAFE TO RUN · Tier ${best.tier}`
    detail =
      verdict.safeCount > 0
        ? `${verdict.safeCount} safe ${verdict.safeCount === 1 ? 'mod' : 'mods'} · No build dangers detected`
        : 'No dangerous modifiers detected'
  }

  return {
    hint: { name, caption, tone, detail },
    verdict,
    waystone,
    title: best.title
  }
}

/* ------------------------------------------------------------------ */
/* 3. Passive Tree Node OCR Matcher                                    */
/* ------------------------------------------------------------------ */

function isEligiblePassiveNode(node: PassiveNodeView): boolean {
  if (node.kind === 'notable' || node.kind === 'keystone') return true
  if (node.kind === 'ascendancy') return true
  return false
}

function hasPassiveTooltipStatLines(node: PassiveNodeView, bodyLines: TextLine[]): boolean {
  if (bodyLines.length === 0) return false
  const nodeWords = new Set(
    node.stats
      .join(' ')
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 4)
  )
  for (const bl of bodyLines) {
    const text = bl.text.trim()
    if (text.length < 5) continue
    if (PASSIVE_STAT_HINT_RE.test(text)) return true
    if (nodeWords.size >= 2) {
      const words = text.toLowerCase().split(/[^a-z]+/)
      let shared = 0
      for (const w of words) {
        if (w.length >= 4 && nodeWords.has(w)) shared++
      }
      if (shared >= 2) return true
    }
  }
  return false
}

/**
 * Match a hovered Notable, Keystone, or Ascendancy node in PoE 2's passive tree
 * against the active build's `PassiveTreeViewModel` (works even after panning/scrolling).
 */
export function matchOcrPassiveNode(
  lines: TextLine[],
  cursor: Point,
  tree: PassiveTreeViewModel | null,
  currentMarkerOrder: number,
  anointPassiveName?: string
): OcrPassiveNodeResult | null {
  if (!tree || tree.nodes.length === 0) return null

  const byKey = new Map<string, PassiveNodeView>()
  for (const node of tree.nodes) {
    if (!isEligiblePassiveNode(node)) continue
    const key = marketKey(node.name)
    if (key.length < 4) continue
    const existing = byKey.get(key)
    if (!existing || (node.taken && !existing.taken)) {
      byKey.set(key, node)
    }
  }
  if (byKey.size === 0) return null

  const anointKey = anointPassiveName ? marketKey(anointPassiveName) : ''
  let best: { node: PassiveNodeView; title: TextLine; dist: number; isAnoint: boolean } | undefined

  for (const l of lines) {
    const key = marketKey(l.text)
    if (key.length < 4) continue
    const node = byKey.get(key)
    if (!node) continue
    const dist = distToBox(cursor, l)
    if (dist > MAX_TOOLTIP_CURSOR_DIST) continue
    const isAnoint = Boolean(anointKey && key === anointKey)
    if (!best || dist < best.dist) {
      best = { node, title: l, dist, isAnoint }
    }
  }

  if (!best) return null

  const { node, title, isAnoint } = best
  const bodyLines = collectTooltipBodyLines(title, lines)

  // Guard unallocated nodes so generic UI text never false-triggers "NOT IN ACTIVE BUILD".
  if (!node.taken && !isAnoint) {
    if (node.kind !== 'notable' && node.kind !== 'keystone') return null
    if (!hasPassiveTooltipStatLines(node, bodyLines)) return null
  }

  let caption: string
  let tone: InlayHint['tone']

  if (isAnoint) {
    caption = 'AMULET ANOINT TARGET'
    tone = 'good'
  } else if (node.taken) {
    const order = node.order
    if (order !== undefined && currentMarkerOrder > 0 && order <= currentMarkerOrder) {
      caption = `ALREADY TAKEN · #${order}`
      tone = 'good'
    } else if (order !== undefined && order <= currentMarkerOrder + 8) {
      const delta = Math.max(1, order - currentMarkerOrder)
      caption = `UP NEXT · #${order} (+${delta} pts)`
      tone = 'good'
    } else if (order !== undefined) {
      caption = `IN BUILD · #${order}`
      tone = 'warn'
    } else {
      caption = 'IN BUILD'
      tone = 'good'
    }
  } else {
    caption = 'NOT IN ACTIVE BUILD'
  }

  const detail =
    node.stats.slice(0, 3).join(' · ') ||
    (node.ascendancyName ? `${node.ascendancyName} Ascendancy` : undefined)

  return {
    hint: {
      name: node.name,
      caption,
      ...(node.icon ? { icon: node.icon } : {}),
      ...(tone ? { tone } : {}),
      ...(detail ? { detail } : {})
    },
    node,
    title
  }
}

/* ------------------------------------------------------------------ */
/* 4. Rare / Magic Gear OCR Mod Priority Matcher                       */
/* ------------------------------------------------------------------ */

/**
 * Evaluate visible OCR tooltip modifier lines for a hovered equipment base against
 * the active build slot's required & optional priority stats.
 */
export function evaluateOcrGearMods(
  baseName: string,
  target: Poe2GearItem,
  tooltipBodyLines: string[]
): OcrGearModEvaluation | null {
  const required = target.priority.required ?? []
  const optional = target.priority.optional ?? []
  if (required.length === 0 && optional.length === 0) return null

  const modLines: string[] = []
  for (const raw of tooltipBodyLines) {
    const cleaned = cleanOcrModLine(raw)
    if (cleaned.length < 5) continue
    if (NON_MOD_METADATA_RE.test(cleaned)) continue
    if (/^\d+(?:\.\d+)?%?$/.test(cleaned)) continue
    modLines.push(cleaned)
  }

  if (modLines.length === 0) return null

  const syntheticItem: ParsedEquipment = {
    kind: 'equipment',
    raw: modLines.join('\n'),
    itemClass: target.slotLabel,
    rarity: 'rare',
    name: baseName,
    baseType: baseName,
    slotCandidates: [target.slot],
    sockets: 0,
    runes: [],
    enchants: [],
    requirements: {},
    implicits: [],
    explicits: modLines,
    fractured: [],
    desecrated: [],
    corrupted: false
  }

  const matchedRequired: PriorityStat[] = []
  const missingRequired: PriorityStat[] = []
  for (const stat of required) {
    if (matchesPriorityStat(stat, syntheticItem, modLines)) matchedRequired.push(stat)
    else missingRequired.push(stat)
  }

  const matchedOptional: PriorityStat[] = []
  for (const stat of optional) {
    if (matchesPriorityStat(stat, syntheticItem, modLines)) matchedOptional.push(stat)
  }

  const matchedAll = [...matchedRequired, ...matchedOptional]
  const matchedCount = matchedAll.length
  if (matchedCount === 0 && missingRequired.length === 0) return null

  const parts: string[] = []
  if (matchedAll.length > 0) {
    parts.push(`✓ Matched: ${matchedAll.slice(0, 4).map(shortPriorityLabel).join(', ')}`)
  }
  if (missingRequired.length > 0) {
    parts.push(`Missing: ${missingRequired.slice(0, 3).map(shortPriorityLabel).join(', ')}`)
  }

  return {
    matchedRequired,
    missingRequired,
    matchedOptional,
    matchedCount,
    summary: parts.join(' · '),
    ...(matchedCount >= 2 ? { tone: 'good' as const } : {})
  }
}
