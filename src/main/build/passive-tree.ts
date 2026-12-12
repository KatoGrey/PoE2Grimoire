// Pure Path of Exile 2 passive tree view-model builder and history replayer.
import { forLevel } from '@shared/progression'
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import type {
  PassiveEdgeView,
  PassiveNodeKind,
  PassiveNodeView,
  PassiveStepSummary,
  PassiveTreeViewModel,
  Poe2Attribute,
  Poe2PlannerPassiveHistoryStepRaw,
  Poe2PlannerPassiveVariantRaw,
  Poe2PlannerVariant
} from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'
import { formatIconUrl, humanizeMetadataId, normalizePassiveSkill, resolvePoe2Ascendancy } from '../gamedata/lookup'

type Obj = Record<string, unknown>

const DEFAULT_ORBIT_RADII = [0, 82, 162, 335, 493, 662, 846, 251, 1080, 1322]
const DEFAULT_SKILLS_PER_ORBIT = [1, 12, 24, 24, 72, 72, 72, 24, 72, 144]

const ORBIT_16_ANGLES_DEG = [
  0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330
]
const ORBIT_40_ANGLES_DEG = [
  0, 10, 20, 30, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 135, 140, 150, 160, 170, 180,
  190, 200, 210, 220, 225, 230, 240, 250, 260, 270, 280, 290, 300, 310, 315, 320, 330, 340, 350
]

const TWO_PI = Math.PI * 2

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

function stringList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
}

function numberList(v: unknown): number[] {
  if (!Array.isArray(v)) return []
  const out: number[] = []
  for (const item of v) {
    const n = finiteNum(item)
    if (n !== undefined) out.push(n)
  }
  return out
}

function connectionIds(v: unknown): number[] {
  if (!Array.isArray(v)) return []
  const out: number[] = []
  for (const item of v) {
    const n = isObj(item) ? finiteNum(item.id ?? item.node ?? item.target) : finiteNum(item)
    if (n !== undefined) out.push(n)
  }
  return out
}

function parseAttributeChoice(raw: unknown): Exclude<Poe2Attribute, 'none'> | undefined {
  if (raw === 0 || raw === '0') return 'str'
  if (raw === 1 || raw === '1') return 'dex'
  if (raw === 2 || raw === '2') return 'int'
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase()
    if (s === 'str' || s === 'strength') return 'str'
    if (s === 'dex' || s === 'dexterity') return 'dex'
    if (s === 'int' || s === 'intelligence') return 'int'
  }
  return undefined
}

export interface PassiveNodeMeta {
  name?: string
  isKeystone?: boolean
  isNotable?: boolean
  isClassStart?: boolean
  isAscendancy?: boolean
  isAscendancyStart?: boolean
  isGenericAttribute?: boolean
  isJustIcon?: boolean
  ascendancyName?: string
}

export interface PassiveAllocationEntry {
  id: number
  order: number
  stepIndex: number
  weaponSet?: 1 | 2
}

export interface PassiveHistoryReplay {
  steps: PassiveStepSummary[]
  activeStepIndex: number
  allocations: Map<number, PassiveAllocationEntry>
  allocatedIds: number[]
  allocationOrder: number[]
  weaponSet1Ids: number[]
  weaponSet2Ids: number[]
  attributes: Map<number, Exclude<Poe2Attribute, 'none'>>
  attributeTotals: { str: number; dex: number; int: number }
  totalPoints: number
  ascendancyPoints: number
}

/** Pick the active passive sub-variant from a Maxroll planner profile variant. */
export function selectPassiveVariant(
  variant: Poe2PlannerVariant | undefined
): Poe2PlannerPassiveVariantRaw | undefined {
  const passives = variant?.passives
  if (!passives) return undefined
  if (Array.isArray(passives.variants) && passives.variants.length > 0) {
    const activeIdx = finiteNum(passives.active)
    if (activeIdx !== undefined && activeIdx >= 0 && activeIdx < passives.variants.length) {
      return passives.variants[activeIdx]
    }
    return passives.variants[0]
  }
  if (
    Array.isArray(passives.history) ||
    isObj(passives.attributes) ||
    isObj(passives.jewels) ||
    Array.isArray(passives.nodes)
  ) {
    return passives as Poe2PlannerPassiveVariantRaw
  }
  return undefined
}

