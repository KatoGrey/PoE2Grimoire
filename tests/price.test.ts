import { afterEach, expect, it, vi } from 'vitest'
import { Market } from '../src/main/live/market'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import type { ParsedClipboardEntry } from '@shared/poe2-types'
import { priceEvidence, priceTarget } from '@shared/price'

const league = 'League A'
const core = { primary: 'exalted', secondary: 'divine', rates: { divine: 0.025, chaos: 0.5 } }
const exchange = {
  core,
  items: [{ id: 'alch', name: 'Orb of Alchemy' }],
  lines: [
    {
      id: 'alch',
      primaryValue: 0.25,
      volumePrimaryValue: 622,
      maxVolumeCurrency: 'divine',
      sparkline: { totalChange: -4.5, data: [0, null, 3.5, -4.5] }
    }
  ]
}
const accessory = {
  name: "Hare's Ring",
  baseType: 'Iron Ring',
  listingCount: 16,
  primaryValue: 5,
  sparkLine: { totalChange: 10, data: [0, 10] }
}
const item = (header: string, body: string) => {
  const parsed = parsePoe2Clipboard(header + '\n--------\n' + body)
  if (!parsed) throw new Error('Fixture must be valid copied item text')
  return parsed
}
const currency = (name: string, size = '7/20', cls = 'Stackable Currency') =>
  item('Item Class: ' + cls + '\nRarity: Currency\n' + name, 'Stack Size: ' + size)
const ring = (body = '', rarity = 'Unique') =>
  item(
    'Item Class: Rings\nRarity: ' + rarity + '\nHare’s Ring\nIron Ring',
    'Item Level: 44\n--------\n' + body
  )

function provider(body: unknown) {
  const calls: string[] = []
  const market = new Market(async (url) => {
    const path = String(url)
    if (path.endsWith('leagues')) return Response.json([{ id: league }, { id: 'Standard' }])
    calls.push(path)
    return Response.json(body)
  })
  return { market, calls }
}
afterEach(() => {
  vi.useRealTimers()
})

it.each([
  ['Cowardly Fate', 'Fragments'],
  ['Twilight Reliquary Key', 'Fragments'],
  ['Breach Splinter', 'Breach'],
  ['Concentrated Liquid Fear', 'Delirium'],
  ['Ancient Rune of Splinters', 'Runes'],
  ['Gnawed Jawbone', 'Abyss'],
  ['Wolf Idol', 'Idols'],
  ['Idol of Alira', 'Idols'],
  ["Medved's Saga", 'Ritual'],
  ['Soul Core of Tacati', 'SoulCores'],
  ['Greater Essence of Haste', 'Essences'],
  ['Crimson Copper', 'Forgemarks'],
  ['Void Flux', 'Expedition'],
  ['Mystic Alloy', 'Verisium'],
  ['Exceptional Verisium', 'Verisium'],
  ['Divine Orb', 'Currency']
])('routes %s to the correct overview', (name, category) => {
  expect(priceTarget(currency(name))).toBe(category)
})

it('routes by item class when slot candidates are absent', () => {
  for (const [cls, category] of [
    ['Jewels', 'UniqueJewels'],
    ['Relics', 'UniqueSanctumRelics'],
    ['Precursor Tablets', 'UniqueTablets'],
    ['Foci', 'UniqueArmours'],
    ['Quivers', 'UniqueArmours'],
    ['Rings', 'UniqueAccessories'],
    ['Wands', 'UniqueWeapons']
  ]) {
    expect(
      priceTarget(item('Item Class: ' + cls + '\nRarity: Unique\nExample\nBase', 'Item Level: 67'))
    ).toBe(category)
  }
  expect(priceTarget(currency('Test Rune Alternative', '1/5', 'Runes'))).toBe('Runes')
})

it('prices one copied stack in one league and shares the market cache without sending the clipboard', async () => {
  const { market, calls } = provider(exchange)
  const result = await market.inspect(league, currency('Orb of Alchemy'))
  expect(result).toMatchObject({
    league,
    status: 'quoted',
    source: 'poe.ninja',
    category: 'Currency',
    feed: 'exchange',
    snapshot: 'fresh',
    low: 0.25,
    high: 0.25,
    stack: 7,
    totalLow: 1.75,
    totalHigh: 1.75,
    unit: 'exalted',
    volume: 622,
    pair: 'divine',
    change: -4.5,
    samples: [0, null, 3.5, -4.5],
    equivalents: [
      { unit: 'divine', low: 0.00625, high: 0.00625 },
      { unit: 'chaos', low: 0.125, high: 0.125 }
    ]
  })
  expect(result.fetched).toBeGreaterThan(0)
  expect((await market.explore({ league, type: 'Currency' })).status).toBe('cached')
  expect(calls).toEqual([
    'https://poe.ninja/poe2/api/economy/exchange/current/overview?league=League+A&type=Currency'
  ])
})

