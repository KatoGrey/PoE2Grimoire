// Pure One-Click Friend Share Bundle (`.poe2grimoire.json`) creation, validation, and sanitization.
// Zero Node or Electron runtime imports so main and renderer can share it cleanly.

import { z } from 'zod'
import { parseMaxrollPoe2Url } from './maxroll-url'
import { sanitizeMarkers, type PassiveMarker } from './passive-route'
import type { Poe2PlannerProfile } from './poe2-types'
import { readGearChecks } from './gear-progress'
import { POE2_ACCENTS, type GuideDoc, type LibraryEntry, type Poe2Accent, type TocItem } from './types'

export const MAX_SHARE_BUNDLE_BYTES = 4 * 1024 * 1024

const SAFE_KEY_RE = /^(?:guide|planner|native|pob2):[a-z0-9_-]{1,120}$/i

const ACCENT_SET = new Set<string>(POE2_ACCENTS)

export interface FriendShareProgress {
  customName?: string
  notes: string
  variant: number
  skillStep?: number
  skillStepsByVariant?: Record<number, number>
  passiveBonus?: number
  passiveMarkers?: Record<number, PassiveMarker>
  ascendancyMarkers?: Record<number, PassiveMarker>
  checkedGear: Record<string, boolean>
  checkedGems: Record<string, boolean>
  checkedQuests?: Record<string, boolean>
}

export interface FriendShareBundle {
  app: 'PoE2Grimoire'
  kind: 'friend-share'
  version: 1
  appVersion: string
  sharedAt: string
  doc: GuideDoc
  progress: FriendShareProgress
  accent?: Poe2Accent
  league?: string
}

const EnvelopeSchema = z.object({
  app: z.literal('PoE2Grimoire'),
  kind: z.literal('friend-share'),
  version: z.literal(1),
  appVersion: z.string().max(40).optional(),
  sharedAt: z.string().max(64).optional(),
  doc: z.record(z.string(), z.unknown()),
  progress: z.record(z.string(), z.unknown()).optional(),
  accent: z.string().optional(),
  league: z.string().optional()
})

function validIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((t): t is string => typeof t === 'string' && t.trim() !== '')
    .map((t) => t.trim().slice(0, 60))
    .slice(0, 32)
}

function sanitizeToc(raw: unknown): TocItem[] {
  if (!Array.isArray(raw)) return []
  const out: TocItem[] = []
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Partial<TocItem>
    if (typeof rec.id === 'string' && typeof rec.title === 'string') {
      out.push({ id: rec.id.slice(0, 120), title: rec.title.slice(0, 200) })
    }
  }
  return out
}

function sanitizeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!/^https:\/\/[^\s]+$/i.test(trimmed)) return undefined
  return trimmed
}

function sanitizeLeague(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 80) return undefined
  // Reject anything resembling a file path or URL
  if (/[\\/:]/.test(trimmed)) return undefined
  return trimmed
}

function sanitizeAccent(raw: unknown): Poe2Accent | undefined {
  if (typeof raw !== 'string') return undefined
  return ACCENT_SET.has(raw) ? (raw as Poe2Accent) : undefined
}

function sanitizeStepsByVariant(raw: unknown): Record<number, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const steps: Record<number, number> = {}
  for (const [k, v] of Object.entries(raw)) {
    const variant = Number(k)
    if (validIndex(variant) && String(variant) === k && validIndex(v)) {
      steps[variant] = v
    }
  }
  return Object.keys(steps).length > 0 ? steps : undefined
}

function sanitizeBoolMap(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  let count = 0
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 2000) break
    if (v !== true) continue
    if (!k || k.length > 160) continue
    if (Object.hasOwn(Object.prototype, k)) continue
    out[k] = true
    count++
  }
  return out
}

// Keep the authored build data. Never include the originating app's surrounding
// profile metadata, private backups or cached web page sections.
const rows = z.array(z.looseObject({})).optional()
const variantSchema = z.looseObject({
  name: z.string().optional(),
  equipment: z.looseObject({ variants: rows }).nullish(),
  passives: z.looseObject({ variants: rows }).nullish(),
  skills: z.looseObject({ steps: rows }).nullish()
})
const sharedProfile = z.object({
  id: z.string(),
  name: z.string(),
  class: z.string().nullish(),
  ascendancy: z.string().nullish(),
  date: z.string().nullish(),
  patch: z.string().nullish(),
  category: z.string().nullish(),
  data: z.object({
    profiles: z.array(variantSchema),
    items: z.record(z.string(), z.unknown()).default({}),
    activeProfile: z.number().optional(),
    lootfilterLinks: z.array(z.unknown()).optional(),
    globalNotes: z.unknown().optional(),
    noteLists: z.unknown().optional()
  })
})

