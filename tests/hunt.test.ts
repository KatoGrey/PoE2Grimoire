import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Paperdoll } from '@r/views/build/Paperdoll'
import { portableSettings } from '../src/main/backup'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { normalizeSettings, patchHunt, patchSettings } from '../src/main/settings'
import { matchesPriorityStat } from '../src/main/poe2/item-verdict'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import { huntPriorities, setSlotGoals, type HuntPatch } from '@shared/hunt'
import type { ParsedEquipment } from '@shared/poe2-types'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type LibraryEntry } from '@shared/types'

const key = 'guide:stormweaver'
const life = { key, variant: 0, slot: 'Gloves', metric: 'life', min: 80 } as const

describe('personal goals in local settings', () => {
  it('keeps valid goals through unrelated edits and JSON reloads, outside portable settings', () => {
    const saved = patchSettings(DEFAULT_SETTINGS, { hunt: [life] })
    const next = patchSettings(saved, { panelWidth: 450 })
    const loaded = normalizeSettings(JSON.parse(JSON.stringify(next)))
    expect(loaded.hunt).toEqual([life])
    expect(portableSettings(loaded)).not.toHaveProperty('hunt')
    expect(patchSettings(loaded, { hunt: [] }).hunt).toBeUndefined()
    expect(DEFAULT_SETTINGS.hunt).toBeUndefined()
  })

  it('drops malformed entries and untrusted labels without filling up a slot', () => {
    const hunt = [
      null, false, [], {},
      ...['', '  ', 'guide:', 'bad\nkey', 'x'.repeat(1025), 42].map(key => ({ ...life, key })),
      ...[-1, 1.5, NaN, '0', 1e30].map(variant => ({ ...life, variant })),
      ...['', 'Ring3', '__proto__', 7].map(slot => ({ ...life, slot })),
      ...['', 'rarity?', 'constructor', 'toString', ['life']].map(metric => ({ ...life, metric })),
      ...[null, undefined, -1, 0, 1.5, 100000, Infinity, NaN, '100'].map(min => ({ ...life, min })),
      { ...life, label: 'Fake goal', required: true, statKey: 'other' }
    ]
    expect(normalizeSettings({ hunt }).hunt).toEqual([life])
    expect(normalizeSettings({ hunt: { 0: life } }).hunt).toBeUndefined()
  })

  it('keeps the first three distinct measurements separately for each slot', () => {
    const attack = { ...life, metric: 'attack', min: 15 }
    const chaos = { ...life, metric: 'chaos', min: 20 }
    const boots = { ...life, slot: 'Boots' }
    const hunt = [life, { ...life, min: 60 }, attack, chaos, { ...life, metric: 'mana' }, boots]
    expect(normalizeSettings({ hunt }).hunt).toEqual([life, attack, chaos, boots])
  })

  it('rejects impossible item totals but accepts both weapon and shield properties on off-hands', () => {
    const first = { ...life, slot: 'Offhand2', metric: 'dps' }
    const second = { ...first, metric: 'block', min: 25 }
    const hunt = [
      { ...life, metric: 'dps' }, { ...life, slot: 'Ring2', metric: 'armour' },
      { ...life, slot: 'Weapon', metric: 'block' }, first, second
    ]
    expect(normalizeSettings({ hunt }).hunt).toEqual([first, second])
  })
})

