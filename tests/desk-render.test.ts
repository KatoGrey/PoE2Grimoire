import { it, expect } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PricePanel } from '../src/renderer/src/components/PricePanel'
import type { PriceInfo } from '@shared/poe2-types'

const view = (price: PriceInfo) => renderToStaticMarkup(h(PricePanel, { price }))
it('keeps the per-item range, both stack bounds, equivalents and the copied asking price separate', () => {
  const text = view({
    status: 'quoted',
    league: 'Test',
    unit: 'exalted',
    low: 2,
    high: 3,
    stack: 10,
    totalLow: 20,
    totalHigh: 30,
    equivalents: [{ unit: 'divine', low: 0.2, high: 0.3 }],
    asking: { amount: 45, quantity: 5, unit: 'exalted' }
  })
  expect(text).toContain('20 – 30 exalted')
  expect(text).toContain('2 – 3 exalted')
  expect(text).toContain('2 – 3 divine')
  expect(text).toContain('9 exalted')
})
it('explains unavailable roll estimates and shows real fills independently of the index', () => {
  expect(view({ league: 'Standard', status: 'missing' })).toContain('Shift + Alt')
  const text = view({
    status: 'unavailable',
    league: 'Hardcore',
    exchange: { hour: 3600000, rows: [{ unit: 'exalted', low: 45, high: 50, average: 47.5, volume: 120 }] }
  })
  expect(text).toContain('47.5 exalted')
  expect(text).toContain('120 traded')
  expect(text).not.toContain('NaN')
})
