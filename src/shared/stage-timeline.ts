import type { GemRef, SkillGroup, SkillStep } from './poe2-types'
import { selectSkillStepForLevel } from './progression'
import { validManualStep } from './skill-selection'
import type { LibraryEntry } from './types'

type Selection = Pick<LibraryEntry, 'variant' | 'skillStep' | 'skillStepsByVariant'>

export interface TimelinePlan {
  steps: SkillStep[]
  current: number
  manual: boolean
  next?: SkillStep
}

export interface StageSlot {
  skill: string
  weaponSet: SkillGroup['weaponSet']
  copy?: number
  socket?: number
}

export type StageChange =
  | { kind: 'add'; gem: GemRef; to: StageSlot }
  | { kind: 'move'; gem: GemRef; from: StageSlot; to: StageSlot }
  | { kind: 'remove'; gem: GemRef; from: StageSlot }

interface GemRankChange {
  gem: GemRef
  slot: StageSlot
  level?: { from: number; to: number }
  quality?: { from: number; to: number }
}

export function stageTimeline(
  steps: SkillStep[], level: number, entry: Selection, variant: number
): TimelinePlan | undefined {
  if (steps.length < 2 || !steps.some(s => s.groups.some(g => g.enabled !== false))) return
  const chosen = validManualStep(entry, variant, steps.length)
  const current = chosen ?? selectSkillStepForLevel(steps, level)
  return { steps, current, manual: chosen !== undefined, next: steps[current + 1] }
}

interface Setup {
  active: GemRef
  supports: GemRef[]
  slot: StageSlot
}

function setups(step: SkillStep | undefined): Setup[] {
  const groups = step?.groups.filter(g => g.enabled !== false) ?? []
  const seen = new Map<string, number>()
  return groups.map(({ active, supports, weaponSet }) => {
    // Numbering identifies the copy on screen, independent of its position in other stages.
    const key = weaponSet + ':' + active.id
    const ordinal = (seen.get(key) ?? 0) + 1
    seen.set(key, ordinal)
    const repeated = groups.filter(g => g.weaponSet === weaponSet && g.active.id === active.id).length > 1
    const slot = { skill: active.name, weaponSet, copy: repeated ? ordinal : undefined }
    return { active, supports, slot }
  })
}

interface Placement {
  gem: GemRef
  setup: Setup
  slot: StageSlot
}

function placements(groups: Setup[]): Placement[] {
  const result: Placement[] = []
  for (const setup of groups) {
    const { active, supports, slot } = setup
    result.push({ gem: active, setup, slot })
    supports.forEach((gem, i) => {
      result.push({ gem, setup, slot: { ...slot, socket: i + 1 } })
    })
  }
  return result
}

// Reserve all exact matches before assigning the remaining copies in guide order.
function pair<T>(previous: T[], incoming: T[], passes: ((source: T, target: T) => boolean)[]) {
  const unused = previous.slice()
  const matched = new Map<T, T>()
  for (const match of passes) {
    for (const target of incoming) {
      if (matched.has(target)) continue
      const i = unused.findIndex(source => match(source, target))
      if (i >= 0) matched.set(target, unused.splice(i, 1)[0])
    }
  }
  return { matched, unused }
}

function changedValue(from?: number, to?: number) {
  if (from !== undefined && to !== undefined && Number.isFinite(from) && Number.isFinite(to) && from !== to) {
    return { from, to }
  }
}

function compare(before: SkillStep | undefined, stage: SkillStep) {
  const old = setups(before)
  const next = setups(stage)
  const sameSkill = (a: Setup, b: Setup) => a.active.id === b.active.id && a.slot.weaponSet === b.slot.weaponSet
  const sameLinks = (a: Setup, b: Setup) => sameSkill(a, b) && a.supports.length === b.supports.length &&
    a.supports.every((s, i) => s.id === b.supports[i].id)
  const sameRank = (a: GemRef, b: GemRef) => a.level === b.level && a.quality === b.quality
  const identical = (a: Setup, b: Setup) => sameLinks(a, b) && sameRank(a.active, b.active) &&
    a.supports.every((s, i) => sameRank(s, b.supports[i]))
  const groups = pair(old, next, [identical, sameLinks, sameSkill])
  const incoming = placements(next)
  const sameGem = (a: Placement, b: Placement) => a.gem.id === b.gem.id && !!a.slot.socket === !!b.slot.socket
  const sameSetup = (a: Placement, b: Placement) => sameGem(a, b) && groups.matched.get(b.setup) === a.setup
  const sameSlot = (a: Placement, b: Placement) => sameSetup(a, b) && a.slot.socket === b.slot.socket
  // Preserve linked gems, then reserve displaced copies with exact ranks. A partial
  // match needs at least one known value in common and no conflicting values.
  const exactRank = (a: Placement, b: Placement) => sameGem(a, b) && sameRank(a.gem, b.gem)
  const knownRank = (a: Placement, b: Placement) => sameGem(a, b) &&
    ((Number.isFinite(a.gem.level) && a.gem.level === b.gem.level) ||
      (Number.isFinite(a.gem.quality) && a.gem.quality === b.gem.quality)) &&
    !changedValue(a.gem.level, b.gem.level) && !changedValue(a.gem.quality, b.gem.quality)
  const { matched, unused } = pair(placements(old), incoming, [sameSlot, sameSetup, exactRank, knownRank, sameGem])
  const changes: StageChange[] = []
  const ranks: GemRankChange[] = []
  for (const target of incoming) {
    const source = matched.get(target)
    const { gem, slot: to } = target
    if (!source) {
      changes.push({ kind: 'add', gem, to })
      continue
    }
    if (!sameSlot(source, target)) changes.push({ kind: 'move', gem, from: source.slot, to })
    const level = changedValue(source.gem.level, gem.level)
    const quality = changedValue(source.gem.quality, gem.quality)
    if (level || quality) ranks.push({ gem, slot: to, level, quality })
  }
  for (const { gem, slot } of unused) changes.push({ kind: 'remove', gem, from: slot })
  return { changes, ranks }
}

/** Preview a single boundary in author order. The opening stage lists the starting setup. */
export function stageTransition({ steps, current, next }: TimelinePlan, preview?: number) {
  const index = preview !== undefined && steps[preview] ? preview : next ? current + 1 : current
  const before: SkillStep | undefined = steps[index - 1]
  const stage = steps[index]
  const missing = !stage.groups.length || before?.groups.length === 0
  const diff = missing ? { changes: [], ranks: [] } : compare(before, stage)
  return { index, before, stage, missing, ...diff }
}
