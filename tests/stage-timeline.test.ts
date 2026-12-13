import { expect, it } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { GemRef, SkillGroup, SkillStep } from '@shared/poe2-types'
import { stageTimeline, stageTransition } from '@shared/stage-timeline'
import { StageTimeline } from '@r/components/StageTimeline'

const gem = (name: string, kind: GemRef['kind'] = 'active'): GemRef => ({
  name, id: name, kind, attribute: 'int', icon: name + '.webp'
})
const group = (skill: string, supports: string[], weaponSet: SkillGroup['weaponSet'] = 'both'): SkillGroup => ({
  id: skill + '-' + weaponSet, active: gem(skill), weaponSet, supports: supports.map(s => gem(s, 'support'))
})
const step = (index: number, name: string, groups: SkillGroup[], minLevel?: number): SkillStep => ({
  index, name, groups, minLevel, totalSpirit: 0
})
const steps = [
  step(2, 'Start', [group('Spark', ['Pierce'])], 1),
  step(4, 'Desert', [group('Arc', ['Pierce', 'Tempo'])], 16),
  { ...step(6, 'Maps', [group('Arc', ['Echo']), group('Blink', [])], 65), totalSpirit: 30 }
]

it('compares adjacent stages by guide position even when previewing two stages ahead', () => {
  const plan = stageTimeline(steps, 15, { variant: 0 }, 0)!
  const review = stageTransition(plan, 2)
  expect(plan.current).toBe(0)
  expect(review.before).toBe(steps[1])
  expect(review.stage).toBe(steps[2])
  expect(review.changes).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'add', gem: gem('Echo', 'support'), to: expect.objectContaining({ skill: 'Arc', socket: 1 }) }),
    expect.objectContaining({ kind: 'add', gem: gem('Blink') }),
    expect.objectContaining({ kind: 'remove', gem: gem('Pierce', 'support') }),
    expect.objectContaining({ kind: 'remove', gem: gem('Tempo', 'support') })
  ]))
  expect(review.changes).toHaveLength(4)
  expect(stageTransition(plan).stage).toBe(steps[1])
})

it('retains the links of added and removed skills and moves reusable copies only once', () => {
  const plan = stageTimeline([
    step(0, 'Start', [group('Spark', ['Pierce', 'Frost']), group('Bolt', ['Pierce'])]),
    step(1, 'Swap', [group('Arc', ['Echo', 'Pierce']), group('Bolt', ['Pierce']), group('Nova', ['Pierce'])])
  ], 1, { variant: 0 }, 0)!
  const { changes } = stageTransition(plan)
  expect(changes.filter(c => c.kind === 'move')).toMatchObject([{
    gem: { id: 'Pierce' }, from: { skill: 'Spark', socket: 1 }, to: { skill: 'Arc', socket: 2 }
  }])
  expect(changes.filter(c => c.kind === 'add')).toMatchObject([
    { gem: { id: 'Arc' } }, { gem: { id: 'Echo' }, to: { skill: 'Arc', socket: 1 } },
    { gem: { id: 'Nova' } }, { gem: { id: 'Pierce' }, to: { skill: 'Nova', socket: 1 } }
  ])
  expect(changes.filter(c => c.kind === 'remove')).toMatchObject([
    { gem: { id: 'Spark' } }, { gem: { id: 'Frost' }, from: { skill: 'Spark', socket: 2 } }
  ])
})

it('distinguishes weapon sets, repeated sockets and priority changes regardless of group order', () => {
  const plan = stageTimeline([
    step(0, 'I', [group('Arc', ['Echo', 'Echo'], 1), group('Arc', ['Tempo'], 2)]),
    step(1, 'II', [group('Arc', ['Echo', 'Tempo'], 2), group('Arc', ['Echo'], 1)])
  ], 1, { variant: 0 }, 0)!
  expect(stageTransition(plan).changes).toMatchObject([
    { kind: 'move', gem: { id: 'Echo' }, from: { weaponSet: 1, socket: 2 }, to: { weaponSet: 2, socket: 1 } },
    { kind: 'move', gem: { id: 'Tempo' }, from: { weaponSet: 2, socket: 1 }, to: { weaponSet: 2, socket: 2 } }
  ])
})

