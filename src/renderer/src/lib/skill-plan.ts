import type { GemRef, SkillStep } from '@shared/poe2-types'
import { progressionChanges } from '@shared/progression'
import { isGemChecked } from './ui-helpers'

export function previewStage(active: SkillStep | undefined, current: number, steps: SkillStep[], requested?: number) {
  if (!active || requested === undefined || requested === current || !steps[requested]) {
    return { active, step: active, index: current, preview: false, changes: [] as string[] }
  }
  const step = steps[requested]
  const changes = progressionChanges(active, step)
  // A reorder can change which two supports fit, even if the set of gems stays identical.
  const old = active.groups.filter(g => g.enabled !== false)
  for (const group of step.groups) {
    if (group.enabled === false) continue
    const i = old.findIndex(g => g.active.id === group.active.id)
    if (i < 0) continue
    const before = old.splice(i, 1)[0].supports.map(g => g.id)
    const after = group.supports.map(g => g.id)
    if (before.length !== after.length || before.every((id, j) => after[j] === id)) continue
    after.sort()
    if (before.sort().every((id, j) => after[j] === id)) {
      changes.push(group.active.name + ' order · ' + group.supports.map(g => g.name).join(' → '))
    }
  }
  const delta = step.totalSpirit - active.totalSpirit
  if (delta) changes.push((delta > 0 ? '+' : '') + delta + ' Spirit reserved')
  return { active, step, index: requested, preview: true, changes }
}

export interface PlannedGem {
  gem: GemRef
  groupIndex: number
  target?: string
  socket?: number
  checked: boolean
  needsSocket: boolean
  needsLevel: boolean
  targetLevel?: number
}

export function planSkillGems(
  step: SkillStep | undefined,
  variant: number,
  checks: Record<string, boolean>,
  limits: Array<number | undefined>,
  level: number
) {
  const now: PlannedGem[] = []
  const later: PlannedGem[] = []
  const byGroup: number[] = []
  const groups = step?.groups.map((group, groupIndex) => {
    const enabled = group.enabled !== false
    const limit = limits[groupIndex]
    byGroup.push(0)
    const makeItem = (gem: GemRef, socket?: number): PlannedGem => {
      const checked = isGemChecked(checks, {
        variantIndex: variant, stepIndex: step.index, groupIndex, groupId: group.id, gemId: gem.id
      })
      const needsSocket = socket !== undefined && limit !== undefined && socket > limit
      const targetLevel = socket !== undefined && validLevel(group.active.requiredLevel) && group.active.requiredLevel > level
        ? group.active.requiredLevel : undefined
      const needsLevel = !!targetLevel || (validLevel(gem.requiredLevel) && gem.requiredLevel > level)
      const target = socket !== undefined ? group.active.name : undefined
      const item = { gem, groupIndex, socket, target, checked, needsSocket, needsLevel, targetLevel }
      if (enabled && !checked) {
        byGroup[groupIndex]++
        if (needsLevel || needsSocket) later.push(item)
        else now.push(item)
      }
      return item
    }
    const active = makeItem(group.active)
    // Preserve the guide's one-based socket order when some supports are already checked.
    const supports = group.supports.map((gem, i) => makeItem(gem, i + 1))
    const next = enabled ? supports.find(s => !s.checked && !s.needsLevel && !s.needsSocket) : undefined
    const upgrade = enabled ? supports.find(s => s.needsSocket) : undefined
    return { active, supports, next, upgrade }
  }) ?? []
  return { groups, now, later, byGroup }
}

function validLevel(n?: number): n is number {
  return n !== undefined && Number.isSafeInteger(n) && n > 0 && n <= 100
}

export function acquisitionHint(gem: GemRef) {
  const kinds = { active: 'Skill', spirit: 'Spirit', meta: 'Spirit', support: 'Support' }
  // A rank II support can require an uncut tier III. Neither rank nor guide level proves a cut.
  const cut = validLevel(gem.uncutTier) && gem.uncutTier <= 20
    ? 'Uncut ' + kinds[gem.kind] + (gem.kind === 'support' ? ' · Tier ' : ' · Lv ') + gem.uncutTier
    : 'Cut unknown'
  return [
    cut,
    validLevel(gem.requiredLevel) && 'Requires Lv ' + gem.requiredLevel,
    validLevel(gem.level) && gem.kind !== 'support' && 'Guide Lv ' + gem.level
  ].filter(Boolean).join(' · ')
}

export function shoppingText(plan: ReturnType<typeof planSkillGems>) {
  const line = (item: PlannedGem) => [
    item.gem.name + (item.target ? ' → ' + item.target + ' #' + item.socket : ''),
    acquisitionHint(item.gem),
    item.targetLevel && item.target + ' requires Lv ' + item.targetLevel,
    item.needsSocket && 'Needs socket ' + item.socket
  ].filter(Boolean).join(' · ')
  return [
    ...(plan.now.length ? ['Now', ...plan.now.map(line)] : []),
    ...(plan.later.length ? ['Later', ...plan.later.map(line)] : [])
  ].join('\n')
}
