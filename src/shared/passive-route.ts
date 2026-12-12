import type { PassiveNodeView, PassiveTreeViewModel } from './poe2-types'
import { passiveStepAt } from './progression'

export interface RoutePoint extends PassiveNodeView {
  order: number
  stepIndex: number
}

/** The checkpoint refers to a node id, so inserting a point earlier in the guide doesn't shift it. */
export function passiveRoute(
  tree: PassiveTreeViewModel,
  level: number,
  bonus = 0,
  marker?: number,
  preview?: number,
  lane: 'main' | 'ascendancy' | 'atlas' = 'main'
) {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]))
  const points: RoutePoint[] = []
  let order = 0
  const add = (id: number, stepIndex: number, weaponSet?: 1 | 2) => {
    const n = byId.get(id)
    if (!n || n.kind === 'classStart' || n.kind === 'ascendancyStart' || n.kind === 'mastery') return
    order++
    if (lane !== 'atlas' && (lane === 'ascendancy') !== !!(n.ascendancyName || n.kind === 'ascendancy')) return
    points.push({ ...n, order, stepIndex, weaponSet: weaponSet ?? n.weaponSet })
  }
  if (tree.steps.some((s) => s.additions?.length)) {
    for (const step of tree.steps) for (const p of step.additions ?? []) add(p.id, step.index, p.weaponSet)
  } else {
    tree.allocationOrder.forEach((id) => add(id, byId.get(id)?.stepIndex ?? points.length))
  }
  const pointById = new Map(points.map((p) => [p.id, p]))
  const saved = marker === undefined ? undefined : pointById.get(marker)
  const budgetStep = tree.steps.length ? (passiveStepAt(tree.steps, level, bonus) ?? -1) : level - 2 + bonus
  const auto = lane === 'ascendancy' ? -1 : budgetStep
  const step = Math.min(
    tree.steps.length ? tree.steps.length - 1 : points.length - 1,
    Math.max(-1, preview ?? saved?.stepIndex ?? auto)
  )
  const done = new Set<number>()
  const history = tree.steps.some((s) => s.additions?.length)
  if (history) {
    for (const s of tree.steps) {
      if (s.index > step) break
      for (const id of s.refunds ?? []) done.delete(id)
      for (const p of s.additions ?? []) if (pointById.has(p.id)) done.add(p.id)
    }
  } else for (const p of points) if (p.stepIndex <= step) done.add(p.id)
  const visited = points.filter((p) => p.stepIndex <= step && done.has(p.id))
  const upcoming = points.filter((p) => p.stepIndex > step)
  const current = preview === undefined && saved ? saved : visited.at(-1)
  return {
    step,
    total: order,
    points,
    byId,
    pointById,
    done,
    current,
    upcoming,
    next: upcoming[0] as RoutePoint | undefined,
    confirmed: !!saved && preview === undefined,
    visited
  }
}