it('identifies a swap between two copies of the same skill in the same weapon set', () => {
  const plan = stageTimeline([
    step(0, 'Start', [group('Arc', ['Pierce', 'Frost']), group('Arc', ['Echo', 'Tempo'])]),
    step(1, 'Swap', [group('Arc', ['Pierce', 'Tempo']), group('Arc', ['Echo', 'Frost'])])
  ], 1, { variant: 0 }, 0)!
  expect(stageTransition(plan).changes).toMatchObject([
    { kind: 'move', gem: { id: 'Tempo' }, from: { copy: 2 }, to: { copy: 1 } },
    { kind: 'move', gem: { id: 'Frost' }, from: { copy: 1 }, to: { copy: 2 } }
  ])
  const html = renderToStaticMarkup(h(StageTimeline, { plan, open: () => {} }))
  expect(html).toContain('Arc (2) #2 → Arc (1) #2')
})

it('preserves intact duplicate setups when a copy disappears, appears or changes position', () => {
  const pierce = group('Arc', ['Pierce'])
  const echo = group('Arc', ['Echo'])
  const plan = stageTimeline([
    step(0, 'Start', [pierce, echo]),
    step(1, 'Keep Echo', [group('Arc', ['Echo'])]),
    step(2, 'Restore', [group('Arc', ['Pierce']), group('Arc', ['Echo'])]),
    step(3, 'Reverse', [group('Arc', ['Echo']), group('Arc', ['Pierce'])])
  ], 1, { variant: 0 }, 0)!
  expect(stageTransition(plan, 1).changes).toMatchObject([
    { kind: 'remove', gem: { id: 'Arc' }, from: { copy: 1 } },
    { kind: 'remove', gem: { id: 'Pierce' }, from: { copy: 1 } }
  ])
  expect(stageTransition(plan, 2).changes).toMatchObject([
    { kind: 'add', gem: { id: 'Arc' }, to: { copy: 1 } },
    { kind: 'add', gem: { id: 'Pierce' }, to: { copy: 1 } }
  ])
  expect(stageTransition(plan, 3).changes).toEqual([])
})

it('reports level and quality changes on retained gems only when both values are known', () => {
  const old = group('Arc', ['Echo', 'Tempo'])
  const next = group('Arc', ['Echo', 'Tempo'])
  old.active.level = 7
  next.active.level = 8
  old.active.quality = 0
  next.active.quality = 10
  old.supports[0].quality = 12
  next.supports[0].quality = 0
  old.supports[1].level = 4
  next.supports[1].quality = 10
  const plan = stageTimeline([step(0, 'Start', [old]), step(1, 'Improve', [next])], 1, { variant: 0 }, 0)!
  expect(stageTransition(plan).ranks).toMatchObject([
    { gem: { id: 'Arc' }, level: { from: 7, to: 8 }, quality: { from: 0, to: 10 } },
    { gem: { id: 'Echo' }, quality: { from: 12, to: 0 }, slot: { skill: 'Arc', socket: 1 } }
  ])
  const html = renderToStaticMarkup(h(StageTimeline, { plan, open: () => {} }))
  expect(html).toContain('Lv 7 → 8')
  expect(html).toContain('Quality 0% → 10%')
  expect(html).toContain('Quality 12% → 0%')
  expect(html).not.toContain('No changes')
  expect(html).toContain('2 changes')
})

it('does not downgrade or upgrade an unchanged copy when identical links have different gem levels', () => {
  const low = group('Arc', ['Echo'])
  const high = group('Arc', ['Echo'])
  low.active.level = 7
  high.active.level = 12
  const plan = stageTimeline([
    step(0, 'Start', [low, high]), step(1, 'Keep', [high])
  ], 1, { variant: 0 }, 0)!
  const { changes, ranks } = stageTransition(plan)
  expect(ranks).toEqual([])
  expect(changes).toMatchObject([
    { kind: 'remove', gem: { id: 'Arc', level: 7 } }, { kind: 'remove', gem: { id: 'Echo' } }
  ])
})

