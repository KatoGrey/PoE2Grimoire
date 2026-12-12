import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { BubblePayload, ParsedEquipment, PriceInfo } from '@shared/poe2-types'
import type { EconomyResponse } from '@shared/economy'
import { appraiseListings, rateTable } from '@shared/appraisal'
import { askAnalysis, comparisonKey, comparisonPlan, readComparison } from '@shared/comparables'
import { parseListingBlocks } from '@r/lib/listingPaste'

const now = Date.now()
const league = 'New League'
const snapshot: EconomyResponse = {
  type: 'Currency',
  status: 'cached',
  fetched: now - 2000,
  league,
  rows: [],
  leagues: [league],
  unit: 'exalted',
  rates: { divine: 0.025, chaos: 0.5 }
}
const boots: ParsedEquipment = {
  kind: 'equipment',
  name: 'Storm Trail',
  baseType: 'Iron Greaves',
  rarity: 'rare',
  itemClass: 'Boots',
  slotCandidates: ['Boots'],
  ilvl: 83,
  sockets: 1,
  corrupted: false,
  raw: 'sensitive payload',
  requirements: {},
  implicits: [],
  explicits: ['+100 to maximum Life', '30% increased Movement Speed', '+40% to Fire Resistance'],
  runes: [],
  fractured: [],
  desecrated: [],
  enchants: []
}
const ask = (amount: number, unit = 'exalted', quantity = 1) => ({ amount, unit, quantity })
function check(
  id: string,
  asking?: PriceInfo['asking'],
  patch: Partial<ParsedEquipment> = {},
  inLeague = league
): BubblePayload {
  return {
    id,
    at: now - 1500,
    source: 'ctrl-c',
    side: 'left',
    kind: 'inlay',
    hint: { name: id, caption: 'Item' },
    price: { status: 'missing', league: inLeague, asking },
    copied: { ...boots, name: id, ...patch }
  }
}
const target = check(boots.name, ask(10000))
const compare = (history: BubblePayload[], options: Parameters<typeof appraiseListings>[2] = {}) =>
  appraiseListings(target, history, { now, league, snapshot, ...options })