/**
 * Strictly sanitize a GuideDoc for friend sharing (supports `guide:`, `planner:`, `native:`, and `pob2:` keys).
 * Strips all unexpected fields, local paths, and unsafe URLs.
 */
export function sanitizeSharedGuideDoc(raw: unknown): GuideDoc | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>

  const key = typeof r.key === 'string' ? r.key.trim() : ''
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, 160) : ''
  const rawUrl = typeof r.url === 'string' ? r.url.trim() : ''
  if (!key || !SAFE_KEY_RE.test(key) || !title) return null

  const isLocalKey = key.startsWith('native:') || key.startsWith('pob2:')
  let url = ''
  if (rawUrl) {
    const parsedUrl = parseMaxrollPoe2Url(rawUrl)
    if (!parsedUrl || parsedUrl.kind === 'other') return null
    const base = 'https://maxroll.gg/poe2/'
    url = parsedUrl.kind === 'guide'
      ? base + 'build-guides/' + parsedUrl.slug
      : base + 'planner/' + parsedUrl.id + (parsedUrl.variant != null ? '#' + (parsedUrl.variant + 1) : '')
  } else if (!isLocalKey) {
    return null
  }

  const doc: GuideDoc = {
    key,
    url,
    title,
    tags: sanitizeTags(r.tags),
    toc: sanitizeToc(r.toc),
    capturedAt: typeof r.capturedAt === 'number' && Number.isFinite(r.capturedAt) ? r.capturedAt : Date.now(),
    source: r.source === 'import' ? 'import' : 'page'
  }

  if (typeof r.slug === 'string' && r.slug.trim()) doc.slug = r.slug.trim().slice(0, 120)
  if (typeof r.className === 'string' && r.className.trim()) doc.className = r.className.trim().slice(0, 40)
  if (typeof r.ascendancy === 'string' && r.ascendancy.trim()) doc.ascendancy = r.ascendancy.trim().slice(0, 60)
  const hero = sanitizeHttpsUrl(r.heroImage)
  if (hero) doc.heroImage = hero
  if (typeof r.updated === 'string' && r.updated.trim()) doc.updated = r.updated.trim().slice(0, 60)
  if (typeof r.author === 'string' && r.author.trim()) doc.author = r.author.trim().slice(0, 80)
  if (typeof r.patch === 'string' && r.patch.trim()) doc.patch = r.patch.trim().slice(0, 32)
  if (typeof r.plannerId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.plannerId.trim())) {
    doc.plannerId = r.plannerId.trim()
  }
  if (typeof r.defaultVariant === 'number' && Number.isFinite(r.defaultVariant)) {
    doc.defaultVariant = Math.max(0, Math.trunc(r.defaultVariant))
  }
  if (typeof r.nativeCode === 'string' && r.nativeCode.length > 0 && r.nativeCode.length <= 2 * 1024 * 1024) {
    doc.nativeCode = r.nativeCode
  }
  if (r.profile != null) {
    const parsed = sharedProfile.safeParse(r.profile)
    if (!parsed.success) return null
    doc.profile = parsed.data as Poe2PlannerProfile
  }
  if (isLocalKey && !doc.profile && !doc.nativeCode) return null
  if (doc.nativeCode && !key.startsWith('native:')) return null
  return doc
}

function sanitizeProgress(raw: unknown): FriendShareProgress {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const variant = validIndex(r.variant) ? r.variant : 0
  const skillStep = validIndex(r.skillStep) ? r.skillStep : undefined
  const skillStepsByVariant = sanitizeStepsByVariant(r.skillStepsByVariant)
  const passiveBonus =
    typeof r.passiveBonus === 'number' && Number.isInteger(r.passiveBonus)
      ? Math.max(-99, Math.min(80, r.passiveBonus))
      : undefined
  const passiveMarkers = r.passiveMarkers ? sanitizeMarkers(r.passiveMarkers) : undefined
  const ascendancyMarkers = r.ascendancyMarkers ? sanitizeMarkers(r.ascendancyMarkers) : undefined
  const checkedGear = readGearChecks(sanitizeBoolMap(r.checkedGear))
  const checkedGems = sanitizeBoolMap(r.checkedGems)
  const checkedQuests = r.checkedQuests ? sanitizeBoolMap(r.checkedQuests) : undefined
  const notes = typeof r.notes === 'string' ? r.notes.slice(0, 4000) : ''
  const customName =
    typeof r.customName === 'string' && r.customName.trim()
      ? r.customName.trim().slice(0, 120)
      : undefined

  return {
    ...(customName ? { customName } : {}),
    notes,
    variant,
    ...(skillStep !== undefined ? { skillStep } : {}),
    ...(skillStepsByVariant ? { skillStepsByVariant } : {}),
    ...(passiveBonus !== undefined ? { passiveBonus } : {}),
    ...(passiveMarkers && Object.keys(passiveMarkers).length > 0 ? { passiveMarkers } : {}),
    ...(ascendancyMarkers && Object.keys(ascendancyMarkers).length > 0 ? { ascendancyMarkers } : {}),
    checkedGear,
    checkedGems,
    ...(checkedQuests && Object.keys(checkedQuests).length > 0 ? { checkedQuests } : {})
  }
}

