import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { PLANNER_CLASSES } from '@shared/classes'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import { parseStepLevelRange, stageLevels } from '@shared/progression'
import type { NativePlan } from '@shared/native-planner'
import type { GearSlotKey, Poe2BuildSheet, Poe2GearItem, Poe2PlannerVariant } from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'
import type { GameDataLookup } from '../gamedata/lookup'
import { replayPassiveHistory, selectPassiveVariant } from './passive-tree'
import { resolveGearAndJewels } from './sheet'

// GGG's native format is JSON. PassiveSkills IDs are NOT the numeric tree node keys.
// https://www.pathofexile.com/developer/docs/game#build-planner
const MAX_BYTES = 2 * 1024 * 1024
const level = z.number().int().min(0).max(100)
const interval = z.union([level, z.tuple([level]), z.tuple([level, level]).refine(([min, max]) => min <= max)])
const text = z
  .string()
  .max(65536)
  .regex(/^[^\u0000]*$/)
const label = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .regex(/^[^\u0000-\u001f]*$/)
const hints = { level_interval: interval.optional(), additional_text: text.optional() }
const passiveId = z
  .string()
  .max(256)
  .regex(/^(?=.*[A-Za-z])[A-Za-z0-9_+'-]+$/)
const gemId = z
  .string()
  .max(256)
  .regex(/^Metadata\/Items\/Gems?\/[\w-]+$/)
const passive = z.strictObject({
  id: passiveId,
  ...hints,
  weapon_set: z.number().int().min(0).max(2).optional()
})
const support = z.strictObject({ id: gemId, ...hints })
const skill = z.strictObject({
  id: gemId,
  ...hints,
  support_skills: z.array(z.union([gemId, support])).optional()
})
const slot = z.strictObject({
  inventory_id: z
    .string()
    .max(100)
    .regex(/^[a-zA-Z]\w*$/),
  slot_x: level.optional(),
  slot_y: level.optional(),
  ...hints,
  unique_name: label.optional()
})
function webLink(value: string): boolean {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}
const format = z.strictObject({
  name: label,
  author: label.optional(),
  link: z.string().max(2048).refine(webLink).optional(),
  description: text.optional(),
  ascendancy: z
    .string()
    .max(64)
    .regex(/^[a-zA-Z][a-zA-Z0-9]+$/)
    .optional(),
  passives: z.array(z.union([passiveId, passive])).optional(),
  skills: z.array(z.union([gemId, skill])).optional(),
  inventory_slots: z.array(slot).optional()
})

export type NativeBuild = z.infer<typeof format>

const classes = PLANNER_CLASSES.flatMap(([classId, className, asc]) =>
  Object.entries(asc).map(([id, name]) => ({ classId, className, id, name }))
)
const key = (s: string) => s.replace(/[^a-z0-9]/gi, '').toLowerCase()
export function getAscendancy(raw?: string | number) {
  return typeof raw === 'string'
    ? classes.find((a) => key(a.id) === key(raw) || key(a.name) === key(raw))
    : undefined
}

// Reject oversized lists before the schema allocates validation errors for every entry.
function checkCounts(raw: unknown): void {
  const data = obj(raw)
  const limit = (list: unknown, max: number, kind: string) => {
    if (Array.isArray(list) && list.length > max) throw new Error('Too many ' + kind + ' in this .build file.')
  }
  limit(data.passives, 4096, 'passives')
  limit(data.inventory_slots, 1024, 'inventory slots')
  limit(data.skills, 1024, 'skills')
  if (Array.isArray(data.skills)) {
    for (const group of data.skills) limit(obj(group).support_skills, 32, 'supports')
  }
}

export function parseNativePlan(code: string): NativePlan {
  if (typeof code !== 'string' || Buffer.byteLength(code) > MAX_BYTES)
    throw new Error('Choose a .build file under 2 MiB.')
  let parsed: unknown
  try {
    parsed = JSON.parse(code.trim())
  } catch {
    throw new Error('Paste the JSON from a Path of Exile 2 .build file.')
  }
  checkCounts(parsed)
  const result = format.safeParse(parsed)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw new Error(
      'Invalid .build data at ' +
        (issue.path.join('.') || 'the root object') +
        '. Check the native planner format.'
    )
  }
  const build = result.data
  const normalized = JSON.stringify(build, null, 2)
  if (Buffer.byteLength(normalized) > MAX_BYTES) throw new Error('The formatted build exceeds 2 MiB.')
  if (!build.passives?.length && !build.skills?.length && !build.inventory_slots?.length) {
    throw new Error('No usable passives, skill gems or equipment hints found in this build.')
  }
  const asc = getAscendancy(build.ascendancy)
  return {
    name: build.name,
    author: build.author,
    code: normalized,
    className: asc?.className,
    ascendancy: asc?.name ?? build.ascendancy,
    passives: build.passives?.length ?? 0,
    skills: build.skills?.length ?? 0,
    supports:
      build.skills?.reduce((n, s) => n + (typeof s === 'string' ? 0 : (s.support_skills?.length ?? 0)), 0) ?? 0,
    slots: build.inventory_slots?.length ?? 0,
    warnings: build.ascendancy && !asc ? ['Unrecognized ascendancy ID. Verify this build in game.'] : []
  }
}

type Obj = Record<string, unknown>
type Range = [number, number]
const obj = (value: unknown): Obj =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Obj) : {}
const clean = (value: unknown, size = 2048) =>
  typeof value === 'string'
    ? value
        .replace(/[<>{}\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
        .trim()
        .slice(0, size)
    : ''
const summary = (...parts: unknown[]) =>
  parts
    .map((p) => clean(p))
    .filter(Boolean)
    .join('\r\n')
    .slice(0, 4096) || undefined

interface Stage {
  name?: string
  minLevel?: unknown
  maxLevel?: unknown
  buildMetadata?: unknown
}
function progression(
  stages: Stage[],
  selected: unknown,
  kind: string,
  warnings: string[]
): { index: number; interval: Range }[] {
  const bounds = stages.map((stage, index) => {
    const meta = stageLevels(stage)
    const { minLevel, maxLevel } = parseStepLevelRange(stage.name ?? '', meta.min, meta.max)
    return { min: minLevel ?? (index ? undefined : 1), max: maxLevel }
  })
  // A pair of unlabelled alternatives is not a pair of overlapping leveling steps.
  if (
    bounds.some(
      ({ min, max }, i) =>
        min == null || min > 100 || min > (max ?? 100) || (i > 0 && min <= (bounds[i - 1].min ?? 1))
    )
  ) {
    const index = typeof selected === 'number' && stages[selected] ? selected : 0
    warnings.push(
      'Unclear ' + kind + ' ranges. Only ' + (stages[index].name || 'step ' + (index + 1)) + ' was exported.'
    )
    return [{ index, interval: [0, 100] }]
  }
  return bounds.map(({ min, max }, index) => ({
    index,
    interval: [min && min > 1 ? min : 0, Math.min(max ?? 100, (bounds[index + 1]?.min ?? 101) - 1)]
  }))
}

// Use exactly the same node keys for import and export, regardless of cache shape.
// Atlas nodes and proxies are never character passive recommendations.
export function* nativePassiveNodes(tree: unknown): Generator<[number, string]> {
  const data = obj(tree)
  const nodes = obj(data.passive_tree).nodes ?? data.nodes
  if (!nodes || typeof nodes !== 'object') return
  for (const [key, raw] of Object.entries(nodes)) {
    const node = obj(raw)
    const id = Number(node.id ?? key)
    if (!Number.isSafeInteger(id) || id < 0 || node.isProxy || typeof node.skill_id !== 'string') continue
    yield [id, node.skill_id]
  }
}

type PassiveSource = NonNullable<ReturnType<typeof selectPassiveVariant>>
type PassiveHint = z.infer<typeof passive>

// A named tree may itself contain a level-by-level history. Only split it when
// every change can be dated. Ordinary click histories carry no character levels.
function historyBands(source: PassiveSource, outer: Range, warnings: string[]) {
  const history = Array.isArray(source.history) ? source.history : []
  const stages = history.map((raw) => {
    const step = obj(raw)
    const meta = stageLevels(step)
    const name = typeof step.name === 'string' ? step.name : ''
    return { name, ...parseStepLevelRange(name, meta.min, meta.max) }
  })
  if (stages.length && stages.length <= 100 && stages.every((s) => s.minLevel !== undefined)) {
    return progression(stages, stages.length - 1, 'passive history', warnings).flatMap(({ index, interval }) => {
      const start = Math.max(interval[0], outer[0])
      const end = Math.min(interval[1], outer[1])
      return start <= end ? [{ stepIndex: index, interval: [start, end] as Range }] : []
    })
  }
  const hasRefunds = history.some((step) => {
    const removed = obj(step).remove
    return Array.isArray(removed) && removed.length > 0
  })
  if (hasRefunds)
    warnings.push('Passive refunds lack clear level ranges. Only the final allocations for that tree were exported.')
  return [{ stepIndex: undefined, interval: outer }]
}

function passiveHints(variant: Poe2PlannerVariant, tree: unknown, sheet: Poe2BuildSheet, warnings: string[]) {
  const groups = variant.passives?.variants
  const sources = groups?.length ? groups : [selectPassiveVariant(variant) ?? {}]
  const bands = progression(sources, variant.passives?.active, 'passive tree', warnings)
  const nativeIds = new Map(nativePassiveNodes(tree))
  const passives: PassiveHint[] = []
  let previous: PassiveHint[] = []
  for (const band of bands) {
    const source = sources[band.index]
    for (const { stepIndex, interval } of historyBands(source, band.interval, warnings)) {
      const nodes = treeHints(source, tree, sheet, warnings, nativeIds, stepIndex)
      // The native array is the allocation order. Extending any entry beyond the
      // common prefix would put it before newly inserted or replaced nodes.
      let common = 0
      for (; common < nodes.length && common < previous.length; common++) {
        const last = previous[common]
        const node = nodes[common]
        const span = last.level_interval
        if (
          !Array.isArray(span) ||
          span.length !== 2 ||
          span[1] + 1 !== interval[0] ||
          last.id !== node.id ||
          last.weapon_set !== node.weapon_set ||
          last.additional_text !== node.additional_text
        ) break
        span[1] = interval[1]
        nodes[common] = last
      }
      for (const node of nodes.slice(common)) {
        node.level_interval = [...interval]
        passives.push(node)
      }
      previous = nodes
    }
  }
  return passives
}

function treeHints(
  source: PassiveSource,
  tree: unknown,
  sheet: Poe2BuildSheet,
  warnings: string[],
  nativeIds: Map<number, string>,
  stepIndex?: number
) {
  const replay = replayPassiveHistory(source, { stepIndex })
  const skills = obj(obj(tree).passive_skills)
  const variants = obj(obj(tree).passive_variants)
  const steps = [0, 0, 0]
  const passives: z.infer<typeof passive>[] = []
  let missing = 0
  for (const { id, weaponSet } of replay.allocations.values()) {
    const native = nativeIds.get(id)
    if (typeof native !== 'string' || !passiveId.safeParse(native).success) {
      missing++
      continue
    }
    const skill = obj(skills[native])
    if (skill.is_just_icon || skill.is_ascendancy_root || Array.isArray(skill.starting_node)) continue
    const pick = source.attributes?.[String(id)]
    let option = ''
    if (pick !== undefined && skill.variant_type === 'GenericAttribute') {
      const attr = replay.attributes.get(id)
      if (attr) option = { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' }[attr]
    } else if (typeof pick === 'number' && typeof skill.variant_type === 'string') {
      const options = obj(variants[skill.variant_type]).skills
      if (Array.isArray(options)) option = clean(obj(skills[options[pick]]).name)
    }
    const jewel = sheet.jewels.find((j) => j.nodeId === id && j.itemId === String(source.jewels?.[id]))
    passives.push({
      id: native,
      weapon_set: weaponSet,
      additional_text: summary(
        'Allocation step ' + ++steps[weaponSet ?? 0] + (weaponSet ? ' · Weapon set ' + weaponSet : ''),
        option && 'Choose ' + option,
        jewel?.name && 'Socket ' + jewel.name
      )
    })
  }
  if (missing)
    warnings.push(missing + ' passive nodes omitted. Refresh the Maxroll tree data to resolve missing IDs.')
  return passives
}

function skillHints(sheet: Poe2BuildSheet, variant: Poe2PlannerVariant, warnings: string[]) {
  const skills: z.infer<typeof skill>[] = []
  let missing = 0
  let alternate = 0
  // Native level bands cannot distinguish two quests at the same level.
  // Use the same final step as automatic level selection and retain earlier instructions.
  const stages = sheet.skillSteps.map((s, i) => ({ s, i, earlier: [] as string[] }))
  for (let i = stages.length - 1; i > 0; i--) {
    const previous = stages[i - 1],
      next = stages[i]
    if (
      next.s.minLevel === undefined ||
      previous.s.minLevel !== next.s.minLevel ||
      !/^\s*(?:lv\.?|lvl\.?|level)\s*\d+\b/i.test(next.s.name) ||
      !/^\s*(?:lv\.?|lvl\.?|level)\s*\d+\b/i.test(previous.s.name)
    )
      continue
    const order =
      previous.s.name +
      ' · ' +
      previous.s.groups
        .filter((g) => g.enabled)
        .map((g) => [g.active.name, ...g.supports.map((s) => s.name)].join(' + '))
        .join(', ')
    next.earlier.unshift(order)
    stages.splice(i - 1, 1)
  }
  const chosen = stages.findIndex((s) => s.i === variant.skills?.step)
  const bands = progression(
    stages.map((row) => row.s),
    chosen,
    'skill',
    warnings
  )
  for (const { index, interval } of bands) {
    const { s: step, earlier } = stages[index]
    if (earlier.length)
      warnings.push(
        'Level ' +
          step.minLevel +
          ' has multiple steps. Earlier links are in the first skill note for this level.'
      )
    const active = new Map<string, z.infer<typeof skill>>()
    for (const group of step.groups) {
      if (group.enabled === false) continue
      if (!gemId.safeParse(group.active.id).success) {
        missing++
        continue
      }
      const supports = group.supports.flatMap((gem) => {
        if (gemId.safeParse(gem.id).success) return [{ id: gem.id, level_interval: interval }]
        missing++
        return []
      })
      const entry = {
        id: group.active.id,
        level_interval: interval,
        additional_text: summary(
          ...(active.size === 0 ? earlier : []),
          step.name,
          group.weaponSet !== 'both' && 'Weapon set ' + group.weaponSet,
          group.note
        ),
        support_skills: supports.length ? supports : undefined
      }
      const previous = active.get(entry.id)
      if (!previous) {
        active.set(entry.id, entry)
        skills.push(entry)
      } else if (JSON.stringify(previous) !== JSON.stringify(entry)) {
        alternate++
        previous.additional_text = summary(
          previous.additional_text,
          'Alternate setup',
          entry.additional_text,
          group.supports.map((g) => g.name).join(', ')
        )
      }
    }
  }
  if (alternate)
    warnings.push(
      'Duplicate skills in the same level range use the first support links. Alternatives are in the skill notes.'
    )
  if (missing) warnings.push(missing + ' gem entries omitted because they lack native gem IDs.')
  return skills
}

// Both flask cells belong to Flask1. Charm cells follow the flasks in the belt row.
export const nativeLocations: Record<GearSlotKey, [string, number?]> = {
  Weapon: ['Weapon1'],
  Offhand: ['Offhand1'],
  Weapon2: ['Weapon2'],
  Offhand2: ['Offhand2'],
  Helm: ['Helm1'],
  BodyArmour: ['BodyArmour1'],
  Gloves: ['Gloves1'],
  Boots: ['Boots1'],
  Amulet: ['Amulet1'],
  Belt: ['Belt1'],
  Ring: ['Ring1'],
  Ring2: ['Ring2'],
  Flask1: ['Flask1'],
  Flask2: ['Flask1', 1],
  Charm1: ['Trinket1', 2],
  Charm2: ['Trinket1', 3],
  Charm3: ['Trinket1', 4]
}

function gearHints(gear: Poe2GearItem[], interval: Range) {
  const slots: z.infer<typeof slot>[] = []
  for (const item of gear) {
    const [inventory_id, slot_x = 0] = nativeLocations[item.slot]
    const priorities = [...item.priority.required, ...item.priority.optional].map((s) => s.label)
    const stats = priorities.length ? priorities : item.explicits
    const hint = summary(
      item.name,
      item.baseType !== item.name ? item.baseType : '',
      ...stats.slice(0, 10).map((s, i) => i + 1 + '. ' + s),
      item.notes
    )
    if (!hint) continue
    const unique =
      item.rarity === 'unique' && item.name && item.name !== item.baseType && item.name !== 'Unknown Unique'
    slots.push({
      inventory_id,
      slot_x,
      slot_y: 0,
      level_interval: interval,
      unique_name: unique ? item.name : undefined,
      additional_text: hint
    })
  }
  return slots
}

function equipmentHints(
  doc: GuideDoc,
  sheet: Poe2BuildSheet,
  variant: Poe2PlannerVariant,
  warnings: string[],
  lookup?: GameDataLookup
) {
  const groups = variant.equipment?.variants
  if (!groups?.length) return gearHints(sheet.gear, [0, 100])
  const items = doc.profile?.data.items
  if (groups.length > 1 && (!lookup || !items)) {
    warnings.push(
      'Only the current gear set was exported. Other sets need cached game data.'
    )
    return gearHints(sheet.gear, [0, 100])
  }
  const bands = progression(groups, variant.equipment?.active, 'gear', warnings)
  return bands.flatMap(({ index, interval }) => {
    // Selecting by character level can pick a different set when two variants
    // share a level. Resolve exactly the author's chosen index for every band.
    if (!lookup || !items || groups.length === 1) return gearHints(sheet.gear, interval)
    const selected = { ...variant, equipment: { ...variant.equipment, active: index } }
    return gearHints(resolveGearAndJewels(selected, items, lookup).gear, interval)
  })
}

function sourceLink(doc: GuideDoc, sheet: Poe2BuildSheet) {
  if (!webLink(doc.url)) return
  const parsed = parseMaxrollPoe2Url(doc.url)
  if (parsed?.kind !== 'planner') return doc.url
  const visible = sheet.variants.findIndex((v) => v.index === sheet.variantIndex)
  const link = new URL(doc.url)
  link.hash = visible >= 0 ? String(visible + 1) : ''
  return link.href
}

export function makeNativePlan(
  doc: GuideDoc,
  sheet: Poe2BuildSheet,
  tree: unknown,
  lookup?: GameDataLookup
): NativePlan {
  // Imported native builds can contain hints the sheet cannot represent.
  if (doc.nativeCode) return parseNativePlan(doc.nativeCode)
  const variant = doc.profile?.data.profiles[sheet.variantIndex]
  if (!variant) throw new Error('Capture a Maxroll planner profile before exporting.')
  const source = parseMaxrollPoe2Url(doc.url)
  const profileId = doc.profile?.id
  const linkedId = source?.kind === 'planner' ? source.id : undefined
  if (profileId && [doc.plannerId, linkedId].some((id) => id && id !== profileId))
    throw new Error('This guide references a different planner. Reopen it on Maxroll to capture the matching build.')
  const warnings: string[] = []
  const asc = getAscendancy(variant.ascendancy ?? sheet.ascendancy)
  if (!asc && (variant.ascendancy || sheet.ascendancy)) warnings.push('Unrecognized ascendancy omitted.')
  const title = [sheet.title, sheet.variantName].filter(Boolean).join(' - ')
  const passives = passiveHints(variant, tree, sheet, warnings)
  if (sheet.atlasNodes.length || variant.atlas?.variants?.length)
    warnings.push('Atlas allocations stay in Grimoire and are omitted from the native character tree.')
  const skills = skillHints(sheet, variant, warnings)
  const inventory_slots = equipmentHints(doc, sheet, variant, warnings, lookup)
  const name = clean(title, 160).replace(/[\r\n]+/g, ' ') || 'Maxroll build'
  const author = clean(sheet.author, 160) || undefined
  const gggBuildId = label.safeParse(sheet.gggBuildId).data
  if (gggBuildId && !passives.length && !skills.length && !inventory_slots.length) {
    // The source reference is independently useful even when there is no native
    // data. An empty code cannot pass the copy, upload or save validators.
    warnings.push('The source includes a build ID, but there are no usable hints for a .build file.')
    return {
      name,
      author,
      className: sheet.className,
      ascendancy: sheet.ascendancy,
      gggBuildId,
      code: '',
      passives: 0,
      skills: 0,
      supports: 0,
      slots: 0,
      warnings
    }
  }
  const plan = parseNativePlan(
    JSON.stringify({
      name,
      author,
      link: sourceLink(doc, sheet),
      description: summary(sheet.className, sheet.notes.summary),
      ascendancy: asc?.id,
      passives,
      skills,
      inventory_slots
    })
  )
  return {
    ...plan,
    gggBuildId,
    className: plan.className ?? sheet.className,
    warnings: [...new Set([...plan.warnings, ...warnings])]
  }
}

export async function saveNativePlan(directory: string, plan: NativePlan): Promise<string> {
  // Revalidate the exact payload at the write boundary. Never trust a renderer-supplied filename.
  const { name, code } = parseNativePlan(plan.code)
  const safe = name
    .replace(/[^\p{L}\p{N}\p{M} _()-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .trim()
  const stem = !safe || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(safe) ? 'Grimoire build' : safe
  await mkdir(directory, { recursive: true })
  for (let n = 1; n <= 1000; n++) {
    const file = join(directory, stem + (n === 1 ? '' : ' (' + n + ')') + '.build')
    try {
      await writeFile(file, code, { flag: 'wx', encoding: 'utf8' })
      return file
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw new Error('Could not find an unused build filename.')
}