describe('Copied listing appraisal', () => {
  it('compares roll values, deduplicates reprices and converts only reliable same-league prices', () => {
    const rows = [
      check('River', ask(10), {
        explicits: ['+106 to maximum Life', '30% increased Movement Speed', '+38% to Fire Resistance']
      }),
      check('Snow', ask(6, 'chaos')),
      check('Ash', ask(0.35, 'div')),
      check('Ash', ask(999)),
      target,
      check('Unpriced'),
      check('Free', ask(0)),
      check('Lot', ask(20, 'ex', 0)),
      check('Wrong', ask(2), {}, 'Other'),
      check('Old', ask(1)),
      check('Future', ask(1)),
      check('Missing currency', ask(1, 'unknown'))
    ]
    rows[9].at = now - 3600000
    rows[10].at = now + 3000
    const report = compare(rows)
    expect(report.summary).toMatchObject({ unit: 'exalted', median: 12, low: 10, count: 3 })
    expect(report.summary?.high).toBeCloseTo(14)
    expect(report.confidence).toBe('Limited')
    expect(report.matches[0].rolls).toContainEqual(
      expect.objectContaining({ term: 'maximum Life', target: 100, value: 106 })
    )
    expect(report.excluded.map((r) => r.reason)).toEqual(
      expect.arrayContaining([
        'Duplicate',
        'No asking price',
        'Invalid asking price',
        'Different league',
        'Expired',
        'Missing rate'
      ])
    )
    expect(JSON.stringify(report)).not.toContain('sensitive payload')
  })
  it('separates mismatched or unsafe items and never substitutes a quote or the target’s asking price', () => {
    const rows = [
      check('Bad base', ask(10), { baseType: 'Other' }),
      check('Wrong class', ask(10), { itemClass: 'Gloves' }),
      check('Wrong rarity', ask(10), { rarity: 'magic' }),
      check('Corrupt', ask(10), { corrupted: true }),
      check('Unknown', ask(10), { unidentified: true }),
      check('Copy', ask(10), { mirrored: true }),
      check('Other roll', ask(10), { explicits: ['+80 to maximum Life', ...boots.explicits.slice(1)] }),
      check('Percent', ask(10), { explicits: ['+100% to maximum Life', ...boots.explicits.slice(1)] }),
      check('Other source', ask(10), {
        explicits: boots.explicits.slice(1),
        fractured: [boots.explicits[0]]
      }),
      check('Price guide')
    ]
    rows.at(-1)!.price = { status: 'quoted', league, low: 123, unit: 'exalted' }
    const report = compare([target, ...rows])
    expect(report.matches).toHaveLength(0)
    expect(report.summary).toBeNull()
    expect(report.excluded.find((r) => r.name === 'Other roll')?.reason).toContain('maximum Life')
    expect(
      appraiseListings(check('Unknown', undefined, { unidentified: true }), rows, { league, now }).blocked
    ).toBeTruthy()
  })
  it('recalculates after range edits and never gives a verdict with too little evidence', () => {
    const rows = [
      check('Bad', ask(1), { explicits: ['+84 to maximum Life', ...boots.explicits.slice(1)] }),
      check('Good', ask(2))
    ]
    const plan = comparisonPlan(target)
    expect(compare(rows).matches).toHaveLength(1)
    const life = plan.filters.find((f) => f.term === 'maximum Life')!
    life.min = '82'
    const edited = compare(rows, { plan })
    expect(edited.matches).toHaveLength(2)
    expect(edited.summary).toBeNull()
    expect(edited.confidence).toBe('Insufficient')
    life.min = '120'
    expect(compare(rows, { plan }).blocked).toContain('range')
    plan.filters.forEach((f) => (f.selected = f === life))
    life.min = ''
    expect(compare(rows, { plan }).blocked).toContain('two')
  })
  it('flags both extreme prices and lets the player review or omit observations', () => {
    const rows = [0.5, 10, 10, 11, 12, 13, 999].map((n, i) => check('Boot ' + i, ask(n)))
    const report = compare(rows)
    expect(report.summary).toMatchObject({ low: 10, high: 13, median: 11, count: 5 })
    expect(report.confidence).toBe('Moderate')
    expect(report.excluded.filter((r) => r.reason === 'Price outlier')).toHaveLength(2)
    expect(compare(rows, { includeOutliers: true }).summary?.count).toBe(7)
    expect(compare(rows, { omit: ['Boot 1'] }).matches).toHaveLength(4)
    expect(compare(rows.slice(0, 4)).summary?.count).toBe(4)
  })
  it('uses comparable stats and does not relax a skill breakpoint or treat decorative properties as evidence', () => {
    const plan = comparisonPlan(
      check('Caster', undefined, {
        explicits: [
          '+6 to Dexterity',
          '+12 to Accuracy Rating',
          '+22 to Strength',
          '+3 to Level of all Spell Skills',
          '30% increased Movement Speed',
          '+100 to maximum Life'
        ]
      })
    )
    expect(plan.filters.filter((f) => f.selected).map((f) => f.term)).toEqual(
      expect.arrayContaining(['Level of all Spell Skills', 'increased Movement Speed', 'maximum Life'])
    )
    expect(plan.filters.find((f) => f.term.includes('Level of'))).toMatchObject({ min: '3', max: '3' })
    const weak = check('Too sparse', undefined, { explicits: [], quality: 20 })
    const weakPlan = comparisonPlan(weak)
    weakPlan.filters.forEach((f) => (f.selected = true))
    expect(appraiseListings(weak, [], { plan: weakPlan, league, now }).blocked).toContain('two')
  })
  it('requires exact compound lines and honors one-sided numeric limits', () => {
    const pair = 'Adds 14 to 31 Cold Damage to Attacks'
    const withPair = check('New', undefined, { explicits: [...boots.explicits, pair] })
    const plan = comparisonPlan(withPair)
    plan.filters.find((f) => f.text === pair)!.selected = true
    plan.filters.find((f) => f.term === 'maximum Life')!.max = ''
    const higher = ['+141 to maximum Life', ...boots.explicits.slice(1)]
    const report = appraiseListings(
      withPair,
      [
        check('A', ask(1), { explicits: [...higher, pair] }),
        check('B', ask(2), { explicits: [...higher, 'Adds 7 to 31 Cold Damage to Attacks'] })
      ],
      { plan, league, now }
    )
    expect(report.matches.map((r) => r.name)).toEqual(['A'])
  })
  it('works offline in one denomination and will never use foreign, invalid or expired conversion rates', () => {
    const rows = [check('A', ask(12)), check('B', ask(0.5, 'divine')), check('C', ask(11))]
    for (const edit of [
      { league: 'Other' },
      { type: 'Fragments' as const },
      { status: 'stale' as const },
      { fetched: now - 3600000 },
      { fetched: now + 10 },
      { fetched: undefined },
      { rates: { divine: 0 } }
    ]) {
      const stale = { ...snapshot, ...edit }
      expect(rateTable(stale, league, now).divine).toBeUndefined()
      expect(compare(rows, { snapshot: stale }).summary).toBeNull()
    }
    expect(
      compare([check('A', ask(2, 'divine')), check('B', ask(4, 'divine')), check('C', ask(3, 'divine'))], {
        snapshot: undefined
      }).summary
    ).toMatchObject({ median: 3, unit: 'divine' })
  })
  it('rejects thousands separators and invalid saved estimates instead of interpreting them as extra listings', () => {
    expect(askAnalysis('1,500 ex', 'exalted', {}).summary).toBeNull()
    const saved = {
      asks: '2 ex',
      unit: 'exalted',
      url: '',
      note: '',
      at: now - 1000,
      summary: { unit: 'exalted', count: 1, low: 8, q1: 8, q3: 8, median: 8, high: 8 }
    }
    expect(readComparison(JSON.stringify(saved), league)).toBeNull()
  })
})

