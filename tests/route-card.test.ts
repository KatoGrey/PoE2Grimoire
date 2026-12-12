import { it, expect } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { routePin, upcomingRefunds, nearestLandmark, routeStep } from '../src/shared/route-card'
import { passiveRoute } from '../src/shared/passive-route'
import { distinctPins } from '../src/shared/hud-pins'
import type { PassiveTreeViewModel, CompanionState } from '../src/shared/poe2-types'
import { RouteCard } from '../src/renderer/src/components/RouteCard'

const c: CompanionState = {
  visible: false,
  mode: 'skills',
  characterLevel: 18,
  guideKey: 'A',
  buildTitle: 'Monk',
  stepIndex: 0,
  totalSteps: 0,
  checkedGems: {},
  duplicateSupports: {},
  passivePosition: { id: 1, name: 'Start', total: 8, confirmed: true, order: 1 },
  passiveRefunds: ['Tenacity'],
  passiveNextSteps: [
    {
      id: 2,
      visit: 1,
      name: 'Travel',
      attributeChoice: 'dex',
      kind: 'small',
      stats: [],
      order: 2,
      weaponSet: 2
    },
    { id: 3, visit: 1, name: 'Inner Faith', kind: 'keystone', stats: ['Key stat'], order: 3 },
    { id: 4, visit: 1, name: 'Agility', kind: 'notable', stats: [], order: 4 }
  ],
  nextNotable: { id: 4, name: 'Agility', stepsAway: 3, stats: [] },
  nextKeystone: { id: 3, name: 'Inner Faith', stepsAway: 2, stats: [] }
}
it('keeps the closest landmark and preserves travel choices and weapon set', () => {
  expect(nearestLandmark(c)?.name).toBe('Inner Faith')
  expect(routeStep(c.passiveNextSteps![0])).toContain('Dexterity')
  expect(routeStep(c.passiveNextSteps![0])).toContain('II')
  expect(distinctPins([routePin, routePin])).toEqual([routePin])
})
it('warns about allocated main-lane refunds through the next allocation, not future changes or trials', () => {
  const tree = {
    nodes: [
      { id: 1, name: 'Life' },
      { id: 2, name: 'Trial', ascendancyName: 'Trial' },
      { id: 3, name: 'Strength' },
      { id: 4, name: 'Armour' },
      { id: 5, name: 'Dexterity' }
    ],
    steps: [
      { index: 0, additions: [{ id: 1 }, { id: 2 }, { id: 3 }] },
      { index: 1, refunds: [2, 1, 77] },
      { index: 2, additions: [{ id: 4 }] },
      { index: 3, refunds: [3], additions: [{ id: 5 }] }
    ]
  } as unknown as PassiveTreeViewModel
  expect(upcomingRefunds(tree, passiveRoute(tree, 1, 0, 3))).toEqual(['Life'])
  expect(upcomingRefunds(tree, passiveRoute(tree, 1, 0, 4))).toEqual(['Strength'])
  expect(upcomingRefunds(tree, passiveRoute(tree, 1, 0, 5))).toEqual([])
})
it('shows the stage, source, refund, and hides actions in a locked HUD', () => {
  const markup = (interactive: boolean) =>
    renderToStaticMarkup(h(RouteCard, { companion: c, variant: 1, interactive }))
  for (const word of ['My marker', 'Dexterity', 'Tenacity', 'Inner Faith'])
    expect(markup(false)).toContain(word)
  expect(markup(false)).not.toContain('<button')
  expect(markup(true)).toContain('Mark #2 taken')
  expect(markup(true)).toContain('Use level')
})

it('reviews intervening, remove-only and batched refunds without replaying earlier refunds or other lanes', () => {
  const tree = {
    nodes: [
      { id: 1, name: 'First' }, { id: 2, name: 'Trial', ascendancyName: 'Trial' },
      { id: 3, name: 'Temporary' }, { id: 4, name: 'Ward' }, { id: 5, name: 'Goal' }
    ],
    steps: [
      { index: 0, additions: [{ id: 1 }, { id: 2 }] },
      { index: 1, refunds: [1, 2] },
      { index: 2, additions: [{ id: 3 }, { id: 4 }] },
      { index: 3, refunds: [3], additions: [{ id: 5 }] }
    ]
  } as unknown as PassiveTreeViewModel
  expect(upcomingRefunds(tree, passiveRoute(tree, 1, 0, 1), 3)).toEqual(['First', 'Temporary'])
  expect(upcomingRefunds(tree, passiveRoute(tree, 1, 0, { id: 3, visit: 1 }), 3)).toEqual(['Temporary'])
})
it('distinguishes a complete path from a missing one', () => {
  const render = (companion: CompanionState) =>
    renderToStaticMarkup(h(RouteCard, { companion, variant: 0, interactive: false }))
  expect(render({ ...c, passiveNextSteps: [] })).toContain('End of planned route')
  expect(render({ ...c, passiveNextSteps: undefined, passivePosition: undefined })).toContain(
    'No passive route'
  )
})

it('offers review before a jump, spells out the next stat gain and keeps a locked route read-only', () => {
  const companion = {
    ...c, passiveNextSteps: [
      c.passiveNextSteps![0],
      { ...c.passiveNextSteps![1], stats: ['12% increased Armour'] }
    ]
  }
  const render = (interactive: boolean) =>
    renderToStaticMarkup(h(RouteCard, { companion, variant: 1, interactive }))
  expect(render(true)).toContain('Review to #3')
  expect(render(true)).toContain('12% Armour')
  expect(render(false)).not.toContain('<button')
})