function countPoints(
  allocations: Map<number, PassiveAllocationEntry>,
  describeNode?: (id: number) => PassiveNodeMeta | undefined
): { totalPoints: number; ascendancyPoints: number } {
  let sharedMain = 0
  let set1Count = 0
  let set2Count = 0
  let ascendancyPoints = 0

  for (const entry of allocations.values()) {
    const meta = describeNode?.(entry.id)
    if (meta?.isClassStart || meta?.isAscendancyStart) continue
    if (meta?.isAscendancy || meta?.ascendancyName) {
      ascendancyPoints++
      continue
    }
    if (entry.weaponSet === 1) {
      set1Count++
    } else if (entry.weaponSet === 2) {
      set2Count++
    } else {
      sharedMain++
    }
  }

  return {
    totalPoints: sharedMain + Math.max(set1Count, set2Count),
    ascendancyPoints
  }
}

/**
 * Replay a Maxroll PoE 2 passive variant's `history[]` (`add`, `remove`, `set1`, `set2`)
 * up to `stepIndex` (default: final step) while summarizing all steps for scrubbing.
 */
export function replayPassiveHistory(
  passiveVariant: Poe2PlannerPassiveVariantRaw | undefined,
  opts?: {
    stepIndex?: number
    describeNode?: (id: number) => PassiveNodeMeta | undefined
  }
): PassiveHistoryReplay {
  const describeNode = opts?.describeNode
  const rawSteps: Poe2PlannerPassiveHistoryStepRaw[] = []

  if (passiveVariant) {
    if (Array.isArray(passiveVariant.history) && passiveVariant.history.length > 0) {
      for (const step of passiveVariant.history) {
        if (typeof step === 'number') rawSteps.push({ add: [step] })
        else if (isObj(step)) {
          if (typeof step.id === 'number' && !('add' in step) && !('remove' in step)) {
            rawSteps.push({ add: [{ id: step.id, set: finiteNum(step.set) }] })
          } else rawSteps.push(step)
        }
      }
    } else if (Array.isArray(passiveVariant.nodes) && passiveVariant.nodes.length > 0) {
      rawSteps.push({ name: passiveVariant.name ?? 'Passives', add: numberList(passiveVariant.nodes) })
    }
  }

  const attributes = new Map<number, Exclude<Poe2Attribute, 'none'>>()
  if (passiveVariant && isObj(passiveVariant.attributes)) {
    for (const [k, v] of Object.entries(passiveVariant.attributes)) {
      const id = finiteNum(k)
      if (id === undefined) continue
      const meta = describeNode?.(id)
      if (meta?.isGenericAttribute === false || meta?.isJustIcon) continue
      const choice = parseAttributeChoice(v)
      if (choice) attributes.set(id, choice)
    }
  }

  const activeStepIndex =
    rawSteps.length === 0
      ? 0
      : opts?.stepIndex === undefined || !Number.isFinite(opts.stepIndex)
        ? rawSteps.length - 1
        : Math.max(0, Math.min(rawSteps.length - 1, Math.trunc(opts.stepIndex)))

  const working = new Map<number, PassiveAllocationEntry>()
  let snapshot = new Map<number, PassiveAllocationEntry>()
  const steps: PassiveStepSummary[] = []
  let nextOrder = 1

  for (let idx = 0; idx < rawSteps.length; idx++) {
    const step = rawSteps[idx]
    let addedCount = 0
    let removedCount = 0
    const stepAddedIds: number[] = []
    const refunds:number[]=[]

    for (const item of Array.isArray(step.remove) ? step.remove : []) {
      const id = finiteNum(isObj(item) ? item.id : item)
      if (id === undefined) continue
      if (working.delete(id)) { removedCount++; refunds.push(id) }
    }

    for (const item of Array.isArray(step.add) ? step.add : []) {
      const id = finiteNum(isObj(item) ? item.id : item)
      if (id === undefined || describeNode?.(id)?.isJustIcon) continue
      const set = isObj(item) ? finiteNum(item.set) : undefined
      const existing = working.get(id)
      if (!existing) {
        working.set(id, { id, order: nextOrder++, stepIndex: idx })
        addedCount++
        stepAddedIds.push(id)
      }
      const allocation = working.get(id)!
      if (set === 1 || set === 2) allocation.weaponSet = set
      else delete allocation.weaponSet
    }

    for (const id of numberList(step.set1)) {
      if (describeNode?.(id)?.isJustIcon) continue
      const existing = working.get(id)
      if (!existing) {
        working.set(id, { id, order: nextOrder++, stepIndex: idx, weaponSet: 1 })
        addedCount++
        stepAddedIds.push(id)
      } else {
        existing.weaponSet = 1
      }
    }

    for (const id of numberList(step.set2)) {
      if (describeNode?.(id)?.isJustIcon) continue
      const existing = working.get(id)
      if (!existing) {
        working.set(id, { id, order: nextOrder++, stepIndex: idx, weaponSet: 2 })
        addedCount++
        stepAddedIds.push(id)
      } else {
        existing.weaponSet = 2
      }
    }

    const keyNodes: string[] = []
    const seenKeyNames = new Set<string>()
    for (const id of stepAddedIds) {
      const meta = describeNode?.(id)
      if (meta && (meta.isKeystone || meta.isNotable) && meta.name && !seenKeyNames.has(meta.name)) {
        seenKeyNames.add(meta.name)
        keyNodes.push(meta.name)
      }
    }

    const counts = countPoints(working, describeNode)
    steps.push({
      index: idx,
      name: nonEmpty(step.name) ?? `Step ${idx + 1}`,
      addedCount,
      removedCount,
      additions: stepAddedIds.map(id=>({id,weaponSet:working.get(id)?.weaponSet})),
      refunds,
      cumulativePoints: counts.totalPoints,
      keyNodes
    })

    if (idx === activeStepIndex) {
      snapshot = new Map(Array.from(working.entries(), ([k, v]) => [k, { ...v }]))
    }
  }

  const orderedEntries = Array.from(snapshot.values())
    .sort((a, b) => a.order - b.order)
    .map((entry, idx) => ({ ...entry, order: idx + 1 }))
  const normalizedSnapshot = new Map<number, PassiveAllocationEntry>(
    orderedEntries.map((entry) => [entry.id, entry])
  )
  const allocationOrder = orderedEntries.map((e) => e.id)
  const allocatedIds = [...allocationOrder]
  const weaponSet1Ids = orderedEntries.filter((e) => e.weaponSet === 1).map((e) => e.id)
  const weaponSet2Ids = orderedEntries.filter((e) => e.weaponSet === 2).map((e) => e.id)

  const attributeTotals = { str: 0, dex: 0, int: 0 }
  if (rawSteps.length > 0) {
    for (const id of allocatedIds) {
      const choice = attributes.get(id)
      if (choice) attributeTotals[choice]++
    }
  } else {
    for (const choice of attributes.values()) {
      attributeTotals[choice]++
    }
  }

  const { totalPoints, ascendancyPoints } = countPoints(normalizedSnapshot, describeNode)

  return {
    steps,
    activeStepIndex,
    allocations: normalizedSnapshot,
    allocatedIds,
    allocationOrder,
    weaponSet1Ids,
    weaponSet2Ids,
    attributes,
    attributeTotals,
    totalPoints,
    ascendancyPoints
  }
}