const listing = (name: string, note: string) =>
  [
    'Item Class: Boots',
    'Rarity: Rare',
    name,
    'Iron Greaves',
    '--------',
    'Item Level: 83',
    '--------',
    '+99 to maximum Life',
    '30% increased Movement Speed',
    '+39% to Fire Resistance',
    '--------',
    note
  ].join('\n')
describe('Manual listing paste', () => {
  it('requires matching explicit variants from copied and pasted listings and isolates saved comparisons', () => {
    const cold = check('Cold Target', undefined, { raw: 'Variant: Cold' })
    const fire = check('Cold Target', undefined, { raw: 'Variant: Fire' })
    const history = [
      check('Copied fire', ask(99), { raw: 'Variant: Fire' }),
      check('Copied cold', ask(10), { raw: 'Variant: Cold' }),
      check('Unmarked', ask(999))
    ]
    const blocks = [
      listing('Pasted fire', 'Variant: Fire\nNote: ~price 90 ex'),
      listing('Pasted cold', 'Variant: COLD\nNote: ~price 12 ex'),
      listing('Pasted unmarked', 'Note: ~price 30 ex')
    ]
    const { listings, errors } = parseListingBlocks(blocks.join('\n\n'), league, now)
    expect(errors).toEqual([])
    expect(listings.every((l) => l.item.raw === '')).toBe(true)
    expect(JSON.stringify(listings)).not.toContain('Variant:')
    const result = appraiseListings(cold, history, { now, pasted: listings })
    expect(result.matches.map((r) => r.name).sort()).toEqual(['Copied cold', 'Pasted cold'])
    expect(result.summary).toBeNull()
    expect(result.excluded).toHaveLength(4)
    expect(result.excluded.every((r) => r.reason?.includes('variant'))).toBe(true)
    expect(compare(history, { pasted: listings }).matches.map((r) => r.name).sort()).toEqual([
      'Pasted unmarked',
      'Unmarked'
    ])
    expect(comparisonKey(cold, league)).not.toBe(comparisonKey(fire, league))
    const same = check('Cold Target', undefined, {
      raw: 'Rarity: Rare\r\nVariant: COLD\r\n',
      explicits: [...boots.explicits, 'Variant: COLD']
    })
    expect(comparisonKey(cold, league)).toBe(comparisonKey(same, league))
    expect(comparisonPlan(cold).traits).toContain('Variant · Cold')
  })
  it('rejects ambiguous or blank variant declarations instead of trusting a fallback', () => {
    for (const raw of ['Variant:', 'Variant: Cold\nVariant: Fire']) {
      const invalid = check('Conflict', ask(60), { raw })
      expect(appraiseListings(invalid, [target], { now }).blocked).toContain('variant')
      expect(compare([invalid]).matches).toHaveLength(0)
      expect(comparisonKey(invalid, league)).not.toBe(comparisonKey({ ...invalid, id: 'other' }, league))
      const block = listing('Pasted', raw + '\nNote: ~price 3 ex')
      expect(parseListingBlocks(block, league, now).listings).toHaveLength(0)
    }
  })
  it('parses multiple explicit price notes and strips raw text before keeping local samples', () => {
    const input = [
      listing('Fate Trail', 'Note: ~price 12 exalted'),
      listing('Moon Trail', 'Note: ~b/o 1/2 divine')
    ].join('\n\n')
    const { listings, errors } = parseListingBlocks(input, league, now)
    expect(errors).toEqual([])
    expect(listings).toHaveLength(2)
    expect(JSON.stringify(listings)).not.toContain('Note:')
    const report = compare([check('Wave', ask(10))], { pasted: listings })
    expect(report.summary).toMatchObject({ count: 3, low: 10, high: 20, median: 12 })
  })
  it('never derives an asking price from an item stat or ambiguous note', () => {
    for (const input of [
      'wrong',
      listing('Bad', ''),
      listing('Bad', 'Note: ~price 0 ex'),
      listing('Bad', 'Note: ~price 1 ex\nNote: ~b/o 2 div'),
      listing('Bad', 'League: Other\nNote: ~price 2 exalted')
    ]) {
      const result = parseListingBlocks(input, league, now)
      expect(result.errors.length).toBeGreaterThan(0)
      expect(result.listings).toHaveLength(0)
    }
    expect(
      parseListingBlocks(listing('Valid', 'Price: 3 Divine Orbs'), league, now).listings[0]?.asking
    ).toEqual(ask(3, 'divine'))
  })
  it('surfaces the copied evidence on both compact and expanded displays without inventing offers', async () => {
    const { RecentOffers, Comparables } = await import('@r/components/Comparables')
    const props = {
      check: target,
      league,
      history: [check('Fate', ask(12)), check('Hope', ask(14)), check('Sea', ask(13))],
      snapshot
    }
    const compact = renderToStaticMarkup(createElement(RecentOffers, props))
    expect(compact).toContain('13 ex')
    expect(compact.toLowerCase()).toContain('ask')
    const full = renderToStaticMarkup(createElement(Comparables, { ...props, expanded: true }))
    expect(full).toContain('13 ex')
    expect(full).toContain('Movement Speed')
    expect(full).not.toContain('sensitive payload')
  })
})

