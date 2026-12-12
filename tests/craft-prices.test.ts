import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CraftStudio } from '@r/views/tools/CraftStudio'
import { RunesTable } from '@r/views/tools/RunesTable'
import { AnointCalc } from '@r/views/tools/AnointCalc'
import { analyzeCraftItem } from '@shared/craft-advisor'
import { anointCost, craftPrice, formatCraftPrice, mergeCraftPrices } from '@shared/craft-prices'
import { marketLifetime, type EconomyResponse, type EconomyRow } from '@shared/economy'
import type { ParsedEquipment } from '@shared/poe2-types'
import type { ReferenceCatalog } from '@shared/reference-types'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type AppState } from '@shared/types'

const mockData: Partial<Record<EconomyResponse['type'], EconomyResponse>> = {}
vi.mock('@r/lib/quotes', () => ({
  useRates: (_league: string, _enabled: boolean, type: EconomyResponse['type']) => ({
    data: mockData[type],
    error: false
  })
}))

const boots: ParsedEquipment = {
  kind: 'equipment',
  raw: '',
  rarity: 'unique',
  name: 'Test Boots',
  baseType: 'Satin Slippers',
  itemClass: 'Boots',
  slotCandidates: ['Boots'],
  quality: 0,
  sockets: 0,
  requirements: {},
  runes: [],
  enchants: [],
  implicits: [],
  explicits: [],
  fractured: [],
  desecrated: [],
  corrupted: false
}
const catalog: ReferenceCatalog = {
  source: 'fallback',
  anoints: [],
  emotions: [],
  runes: [],
  essences: [],
  omens: []
}
function vaalCost(rates: Record<string, number>) {
  const plan = analyzeCraftItem(boots, null, catalog, rates)
  const step = plan.steps.find((s) => s.currency === 'Vaal Orb')
  expect(step?.omen).toBe('Omen of Corruption')
  return step?.estimatedCost
}

describe('Craft Studio ingredient costs', () => {
  it('requires both currency and omen, in either direction', () => {
    expect(vaalCost({ 'Vaal Orb': 1 })).toBeUndefined()
    expect(vaalCost({ 'Omen of Corruption': 20 })).toBeUndefined()
    expect(vaalCost({ 'Vaal Orb': 1, 'Omen of Corruption': 20 })).toBe(21)
  })

  it('rejects unusable rates, overlapping names and overflow instead of showing a partial amount', () => {
    for (const price of [0, -1, NaN, Infinity]) {
      expect(vaalCost({ 'Vaal Orb': price, 'Omen of Corruption': 2 })).toBeUndefined()
    }
    expect(vaalCost({ 'Vaal Orb': 1, 'vaal orb': 5, 'Omen of Corruption': 2 })).toBeUndefined()
    expect(vaalCost({ 'Vaal Orb': 1e308, 'Omen of Corruption': 1e308 })).toBeUndefined()
  })

  it('does not round inexpensive inputs down to zero', () => {
    expect(vaalCost({ 'Vaal Orb': 0.00005, 'Omen of Corruption': 0.001 })).toBeCloseTo(0.00105, 9)
  })

  it('still quotes a plain Regal when the step calls for no omen', () => {
    const plan = analyzeCraftItem({ ...boots, rarity: 'magic' }, null, catalog, { 'Regal Orb': 0.1 })
    expect(plan.steps.find((s) => s.currency === 'Regal Orb')).toMatchObject({ estimatedCost: 0.1 })
  })
})

const league = 'Standard'
const now = 10 * marketLifetime
const row = (name: string, price: number, extra: Partial<EconomyRow> = {}): EconomyRow => ({
  id: name,
  name,
  price,
  volume: 5,
  samples: [],
  ...extra
})
function board(
  type: EconomyResponse['type'],
  rows: EconomyRow[],
  extra: Partial<EconomyResponse> = {}
): EconomyResponse {
  return {
    type,
    rows,
    league,
    leagues: [league],
    status: 'fresh',
    fetched: now,
    unit: 'exalted',
    rates: {},
    ...extra
  }
}
const currency = board('Currency', [row('Vaal Orb', 3)])
const omens = board('Ritual', [row('Omen of Corruption', 2)], {
  status: 'cached',
  fetched: now - 100,
  unit: 'divine',
  rates: { exalted: 100 }
})

