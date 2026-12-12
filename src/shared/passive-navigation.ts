import { sanitizeMarkers, type PassiveMarker, type passiveRoute } from './passive-route'
import { summarizePassiveTreeStats } from './passive-stats-summary'
import type { PassiveNodeView, PassiveTreeViewModel } from './poe2-types'
import type { RouteStep } from './route-card'
import type { LibraryEntry } from './types'

type Route = ReturnType<typeof passiveRoute>

export function markerSource(entry: Pick<LibraryEntry, 'key' | 'addedAt' | 'capturedAt'>, variant: number, trial: boolean) {
  return JSON.stringify([entry.key, entry.addedAt, entry.capturedAt, variant, trial])
}

/** Compare playable visits in this lane. Global order includes other lanes, and refunds change point costs. */
export function markerChange(route: Route, point: Pick<RouteStep, 'id' | 'visit' | 'order'>) {
  const i = route.points.findIndex(p => p.id === point.id && p.visit === point.visit && p.order === point.order)
  if (i < 0) return
  const before = route.points.length - route.upcoming.length
  const distance = i + 1 - before
  return {
    target: { id: point.id, visit: route.points[i].visit },
    distance,
    review: Math.abs(distance) > 1,
    affected: route.points.slice(Math.min(before, i + 1), Math.max(before, i + 1))
  }
}

export function sameMarker(a: PassiveMarker | null, b: PassiveMarker | null) {
  return a === b || (a !== null && b !== null && typeof a === 'object' && typeof b === 'object' &&
    a.id === b.id && a.visit === b.visit)
}

export function readMarkerUndo(raw: string | null, scope: string, current: PassiveMarker | null) {
  if (!raw) return
  try {
    const record = JSON.parse(raw)
    if (record?.scope !== scope) return
    const parse = (value: unknown) => value === null ? null : sanitizeMarkers({ 0: value })[0]
    const at = parse(record.at)
    const back = parse(record.back)
    if (at !== undefined && back !== undefined && sameMarker(at, current) && !sameMarker(at, back)) return { back }
  } catch { /* Ignore damaged local records. */ }
}

/** A path may use only a shared node or the destination's own weapon set. */
function compatible(from: { weaponSet?: 1 | 2 }, to: { weaponSet?: 1 | 2 }) {
  return !from.weaponSet || from.weaponSet === to.weaponSet
}

/** One real incoming edge per step. A guide can jump across branches or refund the prior allocation. */
export function routeArrows(tree: PassiveTreeViewModel, route: Route, count = 4): [number, number][] {
  const arrows: [number, number][] = []
  const active = new Map(route.visited.map(p => [p.id, p]))
  let step = route.step
  for (const point of route.upcoming.slice(0, count)) {
    while (step < point.stepIndex) {
      for (const id of tree.steps[++step]?.refunds ?? []) active.delete(id)
    }
    let source: typeof point | undefined
    for (const edge of tree.edges) {
      const id = edge.from === point.id ? edge.to : edge.to === point.id ? edge.from : undefined
      const node = id === undefined ? undefined : active.get(id)
      if (node && node.id !== point.id && node.ascendancyName === point.ascendancyName &&
          compatible(node, point) && compatible(edge, point) &&
          (!source || node.order > source.order)) source = node
    }
    if (source) arrows.push([source.id, point.id])
    active.set(point.id, point)
  }
  return arrows
}

const directions = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right']
export function navigationHints(tree: PassiveTreeViewModel, route: Route) {
  const arrows = routeArrows(tree, route)
  const next = route.next
  const link = arrows.find(([, to]) => to === next?.id)
  const from = link && route.pointById.get(link[0])
  const direction = from && next && (next.x !== from.x || next.y !== from.y)
    ? directions[(Math.round(Math.atan2(next.y - from.y, next.x - from.x) * 4 / Math.PI) + 8) % 8]
    : undefined
  const distance = (n: PassiveNodeView) => next ? Math.hypot(n.x - next.x, n.y - next.y) : Infinity
  const nearby = next ? tree.nodes.filter(n => n.ascendancyName === next.ascendancyName &&
    !['mastery', 'ascendancyStart', 'classStart'].includes(n.kind) && !route.pointById.has(n.id) &&
    distance(n) <= 220).sort((a, b) => distance(a) - distance(b)).slice(0, 2) : []
  return { arrows, from, direction, nearby }
}

/** Breadth-first search from every compatible allocation. No geometric shortcuts or inferred starts. */
export function shortestPassivePath(tree: PassiveTreeViewModel, route: Route, id: number) {
  const target = route.pointById.get(id) ?? route.byId.get(id)
  if (target?.kind !== 'notable') return
  const graph = new Map<number, number[]>()
  for (const n of tree.nodes) {
    if (n.kind === 'classStart' || n.kind === 'ascendancyStart' || n.kind === 'mastery') continue
    if (n.ascendancyName !== target.ascendancyName || (n.kind === 'ascendancy' && !target.ascendancyName)) continue
    if (compatible(route.pointById.get(n.id) ?? n, target)) graph.set(n.id, [])
  }
  for (const edge of tree.edges) {
    if (!compatible(edge, target) || !graph.has(edge.from) || !graph.has(edge.to)) continue
    graph.get(edge.from)!.push(edge.to)
    graph.get(edge.to)!.push(edge.from)
  }
  const queue = route.visited.filter(p => graph.has(p.id)).map(p => p.id)
  const parent = new Map<number, number | undefined>(queue.map(n => [n, undefined]))
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i]
    if (node === id) {
      const path: number[] = []
      for (let at: number | undefined = node; at !== undefined; at = parent.get(at)) path.push(at)
      return path.reverse()
    }
    for (const next of graph.get(node)!) {
      if (parent.has(next)) continue
      parent.set(next, node)
      queue.push(next)
    }
  }
}

/** First supported positive direct bonus beyond attribute travel. Report that node's bonus only. */
export function statMilestone(points: RouteStep[]) {
  for (const [i, point] of points.entries()) {
    if (!point.stats.length) continue
    const node: PassiveNodeView = { ...point, taken: true, x: 0, y: 0 }
    const { rows } = summarizePassiveTreeStats([node], new Set([point.id]), new Set(), point.weaponSet)
    const bonus = rows.find(row => row.category !== 'attributes' && row.current > 0)
    if (bonus) return {
      order: point.order, name: point.name, away: i + 1, weaponSet: point.weaponSet,
      stat: '+' + bonus.current + (bonus.unit === 'pct' ? '%' : '') + ' ' + bonus.label
    }
  }
}
