import { it, expect } from 'vitest'
import { parsePoe2Clipboard as parse } from '../src/main/poe2/clipboard-parser'
import { exchangeRows, ExchangeHistory, listedPrice } from '../src/main/live/exchange-history'

it('preserves thousands and lineage support classes, including level IV and V', () => {
  expect(
    parse('Item Class: Stackable Currency\nRarity: Currency\nExalted Orb\n--------\nStack Size: 1,025/5,000')
  ).toMatchObject({ stackSize: 1025, maxStackSize: 5000 })
  expect(parse('Item Class: Lineage Support Gems\nRarity: Gem\nExample\n--------\nLevel: 1')).toMatchObject({
    kind: 'support_gem'
  })
  for (const [tier, level] of [
    ['IV', 4],
    ['V', 5]
  ])
    expect(
      parse('Item Class: Uncut Support Gems\nRarity: Gem\nUncut Support Gem\n--------\nTier: ' + tier)
    ).toMatchObject({ level })
})
const div = 'Metadata/Items/Currency/CurrencyModValues',
  ex = 'Metadata/Items/Currency/CurrencyAddModToRare'
const pair = {
  market_pair: [div, ex],
  league: 'Test',
  volume_traded: { [div]: 2, [ex]: 95 },
  lowest_ratio: { [div]: 1, [ex]: 50 },
  highest_ratio: { [div]: 1, [ex]: 45 }
}
const digest = {
  next_change_id: 7200,
  markets: [pair, { ...pair, league: 'Standard' }, { ...pair, volume_traded: { [div]: 0, [ex]: 0 } }]
}
it('quotes the correct direction and only traded pairs within the chosen league', () => {
  const quotes = exchangeRows(digest, 'Test', div)
  expect(quotes).toEqual([{ unit: 'exalted', average: 47.5, low: 45, high: 50, volume: 2 }])
  expect(exchangeRows(digest, 'Test', ex)[0]).toMatchObject({
    unit: 'divine',
    average: 2 / 95,
    low: 1 / 50,
    high: 1 / 45,
    volume: 95
  })
  expect(exchangeRows(digest, 'HC', ex)).toEqual([])
})
it('resolves the current game metadata ID for mirror trades', () => {
  const mirror = 'Metadata/Items/Currency/CurrencyDuplicate'
  expect(
    exchangeRows(
      {
        markets: [{ league: 'Test', market_pair: [mirror, div], volume_traded: { [mirror]: 2, [div]: 1000 } }]
      },
      'Test',
      div
    )[0]
  ).toMatchObject({ unit: 'mirror', average: 0.002 })
})
it('one official request covers multiple items in the last complete hour, never leaking the clipboard', async () => {
  const urls: string[] = []
  const feed = new ExchangeHistory(
    async (url) => {
      urls.push(String(url))
      return Response.json(digest)
    },
    () => 7300000
  )
  const [a, b] = await Promise.all([feed.history('Test', div), feed.history('Test', ex)])
  expect(a?.hour).toBe(3600000)
  expect(b?.rows[0].average).toBe(2 / 95)
  expect(urls).toEqual(['https://web.poecdn.com/api/currency-exchange/poe2/3600'])
})
it('distinguishes a player asking price from a batch price or invalid text', () => {
  expect(listedPrice('Note: ~price 3/10 divine')).toEqual({ unit: 'divine', amount: 3, quantity: 10 })
  expect(listedPrice('Note: ~b/o 2.5 exalted')).toEqual({ unit: 'exalted', amount: 2.5, quantity: 1 })
  expect(listedPrice('Note: ~b/o 4/0 divine')).toBeUndefined()
  expect(listedPrice('Flavour text ~b/o 1 divine')).toBeUndefined()
})
