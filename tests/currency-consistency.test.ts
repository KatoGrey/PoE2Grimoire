import { expect, it } from 'vitest'
import { rateTable } from '@shared/appraisal'
import { indexFor, observed } from '@shared/deal-math'
import { convertPrice, parseEconomy, type EconomyResponse } from '@shared/economy'
import { recordWindow } from '@shared/market-tape'
import { titleEvidence } from '@shared/price'
import { threshold } from '@shared/price-goals'

const stamp = 1_820_000_000_000
const core = {
  primary: 'exalted',
  secondary: 'divine',
  rates: { divine: 0.01, chaos: 0.5 },
  items: [{ id: 'divine', name: 'Divine Orb' }]
}
const divine = { id: 'divine', primaryValue: 120, volumePrimaryValue: 1000 }
const board = (lines: unknown[], overrides = {}): EconomyResponse => ({
  ...parseEconomy({ core: { ...core, ...overrides }, lines }),
  status: 'fresh',
  league: 'A',
  leagues: ['A'],
  type: 'Currency',
  fetched: stamp
})
const quote = (data: EconomyResponse, name = 'Divine Orb') =>
  titleEvidence(
    { name, source: 'poe.ninja', category: 'Currency', league: 'A', feed: 'exchange', status: 'loading' },
    data
  )

it.each([120, 0.41, 41.02])('shares the exact observed %s price across currency consumers', (price) => {
  const data = board([
    { ...divine, primaryValue: price },
    { id: 'chaos', name: 'Chaos Orb', primaryValue: 2 }
  ])
  const row = data.rows[0]
  expect(data.rates.divine).toBe(1 / price)
  expect(convertPrice(row.price, 1, data.rates.divine)).toBe(1)
  expect(convertPrice(row.price, 75, data.rates.divine)).toBe(75)
  expect(indexFor(data, 'A', stamp).get(row.name)).toBe(price)
  expect(rateTable(data, 'A', stamp).divine).toBe(1 / price)
  expect(recordWindow([], data, stamp)[0].rows[0]).toEqual(['divine', price])
  expect(threshold(data, row, { unit: 'exalted', price, side: 'below' }, 'A', stamp)).toBe('hit')
  expect(quote(data).low).toBe(price)
  expect(quote(data, 'Chaos Orb').equivalents).toEqual([{ unit: 'divine', low: 2 / price, high: 2 / price }])
})

it('uses declared core names across line ids and keeps published rates when a category has no core rows', () => {
  const data = board([{ ...divine, id: 'some-id', name: 'Divine Orb' }], { rates: { chaos: 0.5 } })
  expect(data.rates).toEqual({ exalted: 1, divine: 1 / 120, chaos: 0.5 })
  expect(board([{ name: 'Some Unique', primaryValue: 5 }]).rates).toEqual({ exalted: 1, ...core.rates })
})

it.each([
  [{ ...divine, volumePrimaryValue: 0 }],
  [{ ...divine, listingCount: 0 }],
  [{ ...divine, variant: 'special' }],
  [{ ...divine, corrupted: true }],
  [{ ...divine, primaryValue: 0 }],
  [{ ...divine, name: 'Wrong Orb' }],
  [divine, { ...divine, name: 'Divine Orb', id: 'duplicate' }],
  [divine, { ...divine, primaryValue: 111 }],
  [divine, { ...divine, volumePrimaryValue: -1 }]
].map((lines) => ({ lines })))('refuses a conversion for conflicting or inactive evidence %#', ({ lines }) => {
  const data = board(lines)
  expect(data.rates.divine).toBeUndefined()
  expect(indexFor(data, 'A', stamp).has('Divine Orb')).toBe(false)
  expect(rateTable(data, 'A', stamp).divine).toBeUndefined()
  expect(data.rows.some(observed)).toBe(false)
  expect(recordWindow([], data, stamp)).toEqual([])
  expect(quote(data).status).toBe('missing')
})

it('does not quote a mirror in mirrors', () => {
  const data = board([{ name: 'Mirror of Kalandra', primaryValue: 1024 }], { rates: { mirror: 0.001 } })
  expect(quote(data, 'Mirror of Kalandra').equivalents).toEqual([])
})

it('rejects a known currency id claiming another currency name, even without metadata', () => {
  const data = board([{ ...divine, name: 'Chaos Orb' }], { items: [] })
  expect(data.rates).toEqual({ exalted: 1 })
  expect(indexFor(data, 'A', stamp).has('Chaos Orb')).toBe(false)
  expect(quote(data, 'Chaos Orb').status).toBe('missing')
})

it('honors the league primary identity and excludes a contradictory primary row from history', () => {
  const data = board(
    [
      { id: 'chaos', name: 'Chaos Orb', primaryValue: 3 },
      { id: 'exalted', name: 'Exalted Orb', primaryValue: 0.52 }
    ],
    { primary: 'chaos', secondary: 'exalted', rates: { chaos: 0.5, exalted: 2 } }
  )
  expect(data.rates).toEqual({ chaos: 1, exalted: 1 / 0.52 })
  expect(recordWindow([], data, stamp)[0].rows).toEqual([['exalted', 0.52]])
  expect(quote(data, 'Chaos Orb').status).toBe('missing')
})

it('keeps invalid duplicate core rows out of history even without a published rate', () => {
  const data = board([
    { id: 'regal', name: 'Regal Orb', primaryValue: 0.52 },
    { id: 'regal', name: 'Regal Orb', volumePrimaryValue: -1, primaryValue: 0.42 }
  ])
  expect(recordWindow([], data, stamp)).toEqual([])
  expect(rateTable(data, 'A', stamp).regal).toBeUndefined()
})