it('preserves large quantities but never extrapolates an invalid or missing stack', async () => {
  const { market } = provider(exchange)
  const valid = await market.inspect(league, currency('Orb of Alchemy', '1,234/5,000'))
  expect(valid.totalLow).toBe(308.5)
  for (const bad of ['0/20', '123/20', '17', '2,2/20', '9007199254740992/9007199254740992']) {
    const result = await market.inspect(league, currency('Orb of Alchemy', bad))
    expect(result.stack).toBeUndefined()
    expect(result.totalLow).toBeUndefined()
  }
})

it('only matches named bases and corruption, preserving the unique variant range', async () => {
  const { market } = provider({
    core,
    lines: [
      { ...accessory, variant: 'Fire', primaryValue: 12 },
      { ...accessory, variant: 'Cold', primaryValue: 3 },
      { ...accessory, baseType: 'Gold Ring', primaryValue: 100 },
      { ...accessory, corrupted: true }
    ]
  })
  const ordinary = await market.inspect(league, ring())
  expect(ordinary).toMatchObject({ feed: 'stash', status: 'quoted', low: 3, high: 12, matches: 2 })
  expect(ordinary.reason).toMatch(/variant/i)
  expect(ordinary.listings).toBeUndefined()
  expect(ordinary.change).toBeUndefined()
  const corrupted = await market.inspect(league, ring('Corrupted'))
  expect(corrupted).toMatchObject({
    status: 'quoted',
    corrupted: true,
    low: 5,
    high: 5,
    listings: 16,
    change: 10
  })
})

it('does not substitute another base, corruption state, or lone unverifiable roll', async () => {
  for (const row of [
    { ...accessory, corrupted: true },
    { ...accessory, baseType: 'Gold Ring' },
    { ...accessory, variant: 'Fire' },
    { ...accessory, listingCount: 0 }
  ]) {
    const price = await provider({ core, lines: [row] }).market.inspect(league, ring())
    expect(price.status).toBe('missing')
    expect(price.low).toBeUndefined()
    expect(price.reason).toBeTruthy()
  }
})

it('only quotes a level explicitly present on the uncut gem', async () => {
  const gem = (body: string) => item('Item Class: Uncut Support Gems\nRarity: Gem\nUncut Support Gem', body)
  const { market, calls } = provider({
    core,
    lines: [
      { name: 'Uncut Support Gem (Level 1)', primaryValue: 0.1 },
      { name: 'Uncut Support Gem (Level 3)', primaryValue: 9 }
    ]
  })
  expect((await market.inspect(league, gem('Tier: III'))).low).toBe(9)
  expect((await market.inspect(league, gem('Unknown'))).status).toBe('missing')
  expect(calls).toHaveLength(1)
})

it('does not infer exact names by stripping punctuation or collapsing multiple exchange rows', async () => {
  const { market } = provider({
    core,
    lines: [
      { name: 'A-B', primaryValue: 1 },
      { name: 'A-B', primaryValue: 2 }
    ]
  })
  expect((await market.inspect(league, currency('AB'))).status).toBe('missing')
  expect((await market.inspect(league, currency('A-B'))).status).toBe('missing')
})

it('makes no request for unsupported equipment, unknown leagues or quests', async () => {
  const { market, calls } = provider(exchange)
  const unsupported: ParsedClipboardEntry[] = [
    ring('', 'Rare'),
    ring('Unidentified'),
    currency('Quest item', '1/1', 'Quest Items')
  ]
  for (const input of unsupported) {
    expect(priceTarget(input)).toBeUndefined()
    expect((await market.inspect(league, input)).status).toBe('missing')
  }
  expect((await market.inspect('SSF', currency('Orb of Alchemy'))).status).toBe('missing')
  expect(calls).toEqual([])
})

