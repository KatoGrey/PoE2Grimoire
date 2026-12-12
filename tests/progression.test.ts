import { it, expect } from 'vitest'
import { buildPoe2Sheet, selectSkillStepForLevel } from '../src/main/build/sheet'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import type { GuideDoc } from '@shared/types'
import {
  stageAtLevel,
  nextMilestone,
  passiveStepAt,
  plannerLink,
  levelSection,
  progressionChanges
} from '@shared/progression'

const steps = [
  { name: 'ACT 1' },
  { name: 'ACT 2', buildMetadata: { minLevel: 16 } },
  { name: 'ACT 3', buildMetadata: { minLevel: 33 } }
]
const doc = {
  key: 'planner:123abc45',
  title: 'Campaign',
  profile: {
    data: {
      profiles: [
        {
          name: 'Story',
          skills: { steps },
          equipment: {
            active: 1,
            variants: [
              { name: 'Starter', buildMetadata: { minLevel: 0 }, items: { Boots: 1 } },
              { name: 'Cruel', buildMetadata: { minLevel: 40 }, items: { Boots: 2 } }
            ]
          }
        }
      ],
      items: { 1: { base: 'Worn Boots' }, 2: { base: 'Iron Boots' } }
    }
  }
} as unknown as GuideDoc

it('respects authored act boundaries for the sheet, companion and next change', () => {
  const sheet = buildPoe2Sheet(doc, 0, createGameDataLookup({}), 17)
  expect(sheet.skillSteps.map((s) => s.minLevel)).toEqual([1, 16, 33])
  expect([15, 16, 32, 33].map((l) => selectSkillStepForLevel(sheet.skillSteps, l))).toEqual([0, 1, 1, 2])
  expect(nextMilestone(sheet.skillSteps, 17)?.name).toBe('ACT 3')
  expect(nextMilestone(sheet.skillSteps, 33)).toBeUndefined()
})
it('switches equipment on its own schedule, without mutating the saved planner', () => {
  const get = (lv?: number) =>
    buildPoe2Sheet(doc, 0, createGameDataLookup({}), lv).gear.find((g) => g.slot === 'Boots')?.itemId
  expect([get(39), get(40), get(1), get()]).toEqual(['1', '2', '1', '2'])
})
it('keeps manual loadouts and unlabelled alternatives out of level inference', () => {
  expect(stageAtLevel([{ name: 'Ice' }, { name: 'Fire' }], 60, 1)).toBe(1)
  expect(stageAtLevel([{ name: 'Level 13+' }, { name: 'Level 80+' }], 79, 1)).toBe(0)
  expect(stageAtLevel([{ name: 'Level 13+' }, { name: 'Level 80+' }], 80, 0)).toBe(1)
  expect(stageAtLevel([{ name: 'Level 13+' }, { name: 'Level 13+' }], 80, 0)).toBe(0)
})
it('suggests the next profile even if two later aspirational profiles are alternatives', () => {
  const variants = ['Campaign', 'Maps', 'Endgame', 'Aspirational', 'Min-Max'].map((name) => ({ name }))
  expect(stageAtLevel(variants, 70, 0)).toBe(1)
  expect(stageAtLevel(variants, 85, 0)).toBe(2)
  expect(stageAtLevel(variants, 95, 4)).toBe(4)
})
it('uses the point budget rather than confusing history indices with character levels', () => {
  const steps = [1, 3, 4, 10].map((cumulativePoints) => ({ cumulativePoints }))
  expect(passiveStepAt(steps, 5, 0)).toBe(2)
  expect(passiveStepAt(steps, 5, 6)).toBe(3)
  expect(passiveStepAt([], 1, 0)).toBeUndefined()
})
it('accepts short planner codes, including variant fragments, and share text without foreign hosts', () => {
  expect(plannerLink('5b9x6007#2')).toBe('https://maxroll.gg/poe2/planner/5b9x6007#2')
  expect(plannerLink('Here is mine (https://maxroll.gg/poe2/planner/ir20u90w#3)')).toBe(
    'https://maxroll.gg/poe2/planner/ir20u90w#3'
  )
  expect(plannerLink('https://badmaxroll.gg/poe2/planner/123ab123')).toBeUndefined()
  expect(plannerLink('file:///planner/5b9x6007')).toBeUndefined()
})
it('locates the level section without mistaking gear or unrelated headings for a guide stage', () => {
  const toc = ['Intro', 'Leveling', 'Level 2 to 10', 'Level 11 to 20', 'ACT 3', 'Maps'].map((title, i) => ({
    title,
    id: String(i)
  }))
  expect(levelSection(toc, 15)?.id).toBe('3')
  expect(levelSection(toc, 32)?.id).toBe('4')
  expect(levelSection([{ title: 'Equipment', id: 'gear' }], 30)).toBeUndefined()
})
it('tracks new skills and changed links independently across steps', () => {
  const group = (name: string, s: string[]) => ({
    enabled: true,
    active: { name, id: name },
    supports: s.map((name) => ({ name, id: name }))
  })
  const before = { groups: [group('Bolt', ['Volt']), group('Run', [])] }
  const after = { groups: [group('Bolt', ['Volt', 'Frost']), group('Blink', [])] }
  expect(progressionChanges(before as never, after as never)).toEqual([
    'Bolt · + Frost',
    'Add Blink',
    'Remove Run'
  ])
})
