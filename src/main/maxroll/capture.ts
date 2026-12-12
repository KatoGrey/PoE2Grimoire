// Turn Maxroll Path of Exile 2 Remix loaderData and planner API responses into GuideDocs.
// Pure: no network, no Electron. Malformed input returns null cleanly instead of throwing.

import type { Poe2PlannerData, Poe2PlannerProfile, Poe2PlannerSkillGroupRaw, Poe2PlannerSkillStepRaw, Poe2PlannerVariant } from '@shared/poe2-types'
import type { GuideDoc, TocItem } from '@shared/types'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import { resolvePoe2Ascendancy } from '../gamedata/lookup'

type Obj = Record<string, unknown>

const GUIDE_ROUTE = 'branch-posts'
const PLANNER_ROUTES = ['poe2planner-by-id', 'poe2-planner-by-id', 'planner-by-id'] as const
const PLANNER_BLOCKS = new Set(['maxroll/planner-page', 'maxroll/poe2-planner'])
const BUILD_GUIDES = 'Build Guides'
const PLANNER_ID_RE = /^[A-Za-z0-9]+$/

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined)
const strings = (v: unknown): string[] => {
  if (!Array.isArray(v)) return []
  const out: string[] = []
  for (const item of v) {
    if (typeof item === 'string' && item.trim() !== '') {
      out.push(item.trim())
    } else if (isObj(item)) {
      const label = str(item.name) ?? str(item.slug) ?? str(item.title)
      if (label) out.push(label)
    }
  }
  return out
}

