import { expect, it } from 'vitest'
import { plannerPasteSource, plannerStageAt } from '../src/renderer/src/lib/planner-preview'

it('always routes .build JSON to local preview even when free text contains a valid Maxroll link', () => {
  const code = '\uFEFF ' + JSON.stringify({
    name: 'Lightning',
    description: 'See https://maxroll.gg/poe2/planner/5b9x6007 for details',
    passives: ['ward1']
  })
  expect(plannerPasteSource(code)).toEqual({ code })
  const incomplete = '{ "name": "Read https://maxroll.gg/poe2/planner/5b9x6007 before'
  expect(plannerPasteSource(incomplete)).toEqual({ code: incomplete })
})

it('still recognizes explicit planner shorthand, prose links, and the requested variant', () => {
  const url = 'https://maxroll.gg/poe2/planner/5b9x6007#2'
  expect(plannerPasteSource('5b9x6007#2')).toEqual({ url })
  expect(plannerPasteSource('Take a look at ' + url + '.')).toEqual({ url })
})

it('highlights the last same-level step only while it applies and leaves gaps unmarked', () => {
  const stages = [
    { name: 'Opening', skills: 1, minLevel: 3 },
    { name: 'After quest', skills: 2, minLevel: 3, maxLevel: 5 },
    { name: 'Finish', skills: 3, minLevel: 10 }
  ]
  expect(plannerStageAt(stages, 2)).toBeUndefined()
  expect(plannerStageAt(stages, 3)?.name).toBe('After quest')
  expect(plannerStageAt(stages, 5)?.name).toBe('After quest')
  expect(plannerStageAt(stages, 6)).toBeUndefined()
  expect(plannerStageAt(stages, 10)?.name).toBe('Finish')
})

it('avoids calling the first undated alternative current when there are several choices', () => {
  expect(plannerStageAt([{ name: 'Fast', skills: 1 }, { name: 'Safe', skills: 2 }], 65)).toBeUndefined()
})