interface ParsedTreeNode {
  flavourText?:string
  id: number
  name: string
  kind: PassiveNodeKind
  x: number
  y: number
  stats: string[]
  icon?: string
  ascendancyName?: string
  isAscendancy: boolean
  isKeystone: boolean
  isNotable: boolean
  isClassStart: boolean
  isAscendancyStart: boolean
  isGenericAttribute?: boolean
  group?: number
  orbit?: number
  orbitAngle?: number
  groupX?: number
  groupY?: number
  radius?: number
  connections: number[]
  arcs?: Map<number,number>
}

function orbitAngleRadians(orbitIndex: number, skillsInOrbit: number): number {
  if (skillsInOrbit <= 0) return 0
  const idx = ((orbitIndex % skillsInOrbit) + skillsInOrbit) % skillsInOrbit
  if (skillsInOrbit === 16) return (ORBIT_16_ANGLES_DEG[idx] * Math.PI) / 180
  if (skillsInOrbit === 40) return (ORBIT_40_ANGLES_DEG[idx] * Math.PI) / 180
  return (TWO_PI * idx) / skillsInOrbit
}

function iterObjOrArray(section: unknown): Array<[string, Obj]> {
  const out: Array<[string, Obj]> = []
  if (Array.isArray(section)) {
    section.forEach((item, idx) => {
      if (isObj(item)) out.push([String(idx), item])
    })
  } else if (isObj(section)) {
    for (const [k, v] of Object.entries(section)) {
      if (isObj(v)) out.push([k, v])
    }
  }
  return out
}

