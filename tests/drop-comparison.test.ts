import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Trade } from '@r/views/Trade'
import { DropComparison } from '@r/components/DropComparison'
import { compareDrops } from '@shared/drop-comparison'
import { equippedStats } from '@shared/my-exile'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type AppState } from '@shared/types'
import type { BubblePayload, ParsedEquipment } from '@shared/poe2-types'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import { parseManualCheck } from '../src/main/poe2/manual-check'
import { evaluateItemVerdict } from '../src/main/poe2/item-verdict'

function equipment(name: string, mods: string, itemClass = 'Boots', base = 'Rawhide Boots') {
  const item = parsePoe2Clipboard([
    'Item Class: ' + itemClass, 'Rarity: Rare', name, base, '--------',
    'Item Level: 73', '--------', mods
  ].join('\n'))
  if (item?.kind !== 'equipment') throw new Error('Expected equipment')
  return item
}

function checked(id: string, item: ParsedEquipment): BubblePayload {
  return {
    id, kind: 'equipment', verdict: evaluateItemVerdict(item),
    side: 'right', at: 1000, source: 'ctrl-c'
  }
}

function pasted(id: string, copied: ParsedEquipment) {
  return {
    id, kind: 'inlay', copied, hint: { name: copied.name, caption: copied.itemClass },
    side: 'right', at: 2000, source: 'paste'
  } as const
}

const first = equipment('Dusk Track', '+72 to maximum Life\n30% increased Movement Speed')
const second = equipment('Rune March', '+90 to maximum Life\n25% increased Movement Speed')
const pair = [pasted('new', second), checked('old', first)]

function trade(recentChecks: BubblePayload[]) {
  const state = {
    settings: DEFAULT_SETTINGS, character: DEFAULT_CHARACTER, ee2: { config: null },
    game: { running: false }, gameData: { ready: false, kinds: {} }, library: [], recentChecks
  } as unknown as AppState
  return renderToStaticMarkup(h(Trade, { state }))
}

it('offers drop comparison alongside paste and listing tools before following a guide', () => {
  const journal = trade(pair)
  expect(journal).toContain('Compare drops')
  expect(journal).toContain('Paste item')
  expect(journal).toContain('Compare listings')
})

it('guides players to copy or paste identified gear when there is no eligible equipment', () => {
  const guidance = /copy or paste.*identified.*same slot/i
  expect(trade([])).toMatch(guidance)
  expect(trade([
    { ...pasted('hover', first), source: 'hover' },
    pasted('unknown', { ...second, unidentified: true }),
    pasted('unplaced', { ...second, slotCandidates: [] }),
    { ...pasted('orb', second), copied: undefined }
  ])).toMatch(guidance)
  expect(trade(pair)).not.toMatch(guidance)
})

