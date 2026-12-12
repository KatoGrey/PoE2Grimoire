import { expect, it } from 'vitest'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { buildPassiveTreeView } from '../src/main/build/passive-tree'
import { buildPassiveRouteProgress, matchOcrPassiveNode } from '../src/main/live/ocr-intelligence'
import { passiveRoute, sanitizeMarkers } from '../src/shared/passive-route'
import type { GuideDoc } from '../src/shared/types'

const doc = {
  profile: {
    data: {
      profiles: [
        {
          passives: {
            history: [1, { add: [2] }, { remove: [1], add: [{ id: 3, set: 1 }] }, { add: [{ id: 4, set: 2 }] }]
          }
        }
      ]
    }
  }
} as unknown as GuideDoc
const data = {
  icons: { '2dart/passive': ['red', 'blue'] },
  translations: [
    {
      name: 'global',
      data: [
        {
          ids: ['accuracy'],
          English: [
            { condition: [{ min: 1 }], string: '{0}% increased [Accuracy|Accuracy Rating]', format: ['#'] },
            {
              condition: [{ max: -1 }],
              string: '{0}% reduced [Accuracy|Accuracy Rating]',
              index_handlers: [['negate']]
            }
          ]
        },
        {
          ids: ['slow'],
          English: [{ string: '{0} seconds', index_handlers: [['milliseconds_to_seconds_2dp_if_required']] }]
        },
        { ids: ['min', 'max'], English: [{ string: 'Adds {0} to {1} [Fire] Damage' }] }
      ]
    }
  ]
}
const tree = {
  passive_tree: {
    nodes: {
      1: { skill_id: 'a', x: 100, y: 30 },
      2: { skill_id: 'b', x: 200, y: 40 },
      3: { skill_id: 'c', x: 300, y: 60 },
      4: { skill_id: 'd', x: 400, y: 60 }
    }
  },
  passive_skills: {
    a: { name: 'A', icon: '2dart/passive/blue', stats: { accuracy: -8, slow: 1250 } },
    b: { name: 'B', stats: { min: 4, max: 12 } },
    c: { name: 'C', is_notable: true },
    d: { name: 'D' }
  }
}
const lookup = createGameDataLookup({ data, tree })
const plan = buildPassiveTreeView(doc, 0, tree, undefined, 20, lookup)
it('draws signed cross-group connections and handles an empty Atlas plan', () => {
  const t = {
    atlas_passive_tree: {
      root_passives: [1],
      nodes: {
        1: { x: 0, y: 0, connections: [{ id: 2, radius: 2 }] },
        2: { x: 100, y: 0, connections: [{ id: 3, radius: -2 }] },
        3: { x: 200, y: 0 }
      }
    }
  }
  const vm = buildPassiveTreeView(doc, 0, t, undefined, undefined, undefined, 'atlas')
  expect(vm.nodes[0].kind).toBe('classStart')
  expect(vm.totalPoints).toBe(0)
  expect(vm.edges[0].groupY).toBeLessThan(0)
  expect(vm.edges[1].groupY).toBeGreaterThan(0)
})
it('does not infer trial completion from ordinary levels or general checkpoints', () => {
  const withTrials = {
    ...plan,
    nodes: plan.nodes.map((n) => (n.id === 3 ? { ...n, ascendancyName: 'Assassin' } : n))
  }
  const route = passiveRoute(withTrials, 80)
  expect(route.done.has(3)).toBe(false)
  expect(passiveRoute(withTrials, 80, 0, 4).done.has(3)).toBe(false)
  const asc = passiveRoute(withTrials, 80, 0, undefined, undefined, 'ascendancy')
  expect(asc.current).toBeUndefined()
  expect(asc.next?.id).toBe(3)
  expect([...passiveRoute(withTrials, 80, 0, 3, undefined, 'ascendancy').done]).toEqual([3])
})
it('uses the same localized lines and icon tiles in tree and sheet', () => {
  expect(lookup.passiveNode(1)?.stats).toEqual(['8% reduced Accuracy Rating', '1.25 seconds'])
  expect(plan.nodes[0].icon).toContain('#tile=1')
  expect(plan.nodes[1].stats).toEqual(['Adds 4 to 12 Fire Damage'])
})
it('shows the first allocation as next at level 1, even if refunded later', () => {
  const r = passiveRoute(plan, 1)
  expect(r.current).toBeUndefined()
  expect(r.next?.id).toBe(1)
  expect(r.done.size).toBe(0)
})
it('keeps level estimates separate from a saved or previewed checkpoint', () => {
  const r = passiveRoute(plan, 20, 0, 2)
  expect(r.current?.name).toBe('B')
  expect(r.done.has(1)).toBe(true)
  expect(r.next?.id).toBe(3)
  expect(r.confirmed).toBe(true)
  expect(passiveRoute(plan, 20, 0, 2, 0).current?.id).toBe(1)
  expect(passiveRoute(plan, 20, 0, 999).confirmed).toBe(false)
})
it('replays removals, split sets and end of route', () => {
  const r = passiveRoute(plan, 20)
  expect([...r.done]).toEqual([2, 3, 4])
  expect(r.upcoming).toEqual([])
  expect(r.current?.weaponSet).toBe(2)
  expect(plan.totalPoints).toBe(2)
})

