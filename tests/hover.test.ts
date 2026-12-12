import { describe, expect, it } from 'vitest'
import { priceRows, Market } from '../src/main/live/market'
import {
  nearestTitle,
  chooseTitle,
  inlayPosition,
  buildHints,
  tooltipStack,
  intersection
} from '../src/main/live/hover'
import { normalizeSettings } from '../src/main/settings'
import type { CompanionState, Poe2GearItem } from '@shared/poe2-types'

const rates = {
  core: { primary: 'exalted' },
  items: [{ id: 'divine', name: 'Divine Orb' }],
  lines: [{ id: 'divine', primaryValue: 80 }]
}
it('joins ids, rejects bad rates and preserves variant ranges', () => {
  expect(priceRows(rates).get('divineorb')).toEqual({
    name: 'Divine Orb',
    low: 80,
    high: 80,
    unit: 'exalted'
  })
  expect(
    priceRows({
      core: { primary: 'divine' },
      lines: [
        { name: 'Test', primaryValue: 14 },
        { name: 'Test', primaryValue: 4 },
        { name: 'Test', primaryValue: -5 }
      ]
    }).get('test')
  ).toMatchObject({ low: 4, high: 14 })
  expect(priceRows({ lines: [{ name: 'Unknown', primaryValue: 123 }] }).size).toBe(0)
})
it('coalesces parallel price reads without crossing league boundaries', async () => {
  const calls: string[] = []
  const market = new Market(async (url) => {
    calls.push(String(url))
    return new Response(JSON.stringify(String(url).includes('Standard') ? rates : {}))
  })
  const first = await Promise.all([market.load('Standard', 'Currency'), market.load('Standard', 'Currency')])
  expect(first[0]?.size).toBe(1)
  expect((await market.load('Other', 'Currency'))?.size).toBe(0)
  expect(calls).toHaveLength(2)
})
it('matches only a known title, independent of case and punctuation', () => {
  const titles = new Set(['divineorb', 'viperstrike'])
  expect(chooseTitle(['Use Divine Orb to change', 'V I P E R STRIKE'], titles)).toBe('viperstrike')
  expect(chooseTitle(['Viper Strike price', 'Divine'], titles)).toBeUndefined()
})
it('finds socket order and reverse links without guessing at a different step', () => {
  const gem = { name: 'Vampirism', id: 'vamp', kind: 'support' }
  const step = {
    skillStep: {
      name: 'ACT 2',
      groups: [
        { active: { name: 'Strike' }, supports: [{ name: 'Speed' }, gem] },
        { active: { name: 'Dash' }, supports: [gem] }
      ]
    }
  } as unknown as CompanionState
  const hints = buildHints(step, [])
  expect(hints.get('strike')?.links?.map((x) => x.name)).toEqual(['Speed', 'Vampirism'])
  expect(hints.get('vampirism')?.links?.map((x) => x.name)).toEqual(['Strike', 'Dash'])
})
it('keeps a price card in window bounds on a negative-origin display and clear of tooltip', () => {
  const area = { x: -2420, y: 70, width: 1600, height: 800 },
    anchor = { x: -846, y: 808 },
    size = { width: 348, height: 164 }
  const p = inlayPosition(anchor, area, size, { x: -1290, y: 510, width: 420, height: 340 })
  expect(p.x).toBeGreaterThanOrEqual(-2420)
  expect(p.x + 348).toBeLessThanOrEqual(-820)
  expect(p.y + 164).toBeLessThanOrEqual(870)
  expect(p.x + 348 <= -1290 || p.y + 164 <= 510).toBe(true)
})
it('does not silently turn on screen reading for existing profiles', () => {
  expect(normalizeSettings({}).inlay.hover).toBe(false)
  expect(normalizeSettings({ inlay: { hover: 'true', prices: false, delay: 1 } }).inlay).toMatchObject({
    hover: false,
    prices: false,
    delay: 250
  })
})
it('reads only an unambiguous stack size directly under the hovered currency', () => {
  const title = { x: 50, y: 40, width: 140, height: 16, text: 'DIVINE ORB' }
  const line = { ...title, y: 82, text: 'Stack Size: 4 / 10' }
  expect(tooltipStack(title, [line])).toBe(4)
  expect(tooltipStack(title, [{ ...line, text: 'Stack Size: 40 / 10' }])).toBeUndefined()
  expect(tooltipStack(title, [{ ...line, text: 'Quality: 4 / 10' }])).toBeUndefined()
  expect(tooltipStack(title, [{ ...line, x: 510 }])).toBeUndefined()
  expect(tooltipStack(title, [{ ...line, y: 812 }])).toBeUndefined()
})
it('respects the open companion and a tooltip together at ultrawide resolution', () => {
  const game = { x: 0, y: 0, width: 3413, height: 1440 }
  const tooltip = { x: 2690, y: 390, width: 470, height: 600 }
  const companion = { x: 2280, y: 244, width: 370, height: 810 }
  const b = inlayPosition({ x: 3190, y: 810 }, game, { width: 418, height: 200 }, tooltip, [companion])
  for (const blocked of [tooltip, companion]) {
    const overlap = intersection(blocked, b)
    expect(overlap.width * overlap.height).toEqual(0)
  }
})