it('uses the exchange index for rates and excludes inactive or contradictory currency rows', () => {
  const row = { name: 'Divine Orb', id: 'divine', price: 41, samples: [], volume: 8, listings: 5 }
  const rates = (rows: EconomyResponse['rows']) => rateTable({ ...snapshot, rows }, league, now)
  expect(rates([row]).divine).toBe(0.025)
  expect(rates([{ ...row, volume: 0 }]).divine).toBeUndefined()
  expect(rates([{ ...row, listings: 0 }]).divine).toBeUndefined()
  expect(rates([row, { ...row, price: 39 }]).divine).toBeUndefined()
  expect(rates([{ ...row, id: 'regal', name: 'Regal Orb', volume: 0 }]).regal).toBeUndefined()
})

it('includes single reliable same-league currency rows when an exchange rate is missing', () => {
  const row = { name: 'Regal Orb', id: 'regal', price: 0.5, samples: [] }
  expect(rateTable({ ...snapshot, rows: [row] }, league, now).regal).toBe(2)
  expect(rateTable({ ...snapshot, rows: [row, { ...row, price: 0.25 }] }, league, now).regal).toBeUndefined()
})

it('compares the current asking price with the independent median only at a usable exchange rate', () => {
  const rows = [check('A', ask(10)), check('B', ask(12)), check('C', ask(8))]
  const listed = check('Self', ask(0.3, 'div'))
  expect(appraiseListings(listed, rows, { now, snapshot }).askDifference).toBeCloseTo(20)
  expect(appraiseListings(listed, rows, { now }).askDifference).toBeUndefined()
  expect(compare(rows.slice(0, 2)).askDifference).toBeUndefined()
})

