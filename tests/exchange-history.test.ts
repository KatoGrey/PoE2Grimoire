import { expect, it } from 'vitest'
import { ExchangeHistory, exchangeRows, listedPrice } from '../src/main/live/exchange-history'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import { exchangeCurrencies } from '@shared/economy'
import { createGameDataLookup } from '../src/main/gamedata/lookup'

const div = 'Metadata/Items/Currency/CurrencyModValues'
const ex = 'Metadata/Items/Currency/CurrencyAddModToRare'
const ann = 'Metadata/Items/Currency/CurrencyRemoveMod'
const vaal = 'Metadata/Items/Currency/CurrencyCorrupt'
const league = 'League A'
const ask = { league, from: 'Divine Orb', to: 'Exalted Orb' }
const pair = (a = div, b = ex, x = 2, y = 95) => ({
  league,
  market_id: a + '|' + b,
  market_pair: [a, b],
  volume_traded: { [a]: x, [b]: y },
  lowest_ratio: { [a]: 1, [b]: 50 },
  highest_ratio: { [a]: 1, [b]: 45 }
})
const json = (markets: unknown[], next_change_id = 7200) => Response.json({ markets, next_change_id })
const at = () => 7300000
const parse = (name: string, body = 'Stack Size: 2/20', cls = 'Stackable Currency', rarity = 'Currency') =>
  parsePoe2Clipboard('Item Class: ' + cls + '\nRarity: ' + rarity + '\n' + name + '\n--------\n' + body)!

it('uses a single public digest for either direction, clipboard evidence and different leagues', async () => {
  const urls: string[] = []
  const feed = new ExchangeHistory(async (url) => {
    urls.push(String(url))
    return json([pair(), { ...pair(div, ex, 2, 98), league: 'Other' }])
  }, at)
  const [a, b, c, d] = await Promise.all([
    feed.compare(ask),
    feed.compare({ league, from: 'exalted', to: 'divine' }),
    feed.compare({ ...ask, league: 'Other' }),
    feed.forItem(league, parse('Divine Orb'), createGameDataLookup({}))
  ])
  expect(a).toMatchObject({
    ...ask,
    status: 'traded',
    hour: 3600000,
    rate: { average: 47.5, low: 45, high: 50, volume: 2 },
    reciprocal: { average: 2 / 95, low: 1 / 50, high: 1 / 45, volume: 95 }
  })
  expect(b.rate).toEqual(a.reciprocal)
  expect(b.reciprocal).toEqual(a.rate)
  expect(c.rate?.average).toBe(49)
  expect(d).toEqual({ hour: a.hour, rows: [{ unit: 'exalted', ...a.rate }] })
  expect(urls).toEqual(['https://web.poecdn.com/api/currency-exchange/poe2/3600'])
})

it('keeps the average but marks both directions incomplete when either range bound is unreliable', async () => {
  for (const bounds of [
    { lowest_ratio: undefined, highest_ratio: undefined },
    { lowest_ratio: null },
    { highest_ratio: { [div]: 1 } },
    { lowest_ratio: { [div]: 0, [ex]: 50 } },
    { highest_ratio: { [div]: 1, [ex]: 43.5 } },
    // The reported mean of 47.5 does not lie in this interval.
    { highest_ratio: { [div]: 1, [ex]: 49 } }
  ]) {
    const feed = new ExchangeHistory(async () => json([{ ...pair(), ...bounds }]), at)
    const result = await feed.compare(ask)
    expect(result.status).toBe('traded')
    expect(result.rate).toMatchObject({ average: 47.5, volume: 2, rangeComplete: false })
    expect(result.reciprocal).toMatchObject({ average: 2 / 95, volume: 95, rangeComplete: false })
    expect((await feed.history(league, div))?.rows[0]).toEqual({ unit: 'exalted', ...result.rate })
  }
})

