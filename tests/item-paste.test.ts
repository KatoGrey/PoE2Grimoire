import { expect, it, vi } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Trade } from '@r/views/Trade'
import { ItemPaste, itemExamples } from '@r/components/ItemPaste'
import type { AppState } from '@shared/types'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS } from '@shared/types'
import type { Invokes } from '@shared/ipc'
import type { BubblePayload, ParsedClipboardEntry } from '@shared/poe2-types'
import { compareEquipment, comparisonPlan } from '@shared/comparables'
import { priceEvidence } from '@shared/price'
import { quoteRange } from '@shared/trade'
import { PoE2GrimoireApp } from '../src/main/app'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'

vi.mock('electron', () => ({}))

const league = 'Sample League'
const currency = 'Item Class: Stackable Currency\nRarity: Currency\nDivine Orb\n--------\nStack Size: 3/10'
const boots = [
  'Item Class: Boots', 'Rarity: Rare', 'Rune March', 'Rawhide Boots', '--------',
  'Item Level: 74', '--------', '25% increased Movement Speed', '+90 to maximum Life'
].join('\n')
const listed = boots + '\n--------\nNote: ~price 9 exalted'

function journal(recentChecks: BubblePayload[] = [], stream = false) {
  const state = {
    settings: { ...DEFAULT_SETTINGS, geForceNow: stream },
    character: { ...DEFAULT_CHARACTER, league },
    ee2: { config: null },
    game: { running: false },
    gameData: { ready: false, kinds: {} },
    library: [],
    recentChecks
  } as unknown as AppState
  return renderToStaticMarkup(h(Trade, { state }))
}

// Exercise registered handlers without starting Electron, creating stores or polling a game.
function desk(prices = true) {
  const handlers: Partial<Invokes> = {}
  const inspect = vi.fn(async (league: string, item: ParsedClipboardEntry) =>
    priceEvidence(league, item, {
      status: 'fresh', type: 'Currency', league, leagues: [league], fetched: Date.now(),
      unit: 'exalted', rates: { exalted: 1 },
      rows: [{ id: 'divine', name: 'Divine Orb', price: 120, volume: 1234, samples: [] }]
    })
  )
  const forItem = vi.fn(async () => ({ hour: 123, rows: [] }))
  const bubble = { showAt: vi.fn(() => 'left'), send: vi.fn() }
  const app = Object.assign(Object.create(PoE2GrimoireApp.prototype), {
    handle: (name: keyof Invokes, fn: never) => { handlers[name] = fn },
    settingsStore: { value: {
      ...DEFAULT_SETTINGS,
      ee2: { ...DEFAULT_SETTINGS.ee2, watchClipboard: false },
      inlay: { ...DEFAULT_SETTINGS.inlay, adaptive: false, league, prices }
    } },
    characterStore: { value: DEFAULT_CHARACTER, update: vi.fn() },
    gamedata: { lookup: () => createGameDataLookup({}) },
    currentBuildContext: () => null,
    offlineMarket: { inspect },
    exchange: { forItem },
    pushState: vi.fn(),
    itemWindow: { current: bubble, open: vi.fn(() => bubble) },
    ee2Status: { lastClipboardAt: 123, lastSource: 'ctrl-c' },
    activeBubble: { id: 'live', kind: 'equipment', source: 'ctrl-c' },
    lastBubbleGem: { entry: { name: 'Still active' } },
    recentChecks: [] as BubblePayload[]
  })
  app.registerIpc()
  const history = (): BubblePayload[] => app.recentChecks
  const paste = (text: string) => handlers['checks:paste']!(text, league)
  return { app, inspect, forItem, history, paste, handlers }
}

it('checks a stack and its listed lot without the watcher, bubble, current copy or game', async () => {
  const { app, inspect, forItem, history, paste } = desk()
  const text = currency + '\n--------\nNote: ~price 375/3 exalted'
  const result = paste(text.replaceAll('\n', '\r\n'))
  expect(result).toMatchObject({ ok: true })
  await Promise.resolve()
  expect(history()).toHaveLength(1)
  const [check] = history()
  expect(check).toMatchObject({
    source: 'paste', kind: 'inlay', copied: { kind: 'currency', name: 'Divine Orb' },
    price: { league, category: 'Currency', stack: 3, exchange: { hour: 123 },
      asking: { amount: 375, quantity: 3, unit: 'exalted' } }
  })
  expect(quoteRange(check.price)?.totalLow).toBe(360)
  expect(inspect).toHaveBeenCalledWith(league, check.copied)
  expect(forItem).toHaveBeenCalledWith(league, check.copied, expect.anything())
  expect(app.activeBubble.id).toBe('live')
  expect(app.lastBubbleGem.entry.name).toBe('Still active')
  expect(app.ee2Status).toEqual({ lastClipboardAt: 123, lastSource: 'ctrl-c' })
  expect(app.itemWindow.open).not.toHaveBeenCalled()
  expect(app.bubble.showAt).not.toHaveBeenCalled()
  expect(app.bubble.send).not.toHaveBeenCalled()
})