const respec = structuredClone(doc)
respec.profile!.data.profiles[0].passives = {
  history: [
    1,
    { add: [2, 3] },
    { remove: [1], add: [4] },
    { add: [{ id: 1, set: 2 }] }
  ]
}
const respecPlan = buildPassiveTreeView(respec, 0, tree, undefined, 20, lookup)

it('stops the first checkpoint at the first visit instead of skipping to a later reallocation', () => {
  const start = passiveRoute(respecPlan, 1)
  expect(start.total).toBe(5)
  expect(start.points.map((p) => [p.id, p.visit, p.order])).toEqual([
    [1, 1, 1], [2, 1, 2], [3, 1, 3], [4, 1, 4], [1, 2, 5]
  ])
  expect(start.pointById.get(1)?.order).toBe(1)
  expect(start.next?.weaponSet).toBeUndefined()
  const marked = passiveRoute(respecPlan, 80, 0, { id: 1, visit: 1 })
  expect(marked.confirmed).toBe(true)
  expect(marked.current?.order).toBe(1)
  expect(marked.pointById.get(1)?.order).toBe(1)
  expect(marked.pointFor(1)).toBe(marked.current)
  expect(marked.upcoming.map((p) => p.id)).toEqual([2, 3, 4, 1])
  expect(marked.pointFor({ id: 1, visit: 2 })).toMatchObject({ order: 5, weaponSet: 2 })
})

it('shows the next visit during a refund and deduplicates completed nodes in reallocation order', () => {
  const marker = { id: 1, visit: 2 }
  const refunded = passiveRoute(respecPlan, 1, 0, marker, 2)
  expect(refunded.confirmed).toBe(false)
  expect(refunded.done.has(1)).toBe(false)
  expect(refunded.current?.id).toBe(4)
  expect(refunded.pointById.get(1)).toBe(refunded.next)
  expect(refunded.next).toMatchObject({ id: 1, order: 5, visit: 2, weaponSet: 2 })
  const final = passiveRoute(respecPlan, 1, 0, marker)
  expect(final.visited.map((p) => p.order)).toEqual([2, 3, 4, 5])
  expect([...final.done]).toEqual([2, 3, 4, 1])
  expect(final.current?.order).toBe(5)
  expect(final.upcoming).toEqual([])
  const first = passiveRoute(respecPlan, 1, 0, marker, 0)
  expect(first.current).toMatchObject({ id: 1, order: 1, visit: 1 })
  expect(first.pointById.get(1)).toBe(first.current)
})