const stripPoe2 = (s: string): string => s.replace(/^poe2\//i, '').trim()

/** Unwrap a full `window.__remixContext` object to its loaderData map; anything else is returned as is. */
function unwrapContext(x: unknown): unknown {
  if (isObj(x) && isObj(x.state) && isObj(x.state.loaderData)) return x.state.loaderData
  return x
}

/** Find a Remix route object by preferred route IDs or marker field (`post` / `profile`). */
function routeData(x: unknown, routeIds: readonly string[], marker: string): Obj | undefined {
  const data = unwrapContext(x)
  if (!isObj(data)) return undefined
  for (const id of routeIds) {
    if (isObj(data[id])) return data[id] as Obj
  }
  if (marker in data && isObj(data[marker])) return data
  for (const value of Object.values(data)) {
    if (isObj(value) && marker in value && isObj(value[marker])) return value
  }
  return undefined
}

/* ------------------------------------------------------------------ */
/* Class & Ascendancy Helpers                                          */
/* ------------------------------------------------------------------ */

function resolveClassAndAscendancy(
  rawClass: unknown,
  rawAscendancy: unknown
): { className?: string; ascendancy?: string } {
  const clsStr = str(rawClass)
  const ascStr = str(rawAscendancy)

  if (ascStr) {
    const resolvedAsc = resolvePoe2Ascendancy(ascStr)
    const resolvedCls = clsStr ? resolvePoe2Ascendancy(clsStr) : undefined
    return {
      className: resolvedCls && resolvedCls.className !== 'Unknown' ? resolvedCls.className : resolvedAsc.className,
      ascendancy: resolvedAsc.ascendancy ?? resolvedAsc.className
    }
  }

  if (clsStr) {
    const resolved = resolvePoe2Ascendancy(clsStr)
    if (resolved.className !== 'Unknown') {
      return resolved.ascendancy
        ? { className: resolved.className, ascendancy: resolved.ascendancy }
        : { className: resolved.className }
    }
  }

  return {}
}

function classInfoFromProfile(
  profile: Poe2PlannerProfile | undefined,
  variantIndex: number | undefined
): { className?: string; ascendancy?: string } {
  if (!profile) return {}
  const variant = profile.data.profiles[variantIndex ?? 0] ?? profile.data.profiles[0]
  const fromVariant = resolveClassAndAscendancy(variant?.class, variant?.ascendancy)
  const fromProfile = resolveClassAndAscendancy(profile.class, profile.ascendancy)
  const className = fromVariant.className ?? fromProfile.className
  const ascendancy = fromVariant.ascendancy ?? fromProfile.ascendancy
  const out: { className?: string; ascendancy?: string } = {}
  if (className) out.className = className
  if (ascendancy) out.ascendancy = ascendancy
  return out
}

/* ------------------------------------------------------------------ */
/* Planner Profiles                                                    */
/* ------------------------------------------------------------------ */

function normaliseSkillsField(raw: unknown): Poe2PlannerVariant['skills'] {
  if (isObj(raw)) return raw as Poe2PlannerVariant['skills']
  if (!Array.isArray(raw)) return undefined
  const objects = raw.filter(isObj)
  if (objects.length === 0) return { steps: [] }
  const looksLikeSteps = objects.some((entry) => Array.isArray(entry.skills))
  if (looksLikeSteps) {
    return { steps: objects as Poe2PlannerSkillStepRaw[] }
  }
  return {
    steps: [{ name: 'Skills', skills: objects as Poe2PlannerSkillGroupRaw[] }]
  }
}

function normaliseVariant(raw: Obj, index: number): Poe2PlannerVariant {
  const variant: Poe2PlannerVariant = {
    ...raw,
    name: str(raw.name) ?? `Variant ${index + 1}`
  }
  const skills = normaliseSkillsField(raw.skills)
  if (skills !== undefined) {
    variant.skills = skills
  } else {
    delete variant.skills
  }
  return variant
}

function normaliseItemsMap(raw: unknown): Poe2PlannerData['items'] {
  if (isObj(raw)) return raw as Poe2PlannerData['items']
  if (Array.isArray(raw)) {
    const out: Poe2PlannerData['items'] = {}
    raw.forEach((item, index) => {
      if (!isObj(item)) return
      const key =
        str(item.id) ?? (typeof item.id === 'number' && Number.isFinite(item.id) ? String(item.id) : String(index))
      out[key] = item as Poe2PlannerData['items'][string]
    })
    return out
  }
  return {}
}

function parsePlannerData(raw: unknown): Poe2PlannerData | undefined {
  let data = raw
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw)
    } catch {
      return undefined
    }
  }
  if (!isObj(data) || !Array.isArray(data.profiles)) return undefined
  if (!data.profiles.every(isObj)) return undefined

  const profiles = data.profiles.map((p, i) => normaliseVariant(p, i))
  return {
    ...data,
    profiles,
    items: normaliseItemsMap(data.items)
  } as Poe2PlannerData
}

function unwrapPlannerObject(raw: unknown): Obj | undefined {
  if (isObj(raw) && 'id' in raw && 'data' in raw) return raw
  const route = routeData(raw, PLANNER_ROUTES, 'profile')
  if (route && isObj(route.profile)) return route.profile
  return isObj(raw) ? raw : undefined
}

function normaliseProfile(raw: unknown): Poe2PlannerProfile | undefined {
  const obj = unwrapPlannerObject(raw)
  if (!obj) return undefined
  const id = str(obj.id) ?? (typeof obj.id === 'number' && Number.isFinite(obj.id) ? String(obj.id) : undefined)
  const data = parsePlannerData(obj.data)
  if (!id || !data) return undefined

  const profile: Poe2PlannerProfile = {
    id,
    name: str(obj.name) ?? id,
    data
  }

  const classInfo = resolveClassAndAscendancy(obj.class, obj.ascendancy)
  if (classInfo.className) profile.class = classInfo.className
  if (classInfo.ascendancy) profile.ascendancy = classInfo.ascendancy

  const date = str(obj.date)
  if (date) profile.date = date

  const patch =
    str(obj.patch) ??
    (typeof obj.season === 'string' || typeof obj.season === 'number' ? str(String(obj.season)) : undefined) ??
    str(obj.version) ??
    str(data.profiles[0]?.version)
  if (patch) profile.patch = patch

  const category = str(obj.category)
  if (category) profile.category = category

  if (isObj(obj.user)) {
    const username = str(obj.user.username)
    profile.user = username ? { username } : {}
  } else {
    const dataAuthor = str(data.author)
    if (dataAuthor) profile.user = { username: dataAuthor }
  }

  return profile
}

