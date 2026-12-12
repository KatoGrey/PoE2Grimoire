import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { EconomyResponse } from '@shared/economy'
import {
  buildExaltedRatesMap,
  formatLootPace,
  summarizeSessionLoot,
  type SessionLootDrop
} from '@shared/session-loot'
import { getBridge } from '@r/lib/bridge'
import { Journey } from '@r/views/Journey'

const BASE_TIME = 1_750_000_000_000

describe('summarizeSessionLoot', () => {
  it('re-evaluates drops against live rates, converts Divine/Exalted, and computes hourly & per-zone pace', () => {
    const drops: SessionLootDrop[] = [
      { id: '1', name: 'Divine Orb', count: 1, unitPriceEx: 150, at: BASE_TIME + 10_000, zone: 'Breachstone' },
      { id: '2', name: 'Exalted Orb', count: 25, at: BASE_TIME + 20_000, zone: 'Breachstone' },
      { id: '3', name: 'Chaos Orb', count: 10, at: BASE_TIME + 30_000 },
      { id: '4', name: 'Exalted Orb', count: 15, at: BASE_TIME + 40_000 },
      { id: '5', name: 'Ingenuity', count: 1, unitPriceEx: 320, at: BASE_TIME + 50_000 }
    ]

    // Live rates override Divine Orb stale 150 -> 200; Chaos Orb = 4; Exalted Orb = 1; Ingenuity falls back to 320
    const rates = {
      'Divine Orb': 200,
      'Chaos Orb': 4
    }

    // 30 minutes elapsed (1,800,000 ms), 6 zones visited
    const summary = summarizeSessionLoot(drops, BASE_TIME, BASE_TIME + 1_800_000, 6, rates)

    // Total = 200 (1 Div) + 40 (25+15 Ex) + 40 (10 Chaos) + 320 (Ingenuity) = 600 Ex
    expect(summary.totalExalted).toBeCloseTo(600, 4)
    expect(summary.totalDivine).toBeCloseTo(3, 4)
    expect(summary.exaltedPerHour).toBeCloseTo(1200, 4)
    expect(summary.divinePerHour).toBeCloseTo(6, 4)
    expect(summary.exaltedPerZone).toBeCloseTo(100, 4)
    expect(summary.dropCount).toBe(52)

    // Top drops sorted descending by totalExalted
    expect(summary.topDrops.map((d) => [d.name, d.count, d.totalExalted])).toEqual([
      ['Ingenuity', 1, 320],
      ['Divine Orb', 1, 200],
      ['Exalted Orb', 40, 40],
      ['Chaos Orb', 10, 40]
    ])
  })

  it('guards against infinity/spikes when elapsed time is under 60 seconds or startedAt is missing', () => {
    const drops: SessionLootDrop[] = [
      { id: '1', name: 'Divine Orb', count: 1, at: BASE_TIME + 1000 }
    ]
    const rates = { 'Divine Orb': 180 }

    const underMinute = summarizeSessionLoot(drops, BASE_TIME, BASE_TIME + 59_999, 1, rates)
    expect(underMinute.totalExalted).toBe(180)
    expect(underMinute.totalDivine).toBe(1)
    expect(underMinute.exaltedPerHour).toBeUndefined()
    expect(underMinute.divinePerHour).toBeUndefined()
    expect(underMinute.exaltedPerZone).toBe(180)

    const atMinute = summarizeSessionLoot(drops, BASE_TIME, BASE_TIME + 60_000, 0, rates)
    expect(atMinute.exaltedPerHour).toBeCloseTo(10_800, 2)
    expect(atMinute.divinePerHour).toBeCloseTo(60, 2)
    expect(atMinute.exaltedPerZone).toBeUndefined()

    const noStart = summarizeSessionLoot(drops, undefined, BASE_TIME + 120_000, 0, rates)
    expect(noStart.exaltedPerHour).toBeUndefined()
    expect(noStart.divinePerHour).toBeUndefined()
  })

  it('falls back to unitPriceEx when live rates are missing and treats Exalted Orb as 1 ex', () => {
    const drops: SessionLootDrop[] = [
      { id: '1', name: 'Exalted Orb', count: 7, at: BASE_TIME },
      { id: '2', name: 'Astramentis', count: 1, unitPriceEx: 450, at: BASE_TIME },
      { id: '3', name: 'Unknown Relic', count: 2, at: BASE_TIME }
    ]
    const summary = summarizeSessionLoot(drops, BASE_TIME, BASE_TIME + 3_600_000, 2, {})
    expect(summary.totalExalted).toBe(457)
    expect(summary.totalDivine).toBeUndefined()
    expect(summary.divinePerHour).toBeUndefined()
    expect(summary.exaltedPerHour).toBeCloseTo(457, 4)
    expect(summary.exaltedPerZone).toBeCloseTo(228.5, 4)
  })

  it('converts EconomyResponse into an Exalted-denominated rates map and formats HUD pace text', () => {
    const exaltedMarket: EconomyResponse = {
      league: 'Standard',
      type: 'Currency',
      status: 'fresh',
      leagues: ['Standard'],
      unit: 'exalted',
      rates: { exalted: 1, divine: 0.005, chaos: 0.25 },
      rows: [
        { id: 'divine', name: 'Divine Orb', price: 200, samples: [] },
        { id: 'chaos', name: 'Chaos Orb', price: 4, samples: [] }
      ]
    }
    const map1 = buildExaltedRatesMap(exaltedMarket)
    expect(map1['Exalted Orb']).toBe(1)
    expect(map1['Divine Orb']).toBe(200)
    expect(map1['Chaos Orb']).toBe(4)

    // Non-exalted primary unit (e.g., chaos primary where 1 chaos = 0.25 exalted)
    const chaosMarket: EconomyResponse = {
      league: 'Standard',
      type: 'Currency',
      status: 'fresh',
      leagues: ['Standard'],
      unit: 'chaos',
      rates: { chaos: 1, exalted: 0.25, divine: 0.00125 },
      rows: [{ id: 'divine', name: 'Divine Orb', price: 800, samples: [] }]
    }
    const map2 = buildExaltedRatesMap(chaosMarket)
    expect(map2['Exalted Orb']).toBe(1)
    expect(map2['Divine Orb']).toBeCloseTo(200, 4)
    expect(map2['Chaos Orb']).toBeCloseTo(0.25, 4)

    const s1 = summarizeSessionLoot(
      [{ id: '1', name: 'Exalted Orb', count: 45, at: BASE_TIME }],
      BASE_TIME,
      BASE_TIME + 1_800_000,
      3,
      map1
    )
    expect(formatLootPace(s1)).toBe('+45 ex · 90 ex/hr')

    const s2 = summarizeSessionLoot(
      [{ id: '1', name: 'Exalted Orb', count: 12, at: BASE_TIME }],
      BASE_TIME,
      BASE_TIME + 10_000,
      1,
      map1
    )
    expect(formatLootPace(s2)).toBe('+12 ex')
  })

  it('renders the Session Loot & Pace card in Journey with quick-tap buttons and logged drops', async () => {
    const baseState = await getBridge().invoke('state:get')
    const html = renderToStaticMarkup(
      createElement(Journey, {
        state: {
          ...baseState,
          sessionLoot: [
            { id: 'd1', name: 'Exalted Orb', count: 5, at: Date.now() - 120_000, zone: 'Breachstone' }
          ]
        }
      })
    )
    expect(html).toContain('Session Loot &amp; Pace')
    expect(html).toContain('+1 Divine')
    expect(html).toContain('+1 Exalted')
    expect(html).toContain('Exalted Orb')
    expect(html).toContain('5 ex')
  })
})
