import { describe, expect, it } from 'vitest'
import { magicBase, gearHint, readGearTooltip, type GearContext } from '../src/main/live/field-read'
import type { TextLine } from '../src/main/live/hover'
import { evaluateItemVerdict, matchesPriorityStat } from '../src/main/poe2/item-verdict'
import type { ParsedEquipment, Poe2GearItem, PriorityStat } from '../src/shared/poe2-types'

const title: TextLine = { text: 'TORN GLOVES', x: 885, y: 97, width: 260, height: 32 }
function body(...texts: string[]): TextLine[] {
  return texts.map((text, i) => ({ text, x: 815, width: 400, height: 28, y: 170 + 46 * i }))
}
// Windows recognition on a real small-caps tooltip drops the initial L and I.
const gloves = body('GLOVES', 'ENERGY SHIELD: 10', 'REQUIRES: LEVEL 16', '+10% TO FIRE RESISTANCE',
  '+2 TO EVEL OF ALL MELEE SKILLS', '15% NCREASED ENERGY SHIELD', '+23 TO ACCURACY RATING',
  '+22 TO MAXIMUM LIFE', '10% INCREASED CRITICAL HIT CHANCE', '+10% TO LIGHTNING RESISTANCE')
const target: Poe2GearItem = {
  name: 'Vaal Mitts', slot: 'Gloves', slotLabel: 'Gloves', rarity: 'rare', implicits: [], explicits: [],
  enchants: [], runes: [], sockets: 0, priority: { required: [], optional: [] }
}
const base = { name: 'Torn Gloves', itemClass: 'Gloves', icon: 'gloves.webp' }
const goal = (id: string, label: string, min: number): PriorityStat => ({
  id: 'hunt:' + id, label, min, rank: 1, required: false
})
const goals = [goal('life', 'Maximum life', 30), goal('meleeSkills', 'Level of all melee skills', 2),
  goal('cold', 'Cold resistance', 15)]
const gear: ParsedEquipment = { name: 'Old', kind: 'equipment', baseType: 'Torn Gloves', raw: '',
  itemClass: 'Gloves', rarity: 'rare', slotCandidates: ['Gloves'], requirements: {}, sockets: 0, corrupted: false,
  explicits: ['+15 to maximum Life', '+8% to Cold Resistance', '+20% to Fire Resistance'],
  implicits: [], runes: [], enchants: [], fractured: [], desecrated: [] }
const ctx: GearContext = { gear: [target], cloud: false }

