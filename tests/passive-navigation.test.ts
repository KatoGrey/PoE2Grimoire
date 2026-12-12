import { describe, expect, it } from 'vitest'
import type { PassiveTreeViewModel } from '@shared/poe2-types'
import { passiveRoute } from '@shared/passive-route'
import {
  markerChange, markerSource, navigationHints, readMarkerUndo, routeArrows, shortestPassivePath, statMilestone
} from '@shared/passive-navigation'

const tree = {
  nodes: [
    { id: 1, name: 'Dexterity', kind: 'small', attributeChoice: 'dex', stats: [], x: 0, y: 10 },
    { id: 2, name: 'Trial', kind: 'ascendancy', ascendancyName: 'Invoker', stats: [] },
    { id: 3, name: 'Armour', kind: 'small', stats: ['10% increased Armour'], x: 20, y: 10 },
    { id: 4, name: 'Ward', kind: 'notable', stats: ['+8% to Fire Resistance'], x: 20, y: 20 },
    { id: 5, name: 'Other class', kind: 'classStart', stats: [] },
    { id: 6, name: 'Decoration', kind: 'mastery', stats: [] },
    { id: 7, name: 'Branch', kind: 'small', stats: [], x: 30, y: 20 },
    { id: 8, name: 'Dead end', kind: 'notable', stats: [] },
    { id: 9, name: 'Other set', kind: 'small', stats: [], weaponSet: 2 }
  ],
  steps: [
    { index: 0, additions: [{ id: 1 }], cumulativePoints: 1 },
    { index: 1, additions: [{ id: 2 }, { id: 3 }, { id: 4 }], cumulativePoints: 3 },
    { index: 2, refunds: [1], additions: [{ id: 7, weaponSet: 1 }], cumulativePoints: 3 },
    { index: 3, additions: [{ id: 1, weaponSet: 2 }], cumulativePoints: 3 }
  ],
  edges: [
    { from: 3, to: 1 }, { from: 3, to: 4 }, { from: 1, to: 7 }, { from: 7, to: 4 },
    ...[2, 5, 6, 9].flatMap(id => [{ from: 1, to: id }, { from: id, to: 8 }]),
    { from: 3, to: 8, weaponSet: 2 }
  ]
} as unknown as PassiveTreeViewModel

const first = { id: 1, visit: 1 }
const again = { id: 1, visit: 2 }
const start = passiveRoute(tree, 1)
const marked = passiveRoute(tree, 1, 0, first)
const source = { key: 'guide', addedAt: 12, capturedAt: 30 }
const scope = markerSource(source, 1, false)

