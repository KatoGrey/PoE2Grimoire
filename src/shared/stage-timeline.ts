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

export function stageTimeline(
  steps: SkillStep[], level: number, entry: Selection, variant: number
): TimelinePlan | undefined {
  if (steps.length < 2 || !steps.some(s => s.groups.some(g => g.enabled !== false))) return
  const chosen = validManualStep(entry, variant, steps.length)
  const current = chosen ?? selectSkillStepForLevel(steps, level)
  return { steps, current, manual: chosen !== undefined, next: steps[current + 1] }
}

interface Placement {
  gem: GemRef
  skillId: string
  slot: StageSlot
}

function placements(step: SkillStep | undefined): Placement[] {
  const result: Placement[] = []
  const groups = step?.groups.filter(g => g.enabled !== false) ?? []
  const seen = new Map<string, number>()
  for (const { active, supports, weaponSet } of groups) {
    // Repeated copies within one set follow their order in the guide.
    const key = weaponSet + ':' + active.id
    const ordinal = (seen.get(key) ?? 0) + 1
    seen.set(key, ordinal)
    const repeated = groups.filter(g => g.weaponSet === weaponSet && g.active.id === active.id).length > 1
    const slot = { skill: active.name, weaponSet, copy: repeated ? ordinal : undefined }
    result.push({ gem: active, skillId: active.id, slot })
    supports.forEach((gem, i) => {
      result.push({ gem, skillId: active.id, slot: { ...slot, socket: i + 1 } })
    })
  }
  return result
}

// Group IDs contain the stage index. Match by skill and set, reserving every unchanged
// copy before pairing the remaining copies with moves in guide order.
function compare(before: SkillStep | undefined, stage: SkillStep): StageChange[] {
  const old = placements(before)
  const incoming = placements(stage)
  const matched = new Map<Placement, Placement>()
  const sameSkill = (a: Placement, b: Placement) =>
    a.skillId === b.skillId && a.slot.weaponSet === b.slot.weaponSet && (a.slot.copy ?? 1) === (b.slot.copy ?? 1)
  const sameSlot = (a: Placement, b: Placement) => sameSkill(a, b) && a.slot.socket === b.slot.socket
  for (const match of [sameSlot, sameSkill, () => true]) {
    for (const target of incoming) {
      if (matched.has(target)) continue
      const i = old.findIndex(source =>
        source.gem.id === target.gem.id &&
        (source.slot.socket === undefined) === (target.slot.socket === undefined) &&
        match(source, target)
      )
      if (i >= 0) matched.set(target, old.splice(i, 1)[0])
    }
  }
  const changes: StageChange[] = []
  for (const target of incoming) {
    const source = matched.get(target)
    const { gem, slot: to } = target
    if (!source) changes.push({ kind: 'add', gem, to })
    else if (!sameSlot(source, target)) changes.push({ kind: 'move', gem, from: source.slot, to })
  }
  for (const { gem, slot } of old) changes.push({ kind: 'remove', gem, from: slot })
  return changes
}

/** Preview a single boundary in author order. The opening stage lists the starting setup. */
export function stageTransition({ steps, current, next }: TimelinePlan, preview?: number) {
  const index = preview !== undefined && steps[preview] ? preview : next ? current + 1 : current
  const before: SkillStep | undefined = steps[index - 1]
  const stage = steps[index]
  const missing = !stage.groups.length || before?.groups.length === 0
  return { index, before, stage, missing, changes: missing ? [] : compare(before, stage) }
}
