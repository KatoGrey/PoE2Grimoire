import { describe, expect, it } from 'vitest'
import { fullBounds, checkHistory, officialTrade, inventoryValue, searchTerms } from '../src/shared/workspace'
import { normalizeSettings } from '../src/main/settings'
import { manualCopies } from '../src/main/ee2/manual-copies'
import { ClipboardWatcher } from '../src/main/ee2/clipboard-watch'
import { Market, currencyType } from '../src/main/live/market'
import { remainingRewards } from '../src/shared/journey'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { watchQuotes } from '../src/shared/workspace'
import type { BubblePayload } from '../src/shared/poe2-types'

describe('fullscreen and companion tools', () => {
  it('stops prompting for a claimed reward in the current zone', () => {
    expect(remainingRewards('Clearfell', [])[0].reward).toContain('Cold')
    expect(remainingRewards('Clearfell', ['beira'])).toEqual([])
  })
  it('routes copied crafting supplies to the corresponding league snapshots', () => {
    expect(currencyType('Omen of Amelioration')).toBe('Ritual')
    expect(currencyType('Lesser Iron Rune')).toBe('Runes')
    expect(currencyType('Liquid Envy')).toBe('Delirium')
    expect(currencyType('Neural Catalyst')).toBe('Breach')
  })
  it('keeps the player’s watched order and hides quotes from another league or category', () => {
    const data = { league: 'A', type: 'Currency' as const, rows: [{ id: 'a' }, { id: 'b' }] }
    const pin = { league: 'A', category: 'Currency' as const, watch: ['b', 'a', 'unknown'] }
    expect(watchQuotes(pin, data)).toEqual([{ id: 'b' }, { id: 'a' }])
    expect(watchQuotes({ ...pin, league: 'B' }, data)).toEqual([])
    expect(watchQuotes({ ...pin, category: 'Essences' }, data)).toEqual([])
  })
  it('retains the manual stack when the price service has no quote', async () => {
    const m = new Market(async () => new Response('{"lines":[]}'))
    expect(await m.quote('Standard', 'Currency', 'Divine Orb', 7)).toMatchObject({
      league: 'Standard',
      status: 'missing',
      stack: 7
    })
  })
  it('gives trade filter ids player-readable names', () => {
    const lookup = createGameDataLookup({})
    expect(lookup.modLabel('filters.weapon_filters.edps')).toBe('Elemental DPS')
    expect(lookup.modLabel('filters.armour_filters.ev')).toBe('Evasion Rating')
    expect(lookup.modLabel('pseudo.pseudo_total_strength')).toBe('Total Strength')
  })
  it('uses full display bounds at a negative origin, clipped to the game when windowed', () => {
    const monitor = { x: -2560, y: -120, width: 2560, height: 1440 }
    expect(fullBounds(monitor)).toEqual(monitor)
    expect(fullBounds(monitor, { x: -2500, y: 0, width: 1700, height: 900 })).toEqual({
      x: -2500,
      y: 0,
      width: 1700,
      height: 900
    })
    expect(fullBounds(monitor, { x: 70, y: 32, width: 1300, height: 1000 })).toEqual(monitor)
  })
  it('isolates history to manual checks and updates quotes in place', () => {
    const payload = (id: string, source = 'ctrl-c') =>
      ({ id, source, kind: 'inlay', hint: { name: id } }) as BubblePayload
    const items = Array.from({ length: 40 }, (_, i) => payload(String(i)))
    expect(checkHistory(items, payload('one', 'hover'))).toEqual(items)
    const next = checkHistory(items, payload('two'))
    expect(next).toHaveLength(40)
    expect(
      checkHistory(next, { ...items[0], price: { status: 'missing', league: 'Standard' } })[1].price?.status
    ).toBe('missing')
  })
  it('opens only official PoE 2 trade search URLs', () => {
    expect(
      officialTrade('https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/Kpr322')
    ).toBeTruthy()
    for (const s of [
      'file:///x',
      'https://www.pathofexile.com@other.com/trade2/search/poe2/Standard',
      'https://www.pathofexile.com/trade2/search/poe2/X%2F..',
      'https://www.pathofexile.com/forum'
    ])
      expect(officialTrade(s)).toBeFalsy()
  })
  it('keeps log tracking opt-in and preserves user hotkeys on upgrade', () => {
    const s = normalizeSettings({ hotkeys: { toggleCodex: 'F2' }, journey: { enabled: 'yes' } })
    expect(s.hotkeys.toggleCodex).toBe('F2')
    expect(s.hotkeys.workspace).toBe('Ctrl+F6')
    expect(s.journey.enabled).toBe(false)
  })
  it('keeps unpriced holdings out of stash totals and counts missing lines', () => {
    expect(
      inventoryValue(
        [
          { name: 'Divine Orb', count: 4 },
          { name: 'unknown', count: 8 }
        ],
        [{ name: 'Divine Orb', value: 26.5 }]
      )
    ).toEqual({ total: 106, missing: 1 })
  })
  it('escapes special symbols in stash terms, removes duplicates and rejects an overlong expression', () => {
    expect(searchTerms(['Viper Strike', 'Viper Strike', '+1'])).toBe('"Viper Strike|\\+1"')
    expect(searchTerms(['x'.repeat(100)])).toBe('')
  })
})
it('never reads clipboard text on focus, unrelated writes or twice on one held key', () => {
  let seq = 1,
    reads = 0,
    pressed = false
  const port = manualCopies(
    {
      cursorPos: () => ({ x: 0, y: 0 }),
      keyDown: (k) => pressed && [17, 67].includes(k),
      sequenceNumber: () => seq,
      isTargetActive: () => true,
      readText: () => {
        reads++
        return ''
      }
    },
    () => ['Ctrl+D']
  )
  const w = new ClipboardWatcher(port)
  w.tick()
  seq++
  w.tick()
  expect(reads).toBe(0)
  pressed = true
  seq++
  w.tick()
  seq++
  w.tick()
  expect(reads).toBe(1)
  pressed = false
  w.tick()
  pressed = true
  w.tick()
  seq++
  w.tick()
  expect(reads).toBe(2)
})
it('retries a busy clipboard only before any content was read', () => {
  let seq = 1,
    attempts = 0,
    pressed = false
  const port = manualCopies(
    {
      cursorPos: () => ({ x: 0, y: 0 }),
      keyDown: (k) => pressed && [17, 67].includes(k),
      sequenceNumber: () => seq,
      isTargetActive: () => true,
      readText: () => {
        if (++attempts === 1) throw new Error('OpenClipboard busy')
        return 'x'
      }
    },
    () => []
  )
  const w = new ClipboardWatcher(port)
  w.tick()
  pressed = true
  seq++
  w.tick()
  w.tick()
  seq++
  w.tick()
  expect(attempts).toBe(2)
})