describe('exact guide, variant and slot', () => {
  it('applies two removals from one stale view without reviving the first slot', () => {
    const build = { key, plannerId: 'map123', variant: 0 }
    const gloves = { ...life, ...build }
    const boots = { ...gloves, slot: 'Boots' }
    const other = { ...gloves, slot: 'Ring2' }
    const before = normalizeSettings({ hunt: [gloves, boots, other] })
    const first: HuntPatch = { ...build, slot: 'Gloves', goals: [] }
    const second: HuntPatch = { ...build, slot: 'Boots', goals: [] }
    const removed = patchHunt(before, first)
    const latest = patchSettings(removed, { panelWidth: 500 })
    const after = patchHunt(latest, second)
    expect(removed.hunt).toEqual([boots, other])
    expect(after.hunt).toEqual([other])
    expect(after.panelWidth).toBe(500)
    expect(before.hunt).toEqual([gloves, boots, other])
    expect(patchHunt(after, { ...build, slot: 'Ring2', goals: [] }).hunt).toBeUndefined()
  })

  it('validates the entire slot edit before replacing any goals', () => {
    const before = normalizeSettings({ hunt: [life] })
    const edit = { key, variant: 0, slot: 'Gloves', goals: [{ metric: 'attack', min: 15 }] }
    for (const bad of [
      null, {}, { ...edit, slot: 'Rings' }, { ...edit, variant: -1, goals: [] },
      { ...edit, plannerId: '' }, { ...edit, goals: null }, { ...edit, goals: [null] },
      { ...edit, goals: [life, life] }, { ...edit, goals: [life, { metric: 'attack', min: -1 }] },
      { ...edit, goals: ['life', 'strength', 'fire', 'cold'].map(metric => ({ metric, min: 10 })) }
    ]) expect(() => patchHunt(before, bad as HuntPatch)).toThrow('Invalid personal gear goal')
    expect(before.hunt).toEqual([life])
  })

  it('builds a new slot edit from the outer planner and slot, ignoring stale row identity', () => {
    const original = { ...life, plannerId: 'old123' }
    const target = { key, plannerId: 'new123', variant: 0, slot: 'Gloves' } as const
    const edited = patchHunt(normalizeSettings({ hunt: [original] }), { ...target, goals: [original] })
    expect(edited.hunt).toEqual([original, { ...life, plannerId: 'new123' }])
  })

  it('preserves separate goals when a refreshed guide replaces its planner at the same index', () => {
    const original = { ...life, plannerId: 'old123' }
    const replacement = { ...life, plannerId: 'new123', min: 120 }
    const first = normalizeSettings({ hunt: [original] })
    expect(huntPriorities(first, key, 0, 'Gloves', 'new123')).toEqual([])
    expect(huntPriorities(first, key, 0, 'Gloves')).toEqual([])
    const reloaded = normalizeSettings(JSON.parse(JSON.stringify({ hunt: [original, replacement, life] })))
    expect(huntPriorities(reloaded, key, 0, 'Gloves', 'new123')).toMatchObject([{ min: 120 }])
    expect(huntPriorities(reloaded, key, 0, 'Gloves', 'old123')).toMatchObject([{ min: 80 }])
    expect(setSlotGoals(reloaded, replacement, [])).toEqual([original, life])
  })

  it('never treats invalid planner references as plannerless goals', () => {
    const hunt = [null, '', '  ', 1, 'a:b', 'a\nb'].map(plannerId => ({ ...life, plannerId }))
    expect(normalizeSettings({ hunt }).hunt).toBeUndefined()
  })

  it('keeps ring sides and weapon sets separate, even across profiles of one build', () => {
    const settings = normalizeSettings({ hunt: [
      { ...life, key: 'planner:abcd', slot: 'Ring' },
      { ...life, variant: 2, slot: 'Ring' },
      { ...life, slot: 'Ring2' },
      { ...life, slot: 'Weapon2', metric: 'spell', min: 90 },
      { ...life, slot: 'Weapon2', metric: 'cast', min: 20 }
    ] })
    expect(huntPriorities(DEFAULT_SETTINGS, key, 0, 'Ring')).toEqual([])
    expect(huntPriorities(settings, key, 0, 'Ring')).toEqual([])
    expect(huntPriorities(settings, key, 0, 'Weapon')).toEqual([])
    expect(huntPriorities(settings, key, 0, 'Ring2')).toMatchObject([{ label: 'Maximum life', min: 80 }])
    expect(huntPriorities(settings, key, 0, 'Weapon2')).toMatchObject([
      { label: 'Spell damage', required: false, rank: 1, min: 90 },
      { label: 'Cast speed', required: false, rank: 2, min: 20 }
    ])
  })

  it('replaces or resets one slot without mutating other profiles or the original list', () => {
    const target = { key, variant: 0, slot: 'Gloves' } as const
    const other = [{ ...life, key: 'pob2:abc123' }, { ...life, variant: 3 }, { ...life, slot: 'Boots' }]
    const initial = normalizeSettings({ hunt: [life, ...other] })
    const hunt = setSlotGoals(initial, target, [{ metric: 'life', min: 120 }])
    const edited = patchSettings(initial, { hunt })
    expect(huntPriorities(edited, key, 0, 'Gloves')).toMatchObject([{ min: 120 }])
    expect(initial.hunt).toEqual([life, ...other])
    expect(setSlotGoals(edited, target, [])).toEqual(other)
  })
})