it('merges goals against current settings and attaches only this planner’s goals to each check', () => {
  const { app, handlers, history, paste } = desk(false)
  app.settingsStore.set = (settings: unknown) => { app.settingsStore.value = settings }
  const target = { key: 'guide:sample', variant: 0, plannerId: 'sample81' }
  const sheet = { key: target.key, plannerId: target.plannerId, variantIndex: 0, gear: [] }
  app.currentBuildContext = () => ({ sheet })
  handlers['hunt:set']!({ ...target, slot: 'Boots', goals: [{ metric: 'life', min: 30 }] })
  handlers['hunt:set']!({ ...target, slot: 'Gloves', goals: [{ metric: 'life', min: 90 }] })
  expect(app.settingsStore.value.hunt).toHaveLength(2)
  paste(boots)
  const first = history()[0]
  expect(first).toMatchObject({ kind: 'equipment', verdict: { comparison: { goals: [{ min: 30 }] } } })
  sheet.plannerId = 'sample82'
  paste(boots.replace('Rune March', 'Dusk Track'))
  const second = history()[0]
  expect(second).toMatchObject({ kind: 'equipment' })
  if (second.kind === 'equipment') expect(second.verdict).not.toHaveProperty('comparison.goals')
})

it('keeps hover practice local, out of history, and independent from the active bubble', () => {
  const { app, handlers, history, inspect } = desk()
  const sample = handlers['inlay:practice']!('gloves')
  expect(sample.field?.goals.map(g => g.value)).toEqual([22, 2])
  expect(sample.field?.cloud).toBe(false)
  app.settingsStore.value.geForceNow = true
  expect(handlers['inlay:practice']!('partial').field).toMatchObject({ cloud: true, incomplete: true })
  expect(history()).toHaveLength(0)
  expect(app.activeBubble.id).toBe('live')
  expect(inspect).not.toHaveBeenCalled()
})

it('uses the same gear evaluation as a copy but cannot equip the pasted result', () => {
  const { app, handlers, history, paste } = desk()
  app.currentBuildContext = () => ({ sheet: { gear: [{
    slot: 'Boots', slotLabel: 'Boots', rarity: 'rare', name: '', explicits: [],
    priority: { required: [{ label: 'Maximum Life', required: true, rank: 1, id: 'life' }], optional: [] }
  }] } })
  app.presentBubble = (payload: BubblePayload) => {
    app.activeBubble = payload
    app.recentChecks = [payload]
  }
  app.onClipboardEntry({ entry: parsePoe2Clipboard(boots), source: 'ctrl-c', at: 42, sequenceNumber: 11 })
  const watched = app.activeBubble
  expect(watched.verdict.matchedRequired).toHaveLength(1)
  expect(paste(boots).ok).toBe(true)
  const [manual] = history()
  expect(manual).toMatchObject({ kind: 'equipment', source: 'paste', verdict: watched.verdict })
  expect(app.activeBubble.id).toBe(watched.id)
  expect(() => handlers.equipCopiedItem!('Boots', manual.id)).toThrow()
  expect(app.characterStore.update).not.toHaveBeenCalled()
})

it('keeps a single manual check per item and counts copied and pasted repeats as one sample', () => {
  const { history, paste } = desk()
  paste(listed)
  paste('  ' + listed.replaceAll('\n', '\r\n') + '\r\n')
  expect(history()).toHaveLength(1)
  const [manual] = history()
  const watched = { ...manual, id: 'original', source: 'ctrl-c' as const, at: manual.at - 10 }
  paste(boots.replace('Rune March', 'Other March').replace('90', '92'))
  const [target] = history()
  const { rows } = compareEquipment(target, [manual, watched], comparisonPlan(target), league)
  expect(rows.filter((r) => !r.reason)).toMatchObject([{ pasted: true, amount: 9 }])
  expect(rows.find((r) => r.id === watched.id)?.reason).toBe('Duplicate')
})

