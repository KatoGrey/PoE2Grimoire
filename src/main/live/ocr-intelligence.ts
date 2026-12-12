// Pure OCR tooltip intelligence for Path of Exile 2 (Uncut Gems, Waystones, Passive Tree, Rare Gear).
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import { passiveRoute, type PassiveMarker } from '@shared/passive-route'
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

const MAX_SPECIALIZED_CURSOR_DIST = 220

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
  /^(?:(?:item\s+class|rarity|item\s+level|requirements?|quality(?:\s*\([^)]+\))?|sockets?|stack\s+size|waystone\s+tier|waystone\s+drop\s+chance|monster\s+level|area\s+level|revives?\s+available|item\s+quantity|item\s+rarity|monster\s+pack\s+size|magic\s+monsters|rare\s+monsters|delirium|physical\s+damage|elemental\s+damage|fire\s+damage|cold\s+damage|lightning\s+damage|chaos\s+damage|armour|evasion(?:\s+rating)?|energy\s+shield|block\s+chance|chance\s+to\s+block|attacks\s+per\s+second|critical\s+(?:hit|strike)\s+chance|weapon\s+range|reload\s+time|spirit|reservation|cost(?:\s+multiplier)?|cast\s+time|attack\s+time|charm\s+slots|note)\s*:|(?:requires?\s+level|requires?\s*:|recovers\s+|consumes\s+|lasts\s+|can\s+be\s+used\s+in|waystones?\s+can\s+only\s+be\s+used\s+once|right\s+click|left\s+click|shift\s+click|place\s+into|travel\s+to|cannot\s+use\s+this\s+item|hold\s+alt|click\s+to)|(?:corrupted|unidentified|mirrored)$)/i

const WAYSTONE_BODY_EVIDENCE_RE =
  /^(?:(?:waystone\s+tier|waystone\s+drop\s+chance|item\s+level|area\s+level|monster\s+level|revives?\s+available|item\s+quantity|item\s+rarity|monster\s+pack\s+size|magic\s+monsters|rare\s+monsters|delirium)\s*:|waystones?\s+can\s+only\s+be\s+used\s+once|(?:corrupted|unidentified|mirrored)$)/i

const ITEM_OR_GEM_TOOLTIP_RE =
  /^(?:item\s+level|item\s+class|rarity|quality(?:\s*\([^)]+\))?|cost(?:\s+multiplier)?|cast\s+time|attack\s+time|stack\s+size|waystone\s+tier|waystone\s+drop\s+chance|area\s+level|physical\s+damage|elemental\s+damage|fire\s+damage|cold\s+damage|lightning\s+damage|chaos\s+damage|armour|evasion(?:\s+rating)?|energy\s+shield|attacks\s+per\s+second|critical\s+(?:hit|strike)\s+chance|reload\s+time|sockets?|requirements?)\s*:|^requires?\s+level\b/i

const PASSIVE_STAT_HINT_RE =
  /(?:[+-]?\d+%?.*\b(?:increased|more|reduced|less|to\b|chance|gain|damage|life|mana|energy\s+shield|armour|evasion|resistance|speed|critical|spirit|skill|ailment|block|stun|leech|recoup|regenerat|curse|minion|aura|flask|charm|attribute|strength|dexterity|intelligence|accuracy|range|area|radius|projectile|duration|cooldown|effect|penetration|armour\s+break|exposure|shock|ignite|chill|freeze|bleed|poison|electrocute)|\b(?:notable|keystone|ascendancy|allocated|unallocated|distilled|anoint|cannot\s+be|always|instead|ignore|taken\s+from|counts?\s+as|converted\s+to|arcane\s+surge|onslaught|tailwind|rage)\b)/i

const PASSIVE_STOPWORDS = new Set([
  'with',
  'from',
  'your',
  'that',
  'this',
  'have',
  'more',
  'less',
  'when',
  'while',
  'into',
  'over',
  'than',
  'also',
  'each',
  'only',
  'been',
  'they',
  'them',
  'their',
  'will'
])