it('distinguishes a genuinely fixed completed rate from a missing range', async () => {
  const ratio = { [div]: 1, [ex]: 50 }
  const feed = new ExchangeHistory(async () => json([{ ...pair(div, ex, 2, 100), highest_ratio: ratio }]), at)
  const result = await feed.compare(ask)
  expect(result.rate).toEqual({ average: 50, volume: 2, low: 50, high: 50 })
  expect(result.reciprocal).toEqual({ average: 0.02, volume: 100, low: 0.02, high: 0.02 })
})

it('supports secondary pairs without a poe.ninja feed, ignores stock-only records and never infers cross trades', async () => {
  const feed = new ExchangeHistory(
    async () =>
      json([pair(vaal, ann), pair(ann, ex), pair(vaal, ex, 0, 0), { ...pair(vaal, ex), league: 'HC Test' }]),
    at
  )
  expect(exchangeCurrencies).toEqual(
    expect.arrayContaining(['Vaal Orb', 'Orb of Annulment', 'Mirror of Kalandra'])
  )
  expect(new Set(exchangeCurrencies).size).toBe(exchangeCurrencies.length)
  expect((await feed.compare({ league, from: 'Orb of Annulment', to: 'Vaal Orb' })).rate?.volume).toBe(95)
  expect(await feed.compare({ league, from: 'Vaal Orb', to: 'Exalted Orb' })).toMatchObject({
    status: 'empty',
    hour: 3600000
  })
  expect((await feed.compare({ ...ask, league: 'Standard' })).rate).toBeUndefined()
  expect((await feed.forItem(league, parse('Vaal Orb')))?.rows[0].unit).toBe('annul')
})

it('accepts exact game-data IDs for additional currencies and refuses fuzzy or identical names', async () => {
  const id = 'Metadata/Items/Currency/AdditionalCurrency'
  const lookup = createGameDataLookup({
    data: { items: { [id]: { name: "Crafter's Token", icon: 'Token' } } }
  })
  let calls = 0
  const feed = new ExchangeHistory(async () => {
    calls++
    return json([pair(id, ex)])
  }, at)
  for (const from of [
    '',
    'Exalted Orb',
    'Crafters Token',
    'unknown',
    'Item Name\nNote: Secret',
    '__proto__'
  ]) {
    const result = await feed.compare({ ...ask, from }, lookup)
    expect(result.status).toBe('unsupported')
    expect(result.rate).toBeUndefined()
  }
  expect(calls).toBe(0)
  expect(await feed.forItem(league, parse('divine'))).toBeUndefined()
  expect(calls).toBe(0)
  expect((await feed.compare({ ...ask, from: 'Crafter’s Token' }, lookup)).rate?.average).toBe(47.5)
  expect((await feed.forItem(league, parse("Crafter's Token"), lookup))?.rows[0].average).toBe(47.5)
})

it('uses only explicit supported gem tiers and flux levels and never falls back to a parsed default level', async () => {
  const support = 'Metadata/Items/Gems/SupportGemUncut5'
  const spirit = 'Metadata/Items/Gems/ReservationGemUncut8'
  const flux = 'Metadata/Items/Currency/CurrencySetKalguuranSkillGemLevel16'
  let calls = 0
  const feed = new ExchangeHistory(async () => {
    calls++
    return json([pair(support, ex), pair(spirit, ex), pair(flux, ex)])
  }, at)
  const gem = (line: string) => parse('Uncut Support Gem', line, 'Uncut Support Gems', 'Gem')
  for (const item of [
    gem('Unknown'),
    gem('Tier: VI'),
    gem('Tier: 6'),
    gem('Tier: V\nTier: IV'),
    gem('Tier: V\nCorrupted'),
    parse('Thaumaturgic Flux', 'No level'),
    parse('Divine Orb', 'Stack Size: 1/1', 'Quest Items')
  ]) {
    expect(await feed.forItem(league, item)).toBeUndefined()
  }
  expect(calls).toBe(0)
  for (const item of [
    gem('Support Tier: V'),
    parse('Uncut Spirit Gem', 'Level: 8', 'Uncut Spirit Gems', 'Gem'),
    parse('Thaumaturgic Flux', 'Level: 16')
  ]) {
    expect((await feed.forItem(league, item))?.rows[0].average).toBe(47.5)
  }
  expect((await feed.compare({ ...ask, from: 'Uncut Support Gem (Level 5)' })).status).toBe('traded')
  expect(calls).toBe(1)
})

