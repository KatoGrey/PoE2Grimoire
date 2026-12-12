import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { marketLifetime, type EconomyResponse } from '@shared/economy'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type AppState } from '@shared/types'
import type { BubblePayload, Poe2BuildSheet, PriceInfo } from '@shared/poe2-types'
import { checkDetails, filterChecks } from '@shared/trade'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import { evaluateItemVerdict } from '../src/main/poe2/item-verdict'
import { CopiedPrice, EquipmentBubbleBody } from '@r/hud/Bubble'
import { Home } from '@r/views/Home'
import { Trade } from '@r/views/Trade'
import { useRates } from '@r/lib/quotes'

vi.mock('@r/lib/quotes', () => ({ useRates: vi.fn() }))
beforeEach(() => {
  vi.mocked(useRates).mockReturnValue({ data: undefined, error: false })
})

const league = 'Current league'
const quote: PriceInfo = { league, status: 'quoted', stack: 3, low: 17, unit: 'exalted', fetched: Date.now() }
const currency = (price = quote, name = 'Divine Orb'): BubblePayload => ({
  kind: 'inlay', source: 'ctrl-c', side: 'left', id: 'orb', at: Date.now(), price,
  hint: { name, caption: 'Currency' },
  copied: { kind: 'currency', itemClass: 'Stackable Currency', name, raw: name }
})
function state(check: BubblePayload, prices = true) {
  return {
    settings: { ...DEFAULT_SETTINGS, inlay: { ...DEFAULT_SETTINGS.inlay, league, prices } },
    character: { ...DEFAULT_CHARACTER, level: 20, league }, ee2: {}, game: {}, gameData: {},
    companion: {}, library: [], pins: [], recentChecks: [check]
  } as unknown as AppState
}
function home(check: BubblePayload, prices = true) {
  return renderToStaticMarkup(h(Home, { state: state(check, prices), go: vi.fn() }))
}

describe('Home item checks', () => {
  it('hides stale, invalid or disabled prices without losing the item', () => {
    expect(home(currency())).toContain('51 exalted')
    for (const fetched of [undefined, 0, NaN, Date.now() + 60000, Date.now() - marketLifetime]) {
      const html = home(currency({ ...quote, fetched }))
      expect(html).toContain('Divine Orb')
      expect(html).not.toContain('51 exalted')
    }
    expect(home(currency({ ...quote, snapshot: 'stale' }))).not.toContain('51 exalted')
    expect(home(currency({ ...quote, snapshot: 'unavailable' }))).not.toContain('51 exalted')
    expect(home(currency(), false)).not.toContain('51 exalted')
  })
  it('identifies a check from a previous league without quoting its price', () => {
    const html = home(currency({ ...quote, league: 'Past league' }))
    expect(html).toContain('Past league')
    expect(html).not.toContain('51 exalted')
  })
  it('applies the same freshness boundary to the Currency card', () => {
    const rates: EconomyResponse = {
      league, type: 'Currency', status: 'cached', leagues: [league], fetched: Date.now(),
      unit: 'exalted', rates: {}, rows: [{ id: 'divine', name: 'Divine Orb', price: 45, volume: 4, samples: [] }]
    }
    const show = (change: Partial<EconomyResponse>, prices = true) => {
      vi.mocked(useRates).mockReturnValue({ data: { ...rates, ...change }, error: false })
      return home(currency(), prices)
    }
    expect(show({})).toContain('45 exalted')
    expect(show({ status: 'stale' })).not.toContain('45 exalted')
    expect(show({ fetched: Date.now() - marketLifetime })).not.toContain('45 exalted')
    expect(show({ league: 'Past league' })).not.toContain('45 exalted')
    expect(show({ rows: [{ ...rates.rows[0], volume: 0 }] })).not.toContain('45 exalted')
    expect(show({ rows: [{ ...rates.rows[0], ambiguous: true }] })).not.toContain('45 exalted')
    expect(show({}, false)).not.toContain('45 exalted')
  })
})

