import { describe, expect, it } from 'vitest'
import type { BubblePayload, Poe2GearItem } from '@shared/poe2-types'
import {
  checkDetails,
  filterChecks,
  bestGoalMatch,
  gearPlan,
  listingSummary,
  loadTargets,
  officialSearch,
  quoteRange,
  statSearch,
  tradePage
} from '@shared/trade'

const ring: Poe2GearItem = {
  slot: 'Ring',
  slotLabel: 'Ring 1',
  name: 'Gale Hold',
  baseType: 'Ruby Ring',
  rarity: 'rare',
  implicits: [],
  explicits: ['+8 to Strength'],
  enchants: [],
  sockets: 0,
  runes: [],
  priority: {
    required: [{ id: 'life', label: 'Maximum Life', required: true, rank: 1, min: 85 }],
    optional: [{ id: 'dex', label: 'Dexterity', required: false, rank: 1 }]
  }
}

const gear: BubblePayload = {
  id: '1',
  at: 100,
  source: 'ctrl-c',
  side: 'left',
  kind: 'equipment',
  verdict: {
    verdict: 'upgrade',
    slotLabel: 'Ring 1',
    slot: 'Ring',
    score: 84,
    canEquip: true,
    headline: 'Upgrade',
    matchedRequired: ring.priority.required,
    missingRequired: [],
    matchedOptional: [],
    warnings: [],
    reasons: ['Fits build'],
    item: {
      kind: 'equipment',
      name: 'Gale Hold',
      raw: 'private text',
      baseType: 'Ruby Ring',
      rarity: 'rare',
      itemClass: 'Rings',
      slotCandidates: ['Ring', 'Ring2'],
      sockets: 0,
      runes: [],
      enchants: [],
      requirements: {},
      implicits: [],
      explicits: ['+92 to Maximum Life'],
      fractured: ['+10% to Cold Resistance'],
      desecrated: [],
      corrupted: false
    }
  }
}
const orb: BubblePayload = {
  id: '2',
  at: 101,
  source: 'ctrl-c',
  side: 'left',
  kind: 'inlay',
  hint: { name: 'Orb of Chance', caption: 'Currency' },
  price: { league: 'Standard', status: 'quoted', low: 0.25, high: 0.5, unit: 'ex', stack: 12 }
}

describe('Trade journal', () => {
  it('shows unscored gear as Compare without removing real sidegrades or legacy gear from filters', () => {
    if (gear.kind !== 'equipment') throw new Error('fixture')
    const legacy = { ...gear, verdict: { ...gear.verdict, verdict: 'sidegrade' as const } }
    const unscored = {
      ...legacy,
      verdict: {
        ...legacy.verdict,
        headline: 'Compare Ring 1 with My Gear',
        comparison: { scored: false, rows: [], priorities: [] }
      }
    }
    expect(checkDetails(unscored).badge).toBe('Compare')
    expect(filterChecks([legacy, unscored], '', 'sidegrade')).toEqual([legacy])
    expect(filterChecks([unscored], '', 'equipment')).toEqual([unscored])
    expect(filterChecks([unscored], 'sidegrade', 'all')).toEqual([])
  })
  it('finds all search words across base, mods and verdict without exposing raw clipboard text', () => {
    expect(filterChecks([orb, gear], ' RUBY   cold UPGRADE ', 'all')).toEqual([gear])
    expect(filterChecks([orb, gear], 'cold', 'inlay')).toEqual([])
    expect(filterChecks([gear], 'private', 'all')).toEqual([])
    expect(filterChecks([gear, orb], '', 'quoted')).toEqual([orb])
    expect(filterChecks([orb, gear], '', 'upgrade')).toEqual([gear])
  })
  it('keeps random rare names for display and uses the base for comparison', () => {
    expect(checkDetails(gear)).toMatchObject({ name: 'Gale Hold', term: 'Ruby Ring' })
    expect(checkDetails(orb).term).toBe('Orb of Chance')
  })
  it('includes gem recommendations and waystone risks in the search', () => {
    const gem: BubblePayload = {
      id: '3',
      at: 102,
      source: 'ctrl-c',
      side: 'left',
      kind: 'gem',
      entry: { name: 'Uncut Skill Gem', kind: 'uncut_gem', level: 6, uncutKind: 'skill', raw: '' },
      advice: {
        kind: 'uncut_gem',
        inBuild: true,
        headline: 'Engrave',
        warnings: [],
        uncutRecommendations: [
          {
            gemId: 'arc',
            name: 'Arc',
            kind: 'active',
            attribute: 'int',
            priority: 'primary',
            checked: false,
            reason: 'Main skill'
          }
        ]
      }
    }
    const map: BubblePayload = {
      id: '4',
      at: 103,
      source: 'ctrl-c',
      side: 'left',
      kind: 'waystone',
      verdict: {
        risk: 'avoid',
        headline: 'Danger',
        safeCount: 0,
        flaggedMods: [{ mod: 'Less recovery', reason: 'Sustain', source: 'build', severity: 'avoid' }],
        waystone: {
          kind: 'waystone',
          raw: '',
          baseType: 'Waystone (Tier 7)',
          name: 'Fallen',
          rarity: 'rare',
          tier: 7,
          corrupted: false,
          mods: ['Less recovery']
        }
      }
    }
    expect(filterChecks([gem, map], 'arc', 'gem')).toEqual([gem])
    expect(filterChecks([gem, map], 'avoid recovery', 'waystone')).toEqual([map])
  })
  it('calculates both ends of a stack estimate and never prices a missing result', () => {
    expect(quoteRange(orb.price)).toEqual({
      low: 0.25,
      high: 0.5,
      count: 12,
      totalLow: 3,
      totalHigh: 6,
      unit: 'ex'
    })
    expect(quoteRange({ ...orb.price!, status: 'missing' })).toBeNull()
    expect(quoteRange({ ...orb.price!, high: undefined })?.totalHigh).toBe(3)
  })
})