it('rejects malformed quantities, conflicting duplicate pairs and wrong market ids', async () => {
  for (const markets of [
    [pair(div, ex, 1.5, 2)],
    [pair(div, ex, Number.MAX_SAFE_INTEGER + 1, 2)],
    [pair(), pair(div, ex, 3, 92)],
    [{ ...pair(), market_id: div + '|' + ann }],
    [{ ...pair(), market_pair: [div, div] }],
    [null, {}, pair(div, ex, 0, 3)]
  ]) {
    expect(exchangeRows({ markets }, league, div)).toEqual([])
    expect((await new ExchangeHistory(async () => json(markets), at).compare(ask)).rate).toBeUndefined()
  }
})

it('waits for the next hourly boundary when GGG reports the end of the stream', async () => {
  let now = at()
  const urls: string[] = []
  const feed = new ExchangeHistory(
    async (url) => {
      urls.push(String(url))
      return urls.length === 1 ? json([pair()], 3600) : json([pair()], 10800)
    },
    () => now
  )
  expect(await feed.compare(ask)).toMatchObject({ status: 'unavailable', retryAt: 10800000 })
  now = 10799999
  expect(await feed.history(league, div)).toBeUndefined()
  now++
  expect(await feed.compare(ask)).toMatchObject({ status: 'traded', hour: 7200000 })
  expect(urls.map((x) => x.split('/').at(-1))).toEqual(['3600', '7200'])
})

it('does not attach the previous hour after a rollover or accept a mismatched digest', async () => {
  let now = at()
  const feed = new ExchangeHistory(
    async () => json([pair()]),
    () => now
  )
  expect((await feed.compare(ask)).status).toBe('traded')
  now += 3600000
  expect((await feed.compare(ask)).status).toBe('unavailable')
  expect(await feed.history(league, div)).toBeUndefined()
})

it('backs off shared failures but recovers within the hour instead of permanently caching a failed request', async () => {
  let now = at(),
    calls = 0
  const feed = new ExchangeHistory(
    async () => {
      calls++
      if (calls === 1) return new Response(null, { status: 429, headers: { 'Retry-After': '900' } })
      if (calls === 2) throw new Error('offline')
      return json([pair()])
    },
    () => now
  )
  const failed = await feed.compare(ask)
  expect(failed.status).toBe('unavailable')
  expect(failed.retryAt).toBeGreaterThanOrEqual(now + 900000)
  now += 899999
  expect(await feed.history(league, div)).toBeUndefined()
  expect(calls).toBe(1)
  now = failed.retryAt!
  const offline = await feed.compare(ask)
  expect(offline.retryAt).toBeGreaterThan(now)
  now = offline.retryAt!
  expect((await feed.compare(ask)).status).toBe('traded')
  expect(calls).toBe(3)
})

it('rejects malformed or duplicate asking notes and keeps valid fractional batches', () => {
  for (const raw of [
    'Note: ~b/o 4/0 exalted',
    'Note: ~price 4\nexalted',
    'Note: ~price 5 divine\nNote: ~price 5 chaos',
    'Note: ~price 9007199254740994/1 divine',
    'Note: ~price 2/3.5 divine'
  ]) {
    expect(listedPrice(raw)).toBeUndefined()
  }
  expect(listedPrice('Note: ~b/o 2.5/20 chaos')).toEqual({ amount: 2.5, quantity: 20, unit: 'chaos' })
})