function resolveNodeKind(entry: Obj): {
  kind: PassiveNodeKind
  isKeystone: boolean
  isNotable: boolean
  isClassStart: boolean
  isAscendancy: boolean
  isAscendancyStart: boolean
  ascendancyName?: string
} {
  const isClassStart =
    entry.isClassStart === true ||
    entry.classStart === true ||
    entry.classStartIndex !== undefined
  const isAscendancyStart = entry.isAscendancyStart === true || entry.ascendancyStart === true
  const isKeystone = entry.isKeystone === true || entry.keystone === true
  const isNotable = entry.isNotable === true || entry.notable === true
  const isJewel = entry.isJewelSocket === true || entry.jewelSocket === true || entry.isJewel === true
  const isMastery = entry.isMastery === true || entry.mastery === true || entry.is_just_icon === true
  const ascendancyName = nonEmpty(entry.ascendancyName ?? entry.ascendancy)
  const isAscendancy = entry.isAscendancy === true || isAscendancyStart || Boolean(ascendancyName)

  let kind: PassiveNodeKind = 'small'
  if (isClassStart) kind = 'classStart'
  else if (isAscendancyStart) kind = 'ascendancyStart'
  else if (isKeystone) kind = 'keystone'
  else if (isJewel) kind = 'jewel'
  else if (isMastery) kind = 'mastery'
  else if (isNotable) kind = 'notable'
  else if (isAscendancy) kind = 'ascendancy'

  return {
    kind,
    isKeystone,
    isNotable,
    isClassStart,
    isAscendancy,
    isAscendancyStart,
    ascendancyName
  }
}

