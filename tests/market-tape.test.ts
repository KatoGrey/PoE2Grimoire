import { describe, it, expect } from 'vitest'
import type { EconomyResponse } from '@shared/economy'
import { recordWindow, localHistory, rateMarkers, readWindow } from '@shared/market-tape'
const hr = 3600000
const now = 512600 * hr
const board = (at = now, price = 40): EconomyResponse => ({
  type: 'Currency',
  league: 'A',
  unit: 'exalted',
  fetched: at,
  leagues: [],
  rates: { exalted: 1 },
  status: 'fresh',
  rows: [{ id: 'divine', price, name: 'Divine Orb', samples: [], volume: 3 }]
})
describe('market reference', () => {
  it('accepts one quote per hour, recent records only and the right unit and league', () => {
    const a = recordWindow([], board(), now)
    expect(a).toHaveLength(1)
    expect(recordWindow(a, board(), now)).toBe(a)
    expect(recordWindow(a, { ...board(), status: 'stale' }, now)).toBe(a)
    expect(recordWindow(a, board(now - 2 * hr, 30), now)).toBe(a)
    const b = recordWindow(a, board(now + hr, 35), now + hr)
    expect(localHistory(b, board(now + hr, 35), 'divine', now + hr).map((x) => x.price)).toEqual([40, 35])
    expect(localHistory(b, { ...board(), unit: 'chaos' }, 'divine', now + hr)).toEqual([])
    expect(localHistory(b, { ...board(), league: 'B' }, 'divine', now + hr)).toEqual([])
    expect(localHistory(b, board(), 'divine', now + 200 * hr)).toEqual([])
  })
  it('ignores malformed, duplicated, inactive and expired observations', () => {
    expect(readWindow('broken', now)).toEqual([])
    expect(readWindow('[{"rows":null}]', now)).toEqual([])
    const data = board()
    const log = recordWindow([], data, now)
    expect(readWindow(JSON.stringify([...log, ...log]), now)).toEqual(log)
    expect(readWindow(JSON.stringify(log), now + 200 * hr)).toEqual([])
    expect(recordWindow([], { ...data, rows: [...data.rows, ...data.rows] }, now)).toEqual([])
    expect(recordWindow([], { ...data, rows: [{ ...data.rows[0], volume: 0 }] }, now)).toEqual([])
  })
  it('places markers on a common scale, including outside offers and fixed rates', () => {
    expect(rateMarkers({ low: 10, high: 20, average: 12, volume: 2 }, 30, 5)).toEqual({
      low: 20,
      high: 60,
      mean: 28,
      offer: 100,
      index: 0
    })
    expect(rateMarkers({ low: 10, high: 10, average: 10, volume: 1 })).toMatchObject({ mean: 50 })
    expect(rateMarkers({ low: 10, high: 20, average: 9, volume: 1 })).toBeUndefined()
  })
})