describe('pairing recent checks', () => {
  const helmet = checked('helm', equipment('Soul Ward', '+61 to maximum Life', 'Helmets', 'Iron Mask'))
  const history = [helmet, ...pair]

  it('preselects the latest compatible pair, with the older drop as A, even if a newer slot is unmatched', () => {
    const view = compareDrops(history)
    expect(view).toMatchObject({ a: { id: 'old' }, b: { id: 'new' }, slot: 'Boots' })
    expect(view.alternatives.map(drop => drop.id)).toEqual(['new'])
    expect(compareDrops(history, { a: 'new' })).toMatchObject({ a: { id: 'new' }, b: { id: 'old' } })
  })

  it('never substitutes another item for an incompatible pair or a comparison with itself', () => {
    for (const b of ['helm', 'old']) {
      const view = compareDrops(history, { a: 'old', b })
      expect(view.b).toBeUndefined()
      expect(view.rows).toEqual([])
    }
    expect(compareDrops([helmet, pair[0]]).alternatives).toEqual([])
  })

  it('collapses the same item copied twice even if its price, line order or clipboard source changed', () => {
    const listed = equipment('Dusk Track', '30% increased Movement Speed\n+72 to maximum Life\n--------\nNote: ~price 1 exalted')
    const view = compareDrops([pasted('listed', listed), checked('again', first)])
    expect(view.drops.map(drop => drop.id)).toEqual(['listed'])
    expect(view.b).toBeUndefined()
    const rerolled = equipment('Dusk Track', '+73 to maximum Life\n30% increased Movement Speed')
    expect(compareDrops([pasted('rerolled', rerolled), checked('again', first)]).b?.id).toBe('rerolled')
  })

  it('discards a cleared or evicted selection even when another matching pair is available', () => {
    const choice = { a: 'old', b: 'new' }
    for (const remaining of [[], [pair[0], checked('replacement', first)], [pair[1], pasted('other', second)]]) {
      expect(compareDrops(remaining, choice)).toMatchObject({ stale: true, rows: [], onlyA: [], onlyB: [] })
    }
  })

  it('keeps an open pair stable if a repeated copy arrives before the original check leaves history', () => {
    const view = compareDrops([pasted('rechecked', first), ...pair], { a: 'old', b: 'new' })
    expect(view).toMatchObject({ a: { id: 'old' }, b: { id: 'new' }, stale: false })
    expect(view.drops).toHaveLength(2)
  })

  it('collapses duplicate defence values even if the copied property order changes', () => {
    const a = equipment('Dusk Track', 'Evasion Rating: 300\nArmour: 100')
    const b = equipment('Dusk Track', 'Armour: 100\nEvasion Rating: 300')
    expect(compareDrops([pasted('other', a), checked('old', b)]).drops).toHaveLength(1)
  })

  it('requires a specific shared ring slot regardless of the slots scored against a guide', () => {
    const rings = [
      checked('ruby', equipment('Dusk Hold', '+71 to maximum Life', 'Rings', 'Ruby Ring')),
      checked('opal', equipment('Gale Seal', '+51 to maximum Life', 'Rings', 'Opal Ring'))
    ]
    expect(compareDrops(rings)).toMatchObject({ slots: ['Ring', 'Ring2'], rows: [] })
    expect(compareDrops(rings, { slot: 'Ring2' })).toMatchObject({
      slot: 'Ring2', rows: [{ label: 'Maximum life', delta: 20 }]
    })
    expect(compareDrops(rings, { slot: 'Weapon2' }).rows).toEqual([])
  })

  it('intersects the exact shared weapon sets and hands', () => {
    const weapons = [
      pasted('shield', equipment('Soul Wall', '+10 to Strength', 'Shields', 'Tower Shield')),
      checked('mace', equipment('Skull Breaker', '+15 to Strength', 'One Hand Maces', 'Club'))
    ]
    expect(compareDrops(weapons)).toMatchObject({ slots: ['Offhand', 'Offhand2'], rows: [] })
    expect(compareDrops(weapons, { slot: 'Weapon' }).rows).toEqual([])
    expect(compareDrops(weapons, { slot: 'Offhand2' }).rows).toContainEqual(
      expect.objectContaining({ label: 'Strength', delta: -5 })
    )
  })
})

describe('item measures', () => {
  it('subtracts A from B and reverses each signed change on swap', () => {
    expect(compareDrops(pair).rows).toEqual([
      { label: 'Maximum life', before: 72, after: 90, delta: 18 },
      { label: 'Movement speed', before: 30, after: 25, delta: -5, unit: '%' }
    ])
    expect(compareDrops(pair, { a: 'new', b: 'old' }).rows).toEqual([
      { label: 'Maximum life', before: 90, after: 72, delta: -18 },
      { label: 'Movement speed', before: 25, after: 30, delta: 5, unit: '%' }
    ])
  })

  it('keeps one-sided readings, unknown rolls and conditional lines out of change calculations', () => {
    const incomplete = equipment('Shade March', [
      '+# to maximum Life', '+19% to Cold Resistance while moving', '+5 to Dexterity'
    ].join('\n'))
    const view = compareDrops([pasted('incomplete', incomplete), pair[1]])
    expect(view.rows).toEqual([
      { label: 'Maximum life', before: 72 },
      { label: 'Movement speed', before: 30, unit: '%' },
      { label: 'Dexterity', after: 5 }
    ])
    expect(view.onlyB).toContainEqual({ source: 'Explicit', text: '+19% to Cold Resistance while moving' })
    expect(view.onlyB).toContainEqual({ source: 'Explicit', text: '+# to maximum Life' })
  })

  it('uses the parsed roll once, including implicit and rune bonuses, and respects actual zero', () => {
    const old = equipment('Dusk Track', '+10% to all Elemental Resistances (implicit)\n-10% to Cold Resistance')
    const next = equipment('Rune March', '+7% to Cold Resistance (rune)\n+10% to Cold Resistance')
    const view = compareDrops([pasted('next', next), checked('old', old)])
    expect(view.rows).toContainEqual({ label: 'Cold res.', before: 0, after: 17, delta: 17, unit: '%' })
    expect(view.onlyB).toContainEqual({ source: 'Rune', text: '+7% to Cold Resistance' })
  })

  it('matches identical modifiers once per source and retains each different copied line', () => {
    const life = '+55 to maximum Life'
    const speed = '15% increased Movement Speed'
    const old = equipment('Dusk Track', [life, life, speed + ' (fractured)'].join('\n'))
    const next = equipment('Rune March', [speed, life].join('\n'))
    const view = compareDrops([pasted('next', next), checked('old', old)])
    expect(view.onlyA).toEqual([
      { source: 'Explicit', text: life }, { source: 'Fractured', text: speed }
    ])
    expect(view.onlyB).toEqual([{ source: 'Explicit', text: speed }])
  })

  it('preserves precise weapon readings and never turns missing critical chance into zero', () => {
    const weapon = (name: string, aps: string) =>
      equipment(name, 'Physical Damage: 10-30\nAttacks per Second: ' + aps, 'Bows', 'Shortbow')
    const old = weapon('Death Wind', '1.30\nCritical Hit Chance: 5.5%')
    const next = weapon('Rune Wind', '1.45')
    const view = compareDrops([pasted('next', next), checked('old', old)], { slot: 'Weapon2' })
    expect(view.rows).toContainEqual({ label: 'Weapon DPS', before: 26, after: 29, delta: 3 })
    expect(view.rows).toContainEqual({ label: 'Attacks / sec', before: 1.3, after: 1.45, delta: 0.15 })
    expect(view.rows).toContainEqual({ label: 'Weapon crit', before: 5.5, unit: '%' })
  })
})