describe('crafting market snapshots', () => {
  it('recognizes a currency board’s own unit without overriding an explicit inactive row', () => {
    const inactive = { ...currency, rows: [...currency.rows, row('Exalted Orb', 1, { volume: 0 })] }
    expect(craftPrice(mergeCraftPrices(league, [currency], now).mergedRates, 'Exalted Orb')).toBe(1)
    expect(craftPrice(mergeCraftPrices(league, [inactive], now).mergedRates, 'Exalted Orb')).toBeUndefined()
    expect(craftPrice(mergeCraftPrices(league, [omens], now).mergedRates, 'Divine Orb')).toBeUndefined()
  })

  it('uses the currency board unit and source conversion direction regardless of response order', () => {
    for (const sources of [
      [currency, omens],
      [omens, currency]
    ]) {
      const { unit, mergedRates, fetched } = mergeCraftPrices(league, sources, now)
      expect(unit).toBe('exalted')
      expect(vaalCost(mergedRates)).toBe(203)
      expect(fetched).toBe(now - 100)
    }
  })

  it('omits an ingredient that cannot be converted while preserving independent quotes', () => {
    const essence = board('Essences', [row('Essence of Haste', 1.25)])
    for (const rate of [undefined, NaN, Infinity, -2, 0, 1e308]) {
      const rates: Record<string, number> = rate === undefined ? {} : { exalted: rate }
      const { mergedRates } = mergeCraftPrices(league, [currency, { ...omens, rates }, essence], now)
      expect(vaalCost(mergedRates)).toBeUndefined()
      expect(craftPrice(mergedRates, 'Vaal Orb')).toBe(3)
      expect(craftPrice(mergedRates, 'Essence of Haste')).toBe(1.25)
    }
  })

  it('uses only current, correctly labelled data from this league and drops expired categories separately', () => {
    const reject: Partial<EconomyResponse>[] = [
      { status: 'stale' },
      { status: 'empty' },
      { status: 'unavailable' },
      { league: 'Hardcore' },
      { fetched: now + 1 },
      { fetched: now - marketLifetime },
      { fetched: undefined },
      { unit: ' ' }
    ]
    for (const change of reject) {
      const { mergedRates, unit, fetched } = mergeCraftPrices(
        league,
        [{ ...currency, ...change }, undefined],
        now
      )
      expect(mergedRates).toEqual({})
      expect(unit).toBe('')
      expect(fetched).toBeUndefined()
    }
    const refreshed = mergeCraftPrices(league, [currency, omens], now + marketLifetime - 100)
    expect(vaalCost(refreshed.mergedRates)).toBeUndefined()
    expect(refreshed.fetched).toBe(now)
  })

  it('does not quote unobserved, variant, corrupted, conflicting or duplicated names', () => {
    for (const patch of [
      { price: 0 },
      { volume: 0 },
      { listings: 0 },
      { variant: 'special' },
      { corrupted: true },
      { ambiguous: true }
    ]) {
      const { mergedRates } = mergeCraftPrices(league, [board('Runes', [row('Iron Rune', 2, patch)])], now)
      expect(craftPrice(mergedRates, 'Iron Rune')).toBeUndefined()
    }
    const runes = board('Runes', [
      row('Iron Rune', 3),
      row('iron rune', 4, { listings: 0 }),
      row('Desert Rune', 5)
    ])
    const cores = board('SoulCores', [row('DESERT RUNE', 10)])
    expect(mergeCraftPrices(league, [runes, cores], now).mergedRates).toEqual({})
  })

  it('prices runes, soul cores and idols in one unit, without assuming a missing conversion', () => {
    const runes = board('Runes', [row('Iron Rune', 0.00025)])
    const cores = board('SoulCores', [row('Soul Core of Zantipi', 0.25)], {
      unit: 'divine',
      rates: { exalted: 20 }
    })
    const idols = board('Idols', [row('Idol', 10)], { unit: 'chaos' })
    const { unit, mergedRates } = mergeCraftPrices(league, [runes, cores, idols], now)
    expect(unit).toBe('exalted')
    expect(craftPrice(mergedRates, 'Iron Rune')).toBe(0.00025)
    expect(craftPrice(mergedRates, 'soul core of zantipi')).toBe(5)
    expect(craftPrice(mergedRates, 'Idol')).toBeUndefined()
  })

  it('counts repeated emotions, requires the whole recipe and preserves tier qualifiers', () => {
    const emotions = board('Delirium', [row('Diluted Liquid Ire', 0.01), row('Liquid Envy', 2)])
    const { mergedRates } = mergeCraftPrices(league, [emotions], now)
    const ire = { name: 'Diluted Liquid Ire' }
    const envy = { name: 'Liquid Envy' }
    expect(anointCost(mergedRates, [ire, ire, envy])).toBe(2.02)
    expect(anointCost(mergedRates, [ire, envy])).toBeUndefined()
    expect(anointCost(mergedRates, [ire, envy, { name: 'Concentrated Liquid Ire' }])).toBeUndefined()
    expect(craftPrice(mergedRates, 'Distilled Envy')).toBe(2)
  })

  it('does not mislabel a missing price, missing unit or tiny value as a free craft', () => {
    expect(formatCraftPrice(0.00001234, 'divine')).toBe('0.0000123 divine')
    expect(formatCraftPrice(0, 'divine')).toBe('—')
    expect(formatCraftPrice(5, '')).toBe('—')
    expect(formatCraftPrice(1e-80, 'divine')).toBe('1e-80 divine')
    expect(formatCraftPrice(1.001e50, 'exalted')).toBe('1e+50 exalted')
  })
})

