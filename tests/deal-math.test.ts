import { describe, it, expect } from 'vitest'
import type { EconomyResponse } from '../src/shared/economy'
import {
  dealBreakdown,
  integerPairs,
  suggestReceipt,
  indexFor,
  displayUnits,
  compareExchange,
  readCount,
  listedRatio,
  type Batch
} from '../src/shared/deal-math'

const stamp = 1_820_000_000_000
const board: EconomyResponse = {
  league: 'A',
  type: 'Currency',
  status: 'cached',
  unit: 'exalted',
  rates: { exalted: 1, chaos: 0.5, divine: 0.025 },
  fetched: stamp,
  leagues: ['A'],
  rows: [
    { id: 'divine', price: 40, name: 'Divine Orb', samples: [] },
    { id: 'exalted', price: 1, name: 'Exalted Orb', samples: [] },
    { id: 'chaos', price: 2, name: 'Chaos Orb', samples: [] },
    { id: 'aug', price: 0.2, name: 'Orb of Augmentation', samples: [] }
  ]
}
describe('trade desk', () => {
  it('requires exact snapshot, time, league and item identity for index rates', () => {
    const rate = (data: EconomyResponse) => indexFor(data, 'A', stamp + 300)
    expect(rate(board).get('Divine Orb')).toBe(40)
    expect(rate(board).get('Orb of Augmentation')).toBe(0.2)
    expect(rate({ ...board, rows: [] }).get('Chaos Orb')).toBe(2)
    expect(rate({ ...board, status: 'stale' }).size).toBe(0)
    expect(rate({ ...board, fetched: stamp - 3600000 }).size).toBe(0)
    expect(rate({ ...board, league: 'B' }).size).toBe(0)
    expect(rate({ ...board, fetched: undefined }).size).toBe(0)
    expect(rate({ ...board, rows: [...board.rows, { ...board.rows[0], price: 18 }] }).has('Divine Orb')).toBe(
      false
    )
  })
  it('prefers the published conversion for mixed payments, without reviving inactive markets', () => {
    const test = (volume: number) =>
      indexFor({ ...board, rows: [{ ...board.rows[0], price: 41, volume }] }, 'A', stamp).get('Divine Orb')
    expect(test(0)).toBeUndefined()
    expect(test(10)).toBe(40)
  })
  it('finds exact reciprocal lots beyond the small scan and suppresses bad rounding', () => {
    expect(integerPairs(1 / 2000, 2500)).toContainEqual({ give: 2000, get: 1, percent: 0 })
    expect(integerPairs(1 / 2000, 8500)).toContainEqual({ give: 8000, get: 4, percent: 0 })
    expect(suggestReceipt(1 / 2000, 2500)).toBeUndefined()
    expect(suggestReceipt(1 / 2000, 2000)).toBe(1)
    expect(suggestReceipt(45.21, 1)).toBe(45)
  })
  it('keeps offer sides distinct and labels overpayment in the right direction', () => {
    const rates = indexFor(board, 'A', stamp)
    const a = [{ name: 'Divine Orb', quantity: 3 }]
    const b = [
      { name: 'Chaos Orb', quantity: 50 },
      { name: 'Exalted Orb', quantity: 8 }
    ]
    expect(dealBreakdown(a, b, rates, 'Exalted Orb')).toEqual({ give: 120, get: 108, delta: -12, percent: -10 })
    expect(dealBreakdown(b, a, rates, 'Chaos Orb')).toMatchObject({ give: 54, get: 60, delta: 6 })
    expect(dealBreakdown(a, [...b, { name: 'Missing', quantity: 1 }], rates, 'Divine Orb')).toBeUndefined()
    expect(dealBreakdown(a, [], rates, 'Divine Orb')).toBeUndefined()
    expect(dealBreakdown(a, b, rates, 'Unpriced')).toBeUndefined()
    expect(dealBreakdown([{ name: 'Chaos Orb', quantity: 0 }], a, rates, 'Exalted Orb')).toBeUndefined()
  })
  it('calculates an accurate whole-number lot and refuses a misleadingly bad suggestion', () => {
    expect(integerPairs(41.25, 5)).toContainEqual({ give: 4, get: 165, percent: 0 })
    expect(integerPairs(0.025, 100)[0]).toMatchObject({ give: 40, get: 1 })
    expect(integerPairs(1 / 2000, 100)).toHaveLength(0)
    expect(integerPairs(Infinity, 99)).toHaveLength(0)
    expect(integerPairs(-3, 2)).toHaveLength(0)
    for (const pair of integerPairs(1.42, 200)) {
      expect(pair.give).toBeLessThanOrEqual(200)
      expect(pair.get).toBeGreaterThan(0)
      expect(Number.isInteger(pair.get)).toBe(true)
      expect(Math.abs(pair.percent)).toBeLessThanOrEqual(2)
    }
  })
  it('displays explicit pairs with no inferred GGG trades', () => {
    const rates = indexFor(board, 'A', stamp)
    const a: Batch = { name: 'Divine Orb', quantity: 2 },
      b = { name: 'Exalted Orb', quantity: 84 }
    expect(compareExchange(a, b, rates)).toEqual({ index: 40, offer: 42, total: 80, percent: 5 })
    expect(compareExchange(a, b, new Map())).toEqual({ offer: 42 })
    expect(compareExchange(a, a, rates)).toBeUndefined()
    expect(listedRatio(a, b)).toBe('42/1')
    expect(listedRatio({ name: a.name, quantity: 8 }, { name: b.name, quantity: 12 })).toBe('3/2')
  })
  it('rejects fractions, exponent notation, zeroes and unbounded inputs for real item counts', () => {
    expect(readCount(' 00012 ')).toBe(12)
    for (const q of ['1.1', '1e4', '0', '-1', '3 chaos', '1,000', '99999999999999'])
      expect(readCount(q)).toBeUndefined()
    expect(displayUnits(board, ['Divine Orb', 'Exalted Orb']).filter((s) => s === 'Divine Orb')).toHaveLength(1)
  })
})
