import { it, expect } from 'vitest'
import { marketWake } from '../src/renderer/src/lib/market-refresh'
it('waits while hidden and catches a missed snapshot immediately on show', () => {
  expect(marketWake(500000, 400000, false, false, 0)).toBeUndefined()
  expect(marketWake(500000, 400000, true, false, 0)).toBe(0)
  expect(marketWake(500000, 510000, true, false, 0)).toBe(10000)
})
it('disallows concurrent fetches, busy loops and early provider retries', () => {
  expect(marketWake(500000, 400000, true, true, 0)).toBeUndefined()
  expect(marketWake(500000, 0, true, false, 0)).toBeUndefined()
  expect(marketWake(500000, 400000, true, false, 499000)).toBe(59000)
  expect(marketWake(500000, 610000, true, false, 499000)).toBe(110000)
})
