import { existsSync, mkdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import { manualSkillStep } from '@shared/skill-selection'
import { migrateGearEntry, readGearChecks, setGearCheck } from '@shared/gear-progress'
import { sanitizeMarkers } from '@shared/passive-route'
import type { GearSlotKey, Poe2BuildVariantRef, Poe2PlannerProfile } from '@shared/poe2-types'
import type { GuideDoc, LibraryEntry, TocItem } from '@shared/types'
import type { NativeImport } from './build/native-import'
import { resolvePoe2Ascendancy } from './gamedata/lookup'
import { canonicalGemCheckKey, canonicalGemChecks } from './maxroll/preview-gems'
import { dataDir } from './paths'
import { JsonStore, readJson, writeJson } from './store'

export interface RemovedLibraryItem {
  entry: LibraryEntry
  doc?: GuideDoc
  index: number
}

// Keep inactive progress in the backed-up guide file. Only the active planner's
// checks belong in LibraryEntry, which is sent to each overlay window.
type PlannerProgress = Pick<LibraryEntry,
  'variant' | 'skillStepsByVariant' | 'checkedGear' | 'checkedGems' | 'passiveMarkers' | 'ascendancyMarkers'
>
type StoredGuideDoc = GuideDoc & { plannerProgressById?: Record<string, PlannerProgress> }

/** Extract visible planner variants from a captured PoE 2 GuideDoc. */
export function visibleVariants(doc: GuideDoc): Poe2BuildVariantRef[] {
  const profiles = doc.profile?.data?.profiles ?? []
  if (profiles.length === 0) return []

  const visible: Poe2BuildVariantRef[] = []
  profiles.forEach((p, index) => {
    if (p.hidden === true) return
    const rawAsc = typeof p.ascendancy === 'string' ? p.ascendancy : typeof p.class === 'string' ? p.class : undefined
    const asc = rawAsc ? resolvePoe2Ascendancy(rawAsc).ascendancy : undefined
    const ref: Poe2BuildVariantRef = {
      index,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `Variant ${index + 1}`
    }
    if (typeof p.level === 'number' && Number.isFinite(p.level)) ref.level = p.level
    if (asc) ref.ascendancy = asc
    visible.push(ref)
  })

  if (visible.length > 0) return visible
  return profiles.map((p, index) => ({
    index,
    name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `Variant ${index + 1}`,
    ...(typeof p.level === 'number' && Number.isFinite(p.level) ? { level: p.level } : {})
  }))
}

function sanitizeTags(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === 'string') : []
}

function sanitizeToc(raw: unknown): TocItem[] {
  if (!Array.isArray(raw)) return []
  const out: TocItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<TocItem>
    if (typeof rec.id === 'string' && typeof rec.title === 'string') {
      out.push({ id: rec.id, title: rec.title })
    }
  }
  return out
}

/**
 * Validate and sanitize a GuideDoc loaded from an untrusted or hand-edited backup file.
 * Returns `null` if required identity fields (`key`, `title`, or valid Maxroll PoE 2 `url`) are missing/invalid.
 */
