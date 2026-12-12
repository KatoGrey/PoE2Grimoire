import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { SkillGroup, SkillStep } from '@shared/poe2-types'
import {
  loadLinkSelection,
  readSocketLimits,
  saveLinkSelection,
  saveSocketLimit
} from '@r/lib/skill-preferences'

const group = (id: string, gemId: string): SkillGroup => ({
  id,
  active: { id: gemId, name: gemId, attribute: 'none', kind: 'active' },
  supports: [],
  weaponSet: 'both',
  sockets: 5
})
const step: SkillStep = {
  name: 'Act I',
  index: 3,
  groups: [group('a', 'Arc'), group('b', 'Spark'), group('c', 'Spark')],
  totalSpirit: 0
}
let data: Map<string, string>

beforeEach(() => {
  data = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key)
  })
})
afterEach(() => { vi.unstubAllGlobals() })

it('reopens the chosen skill only in the same guide, variant and stage', () => {
  saveLinkSelection('g:2', 0, step, 2)
  expect(loadLinkSelection('g:2', 0, step)).toBe(2)
  expect(loadLinkSelection('g', 2, step)).toBe('all')
  expect(loadLinkSelection('g:2', 1, step)).toBe('all')
  expect(loadLinkSelection('g:2', 0, { ...step, index: 0 })).toBe('all')
  saveLinkSelection('g:2', 0, step, 'all')
  expect(loadLinkSelection('g:2', 0, step)).toBe('all')
})

it('tracks group identity after a guide edit and falls back if the group is disabled or removed', () => {
  saveLinkSelection('g', 0, step, 1)
  const saved = step.groups[1]
  expect(loadLinkSelection('g', 0, { ...step, groups: [saved] })).toBe(0)
  expect(loadLinkSelection('g', 0, { ...step, groups: [{ ...saved, enabled: false }] })).toBe('all')
  expect(loadLinkSelection('g', 0, { ...step, groups: [step.groups[2]] })).toBe('all')
})

it('carries manual limits between stages for the same skill and keeps repeated skill copies independent', () => {
  expect(readSocketLimits('g', 0, step)).toEqual([undefined, undefined, undefined])
  saveSocketLimit('g', 0, step, 1, 2)
  saveSocketLimit('g', 0, step, 2, 4)
  expect(readSocketLimits('g', 0, step)).toEqual([undefined, 2, 4])
  expect(readSocketLimits('g', 0, { ...step, index: 4, groups: [group('d', 'Spark')] })).toEqual([2])
  expect(readSocketLimits('g', 1, step)).toEqual([undefined, undefined, undefined])
  expect(readSocketLimits('other', 0, step)).toEqual([undefined, undefined, undefined])
  saveSocketLimit('g', 0, step, 1, undefined)
  expect(readSocketLimits('g', 0, step)).toEqual([undefined, undefined, 4])
})

it('ignores invalid limits and tolerates a missing browser store', () => {
  saveSocketLimit('g', 0, step, 0, 0)
  expect(readSocketLimits('g', 0, step)[0]).toBe(0)
  const [key] = data.keys()
  for (const invalid of ['', '1.2', '6', '5x', '-1']) {
    data.set(key, invalid)
    expect(readSocketLimits('g', 0, step)[0]).toBeUndefined()
  }
  vi.stubGlobal('localStorage', undefined)
  expect(loadLinkSelection('blocked', 0, step)).toBe('all')
  saveSocketLimit('blocked', 0, step, 1, 2)
  expect(readSocketLimits('blocked', 0, step)[1]).toBe(2)
})
