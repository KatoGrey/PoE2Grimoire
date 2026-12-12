import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Market } from '../src/main/live/market'
import { DEFAULT_SETTINGS, type AppState } from '@shared/types'
import {
  convertPrice,
  filterEconomy,
  parseEconomy,
  readMarketPreferences,
  type EconomyRequest
} from '@shared/economy'

const core = {
  primary: 'exalted',
  secondary: 'divine',
  rates: { divine: 0.025, chaos: 0.5, bad: 0 },
  items: [{ id: 'divine', name: 'Divine Orb' }]
}
const exchange = {
  core,
  items: [{ id: 'alch', name: 'Orb of Alchemy' }],
  lines: [
    {
      id: 'alch',
      primaryValue: 0.25,
      volumePrimaryValue: 122,
      maxVolumeCurrency: 'exalted',
      sparkline: { totalChange: -4, data: [null, 0, null, 3, -4] }
    },
    { id: 'divine', primaryValue: 40, volumePrimaryValue: 999, maxVolumeCurrency: 'exalted' },
    { id: 'bad', name: 'Bad', primaryValue: -4 }
  ]
}
const req: EconomyRequest = { league: 'First League', type: 'Currency' }
const leagues = [{ id: req.league }, { id: 'Standard' }]
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { etag: '"a1"' } })

afterEach(() => {
  vi.useRealTimers()
})

it('joins both item lists and keeps real gaps in exchange pair trends', () => {
  const { rows, rates } = parseEconomy(exchange)
  expect(rows).toHaveLength(2)
  expect(rows[0]).toMatchObject({
    name: 'Orb of Alchemy',
    price: 0.25,
    volume: 122,
    pair: 'exalted',
    change: -4,
    samples: [null, 0, null, 3, -4]
  })
  expect(rows[1].name).toBe('Divine Orb')
  expect(rows[1].change).toBeUndefined()
  expect(rates).toEqual({ exalted: 1, divine: 0.025, chaos: 0.5 })
  expect(convertPrice(40, 3, rates.divine)).toBe(3)
  expect(convertPrice(40, 0, rates.chaos)).toBeUndefined()
  expect(convertPrice(40, 1, rates.bad)).toBeUndefined()
})

it('keeps exchange trends in their source pair and converts the provider rate into that unit per item', () => {
  const sample = {
    id: 'divine',
    primaryValue: 43.11,
    maxVolumeCurrency: 'exalted',
    maxVolumeRate: 0.0232,
    sparkline: { totalChange: 14.89, data: [null, null, null, null, null, null, 14.89] }
  }
  const [row] = parseEconomy({ core, lines: [sample] }).rows
  expect(row).toMatchObject({ pair: 'exalted', price: 43.11, change: 14.89, samples: sample.sparkline.data })
  expect(row.pairRate).toBeCloseTo(1 / 0.0232)
  for (const maxVolumeRate of [0, -2, Number.MIN_VALUE, Number.NaN]) {
    expect(parseEconomy({ core, lines: [{ ...sample, maxVolumeRate }] }).rows[0].pairRate).toBeUndefined()
  }
})

it('does not publish broken volume, variant metadata, category or numeric evidence as an ordinary quote', () => {
  const lines = [
    { name: 'Bad', primaryValue: 1, volumePrimaryValue: -3 },
    { name: 'Bad', primaryValue: 1, volumePrimaryValue: '20' },
    { name: 'Bad', primaryValue: 1, variant: 3 },
    { name: 'Bad', primaryValue: 1, baseType: {} }
  ]
  expect(parseEconomy({ core, lines }).rows).toEqual([])
  expect(convertPrice(1e-300, 1, 1e-300)).toBeUndefined()
})

it('rejects malformed direct lookups and expired snapshots after a clock rollback', async () => {
  vi.useFakeTimers()
  let calls = 0
  const market = new Market(async () => {
    calls++
    return json(exchange)
  })
  await market.load('', 'Currency')
  await market.load('League\nUnknown', 'Currency')
  await market.load(req.league, 'unknown' as EconomyRequest['type'])
  expect(calls).toBe(0)
  await market.load(req.league, 'Currency')
  vi.setSystemTime(Date.now() - 600000)
  await market.load(req.league, 'Currency')
  expect(calls).toBe(2)
})

