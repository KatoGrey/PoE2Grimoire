import { expect, it } from 'vitest'
import { goalFor, goalKey, parseGoals, threshold } from '../src/shared/price-goals'
import type { EconomyResponse } from '@shared/economy'
const row = { name: 'Divine Orb', id: 'divine', samples: [], price: 40 }
const data: EconomyResponse = {
  type: 'Currency',
  league: 'Test',
  leagues: [],
  status: 'fresh',
  fetched: 1000,
  rates: { exalted: 1 },
  unit: 'exalted',
  rows: [row]
}
const goal = { unit: 'exalted', price: 40, side: 'below' as const }
it('keeps saved goals bound to the correct type, variant and unit', () => {
  const key = goalKey('Currency', row.id)
  const goals = parseGoals(
    JSON.stringify({ [key]: goal, evil: { side: 'was' }, ['Currency|leaked']: { ...goal, price: -1 } })
  )
  expect(Object.keys(goals)).toEqual([key])
  expect(goalFor(goals, 'Currency', row.id)).toEqual(goal)
  expect(goalFor(goals, 'Runes', row.id)).toBeUndefined()
  expect(parseGoals('invalid')).toEqual({})
})
it('only indicates a hit on fresh same-unit snapshots in the intended league', () => {
  expect(threshold(data, row, goal, 'Test', 1001)).toBe('hit')
  expect(threshold(data, { ...row, price: 41 }, goal, 'Test', 1001)).toBe('watch')
  expect(threshold(data, { ...row, price: 41 }, { ...goal, side: 'above' }, 'Test', 1001)).toBe('hit')
  expect(threshold(data, row, goal, 'Standard', 1001)).toBe('unknown')
  expect(threshold(data, row, goal, 'Test', 3601000)).toBe('unknown')
  expect(threshold({ ...data, unit: 'chaos' }, row, goal, 'Test', 1001)).toBe('unknown')
  expect(threshold(data, { ...row, volume: 0 }, goal, 'Test', 1001)).toBe('unknown')
  expect(threshold(data, { ...row, listings: 0 }, goal, 'Test', 1001)).toBe('unknown')
  expect(threshold(data, { ...row, price: 0 }, goal, 'Test', 1001)).toBe('unknown')
})