describe('personal minimums use the item checker', () => {
  it('counts only unconditional, flat bonuses and respects skill categories', () => {
    const item = parsePoe2Clipboard([
      'Item Class: Amulets', 'Rarity: Rare', 'Storm Star', 'Gold Amulet', '--------',
      'Item Level: 72', '--------', '+79 to maximum Life', '15% increased maximum Life',
      '+30 to maximum Life while stationary', '+1 to Level of all Skills',
      '+2 to Level of all Lightning Spell Skills', '+21% to Fire Resistance', '+9% to all Elemental Resistances',
      '+3% to maximum Fire Resistance', '+10 to all Attributes', '+3 to Strength and Dexterity'
    ].join('\n')) as ParsedEquipment
    const matches = (metric: string, min: number) => {
      const settings = normalizeSettings({ hunt: [{ key, variant: 1, slot: 'Amulet', metric, min }] })
      const [goal] = huntPriorities(settings, key, 1, 'Amulet')
      return matchesPriorityStat(goal, item, item.explicits)
    }
    expect(matches('life', 79)).toBe(true)
    expect(matches('life', 80)).toBe(false)
    expect(matches('lightningSpellSkills', 3)).toBe(true)
    expect(matches('spellSkills', 2)).toBe(false)
    expect(matches('fire', 30)).toBe(true)
    expect(matches('fire', 31)).toBe(false)
    expect(matches('strength', 13)).toBe(true)
    expect(matches('intelligence', 13)).toBe(false)
  })

  it('tests final item properties and keeps speed, block and DPS units distinct', () => {
    const shield = parsePoe2Clipboard([
      'Item Class: Shields', 'Rarity: Rare', 'Oath Guard', 'Crest Shield', '--------',
      'Armour: 274 (augmented)', 'Energy Shield: 91 (augmented)', 'Chance to Block: 26%',
      '--------', 'Item Level: 72', '--------', '41% increased Armour and Energy Shield'
    ].join('\n')) as ParsedEquipment
    const weapon = parsePoe2Clipboard([
      'Item Class: One Hand Maces', 'Rarity: Rare', 'Cinder', 'Stone Mace', '--------',
      'Physical Damage: 20-30', 'Chaos Damage: 2-8', 'Attacks per Second: 2.00',
      '--------', 'Item Level: 70', '--------', '7% increased Attack Speed', '15% increased Cast Speed'
    ].join('\n')) as ParsedEquipment
    const hits = (item: ParsedEquipment, targets: Record<string, number>) => {
      const hunt = Object.entries(targets).map(([metric, min]) => ({ key, variant: 0, slot: 'Offhand', metric, min }))
      return huntPriorities(normalizeSettings({ hunt }), key, 0, 'Offhand')
        .map(goal => matchesPriorityStat(goal, item, item.explicits))
    }
    expect(hits(shield, { armour: 274, energyShield: 92, block: 26 })).toEqual([true, false, true])
    expect(hits(weapon, { dps: 60, pdps: 51, chaosDps: 10 })).toEqual([true, false, true])
    expect(hits(weapon, { attack: 8, cast: 15, movement: 1 })).toEqual([false, true, false])
  })
})

describe('Gear editor', () => {
  const entry: LibraryEntry = {
    key, variant: 0, title: 'Stormweaver', hasBuild: true, tags: [], url: '', variants: [],
    checkedGems: {}, checkedGear: {}, notes: '', addedAt: 1, capturedAt: 1
  }
  const sheet = buildPoe2Sheet({
    key, title: entry.title, source: 'import', url: '', capturedAt: 1, tags: [], toc: [],
    profile: { id: 'profile', name: 'Plan', data: { items: {}, profiles: [{ name: 'Early' }, { name: 'Maps' }] } }
  }, 1, createGameDataLookup({}), 70)
  const render = (hunt: unknown[]) => renderToStaticMarkup(createElement(Paperdoll, {
    entry, sheet, character: DEFAULT_CHARACTER, settings: normalizeSettings({ hunt }), following: false
  }))

  it('offers slots even in a guide without equipment, without adding checklist entries', () => {
    const html = render([
      { ...life, plannerId: 'profile', variant: 1, metric: 'attack', min: 15 },
      { ...life, plannerId: 'previous', variant: 1 },
      { ...life, plannerId: 'profile', variant: 0 }
    ])
    expect(html).toContain('Personal goals')
    expect(html).toContain('Ring 2')
    expect(html).toContain('Weapon II')
    expect(html).toContain('15%')
    expect(html).toContain('Edit Attack speed')
    expect(html).not.toContain('Edit Maximum life')
    expect(html).toContain('Total energy shield')
    expect(html).not.toContain('Weapon DPS')
    expect(html).toContain('Add goal')
    expect(html).not.toContain('Mark Gloves acquired')
  })

  it('allows edits and removal, but no fourth goal for a full slot', () => {
    const html = render(['life', 'fire', 'strength'].map(metric => ({ ...life, metric, plannerId: 'profile', variant: 1 })))
    expect(html).toContain('Edit Maximum life')
    expect(html).toContain('Remove Fire resistance')
    expect(html).toContain('Reset slot')
    expect(html).not.toContain('Add goal')
  })
})