/**
 * 0-based index into `data.profiles` of the variant to open: the `visibleN`-th (0-based) non-hidden
 * variant when given and in range, else `activeProfile` when it points at a visible variant, else the first visible one.
 */
function pickVariant(data: Poe2PlannerData, visibleN: number | undefined): number | undefined {
  const visible = data.profiles.map((p, i) => (p.hidden ? -1 : i)).filter((i) => i >= 0)
  if (visible.length === 0) return undefined
  if (visibleN !== undefined && visibleN >= 0 && visibleN < visible.length) return visible[visibleN]
  const active = data.activeProfile
  if (typeof active === 'number' && visible.includes(active)) return active
  return visible[0]
}

/* ------------------------------------------------------------------ */
/* Guide Extraction                                                    */
/* ------------------------------------------------------------------ */

function tocFrom(post: Obj): TocItem[] {
  const items = isObj(post.tableOfContents) ? post.tableOfContents.items : undefined
  if (!Array.isArray(items)) return []
  const toc: TocItem[] = []
  for (const item of items) {
    if (isObj(item) && str(item.id) && typeof item.title === 'string') {
      toc.push({ id: item.id as string, title: item.title })
    }
  }
  return toc
}

interface ExtractedPlannerRef {
  plannerId?: string
  visibleVariant?: number
  profile?: Poe2PlannerProfile
}

function collectBlocks(source: unknown, out: Obj[]): void {
  if (Array.isArray(source)) {
    for (const item of source) collectBlocks(item, out)
    return
  }
  if (!isObj(source)) return
  out.push(source)
  if (Array.isArray(source.innerBlocks)) collectBlocks(source.innerBlocks, out)
  if (Array.isArray(source.blocks)) collectBlocks(source.blocks, out)
  if (Array.isArray(source.gutenbergBlock)) collectBlocks(source.gutenbergBlock, out)
}

function extractPlannerRef(post: Obj): ExtractedPlannerRef | undefined {
  const blocks: Obj[] = []
  collectBlocks(post.gutenbergBlock, blocks)
  if (Array.isArray(post.data) || isObj(post.data)) collectBlocks(post.data, blocks)

  const plannerBlock = blocks.find((b) => {
    if (typeof b.blockName === 'string' && PLANNER_BLOCKS.has(b.blockName)) return true
    if (b.plannerProfile !== undefined) return true
    const attrs = isObj(b.attributes) ? b.attributes : undefined
    const link = attrs ? str(attrs.link) : undefined
    if (link && parseMaxrollPoe2Url(link)?.kind === 'planner') return true
    return false
  })

  if (plannerBlock) {
    const attrs = isObj(plannerBlock.attributes) ? plannerBlock.attributes : undefined
    const link = attrs ? str(attrs.link) : undefined
    const parsedLink = link ? parseMaxrollPoe2Url(link) : null
    const rawEmbedded =
      plannerBlock.plannerProfile ?? plannerBlock.profile ?? attrs?.plannerProfile ?? attrs?.profile
    const profile = normaliseProfile(rawEmbedded)

    const rawIdAttr = attrs ? str(attrs.plannerId) ?? str(attrs.profileId) : undefined
    const attrId = rawIdAttr && PLANNER_ID_RE.test(rawIdAttr) ? rawIdAttr : undefined
    // An edited link can arrive before its embed is refreshed. Keep the link's
    // visible index for attachPlannerToGuide, which resolves it on the new data.
    const plannerId = parsedLink?.kind === 'planner' ? parsedLink.id : attrId ?? profile?.id
    if (plannerId) {
      const visibleVariant = parsedLink?.kind === 'planner' ? parsedLink.variant : undefined
      return { plannerId, visibleVariant, profile: profile?.id === plannerId ? profile : undefined }
    }
  }

  const directProfile = normaliseProfile(post.plannerProfile)
  const directId = str(post.plannerId)
  const plannerId = directId && PLANNER_ID_RE.test(directId) ? directId : directProfile?.id
  if (plannerId) return { plannerId, profile: directProfile?.id === plannerId ? directProfile : undefined }

  return undefined
}

