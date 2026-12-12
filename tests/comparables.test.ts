import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import type { BubblePayload, ParsedEquipment } from '@shared/poe2-types'
import {
  askAnalysis,
  nearbyAsks,
  copiedAsk,
  comparisonKey,
  comparisonPlan,
  filterNotes,
  readComparison
} from '@shared/comparables'

it('shows deduplicated same-league asks for similar rolls, excluding other bases, leagues and outliers', () => {
  const item = { ...checked(boots), price: { league: 'Test', status: 'missing' as const } }
  const listed = (name: string, patch: Partial<ParsedEquipment> = {}, league = 'Test') => ({
    ...checked({ ...boots, name, ...patch }),
    id: name,
    price: { league, status: 'missing' as const, asking: { unit: 'exalted', amount: 10, quantity: 1 } }
  })
  const similar = listed('Path', { explicits: ['+99 to maximum Life', '30% increased Movement Speed'] })
  const candidates = [
    similar,
    similar,
    listed('Tier', { explicits: ['+30 to maximum Life', '30% increased Movement Speed'] }),
    listed('Base', { baseType: 'Other' }),
    listed('B', {}, 'League2'),
    listed('C', { corrupted: false })
  ]
  expect(nearbyAsks(item, candidates)).toEqual([{ id: 'Path', name: 'Path', amount: 10, unit: 'exalted' }])
})
const boots: ParsedEquipment = {
  kind: 'equipment',
  raw: 'private clipboard',
  name: 'Storm Path',
  itemClass: 'Boots',
  baseType: 'Iron Greaves',
  slotCandidates: ['Boots'],
  rarity: 'rare',
  requirements: {},
  ilvl: 82,
  sockets: 1,
  corrupted: true,
  implicits: ['+12 to Strength'],
  explicits: ['+100 to maximum Life', '30% increased Movement Speed'],
  fractured: ['+35% to Fire Resistance'],
  desecrated: [],
  runes: [],
  enchants: []
}

function checked(item: ParsedEquipment): BubblePayload {
  return {
    id: 'a',
    at: 1,
    source: 'ctrl-c',
    side: 'left',
    kind: 'equipment',
    verdict: {
      item,
      verdict: 'upgrade',
      headline: 'Upgrade',
      score: 81,
      matchedRequired: [],
      missingRequired: [],
      matchedOptional: [],
      warnings: [],
      reasons: [],
      canEquip: true
    }
  }
}
const marketOnly = {
  id: 'b',
  at: 2,
  source: 'ctrl-c',
  side: 'right',
  kind: 'inlay',
  hint: { name: 'Storm Path', caption: 'Item' },
  copied: boots
} as const

function copy(raw: string, id = 'check'): BubblePayload {
  const item = parsePoe2Clipboard(raw)
  if (!item) throw new Error('Expected a copied item')
  return { ...marketOnly, id, copied: item, hint: { name: item.name, caption: 'Item' } }
}

describe('saved currency identities', () => {
  const flux = (level: string, id?: string, count = 1) => copy(
    'Item Class: Stackable Currency\nRarity: Currency\nThaumaturgic Flux\n--------\nStack Size: ' +
    count + '/10\n' + level, id
  )
  const key = (check: BubblePayload) => comparisonKey(check, 'Standard')
  it('ties a Flux comparison to its explicit level, independently of stack size', () => {
    const low = flux('Level: 9', 'first')
    expect(key(low)).not.toBe(key(flux('Level: 20', 'second')))
    expect(key(low)).toBe(key(flux('Level: 9', 'again', 4)))
    expect(comparisonPlan(low).term).toBe('Thaumaturgic Flux (Level 9)')
    expect(key(flux('', 'a'))).not.toBe(key(flux('', 'b')))
    expect(key(flux('Level: 9\nLevel: 20', 'a'))).not.toBe(key(low))
  })
  it('isolates unknown gem tiers from the parser’s build-advice fallback of one', () => {
    const gem = (line: string, id: string) =>
      copy('Item Class: Uncut Support Gems\nRarity: Gem\nUncut Support Gem\n--------\n' + line, id)
    const unknown = gem('Unknown', 'first')
    expect(key(unknown)).not.toBe(key(gem('Tier: I', 'second')))
    expect(key(unknown)).not.toBe(key(gem('Unknown', 'other')))
    expect(comparisonPlan(unknown).filters).toEqual([])
  })
  it('separates unsupported variants even for exchange items', () => {
    const plain = 'Item Class: Stackable Currency\nRarity: Currency\nOrb of Alchemy\n--------\nStack Size: 1/10'
    expect(key(copy(plain))).not.toBe(key(copy(plain + '\nVariant: Alternate')))
    expect(key(copy(plain))).not.toBe(key(copy(plain + '\nCorrupted')))
    expect(key(copy(plain))).toBe(key(copy(plain.replace('1/10', '4/10'))))
  })
})