export function sanitizeImportedDoc(raw: unknown): GuideDoc | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>

  const key = typeof r.key === 'string' ? r.key.trim() : ''
  const title = typeof r.title === 'string' ? r.title.trim() : ''
  const url = typeof r.url === 'string' ? r.url.trim() : ''
  const isPob2Key = /^pob2:[a-z0-9_-]+$/i.test(key)
  if (!key || !title || (!url && !isPob2Key)) return null

  if (url) {
    const parsedUrl = parseMaxrollPoe2Url(url)
    if (!parsedUrl || parsedUrl.kind === 'other') return null
  }

  const doc: StoredGuideDoc = {
    key,
    url,
    title,
    tags: sanitizeTags(r.tags),
    toc: sanitizeToc(r.toc),
    capturedAt: typeof r.capturedAt === 'number' && Number.isFinite(r.capturedAt) ? r.capturedAt : Date.now(),
    source: r.source === 'import' ? 'import' : 'page'
  }

  if (typeof r.slug === 'string' && r.slug.trim()) doc.slug = r.slug.trim()
  if (typeof r.className === 'string' && r.className.trim()) doc.className = r.className.trim()
  if (typeof r.ascendancy === 'string' && r.ascendancy.trim()) doc.ascendancy = r.ascendancy.trim()
  if (typeof r.heroImage === 'string' && r.heroImage.trim()) doc.heroImage = r.heroImage.trim()
  if (typeof r.updated === 'string' && r.updated.trim()) doc.updated = r.updated.trim()
  if (typeof r.author === 'string' && r.author.trim()) doc.author = r.author.trim()
  if (typeof r.patch === 'string' && r.patch.trim()) doc.patch = r.patch.trim()
  if (typeof r.plannerId === 'string' && r.plannerId.trim()) doc.plannerId = r.plannerId.trim()
  if (typeof r.defaultVariant === 'number' && Number.isFinite(r.defaultVariant)) {
    doc.defaultVariant = Math.max(0, Math.trunc(r.defaultVariant))
  }
  if (r.profile && typeof r.profile === 'object' && !Array.isArray(r.profile)) {
    doc.profile = r.profile as Poe2PlannerProfile
  }
  const archived = sanitizePlannerProgress(r.plannerProgressById)
  if (archived) doc.plannerProgressById = archived
  if (Array.isArray(r.guideSections)) {
    const sections: Array<{ id: string; title: string; text: string }> = []
    for (const s of r.guideSections) {
      if (!s || typeof s !== 'object') continue
      const rec = s as { id?: unknown; title?: unknown; text?: unknown }
      if (typeof rec.id === 'string' && typeof rec.title === 'string' && typeof rec.text === 'string') {
        sections.push({ id: rec.id, title: rec.title, text: rec.text })
      }
    }
    if (sections.length > 0) doc.guideSections = sections
  }

  return doc
}

function validIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function sanitizedSteps(raw: unknown): Record<number, number> {
  const steps: Record<number, number> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return steps
  for (const [key, step] of Object.entries(raw)) {
    const variant = Number(key)
    if (validIndex(variant) && String(variant) === key && validIndex(step)) steps[variant] = step
  }
  return steps
}

function sanitizePlannerProgress(raw: unknown): StoredGuideDoc['plannerProgressById'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const checks = (value: unknown): Record<string, boolean> =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter(([, checked]) => typeof checked === 'boolean'))
      : {}
  const output: Record<string, PlannerProgress> = {}
  for (const [id, item] of Object.entries(raw)) {
    if (!/^[A-Za-z0-9]+$/.test(id) || !item || !validIndex(item.variant)) continue
    output[id] = {
      variant: item.variant,
      skillStepsByVariant: sanitizedSteps(item.skillStepsByVariant),
      checkedGear: readGearChecks(item.checkedGear),
      checkedGems: canonicalGemChecks(checks(item.checkedGems)),
      passiveMarkers: sanitizeMarkers(item.passiveMarkers),
      ascendancyMarkers: sanitizeMarkers(item.ascendancyMarkers)
    }
  }
  return Object.keys(output).length ? output : undefined
}

/** Preserve a legacy selection before leaving its variant or editing a different one. */
function savedSteps(entry: LibraryEntry): Record<number, number> {
  const steps = { ...entry.skillStepsByVariant }
  const step = manualSkillStep(entry, entry.variant)
  if (step !== undefined) steps[entry.variant] = step
  return steps
}

function hasVariant(entry: LibraryEntry, variant: number) {
  return validIndex(variant) && (entry.variants.length === 0
    ? variant === entry.variant
    : entry.variants.some(v => v.index === variant))
}