describe('manual paste evidence', () => {
  function paste(name: string, lines: string, kind = 'Boots', base = 'Rawhide Boots') {
    const parsed = parseManualCheck([
      'Item Class: ' + kind, 'Rarity: Rare', name, base, '--------',
      'Item Level: 73', '--------', lines
    ].join('\n'), 'Standard')
    if (!parsed.ok || parsed.item.kind !== 'equipment') throw new Error('Expected pasted equipment')
    return pasted(name, parsed.item)
  }

  const bow = (name: string, elemental: string) => paste(name, [
    'Physical Damage: 20-40', 'Elemental Damage: ' + elemental, 'Attacks per Second: 1.50'
  ].join('\n'), 'Bows', 'Shortbow')

  it('withholds unread defence properties across goals and both directions of a saved comparison', () => {
    const old = paste('Dusk Track', 'Energy Shield: 1?\nArmour: 15 (augmented)')
    const next = paste('Rune March', 'Energy Shield: 21 (augmented)\nArmour: 22')
    expect(compareDrops([next, old]).rows).toEqual([
      { label: 'Energy shield', after: 21 }, { label: 'Armour', before: 15, after: 22, delta: 7 }
    ])
    const es = { id: 'hunt:energyShield', statKey: 'filters.armour_filters.es', label: 'Total energy shield',
      min: 15, required: false, rank: 1 }
    const result = evaluateItemVerdict(old.copied, undefined, { goals: () => [es], equipped: { Boots: next.copied } })
    expect(result.comparison.goals?.[0].value).toBeUndefined()
    expect(result.comparison.rows).toEqual([{ label: 'Armour', before: 22, after: 15, delta: -7 }])
    expect(result.deltas?.esDelta).toBeUndefined()
    const reverse = evaluateItemVerdict(next.copied, undefined, { equipped: { Boots: old.copied } })
    expect(reverse.deltas?.esDelta).toBeUndefined()
    expect(reverse.comparison.rows).toEqual([{ label: 'Armour', before: 15, after: 22, delta: 7 }])
  })

  it('uses only complete weapon components for the saved comparison', () => {
    const old = bow('Death Wind', '5-10, #-#').copied
    const next = bow('Rune Wind', '20-30').copied
    const result = evaluateItemVerdict(next, undefined, { equipped: { Weapon: old } })
    expect(result.comparison.rows).toEqual([])
    expect(result.deltas?.dpsDeltaPct).toBeUndefined()
  })

  it('keeps a partially parsed defence out of the character total, including legacy saved gear', () => {
    const known = paste('Dusk Track', 'Energy Shield: 21\nArmour: 15').copied
    const unknown = { ...paste('Rune March', 'Energy Shield: 1?\nArmour: 22').copied,
      defences: { energyShield: 1, armour: 22 } }
    const totals = equippedStats({ Boots: known, Gloves: unknown })
    expect(totals.energyShield).toBeUndefined()
    expect(totals.armour).toBe(37)
  })

  it('rejects numeric prefixes of unread armour, evasion, block, Spirit and critical chance', () => {
    const old = paste('Dusk Track', 'Armour: 5?\nEvasion Rating: 2O\nChance to Block: 1%?\nSpirit: 1?')
    const next = paste('Rune March', 'Armour: 25\nEvasion Rating: 40\nChance to Block: 5%\nSpirit: 9')
    expect(compareDrops([next, old]).rows).toEqual([
      { label: 'Spirit', after: 9 }, { label: 'Armour', after: 25 },
      { label: 'Evasion', after: 40 }, { label: 'Block', after: 5, unit: '%' }
    ])
    const oldBow = bow('Death Wind', '5-10\nCritical Hit Chance: 1%?')
    const nextBow = bow('Rune Wind', '20-30\nCritical Hit Chance: 5%')
    expect(compareDrops([nextBow, oldBow], { slot: 'Weapon' }).rows).toContainEqual({ label: 'Weapon crit', after: 5, unit: '%' })
  })

  it('withholds a partial life total when a second source has an unread roll', () => {
    const old = paste('Dusk Track', '+55 to maximum Life\n+# to maximum Life (rune)\n+5 to Strength')
    const next = paste('Rune March', '+70 to maximum Life\n+7 to Strength')
    const view = compareDrops([next, old])
    expect(view.rows).toEqual([
      { label: 'Maximum life', after: 70 },
      { label: 'Strength', before: 5, after: 7, delta: 2 }
    ])
    expect(view.onlyA).toContainEqual({ source: 'Rune', text: '+# to maximum Life' })
    expect(compareDrops([old, next]).rows).toContainEqual({ label: 'Maximum life', before: 70 })
  })

  it('withholds just the affected totals across combined rolls and skill categories', () => {
    const old = paste('Dusk Track', [
      '+10% to all Elemental Resistances', '+#% to Cold and Fire Resistances (implicit)',
      '+5 to all Attributes', '+? to Strength (fractured)', '+10 to Spirit',
      '+2 to Level of all Spell Skills', '+# to Level of all Spell Skills (rune)'
    ].join('\n'))
    const next = paste('Rune March', [
      '+15% to all Elemental Resistances', '+8 to all Attributes', '+15 to Spirit',
      '+3 to Level of all Spell Skills'
    ].join('\n'))
    expect(compareDrops([next, old]).rows).toEqual(expect.arrayContaining([
      { label: 'Cold res.', after: 15, unit: '%' }, { label: 'Fire res.', after: 15, unit: '%' },
      { label: 'Lightning res.', before: 10, after: 15, delta: 5, unit: '%' },
      { label: 'Strength', after: 8 }, { label: 'Spell skills', after: 3 },
      { label: 'Spirit', before: 10, after: 15, delta: 5 }
    ]))
  })

  it.each(['#-#', '5-10 (augmented), #-#', '5-'])('withholds incomplete weapon DPS for %s', elemental => {
    const view = compareDrops([bow('Rune Wind', '20-30'), bow('Death Wind', elemental)], { slot: 'Weapon' })
    expect(view.rows).toContainEqual({ label: 'Weapon DPS', after: 82.5 })
    expect(view.rows).toContainEqual({ label: 'Elemental DPS', after: 37.5 })
    expect(view.rows).toContainEqual({ label: 'Physical DPS', before: 45, after: 45, delta: 0 })
  })

  it('collapses the same mace under equivalent class labels', () => {
    const mace = (kind: string) => paste('Skull Breaker', '+10 to Strength', kind, 'Club')
    const view = compareDrops([mace('One Hand Maces'), { ...mace('One-Hand Maces'), id: 'second' }])
    expect(view.drops).toHaveLength(1)
    expect(view.b).toBeUndefined()
  })

  it('distinguishes a measured zero socket count from a missing or unread count', () => {
    const next = paste('Rune March', 'Sockets: S')
    expect(compareDrops([next, paste('Dusk Track', 'Sockets: 0')]).rows).toEqual([
      { label: 'Sockets', before: 0, after: 1, delta: 1 }
    ])
    for (const lines of ['Sockets: ???', 'Sockets: S #', 'Armour: 100']) {
      expect(compareDrops([next, paste('Dusk Track', lines)]).rows).toContainEqual({ label: 'Sockets', after: 1 })
    }
  })

  it('distinguishes an explicit zero damage range from a missing property', () => {
    const next = bow('Rune Wind', '20-30 (augmented), 4-6 (augmented)')
    const previous = bow('Death Wind', '0-0')
    const view = compareDrops([next, previous], { slot: 'Weapon2' })
    expect(view.rows).toContainEqual({ label: 'Elemental DPS', before: 0, after: 45, delta: 45 })
    expect(view.rows).toContainEqual({ label: 'Weapon DPS', before: 45, after: 90, delta: 45 })
    expect(view.rows.find(row => row.label === 'Chaos DPS')).toBeUndefined()
  })

  it('accepts consecutive damage type and augmentation annotations without losing the full range', () => {
    const old = bow('Dusk Wind', '5-10 (Fire) (augmented), 5-10 (Cold)')
    const next = bow('Rune Wind', '20-30')
    expect(compareDrops([next, old], { slot: 'Weapon' }).rows)
      .toContainEqual({ label: 'Elemental DPS', before: 22.5, after: 37.5, delta: 15 })
  })

  it('preserves a genuine zero even when every listed damage range is zero', () => {
    const old = paste('Death Wind', 'Elemental Damage: 0-0\nAttacks per Second: 1.50', 'Bows', 'Shortbow')
    const view = compareDrops([bow('Rune Wind', '20-30'), old], { slot: 'Weapon' })
    expect(view.rows).toContainEqual({ label: 'Elemental DPS', before: 0, after: 37.5, delta: 37.5 })
    expect(view.rows).toContainEqual({ label: 'Weapon DPS', before: 0, after: 82.5, delta: 82.5 })
  })

  it('preserves zero physical DPS when an unread elemental range obscures the total', () => {
    const old = paste('Death Wind', [
      'Physical Damage: 0-0', 'Elemental Damage: #-#', 'Attacks per Second: 1.50'
    ].join('\n'), 'Bows', 'Shortbow')
    const next = paste('Rune Wind', 'Physical Damage: 20-40\nAttacks per Second: 1.50', 'Bows', 'Shortbow')
    const { rows } = compareDrops([next, old], { slot: 'Weapon' })
    expect(rows).toContainEqual({ label: 'Physical DPS', before: 0, after: 45, delta: 45 })
    expect(rows).toContainEqual({ label: 'Weapon DPS', after: 45 })
    expect(rows.find(row => row.label === 'Elemental DPS')).toBeUndefined()
  })
})