it('does not mix foil uniques with ordinary ones, including after a manual paste', () => {
  const foil = { rarity: 'unique' as const, raw: 'Rarity: Unique (Foil)\n' }
  const special = check('Collector', ask(99), foil)
  expect(appraiseListings(special, [], { now }).blocked).toContain('Foil')
  const normal = check('Collector', ask(8), { rarity: 'unique' })
  special.id = 'foil'
  expect(appraiseListings(normal, [special], { now }).matches).toHaveLength(0)
  const example = listing('Collector', 'Note: ~price 5 ex').replace('Rarity: Rare', 'Rarity: Relic')
  expect(parseListingBlocks(example, league, now).listings).toHaveLength(0)
})

it('requires independent meaningful roll ranges for the strongest guidance', () => {
  const plan = comparisonPlan(target)
  for (const f of plan.filters) f.selected = f.term !== 'Fire Resistance'
  const rows = [9, 9, 10, 11, 11].map((n, i) => check('Name ' + i, ask(n)))
  expect(compare(rows, { plan }).confidence).toBe('Limited')
  const life = plan.filters.find((f) => f.term === 'maximum Life')!
  life.min = '110'
  life.max = '130'
  expect(compare(rows, { plan }).blocked).toContain('your roll')
})

it('a malformed future duplicate cannot displace a real listing', () => {
  const future = check('Path', ask(999))
  future.at = now + 1000
  const valid = check('Path', ask(11))
  valid.id = 'valid'
  expect(compare([future, valid]).matches.map((r) => r.id)).toEqual(['valid'])
})

it('never borrows recent copied prices without knowing the original check’s league', () => {
  const missing = { ...target, price: undefined }
  const rows = [check('A', ask(1)), check('B', ask(2)), check('C', ask(3))]
  expect(appraiseListings(missing, rows, { now, league }).summary).toBeNull()
})

it('chooses the denomination with the largest usable sample even when an unconvertible currency is frequent', () => {
  const rows = [
    check('Ex1', ask(10)),
    check('Ex2', ask(11)),
    check('Div1', ask(0.25, 'div')),
    check('Div2', ask(0.3, 'div')),
    ...[2, 3, 4].map((n) => check('Gold' + n, ask(n, 'unknown')))
  ]
  expect(compare(rows).summary).toMatchObject({ count: 4, unit: 'exalted' })
})
it('does not manufacture a saved conversion from a stale or missing rate table', () => {
  const sample = {
    asks: '1 divine',
    unit: 'exalted',
    note: 'Remember',
    url: '',
    at: now,
    summary: { count: 1, unit: 'exalted', low: 40, high: 40, q1: 40, q3: 40, median: 40 }
  }
  expect(readComparison(JSON.stringify(sample), league)?.summary).toBeNull()
  const dated = { ...sample, basis: { at: now - 1000, league, rates: { exalted: 1, divine: 0.025 } } }
  expect(readComparison(JSON.stringify(dated), league)?.summary).toEqual(sample.summary)
  for (const basis of [
    { ...dated.basis, league: 'Other' },
    { ...dated.basis, at: now - 3600000 },
    { ...dated.basis, rates: { exalted: 1, divine: 0 } }
  ]) {
    const restored = readComparison(JSON.stringify({ ...sample, basis }), league)
    expect(restored?.summary).toBeNull()
    expect(restored?.note).toBe('Remember')
  }
})