describe('Planning an upgrade', () => {
  it('separates required minimums from optional rolls and selects unique names', () => {
    expect(gearPlan(ring)).toMatchObject({
      term: 'Ruby Ring',
      required: ['Maximum Life ≥ 85'],
      optional: ['Dexterity']
    })
    expect(gearPlan({ ...ring, rarity: 'unique', name: 'Thief’s Torment' })?.term).toBe('Thief’s Torment')
  })
  it('copies stat names without item-specific rolls or guide minimums', () => {
    expect(statSearch('+92 to Maximum Life')).toBe('Maximum Life')
    expect(statSearch('+#% to Fire Resistance')).toBe('Fire Resistance')
    expect(statSearch('Adds 2 to 35 Lightning Damage to Attacks')).toBe('Lightning Damage to Attacks')
    expect(statSearch('Movement Speed ≥ 30')).toBe('Movement Speed')
    expect(statSearch('Recover 3 Life per second')).toBe('Recover 3 Life per second')
  })
  it('does not confuse a stat minimum with part of an unrelated number', () => {
    const plan = gearPlan({
      ...ring,
      priority: {
        optional: [],
        required: [{ id: 'stat', label: 'Spirit per 15 Intelligence', rank: 1, min: 5, required: true }]
      }
    })
    expect(plan?.required).toEqual(['Spirit per 15 Intelligence ≥ 5'])
  })
  it('skips placeholder gear but keeps slots with only guide priorities', () => {
    const empty = { ...ring, name: '', baseType: '', explicits: [] }
    expect(gearPlan(empty)?.term).toBe('Ring')
    expect(gearPlan({ ...empty, priority: { required: [], optional: [] } })).toBeNull()
  })
  it('builds a public league page and accepts a bookmarked search without query data', () => {
    expect(tradePage('New League')).toBe('https://www.pathofexile.com/trade2/search/poe2/New%20League')
    expect(tradePage('..')).toBe('')
    expect(officialSearch('https://www.pathofexile.com/trade2/search/poe2/A/' + 'X'.repeat(81))).toBeNull()
    expect(
      officialSearch('https://www.pathofexile.com/trade2/search/poe2/New%20League/aBC123')
    ).toMatchObject({
      league: 'New League',
      url: 'https://www.pathofexile.com/trade2/search/poe2/New%20League/aBC123'
    })
    for (const url of [
      'https://www.pathofexile.com.example.org/trade2/search/poe2/A/x',
      'https://www.pathofexile.com/trade/search/poe2/A/x',
      'https://www.pathofexile.com/trade2/search/poe2/A/x?foo=bar',
      'https://www.pathofexile.com/trade2/search/poe2/..%2f../x',
      'https://www.pathofexile.com/trade2/search/poe2/%/x',
      'file:///trade2/search/poe2/A/x'
    ])
      expect(officialSearch(url)).toBeNull()
  })
  it('recovers valid saved plans without accepting bad links, duplicate IDs or unrelated data', () => {
    const valid = { id: 'one', term: 'Ruby Ring', notes: 'Life', league: 'Standard', url: '' }
    expect(
      loadTargets(
        JSON.stringify([null, { ...valid, raw: 'ignore' }, valid, { ...valid, id: 'two', url: 'bad' }])
      )
    ).toEqual([valid])
    expect(loadTargets('broken')).toEqual([])
  })
  it('compares per-item asking prices using a median and a quantity, rejecting mixed input', () => {
    expect(listingSummary('1000, 1.5, 2, 3', '8')).toEqual({
      count: 4,
      min: 1.5,
      median: 2.5,
      max: 1000,
      total: 20
    })
    expect(listingSummary('5 1 3', '1')?.median).toBe(3)
    for (const [prices, qty] of [
      ['', '1'],
      ['2 3ex', '1'],
      ['1 0', '1'],
      ['1', '1.5'],
      ['1', '-5']
    ])
      expect(listingSummary(prices, qty)).toBeNull()
  })
})