it('retains old numeric checkpoints and ignores an explicit visit lost to a guide refresh', () => {
  const old = passiveRoute(respecPlan, 1, 0, 1)
  expect(old.confirmed).toBe(true)
  expect(old.current).toMatchObject({ order: 5, visit: 2 })
  const stale = passiveRoute(respecPlan, 1, 0, { id: 1, visit: 3 })
  expect(stale.confirmed).toBe(false)
  expect(stale.current).toBeUndefined()
  expect(stale.next?.order).toBe(1)
})

it('can mark part of a grouped step without skipping the next allocation in the step', () => {
  const marked = passiveRoute(respecPlan, 80, 0, { id: 2, visit: 1 })
  expect(marked.current?.order).toBe(2)
  expect(marked.next?.order).toBe(3)
  expect(marked.allocatedPoints).toBe(2)
  expect(marked.visited.map((p) => p.id)).toEqual([1, 2])
  expect(passiveRoute(respecPlan, 80, 0, 2).next?.id).toBe(4)
})

it('applies same-step refunds before retakes and counts split weapon sets against the larger pool', () => {
  const swapped = structuredClone(doc)
  swapped.profile!.data.profiles[0].passives = {
    history: [1, { remove: [1], add: [{ id: 2, set: 1 }, { id: 1, set: 2 }] }]
  }
  const treeView = buildPassiveTreeView(swapped, 0, tree, undefined, 20, lookup)
  const halfway = passiveRoute(treeView, 20, 0, { id: 2, visit: 1 })
  expect(halfway.done.has(1)).toBe(false)
  expect(halfway.next).toMatchObject({ id: 1, visit: 2, order: 3, weaponSet: 2 })
  const final = passiveRoute(treeView, 20, 0, { id: 1, visit: 2 })
  expect(final.visited.map((p) => p.order)).toEqual([2, 3])
  expect(final.allocatedPoints).toBe(1)
})

it('selects the nearest occurrence in OCR captions and tracks main and trial visits independently', () => {
  const trial = {
    ...respecPlan,
    nodes: respecPlan.nodes.map((n) =>
      n.id === 1 ? { ...n, kind: 'notable' as const, ascendancyName: 'Assassin', name: 'Quick Hands' } : n
    )
  }
  const caption = (progress: ReturnType<typeof buildPassiveRouteProgress>) =>
    matchOcrPassiveNode(
      [{ text: 'Quick Hands', x: 100, y: 100, width: 140, height: 20 }],
      { x: 110, y: 110 }, trial, 0, undefined, { cachedLabelOnly: true, progress }
    )?.hint.caption
  const start = buildPassiveRouteProgress(trial, 1)
  expect(caption(start)).toBe('UP NEXT · #1 (+1 pts)')
  const first = buildPassiveRouteProgress(trial, 80, 0, { id: 2, visit: 1 }, { id: 1, visit: 1 })
  expect(first.main.currentOrder).toBe(2)
  expect(first.main.stepsAwayById.get(3)).toBe(1)
  expect(first.ascendancy.currentOrder).toBe(1)
  expect(caption(first)).toBe('ALREADY TAKEN · #1')
  const final = buildPassiveRouteProgress(trial, 1, 0, undefined, { id: 1, visit: 2 })
  expect(caption(final)).toBe('ALREADY TAKEN · #5')
  expect(final.main.currentOrder).toBe(0)
})

it('keeps only canonical variant keys, integer IDs and one-based visits from stored markers', () => {
  expect(sanitizeMarkers(null)).toEqual({})
  expect(sanitizeMarkers([1, 2])).toEqual({})
  expect(sanitizeMarkers({
    0: 0, 1: -17, 2: { id: -3, visit: 1, unrelated: 'ignored' }, 3: { id: 0, visit: 2 },
    4: 1.5, 5: { id: 3, visit: 0 }, 6: { id: 2, visit: 1.1 }, 7: '2', 8: { id: 1 },
    9: NaN, 10: { id: Infinity, visit: 2 }, 11: { id: 1, visit: '2' }, 12: Number.MAX_VALUE,
    '01': 3, '-1': 5, nope: 2
  })).toEqual({ 0: 0, 1: -17, 2: { id: -3, visit: 1 }, 3: { id: 0, visit: 2 } })
})