function authorFrom(post: Obj): string | undefined {
  if (typeof post.author === 'string') return str(post.author)
  if (isObj(post.author)) {
    const name = str(post.author.name) ?? str(post.author.username)
    if (name) return name
  }
  if (typeof post.wpAuthor === 'string') return str(post.wpAuthor)
  if (isObj(post.wpAuthor)) {
    return str(post.wpAuthor.name) ?? str(post.wpAuthor.displayName)
  }
  return undefined
}

function heroImageFrom(post: Obj): string | undefined {
  const direct = str(post.featuredImage)
  if (direct) return direct
  if (isObj(post.featuredImage)) {
    return str(post.featuredImage.url) ?? str(post.featuredImage.src)
  }
  return undefined
}

/**
 * Build a GuideDoc from a guide page's Remix data. Accepts the loaderData map
 * (`{ 'branch-posts': { post } }`), the whole `window.__remixContext`, or a direct
 * route `?_data=` payload (`{ post }`).
 */
export function guideFromLoaderData(loaderData: unknown, url: string, now: number): GuideDoc | null {
  const route = routeData(loaderData, [GUIDE_ROUTE], 'post')
  const post = route?.post
  if (!isObj(post)) return null

  const slug = str(post.slug)
  const title = str(post.title)
  if (!slug || !title) return null

  const taxonomies = isObj(post.taxonomies) ? post.taxonomies : {}
  const plannerRef = extractPlannerRef(post)
  const isBuildGuide =
    post.category === BUILD_GUIDES ||
    strings(taxonomies.category).includes(BUILD_GUIDES) ||
    strings(post.categories).includes(BUILD_GUIDES)
  if (!isBuildGuide && !plannerRef) return null

  const doc: GuideDoc = {
    key: `guide:${slug}`,
    url,
    slug,
    title,
    tags: [],
    toc: tocFrom(post),
    capturedAt: now,
    source: 'page'
  }

  const heroImage = heroImageFrom(post)
  if (heroImage) doc.heroImage = heroImage

  const updated = str(post.modifiedIso) ?? str(post.modified) ?? str(post.date)
  if (updated) doc.updated = updated

  const author = authorFrom(post)
  if (author) doc.author = author

  doc.tags = [
    ...new Set(
      [
        ...strings(post.tags),
        ...strings(taxonomies.metas),
        ...strings(taxonomies.playstyle),
        ...strings(taxonomies.tags)
      ]
        .map(stripPoe2)
        .filter(Boolean)
    )
  ]

  const patch =
    str(post.patch) ??
    str(post.gameVersion) ??
    strings(taxonomies.gameVersion)[0] ??
    strings(taxonomies.patch)[0]
  if (patch) doc.patch = patch

  if (plannerRef) {
    if (plannerRef.plannerId) doc.plannerId = plannerRef.plannerId
    if (plannerRef.profile) {
      doc.profile = plannerRef.profile
      const variant = pickVariant(plannerRef.profile.data, plannerRef.visibleVariant)
      if (variant !== undefined) doc.defaultVariant = variant
      if (!doc.patch && plannerRef.profile.patch) doc.patch = plannerRef.profile.patch
    } else if (plannerRef.visibleVariant !== undefined) {
      doc.defaultVariant = plannerRef.visibleVariant
    }
  }

  const rawClassTax = strings(taxonomies.classes)[0] ?? str(post.class)
  const rawAscTax = strings(taxonomies.ascendancies)[0] ?? strings(taxonomies.ascendancy)[0] ?? str(post.ascendancy)
  const taxClass = resolveClassAndAscendancy(rawClassTax, rawAscTax)
  const profClass = classInfoFromProfile(doc.profile, doc.defaultVariant)

  const className = taxClass.className ?? profClass.className
  const ascendancy = taxClass.ascendancy ?? profClass.ascendancy
  if (className) doc.className = className
  if (ascendancy) doc.ascendancy = ascendancy

  return doc
}