describe('cursor-local title selection', () => {
  const point = { x: 640, y: 330 }
  const item = { x: 580, y: 318, width: 120, height: 22, text: 'Divine Orb' }
  const unique = { x: 565, y: 288, width: 150, height: 24, text: 'Astramentis' }
  const base = { ...item, text: 'Stellar Amulet' }
  const classify = (key: string) => {
    if (key === 'divineorb') return 'other'
    if (key === 'stellaramulet') return 'base'
    if (key === 'astramentis') return 'unique'
  }
  it('keeps a nearby currency ahead of a distant or vertically adjacent unique', () => {
    expect(nearestTitle(point, [{ ...unique, x: 250 }, item], classify)?.key).toBe('divineorb')
    expect(nearestTitle(point, [unique, item], classify)?.key).toBe('divineorb')
  })
  it('pairs a base only with an immediately preceding centered unique', () => {
    expect(nearestTitle(point, [base, unique], classify)?.key).toBe('astramentis')
    for (const moved of [{ x: 410 }, { y: 180 }, { y: 340 }]) {
      expect(nearestTitle(point, [base, { ...unique, ...moved }], classify)?.key).toBe('stellaramulet')
    }
  })
  it('compares distance from text edges and rejects indistinguishable candidates', () => {
    expect(nearestTitle({ x: 581, y: 320 }, [{ ...unique, x: 510, y: 264 }, item], classify)?.key).toBe(
      'divineorb'
    )
    expect(nearestTitle(point, [base, item], classify)).toBeUndefined()
  })
  it('parses exact, well-formed stack prefixes without searching arbitrary text', () => {
    expect(nearestTitle(point, [{ ...item, text: '12x Divine Orb' }], classify)).toMatchObject({
      key: 'divineorb',
      stack: 12
    })
    expect(nearestTitle(point, [{ ...item, text: '1,200 × Divine Orb' }], classify)).toMatchObject({
      key: 'divineorb',
      stack: 1200
    })
    for (const text of ['0x Divine Orb', '1,,2x Divine Orb', 'Buy 12x Divine Orb', '12x Divine Orb now']) {
      expect(nearestTitle(point, [{ ...item, text }], classify)).toBeUndefined()
    }
  })
})

it('suggests Market instead of clipboard inspection for streamed build gear', () => {
  const gear = [
    { name: 'Stellar Amulet', slotLabel: 'Amulet', priority: { required: [], optional: [] } }
  ] as unknown as Poe2GearItem[]
  const state = {} as CompanionState
  expect(buildHints(state, gear, true).get('stellaramulet')?.detail).toContain('Market')
  expect(buildHints(state, gear).get('stellaramulet')?.detail).toContain('Ctrl+C')
})