it('does not quote stale data or substitute the challenge league on failed refresh', async () => {
  vi.useFakeTimers()
  let offline = false
  const market = new Market(async (url) => {
    const path = String(url)
    if (path.endsWith('leagues')) return Response.json([{ id: league }, { id: 'Standard' }])
    if (offline) throw new Error('offline')
    return Response.json(path.includes('Standard') ? { lines: [] } : exchange)
  })
  const input = currency('Orb of Alchemy')
  expect((await market.inspect(league, input)).status).toBe('quoted')
  expect(await market.inspect('Standard', input)).toMatchObject({
    status: 'missing',
    league: 'Standard',
    stack: 7
  })
  vi.advanceTimersByTime(3600001)
  offline = true
  const result = await market.inspect(league, input)
  expect(result).toMatchObject({ status: 'unavailable', snapshot: 'stale', stack: 7 })
  expect(result.low).toBeUndefined()
  expect(result.retryAt).toBeGreaterThan(Date.now())
})

it('declines stale or mismatched snapshots even when the row name matches', async () => {
  const { market } = provider(exchange)
  const data = await market.explore({ league, type: 'Currency' })
  for (const changed of [
    { ...data, league: 'Standard' },
    { ...data, type: 'Breach' as const },
    { ...data, fetched: Date.now() - 3600001 }
  ]) {
    const price = priceEvidence(league, currency('Orb of Alchemy'), changed)
    expect(price.status).toBe('unavailable')
    expect(price.low).toBeUndefined()
  }
})

it('avoids misleading a player with a rounded exchange rate back into the same orb', async () => {
  const { market } = provider({
    core: { ...core, rates: { divine: 0.02438, chaos: 0.4452 } },
    lines: [{ id: 'divine', name: 'Divine Orb', primaryValue: 41.02 }]
  })
  const result = await market.inspect(league, currency('Divine Orb'))
  expect(result.equivalents?.map((entry) => entry.unit)).toEqual(['chaos'])
})

it('requires a full level match for flux and does not confuse lineage supports with regular supports', async () => {
  const { market, calls } = provider({
    core,
    lines: [
      { name: 'Thaumaturgic Flux (Level 16)', primaryValue: 3 },
      { name: "Oisín's Oath", primaryValue: 22 }
    ]
  })
  const flux = item('Item Class: Stackable Currency\nRarity: Currency\nThaumaturgic Flux', 'Level: 16')
  const support = (name: string) =>
    item('Item Class: Support Gems\nRarity: Gem\n' + name, 'Support\nLevel: 1')
  expect((await market.inspect(league, flux)).low).toBe(3)
  expect((await market.inspect(league, support('Oisín’s Oath'))).low).toBe(22)
  expect((await market.inspect(league, support('Rapid Attacks'))).status).toBe('missing')
  expect(calls).toHaveLength(2)
})

it('rejects contradictory or untradeable clipboard evidence before fetching', async () => {
  const { market, calls } = provider(exchange)
  for (const input of [
    item('Item Class: Uncut Skill Gems\nRarity: Gem\nUncut Spirit Gem', 'Level: 9'),
    item('Item Class: Uncut Skill Gems\nRarity: Gem\nUncut Skill Gem', 'Level: 9\nCorrupted'),
    item('Item Class: Uncut Skill Gems\nRarity: Gem\nUncut Skill Gem (Level 1)', 'Level: 6'),
    ring('Mirrored'),
    ring('', 'Unique (Foil)')
  ]) {
    expect((await market.inspect(league, input)).status).toBe('missing')
  }
  expect(calls).toEqual([])
})

it('rejects duplicate prices for a single variant instead of calling them a variant range', async () => {
  const { market } = provider({ core, lines: [accessory, { ...accessory, primaryValue: 900 }] })
  const result = await market.inspect(league, ring())
  expect(result.status).toBe('missing')
  expect(result.low).toBeUndefined()
})

it('does not imply an active market when no trades were observed', async () => {
  const { market } = provider({ ...exchange, lines: [{ ...exchange.lines[0], volumePrimaryValue: 0 }] })
  const result = await market.inspect(league, currency('Orb of Alchemy'))
  expect(result.status).toBe('missing')
  expect(result.low).toBeUndefined()
})