/**
 * Create a clean, privacy-safe Friend Share Bundle for a single build, stripping all
 * local PC paths, EE2 config paths, and private character/window metadata.
 */
export function createFriendShareBundle(opts: {
  doc: GuideDoc
  entry: LibraryEntry
  accent?: Poe2Accent
  league?: string
  appVersion: string
  includeProgress?: boolean
}): FriendShareBundle {
  const sanitizedDoc = sanitizeSharedGuideDoc(opts.doc)
  if (!sanitizedDoc) {
    throw new Error('This build cannot be exported as a share bundle.')
  }

  const progress = sanitizeProgress(opts.includeProgress ? {
    customName: opts.entry.customName,
    notes: opts.entry.notes,
    variant: opts.entry.variant,
    skillStep: opts.entry.skillStep,
    skillStepsByVariant: opts.entry.skillStepsByVariant,
    passiveBonus: opts.entry.passiveBonus,
    passiveMarkers: opts.entry.passiveMarkers,
    ascendancyMarkers: opts.entry.ascendancyMarkers,
    checkedGear: opts.entry.checkedGear,
    checkedGems: opts.entry.checkedGems,
    checkedQuests: opts.entry.checkedQuests
  } : { variant: opts.entry.variant })

  const accent = sanitizeAccent(opts.accent)
  const league = sanitizeLeague(opts.league)

  return {
    app: 'PoE2Grimoire',
    kind: 'friend-share',
    version: 1,
    appVersion: String(opts.appVersion || '0.0.0').slice(0, 40),
    sharedAt: new Date().toISOString(),
    doc: sanitizedDoc,
    progress,
    ...(accent ? { accent } : {}),
    ...(league ? { league } : {})
  }
}

/**
 * Validate and sanitize a `.poe2grimoire.json` Friend Share Bundle string (max 4 MiB).
 */
export function parseFriendShareBundle(raw: string): FriendShareBundle {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('Share bundle file is empty.')
  }
  const bytes = new TextEncoder().encode(raw).byteLength
  if (bytes > MAX_SHARE_BUNDLE_BYTES) {
    throw new Error('Share bundle exceeds the 4 MiB safety limit.')
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(raw)
  } catch {
    throw new Error('That file is not valid JSON.')
  }

  const envelope = EnvelopeSchema.safeParse(parsedJson)
  if (!envelope.success) {
    throw new Error('That file is not a valid PoE2Grimoire v1 friend share bundle.')
  }

  const doc = sanitizeSharedGuideDoc(envelope.data.doc)
  if (!doc) {
    throw new Error('The shared build contains an invalid key or unsupported URL.')
  }

  const progress = sanitizeProgress(envelope.data.progress)
  const accent = sanitizeAccent(envelope.data.accent)
  const league = sanitizeLeague(envelope.data.league)

  return {
    app: 'PoE2Grimoire',
    kind: 'friend-share',
    version: 1,
    appVersion: envelope.data.appVersion ?? '0.0.0',
    sharedAt: envelope.data.sharedAt ?? new Date().toISOString(),
    doc,
    progress,
    ...(accent ? { accent } : {}),
    ...(league ? { league } : {})
  }
}

export function serializeFriendShareBundle(bundle: FriendShareBundle): string {
  const raw = JSON.stringify(bundle)
  if (new TextEncoder().encode(raw).byteLength > MAX_SHARE_BUNDLE_BYTES) {
    throw new Error('This build is too large for a 4 MiB friend share file.')
  }
  return raw
}

export function shareBundleSlug(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return slug || 'poe2-build'
}