it('preserves stash variants as separate watchable rows with listing counts', () => {
  const { rows } = parseEconomy({
    core,
    lines: [
      {
        id: 11,
        name: 'Charm',
        detailsId: 'charm-rare',
        variant: 'Rare',
        baseType: 'Silver',
        listingCount: 18,
        primaryValue: 3,
        sparkLine: { totalChange: 2, data: [0, 2] }
      },
      {
        id: 13,
        name: 'Charm',
        detailsId: 'charm-common',
        variant: 'Common',
        corrupted: true,
        primaryValue: 1
      }
    ]
  })
  expect(rows[0]).toMatchObject({ listings: 18, change: 2, samples: [0, 2], variant: 'Rare' })
  expect(rows[1].corrupted).toBe(true)
  expect(rows[0].id).not.toEqual(rows[1].id)
  expect(filterEconomy(rows, 'silver rare', 'price', false)).toEqual([rows[0]])
  expect(filterEconomy(rows, '', 'price', true)).toEqual([rows[1], rows[0]])
  expect(filterEconomy(rows, '', 'price', false, [rows[1].id])).toEqual([rows[1]])
})

it('puts absent trends last even when sorting by biggest loss', () => {
  const { rows } = parseEconomy(exchange)
  expect(filterEconomy(rows, '', 'change', true).map((r) => r.name)).toEqual(['Orb of Alchemy', 'Divine Orb'])
  expect(filterEconomy(rows, '', 'activity', false)[0].volume).toBe(999)
  expect(rows[0].name).toBe('Orb of Alchemy')
})

it('rejects unrecognized categories and broken watchlists from local storage', () => {
  expect(readMarketPreferences('{')).toEqual({ type: 'Currency', watch: {} })
  expect(
    readMarketPreferences(
      JSON.stringify({
        type: '__proto__',
        watch: {
          Currency: ['divine', null, 'divine'],
          UniqueWeapons: 5,
          unknown: ['a']
        }
      })
    )
  ).toEqual({ type: 'Currency', watch: { Currency: ['divine'] } })
})

it('shares one category fetch with hover and distinguishes cached, empty and unsupported leagues', async () => {
  const requested: string[] = []
  const market = new Market(async (url) => {
    requested.push(String(url))
    if (String(url).endsWith('leagues')) return json(leagues)
    if (String(url).includes('type=PrecursorTablets')) return json({ lines: [] })
    return json(exchange)
  })
  const [snapshot, quote] = await Promise.all([
    market.explore(req),
    market.quote(req.league, 'Currency', 'Orb of Alchemy')
  ])
  expect(snapshot.rows).toHaveLength(2)
  expect(quote).toMatchObject({ status: 'quoted', low: 0.25, high: 0.25 })
  expect((await market.explore(req)).status).toBe('cached')
  expect((await market.explore({ ...req, type: 'PrecursorTablets' })).status).toBe('empty')
  expect((await market.explore({ ...req, league: 'SSF' })).status).toBe('empty')
  expect(requested).toHaveLength(3)
  expect(requested).toContain(
    'https://poe.ninja/poe2/api/economy/stash/current/item/overview?league=First+League&type=PrecursorTablets'
  )
})

it('never sends an invalid IPC category or a blank league upstream', async () => {
  let calls = 0
  const market = new Market(async () => {
    calls++
    return json(exchange)
  })
  expect((await market.explore({ ...req, type: 'constructor' } as unknown as EconomyRequest)).status).toBe(
    'unavailable'
  )
  expect((await market.explore({ ...req, league: '  ' })).status).toBe('unavailable')
  expect(calls).toBe(0)
})

