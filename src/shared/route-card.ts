import type { CompanionState, PassiveTreeViewModel } from './poe2-types'
import type { passiveRoute } from './passive-route'
import type { Pin } from './types'

export const routePin = { kind: 'route', id: 'live-route' } as const satisfies Pin
export type RouteStep = NonNullable<CompanionState['passiveNextSteps']>[number]
export function routeStep(point: RouteStep) {
  const attribute =
    point.attributeChoice && { dex: 'Dexterity', str: 'Strength', int: 'Intelligence' }[point.attributeChoice]
  const title = attribute ? '+5 ' + attribute : point.name || point.stats[0] || 'Travel node'
  return title + (point.weaponSet ? ' · Set ' + (point.weaponSet === 1 ? 'I' : 'II') : '')
}

export function nearestLandmark(c: CompanionState) {
  const { nextKeystone: k, nextNotable: n } = c
  return !k || (n && n.stepsAway < k.stepsAway) ? n : k
}

/** Refunds in this lane up to the next point or a proposed jump, including temporary allocations. */
export function upcomingRefunds(
  tree: PassiveTreeViewModel,
  route: ReturnType<typeof passiveRoute>,
  limit = route.next?.stepIndex ?? tree.steps.length - 1
) {
  const names = new Map<number, string>()
  const active = new Set(route.done)
  for (const step of tree.steps) {
    if (step.index > limit) break
    if (step.index <= route.step) continue
    for (const id of step.refunds ?? []) {
      if (!active.delete(id)) continue
      const n = route.byId.get(id)
      names.set(id, n?.name || n?.stats[0] || 'Node #' + id)
    }
    for (const { id } of step.additions ?? []) if (route.pointById.has(id)) active.add(id)
  }
  return [...names.values()]
}
