import { expect, it } from 'vitest'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { buildPassiveTreeView } from '../src/main/build/passive-tree'
import { passiveRoute } from '../src/shared/passive-route'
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