describe('Search filters for a copied item', () => {
  it('uses the same trade base and modifier ranges with or without a build', () => {
    const plan = comparisonPlan(checked(boots), 10)
    expect(plan.term).toBe('Iron Greaves')
    expect(comparisonPlan(marketOnly, 10)).toEqual(plan)
    expect(plan.filters).toContainEqual(
      expect.objectContaining({
        term: 'maximum Life',
        min: '90',
        max: '110',
        selected: true
      })
    )
    expect(plan.filters).toContainEqual(
      expect.objectContaining({
        term: 'Fire Resistance',
        source: 'Fractured',
        min: '31',
        max: '39'
      })
    )
    expect(plan.filters).toContainEqual(expect.objectContaining({ source: 'Implicit', selected: false }))
    expect(comparisonPlan(checked({ ...boots, rarity: 'unique' }), 10).term).toBe('Storm Path')
  })
  it('leaves compound rolls as text and computes sensible negative and decimal bounds', () => {
    const plan = comparisonPlan(
      checked({
        ...boots,
        explicits: [
          'Adds 10 to 20 Cold Damage to Attacks',
          '-10% to Fire Resistance',
          '+1.5% to Critical Hit Chance'
        ]
      }),
      10
    )
    expect(plan.filters).toContainEqual(
      expect.objectContaining({ term: 'Cold Damage to Attacks', min: '', max: '' })
    )
    expect(plan.filters).toContainEqual(
      expect.objectContaining({ term: 'Fire Resistance', min: '-11', max: '-9' })
    )
    expect(plan.filters).toContainEqual(
      expect.objectContaining({ term: 'Critical Hit Chance', min: '1.35', max: '1.65' })
    )
  })
  it('copies only enabled filters with edits and no raw clipboard text', () => {
    const plan = comparisonPlan(checked(boots), 0)
    const life = plan.filters.find((f) => f.term === 'maximum Life')!
    expect(life.min).toBe('100')
    const edited = plan.filters.map((f) => ({ ...f, selected: f === life, min: '92', max: '' }))
    const text = filterNotes({ ...plan, filters: edited }, 'Standard')
    expect(text).toContain('Iron Greaves')
    expect(text).toContain('Corrupted')
    expect(text).toContain('maximum Life ≥ 92')
    expect(text).not.toContain('Fire Resistance')
    expect(text).not.toContain('private clipboard')
    expect(filterNotes({ ...plan, filters: [{ ...life, min: '150', max: '100' }] }, 'Standard')).toBe('')
  })
  it('pins exact gem levels rather than widening them like equipment rolls', () => {
    const gem: BubblePayload = {
      id: 'gem',
      at: 1,
      source: 'ctrl-c',
      side: 'left',
      kind: 'gem',
      entry: { kind: 'uncut_gem', name: 'Uncut Skill Gem', level: 12, uncutKind: 'skill', raw: '' },
      advice: { kind: 'uncut_gem', headline: '', inBuild: false, warnings: [] }
    }
    expect(comparisonPlan(gem, 20).filters).toContainEqual(
      expect.objectContaining({
        term: 'Gem Level',
        selected: true,
        min: '12',
        max: '12'
      })
    )
  })
})