it('respects disabled prices while keeping the local stack, asking price and gear check available', () => {
  const { inspect, forItem, history, paste } = desk(false)
  paste(currency)
  paste(listed)
  expect(history()[0]).toMatchObject({ kind: 'equipment', price: { league, asking: { amount: 9 } } })
  expect(history()[1]).toMatchObject({ kind: 'inlay', price: { league, stack: 3 } })
  expect(inspect).not.toHaveBeenCalled()
  expect(forItem).not.toHaveBeenCalled()
})

it('does not resurrect checks cleared while pricing or apply a stale league preview', async () => {
  const { inspect, handlers, history, paste } = desk()
  expect(handlers['checks:paste']!(currency, 'Old League')).toMatchObject({ ok: false, error: expect.any(String) })
  expect(inspect).not.toHaveBeenCalled()
  paste(currency)
  handlers['checks:clear']!()
  await Promise.resolve()
  expect(history()).toEqual([])
})

it('offers a compact paste action in the empty journal on local and streaming setups', () => {
  for (const stream of [false, true]) {
    const html = journal([], stream)
    expect(html).toContain('Paste item')
    expect(html).not.toContain('History only includes items copied from a local game')
    expect(html).not.toContain('English item text')
  }
})

it('labels manual gear and exposes its build comparison without live-copy actions', () => {
  const { paste, history } = desk()
  paste(boots)
  const html = journal(history())
  expect(html).toContain('Pasted ·')
  expect(html).toContain('Compare with My Gear')
  expect(html).not.toContain('Use Ctrl+D')
  expect(html).not.toContain('Equip to')
})

it('identifies pasted asks without an in-game shortcut while still identifying watched copies', async () => {
  const { paste, history } = desk()
  paste(listed)
  await Promise.resolve()
  const [check] = history()
  const html = journal([check])
  expect(html).toContain('Pasted asking price')
  expect(html).not.toContain('Shift + Alt + click')
  expect(journal([{ ...check, source: 'ctrl-c' }])).toContain('Copied asking price')
})

it('presents two optional examples, both valid for checking and free of invented asking prices', () => {
  const markup = renderToStaticMarkup(h(ItemPaste, { league, prices: true, onChecked: vi.fn() }))
  expect(markup).toContain('English item text')
  expect(markup).toContain('Control+Enter')
  expect(markup).toContain('Clear text')
  const { paste, history } = desk()
  for (const [label, example] of Object.entries(itemExamples)) {
    expect(markup).toContain(label)
    expect(paste(example).ok).toBe(true)
    expect(history()[0].price?.asking).toBeUndefined()
  }
  expect(history()).toHaveLength(2)
  expect(history().some((r) => r.copied?.kind === 'currency' && (r.price?.stack ?? 0) > 1)).toBe(true)
  expect(history().some((r) => r.kind === 'equipment' && r.verdict.slot === 'Boots')).toBe(true)
})

it.each([
  '', 'hello', 'Item Class: Boots\nRarity: Rare\nBoots', 'a'.repeat(32001),
  boots + '\n' + currency, boots + '\nRarity: Rare\nSecond\n--------\nItem Level: 90',
  currency.replace('3/10', '33/10'), currency + '\nStack Size: 2/10',
  currency.replace('Stack Size: 3/10', 'invalid body'), listed + '\nNote: ~price 1 divine',
  currency.replace('Divine Orb', 'Divine Orb\nExtra Name'),
  currency.replace('Stack Size: 3/10', 'Item Level: 44'),
  boots.replace('Rarity: Rare', 'Rarity: constructor'), boots.replace('Rarity: Rare', 'Rarity: Currency'),
  boots.replace('Rawhide Boots\n', ''),
  listed + '\nLeague: Other', listed.replace('9 exalted', '-1 exalted'),
  boots.replace('Item Level: 74', 'Item Level: invalid'), boots + '\u0000'
])('rejects malformed or multiple pasted items before any checks or requests %#', (text) => {
  const { paste, history, inspect, forItem } = desk()
  expect(paste(text)).toMatchObject({ ok: false, error: expect.stringMatching(/\S+/) })
  expect(history()).toEqual([])
  expect(inspect).not.toHaveBeenCalled()
  expect(forItem).not.toHaveBeenCalled()
})
