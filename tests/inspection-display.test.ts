import { createElement as h } from 'react'
import { renderToStaticMarkup as render } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { marketLifetime } from '@shared/economy'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type AppState } from '@shared/types'
import { Trade } from '@r/views/Trade'
import type { BubblePayload, Poe2BuildSheet, PriceInfo } from '@shared/poe2-types'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import { evaluateItemVerdict } from '../src/main/poe2/item-verdict'
import { bubbleLootDrop, CopiedPrice, EquipmentBubbleBody, PriceLine } from '@r/hud/Bubble'
import { GearComparison } from '@r/hud/GearComparison'
import { PricePanel } from '@r/components/PricePanel'

function boots(name: string, ...mods: string[]) {
  const item = parsePoe2Clipboard([
    'Item Class: Boots', 'Rarity: Rare', name, 'Rawhide Boots', '--------', 'Item Level: 80', '--------', ...mods
  ].join('\n'))
  if (item?.kind !== 'equipment') throw new Error('Expected boots')
  return item
}

const guide = { gear: [{
  slot: 'Boots', slotLabel: 'Boots', name: '', rarity: 'rare', explicits: [],
  priority: { required: [{ id: 'life', label: 'Maximum Life', rank: 1, min: 70, required: true }], optional: [] }
}] } as unknown as Poe2BuildSheet
const candidate = boots('Rune March', '+105 to maximum Life', '+3 to Strength', '25% increased Movement Speed')
const saved = boots('Iron March', '+15 to maximum Life', '+38% to Fire Resistance', '+6 to Dexterity')
const glance = (markup: string) => markup.split('<details')[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('Inspecting gear', () => {
  it('offers to log a copied rare without converting its asking price into loot value', () => {
    const payload: BubblePayload = {
      id: 'boots', side: 'right', at: Date.now(), kind: 'equipment', source: 'ee2-ctrl-d',
      verdict: evaluateItemVerdict(candidate, guide), copied: candidate,
      price: { status: 'missing', league, asking: { unit: 'exalted', quantity: 1, amount: 940 } }
    }
    const drop = bubbleLootDrop(payload, league)
    expect(drop).toEqual({ name: 'Rune March · Rawhide Boots', count: 1, unitPriceEx: undefined })
    expect(bubbleLootDrop({ ...payload, source: 'paste' }, league)).toBeNull()
  })
  it('labels the actual required minimum when a roll misses it', () => {
    const verdict = evaluateItemVerdict(saved, guide)
    const summary = glance(render(h(EquipmentBubbleBody, { verdict, checkId: 'boots' })))
    expect(summary).toMatch(/missing.*maximum life.*70/i)
  })
  it('puts the rare and a concrete way to compare before the detail controls when the slot is empty', () => {
    const verdict = evaluateItemVerdict(candidate, guide)
    const html = render(h(EquipmentBubbleBody, { verdict, checkId: 'boots' }))
    const summary = glance(html)
    expect(summary.indexOf('Rune March')).toBeLessThan(summary.indexOf('BUILD FIT'))
    expect(summary).toMatch(/limited confidence/i)
    expect(summary).toMatch(/save.*equipped/i)
    expect(summary).toContain('1/1 required')
    expect(summary).not.toMatch(/upgrade|sell|gain|loss/i)
    expect(summary).toContain('Craft Studio')
    expect(summary).toContain('Save to My Gear')
    expect(html).toMatch(/<details[^>]*><summary[^>]*>.*Why this verdict/)
    expect(html).toMatch(/<details[^>]*><summary[^>]*>.*Item stats/)
  })
  it('keeps the largest measured changes and known resistance risk visible while the table is folded', () => {
    const verdict = evaluateItemVerdict(candidate, guide, {
      character: { ...DEFAULT_CHARACTER, resistances: { ...DEFAULT_CHARACTER.resistances, fire: 78 } },
      equipped: { Boots: saved }
    })
    const html = render(h(EquipmentBubbleBody, { verdict, checkId: 'boots' }))
    const summary = glance(html)
    expect(summary).toContain('Iron March')
    expect(summary).toContain('+90')
    expect(summary).toContain('−38%')
    expect(summary).toMatch(/fire resistance would drop to 40%/i)
    expect(summary).not.toContain('+3 ')
    expect(html).toMatch(/<details[^>]*><summary[^>]*>.*Full comparison.*<table/)
  })
  it('shows a lost requirement even if a different stat has the largest loss', () => {
    const old = boots('Golden March', '+80 to maximum Life', '+170 to maximum Mana')
    const verdict = evaluateItemVerdict(saved, guide, { equipped: { Boots: old } })
    const html = render(h(GearComparison, { verdict, onSlotChange: () => {} }))
    expect(glance(html)).toContain('−170')
    expect(glance(html)).toMatch(/would lose.*maximum life/i)
  })
  it('never turns an unidentified item or an example into a scored recommendation', () => {
    const item = { ...candidate, unidentified: true }
    const html = render(h(EquipmentBubbleBody, { verdict: evaluateItemVerdict(item, guide), checkId: 'boots' }))
    expect(glance(html)).toMatch(/identify/i)
    expect(html).not.toMatch(/Craft Studio|\/100|UPGRADE|Missing required/i)
    const example = { ...guide, gear: [{ ...guide.gear[0], priority: { required: [], optional: [] }, explicits: ['+70 to maximum Life'] }] }
    const verdict = evaluateItemVerdict(candidate, example, { equipped: { Boots: saved } })
    const summary = glance(render(h(EquipmentBubbleBody, { verdict, checkId: 'boots' })))
    expect(summary).toMatch(/example/i)
    expect(summary).toMatch(/limited confidence/i)
    expect(summary).not.toMatch(/\/100|UPGRADE|SELL/)
  })
})

const league = 'Standard'
function journal(p: PriceInfo, enabled = true) {
  const state = {
    settings: { ...DEFAULT_SETTINGS, geForceNow: true, inlay: { ...DEFAULT_SETTINGS.inlay, league, prices: enabled } },
    character: DEFAULT_CHARACTER, ee2: {}, game: { cloud: 'linked' }, gameData: {},
    companion: {}, library: [], pins: [], recentChecks: [{
      kind: 'equipment', source: 'paste', id: 'boots', at: Date.now(), price: p, side: 'left',
      verdict: evaluateItemVerdict(candidate, guide)
    }]
  } as unknown as AppState
  return render(h(Trade, { state }))
}

function price(patch: Partial<PriceInfo> = {}): PriceInfo {
  return { league, status: 'quoted', low: 6, high: 6, unit: 'exalted', stack: 4, fetched: Date.now(), ...patch }
}
function check(p: PriceInfo): BubblePayload {
  return {
    kind: 'inlay', source: 'ctrl-c', id: 'orb', at: Date.now(), price: p, side: 'left',
    hint: { name: 'Divine Orb', caption: 'Currency' },
    copied: { kind: 'currency', name: 'Divine Orb', itemClass: 'Currency', raw: 'Divine Orb\nStack Size: 4/10' }
  }
}

describe('Inspecting prices', () => {
  const divine = (patch: Partial<PriceInfo> = {}) => price({
    category: 'Currency', feed: 'exchange', name: 'Divine Orb', unit: 'divine', low: 1, high: 1, matches: 1,
    asking: { amount: 190, quantity: 4, unit: 'exalted' }, ...patch
  })
  const exchange = () => ({
    hour: Math.floor(Date.now() / 3600000) * 3600000 - 3600000,
    rows: [{ unit: 'exalted', low: 42, high: 49, average: 46, volume: 221 }]
  })
  it('uses a current exalted conversion for a Divine Orb, with its own ask and recent trades visible', () => {
    const p = divine({ equivalents: [{ unit: 'exalted', low: 50, high: 50 }], exchange: exchange() })
    const html = render(h(CopiedPrice, { payload: check(p) }))
    const summary = glance(html)
    expect(summary).toMatch(/poe\.ninja.*convert/i)
    expect(summary).toContain('50 exalted each')
    expect(summary).toContain('200 exalted')
    expect(summary).toContain('47.5 exalted each')
    expect(summary).toMatch(/GGG.*46 exalted each.*221 traded/)
    expect(html).not.toMatch(/1 divine each|4 divine/)
    expect(bubbleLootDrop(check(p), league)?.unitPriceEx).toBe(50)
  })
  it('uses completed trades when the only index price is the item itself', () => {
    const p = divine({ exchange: exchange(), name: undefined })
    const html = render(h(CopiedPrice, { payload: check(p) }))
    expect(glance(html)).toMatch(/GGG.*Completed trades.*46 exalted each.*184 exalted/)
    expect(html).not.toMatch(/1 divine each|4 divine|vs index/)
    expect(html).toContain('47.5 exalted each')
    expect(bubbleLootDrop(check(p), league)?.unitPriceEx).toBeUndefined()
  })
  it('suppresses identity quotes and ambiguous, stale or broken conversions without dropping the ask', () => {
    const ex = { unit: 'exalted', low: 50, high: 50 }
    for (const patch of [
      {}, { equivalents: [ex, { ...ex, low: 65, high: 65 }] },
      { equivalents: [{ ...ex, low: 0 }] }, { equivalents: [{ ...ex, high: 51 }] },
      { equivalents: [ex], fetched: Date.now() - marketLifetime },
      { equivalents: [ex], matches: 2 }, { equivalents: [ex], snapshot: 'stale' as const },
      { exchange: { ...exchange(), hour: exchange().hour - 3600000 } }
    ]) {
      const p = divine(patch)
      const html = render(h(CopiedPrice, { payload: check(p) }))
      expect(glance(html)).not.toMatch(/1 divine each|4 divine|50 exalted|46 exalted|vs index/)
      expect(html).toContain('47.5 exalted each')
      expect(bubbleLootDrop(check(p), league)?.unitPriceEx).toBeUndefined()
    }
    const hover = render(h(PriceLine, { price: divine({ unit: 'div' }) }))
    expect(hover).not.toMatch(/1 div each|4 div/)
    expect(hover).not.toContain('asking price')
  })
  it('does not offer exchange for an invalid stack declaration', () => {
    const orb = check(price({ stack: undefined }))
    const payload: BubblePayload = { ...orb, copied: {
      kind: 'currency', itemClass: 'Currency', name: 'Divine Orb', raw: 'Divine Orb\nStack Size: 19/10'
    } }
    expect(render(h(CopiedPrice, { payload }))).not.toContain('Calculate exchange')
    expect(bubbleLootDrop(payload, league)).toBeNull()
  })
  it('shows the last completed hour as historical trades if there is no index, never as a live estimate', () => {
    const hour = Math.floor(Date.now() / 3600000) * 3600000 - 3600000
    const rows = [{ unit: 'chaos', low: 42, high: 44, average: 43, volume: 22 }]
    const p: PriceInfo = { status: 'unavailable', league, exchange: { hour, rows }, stack: 4 }
    const summary = glance(render(h(PricePanel, { price: p })))
    expect(summary).toMatch(/GGG.*traded|GGG.*completed trades/i)
    expect(summary).toContain('43 chaos each')
    expect(summary).toContain('172 chaos')
    expect(summary).not.toMatch(/estimate/i)
    const old = { ...p, exchange: { hour: hour - 3600000, rows } }
    expect(glance(render(h(PricePanel, { price: old })))).not.toContain('43 chaos')
  })
  it('keeps pasted trade checks actionable on a stream without live controls or a previous league price', () => {
    const html = journal(price({ league: 'Former', low: 671, high: 671, stack: 1 }))
    expect(html).toContain('Craft Studio')
    expect(html).toContain('Compare player listings')
    expect(html).toContain('Why this verdict')
    expect(html).not.toMatch(/671 exalted|Save to My Gear|Shift \+ Alt|Ctrl\+D|Ctrl\+C/)
  })
  it('hides past market data while prices are off and retains the user’s own ask', () => {
    const html = journal(price({ low: 671, high: 671, stack: 1, asking: { amount: 55, quantity: 1, unit: 'exalted' } }), false)
    expect(html).not.toContain('671 exalted')
    expect(html).toContain('55 exalted each')
  })
  it('omits exchange evidence entirely for incomplete hours or unusable volume', () => {
    const rows = [{ unit: 'chaos', low: 42, high: 44, average: 43, volume: 22 }]
    for (const exchange of [
      { hour: Date.now(), rows }, { hour: Date.now() - 7500000, rows: [{ ...rows[0], volume: 0 }] }
    ]) {
      const html = render(h(PricePanel, { price: price({ exchange }) }))
      expect(html).not.toMatch(/GGG|43 chaos|0 traded/)
    }
  })
  it('distinguishes a dated per-item and stack estimate, a player ask and completed GGG trades', () => {
    const hour = Math.floor(Date.now() / 3600000) * 3600000 - 3600000
    const p = price({
      asking: { amount: 20, quantity: 2, unit: 'exalted' },
      exchange: { hour, rows: [{ unit: 'exalted', low: 2, high: 4, average: 3, volume: 500 }] }
    })
    const html = render(h(CopiedPrice, { payload: check(p) }))
    const summary = glance(html)
    expect(summary).toContain('6 exalted each')
    expect(summary).toContain('24 exalted')
    expect(summary).toMatch(/stack.*4/i)
    expect(summary).toContain('10 exalted each')
    expect(summary).toContain(String(new Date().getFullYear()))
    expect(html).toMatch(/<details[^>]*><summary[^>]*>.*Market evidence/)
    expect(html).toMatch(/GGG.*completed trades/i)
    expect(html).toContain('3 exalted each')
    expect(html).toContain('500 traded')
  })
  it('does not value or compare expired, mismatched, unavailable or malformed quotes', () => {
    for (const patch of [
      { snapshot: 'stale' as const }, { snapshot: 'unavailable' as const }, { fetched: undefined },
      { fetched: Date.now() - marketLifetime }, { fetched: Date.now() + 60000 },
      { league: 'Former' }, { stack: 0 }, { stack: 2.5 }, { volume: 0 }, { listings: 0 }
    ]) {
      const p = price({ ...patch, asking: { amount: 9, quantity: 1, unit: 'exalted' } })
      const html = render(h(PricePanel, { price: p, league }))
      expect(glance(html)).not.toMatch(/24 exalted|6 exalted|vs index/)
      expect(html).toContain('9 exalted each')
      expect(bubbleLootDrop(check(p), league)?.unitPriceEx).toBeUndefined()
    }
  })
  it('keeps the variant warning even for equal prices and leaves the loot value unset', () => {
    const p = price({ matches: 2, feed: 'stash', asking: { amount: 5, quantity: 1, unit: 'exalted' } })
    const html = render(h(PricePanel, { price: p }))
    expect(glance(html)).toMatch(/2 variants.*roll/i)
    expect(html).not.toMatch(/vs index/)
    expect(bubbleLootDrop(check(p), league)?.unitPriceEx).toBeUndefined()
  })
  it('keeps hover click-through and shows both ends of the stack range', () => {
    const p = price({ high: 8, feed: 'stash', matches: 3 })
    const html = render(h(PriceLine, { price: p }))
    expect(html).toContain('poe.ninja')
    expect(html).toContain('24 – 32 exalted')
    expect(html).toContain('3 variants')
    expect(html).not.toMatch(/<button|<details|<a |<summary/)
    expect(render(h(CopiedPrice, { payload: { ...check(p), kind: 'inlay', hint: { name: 'Orb', caption: 'Currency' }, source: 'hover' } }))).toBe('')
  })
})

it('uses entered sheet totals for a Set I swap while keeping the saved gear record editable', () => {
  const character={...DEFAULT_CHARACTER, level:80, equipped:{Boots:saved}, playerStats:{fire:78}}
  const verdict=evaluateItemVerdict(candidate,guide,{character})
  expect(verdict.warnings.join(' ')).toMatch(/My Exile.*Fire Resistance would drop to 40%/)
  expect(verdict.canEquip).toBe(true)
  const unknown=evaluateItemVerdict(candidate,guide,{character:{...character,equipped:{}}})
  expect(unknown.warnings.join(' ')).not.toContain('would drop')
})
