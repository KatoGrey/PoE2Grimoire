import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { marketLifetime, type EconomyResponse } from '@shared/economy'
import type { BubblePayload } from '@shared/poe2-types'
import {
  buildExaltedRatesMap,
  clearSessionLoot,
  formatLootPace,
  sanitizeSessionLoot,
  scopedSessionLoot,
  summarizeSessionLoot,
  tagLegacyLoot,
  type SessionLootDrop
} from '@shared/session-loot'
import { getBridge } from '@r/lib/bridge'
import { bubbleLootDrop, PriceLine } from '@r/hud/Bubble'
import { JourneyPin } from '@r/hud/Hud'
import { Journey } from '@r/views/Journey'

const BASE_TIME = 1_750_000_000_000

const board: EconomyResponse = {
  league: 'Standard', type: 'Currency', status: 'cached', fetched: BASE_TIME,
  leagues: ['Standard'], unit: 'exalted', rates: { exalted: 1, divine: 0.005 },
  rows: [{ id: 'divine', name: 'Divine Orb', price: 200, samples: [] }]
}
const drop: SessionLootDrop = { id: '1', name: 'Divine Orb', count: 2, unitPriceEx: 150, at: BASE_TIME }

describe('session loot prices', () => {
  it.each([
    ['expired', { fetched: BASE_TIME - marketLifetime }],
    ['future', { fetched: BASE_TIME + 1 }],
    ['missing fetch time', { fetched: undefined }],
    ['stale', { status: 'stale' }],
    ['another league', { league: 'Hardcore' }],
    ['another category', { type: 'Essences' }]
  ] as const)('keeps recorded values for a board that is %s', (_, patch) => {
    const rates = buildExaltedRatesMap({ ...board, ...patch }, 'Standard', BASE_TIME)
    expect(rates).toEqual({ 'Exalted Orb': 1 })
    expect(summarizeSessionLoot([drop], BASE_TIME, BASE_TIME + 60_000, 1, rates).totalExalted).toBe(300)
  })

  it('rejects ambiguous or untraded rows even when a core rate is present', () => {
    const row = board.rows[0]
    for (const rows of [
      [row, { ...row, price: 800 }],
      [{ ...row, ambiguous: true }],
      [{ ...row, volume: 0 }],
      [{ ...row, variant: 'other' }],
      [{ ...row, corrupted: true }]
    ]) {
      expect(buildExaltedRatesMap({ ...board, rows }, 'Standard', BASE_TIME)['Divine Orb']).toBeUndefined()
    }
  })

  it('derives the Exalted denominator from an observed row when the core rate is absent', () => {
    const rates = buildExaltedRatesMap({
      ...board, unit: 'chaos', rates: { chaos: 1 },
      rows: [
        { id: 'exalted', name: 'Exalted Orb', price: 4, samples: [] },
        { id: 'divine', name: 'Divine Orb', price: 800, samples: [] }
      ]
    }, 'Standard', BASE_TIME)
    expect(rates).toEqual({ 'Exalted Orb': 1, 'Divine Orb': 200, 'Chaos Orb': 0.25 })
  })
})

describe('logging a copied item', () => {
  const payload: BubblePayload = {
    id: 'check', at: BASE_TIME, side: 'left', kind: 'inlay', source: 'ctrl-c',
    hint: { name: 'Divine Orb', caption: 'Currency' },
    copied: { kind: 'currency', name: 'Divine Orb', itemClass: 'Currency', raw: 'Divine Orb\nStack Size: 2/10', stackSize: 2 },
    price: {
      league: 'Standard', status: 'quoted', stack: 2, unit: 'chaos', low: 800, fetched: BASE_TIME,
      equivalents: [{ unit: 'exalted', low: 200, high: 200 }]
    }
  }

  it('only offers logging on an interactive check for the current league', () => {
    expect(bubbleLootDrop({ ...payload, source: 'hover' }, 'Standard', BASE_TIME)).toBeNull()
    expect(bubbleLootDrop(payload, 'Hardcore', BASE_TIME)).toBeNull()
    expect(bubbleLootDrop(payload, 'Standard', BASE_TIME)).toEqual({
      name: 'Divine Orb', count: 2, unitPriceEx: 200
    })
  })

  it('does not save an expired, unlabelled, or range estimate as a unit price', () => {
    for (const change of [
      { unit: '' }, { high: 1000 }, { fetched: BASE_TIME - marketLifetime }, { snapshot: 'stale' as const }
    ]) {
      const current = { ...payload, price: { ...payload.price!, ...change } }
      expect(bubbleLootDrop(current, 'Standard', BASE_TIME)?.unitPriceEx).toBeUndefined()
    }
  })

  it('omits an estimate from Smart Hover when its unit is missing', () => {
    const line = renderToStaticMarkup(createElement(PriceLine, { price: {
      ...payload.price!, fetched: Date.now(), unit: ''
    } }))
    expect(line).not.toContain('800')
    expect(line).not.toContain('Estimate')
  })

  it('will not log an invalid copied stack as a single orb', () => {
    const copied = { kind: 'currency' as const, name: 'Divine Orb', itemClass: 'Currency', raw: 'Stack Size: 13/10' }
    expect(bubbleLootDrop({ ...payload, copied, price: undefined }, 'Standard', BASE_TIME)).toBeNull()
  })
})

