import { it, expect } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PricePanel } from '../src/renderer/src/components/PricePanel'
import type { PriceInfo } from '@shared/poe2-types'

const view = (price: Partial<PriceInfo>) =>
  renderToStaticMarkup(
    h(PricePanel, {
      price: {
        league: 'Hardcore',
        status: 'quoted',
        unit: 'divine',
        low: 2,
        high: 2,
        fetched: Date.now(),
        asking: { amount: 1, quantity: 1, unit: 'divine' },
        ...price
      }
    })
  )
it('prevents malformed quotes and malformed asking prices masquerading as bargains', () => {
  for (const low of [NaN, 0, -2, Infinity, 4]) {
    expect(view({ low })).not.toMatch(/qp-total|% vs index|NaN|Infinity/)
  }
  for (const quantity of [0, -1, Infinity, NaN, 0.5]) {
    expect(view({ asking: { amount: 1, quantity, unit: 'divine' } })).not.toMatch(/qp-ask|Infinity|NaN/)
  }
})
it('distinguishes a fair comparison from a time or unit mismatch', () => {
  expect(view({})).toContain('-50% vs index')
  for (const fetched of [Date.now() - 3600001, Date.now() + 3600000, undefined])
    expect(view({ fetched })).not.toContain('vs index')
  expect(view({ unit: 'exalted' })).not.toContain('vs index')
  expect(view({ stack: 3 })).toContain('6 divine')
})