function boots(level: number, baseline = false) {
  const item = parsePoe2Clipboard([
    'Item Class: Boots', 'Rarity: Rare', 'Rune March', 'Rawhide Boots', '--------',
    'Requirements:', 'Level: 52', '--------', 'Item Level: 74', '--------', '+90 to maximum Life'
  ].join('\n'))
  if (item?.kind !== 'equipment') throw new Error('Expected boots')
  const sheet = { gear: [{
    slot: 'Boots', slotLabel: 'Boots', name: '', rarity: 'rare', explicits: [],
    priority: { required: [{ id: 'life', label: 'Maximum Life', rank: 1, required: true }], optional: [] }
  }] } as unknown as Poe2BuildSheet
  const verdict = evaluateItemVerdict(item, sheet, {
    character: { ...DEFAULT_CHARACTER, level }, equipped: baseline ? { Boots: item } : {}
  })
  return { id: 'boots', at: Date.now(), side: 'left', source: 'ctrl-c', kind: 'equipment', verdict } as const
}

describe('Gear verdicts in the bubble and history', () => {
  it('shows build fit before a player saves gear', () => {
    const check = boots(60)
    expect(check.verdict.comparison.scored).toBe(true)
    const d = checkDetails(check)
    expect(d.badge).toBe('Build fit')
    expect(d.headline).toContain(check.verdict.score + '/100')
    expect(filterChecks([check], '', 'upgrade')).toEqual([])
    expect(filterChecks([check], 'upgrade', 'all')).toEqual([])
    expect(filterChecks([check], '', 'Build fit')).toEqual([check])
    const html = renderToStaticMarkup(h(EquipmentBubbleBody, { verdict: check.verdict, checkId: check.id }))
    expect(html).toContain('BUILD FIT')
    expect(html).not.toContain('UPGRADE')
    expect(html).toContain('Save to My Gear')
    expect(home(check)).toContain('Build fit')
  })
  it('leads with the level requirement and keeps the build score separate', () => {
    const check = boots(20)
    expect(check.verdict.canEquip).toBe(false)
    const d = checkDetails(check)
    expect(d.badge).toBe('Requires Lv 52')
    expect(d.headline).toMatch(/^Requires Level 52/)
    expect(filterChecks([check], '', 'sidegrade')).toEqual([])
    const panel = renderToStaticMarkup(h(Trade, { state: state(check) }))
    const bubble = renderToStaticMarkup(h(EquipmentBubbleBody, { verdict: check.verdict, checkId: check.id }))
    for (const html of [panel, bubble]) {
      expect(html).toContain(check.verdict.score + '/100')
      expect(html.match(/character is Level 20/g)).toHaveLength(1)
      expect(html.indexOf('character is Level 20')).toBeLessThan(html.indexOf('Build priorities'))
    }
    expect(bubble).not.toContain('SIDEGRADE')
    expect(bubble).toContain('Cannot equip')
    expect(home(check)).toContain('Requires Lv 52')
  })
  it('preserves a real comparison, including a saved item scoring zero', () => {
    const check = boots(60, true)
    check.verdict.comparison.equippedScore = 0
    expect(checkDetails(check).badge).toBe(check.verdict.verdict)
    expect(filterChecks([check], '', check.verdict.verdict)).toEqual([check])
  })

  it('does not mistake a met level requirement for an attribute restriction', () => {
    const check = boots(60)
    check.verdict.canEquip = false
    check.verdict.warnings.push('Requires 80 Dexterity (have 60 before equipping).')
    expect(checkDetails(check).badge).toBe('Build fit')
    expect(checkDetails(check).advice).toContain('Requires 80 Dexterity (have 60 before equipping).')
  })
})

it('offers exchange only for supported copied currency', () => {
  const view = (payload: BubblePayload) => renderToStaticMarkup(h(CopiedPrice, { payload }))
  expect(view(currency())).toContain('Calculate exchange')
  expect(view(currency(quote, 'Thaumaturgic Flux'))).not.toContain('Calculate exchange')
  expect(view({ ...boots(60), price: quote })).not.toContain('Calculate exchange')
})