it('includes the source pair and a valid stack in fast price checks and rejects ambiguous exchange names', async () => {
  const data = { ...exchange, lines: [{ ...exchange.lines[0], maxVolumeRate: 25 }] }
  const { market } = provider(data)
  expect(await market.inspect(league, currency('Orb of Alchemy'))).toMatchObject({ pairRate: 1 / 25 })
  expect(await market.quote(league, 'Currency', 'Orb of Alchemy', 7)).toMatchObject({
    status: 'quoted',
    stack: 7,
    totalLow: 1.75,
    totalHigh: 1.75,
    volume: 622,
    pair: 'divine',
    pairRate: 1 / 25
  })
  expect((await market.quote(league, 'Currency', 'Orb of Alchemy', 1.5)).stack).toBeUndefined()
  expect((await market.quote(league, 'Currency', 'Orb of Alchemy!')).status).toBe('missing')
  for (const lines of [
    [{ ...exchange.lines[0], volumePrimaryValue: 0 }],
    [exchange.lines[0], { ...exchange.lines[0], primaryValue: 99 }]
  ]) {
    expect(
      (await provider({ ...exchange, lines }).market.quote(league, 'Currency', 'Orb of Alchemy')).status
    ).toBe('missing')
  }
})

it('keeps precise variant lines, rejects contradictory ones and never mixes corrupted or different bases in title-only checks', async () => {
  const lines = [
    { ...accessory, variant: 'Cold' },
    { ...accessory, variant: 'Fire', primaryValue: 9 }
  ]
  const { market } = provider({ core, lines })
  expect((await market.inspect(league, ring('Variant: Fire'))).low).toBe(9)
  expect((await market.inspect(league, ring('Variant: Fire\nVariant: Cold'))).status).toBe('missing')
  for (const other of [
    { ...accessory, corrupted: true },
    { ...accessory, baseType: 'Sapphire Ring' }
  ]) {
    const mixed = provider({ core, lines: [...lines, other] }).market
    expect((await mixed.quote(league, 'UniqueAccessories', accessory.name)).status).toBe('missing')
  }
})

it('never assigns an ordinary listing to a foil identified by a separate clipboard flag', async () => {
  const { market, calls } = provider({ core, lines: [accessory] })
  for (const special of [ring('Foil Unique'), ring('  Foil Unique  '), ring('', 'Relic')]) {
    expect((await market.inspect(league, special)).status).toBe('missing')
  }
  expect(calls).toHaveLength(0)
  expect((await market.inspect(league, ring('Foil Unique is part of this line'))).low).toBe(5)
})

it('uses exactly the declared variant even when indented and rejects a second or broken label', async () => {
  const { market } = provider({ core, lines: [
    { ...accessory, variant: 'Fire', primaryValue: 9 },
    { ...accessory, variant: 'Cold' }
  ] })
  expect(await market.inspect(league, ring('  Variant: Fire'))).toMatchObject({ low: 9, high: 9 })
  for (const line of ['Variant: Cold\n  Variant: Fire', '  Variant: ', 'Variant: ' + 'X'.repeat(101)]) {
    expect((await market.inspect(league, ring(line))).status).toBe('missing')
  }
})

it('rejects alternate exchange editions and contradictory level information instead of quoting the regular item', async () => {
  const { market, calls } = provider(exchange)
  for (const suffix of ['Variant: Alternate', 'Corrupted', 'Foil Unique']) {
    const input = item('Item Class: Stackable Currency\nRarity: Currency\nOrb of Alchemy', 'Stack Size: 2/20\n' + suffix)
    expect((await market.inspect(league, input)).status).toBe('missing')
  }
  const badLevel = item('Item Class: Stackable Currency\nRarity: Currency\nThaumaturgic Flux', 'Level: 9\n  Level: 20')
  expect(priceTarget(badLevel)).toBeUndefined()
  expect(calls).toHaveLength(0)
})

it('takes levels only from the copied name or a gem property, never a requirement, note or a similar item', async () => {
  const { market, calls } = provider({ core, lines: [{ name: 'Uncut Skill Gem (Level 9)', primaryValue: 5 }] })
  const gem = (body: string, name = 'Uncut Skill Gem') =>
    item('Item Class: Uncut Skill Gems\nRarity: Gem\n' + name, body)
  for (const input of [
    gem('Requirements:\nLevel: 9'),
    gem('Note: Crafted (Level 9)'),
    gem('Level: 9', 'Uncut Skill Gem Fragment'),
    gem('Level: 9\nLevel: unknown'),
    item('Item Class: Stackable Currency\nRarity: Currency\nThaumaturgic Flux Shard', 'Level: 9')
  ]) expect(priceTarget(input)).toBeUndefined()
  expect(calls).toHaveLength(0)
  expect((await market.inspect(league, gem('Level: 9\n--------\nRequirements:\nLevel: 16'))).low).toBe(5)
  expect((await market.inspect(league, gem('Requirements:\nLevel: 16', 'Uncut Skill Gem (Level 9)'))).low).toBe(5)
})
