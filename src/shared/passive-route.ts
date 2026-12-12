import type { PassiveNodeView, PassiveTreeViewModel } from './poe2-types'
import { passiveStepAt } from './progression'

/** Older libraries stored just a node ID and resolved it to its final allocation. */
export type PassiveMarker = number | { id: number; visit: number }

export function sanitizeMarkers(raw: unknown): Record<number, PassiveMarker> {
  const markers: Record<number, PassiveMarker> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return markers
  for (const [key, value] of Object.entries(raw)) {
    const variant = Number(key)
    if (!Number.isSafeInteger(variant) || variant < 0 || String(variant) !== key) continue
    if (Number.isSafeInteger(value)) markers[variant] = value
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const { id, visit } = value
      if (Number.isSafeInteger(id) && Number.isSafeInteger(visit) && visit > 0)
        markers[variant] = { id, visit }
    }
  }
  return markers
}

export interface RoutePoint extends PassiveNodeView {
  order: number
  stepIndex: number
  /** One-based allocation count for this node, including earlier refunded visits. */
  visit: number
}

/** An unrelated point inserted earlier in the guide does not shift an ID and visit checkpoint. */
export function passiveRoute(
  tree: PassiveTreeViewModel,
  level: number,
  bonus = 0,
  marker?: PassiveMarker,
  preview?: number,
  lane: 'main' | 'ascendancy' | 'atlas' = 'main'
) {
  const byId = new Map(tree.nodes.map((n) => [n.id, n]))
  const points: RoutePoint[] = []
  const visits = new Map<number, number>()
  const history = tree.steps.some((s) => s.additions?.length)
  let order = 0
  const add = (id: number, stepIndex: number, weaponSet?: 1 | 2) => {
    const n = byId.get(id)
    if (!n || n.kind === 'classStart' || n.kind === 'ascendancyStart' || n.kind === 'mastery') return
    order++
    if (lane !== 'atlas' && (lane === 'ascendancy') !== !!(n.ascendancyName || n.kind === 'ascendancy')) return
    const visit = (visits.get(id) ?? 0) + 1
    visits.set(id, visit)
    points.push({ ...n, order, stepIndex, visit, weaponSet: history ? weaponSet : n.weaponSet })
  }
  if (history) {
    for (const step of tree.steps) for (const p of step.additions ?? []) add(p.id, step.index, p.weaponSet)
  } else {
    tree.allocationOrder.forEach((id) => add(id, byId.get(id)?.stepIndex ?? points.length))
  }
  const exactVisit = ({ id, visit }: Exclude<PassiveMarker, number>) =>
    points.find((p) => p.id === id && p.visit === visit)
  // An explicit visit lost to a guide update must not confirm a different one.
  const saved = typeof marker === 'number'
    ? points.findLast((p) => p.id === marker)
    : marker && exactVisit(marker)
  const budgetStep = tree.steps.length ? (passiveStepAt(tree.steps, level, bonus) ?? -1) : level - 2 + bonus
  const auto = lane === 'ascendancy' ? -1 : budgetStep
  const step = Math.min(
    tree.steps.length ? tree.steps.length - 1 : points.length - 1,
    Math.max(-1, preview ?? saved?.stepIndex ?? auto)
  )
  // Preview and legacy markers cover a whole history step. A new marker can
  // stop within a batch, so each click advances by one allocation.
  const cutoff = preview === undefined && typeof marker === 'object' ? saved?.order : undefined
  const refundedAt = new Map<number, number>()
  if (history) {
    for (const s of tree.steps) {
      if (s.index > step) break
      for (const id of s.refunds ?? []) refundedAt.set(id, s.index)
    }
  }
  const active = new Map<number, RoutePoint>()
  const upcoming: RoutePoint[] = []
  for (const p of points) {
    if (p.stepIndex > step || (cutoff !== undefined && p.order > cutoff)) upcoming.push(p)
    // A refund happens before any additions in the same step.
    else if (p.stepIndex >= (refundedAt.get(p.id) ?? -1)) active.set(p.id, p)
  }
  const visited = [...active.values()]
  const done = new Set(active.keys())
  // Count the actual partial batch. The two weapon sets share a point budget.
  const split = [0, 0, 0]
  for (const p of visited) split[p.weaponSet ?? 0]++
  const allocatedPoints = lane === 'main' ? split[0] + Math.max(split[1], split[2]) : visited.length
  // A map coordinate represents the active visit, otherwise the nearest
  // future visit, otherwise the last (now refunded) visit.
  const pointById = new Map(points.map((p) => [p.id, p]))
  for (let i = upcoming.length - 1; i >= 0; i--) pointById.set(upcoming[i].id, upcoming[i])
  for (const p of visited) pointById.set(p.id, p)
  const pointFor = (selection: PassiveMarker) =>
    typeof selection === 'number' ? pointById.get(selection) : exactVisit(selection)
  const current = preview === undefined && saved ? saved : visited.at(-1)
  return {
    step,
    allocatedPoints,
    total: order,
    points,
    byId,
    pointById,
    pointFor,
    done,
    current,
    upcoming,
    next: upcoming[0] as RoutePoint | undefined,
    confirmed: !!saved && preview === undefined,
    visited
  }
}