describe('saved session loot', () => {
  const second = { ...drop, id: '2', league: 'Hardcore', character: 'Ranger' }
  const third = { ...drop, id: '3', league: 'Standard', character: 'Monk' }

  it('migrates legacy drops only once and clears the active character and league independently', () => {
    const initial = tagLegacyLoot([drop, second, third], 'Standard', 'Ranger')
    const restored = tagLegacyLoot(sanitizeSessionLoot(initial), 'Hardcore', 'Monk')
    expect(scopedSessionLoot(restored, 'Standard', ' Ranger ').map(d => d.id)).toEqual(['1'])
    expect(scopedSessionLoot(restored, 'Hardcore', 'Monk')).toEqual([])
    expect(clearSessionLoot(restored, 'Standard', 'Ranger')).toEqual([second, third])
  })

  it('keeps other characters when one reaches the 500-entry limit', () => {
    const list = [third, ...Array.from({ length: 500 }, (_, i) => ({ ...second, id: 'item-' + i }))]
    expect(sanitizeSessionLoot(list)).toEqual(list)
  })

  it('rejects bad stack counts and malformed times instead of manufacturing a new session', () => {
    expect(sanitizeSessionLoot([
      { ...drop, count: 0.5 }, { ...drop, count: 100_001 }, { ...drop, at: Infinity }, { ...drop, at: -1 }
    ])).toEqual([])
  })
})

describe('summarizeSessionLoot', () => {
  it('labels saved prices and the league on the HUD while offline', () => {
    const html = renderToStaticMarkup(createElement(JourneyPin, {
      league: 'Standard', sessionLoot: [{ ...drop, at: Date.now() - 3_600_000 }]
    }))
    expect(html).toContain('Standard')
    expect(html).toContain('Saved prices')
    expect(html).toContain('+300 ex · 300 ex/hr')
  })

  it('allows manual tracking from a HUD pin with no log connection', () => {
    const html = renderToStaticMarkup(createElement(JourneyPin, { league: 'Standard', sessionLoot: [] }))
    expect(html).toContain('Log drops in Journey')
    expect(html).not.toContain('Client.txt')
  })

  it('does not divide persisted loot by the shorter time and visits of a restarted tracker', () => {
    const summary = summarizeSessionLoot([drop], BASE_TIME + 3_540_000, BASE_TIME + 3_600_000, 1, {})
    expect(summary.exaltedPerHour).toBe(300)
    expect(summary.exaltedPerZone).toBeUndefined()
  })

  it('flags incomplete totals when values are unknown', () => {
    const summary = summarizeSessionLoot([{ ...drop, unitPriceEx: undefined }], BASE_TIME, BASE_TIME + 60_000, 1, {})
    expect(formatLootPace(summary)).toContain('2 unpriced')
    expect(formatLootPace(summary)).not.toContain('+0 ex')
  })

  it('distinguishes an explicitly zero-valued item from an unpriced item in the log', async () => {
    const state = await getBridge().invoke('state:get')
    const html = renderToStaticMarkup(createElement(Journey, { state: {
      ...state, sessionLoot: [
        { ...drop, name: 'Low roll', unitPriceEx: 0 },
        { ...drop, id: '2', name: 'Unknown roll', unitPriceEx: undefined }
      ]
    } }))
    expect(html).toContain('2 unpriced')
    expect(html).toMatch(/Low roll<\/span><span class="jr-loot-val">0 ex/)
    expect(html).toMatch(/Unknown roll<\/span><span class="jr-loot-val">—/)
  })

  it('reviews all recorded drops and warns that starting a run clears them', async () => {
    const state = await getBridge().invoke('state:get')
    const drops = [drop, ...Array.from({ length: 20 }, (_, i) => ({
      ...drop, id: String(i + 2), name: 'Vaal Orb', unitPriceEx: undefined
    }))]
    const html = renderToStaticMarkup(createElement(Journey, { state: {
      ...state, settings: { ...state.settings, journey: { enabled: true, path: '' } },
      journey: { status: 'watching', deaths: 0, visits: 0, zoneDeaths: 0, recent: [] },
      sessionLoot: drops
    } }))
    expect(html).toContain('Remove Divine Orb')
    expect(html).toContain('40 unpriced')
    expect(html).toMatch(/title="[^"]*clear[^"]*loot/i)
  })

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
      fetched: Date.now(),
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
      fetched: Date.now(),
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

  it('offers manual loot tracking with no local log and no click-through hover instructions', async () => {
    const state = await getBridge().invoke('state:get')
    const html = renderToStaticMarkup(createElement(Journey, { state: {
      ...state, settings: { ...state.settings, geForceNow: true }, sessionLoot: []
    } }))
    expect(html).not.toContain('Smart Hover')
    expect(html).toContain('Pin to HUD')
  })

  it('discloses the log limit before another entry can be lost', async () => {
    const state = await getBridge().invoke('state:get')
    const html = renderToStaticMarkup(createElement(Journey, { state: {
      ...state, sessionLoot: Array.from({ length: 500 }, (_, i) => ({ ...drop, id: String(i) }))
    } }))
    expect(html).toContain('500 entries')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>\+1 Divine/)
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