describe('passive marker changes', () => {
  it('advances one playable allocation immediately, including across a trial in a batch', () => {
    expect(markerChange(start, start.next!)).toMatchObject({ target: first, review: false })
    expect(markerChange(marked, marked.next!)).toMatchObject({ target: { id: 3, visit: 1 }, review: false })
    expect(markerChange(marked, start.points.at(-1)!)).toMatchObject({
      target: again, review: true, distance: 4
    })
  })

  it('reviews forward and backward jumps against the real checkpoint, including refunds and batched visits', () => {
    const atEnd = passiveRoute(tree, 80, 0, again)
    expect(markerChange(atEnd, start.points[1])).toMatchObject({ review: true, distance: -3 })
    expect(markerChange(passiveRoute(tree, 80, 0, 3), marked.points[3])).toMatchObject({
      review: false, distance: 1
    })
    expect(markerChange(marked, { ...marked.next!, visit: 2 })).toBeUndefined()
    expect(markerChange(marked, { ...marked.next!, order: 87 })).toBeUndefined()
  })

  it('restores the original exact visit, legacy number or level estimate in one action, including after reset', () => {
    for (const back of [first, 3, null]) {
      expect(readMarkerUndo(JSON.stringify({ scope, at: again, back }), scope, again)).toEqual({ back })
    }
    expect(readMarkerUndo(JSON.stringify({ scope, at: null, back: again }), scope, null)).toEqual({ back: again })
  })

  it('rejects stale sources, profiles, lanes, repeats and malformed undo records', () => {
    const raw = JSON.stringify({ scope, at: again, back: first })
    for (const wrong of [
      markerSource(source, 1, true), markerSource(source, 0, false),
      markerSource({ ...source, key: 'other' }, 1, false),
      markerSource({ ...source, capturedAt: 31 }, 1, false),
      markerSource({ ...source, addedAt: 32 }, 1, false)
    ]) expect(readMarkerUndo(raw, wrong, again)).toBeUndefined()
    expect(readMarkerUndo(raw, scope, first)).toBeUndefined()
    expect(readMarkerUndo(raw, scope, 1)).toBeUndefined()
    for (const broken of ['{', null, '{}', JSON.stringify({ scope, at: again, back: { id: 1, visit: 0 } })])
      expect(readMarkerUndo(broken, scope, again)).toBeUndefined()
  })

  it('does not suggest a link from a different ascendancy, even in the same trial step', () => {
    const other = {
      ...tree,
      nodes: tree.nodes.map(n => n.id === 3 ? { ...n, ascendancyName: 'Monk' } : n),
      edges: [{ from: 2, to: 3, taken: true }]
    }
    expect(routeArrows(other, passiveRoute(other, 20, 0, { id: 2, visit: 1 }, undefined, 'ascendancy'))).toEqual([])
  })
})

describe('navigation on the supplied passive graph', () => {
  it('shows directions from a real anchor and calls out nearby alternate nodes without suggesting them', () => {
    const other = { id: 10, name: 'Nearby', kind: 'small' as const, stats: ['+5 to Strength'], x: 20, y: 15, taken: false }
    const hints = navigationHints({ ...tree, nodes: [...tree.nodes, other] }, marked)
    expect(hints.from?.id).toBe(1)
    expect(hints.direction).toBe('right')
    expect(hints.nearby.map(n => n.id)).toEqual([10])
    expect(navigationHints({ ...tree, edges: [] }, marked).direction).toBeUndefined()
  })

  it('directs arrows along actual links from compatible active branches, respecting refunds and sets', () => {
    expect(routeArrows(tree, marked)).toEqual([[1, 3], [3, 4], [4, 7], [3, 1]])
    expect(routeArrows({ ...tree, edges: [] }, marked)).toEqual([])
    expect(routeArrows({ ...tree, edges: [{ from: 1, to: 7, taken: true }] }, marked)).toEqual([])
  })

  it('finds a shortest path from any allocated point, even if the last point is farther away', () => {
    const fromBranch = passiveRoute(tree, 1, 0, { id: 3, visit: 1 })
    expect(shortestPassivePath(tree, marked, 4)).toHaveLength(3)
    expect(shortestPassivePath(tree, fromBranch, 4)).toEqual([3, 4])
    expect(shortestPassivePath(tree, passiveRoute(tree, 1, 0, 4), 4)).toEqual([4])
  })

  it('never routes through a different lane, class starts, mastery art, opposite sets or invented links', () => {
    expect(shortestPassivePath(tree, start, 4)).toBeUndefined()
    expect(shortestPassivePath(tree, marked, 8)).toBeUndefined()
    expect(shortestPassivePath({ ...tree, edges: [] }, marked, 4)).toBeUndefined()
    expect(shortestPassivePath(tree, marked, 7)).toBeUndefined()
  })

  it('finds the next direct stat gain beyond travel and counts allocations only in this lane', () => {
    expect(statMilestone(start.upcoming)).toMatchObject({ order: 3, away: 2, stat: '+10% Armour' })
    expect(statMilestone(marked.upcoming.slice(1))).toMatchObject({ order: 4, away: 1, stat: '+8% Fire Resistance' })
    expect(statMilestone(start.upcoming.slice(-1))).toBeUndefined()
    expect(statMilestone([{ ...marked.next!, stats: ['20% increased Armour while moving'] }])).toBeUndefined()
  })
})