it('renders estimates per use, leaves partial totals unpriced and clears stale or disabled data across all three tools', () => {
  const state = {
    settings: { ...DEFAULT_SETTINGS, inlay: { ...DEFAULT_SETTINGS.inlay, prices: true } },
    character: { ...DEFAULT_CHARACTER, equipped: { Boots: boots } }
  } as AppState
  const ire = { name: 'Diluted Liquid Ire', id: 'ire', tier: 1 }
  const refs: ReferenceCatalog = {
    ...catalog,
    runes: [
      { name: 'Iron Rune', kind: 'Rune', id: 'iron', effects: [{ slot: 'Armour', stats: ['Defences'] }] }
    ],
    emotions: [ire],
    anoints: [
      { passiveKey: 'test', passiveName: 'Test', stats: [], anointOnly: false, emotions: [ire, ire, ire] }
    ]
  }
  const props = {
    league,
    state,
    catalog: refs,
    sheet: null,
    notify: () => {},
    copy: () => {},
    pinText: () => {},
    isPinned: () => false
  }
  const studio = () => renderToStaticMarkup(createElement(CraftStudio, props))
  const runes = () => renderToStaticMarkup(createElement(RunesTable, props))
  const anoints = () => renderToStaticMarkup(createElement(AnointCalc, props))
  const fetched = Date.now() - 500
  mockData.Currency = board('Currency', [row("Artificer's Orb", 2), row('Vaal Orb', 3)], { fetched })
  mockData.Ritual = { ...omens, fetched }
  mockData.Runes = board('Runes', [row('Iron Rune', 12)], { fetched })
  mockData.Delirium = board('Delirium', [row(ire.name, 7)], { fetched })
  expect(studio()).toContain('203 exalted')
  expect(studio()).toContain('2 exalted / use')
  expect(runes()).toContain('12 exalted')
  expect(anoints()).toContain('21 exalted')
  state.settings.inlay.prices = false
  for (const render of [studio, runes, anoints]) expect(render()).not.toContain('tl-cost-pill')
  state.settings.inlay.prices = true
  mockData.Ritual.status = 'stale'
  mockData.Runes.status = 'stale'
  mockData.Delirium.status = 'stale'
  expect(studio()).not.toContain('3 exalted')
  expect(studio()).toContain('2 exalted / use')
  for (const render of [runes, anoints]) expect(render()).not.toContain('tl-cost-pill')
})