it('conditionally revalidates, preserves stale rates after a 429 and honors Retry-After', async () => {
  vi.useFakeTimers()
  const sent: (string | null)[] = []
  const market = new Market(async (url, options) => {
    if (String(url).endsWith('leagues')) return json(leagues)
    sent.push(new Headers(options?.headers).get('if-none-match'))
    if (sent.length === 1) return json(exchange)
    if (sent.length === 2) return new Response(null, { status: 304 })
    return new Response(null, { status: 429, headers: { 'retry-after': '1200' } })
  })
  expect((await market.explore(req)).status).toBe('fresh')
  vi.advanceTimersByTime(3600001)
  const verified = await market.explore(req)
  expect(verified.status).toBe('fresh')
  vi.advanceTimersByTime(3600001)
  const stale = await market.explore(req)
  expect(stale).toMatchObject({ status: 'stale', fetched: verified.fetched, retryAt: Date.now() + 1200000 })
  expect(stale.rows).toEqual(verified.rows)
  vi.advanceTimersByTime(900000)
  expect((await market.explore({ ...req, league: 'Standard' })).status).toBe('unavailable')
  expect(sent).toEqual([null, '"a1"', '"a1"'])
})

it('renders sparse trends without bridging gaps and supplies a stack conversion', async () => {
  const { MarketQuotes } = await import('../src/renderer/src/views/Economy')
  const data = parseEconomy(exchange)
  const html = renderToStaticMarkup(
    createElement(MarketQuotes, {
      data: { ...data, ...req, status: 'cached', leagues: [req.league] },
      watch: ['alch'],
      toggle: () => {}
    })
  )
  expect(html).toContain('Divine Orb')
  expect(html).toContain('Orb of Alchemy')
  expect(html).toContain('40')
  expect(html).toContain('-4%')
  expect(html).toContain('Remove Orb of Alchemy')
  expect(html).toContain('Quantity')
  expect(html).not.toContain('NaN')
})

it('uses the explicit price league while the hover reader is still switching', async () => {
  const { Economy } = await import('../src/renderer/src/views/Economy')
  const state = {
    settings: { ...DEFAULT_SETTINGS, inlay: { ...DEFAULT_SETTINGS.inlay, league: 'Standard' } },
    inlayStatus: { league: 'Old League', leagues: [] },
    pins: [],
    ee2: {},
    character: {}
  } as unknown as AppState
  const html = renderToStaticMarkup(createElement(Economy, { state }))
  expect(html).toContain('Standard')
  expect(html).toContain('Auto')
  expect(html).not.toContain('Old League')
})

it('reuses the validated league list after a 304', async () => {
  vi.useFakeTimers()
  const sent: (string | null)[] = []
  const market = new Market(async (url, options) => {
    if (!String(url).endsWith('leagues')) return json(exchange)
    sent.push(new Headers(options?.headers).get('if-none-match'))
    return sent.length === 1 ? json(leagues) : new Response(null, { status: 304 })
  })
  await market.explore(req)
  vi.advanceTimersByTime(3600001)
  const next = await market.explore(req)
  expect(next.leagues).toEqual([req.league, 'Standard'])
  expect(sent).toEqual([null, '"a1"'])
  expect(next.status).toBe('fresh')
})

it('distinguishes a schema change from a legitimate empty category', async () => {
  const market = new Market(async (url) =>
    String(url).endsWith('leagues') ? json(leagues) : json({ payload: [] })
  )
  const result = await market.explore(req)
  expect(result.status).toBe('unavailable')
  expect(result.retryAt).toBeGreaterThan(Date.now())
})

it('rejects ambiguous exchange metadata, untyped corruption and fractional listing counts', () => {
  const result = parseEconomy({
    core,
    items: [{ id: 'divine', name: 'Other Orb' }],
    lines: [
      { id: 'divine', primaryValue: 74 },
      { name: 'Ring', corrupted: 'true', primaryValue: 100 },
      { name: 'Belt', listingCount: 1.5, primaryValue: 1 },
      { name: 'Ring', corrupted: false, primaryValue: 2, listingCount: 1 }
    ]
  })
  expect(result.rows).toHaveLength(1)
  expect(result.rows[0]).toMatchObject({ price: 2, corrupted: false, listings: 1 })
})
