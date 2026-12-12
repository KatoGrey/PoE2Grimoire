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

/** Only removals of allocated nodes before or alongside the next point in this lane. */
export function upcomingRefunds(tree: PassiveTreeViewModel, route: ReturnType<typeof passiveRoute>) {
  const names = new Map<number, string>()
  const limit = route.next?.stepIndex ?? tree.steps.length - 1
  for (const step of tree.steps) {
    if (step.index > limit) break
    if (step.index <= route.step) continue
    for (const id of step.refunds ?? []) {
      if (!route.done.has(id)) continue
      const n = route.byId.get(id)
      names.set(id, n?.name || n?.stats[0] || 'Node #' + id)
    }
  }
  return [...names.values()]
}