function normalizeLoadedEntry(raw: LibraryEntry): LibraryEntry {
  const variant = validIndex(raw.variant) ? raw.variant : 0
  const steps = raw.skillStepsByVariant === undefined ? undefined : sanitizedSteps(raw.skillStepsByVariant)
  const entry: LibraryEntry = {
    ...raw,
    tags: sanitizeTags(raw.tags),
    ...(raw.passiveMarkers !== undefined ? { passiveMarkers: sanitizeMarkers(raw.passiveMarkers) } : {}),
    ...(raw.ascendancyMarkers !== undefined ? { ascendancyMarkers: sanitizeMarkers(raw.ascendancyMarkers) } : {}),
    variants: Array.isArray(raw.variants) ? raw.variants.filter(v => validIndex(v?.index)) : [],
    variant,
    skillStepsByVariant: steps,
    skillStep: manualSkillStep({ ...raw, variant, skillStepsByVariant: steps }, variant),
    checkedGear: readGearChecks(raw.checkedGear),
    checkedGems: raw.checkedGems && typeof raw.checkedGems === 'object' ? canonicalGemChecks(raw.checkedGems) : {},
    ...(raw.checkedQuests && typeof raw.checkedQuests === 'object' ? { checkedQuests: raw.checkedQuests } : {}),
    notes: typeof raw.notes === 'string' ? raw.notes : ''
  }
  if (!hasVariant(entry, variant)) {
    entry.skillStepsByVariant = savedSteps(entry)
    entry.variant = entry.variants[0].index
    entry.skillStep = entry.skillStepsByVariant[entry.variant]
  }
  return entry
}

function mergePreservingProfile(prev: GuideDoc | undefined, doc: GuideDoc): GuideDoc {
  // A refreshed guide may link a replacement planner before its own payload
  // arrives. Preserve a cached profile only when its identity is consistent.
  if (prev?.profile && !doc.profile) {
    const previousId = prev.plannerId ?? prev.profile.id
    if (previousId !== prev.profile.id || (doc.plannerId && doc.plannerId !== previousId)) return doc
    return {
      ...doc,
      profile: prev.profile,
      plannerId: prev.plannerId ?? doc.plannerId,
      defaultVariant: prev.defaultVariant ?? doc.defaultVariant
    }
  }
  return doc
}

/** A replacement can arrive in one capture or as a link followed by a profile.
 * Save the old progress on the ID change and restore it only upon attachment. */
function switchPlanner(
  entry: LibraryEntry, previous: StoredGuideDoc | undefined, incoming: StoredGuideDoc
): { entry: LibraryEntry; doc: StoredGuideDoc } {
  const oldId = previous?.profile?.id || previous?.plannerId
  const newId = incoming.profile?.id || incoming.plannerId
  const changed = oldId && newId && oldId !== newId
  const archive = { ...previous?.plannerProgressById }
  if (changed && entry.hasBuild) {
    const { variant, checkedGear, checkedGems, passiveMarkers, ascendancyMarkers } = entry
    const skillStepsByVariant = savedSteps(entry)
    const progress = { checkedGear, checkedGems, passiveMarkers, ascendancyMarkers, skillStepsByVariant }
    const initial = previous?.defaultVariant ?? entry.variants[0]?.index ?? 0
    if (variant !== initial || Object.values(progress).some((v) => v && Object.keys(v).length)) {
      archive[oldId] = { variant, ...progress }
    }
  }
  const restore = newId && incoming.profile && (changed || !entry.hasBuild) && Object.hasOwn(archive, newId)
    ? archive[newId] : undefined
  if (restore && newId) delete archive[newId]
  const doc = { ...incoming }
  if (Object.keys(archive).length) doc.plannerProgressById = archive
  else delete doc.plannerProgressById
  if (!changed && !restore) return { entry, doc }
  // Notes, custom names, quest rewards and bonus points belong to the guide.
  const variant = restore?.variant ?? doc.defaultVariant ?? 0
  return {
    doc,
    entry: {
      ...entry,
      hasBuild: !!restore,
      variant,
      skillStep: restore?.skillStepsByVariant?.[variant],
      skillStepsByVariant: restore?.skillStepsByVariant,
      checkedGear: restore?.checkedGear ?? {},
      checkedGems: restore?.checkedGems ?? {},
      passiveMarkers: restore?.passiveMarkers,
      ascendancyMarkers: restore?.ascendancyMarkers
    }
  }
}