const rates = { exalted: 1, divine: 0.025, chaos: 0.5 }
describe('Player asking prices', () => {
  it('understands the same alchemy shorthand and exact core currency names as the exchange', () => {
    const rates = { exalted: 1, alchemy: 2, annul: 0.25, mirror: 0.001 }
    const result = askAnalysis('~price 5 alch\n5 Orb of Alchemy\n2 Orb of Annulment\n1 Mirror of Kalandra', 'exalted', rates)
    expect(result.errors).toEqual([])
    expect(result.prices).toEqual([2.5, 2.5, 8, 1000])
    expect(askAnalysis('1 Orb of Anything', 'exalted', rates).summary).toBeNull()
  })
  it('rejects comma decimals without turning one price into multiple observations', () => {
    for (const input of ['1,5 div', '1,5', '3 ex\n0,05 div', '1,500 ex', ',5 div']) {
      const result = askAnalysis(input, 'exalted', rates)
      expect(result.summary).toBeNull()
      expect(result.errors[0]).toContain('decimal')
    }
    expect(askAnalysis('1.5 div, 2 ex', 'exalted', rates).prices).toEqual([2, 60])
    expect(askAnalysis('1, 5', 'exalted', rates).prices).toEqual([1, 5])
  })
  it('converts each lot before computing per-listing median and quartiles', () => {
    const result = askAnalysis(
      '~price 1/4 divine\n12 ex / 3, 2 Chaos Orbs for 2; 0.5 div\n~b/o 5 exalted',
      'exalted',
      rates
    )
    expect(result.prices).toEqual([2, 4, 5, 10, 20])
    expect(result.summary).toEqual({ low: 2, q1: 4, median: 5, q3: 10, high: 20, count: 5, unit: 'exalted' })
  })
  it('can add the actual copied price note to the sample with the correct lot size', () => {
    const text = copiedAsk({ amount: 2, quantity: 4, unit: 'divine' })
    expect(askAnalysis(text, 'exalted', rates).summary?.median).toBe(20)
    expect(copiedAsk({ amount: 1, quantity: 0, unit: 'exalted' })).toBe('')
    expect(copiedAsk(undefined)).toBe('')
  })
  it('translates between secondary currencies and supports bare numbers in the chosen currency offline', () => {
    expect(askAnalysis('2 divine / 4', 'chaos', rates).summary?.median).toBe(10)
    expect(askAnalysis('4 5 7 9', 'divine', {}).summary?.median).toBe(6)
    expect(askAnalysis('2/10 Exalted Orbs', 'exalted', {}).summary?.median).toBe(0.2)
  })
  it('never silently discards malformed asks or assumes unavailable conversions', () => {
    for (const example of ['0 ex', '-1 div', '2/0 ex', '1 ex/1.1', '1/2 div/2', '2 foo', '5e99']) {
      const result = askAnalysis('2 ex, ' + example, 'exalted', rates)
      expect(result.summary).toBeNull()
      expect(result.errors).toHaveLength(1)
    }
    expect(askAnalysis('1 div', 'exalted', {}).summary).toBeNull()
    expect(askAnalysis('', 'exalted', rates).summary).toBeNull()
  })
})

describe('Local appraisal records', () => {
  it('preserves notes and editable text when an old comma-separated amount needs review', () => {
    const saved = {
      note: 'Recheck', url: '', at: 12, unit: 'exalted', asks: '5,7',
      summary: { low: 5, median: 6, high: 7, q1: 5.5, q3: 6.5, count: 2, unit: 'exalted' }
    }
    expect(readComparison(JSON.stringify(saved), 'Standard')).toMatchObject({
      note: 'Recheck', asks: '5,7', summary: null
    })
  })
  it('keys by league and rolls across later checks, without writing private item text', () => {
    const key = comparisonKey(checked(boots), 'Standard')
    expect(comparisonKey(marketOnly, 'Standard')).toBe(key)
    expect(comparisonKey(checked(boots), 'Hardcore')).not.toBe(key)
    expect(comparisonKey(checked({ ...boots, explicits: [] }), 'Standard')).not.toBe(key)
    expect(key).not.toContain('private clipboard')
  })
  it('validates the stored estimate and league-specific result link before use', () => {
    const entry = {
      note: 'Recheck',
      url: '',
      at: 12,
      unit: 'exalted',
      asks: '5',
      summary: { low: 5, median: 5, high: 5, q1: 5, q3: 5, count: 1, unit: 'exalted' }
    }
    expect(readComparison(JSON.stringify(entry), 'Standard')).toEqual(entry)
    for (const value of [
      { ...entry, summary: { ...entry.summary, median: -5 } },
      { ...entry, url: 'https://www.pathofexile.com/trade2/search/poe2/Hardcore/abcd' },
      { ...entry, url: 'https://example.org' },
      null
    ]) {
      expect(readComparison(JSON.stringify(value), 'Standard')).toBeNull()
    }
    expect(readComparison('broken', 'Standard')).toBeNull()
  })
})

it('renders the comparison control for an item without a build and no invented price', async () => {
  const { Comparables, ComparisonSummary } = await import('@r/components/Comparables')
  const props = { check: marketOnly, league: 'Standard' }
  expect(renderToStaticMarkup(createElement(Comparables, props))).toContain('Iron Greaves')
  expect(renderToStaticMarkup(createElement(ComparisonSummary, props))).toBe('')
})

it('shows a saved player comparison only for matching rolls and league', async () => {
  const { ComparisonSummary } = await import('@r/components/Comparables')
  const record = {
    note: 'Use exact Life',
    url: '',
    at: 12,
    unit: 'exalted',
    asks: '5, 7',
    summary: { low: 5, median: 6, high: 7, q1: 5.5, q3: 6.5, count: 2, unit: 'exalted' }
  }
  const key = comparisonKey(checked(boots), 'Standard')
  vi.stubGlobal('localStorage', { getItem: (id: string) => (id === key ? JSON.stringify(record) : null) })
  try {
    const render = (league: string) =>
      renderToStaticMarkup(createElement(ComparisonSummary, { check: marketOnly, league }))
    expect(render('Standard')).toContain('Use exact Life')
    expect(render('Standard')).toContain('6 ex')
    expect(render('Hardcore')).toBe('')
  } finally {
    vi.unstubAllGlobals()
  }
})