function parseTreeGraph(treeData: unknown) {
  const result = { graph: new Map<number, ParsedTreeNode>(), decorations: new Set<number>() }
  if (!isObj(treeData)) return result

  const passiveTree = isObj(treeData.passive_tree) ? treeData.passive_tree : treeData
  const rawNodes = passiveTree.nodes
  if (!isObj(rawNodes) && !Array.isArray(rawNodes)) return result

  const constants = isObj(passiveTree.constants)
    ? passiveTree.constants
    : isObj(treeData.constants)
      ? treeData.constants
      : {}
  const orbitRadiiRaw = numberList(constants.orbitRadii ?? passiveTree.orbitRadii)
  const skillsPerOrbitRaw = numberList(constants.skillsPerOrbit ?? passiveTree.skillsPerOrbit)
  const orbitRadii = orbitRadiiRaw.length > 0 ? orbitRadiiRaw : DEFAULT_ORBIT_RADII
  const skillsPerOrbit = skillsPerOrbitRaw.length > 0 ? skillsPerOrbitRaw : DEFAULT_SKILLS_PER_ORBIT

  // Index passive_skills lookup table for split tree405.json format
  const skillsByKey = new Map<string, Obj>()
  for (const [k, entry] of iterObjOrArray(treeData.passive_skills)) {
    skillsByKey.set(k, entry)
    const numId = finiteNum(entry.id ?? entry.skill)
    if (numId !== undefined) skillsByKey.set(String(numId), entry)
  }

  // Index groups (and reverse-map group.nodes for nodes that omit an explicit `group` field)
  const groups = new Map<number, { x: number; y: number }>()
  const nodeToGroup = new Map<number, number>()
  for (const [k, g] of iterObjOrArray(passiveTree.groups)) {
    const gid = finiteNum(g.id) ?? finiteNum(k)
    const gx = finiteNum(g.x)
    const gy = finiteNum(g.y)
    if (gid !== undefined && gx !== undefined && gy !== undefined) {
      groups.set(gid, { x: gx, y: gy })
      for (const memberId of numberList(g.nodes)) {
        if (!nodeToGroup.has(memberId)) nodeToGroup.set(memberId, gid)
      }
    }
  }

  for (const [rawKey, nodeObj] of iterObjOrArray(rawNodes)) {
    if (nodeObj.isProxy === true) continue

    const id = finiteNum(nodeObj.id) ?? finiteNum(rawKey) ?? finiteNum(nodeObj.skill)
    if (id === undefined) continue

    const skillRef = nonEmpty(nodeObj.skill_id) ?? finiteNum(nodeObj.skill)
    const skillData = skillRef !== undefined ? skillsByKey.get(String(skillRef)) : skillsByKey.get(String(id))
    const merged = normalizePassiveSkill(skillData ? { ...skillData, ...nodeObj } : nodeObj)
    if (merged.is_just_icon === true) {
      result.decorations.add(id)
      // Some empty mastery placeholders sit exactly on top of genuine allocations.
      if (!nonEmpty(merged.icon)) continue
    }

    const groupId = finiteNum(merged.group ?? merged.parent) ?? nodeToGroup.get(id)
    const orbit = finiteNum(merged.orbit ?? merged.radius)
    const orbitIndex = finiteNum(merged.orbitIndex ?? merged.orbit_index ?? merged.oidx ?? merged.position) ?? 0
    const group = groupId !== undefined ? groups.get(groupId) : undefined

    const directX = finiteNum(merged.x)
    const directY = finiteNum(merged.y)

    let x = 0
    let y = 0
    let orbitAngle: number | undefined
    let radius: number | undefined

    if (directX !== undefined && directY !== undefined) {
      x = directX
      y = directY
    } else if (group) {
      if (orbit === undefined || orbit <= 0) {
        x = group.x
        y = group.y
        radius = 0
        orbitAngle = 0
      } else {
        const r = orbitRadii[orbit] ?? DEFAULT_ORBIT_RADII[orbit] ?? 0
        const count = skillsPerOrbit[orbit] ?? DEFAULT_SKILLS_PER_ORBIT[orbit] ?? 1
        const angle = orbitAngleRadians(orbitIndex, count)
        x = group.x + r * Math.sin(angle)
        y = group.y - r * Math.cos(angle)
        radius = r
        orbitAngle = angle
      }
    }

    if (!Number.isFinite(x)) x = 0
    if (!Number.isFinite(y)) y = 0

    const flags = resolveNodeKind(merged)
    const connections = [
      ...connectionIds(merged.out),
      ...connectionIds(merged.in),
      ...connectionIds(merged.connections),
      ...connectionIds(merged.neighbors)
    ]

    const parsed: ParsedTreeNode = {
      id,
      name: nonEmpty(merged.name) ?? `Passive ${id}`,
      kind: flags.kind,
      x,
      y,
      stats: stringList(merged.stats),
      flavourText:nonEmpty(merged.flavour_text),
      isAscendancy: flags.isAscendancy,
      isKeystone: flags.isKeystone,
      isNotable: flags.isNotable,
      isClassStart: flags.isClassStart,
      isAscendancyStart: flags.isAscendancyStart,
      isGenericAttribute: merged.isGenericAttribute,
      connections
    }

    if(Array.isArray(merged.connections))for(const c of merged.connections){
      if(!isObj(c))continue
      const to=finiteNum(c.id), orbit=finiteNum(c.radius)
      if(to===undefined||orbit===undefined)continue
      parsed.arcs??=new Map()
      parsed.arcs.set(to, Math.sign(orbit)*(orbitRadii[Math.abs(orbit)]??0))
    }
    const icon = formatIconUrl(nonEmpty(merged.icon))
    if (icon) parsed.icon = icon
    if (flags.ascendancyName) parsed.ascendancyName = flags.ascendancyName
    if (groupId !== undefined && group) {
      parsed.group = groupId
      parsed.groupX = group.x
      parsed.groupY = group.y
    }
    if (orbit !== undefined) parsed.orbit = orbit
    if (orbitAngle !== undefined) parsed.orbitAngle = orbitAngle
    if (radius !== undefined) parsed.radius = radius

    result.graph.set(id, parsed)
  }

  return result
}

