import { expect, it } from 'vitest'
import type { GemRef, SkillGroup, SkillStep } from '@shared/poe2-types'
import { acquisitionHint, planSkillGems, previewStage, shoppingText } from '@r/lib/skill-plan'

const arc: GemRef = { id: 'a', name: 'Arc', kind: 'active', attribute: 'int', uncutTier: 5, requiredLevel: 14 }
const pierce: GemRef = { id: 'p', name: 'Pierce II', kind: 'support', attribute: 'dex', tier: 2, uncutTier: 3 }
const tempo: GemRef = { id: 't', name: 'Tempo', kind: 'support', attribute: 'int' }
const burn: GemRef = { id: 'b', name: 'Burn', kind: 'support', attribute: 'str' }
const group: SkillGroup = { id: 'ga', active: arc, supports: [pierce, tempo, burn], weaponSet: 'both', sockets: 5 }
const step: SkillStep = { name: 'Act 1', index: 4, groups: [group], totalSpirit: 0 }
const next: SkillStep = {
  name: 'Act 2', index: 8, totalSpirit: 30,
  groups: [{ ...group, supports: [tempo, burn] }, { ...group, id: 'gf', active: { ...arc, id: 'f', name: 'Fire' } }]
}

it('previews by position while preserving the active step and comparing with it', () => {
  const view = previewStage(step, 0, [step, next], 1)
  expect(view.preview).toBe(true)
  expect(view.active).toBe(step)
  expect(view.step).toBe(next)
  expect(view.index).toBe(1)
  expect(view.changes).toContain('Add Fire')
  expect(view.changes).toContain('Arc · − Pierce II')
  expect(view.changes.join(' ')).toContain('30 Spirit')
  expect(previewStage(next, 1, [step, next], 0).changes).toContain('Remove Fire')
})

it('detects a changed socket order even when the guide keeps every gem', () => {
  const swap = { ...next, totalSpirit: 0, groups: [{ ...group, supports: [burn, pierce, tempo] }] }
  expect(previewStage(step, 0, [step, swap], 1).changes.join(' ')).toMatch(/Arc.*Burn.*Pierce.*Tempo/)
})

it('returns to the live stage on dismissal, invalid preview, or while waiting for a guide', () => {
  for (const request of [undefined, 1, -1, 2, NaN]) {
    expect(previewStage(next, 1, [step, next], request)).toMatchObject({ preview: false, index: 1, step: next })
  }
  expect(previewStage(next, 1, [], 0)).toMatchObject({ preview: false, index: 1, step: next })
})

it('uses the first two guide sockets even when an acquired gem already occupies one', () => {
  const plan = planSkillGems(step, 2, { '2:p': true }, [2], 20)
  expect(plan.now.map(item => item.gem.name)).toEqual(['Arc', 'Tempo'])
  expect(plan.later.map(item => item.gem.name)).toEqual(['Burn'])
  expect(plan.groups[0].next?.socket).toBe(2)
  expect(plan.groups[0].upgrade?.socket).toBe(3)
  expect(plan.byGroup).toEqual([3])
  const text = shoppingText(plan)
  expect(text).toContain('Tempo → Arc #2')
  expect(text).toMatch(/Later[\s\S]*Burn → Arc #3/)
  expect(text).not.toContain('Pierce')
})

it('keeps duplicate links separate and omits disabled groups from shopping', () => {
  const mixed = {
    ...step,
    groups: [{ ...group, enabled: false }, group, { ...group, id: 'gb', active: { ...arc, id: 's', name: 'Spark' } }]
  }
  const plan = planSkillGems(mixed, 2, { '2:4:1:p': true, '2:t': true, '2:b': true, '2:a': true }, [], 20)
  expect(plan.byGroup).toEqual([0, 0, 2])
  expect(plan.now.map(item => item.gem.name)).toEqual(['Spark', 'Pierce II'])
  expect(plan.now[1]).toMatchObject({ groupIndex: 2, target: 'Spark', socket: 1 })
  expect(plan.groups[1].next).toBeUndefined()
})

it('keeps level-locked and socket-locked gems out of current advice', () => {
  const plan = planSkillGems(step, 0, {}, [0], 12)
  expect(plan.now).toHaveLength(0)
  expect(plan.groups[0].next).toBeUndefined()
  expect(plan.later.map(item => item.gem.name)).toEqual(['Arc', 'Pierce II', 'Tempo', 'Burn'])
  expect(shoppingText(plan)).toContain('Requires Lv 14')
})

it('separates cut requirements from support ranks, character levels and guide targets', () => {
  expect(acquisitionHint(pierce)).toContain('Uncut Support · Tier 3')
  expect(acquisitionHint({ ...arc, kind: 'meta', level: 18 })).toBe('Uncut Spirit · Lv 5 · Requires Lv 14 · Guide Lv 18')
  expect(acquisitionHint({ ...pierce, uncutTier: undefined })).not.toContain('Tier 2')
  expect(acquisitionHint({ ...arc, uncutTier: 0, requiredLevel: NaN })).toBe('Cut unknown')
})

it('keeps a future active skill’s supports off the current shopping list even with open sockets', () => {
  const plan = planSkillGems(step,0,{},[3],12)
  expect(plan.now).toHaveLength(0)
  expect(plan.groups[0].next).toBeUndefined()
  expect(shoppingText(plan)).toContain('Arc requires Lv 14')
})