// A node may appear in multiple level bands. Count it only once when checking
// whether re-importing the same native file would discard resolved passives.
function nativeNodeCount(doc: GuideDoc): number {
  const nodes = new Set<number>()
  for (const band of doc.profile?.data.profiles[0]?.passives?.variants ?? []) {
    for (const point of band.history ?? []) {
      const id = typeof point === 'number' ? point : point.id
      if (validIndex(id)) nodes.add(id)
    }
  }
  return nodes.size
}

/** Saved Path of Exile 2 build guides plus captured GuideDocs persisted under the user data folder. */
export class Library {
  private readonly dir: string
  private readonly guidesDir: string
  private readonly store: JsonStore<LibraryEntry[]>
  private gearResolver?: Parameters<typeof migrateGearEntry>[1]
  private readonly docs = new Map<string, GuideDoc>()
  /** Guides captured while browsing Maxroll but not (yet) saved to the library. */
  private readonly seen = new Map<string, GuideDoc>()

  constructor(baseDir?: string) {
    this.dir = baseDir ?? dataDir()
    this.guidesDir = join(this.dir, 'guides')
    mkdirSync(this.guidesDir, { recursive: true })
    this.store = new JsonStore<LibraryEntry[]>(join(this.dir, 'library.json'), [])
    this.store.value = Array.isArray(this.store.value)
      ? this.store.value.filter((e): e is LibraryEntry => Boolean(e && typeof e.key === 'string')).map(normalizeLoadedEntry)
      : []
  }

  private fileFor(key: string): string {
    return join(this.guidesDir, `${key.replace(/[^a-z0-9_-]+/gi, '_')}.json`)
  }

  list(): LibraryEntry[] {
    return this.store.value
  }

  has(key: string): boolean {
    return this.store.value.some((e) => e.key === key)
  }

  entry(key: string): LibraryEntry | undefined {
    return this.store.value.find((e) => e.key === key)
  }

  doc(key: string): GuideDoc | undefined {
    const cached = this.docs.get(key) ?? this.seen.get(key)
    if (cached) return cached
    const file = this.fileFor(key)
    if (!existsSync(file)) return undefined
    const loaded = readJson<GuideDoc | null>(file, null)
    if (loaded) this.docs.set(key, loaded)
    return loaded ?? undefined
  }

  seenDoc(key: string): GuideDoc | undefined {
    return this.seen.get(key)
  }

  /** Return all currently known GuideDocs (saved + seen) whose `plannerId` matches. */
  docsByPlannerId(plannerId: string): GuideDoc[] {
    const out: GuideDoc[] = []
    const added = new Set<string>()
    for (const entry of this.store.value) {
      const d = this.doc(entry.key)
      if (d && d.plannerId === plannerId) {
        out.push(d)
        added.add(d.key)
      }
    }
    for (const d of this.seen.values()) {
      if (d.plannerId === plannerId && !added.has(d.key)) {
        out.push(d)
      }
    }
    return out
  }

  /** Remember a freshly captured guide. Updates the saved copy if already in the library. */
  capture(doc: GuideDoc): { added: boolean; updated: boolean } {
    if (this.has(doc.key)) {
      this.add(doc)
      return { added: false, updated: true }
    }
    const mergedSeen = mergePreservingProfile(this.seen.get(doc.key), doc)
    this.seen.set(mergedSeen.key, mergedSeen)
    return { added: false, updated: false }
  }

  addNative(result: NativeImport): NativeImport {
    const previous = this.has(result.doc.key) ? this.doc(result.doc.key) : undefined
    if (previous?.nativeCode) {
      const count = nativeNodeCount(previous)
      if (count > nativeNodeCount(result.doc)) {
        return {
          doc: previous,
          mappedPassives: count,
          warnings: ['Kept your saved build because fewer passives matched. Refresh tree data to try again.']
        }
      }
    }
    this.add(result.doc)
    return result
  }

