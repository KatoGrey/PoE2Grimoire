import { it, expect } from 'vitest'
import { focusCandidate, matchLinks, linkProgress, inspectLinks } from '@shared/link-focus'
import type { BubblePayload, SkillStep } from '@shared/poe2-types'
const step = {
  index: 0,
  groups: [
    { enabled: false, active: { id: 'disabled', name: 'Disabled' }, supports: [{ id: 's1', name: 'Burn I' }] },
    {
      id: 'v',
      active: { id: 'vs', name: 'Viper Strike' },
      supports: [
        { id: 's1', name: 'Burn I' },
        { id: 's2', name: 'Burn II' }
      ]
    },
    { id: 'x', active: { id: 'spark', name: 'Spark' }, supports: [{ id: 's1', name: 'Burn I' }] }
  ]
} as unknown as SkillStep
it('retains original group, socket and duplicate-link identities', () => {
  expect(matchLinks(step, { name: 'Burn I' })).toEqual([
    { group: 1, socket: 0 },
    { group: 2, socket: 0 }
  ])
  expect(matchLinks(step, { name: 'Burn II' })).toEqual([{ group: 1, socket: 1 }])
  expect(matchLinks(step, { name: 'Burn' })).toEqual([])
  expect(matchLinks(step, { name: 'viper  strike' })).toEqual([{ group: 1 }])
  expect(matchLinks(step, { name: 'Disabled' })).toEqual([])
  expect(matchLinks(step, { name: 'Burn I', target: 'Spark' })).toEqual([{ group: 2, socket: 0 }])
})
it('only counts enabled socket links when filtering for missing supports', () => {
  const progress = linkProgress(step, (i, id) => i === 1 || id === 's2')
  expect(progress).toMatchObject({ total: 3, missing: 1, byGroup: [0, 0, 1] })
})
it('takes the highest-ranked missing cut and avoids paste or unrelated inspections', () => {
  const gem = {
    source: 'ctrl-c',
    kind: 'gem',
    advice: {
      kind: 'uncut_gem',
      uncutRecommendations: [
        { name: 'Burn II', checked: true },
        { name: 'Burn I', targetSkill: 'Spark', checked: false }
      ]
    }
  } as unknown as BubblePayload
  expect(focusCandidate(gem)).toMatchObject({ name: 'Burn I', target: 'Spark' })
  expect(focusCandidate({ ...gem, source: 'paste' })).toBeUndefined()
  expect(focusCandidate({ kind: 'equipment' } as BubblePayload)).toBeUndefined()
  expect(
    focusCandidate({ source: 'hover', kind: 'inlay', hint: { name: 'Spark' } } as BubblePayload)?.name
  ).toBe('Spark')
})


it('clears an unmatched deliberate gem check without letting unrelated hover labels clear an inspection', () => {
  const focus = { name: 'Burn IV' }
  expect(inspectLinks(step, focus)).toEqual({ focus, matches: [] })
  expect(inspectLinks(step, { ...focus, fromHover: true })).toBeUndefined()
  expect(inspectLinks(step, { name: 'Burn II', fromHover: true })?.matches).toHaveLength(1)
})