it.each([
  [{ quality: 0 }, { quality: 20 }, { quality: 20 }],
  [{ level: 4 }, { level: 6 }, { level: 6 }],
  [{ quality: 0 }, { quality: 20 }, { level: 6, quality: 20 }],
  [{ level: 4, quality: 0 }, { level: 6, quality: 20 }, { quality: 20 }]
])('moves a displaced support that already meets the target instead of upgrading another copy (%o, %o, %o)',
  (low, high, target) => {
    const spark = group('Spark', ['Echo'])
    const arc = group('Arc', ['Echo'])
    const bolt = group('Bolt', ['Echo'])
    Object.assign(spark.supports[0], low)
    Object.assign(arc.supports[0], high)
    Object.assign(bolt.supports[0], target)
    const plan = stageTimeline([
      step(0, 'Start', [spark, arc]), step(1, 'Swap', [bolt])
    ], 1, { variant: 0 }, 0)!
    const { changes, ranks } = stageTransition(plan)
    expect(changes.filter(c => c.gem.id === 'Echo')).toMatchObject([
      { kind: 'move', from: { skill: 'Arc' }, to: { skill: 'Bolt' } },
      { kind: 'remove', from: { skill: 'Spark' }, gem: low }
    ])
    expect(ranks).toEqual([])
  })

it('reserves intact links and fully specified moved copies before matching a partially specified target', () => {
  const echo = (name: string, level?: number) => ({
    ...group(name, []), supports: [{ ...gem('Echo', 'support'), quality: 20, level }]
  })
  const plan = stageTimeline([
    step(0, 'Start', [echo('Spark', 7), echo('Arc', 7), echo('Orb', 8)]),
    step(1, 'Swap', [echo('Bolt'), echo('Nova', 7), echo('Spark', 7)])
  ], 1, { variant: 0 }, 0)!
  const { changes, ranks } = stageTransition(plan)
  expect(changes.filter(c => c.gem.id === 'Echo')).toMatchObject([
    { kind: 'move', from: { skill: 'Orb' }, to: { skill: 'Bolt' } },
    { kind: 'move', from: { skill: 'Arc' }, to: { skill: 'Nova' } }
  ])
  expect(ranks).toEqual([])
})

it('keeps a long set of rank changes compact while still showing a moved support and its new rank', () => {
  const old = group('Spark', ['Echo'])
  const next = group('Bolt', ['Echo'])
  old.supports[0].level = 3
  next.supports[0].level = 4
  const skills = (level: number) => ['Arc', 'Storm', 'Blink', 'Orb'].map(name => ({
    ...group(name, []), active: { ...gem(name), level }
  }))
  const plan = stageTimeline([
    step(0, 'Start', [old, ...skills(1)]), step(1, 'Improve', [next, ...skills(2)])
  ], 1, { variant: 0 }, 0)!
  const html = renderToStaticMarkup(h(StageTimeline, { plan, open: () => {} }))
  expect(html).toContain('Spark #1 → Bolt #1')
  expect(html).toContain('Lv 3 → 4')
  expect(html).toMatch(/<details(?![^>]* open)[^>]*><summary>[^<]*5/)
})

it('does not advise removing or reacquiring every gem across a gap in the guide', () => {
  const plan = stageTimeline([steps[0], step(1, 'Empty', []), steps[2]], 1, { variant: 0 }, 0)!
  expect(stageTransition(plan)).toMatchObject({ missing: true, changes: [] })
  expect(stageTransition(plan, 2)).toMatchObject({ missing: true, changes: [] })
  const html = renderToStaticMarkup(h(StageTimeline, { plan, open: () => {} }))
  expect(html).toContain('No skill data')
})