  /** Add a captured or imported guide to the library (or refresh it if already present). */
  add(doc: GuideDoc): LibraryEntry {
    const previous = this.doc(doc.key)
    const incoming = mergePreservingProfile(previous, doc)
    const current = this.entry(doc.key)
    const { doc: merged, entry: existing } = current
      ? switchPlanner(current, previous, incoming)
      : { doc: incoming, entry: undefined }
    this.docs.set(merged.key, merged)
    this.seen.delete(merged.key)
    writeJson(this.fileFor(merged.key), merged)

    if (existing) {
      const refreshed = this.refreshEntry(existing, merged)
      const next = this.gearResolver ? migrateGearEntry(refreshed, this.gearResolver) : refreshed
      this.store.update((list) => list.map((e) => (e.key === merged.key ? next : e)))
      return next
    }

    const base: LibraryEntry = {
      key: merged.key,
      title: merged.title,
      tags: [],
      url: merged.url,
      hasBuild: false,
      variants: [],
      variant: merged.defaultVariant ?? 0,
      checkedGear: {},
      checkedGems: {},
      checkedQuests: {},
      notes: '',
      addedAt: Date.now(),
      capturedAt: merged.capturedAt
    }
    const entry = this.refreshEntry(base, merged)
    this.store.update((list) => [entry, ...list])
    return entry
  }

  remove(key: string): RemovedLibraryItem | undefined {
    const index = this.store.value.findIndex((e) => e.key === key)
    if (index < 0) return undefined
    const entry = this.store.value[index]
    const doc = this.doc(key)
    this.store.update((list) => list.filter((e) => e.key !== key))
    this.docs.delete(key)
    if (doc) this.seen.set(key, doc)
    try {
      unlinkSync(this.fileFor(key))
    } catch {
      /* already removed */
    }
    return { entry, doc, index }
  }

  restore(removed: RemovedLibraryItem, index?: number): void {
    if (this.has(removed.entry.key)) return
    if (removed.doc) {
      this.docs.set(removed.entry.key, removed.doc)
      this.seen.delete(removed.entry.key)
      writeJson(this.fileFor(removed.entry.key), removed.doc)
    }
    const targetIndex = index ?? removed.index ?? 0
    this.store.update((list) => {
      const next = [...list]
      next.splice(Math.max(0, Math.min(targetIndex, next.length)), 0, removed.entry)
      return next
    })
  }

  patch(
    key: string,
    patch: Partial<Pick<LibraryEntry, 'customName' | 'variant' | 'skillStep' | 'skillStepsByVariant' | 'passiveBonus' | 'passiveMarkers' | 'ascendancyMarkers' | 'scrollY' | 'notes'>>
  ): void {
    this.store.update((list) =>
      list.map((e) => {
        if (e.key !== key) return e
        const next: LibraryEntry = { ...e, ...patch }
        if (patch.customName !== undefined && !patch.customName.trim()) delete next.customName
        if ('customName' in patch && patch.customName === undefined) delete next.customName
        if ('variant' in patch || 'skillStep' in patch || 'skillStepsByVariant' in patch) {
          const requested = patch.variant ?? e.variant
          const variant = hasVariant(e, requested) ? requested : e.variant
          const steps = 'skillStepsByVariant' in patch ? sanitizedSteps(patch.skillStepsByVariant) : savedSteps(e)
          if ('skillStep' in patch && validIndex(requested)) {
            if (patch.skillStep === undefined) delete steps[requested]
            else if (validIndex(patch.skillStep)) steps[requested] = patch.skillStep
          }
          next.variant = variant
          next.skillStep = steps[variant]
          next.skillStepsByVariant = Object.keys(steps).length ? steps : undefined
        }
        return next
      })
    )
  }

  setVariant(key: string, variantIndex: number): void {
    const entry = this.entry(key)
    if (entry && entry.variant !== variantIndex && hasVariant(entry, variantIndex)) {
      this.patch(key, { variant: variantIndex })
    }
  }

  setSkillStep(key: string, stepIndex: number | null, variant?: number): void {
    const entry = this.entry(key)
    if (!entry || (stepIndex !== null && !validIndex(stepIndex))) return
    const target = variant ?? entry.variant
    if (!hasVariant(entry, target)) return
    const steps = savedSteps(entry)
    if (stepIndex === null) delete steps[target]
    else steps[target] = stepIndex
    this.patch(key, { skillStepsByVariant: steps })
  }