/**
 * Build a GuideDoc (`planner:<id>`) from a PoE 2 planner API response or planner route Remix data.
 * `#N` in `url` picks the 0-based visible variant when it targets the same planner.
 */
export function guideFromPlannerResponse(raw: unknown, url: string, now: number): GuideDoc | null {
  const profile = normaliseProfile(raw)
  if (!profile) return null

  const parsedUrl = parseMaxrollPoe2Url(url)
  const visibleN = parsedUrl?.kind === 'planner' && parsedUrl.id === profile.id ? parsedUrl.variant : undefined
  const defaultVariant = pickVariant(profile.data, visibleN)

  const doc: GuideDoc = {
    key: `planner:${profile.id}`,
    url,
    title: profile.name,
    tags: [],
    toc: [],
    plannerId: profile.id,
    profile,
    capturedAt: now,
    source: 'page'
  }

  if (defaultVariant !== undefined) doc.defaultVariant = defaultVariant

  const classInfo = classInfoFromProfile(profile, defaultVariant)
  if (classInfo.className) doc.className = classInfo.className
  if (classInfo.ascendancy) doc.ascendancy = classInfo.ascendancy

  const updated = profile.date?.slice(0, 10)
  if (updated) doc.updated = updated
  if (profile.user?.username) doc.author = profile.user.username
  if (profile.patch) doc.patch = profile.patch
  if (profile.category) {
    doc.tags = [profile.category.charAt(0).toUpperCase() + profile.category.slice(1)]
  }
  return doc
}

/**
 * Dispatch any Maxroll PoE 2 Remix payload (guide or planner) into a GuideDoc, or null if unrecognized.
 */
export function guideFromRemixData(payload: unknown, url: string, now: number): GuideDoc | null {
  return guideFromLoaderData(payload, url, now) ?? guideFromPlannerResponse(payload, url, now)
}

/**
 * Merge a captured PoE 2 planner payload into a GuideDoc whose `plannerId` matches.
 * Returns the original `guide` reference unchanged if `rawPlanner` is invalid or `plannerId` does not match.
 */
export function attachPlannerToGuide(guide: GuideDoc, rawPlanner: unknown, now: number): GuideDoc {
  if (!guide.plannerId) return guide
  const profile = normaliseProfile(rawPlanner)
  if (!profile || profile.id !== guide.plannerId) return guide

  let defaultVariant: number | undefined
  if (!guide.profile) {
    // Before a profile was attached, guide.defaultVariant held a 0-based visible variant hint from #N.
    defaultVariant = pickVariant(profile.data, guide.defaultVariant)
  } else if (
    guide.defaultVariant !== undefined &&
    guide.defaultVariant >= 0 &&
    guide.defaultVariant < profile.data.profiles.length &&
    !profile.data.profiles[guide.defaultVariant]?.hidden
  ) {
    defaultVariant = guide.defaultVariant
  } else {
    defaultVariant = pickVariant(profile.data, undefined)
  }

  const classInfo = classInfoFromProfile(profile, defaultVariant)
  const merged: GuideDoc = {
    ...guide,
    profile,
    capturedAt: now
  }

  if (defaultVariant !== undefined) {
    merged.defaultVariant = defaultVariant
  } else {
    delete merged.defaultVariant
  }
  if (!merged.className && classInfo.className) merged.className = classInfo.className
  if (!merged.ascendancy && classInfo.ascendancy) merged.ascendancy = classInfo.ascendancy
  if (!merged.patch && profile.patch) merged.patch = profile.patch
  if (!merged.author && profile.user?.username) merged.author = profile.user.username
  if (!merged.updated && profile.date) merged.updated = profile.date.slice(0, 10)

  return merged
}