function computeBounds(
  nodes: ReadonlyArray<{ x: number; y: number }>
): { minX: number; maxX: number; minY: number; maxY: number } {
  if (nodes.length === 0) return { minX: 0, maxX: 0, minY: 0, maxY: 0 }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    if (n.x < minX) minX = n.x
    if (n.x > maxX) maxX = n.x
    if (n.y < minY) minY = n.y
    if (n.y > maxY) maxY = n.y
  }
  return { minX, maxX, minY, maxY }
}

function resolveJewelLabel(
  itemRef: string | number | undefined,
  itemsMap: Record<string, Record<string, unknown>> | undefined
): string | undefined {
  if (itemRef === undefined) return undefined
  const key = String(itemRef)
  const raw = itemsMap?.[key]
  if (isObj(raw)) {
    const name = nonEmpty(raw.name)
    if (name) return name
    const base = nonEmpty(raw.base)
    if (base) return humanizeMetadataId(base)
  }
  return key
}

function pickProfileVariant(doc: GuideDoc, variantIndex: number): Poe2PlannerVariant | undefined {
  const profiles = doc.profile?.data.profiles ?? []
  if (profiles.length === 0) return undefined
  if (variantIndex >= 0 && variantIndex < profiles.length) return profiles[variantIndex]
  if (doc.defaultVariant !== undefined && doc.defaultVariant >= 0 && doc.defaultVariant < profiles.length) {
    return profiles[doc.defaultVariant]
  }
  return profiles.find((p) => !p.hidden) ?? profiles[0]
}

/**
 * Build the complete 2D passive tree view model for a GuideDoc variant at an optional step index.
 * Gracefully degrades to an empty graph + intact step/allocation list when `treeData` is missing or partial.
 */