it('excludes disabled groups in both directions and in the opening setup', () => {
  const off = { ...group('Orb', ['Echo']), enabled: false }
  const plan = stageTimeline([
    step(0, 'Start', [off, group('Spark', [])]),
    step(1, 'Swap', [group('Spark', []), { ...group('Nova', ['Pierce']), enabled: false }])
  ], 1, { variant: 0 }, 0)!
  expect(stageTransition(plan, 0).changes).toMatchObject([{ kind: 'add', gem: { id: 'Spark' } }])
  expect(stageTransition(plan).changes).toEqual([])
})

it('uses a manual stage zero only for the chosen profile and falls back after a guide refresh', () => {
  const entry = { variant: 3, skillStep: 2, skillStepsByVariant: { 4: 0, 5: 8 } }
  expect(stageTimeline(steps, 16, entry, 4)).toMatchObject({ current: 0, manual: true })
  expect(stageTimeline(steps, 16, entry, 3)).toMatchObject({ current: 2, manual: true })
  expect(stageTimeline(steps, 16, entry, 5)).toMatchObject({ current: 1, manual: false })
  expect(stageTimeline(steps, 16, entry, 6)).toMatchObject({ current: 1, manual: false })
})

it('allows review at the final stage without inventing another transition', () => {
  const plan = stageTimeline(steps, 70, { variant: 0 }, 0)!
  expect(plan.current).toBe(2)
  expect(plan.next).toBeUndefined()
  expect(stageTransition(plan).stage).toBe(steps[2])
  expect(stageTransition(plan, 99).before).toBe(steps[1])
})

it('omits empty and single-stage plans, and preserves unlevelled alternatives in long plans', () => {
  const entry = { variant: 0 }
  expect(stageTimeline([], 1, entry, 0)).toBeUndefined()
  expect(stageTimeline([steps[0]], 1, entry, 0)).toBeUndefined()
  expect(stageTimeline([step(0, 'A', []), step(1, 'B', [])], 1, entry, 0)).toBeUndefined()
  const long = Array.from({ length: 80 }, (_, i) => step(i, 'Alternate ' + i, [group('Bolt', [])]))
  const plan = stageTimeline(long, 80, { ...entry, skillStep: 65 }, 0)!
  expect(plan.next).toBe(long[66])
  expect(stageTransition(plan, 79).stage).toBe(long[79])
})

it('marks inferred act levels and leaves untimed alternatives in guide order', () => {
  const plan = stageTimeline([
    steps[0], step(1, 'Act 2', [group('Arc', [])]), step(2, 'Alternative', [group('Bolt', [])])
  ], 16, { variant: 0 }, 0)!
  const html = renderToStaticMarkup(h(StageTimeline, { plan, open: () => {} }))
  expect(html).toContain('Current · Lv 16')
  expect(html).toContain('Up next · Stage 3')
})

it('renders the current marker separately from the next preview, including real icons and socket destinations', () => {
  const plan = stageTimeline(steps, 65, { variant: 0, skillStep: 0 }, 0)!
  const html = renderToStaticMarkup(h(StageTimeline, { plan, open: () => {} }))
  expect(html).toContain('aria-expanded="false"')
  const buttons = html.match(/<button[^>]*>.*?<\/button>/g) ?? []
  expect(buttons.find(b => b.includes('aria-current="step"'))).toContain('Start')
  expect(buttons.find(b => b.includes('aria-pressed="true"'))).toContain('Desert')
  expect(html).toContain('Manual')
  expect(html).toContain('Lv 16')
  expect(html).toContain('src="Pierce.webp"')
  expect(html).toContain('Spark #1 → Arc #1')
  expect(html).toContain('Arc #2')
  expect(html).toContain('Open skills')
  expect(html).toContain('Shopping list')
})

it('shows the Spirit cost of the final transition without labelling it as upcoming', () => {
  const plan = stageTimeline(steps, 80, { variant: 0 }, 0)!
  const html = renderToStaticMarkup(h(StageTimeline, { plan, open: () => {} }))
  expect(html).toContain('Final stage')
  expect(html).toContain('0 → 30 Spirit')
  expect(html).not.toContain('Up next')
})