  migrateGearChecks(resolve: Parameters<typeof migrateGearEntry>[1]): void {
    this.gearResolver = resolve
    const old = this.store.value
    const next = old.map((entry) => migrateGearEntry(entry, resolve))
    if (next.some((entry, i) => entry !== old[i])) this.store.set(next)
  }

  restoreGearChecks(key: string, raw: unknown): void {
    const checkedGear = readGearChecks(raw)
    this.store.update((list) => list.map((e) => e.key === key ? { ...e, checkedGear } : e))
  }

  toggleGear(key: string, variantIndex: number, slot: GearSlotKey, checked: boolean, target?: string): void {
    if (target === undefined && this.gearResolver) {
      const sheet = this.gearResolver(key, variantIndex)
      if (sheet?.key !== key || sheet.variantIndex !== variantIndex) return
      target = sheet.gear.find((item) => item.slot === slot)?.targetId
      if (!target) return
    }
    this.store.update((list) =>
      list.map((e) => {
        if (e.key !== key) return e
        return { ...e, checkedGear: setGearCheck(e.checkedGear, variantIndex, slot, checked, target) }
      })
    )
  }

  toggleGemChecked(key: string, gemKey: string, checked: boolean): void {
    const id = canonicalGemCheckKey(gemKey)
    this.store.update((list) =>
      list.map((e) => {
        if (e.key !== key) return e
        const next = { ...e.checkedGems }
        if (checked) next[id] = true
        else delete next[id]
        return { ...e, checkedGems: next }
      })
    )
  }

  toggleQuest(key: string, questId: string, checked: boolean): void {
    this.store.update((list) =>
      list.map((e) => {
        if (e.key !== key) return e
        const next = { ...(e.checkedQuests ?? {}) }
        if (checked) next[questId] = true
        else delete next[questId]
        return { ...e, checkedQuests: next }
      })
    )
  }

  reorder(keys: string[]): void {
    this.store.update((list) => {
      const byKey = new Map(list.map((e) => [e.key, e]))
      const ordered = keys.map((k) => byKey.get(k)).filter((e): e is LibraryEntry => Boolean(e))
      const keySet = new Set(keys)
      const rest = list.filter((e) => !keySet.has(e.key))
      return [...ordered, ...rest]
    })
  }

  flush(): void {
    this.store.flush()
  }

  private refreshEntry(e: LibraryEntry, doc: GuideDoc): LibraryEntry {
    const variants = visibleVariants(doc)
    // Before attachment the URL supplied a visible position, not a profile index.
    // Only a previously usable build has a saved profile selection to preserve.
    const variant =
      variants.length === 0
        ? doc.defaultVariant ?? e.variant ?? 0
        : e.hasBuild && variants.some((v) => v.index === e.variant)
          ? e.variant
          : doc.defaultVariant !== undefined && variants.some((v) => v.index === doc.defaultVariant)
            ? doc.defaultVariant
            : variants[0].index

    const refreshed: LibraryEntry = {
      ...e,
      title: doc.title,
      tags: sanitizeTags(doc.tags),
      url: doc.url,
      hasBuild: Boolean(doc.profile),
      variants,
      variant,
      capturedAt: typeof doc.capturedAt === 'number' && Number.isFinite(doc.capturedAt) ? doc.capturedAt : e.capturedAt
    }
    if (variant !== e.variant) {
      const steps = savedSteps(e)
      refreshed.skillStepsByVariant = Object.keys(steps).length ? steps : undefined
      refreshed.skillStep = steps[variant]
    }

    if (doc.className) refreshed.className = doc.className
    if (doc.ascendancy) refreshed.ascendancy = doc.ascendancy
    if (doc.heroImage) refreshed.heroImage = doc.heroImage
    if (doc.updated) refreshed.updated = doc.updated
    if (doc.patch) refreshed.patch = doc.patch

    return refreshed
  }
}