export function buildPassiveTreeView(
  doc: GuideDoc,
  variantIndex: number,
  treeData: unknown,
  stepIndex?: number,
  level?:number,
  lookup?:import('../gamedata/lookup').GameDataLookup,
  mode:import('@shared/poe2-types').PassiveTreeMode='main'
): PassiveTreeViewModel {
  const raw=pickProfileVariant(doc,variantIndex)
  const variant=raw?forLevel(raw,level):raw
  const atlas=mode==='atlas'
  const passiveVariant = selectPassiveVariant(atlas?{passives:variant?.atlas} as Poe2PlannerVariant:variant)
  const source=isObj(treeData)?treeData:{}
  const branch=atlas?source.atlas_passive_tree:source.passive_tree
  const { graph, decorations } = parseTreeGraph(atlas?{...source,passive_tree:branch??{}}:treeData)
  const roots=new Set(isObj(branch)?numberList(branch.root_passives):[])
  for(const id of roots){const n=graph.get(id);if(n){n.isClassStart=true;n.kind='classStart'}}

  const replay = replayPassiveHistory(passiveVariant, {
    stepIndex,
    describeNode: (id) => decorations.has(id) ? { isJustIcon: true } : graph.get(id) ?? lookup?.passiveNode(id)
  })

  const rawJewels = isObj(passiveVariant?.jewels) ? passiveVariant.jewels : {}
  const itemsMap = doc.profile?.data.items as Record<string, Record<string, unknown>> | undefined

  const nodes: PassiveNodeView[] = []
  let inferredAscendancy: string | undefined

  for (const parsed of graph.values()) {
    const alloc = replay.allocations.get(parsed.id)
    const taken = alloc !== undefined

    if (taken && parsed.ascendancyName && !inferredAscendancy) {
      inferredAscendancy = parsed.ascendancyName
    }

    const resolved=lookup?.passiveNode(parsed.id)
    const viewNode: PassiveNodeView = {
      id: parsed.id,
      name: parsed.name,
      kind: parsed.kind,
      x: parsed.x,
      y: parsed.y,
      stats: resolved?.stats.length ? resolved.stats : parsed.stats,
      taken
    }

    if(parsed.flavourText)viewNode.flavourText=parsed.flavourText
    if (resolved?.icon || parsed.icon) viewNode.icon = resolved?.icon ?? parsed.icon
    if (parsed.ascendancyName) viewNode.ascendancyName = parsed.ascendancyName
    if (alloc) {
      viewNode.order = alloc.order
      viewNode.stepIndex = alloc.stepIndex
      if (alloc.weaponSet !== undefined) viewNode.weaponSet = alloc.weaponSet
    }

    const attrChoice = replay.attributes.get(parsed.id)
    if (attrChoice) viewNode.attributeChoice = attrChoice

    const jewelRef = rawJewels[String(parsed.id)]
    if (jewelRef !== undefined) {
      const label = resolveJewelLabel(jewelRef as string | number, itemsMap)
      if (label) viewNode.jewelItem = label
    }

    nodes.push(viewNode)
  }

  // Deduplicated undirected edges with curved orbit arc metadata when both endpoints share group & orbit
  const edges: PassiveEdgeView[] = []
  const seenEdges = new Set<string>()

  for (const fromNode of graph.values()) {
    for (const toId of fromNode.connections) {
      if (toId === fromNode.id) continue
      const toNode = graph.get(toId)
      if (!toNode) continue

      const aId = Math.min(fromNode.id, toNode.id)
      const bId = Math.max(fromNode.id, toNode.id)
      const edgeKey = `${aId}:${bId}`
      if (seenEdges.has(edgeKey)) continue
      seenEdges.add(edgeKey)

      const allocA = replay.allocations.get(fromNode.id)
      const allocB = replay.allocations.get(toNode.id)
      const taken = allocA !== undefined && allocB !== undefined

      const edge: PassiveEdgeView = {
        from: fromNode.id,
        to: toNode.id,
        taken
      }

      if (taken) {
        const wsA = allocA.weaponSet
        const wsB = allocB.weaponSet
        if ((wsA === 1 || wsB === 1) && wsA !== 2 && wsB !== 2) {
          edge.weaponSet = 1
        } else if ((wsA === 2 || wsB === 2) && wsA !== 1 && wsB !== 1) {
          edge.weaponSet = 2
        }
      }

      const signed=fromNode.arcs?.get(toId)
      if(signed!==undefined){
        const dx=toNode.x-fromNode.x,dy=toNode.y-fromNode.y
        const distance=Math.hypot(dx,dy),r=Math.abs(signed)
        if(distance>0 && distance<2*r){
          const offset=Math.sign(signed)*Math.sqrt(r*r-distance*distance/4)/distance
          const x=(fromNode.x+toNode.x)/2+offset*dy
          const y=(fromNode.y+toNode.y)/2-offset*dx
          const a=Math.atan2(fromNode.y-y,fromNode.x-x)
          const b=Math.atan2(toNode.y-y,toNode.x-x)
          const diff=(b-a+TWO_PI)%TWO_PI
          const start=diff<=Math.PI?a:b
          Object.assign(edge,{curved:true,groupX:x,groupY:y,radius:r,startAngle:start,endAngle:start+Math.min(diff,TWO_PI-diff)})
        }
      }else if (
        fromNode.group !== undefined &&
        fromNode.group === toNode.group &&
        fromNode.orbit !== undefined &&
        fromNode.orbit > 0 &&
        fromNode.orbit === toNode.orbit &&
        fromNode.radius !== undefined &&
        fromNode.radius > 0 &&
        fromNode.orbitAngle !== undefined &&
        toNode.orbitAngle !== undefined &&
        fromNode.groupX !== undefined &&
        fromNode.groupY !== undefined &&
        fromNode.kind !== 'mastery' &&
        toNode.kind !== 'mastery'
      ) {
        const aCanvas = fromNode.orbitAngle - Math.PI / 2
        const bCanvas = toNode.orbitAngle - Math.PI / 2
        const diff = (((bCanvas - aCanvas) % TWO_PI) + TWO_PI) % TWO_PI
        if (diff > 1e-6 && Math.abs(diff - TWO_PI) > 1e-6) {
          edge.curved = true
          edge.groupX = fromNode.groupX
          edge.groupY = fromNode.groupY
          edge.radius = fromNode.radius
          if (diff <= Math.PI) {
            edge.startAngle = aCanvas
            edge.endAngle = aCanvas + diff
          } else {
            edge.startAngle = bCanvas
            edge.endAngle = bCanvas + (TWO_PI - diff)
          }
        }
      }

      edges.push(edge)
    }
  }

  const rawAsc =
    (typeof variant?.ascendancy === 'string' ? variant.ascendancy : undefined) ??
    doc.ascendancy ??
    doc.profile?.ascendancy
  const resolvedAsc = rawAsc ? resolvePoe2Ascendancy(rawAsc).ascendancy ?? rawAsc : undefined
  const ascendancyName = atlas?undefined:resolvedAsc ?? inferredAscendancy

  const bounds = computeBounds(nodes)
  let ascendancyBounds: { minX: number; maxX: number; minY: number; maxY: number } | undefined
  if (ascendancyName) {
    const ascLower = ascendancyName.toLowerCase()
    const ascNodes = nodes.filter((n) => n.ascendancyName?.toLowerCase() === ascLower)
    if (ascNodes.length > 0) {
      ascendancyBounds = computeBounds(ascNodes)
    }
  }

  const view: PassiveTreeViewModel = {
    nodes,
    edges,
    bounds,
    steps: replay.steps,
    activeStepIndex: replay.activeStepIndex,
    allocatedIds: replay.allocatedIds,
    allocationOrder: replay.allocationOrder,
    weaponSet1Ids: replay.weaponSet1Ids,
    weaponSet2Ids: replay.weaponSet2Ids,
    totalPoints: replay.totalPoints,
    ascendancyPoints: replay.ascendancyPoints,
    attributeTotals: replay.attributeTotals
  }

  if (ascendancyName) view.ascendancyName = ascendancyName
  if (ascendancyBounds) view.ascendancyBounds = ascendancyBounds

  return view
}