it('renders league-specific stack estimates alongside build verdicts without leaking raw text', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { poe2 } = await import('@r/lib/bridge')
  const { Trade } = await import('@r/views/Trade')
  const state = { ...(await poe2.invoke('state:get')), recentChecks: [orb, gear] }
  const markup = renderToStaticMarkup(createElement(Trade, { state }))
  expect(markup).toContain('3 – 6 ex')
  expect(markup).toContain('Standard')
  expect(markup).toContain('Gale Hold')
  expect(markup).toContain('Ruby Ring')
  expect(markup).not.toContain('private text')
})

it('counts only positive displayable amounts in the journal price filter', () => {
  const ask = (amount: number, quantity: number) => ({
    ...orb,
    price: { league: 'Standard', status: 'missing' as const, asking: { unit: 'exalted', amount, quantity } }
  })
  const empty = {
    ...orb,
    price: { league: 'Standard', status: 'missing' as const, exchange: { hour: 12, rows: [] } }
  }
  const valid = ask(1, 2)
  expect(filterChecks([ask(0, 1), ask(10, 0), ask(-1, 1), empty, valid], '', 'quoted')).toEqual([valid])
  expect(quoteRange({ ...orb.price!, low: Number.MAX_VALUE, high: undefined })).toBeNull()
  expect(listingSummary('1,500', '1')).toBeNull()
  expect(listingSummary('1,5', '1')).toBeNull()
})

it('makes copied equipment searchable as gear even with verdicts disabled', () => {
  if (gear.kind !== 'equipment') throw new Error('fixture')
  const raw = { ...orb, copied: gear.verdict.item }
  expect(filterChecks([raw], 'cold ring', 'equipment')).toEqual([raw])
  expect(checkDetails(raw).mods).toContain('+10% to Cold Resistance')
})

it('retains canonical league-specific links and discards structurally invalid targets', () => {
  const draft = {
    id: 'a',
    term: 'Ring',
    notes: '',
    league: 'One',
    url: 'https://pathofexile.com/trade2/search/poe2/One/abc/'
  }
  expect(
    loadTargets(
      JSON.stringify([
        draft,
        { ...draft, id: 'b', league: 'Two' },
        { ...draft, id: 'c', url: '', league: '../Bad' }
      ])
    )
  ).toEqual([{ ...draft, url: 'https://www.pathofexile.com/trade2/search/poe2/One/abc' }])
})

it('finds a complete goal hit on the other ring without combining two incomplete slots', () => {
  if (gear.kind !== 'equipment') throw Error('Expected gear')
  const { item, ...verdict } = gear.verdict
  const life = { label: 'Maximum life', min: 70, value: 82, met: true }
  const cold = { label: 'Cold resistance', min: 20, value: 15, met: false }
  const first = { scored: false, rows: [], priorities: [], goals: [life, cold] }
  const second = { ...first, goals: [{ ...cold, min: 10, met: true }] }
  const buildCheck = (copy: typeof second): BubblePayload => ({
    ...gear, kind: 'equipment', verdict: {
      ...verdict, item, ...{ comparison: first, alternatives: [{ ...verdict, slot: 'Ring2', comparison: copy }] }
    }
  })
  const other = buildCheck(second)
  const partial = buildCheck({ ...second, goals: [...second.goals, { ...life, value: 62, met: false }] })
  expect(bestGoalMatch(other)).toEqual({ slot: 'Ring2', hits: 1, total: 1 })
  expect(filterChecks([gear, other, partial], '', 'allGoals')).toEqual([other])
  expect(filterChecks([gear, other, partial], 'ruby', 'anyGoal')).toEqual([other, partial])
  expect(filterChecks([gear, other, partial], 'diamond', 'anyGoal')).toEqual([])
})