describe('screen measurements', () => {
  it('shows useful values without a stat list and separates printed ES from the local increase', () => {
    const hint = gearHint(base, title, gloves, ctx)!
    expect(hint.name).toBe('Torn Gloves')
    expect(hint.caption).toContain('Vaal Mitts')
    expect(hint.field?.rows.map(r => [r.label, r.value])).toEqual(expect.arrayContaining([
      ['Fire res.', 10], ['Melee skills', 2], ['Energy shield', 10], ['Increased ES', 15],
      ['Accuracy', 23], ['Maximum life', 22], ['Crit chance', 10], ['Lightning res.', 10]
    ]))
    expect(hint.field?.rows).toHaveLength(8)
    expect(hint.field?.guide).toEqual([])
    expect(hint.tone).toBeUndefined()
  })

  it('never invents lost digits, assumes unread stats are zero or merges with the next column', () => {
    const lines = body('TO MAXIMUM LIFE', 't23 TO ACCURACY RATING', '+2 TO LEVEL OF ALL MELEE SKILLS',
      '10% increased Critical Hit Chance', 'Gain 5 Life per Enemy Killed')
    const adjacent = body('+100 to maximum Life', '+45% to Cold Resistance').map(l => ({ ...l, x: l.x + 450 }))
    const hint = gearHint(base, title, [...lines, ...adjacent, { ...gloves[3], y: 795 }], {
      ...ctx, equipped: { Gloves: gear }, goals: () => goals
    })!
    expect(hint.field?.rows.map(r => r.label)).toEqual(['Melee skills', 'Crit chance'])
    expect(hint.field?.incomplete).toBe(true)
    expect(hint.field?.goals.map(g => g.value)).toEqual([undefined, 2, undefined])
    expect(hint.field?.rows.every(r => r.delta === undefined)).toBe(true)
    expect(JSON.stringify(hint)).not.toMatch(/missing|sell|upgrade|t23|Gain 5/i)
  })

  it('shows personal thresholds separately and deltas only for values present in both items', () => {
    const field = gearHint(base, title, gloves, { ...ctx, goals: () => goals, equipped: { Gloves: gear } })!.field!
    expect(field.goals.map(g => [g.value, g.min, g.met])).toEqual([[22, 30, false], [2, 2, true], [undefined, 15, false]])
    expect(field.rows.find(r => r.label === 'Maximum life')?.delta).toBe(7)
    expect(field.rows.find(r => r.label === 'Fire res.')?.delta).toBe(-10)
    expect(field.rows.find(r => r.label === 'Lightning res.')?.delta).toBeUndefined()
    expect(field.rows.some(r => r.label === 'Cold res.')).toBe(false)
  })

  it('keeps conditional and wrapped modifiers from producing false matches', () => {
    const complex = body('+31 to maximum Life while on Full Mana', '+35% to Cold Resistance',
      'while affected by a Herald', '+2 to Level of all Lightning', 'Spell Skills', '25% increased Attack Speed')
    const r = readGearTooltip(title, complex)
    expect(r.rows.map(x => [x.label, x.value])).toEqual([['Lightning spell skills', 2], ['Attack speed', 25]])
  })

  it('distinguishes guide examples from goals and recognizes printed defence priorities', () => {
    const ex = gearHint(base, title, gloves, { ...ctx, gear: [{ ...target, explicits: ['+86 to maximum Life', '+8 to Intelligence'] }] })!
    expect(ex.field?.guide).toEqual(['Maximum Life'])
    expect(ex.field?.basis).toBe('example')
    const armor = { ...goal('es', 'Total energy shield', 10), statKey: 'filters.armour_filters.es' }
    const h = gearHint(base, title, gloves, { ...ctx, gear: [{ ...target, priority: { required: [armor], optional: [] } }] })!
    expect(h.field?.guide).toEqual(['Total energy shield'])
    expect(h.field?.basis).toBe('priority')
    expect(matchesPriorityStat(goal('es', 'Energy Shield', 10), gear, ['15% increased Energy Shield'])).toBe(false)
  })

  it('does not reuse any measurement for a cached name, hidden item or level-only tooltip', () => {
    expect(gearHint(base, title, gloves, { ...ctx, cached: true })?.field?.status).toBe('label')
    const hidden = gearHint(base, title, [...body('UNIDENTIFIED'), ...gloves], ctx)!.field!
    expect(hidden.status).toBe('hidden')
    expect(hidden.rows).toHaveLength(0)
    const only = gearHint(base, title, body('Requires Level 16'), { ...ctx, cloud: true })!
    expect(only.field?.status).toBe('label')
    expect(JSON.stringify(only)).not.toMatch(/Ctrl\+C/i)
    expect(gearHint(base, title, [], { gear: [], cloud: false })).toBeUndefined()
    expect(gearHint(base, title, gloves, { gear: [], cloud: false })?.field?.rows.length).toBe(8)
  })

  it('estimates item DPS only from complete, plausible range headers and attack rate', () => {
    const lines = body('Physical Damage: 10-20', 'Elemental Damage: 2-4, 6-12', 'Attacks per Second: 1.50',
      'Critical Hit Chance: 5.0%', 'Adds 999 to 999 Fire Damage')
    const find = (lines: TextLine[]) => readGearTooltip(title, lines).rows.find(r => r.label === 'Weapon DPS')
    expect(find(lines)?.value).toBe(40.5)
    expect(find(lines.slice(0, 2))).toBeUndefined()
    for (const invalid of ['Chaos Damage: 2-?', 'Attacks per Second: 150', 'Chaos Damage: 5-2']) {
      expect(find([...lines, { ...lines[4], y: 431, text: invalid }])).toBeUndefined()
    }
  })

  it('deduplicates overlapping OCR labels, not equal rolls in different sections', () => {
    const lines = body('Spirit: 100', 'Spirit: 100', '+10% to Fire Resistance')
    const duplicate = { ...lines[2], y: lines[2].y + 3 }
    const read = readGearTooltip(title, [...lines, duplicate])
    expect(read.rows.map(r => r.value)).toEqual([100, 10])
    const twoSections = readGearTooltip(title, [...lines, { ...duplicate, y: duplicate.y + 70 }])
    expect(twoSections.rows.map(r => r.value)).toEqual([100, 20])
  })

  it('suppresses deltas when OCR loses digits, and avoids numeric comparisons for hidden gear', () => {
    const field = gearHint(base, title, [...gloves, { ...gloves[7], text: '+3O to maximum Life', y: 640 }],
      { ...ctx, equipped: { Gloves: gear } })!.field!
    expect(field.incomplete).toBe(true)
    expect(field.rows.some(row => row.delta !== undefined)).toBe(false)
    expect(field.compared).toBeUndefined()
  })

  it('carries the specific comparison slot even if the same base appears twice', () => {
    const hint = gearHint({name: 'Ruby Ring', itemClass: 'Rings'}, title, gloves,
      { gear: [], equipped: { Ring2: gear }, cloud: false })!
    expect(hint.field?.compared).toBe('Old')
    expect(hint.caption).toContain('Ring 2')
  })

  it('never compares placeholders as numeric goal values, including a second unread life source', () => {
    const item = { ...gear, runes: ['+# to maximum Life (rune)'] }
    const verdict = evaluateItemVerdict(item, undefined, { goals: () => goals })
    expect(verdict.comparison.goals![0].value).toBeUndefined()
    expect(verdict.comparison.goals![2].value).toBe(8)
  })

  it('attaches clipboard goals independently for each ring without changing the verdict', () => {
    const ring: ParsedEquipment = { ...gear, itemClass: 'Rings', slotCandidates: ['Ring', 'Ring2'] }
    const before = evaluateItemVerdict(ring)
    const result = evaluateItemVerdict(ring, undefined, { goals: slot => slot === 'Ring2' ? goals : [] })
    expect([result.slot, result.score, result.verdict]).toEqual([before.slot, before.score, before.verdict])
    const candidates = [result, ...(result.alternatives ?? [])]
    expect(candidates.find(v => v.slot === 'Ring')?.comparison.goals).toBeUndefined()
    expect(candidates.find(v => v.slot === 'Ring2')?.comparison.goals?.map(g => g.value)).toEqual([15, undefined, 8])
  })
})
it('recognizes affixed base names only on a fresh equipment tooltip', () => {
  const known = (s: string) => s.toLowerCase() === 'torn gloves'
  const bodyLines = body('Energy Shield: 10', 'Requires Level 16', '+20 to maximum Life')
  const name = (text: string, lines = bodyLines) => magicBase({ ...title, text }, lines, known)
  expect(name('Agile Torn Gloves of the Fox')).toBe('Torn Gloves')
  expect(name('TORN GLOVES OF THE FOX')).toBe('TORN GLOVES')
  expect(name("Hunter's Torn Gloves")).toBe('Torn Gloves')
  expect(name('Agile Torn Gloves', [])).toBeUndefined()
  expect(name('Buy these Torn Gloves')).toBeUndefined()
  expect(name('Torn Gloves of the Fox', body('Random world label'))).toBeUndefined()
})