describe('drop comparison in the journal', () => {
  const render = (checks: BubblePayload[]) => renderToStaticMarkup(h(DropComparison, { checks }))

  it('provides labelled controls and shows each signed change against the selected baseline', () => {
    const html = render(pair)
    expect(html).toContain('aria-label="Drop A"')
    expect(html).toContain('aria-label="Drop B"')
    expect(html).toContain('Swap')
    expect(html).toContain('B − A')
    expect(html).toContain('+18')
    expect(html).toContain('−5%')
    expect(html).toContain('Pasted')
    expect(html).toContain('Copied')
    expect(html).not.toMatch(/build fit|asking price|character DPS|equip to/i)
  })

  it('offers both ring slots before showing any changes', () => {
    const html = render([
      pasted('onyx', equipment('Dusk Hold', '+71 to maximum Life', 'Rings', 'Ruby Ring')),
      pasted('opal', equipment('Gale Seal', '+51 to maximum Life', 'Rings', 'Opal Ring'))
    ])
    expect(html).toContain('Ring 1')
    expect(html).toContain('Ring 2')
    expect(html).not.toContain('+20')
  })

  it('keeps long item names readable and shows the original differing lines without listing notes', () => {
    const name = 'Shackles of the ' + 'Forgotten'.repeat(22)
    const lone = equipment(name, '+11 to Spirit (fractured)\n--------\nNote: ~price 9 exalted')
    const html = render([pasted('lone', lone), pair[1]])
    expect(html).toContain(name)
    expect(html).toContain('Fractured')
    expect(html).toContain('+11 to Spirit')
    expect(html).toContain('—')
    expect(html).not.toMatch(/~price|9 exalted|−72|−30%/)
  })

  it('keeps roll evidence readable if a legacy check lacks a usable time', () => {
    const html = render([{ ...pair[0], at: NaN }, pair[1]])
    expect(html).toContain('+18')
    expect(html).not.toMatch(/Invalid Date|NaN/)
  })
})