const DANGLING_MOD_END_RE =
  /\b(?:of|as|to|cannot|have|with|from|and|or|by|in|on|per|deal|gain|less|more|increased|reduced|extra|all|maximum|minimum|additional|fire|cold|lightning|chaos|physical|elemental|non-chaos|attack|spell|minion|melee|projectile|critical|chance)$/i

const NUMERIC_ALLOW_END_RE = /\b(?:deal|gain|reflect|penetrates|have|are|with|of|to|for|by)$/i

export interface PassiveLaneProgress {
  doneIds: Set<number>
  orderById: Map<number, number>
  stepsAwayById: Map<number, number>
  currentOrder: number
}

export interface PassiveRouteProgress {
  main: PassiveLaneProgress
  ascendancy: PassiveLaneProgress
}

export interface MatchPassiveNodeOptions {
  progress?: PassiveRouteProgress
  cachedLabelOnly?: boolean
}

export interface OcrUncutGemMatch {
  entry: ParsedUncutGem
  levelKnown: boolean
  title: TextLine
  bodyLines: TextLine[]
  distance: number
}

export interface OcrWaystoneResult {
  hint: InlayHint
  verdict: WaystoneVerdict
  waystone: ParsedWaystone
  title: TextLine
  distance: number
}

export interface OcrPassiveNodeResult {
  hint: InlayHint
  node: PassiveNodeView
  title: TextLine
  distance: number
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

function unionBoxes(title: TextLine, bodyLines: TextLine[]): Box {
  let minX = title.x
  let minY = title.y
  let maxX = title.x + title.width
  let maxY = title.y + title.height
  for (const l of bodyLines) {
    if (l.x < minX) minX = l.x
    if (l.y < minY) minY = l.y
    if (l.x + l.width > maxX) maxX = l.x + l.width
    if (l.y + l.height > maxY) maxY = l.y + l.height
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Collect OCR lines that sit inside the tooltip column below a detected header line.
 * Stops at a large vertical gap so stray UI or ground labels below a short tooltip never leak in.
 */
export function collectTooltipBodyLines(title: TextLine, lines: TextLine[]): TextLine[] {
  const cx = title.x + title.width / 2
  const halfW = Math.max(title.width * 1.45, title.height * 16, 260)
  const maxDown = Math.max(title.height * 30, 560)
  const maxGap = Math.max(48, title.height * 2.6)

  const candidates = lines
    .filter((l) => {
      if (l === title) return false
      if (l.y < title.y + title.height * 0.25 || l.y > title.y + maxDown) return false
      const lcx = l.x + l.width / 2
      return Math.abs(lcx - cx) <= halfW
    })
    .sort((a, b) => a.y - b.y || a.x - b.x)

  const collected: TextLine[] = []
  let prevBottom = title.y + title.height
  for (const l of candidates) {
    if (l.y - prevBottom > maxGap) break
    collected.push(l)
    prevBottom = Math.max(prevBottom, l.y + l.height)
  }
  return collected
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

function shouldJoinWrappedLine(prevText: string, currText: string, prevBox?: Box, currBox?: Box): boolean {
  if (prevBox && currBox) {
    const gap = currBox.y - (prevBox.y + prevBox.height)
    if (gap > Math.max(prevBox.height, currBox.height) * 1.45) return false
  }
  if (/^[a-z]/.test(currText)) return true
  if (!DANGLING_MOD_END_RE.test(prevText)) return false
  if (/^[+-]\d/.test(currText)) return false
  if (/^\d/.test(currText) && !NUMERIC_ALLOW_END_RE.test(prevText)) return false
  return true
}

/* ------------------------------------------------------------------ */
/* 1. Uncut Gem OCR Parser & Hint Builder                              */
/* ------------------------------------------------------------------ */

const UNCUT_TITLE_RE =
  /^uncut\s+(skill|support|spirit)\s+gem(?:\s+(?:\(?(?:level|lv\.?|tier)\s*:?\s*(\d{1,2}|iv|i{1,3}|v)\)?|(iv|i{1,3}|v)))?$/i

const UNCUT_BODY_LEVEL_RE =
  /^(?:(?:gem|support)\s+)?(?:level|lv\.?|tier)\s*:?\s*(\d{1,2}|iv|i{1,3}|v)(?:\s*\([^)]*\))?$|^\(\s*(?:level|lv\.?|tier)\s*:?\s*(\d{1,2}|iv|i{1,3}|v)\s*\)$/i

/**
 * Detect an Uncut Skill / Support / Spirit Gem tooltip near the cursor and extract
 * its gem level (1..20) or support tier (1..3) without confusing it with Item Level
 * or Requirements Level lines.
 */
export function parseOcrUncutGem(lines: TextLine[], cursor: Point): OcrUncutGemMatch | null {
  let best:
    | {
        title: TextLine
        bodyLines: TextLine[]
        uncutKind: ParsedUncutGem['uncutKind']
        inlineLevel?: number
        distance: number
      }
    | undefined

  for (const l of lines) {
    const stripped = stackLabel(l.text)?.name ?? l.text.trim()
    const normalized = stripped.replace(/\s+/g, ' ').trim()
    const m = UNCUT_TITLE_RE.exec(normalized)
    if (!m) continue
    const bodyLines = collectTooltipBodyLines(l, lines)
    const distance = distToBox(cursor, unionBoxes(l, bodyLines))
    if (distance > MAX_SPECIALIZED_CURSOR_DIST) continue
    const uncutKind = m[1].toLowerCase() as ParsedUncutGem['uncutKind']
    const inlineLevel = parseTierOrLevelNumber(m[2] ?? m[3] ?? '')
    if (!best || distance < best.distance) {
      best = { title: l, bodyLines, uncutKind, inlineLevel, distance }
    }
  }

  if (!best) return null

  const { title, bodyLines } = best
  let extractedLevel = best.inlineLevel

  if (extractedLevel === undefined) {
    for (const body of bodyLines) {
      const text = body.text.trim().replace(/\s+/g, ' ')
      // Stop before Requirements block so character Level requirements are never read as gem level.
      if (/^requirements?\b/i.test(text) || /^requires?\s+level\b/i.test(text)) break
      if (/^item\s+level\b/i.test(text)) continue
      const lm = UNCUT_BODY_LEVEL_RE.exec(text)
      if (!lm) continue
      const parsed = parseTierOrLevelNumber(lm[1] ?? lm[2] ?? '')
      if (parsed !== undefined) {
        extractedLevel = parsed
        break
      }
    }
  }

  const levelKnown = extractedLevel !== undefined
  const level = clampUncutLevel(best.uncutKind, extractedLevel)
  const displayKind =
    best.uncutKind === 'support' ? 'Support' : best.uncutKind === 'spirit' ? 'Spirit' : 'Skill'
  const name = `Uncut ${displayKind} Gem`

  const entry: ParsedUncutGem = {
    kind: 'uncut_gem',
    raw: [title.text, ...bodyLines.map((b) => b.text)].join('\n'),
    name,
    uncutKind: best.uncutKind,
    level
  }

  return { entry, levelKnown, title, bodyLines, distance: best.distance }
}

/** Turn a parsed OCR Uncut Gem match into an InlayHint backed by `adviseForGem`. */
export function buildOcrUncutGemHint(
  match: OcrUncutGemMatch,
  sheet: Poe2BuildSheet,
  opts: GemAdvisorOptions
): InlayHint {
  const { entry, levelKnown } = match
  const icon = opts.lookup.itemBase(entry.name).icon

  if (!levelKnown) {
    return {
      name: entry.name,
      caption: `${entry.name} · Hover tooltip for level`,
      ...(icon ? { icon } : {}),
      detail: 'Hover the full tooltip so the gem level or tier is visible.'
    }
  }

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

  const resolvedIcon = icon ?? top[0]?.icon

  return {
    name: title,
    caption,
    ...(resolvedIcon ? { icon: resolvedIcon } : {}),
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
  let best:
    | { title: TextLine; bodyLines: TextLine[]; tier: number; distance: number; isHeader: boolean }
    | undefined

  for (const l of lines) {
    const text = l.text.trim().replace(/\s+/g, ' ')
    const headerMatch = WAYSTONE_TITLE_RE.exec(text)
    const propMatch = !headerMatch ? WAYSTONE_TIER_LINE_RE.exec(text) : null
    const m = headerMatch ?? propMatch
    if (!m) continue
    const tier = Number.parseInt(m[1], 10)
    if (!Number.isFinite(tier) || tier < 1 || tier > 30) continue
    const bodyLines = collectTooltipBodyLines(l, lines)
    const distance = distToBox(cursor, unionBoxes(l, bodyLines))
    if (distance > MAX_SPECIALIZED_CURSOR_DIST) continue
    const isHeader = Boolean(headerMatch)
    if (
      !best ||
      (isHeader && !best.isHeader && Math.abs(distance - best.distance) < 120) ||
      (isHeader === best.isHeader && distance < best.distance) ||
      distance + 120 < best.distance
    ) {
      best = { title: l, bodyLines, tier, distance, isHeader }
    }
  }

  if (!best) return null

  const { title, bodyLines, tier, distance, isHeader } = best
  const name = `Waystone (Tier ${tier})`
  const unidentified = bodyLines.some((b) => /^unidentified$/i.test(b.text.trim()))

  if (unidentified) {
    const waystone: ParsedWaystone = {
      kind: 'waystone',
      raw: [title.text, ...bodyLines.map((b) => b.text)].join('\n'),
      name,
      baseType: name,
      rarity: 'rare',
      tier,
      corrupted: bodyLines.some((b) => /^corrupted$/i.test(b.text.trim())),
      mods: []
    }
    const verdict = checkWaystoneDanger(waystone, sheet, ee2Rules)
    return {
      hint: {
        name,
        caption: `UNIDENTIFIED · Tier ${tier}`,
        tone: 'warn',
        detail: 'Identify this Waystone before checking danger mods'
      },
      verdict,
      waystone,
      title,
      distance
    }
  }

  let hasBodyEvidence = !isHeader
  const mods: string[] = []
  let prevLine: TextLine | undefined

  for (const bl of bodyLines) {
    const cleaned = cleanOcrModLine(bl.text)
    if (cleaned.length < 3) continue
    if (WAYSTONE_BODY_EVIDENCE_RE.test(cleaned)) {
      hasBodyEvidence = true
      prevLine = undefined
      continue
    }
    if (WAYSTONE_TITLE_RE.test(cleaned) || WAYSTONE_TIER_LINE_RE.test(cleaned)) {
      hasBodyEvidence = true
      prevLine = undefined
      continue
    }
    if (NON_MOD_METADATA_RE.test(cleaned)) {
      prevLine = undefined
      continue
    }
    if (/^\d+(?:\.\d+)?%?$/.test(cleaned)) continue

    if (prevLine && mods.length > 0 && shouldJoinWrappedLine(mods[mods.length - 1], cleaned, prevLine, bl)) {
      hasBodyEvidence = true
      mods[mods.length - 1] = `${mods[mods.length - 1]} ${cleaned}`
      prevLine = bl
      continue
    }
    if (cleaned.length < 6) continue

    hasBodyEvidence = true
    mods.push(cleaned)
    prevLine = bl
  }

  // Never emit SAFE TO RUN on a bare ground "Waystone (Tier N)" label with no tooltip body.
  if (!hasBodyEvidence) return null

  const waystone: ParsedWaystone = {
    kind: 'waystone',
    raw: [title.text, ...bodyLines.map((b) => b.text)].join('\n'),
    name,
    baseType: name,
    rarity: mods.length >= 3 ? 'rare' : mods.length > 0 ? 'magic' : 'normal',
    tier,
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
    caption = `SAFE TO RUN · Tier ${tier}`
    detail =
      verdict.safeCount > 0
        ? `${verdict.safeCount} safe ${verdict.safeCount === 1 ? 'mod' : 'mods'} · No build dangers detected`
        : 'No dangerous modifiers detected'
  }

  return {
    hint: { name, caption, tone, detail },
    verdict,
    waystone,
    title,
    distance
  }
}

/* ------------------------------------------------------------------ */
/* 3. Passive Tree Route Progress & Node OCR Matcher                   */
/* ------------------------------------------------------------------ */

function buildLaneProgress(
  tree: PassiveTreeViewModel,
  level: number,
  bonus: number,
  marker: PassiveMarker | undefined,
  lane: 'main' | 'ascendancy'
): PassiveLaneProgress {
  const route = passiveRoute(tree, Number.isFinite(level) ? Math.trunc(level) : 1, bonus, marker, undefined, lane)
  const orderById = new Map<number, number>()
  for (const p of route.pointById.values()) orderById.set(p.id, p.order)
  const stepsAwayById = new Map<number, number>()
  route.upcoming.forEach((p, idx) => {
    if (!stepsAwayById.has(p.id)) stepsAwayById.set(p.id, idx + 1)
  })
  return {
    doneIds: route.done,
    orderById,
    stepsAwayById,
    currentOrder: route.current?.order ?? 0
  }
}

/**
 * Compute main + ascendancy passive route progress 1:1 with the Passive Companion
 * (honoring respecs, refunds, and separate main/ascendancy checkpoints).
 */
export function buildPassiveRouteProgress(
  tree: PassiveTreeViewModel,
  level: number,
  bonus = 0,
  mainMarker?: PassiveMarker,
  ascMarker?: PassiveMarker
): PassiveRouteProgress {
  return {
    main: buildLaneProgress(tree, level, bonus, mainMarker, 'main'),
    ascendancy: buildLaneProgress(tree, level, bonus, ascMarker, 'ascendancy')
  }
}

function isEligiblePassiveNode(node: PassiveNodeView): boolean {
  // Ascendancy notables have kind === 'notable' (with ascendancyName set).
  // kind === 'ascendancy' represents small ascendancy travel nodes and must be excluded.
  return node.kind === 'notable' || node.kind === 'keystone'
}

function significantKeywords(text: string): Set<string> {
  const out = new Set<string>()
  for (const w of text.toLowerCase().split(/[^a-z]+/)) {
    if (w.length >= 4 && !PASSIVE_STOPWORDS.has(w)) out.add(w)
  }
  return out
}

function hasPassiveTooltipStatLines(node: PassiveNodeView, bodyLines: TextLine[]): boolean {
  if (bodyLines.length === 0) return false
  // Reject tooltips containing item/gem-exclusive metadata.
  for (const bl of bodyLines) {
    if (ITEM_OR_GEM_TOOLTIP_RE.test(bl.text.trim())) return false
  }

  let hasStatLikeLine = false
  const nodeWords = significantKeywords(node.stats.join(' '))
  let matchedNodeKeyword = nodeWords.size === 0

  for (const bl of bodyLines) {
    const text = bl.text.trim()
    if (text.length < 5) continue
    if (PASSIVE_STAT_HINT_RE.test(text)) hasStatLikeLine = true
    if (!matchedNodeKeyword) {
      for (const w of significantKeywords(text)) {
        if (nodeWords.has(w)) {
          matchedNodeKeyword = true
          break
        }
      }
    }
  }

  return hasStatLikeLine && matchedNodeKeyword
}

/**
 * Match a hovered Notable or Keystone (including Ascendancy notables) in PoE 2's
 * passive tree against the active build's `PassiveTreeViewModel`.
 */
export function matchOcrPassiveNode(
  lines: TextLine[],
  cursor: Point,
  tree: PassiveTreeViewModel | null,
  currentMarkerOrder: number,
  anointPassiveName?: string,
  opts?: MatchPassiveNodeOptions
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
  const cachedLabelOnly = opts?.cachedLabelOnly === true
  let best:
    | { node: PassiveNodeView; title: TextLine; bodyLines: TextLine[]; distance: number; isAnoint: boolean }
    | undefined

  for (const l of lines) {
    const key = marketKey(l.text)
    if (key.length < 4) continue
    const node = byKey.get(key)
    if (!node) continue
    const bodyLines = collectTooltipBodyLines(l, lines)
    const distance = distToBox(cursor, unionBoxes(l, bodyLines))
    if (distance > MAX_SPECIALIZED_CURSOR_DIST) continue
    const isAnoint = Boolean(anointKey && key === anointKey)

    if (cachedLabelOnly) {
      if (!node.taken && !isAnoint) continue
    } else {
      // Full-frame OCR always requires passive stat-line confirmation + zero item/gem metadata.
      if (!hasPassiveTooltipStatLines(node, bodyLines)) continue
    }

    if (!best || distance < best.distance) {
      best = { node, title: l, bodyLines, distance, isAnoint }
    }
  }

  if (!best) return null

  const { node, title, distance, isAnoint } = best
  let caption: string
  let tone: InlayHint['tone']

  if (isAnoint) {
    caption = 'AMULET ANOINT TARGET'
    tone = 'good'
  } else if (opts?.progress) {
    const lane = node.ascendancyName ? opts.progress.ascendancy : opts.progress.main
    const routeOrder = lane.orderById.get(node.id)
    const isDone = lane.doneIds.has(node.id)
    const stepsAway = lane.stepsAwayById.get(node.id)

    if (isDone && routeOrder !== undefined) {
      caption = `ALREADY TAKEN · #${routeOrder}`
      tone = 'good'
    } else if (stepsAway !== undefined && routeOrder !== undefined) {
      if (stepsAway <= 8) {
        caption = `UP NEXT · #${routeOrder} (+${stepsAway} pts)`
        tone = 'good'
      } else {
        caption = `IN BUILD · #${routeOrder}`
        tone = 'warn'
      }
    } else if (node.taken) {
      caption = routeOrder !== undefined ? `IN BUILD · #${routeOrder}` : 'IN BUILD'
      tone = 'warn'
    } else {
      caption = 'NOT IN ACTIVE BUILD'
    }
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
    title,
    distance
  }
}

/* ------------------------------------------------------------------ */
/* 4. Rare / Magic Gear OCR Mod Priority Matcher                       */
/* ------------------------------------------------------------------ */

const SPIRIT_HEADER_RE = /^spirit\s*:\s*(\d+)\b/i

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

  let headerSpirit: number | undefined
  const modLines: string[] = []

  for (const raw of tooltipBodyLines) {
    const cleaned = cleanOcrModLine(raw)
    if (cleaned.length < 3) continue

    // Parse Sceptre/base Spirit header (e.g. "Spirit: 100") before filtering metadata.
    const spiritMatch = SPIRIT_HEADER_RE.exec(cleaned)
    if (spiritMatch) {
      const val = Number.parseInt(spiritMatch[1], 10)
      if (Number.isFinite(val) && val > 0) headerSpirit = (headerSpirit ?? 0) + val
      continue
    }

    if (NON_MOD_METADATA_RE.test(cleaned)) continue
    if (/^\d+(?:\.\d+)?%?$/.test(cleaned)) continue

    if (modLines.length > 0 && shouldJoinWrappedLine(modLines[modLines.length - 1], cleaned)) {
      modLines[modLines.length - 1] = `${modLines[modLines.length - 1]} ${cleaned}`
      continue
    }
    if (cleaned.length < 5) continue
    modLines.push(cleaned)
  }

  if (modLines.length === 0 && !headerSpirit) return null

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
    corrupted: false,
    ...(headerSpirit !== undefined ? { spirit: headerSpirit } : {})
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
