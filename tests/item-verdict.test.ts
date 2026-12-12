import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { GearComparison } from '@r/hud/GearComparison'
import { evaluateItemVerdict, matchesPriorityStat } from '../src/main/poe2/item-verdict'
import { canEquip, verdictForSlot } from '@shared/gear-comparison'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import {
  GEAR_SLOT_LABELS,
  type GearSlotKey,
  type ParsedEquipment,
  type Poe2BuildSheet,
  type Poe2GearItem,
  type PriorityStat
} from '@shared/poe2-types'
import type { Character } from '@shared/types'

function makePriority(
  id: string,
  label: string,
  required: boolean,
  rank: number,
  min?: number
): PriorityStat {
  const stat: PriorityStat = { id, label, required, rank, statKey: id }
  if (min !== undefined) stat.min = min
  return stat
}

function makeBuildGear(slot: GearSlotKey, overrides?: Partial<Poe2GearItem>): Poe2GearItem {
  return {
    slot,
    slotLabel: GEAR_SLOT_LABELS[slot],
    name: '',
    rarity: 'rare',
    implicits: [],
    explicits: [],
    enchants: [],
    runes: [],
    sockets: 0,
    priority: { required: [], optional: [] },
    ...overrides
  }
}

function makeSheet(gear: Poe2GearItem[]): Poe2BuildSheet {
  return {
    key: 'guide:stormweaver-arc',
    title: 'Stormweaver Arc',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 90,
    variantIndex: 0,
    variantName: 'Endgame',
    variants: [{ index: 0, name: 'Endgame', level: 90 }],
    lootfilterLinks: [],
    skillSteps: [],
    duplicateSupports: {},
    rotations: [],
    gear,
    jewels: [],
    spiritBudget: { total: 100, reserved: 60 },
    passivesSummary: {
      totalPoints: 0,
      ascendancyPoints: 0,
      weaponSet1Points: 0,
      weaponSet2Points: 0,
      keystones: [],
      notables: [],
      attributePicks: { str: 0, dex: 0, int: 0 }
    },
    atlasNodes: [],
    questRewards: [],
    shoppingList: {
      uncutSkillGems: [],
      uncutSpiritGems: [],
      uncutSupportGems: [],
      uniques: [],
      runes: [],
      emotions: [],
      rareBases: []
    },
    notes: {},
    warnings: []
  }
}

function makeEquipment(overrides?: Partial<ParsedEquipment>): ParsedEquipment {
  return {
    kind: 'equipment',
    raw: 'raw',
    itemClass: 'Rings',
    rarity: 'rare',
    name: 'Storm Loop',
    baseType: 'Sapphire Ring',
    slotCandidates: ['Ring', 'Ring2'],
    sockets: 0,
    runes: [],
    enchants: [],
    requirements: {},
    implicits: [],
    explicits: [],
    fractured: [],
    desecrated: [],
    corrupted: false,
    ...overrides
  }
}

function makeCharacter(overrides?: Partial<Character>): Character {
  return {
    name: 'Lyra',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 85,
    spirit: { total: 100, reserved: 60 },
    resistances: { fire: 78, cold: 80, lightning: 76, chaos: 20 },
    attributes: { str: 50, dex: 50, int: 180 },
    equipped: {},
    ...overrides
  }
}

describe('Item Verdict Engine (evaluateItemVerdict)', () => {
  it('selects a known upgrade over a poor empty-slot fit, in either candidate order', () => {
    const life = makePriority('life', '+# to maximum Life', true, 1)
    const fire = makePriority('fire', '+#% to Fire Resistance', true, 1)
    const build = (other: PriorityStat) => makeSheet([
      makeBuildGear('Ring', { priority: { required: [life], optional: [] } }),
      makeBuildGear('Ring2', { priority: { required: [other], optional: [] } })
    ])
    const equipped = { Ring: makeEquipment({ explicits: ['+80 to maximum Life'] }) }
    for (const slotCandidates of [['Ring', 'Ring2'], ['Ring2', 'Ring']] as GearSlotKey[][]) {
      const candidate = makeEquipment({ slotCandidates, explicits: ['+120 to maximum Life'] })
      const result = evaluateItemVerdict(candidate, build(fire), { equipped })
      expect(result).toMatchObject({ slot: 'Ring', verdict: 'upgrade', score: 90 })
      expect(verdictForSlot(result, 'Ring2')).toMatchObject({ slot: 'Ring2', verdict: 'sell', score: 0 })
      expect(evaluateItemVerdict(candidate, build(life), { equipped }).slot).toBe('Ring')
    }
  })

  it('compares exact ten percent improvements without a floating point boundary error', () => {
    const required = [makePriority('life', '+# to maximum Life', true, 1)]
    const sheet = makeSheet([makeBuildGear('Ring', { priority: { required, optional: [] } })])
    const ring = (life: number) => makeEquipment({ slotCandidates: ['Ring'], explicits: ['+' + life + ' to maximum Life'] })
    const equipped = { Ring: ring(100) }
    expect(evaluateItemVerdict(ring(109), sheet, { equipped }).verdict).toBe('sidegrade')
    expect(evaluateItemVerdict(ring(110), sheet, { equipped }).verdict).toBe('upgrade')
  })

  it('matches only the requested spell or attack scope and distinguishes added from increased crit', () => {
    const required = [
      makePriority('fire', 'Adds # to # Fire Damage to Spells', true, 1, 15),
      makePriority('crit', '#% increased Critical Hit Chance for Spells', true, 2, 22),
      makePriority('flat', '+#% to Critical Hit Chance', true, 3, 1.5)
    ]
    const sheet = makeSheet([makeBuildGear('Ring', { priority: { required, optional: [] } })])
    const wrong = ['Adds 8 to 22 Fire Damage to Attacks', '22% increased Critical Hit Chance for Attacks',
      '28% increased Critical Hit Chance']
    const right = ['Adds 8 to 22 Fire Damage to Spells', '22% increased Critical Hit Chance for Spells',
      '+1.5% to Critical Hit Chance']
    const result = (explicits: string[]) => evaluateItemVerdict(makeEquipment({ explicits }), sheet)
    expect(result(wrong).matchedRequired).toEqual([])
    expect(result([...wrong, ...right]).comparison.priorities.map(p => p.after)).toEqual([15, 22, 1.5])
    for (const [index, stat] of required.entries()) {
      expect(matchesPriorityStat(stat, makeEquipment(), wrong)).toBe(false)
      expect(matchesPriorityStat(stat, makeEquipment(), [right[index]])).toBe(true)
    }
    const increased = makePriority('inc', '#% increased Critical Hit Chance', true, 1)
    expect(matchesPriorityStat(increased, makeEquipment(), ['+1.5% to Critical Hit Chance'])).toBe(false)
    expect(matchesPriorityStat(increased, makeEquipment(), ['22% increased Critical Hit Chance for Attacks'])).toBe(false)
  })

  it('measures requested conditions separately from totals and unrelated conditional lines', () => {
    const required = [
      makePriority('movement', '#% increased Movement Speed while on Full Life', true, 1, 35),
      makePriority('fire', '+#% to Fire Resistance while stationary', true, 2, 30),
      makePriority('mana', '+# to maximum Mana per Power Charge', true, 3, 10)
    ]
    const sheet = makeSheet([makeBuildGear('Boots', { priority: { required, optional: [] } })])
    const other = ['40% increased Movement Speed', '45% increased Movement Speed while on Low Life',
      '+40% to Fire Resistance', '+70 to maximum Mana', '+15 to maximum Mana per Frenzy Charge']
    const target = ['35% increased Movement Speed while on Full Life', '+30% to Fire Resistance while stationary',
      '+10 to maximum Mana per Power Charge']
    const item = (explicits: string[]) => makeEquipment({ slotCandidates: ['Boots'], explicits })
    const verdict = evaluateItemVerdict(item([...other, ...target]), sheet, { equipped: { Boots: item(other) } })
    expect(verdict.comparison.priorities.map(p => [p.wasMet, p.after, p.met])).toEqual([
      [false, 35, true], [false, 30, true], [false, 10, true]
    ])
    expect(matchesPriorityStat(required[0], item(other), target)).toBe(true)
    expect(matchesPriorityStat(required[0], item(target), other)).toBe(false)
    expect(matchesPriorityStat(required[0], item([]), ['34% increased Movement Speed while on Full Life'])).toBe(false)
    expect(matchesPriorityStat({ ...required[0], label: '35% increased Movement Speed while on Full Life' },
      item([]), ['42% increased Movement Speed while on Full Life'])).toBe(true)
    expect(matchesPriorityStat({ ...required[1], min: undefined }, item([]),
      ['-30% to Fire Resistance while stationary'])).toBe(false)
  })

  it('uses displayed weapon and armour totals for the guide’s trade filters', () => {
    const required = [
      makePriority('filters.weapon_filters.crit', 'Critical Hit Chance: 8', true, 1, 8),
      makePriority('filters.weapon_filters.aps', 'Attacks per Second: 1.5', true, 2, 1.5)
    ]
    const weapon = makeEquipment({
      itemClass: 'Bows', slotCandidates: ['Weapon'], explicits: ['55% increased Critical Hit Chance'],
      weaponDps: { physical: 130, elemental: 0, chaos: 0, total: 130, aps: 1.65, critChance: 7 }
    })
    const result = evaluateItemVerdict(weapon, makeSheet([makeBuildGear('Weapon', {
      priority: { required, optional: [] }
    })]))
    expect(result.comparison.priorities.map(p => [p.after, p.met])).toEqual([[7, false], [1.65, true]])
    const shield = makeEquipment({ slotCandidates: ['Offhand'], itemClass: 'Shields',
      defences: { block: 30, armour: 400, evasion: 180, energyShield: 120 } })
    const armour = [
      makePriority('filters.armour_filters.ev', 'Evasion Rating', true, 1, 180),
      makePriority('filters.armour_filters.ar', 'Armour', true, 2, 400),
      makePriority('filters.armour_filters.es', 'Energy Shield', true, 3, 120),
      makePriority('filters.armour_filters.block', 'Block Chance', true, 4, 30)
    ]
    const defence = evaluateItemVerdict(shield, makeSheet([makeBuildGear('Offhand', {
      priority: { required: armour, optional: [] }
    })]))
    expect(defence.comparison.priorities.map(p => p.after)).toEqual([180, 400, 120, 30])
  })

  it('does not use weapon DPS as a tiebreaker for added physical spell damage', () => {
    const required = [makePriority('add', 'Adds # to # Physical Damage to Spells', true, 1)]
    const sheet = makeSheet([makeBuildGear('Weapon', { priority: { required, optional: [] } })])
    const weapon = (dps: number) => makeEquipment({
      itemClass: 'Wands', slotCandidates: ['Weapon'], explicits: ['Adds 2 to 8 Physical Damage to Spells'],
      weaponDps: { physical: dps, elemental: 0, chaos: 0, total: dps, aps: 1.1 }
    })
    expect(evaluateItemVerdict(weapon(100), sheet, { equipped: { Weapon: weapon(60) } }).verdict).toBe('sidegrade')
  })

  it('keeps example-only overlap descriptive even at a low or high match count', () => {
    const explicits = ['+25 to maximum Life', '+25 to maximum Mana', '+25 to Strength']
    const sheet = makeSheet([makeBuildGear('Ring', { explicits })])
    for (const count of [1, 3]) {
      const verdict = evaluateItemVerdict(makeEquipment({ explicits: explicits.slice(0, count) }), sheet)
      expect(verdict).toMatchObject({ slot: 'Ring', verdict: 'sidegrade', comparison: { basis: 'example', scored: false } })
      expect(verdict.headline).not.toMatch(/sell|upgrade|\/100/i)
      const html = renderToStaticMarkup(createElement(GearComparison, { verdict, onSlotChange: () => {} }))
      expect(html).toContain(count + '/3')
    }
  })

  it('checks equip eligibility for the requested alternative without falling back to another slot', () => {
    const slots: GearSlotKey[] = ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']
    const sceptre = makeEquipment({ itemClass: 'Sceptres', slotCandidates: slots })
    const verdict = evaluateItemVerdict(sceptre, undefined, { equipped: { Weapon: sceptre } })
    expect(verdictForSlot(verdict, 'Offhand').canEquip).toBe(false)
    expect(canEquip(verdict, 'Offhand')).toBe(false)
    expect(canEquip(verdict, 'Weapon')).toBe(true)
    expect(canEquip(verdict, 'Offhand2')).toBe(true)
    expect(canEquip(verdict, 'Ring')).toBe(false)
    const wand = evaluateItemVerdict(makeEquipment({ slotCandidates: slots, itemClass: 'Wands' }))
    expect(canEquip(wand, 'Offhand')).toBe(false)
    const unidentified = evaluateItemVerdict(makeEquipment({ unidentified: true }))
    expect(canEquip(unidentified, 'Ring2')).toBe(false)
    expect(canEquip(evaluateItemVerdict(makeEquipment({ requirements: { level: 95 } }), undefined,
      { character: makeCharacter() }), 'Ring')).toBe(false)
  })

  it('shares the same measured matcher with hypothetical modifier lists', () => {
    const stat = makePriority('fire', '+#% to Fire Resistance', true, 1, 30)
    const item = makeEquipment({ explicits: ['+20% to Fire Resistance'], resistances: { fire: 20 } })
    expect(matchesPriorityStat(stat, item, item.explicits)).toBe(false)
    expect(matchesPriorityStat(stat, item, [...item.explicits, '+10% to all Elemental Resistances'])).toBe(true)
    const spirit = makePriority('spirit', '+# to Spirit', true, 1, 120)
    const sceptre = makeEquipment({ spirit: 110, explicits: ['+10 to Spirit'] })
    expect(matchesPriorityStat(spirit, sceptre, ['+10 to Spirit', '+15 to Spirit'])).toBe(true)
    expect(matchesPriorityStat(spirit, sceptre, ['+10 to Spirit', '+5 to Spirit'])).toBe(false)
  })

  it('distinguishes total defences, flat affixes, percentage rolls and sockets', () => {
    const required = [
      makePriority('flat_armour', '+# to Armour', true, 1, 30),
      makePriority('flat_evasion', '+# to Evasion Rating', true, 2, 30),
      makePriority('armour_total', 'Total Armour', true, 3, 400),
      makePriority('es_total', 'Total Energy Shield', true, 4, 100),
      makePriority('armour_pct', '#% increased Armour', true, 5, 50),
      makePriority('sockets', 'Sockets', true, 6, 2)
    ]
    const sheet = makeSheet([makeBuildGear('BodyArmour', { priority: { required, optional: [] } })])
    const item = makeEquipment({
      slotCandidates: ['BodyArmour'], sockets: 2, defences: { armour: 450, energyShield: 120 },
      explicits: ['65% increased Armour and Evasion']
    })
    const result = evaluateItemVerdict(item, sheet)
    expect(result.matchedRequired.map(stat => stat.id)).toEqual(['armour_total', 'es_total', 'armour_pct', 'sockets'])
    expect(result.comparison.priorities[2]).toMatchObject({ after: 450, met: true })
  })
  it('renders the selected comparison with labeled controls, exact build minima and no raw clipboard text', () => {
    const sheet = makeSheet([makeBuildGear('Ring', { priority: {
      required: [makePriority('life', '+# to maximum Life', true, 1, 45)], optional: []
    } })])
    const verdict = evaluateItemVerdict(makeEquipment({ raw: 'private clipboard', explicits: ['+39 to maximum Life'] }), sheet, {
      equipped: { Ring: makeEquipment({ name: 'Amber Band', raw: 'private equipment', explicits: ['+60 to maximum Life'] }) }
    })
    const html = renderToStaticMarkup(createElement(GearComparison, { verdict, slot: 'Ring', onSlotChange: () => {} }))
    expect(html).toContain('Ring 1')
    expect(html).toContain('Ring 2')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('Amber Band')
    expect(html).toContain('Maximum life')
    expect(html).toContain('45')
    expect(html).toContain('39')
    expect(html).toContain('60')
    expect(html).toContain('Would lose · +45 to maximum Life')
    expect(html).toContain('90 points')
    expect(html).not.toContain('private')
    const empty = renderToStaticMarkup(createElement(GearComparison, { verdict, slot: 'Ring2', onSlotChange: () => {} }))
    // The other slot's hover title still advertises its saved item.
    expect(empty).not.toContain('>Amber Band<')
    expect(empty).toMatch(/no saved item/i)
    expect(empty).not.toContain('/100')
  })

  it('keeps non-unique substitutes distinct from a mandatory unique', () => {
    const sheet = makeSheet([makeBuildGear('Ring', {
      rarity: 'unique', name: 'Target Ring', baseType: 'Sapphire Ring',
      explicits: ['+45 to maximum Life']
    })])
    const result = evaluateItemVerdict(makeEquipment({ explicits: ['+70 to maximum Life'] }), sheet)
    expect(result.comparison.basis).toBe('unique')
    expect(result.verdict).not.toBe('upgrade')
    expect(result.targetName).toBe('Target Ring')
  })

  it('compares both saved rings independently and keeps the copied item out of alternate payloads', () => {
    const stat = makePriority('life', '+# to maximum Life', true, 1, 40)
    const sheet = makeSheet(['Ring', 'Ring2'].map(slot =>
      makeBuildGear(slot as GearSlotKey, { priority: { required: [stat], optional: [] } })
    ))
    const ring = (life: number) => makeEquipment({ name: 'Band ' + life, explicits: ['+' + life + ' to maximum Life'] })
    const result = evaluateItemVerdict(ring(80), sheet, { equipped: { Ring: ring(110), Ring2: ring(45) } })
    expect(result.slot).toBe('Ring2')
    expect(result.verdict).toBe('upgrade')
    expect(result.comparison).toMatchObject({ scored: true, equippedName: 'Band 45', equippedScore: result.score })
    expect(result.comparison.rows).toContainEqual(
      expect.objectContaining({ label: 'Maximum life', before: 45, after: 80, delta: 35 })
    )
    const alternate = verdictForSlot(structuredClone(result), 'Ring')
    expect(alternate).toMatchObject({ slot: 'Ring', verdict: 'sidegrade', comparison: { equippedName: 'Band 110' } })
    expect(alternate.comparison?.rows[0].delta).toBe(-30)
    expect(verdictForSlot(result, 'Offhand')).toBe(result)
    expect(result.alternatives?.[0]).not.toHaveProperty('item')
    expect(result.slot).toBe('Ring2')
  })

  it('compares gear without a build, including tagged stats once, partial resistances, sockets and spirit', () => {
    const item = parsePoe2Clipboard([
      'Item Class: Helmets', 'Rarity: Rare', 'Frost Guard', 'Iron Crown', '--------',
      'Energy Shield: 120 (augmented)', 'Sockets: S S', '--------', 'Item Level: 32', '--------',
      '+7% to all Elemental Resistances (implicit)', '+5 to all Attributes (implicit)',
      '+12% to Fire Resistance (rune)', '+3 to maximum Life (rune)', '--------',
      '+12 to Strength and Dexterity', '+20% to Fire and Cold Resistances',
      '+45 to maximum Life', '+55 to maximum Energy Shield', '+22 to Spirit', '+27 to maximum Mana'
    ].join('\n')) as ParsedEquipment
    const equipped = makeEquipment({
      name: 'Old helm', resistances: { cold: 12 }, attributes: { dex: 8 }, spirit: 26,
      defences: { energyShield: 70 }, sockets: 1, explicits: ['+15 to maximum Life']
    })
    const result = evaluateItemVerdict(item, undefined, { equipped: { Helm: equipped } })
    expect(result.comparison.scored).toBe(false)
    expect(result.verdict).toBe('sidegrade')
    expect(result.headline).not.toMatch(/sell|upgrade|\/100/i)
    expect(result.deltas).toMatchObject({ fireRes: 39, coldRes: 15, lightningRes: 7, str: 17, dex: 9, int: 5, esDelta: 50 })
    const deltas = Object.fromEntries(result.comparison.rows.map(row => [row.label, row.delta]))
    expect(deltas).toMatchObject({ 'Energy shield': 50, 'Maximum life': 33, 'Maximum mana': 27, Spirit: -4, Sockets: 1 })
  })

  it('prefers replacing the weaker roll when both saved rings already meet the same minimum', () => {
    const required = [makePriority('life', '+# to maximum Life', true, 1, 40)]
    const sheet = makeSheet([makeBuildGear('Ring', { priority: { required, optional: [] } }),
      makeBuildGear('Ring2', { priority: { required, optional: [] } })])
    const ring = (life: number) => makeEquipment({ explicits: ['+' + life + ' to maximum Life'] })
    const candidate = ring(120)
    const old = { Ring: ring(85), Ring2: ring(45) }
    expect(evaluateItemVerdict(candidate, sheet, { equipped: old }).slot).toBe('Ring2')
    expect(evaluateItemVerdict(candidate, sheet, { equipped: { Ring: old.Ring2, Ring2: old.Ring } }).slot).toBe('Ring')
  })

  it('only credits physical attack DPS to a physical priority, even with faster elemental damage', () => {
    const required = [makePriority('physical', '#% increased Physical Damage', true, 1)]
    const sheet = makeSheet([makeBuildGear('Weapon', { priority: { required, optional: [] } })])
    const main = makeEquipment({
      slotCandidates: ['Weapon'], itemClass: 'Bows', explicits: ['100% increased Physical Damage'],
      weaponDps: { physical: 150, elemental: 0, chaos: 0, total: 150, aps: 1 }
    })
    const next = makeEquipment({
      ...main, explicits: ['125% increased Physical Damage'],
      weaponDps: { physical: 100, elemental: 140, chaos: 0, total: 240, aps: 1 }
    })
    const result = evaluateItemVerdict(next, sheet, { equipped: { Weapon: main } })
    expect(result.deltas?.dpsDeltaPct).toBe(60)
    expect(result.verdict).toBe('sidegrade')
    expect(result.comparison.rows).toContainEqual(expect.objectContaining({ label: 'Physical DPS', delta: -50 }))
    expect(result.warnings.join(' ')).toMatch(/physical DPS/i)
  })

  it('avoids off-hand recommendations for spears and flails and warns on two sceptres', () => {
    const slots: GearSlotKey[] = ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']
    for (const itemClass of ['Spears', 'Flails', 'Wands']) {
      const item = makeEquipment({ slotCandidates: slots, itemClass })
      const result = evaluateItemVerdict(item)
      expect([result.slot, ...result.alternatives!.map(v => v.slot)]).toEqual(['Weapon', 'Weapon2'])
    }
    const s = makeEquipment({ slotCandidates: slots, itemClass: 'Sceptres' })
    const result = verdictForSlot(evaluateItemVerdict(s, undefined, { equipped: { Weapon: s } }), 'Offhand')
    expect(result.warnings.join(' ')).toMatch(/two sceptres/i)
  })

  it('treats a partial character snapshot as unknown for missing attributes and resistances', () => {
    const character = makeCharacter({
      attributes: { str: 48, dex: 0, int: 0 },
      resistances: { fire: 0, cold: 42, lightning: 0, chaos: 0 },
      equipped: { Helm: makeEquipment({ resistances: { fire: 30 } }) }
    })
    const result = evaluateItemVerdict(makeEquipment({ slotCandidates: ['Helm'], requirements: { int: 20 } }), undefined, { character })
    expect(result.canEquip).toBe(true)
    expect(result.warnings.join(' ')).not.toMatch(/−30%|-30%|have 0/i)
  })

  it('will not award an upgrade for losing a required priority in exchange for a higher optional score', () => {
    const required = ['Life', 'Mana', 'Strength', 'Intelligence'].map((key, index) =>
      makePriority(key, (index < 2 ? '+# to maximum ' : '+# to ') + key, true, index))
    const optional = [makePriority('cold', '+#% to Cold Resistance', false, 1)]
    const sheet = makeSheet([makeBuildGear('Ring', { priority: { required, optional } })])
    const mods = ['+100 to maximum Life', '+40 to maximum Mana', '+16 to Strength']
    const old = makeEquipment({ explicits: [...mods, '+15 to Intelligence'] })
    const candidate = makeEquipment({ explicits: [...mods, '+15% to Cold Resistance'] })
    const result = evaluateItemVerdict(candidate, sheet, { equipped: { Ring: old } })
    expect(result.score).toBeGreaterThan(result.comparison.equippedScore!)
    expect(result.verdict).toBe('sidegrade')
    expect(result.comparison.priorities[3]).toMatchObject({ required: true, wasMet: true, met: false })
  })

  it('does not treat conditional or percentage affixes as an unconditional flat priority', () => {
    const sheet = makeSheet([makeBuildGear('Boots', { priority: { required: [
      makePriority('max', '+# to maximum Life', true, 1),
      makePriority('inc', '#% increased maximum Life', true, 2),
      makePriority('speed', '#% increased Movement Speed', true, 3),
      makePriority('es', '+# to Maximum Energy Shield', true, 4),
      makePriority('rarity', '#% increased Rarity of Items found', true, 5)
    ], optional: [] } })])
    const result = evaluateItemVerdict(makeEquipment({ slotCandidates: ['Boots'], explicits: [
      '12% increased maximum Life', '20% increased Movement Speed while stationary',
      '+10 to Maximum Energy Shield per Level', '12% increased Rarity of Items found while Chilled'
    ] }), sheet)
    expect(result.matchedRequired.map(stat => stat.id)).toEqual(['inc'])
  })

  it('compares against a saved slot by default and never treats an empty alternate as a zero-value item', () => {
    const candidate = makeEquipment({ explicits: ['+39 to maximum Life'] })
    const result = evaluateItemVerdict(candidate, undefined, { equipped: { Ring2: makeEquipment() } })
    expect(result.slot).toBe('Ring2')
    const empty = verdictForSlot(result, 'Ring')
    expect(empty.comparison?.equippedName).toBeUndefined()
    expect(empty.comparison?.rows[0]).toMatchObject({ label: 'Maximum life', after: 39 })
    expect(empty.comparison?.rows[0].delta).toBeUndefined()
    expect(empty.deltas).toBeUndefined()
  })

  it('keeps skill tags directional and maximum, ordinary and conditional stats separate', () => {
    const sheet = makeSheet([makeBuildGear('Amulet', { priority: { required: [
      makePriority('all_spell', '+# to Level of all Spell Skills', true, 1, 2),
      makePriority('lightning_spell', '+# to Level of all Lightning Spell Skills', true, 2, 3),
      makePriority('maximum_fire', '+#% to Maximum Fire Resistance', true, 3, 2),
      makePriority('dual', '+#% to Fire and Cold Resistances', true, 4, 18),
      makePriority('mana', '+# to maximum Mana', true, 5, 20),
      makePriority('pctlife', '#% increased maximum Life', true, 6)
    ], optional: [] } })])
    const result = evaluateItemVerdict(makeEquipment({ slotCandidates: ['Amulet'], explicits: [
      '+1 to Level of all Skills', '+2 to Level of all Lightning Spell Skills', '+2% to all Maximum Elemental Resistances',
      '+34% to Fire Resistance', '+10% to Cold Resistance', '+21 to maximum Mana per Power Charge', '+45 to maximum Life'
    ] }), sheet)
    expect(result.matchedRequired.map(s => s.id)).toEqual(['lightning_spell', 'maximum_fire'])
    expect(result.comparison.rows).toContainEqual(expect.objectContaining({ label: 'Max fire res.', after: 2 }))
    expect(result.comparison.rows.find(row => row.label === 'Fire res.')?.after).toBe(34)
    expect(result.comparison.rows.find(row => row.label === 'Maximum mana')).toBeUndefined()
    expect(result.comparison.priorities[1]).toMatchObject({ after: 3, met: true, min: 3 })
  })

  it('distinguishes weapon attack DPS from spell fit and never adds local damage twice', () => {
    const weapon = (damage: number) => parsePoe2Clipboard([
      'Item Class: One Hand Maces', 'Rarity: Rare', 'Cinder', 'Stone Mace', '--------',
      'Physical Damage: 20-30 (augmented)', 'Elemental Damage: 10-' + damage + ', 5-15', 'Chaos Damage: 2-8',
      'Attacks per Second: 2.00 (augmented)', 'Critical Hit Chance: 7.5%', '--------', 'Item Level: 70',
      '--------', 'Adds 2 to 8 Chaos Damage', '50% increased Spell Damage'
    ].join('\n')) as ParsedEquipment
    const sheet = makeSheet([makeBuildGear('Weapon', { priority: {
      required: [makePriority('spell', '#% increased Spell Damage', true, 1)], optional: []
    } })])
    const result = evaluateItemVerdict(weapon(50), sheet, { equipped: { Weapon: weapon(20) } })
    expect(result.verdict).toBe('sidegrade')
    expect(result.comparison.rows).toContainEqual(expect.objectContaining({ label: 'Weapon DPS', before: 110, after: 140, delta: 30 }))
    expect(result.deltas?.dpsDeltaPct).toBe(27.3)
    expect(result.comparison.rows).toContainEqual(expect.objectContaining({ label: 'Elemental DPS', before: 50, after: 80 }))
  })

  it('keeps saved gear estimates from blocking equips or claiming a resistance cap', () => {
    const character = makeCharacter({
      equipped: { Helm: makeEquipment({ attributes: { str: 22 }, resistances: { fire: 48 } }) },
      attributes: { str: 22, int: 0, dex: 0 }, resistances: { fire: 48, cold: 0, lightning: 0, chaos: 0 }
    })
    const result = evaluateItemVerdict(makeEquipment({ slotCandidates: ['Helm'], requirements: { str: 40 } }), undefined, { character })
    expect(result.canEquip).toBe(true)
    expect(result.warnings.join(' ')).toMatch(/40 Strength/i)
    expect(result.warnings.join(' ')).not.toMatch(/below .*cap|have 0/i)
  })

  it('evaluates weapon II using its own stats and ignores inactive off-hand requirements', () => {
    const character = makeCharacter({
      equipped: {
        Weapon: makeEquipment({ attributes: { str: 10 }, resistances: { fire: 10 } }),
        Offhand: makeEquipment({ name: 'Inactive shield', requirements: { str: 85 } }),
        Weapon2: makeEquipment({ attributes: { str: 45 }, resistances: { fire: 55 } })
      },
      attributes: { str: 90, int: 25, dex: 40 },
      resistances: { fire: 85, cold: 70, lightning: 73, chaos: 5 }
    })
    const item = makeEquipment({ itemClass: 'Wands', slotCandidates: ['Weapon', 'Weapon2'], requirements: { str: 80 } })
    const result = verdictForSlot(evaluateItemVerdict(item, undefined, { character }), 'Weapon2')
    expect(result.canEquip).toBe(true)
    expect(result.warnings.join(' ')).not.toMatch(/Inactive shield|fire resistance|requires 80/i)
    expect(result.deltas).toMatchObject({ str: -45, fireRes: -55 })
  })

  it('flags a two-handed swap that would also displace a saved shield but permits bow with quiver', () => {
    const candidate = makeEquipment({ itemClass: 'Bows', slotCandidates: ['Weapon'] })
    const conflict = evaluateItemVerdict(candidate, undefined, { equipped: { Offhand: makeEquipment({ itemClass: 'Shields', name: 'Oak Guard' }) } })
    expect(conflict.warnings.join(' ')).toMatch(/Oak Guard/)
    expect(canEquip(conflict, 'Weapon')).toBe(false)
    const ok = evaluateItemVerdict(candidate, undefined, { equipped: { Offhand: makeEquipment({ itemClass: 'Quivers' }) } })
    expect(ok.warnings).toEqual([])
    expect(canEquip(ok, 'Weapon')).toBe(true)
    const twoHanded = evaluateItemVerdict(makeEquipment({ itemClass: 'Two Hand Maces', slotCandidates: ['Weapon'] }),
      undefined, { equipped: { Offhand: makeEquipment({ itemClass: 'Shields' }) } })
    expect(canEquip(twoHanded, 'Weapon')).toBe(true)
    expect(twoHanded.warnings.join(' ')).toMatch(/giant.s blood/i)
  })

  it('detects a target Unique match and assigns upgrade with isTargetUnique: true', () => {
    const sheet = makeSheet([
      makeBuildGear('Amulet', {
        name: 'Everlasting Gaze',
        baseType: 'Azure Amulet',
        rarity: 'unique'
      })
    ])

    const item = makeEquipment({
      itemClass: 'Amulets',
      rarity: 'unique',
      name: 'Everlasting Gaze',
      baseType: 'Azure Amulet',
      slotCandidates: ['Amulet'],
      implicits: ['28% increased Mana Regeneration Rate'],
      explicits: ['+50 to maximum Mana', 'Gain 25% of Maximum Mana as Extra Maximum Energy Shield']
    })

    const verdict = evaluateItemVerdict(item, sheet)
    expect(verdict.verdict).toBe('upgrade')
    expect(verdict.isTargetUnique).toBe(true)
    expect(verdict.targetName).toBe('Everlasting Gaze')
    expect(verdict.slot).toBe('Amulet')
    expect(verdict.score).toBeGreaterThanOrEqual(90)
    expect(verdict.canEquip).toBe(true)
  })

  it('scores priority stats across implicits, explicits, fractured, desecrated, enchants, and runes, enforcing min thresholds', () => {
    const sheet = makeSheet([
      makeBuildGear('Helm', {
        name: 'ES Circlet',
        baseType: 'Kamasan Tiara',
        priority: {
          required: [
            makePriority('base_maximum_energy_shield', '+# to Maximum Energy Shield', true, 1, 50),
            makePriority('base_fire_damage_resistance_%', '+#% to Fire Resistance', true, 2, 25),
            makePriority('additional_intelligence', '+# to Intelligence', true, 3, 20)
          ],
          optional: [
            makePriority('base_maximum_mana', '+# to Maximum Mana', false, 1),
            makePriority('item_found_rarity_+%', '#% increased Rarity of Items found', false, 2)
          ]
        }
      })
    ])

    const item = makeEquipment({
      itemClass: 'Helmets',
      name: 'Mind Crown',
      baseType: 'Kamasan Tiara',
      slotCandidates: ['Helm'],
      implicits: ['+14 to all Attributes'],
      fractured: ['+72 to maximum Energy Shield'],
      explicits: ['+18% to all Elemental Resistances', '+12 to Intelligence', '+84 to maximum Mana'],
      runes: ['+12% to Fire Resistance'],
      resistances: { fire: 30, cold: 18, lightning: 18 },
      attributes: { str: 14, dex: 14, int: 26 },
      defences: { energyShield: 340 }
    })

    const verdict = evaluateItemVerdict(item, sheet)
    expect(verdict.slot).toBe('Helm')
    expect(verdict.verdict).toBe('upgrade')
    expect(verdict.matchedRequired.map((s) => s.id)).toEqual([
      'base_maximum_energy_shield',
      'base_fire_damage_resistance_%',
      'additional_intelligence'
    ])
    expect(verdict.missingRequired).toEqual([])
    expect(verdict.matchedOptional.map((s) => s.id)).toEqual(['base_maximum_mana'])
    expect(verdict.score).toBeGreaterThanOrEqual(80)
  })

  it('fails a required stat when numeric value is below priority.min', () => {
    const sheet = makeSheet([
      makeBuildGear('Boots', {
        priority: {
          required: [
            makePriority('base_movement_velocity_+%', '#% increased Movement Speed', true, 1, 30),
            makePriority('base_maximum_life', '+# to Maximum Life', true, 2, 70)
          ],
          optional: []
        }
      })
    ])

    const slowBoots = makeEquipment({
      itemClass: 'Boots',
      name: 'Slow Walkers',
      baseType: 'Wrapped Sandals',
      slotCandidates: ['Boots'],
      explicits: ['15% increased Movement Speed', '+40 to maximum Life']
    })

    const verdict = evaluateItemVerdict(slowBoots, sheet)
    expect(verdict.matchedRequired).toEqual([])
    expect(verdict.missingRequired).toHaveLength(2)
    expect(verdict.verdict).toBe('sell')
  })

  it('chooses the Ring slot with the weaker equipped piece / higher upgrade delta', () => {
    const ringPriority = {
      required: [
        makePriority('base_maximum_mana', '+# to Maximum Mana', true, 1),
        makePriority('base_cast_speed_+%', '#% increased Cast Speed', true, 2)
      ],
      optional: [makePriority('base_lightning_damage_resistance_%', '+#% to Lightning Resistance', false, 1)]
    }
    const sheet = makeSheet([
      makeBuildGear('Ring', { name: 'Caster Ring 1', priority: ringPriority }),
      makeBuildGear('Ring2', { name: 'Caster Ring 2', priority: ringPriority })
    ])

    const strongRing1 = makeEquipment({
      name: 'Great Ring',
      explicits: ['+140 to maximum Mana', '18% increased Cast Speed', '+38% to Lightning Resistance'],
      resistances: { lightning: 38 }
    })
    const weakRing2 = makeEquipment({
      name: 'Starter Ring',
      explicits: ['+25 to maximum Life'],
      resistances: { fire: 10 }
    })
    const candidate = makeEquipment({
      name: 'Storm Band',
      explicits: ['+110 to maximum Mana', '14% increased Cast Speed', '+25% to Lightning Resistance'],
      resistances: { lightning: 25 }
    })

    const verdict = evaluateItemVerdict(candidate, sheet, {
      equipped: { Ring: strongRing1, Ring2: weakRing2 }
    })

    expect(verdict.slot).toBe('Ring2')
    expect(verdict.slotLabel).toBe('Ring 2')
    expect(verdict.verdict).toBe('upgrade')
    expect(verdict.deltas?.lightningRes).toBe(25)
    expect(verdict.deltas?.fireRes).toBe(-10)
  })

  it('prefers configured Weapon slot over unused Weapon2 slot', () => {
    const sheet = makeSheet([
      makeBuildGear('Weapon', {
        name: 'Arc Wand',
        baseType: 'Siphoning Wand',
        priority: {
          required: [
            makePriority('spell_damage_+%', '#% increased Spell Damage', true, 1),
            makePriority('lightning_skill_gem_level_+', '+# to Level of all Lightning Spell Skills', true, 2)
          ],
          optional: [makePriority('base_cast_speed_+%', '#% increased Cast Speed', false, 1)]
        }
      }),
      makeBuildGear('Weapon2')
    ])

    const wand = makeEquipment({
      itemClass: 'Wands',
      name: 'Tempest Spire',
      baseType: 'Siphoning Wand',
      slotCandidates: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
      explicits: ['+4 to Level of all Lightning Spell Skills', '88% increased Spell Damage', '22% increased Cast Speed']
    })

    const verdict = evaluateItemVerdict(wand, sheet)
    expect(verdict.slot).toBe('Weapon')
    expect(verdict.verdict).toBe('upgrade')
  })

  it('computes craft verdict and craftingHint for non-corrupted promising items with open affixes, and blocks craftingHint when corrupted', () => {
    const sheet = makeSheet([
      makeBuildGear('Weapon', {
        name: 'Caster Wand',
        priority: {
          required: [
            makePriority('spell_damage_+%', '#% increased Spell Damage', true, 1),
            makePriority('lightning_skill_gem_level_+', '+# to Level of all Lightning Spell Skills', true, 2)
          ],
          optional: [
            makePriority('base_cast_speed_+%', '#% increased Cast Speed', false, 1),
            makePriority('base_maximum_mana', '+# to Maximum Mana', false, 2)
          ]
        }
      })
    ])

    const craftable = makeEquipment({
      itemClass: 'Wands',
      name: 'Gale Branch',
      baseType: 'Attuned Wand',
      slotCandidates: ['Weapon', 'Weapon2'],
      explicits: [
        '+4 to Level of all Lightning Spell Skills',
        '+95 to maximum Mana',
        '19% increased Cast Speed',
        '+24 to Intelligence'
      ],
      advancedAffixes: {
        prefixes: [
          { name: 'Thunderous', tier: 1, text: '+4 to Level of all Lightning Spell Skills' },
          { name: 'Zaffre', tier: 3, text: '+95 to maximum Mana' }
        ],
        suffixes: [
          { name: 'of Talent', tier: 2, text: '19% increased Cast Speed' },
          { name: 'of the Philosopher', tier: 3, text: '+24 to Intelligence' }
        ],
        maxPrefixes: 3,
        maxSuffixes: 3,
        openPrefixes: 1,
        openSuffixes: 1
      },
      corrupted: false
    })

    const craftVerdict = evaluateItemVerdict(craftable, sheet)
    expect(craftVerdict.verdict).toBe('craft')
    expect(craftVerdict.craftingHint).toBeDefined()
    expect(craftVerdict.craftingHint).toMatch(/2P\/2S/)
    expect(craftVerdict.craftingHint).toMatch(/open Prefix/i)
    expect(craftVerdict.craftingHint).toMatch(/Spell Damage/i)
    expect(craftVerdict.craftingHint).toMatch(/Exalt/i)

    // Same item but Corrupted -> no craftingHint, warning emitted, verdict is NOT craft
    const corrupted = makeEquipment({ ...craftable, corrupted: true })
    const corruptedVerdict = evaluateItemVerdict(corrupted, sheet)
    expect(corruptedVerdict.craftingHint).toBeUndefined()
    expect(corruptedVerdict.verdict).not.toBe('craft')
    expect(corruptedVerdict.warnings.some((w) => /corrupted/i.test(w))).toBe(true)
  })

  it('computes DPS, defence, resistance, and attribute deltas and warns on resistance cap drop or unmet requirements', () => {
    const sheet = makeSheet([
      makeBuildGear('BodyArmour', {
        name: 'ES Robe',
        priority: {
          required: [makePriority('base_maximum_energy_shield', '+# to Maximum Energy Shield', true, 1)],
          optional: [makePriority('base_fire_damage_resistance_%', '+#% to Fire Resistance', false, 1)]
        }
      })
    ])

    const equippedRobe = makeEquipment({
      itemClass: 'Body Armours',
      name: 'Old Vestment',
      baseType: 'Vile Robe',
      slotCandidates: ['BodyArmour'],
      defences: { energyShield: 400, armour: 100, evasion: 50 },
      resistances: { fire: 35, cold: 20 },
      attributes: { int: 40 },
      explicits: ['+80 to maximum Energy Shield', '+35% to Fire Resistance', '+20% to Cold Resistance', '+40 to Intelligence']
    })

    const newRobe = makeEquipment({
      itemClass: 'Body Armours',
      name: 'New Vestment',
      baseType: 'Vile Robe',
      slotCandidates: ['BodyArmour'],
      requirements: { level: 88, int: 170 },
      defences: { energyShield: 550, armour: 60, evasion: 80 },
      resistances: { fire: 10, cold: 20 },
      attributes: { int: 0 },
      explicits: ['+120 to maximum Energy Shield', '+10% to Fire Resistance', '+20% to Cold Resistance']
    })

    const character = makeCharacter({
      level: 85,
      resistances: { fire: 78, cold: 80, lightning: 76, chaos: 20 },
      attributes: { str: 50, dex: 50, int: 180 },
      equipped: { BodyArmour: equippedRobe }
    })

    const verdict = evaluateItemVerdict(newRobe, sheet, { character })

    expect(verdict.deltas?.esDelta).toBe(150)
    expect(verdict.deltas?.armourDelta).toBe(-40)
    expect(verdict.deltas?.evasionDelta).toBe(30)
    expect(verdict.deltas?.fireRes).toBe(-25)
    expect(verdict.deltas?.int).toBe(-40)
    // Fire drops from 78% -> 53% (below 75% cap)
    expect(verdict.warnings.some((w) => /fire resistance/i.test(w) && /53%/.test(w) && /75%/.test(w))).toBe(true)
    // Level 88 > 85 and Int available (180 - 40 = 140) < 170
    expect(verdict.canEquip).toBe(false)
    expect(verdict.warnings.some((w) => /level 88/i.test(w))).toBe(true)
    expect(verdict.warnings.some((w) => /170 intelligence/i.test(w))).toBe(true)
  })

  it('computes dpsDeltaPct and assigns sidegrade for comparable weapons', () => {
    const sheet = makeSheet([
      makeBuildGear('Weapon', {
        name: 'Quarterstaff',
        priority: {
          required: [makePriority('physical_damage_+%', '#% increased Physical Damage', true, 1)],
          optional: [makePriority('attack_speed_+%', '#% increased Attack Speed', false, 1)]
        }
      })
    ])

    const equippedStaff = makeEquipment({
      itemClass: 'Quarterstaves',
      name: 'Old Staff',
      baseType: 'Gothic Quarterstaff',
      slotCandidates: ['Weapon', 'Weapon2'],
      weaponDps: { physical: 400, elemental: 0, chaos: 0, total: 400, aps: 1.5 },
      explicits: ['140% increased Physical Damage', '15% increased Attack Speed']
    })

    const comparableStaff = makeEquipment({
      itemClass: 'Quarterstaves',
      name: 'New Staff',
      baseType: 'Gothic Quarterstaff',
      slotCandidates: ['Weapon', 'Weapon2'],
      weaponDps: { physical: 420, elemental: 0, chaos: 0, total: 420, aps: 1.5 },
      explicits: ['145% increased Physical Damage', '14% increased Attack Speed']
    })

    const verdict = evaluateItemVerdict(comparableStaff, sheet, {
      equipped: { Weapon: equippedStaff }
    })

    expect(verdict.deltas?.dpsDeltaPct).toBe(5)
    expect(verdict.verdict).toBe('sidegrade')
  })

  it('warns on Unidentified items and integrates end-to-end with parsePoe2Clipboard', () => {
    const sheet = makeSheet([
      makeBuildGear('Helm', {
        priority: {
          required: [makePriority('base_maximum_life', '+# to Maximum Life', true, 1)],
          optional: []
        }
      })
    ])

    const unidRaw = [
      'Item Class: Helmets',
      'Rarity: Rare',
      'Kamasan Tiara',
      '--------',
      'Energy Shield: 120',
      '--------',
      'Item Level: 79',
      '--------',
      'Unidentified'
    ].join('\n')

    const parsed = parsePoe2Clipboard(unidRaw)
    expect(parsed?.kind).toBe('equipment')
    if (parsed?.kind === 'equipment') {
      const verdict = evaluateItemVerdict(parsed, sheet)
      expect(verdict.canEquip).toBe(false)
      expect(verdict.warnings.some((w) => /unidentified/i.test(w))).toBe(true)
    }
  })

  it('matches hybrid defence mods, warns when swapping breaks another equipped item attribute requirement, and handles Ctrl+Alt+C clipboard items', () => {
    const sheet = makeSheet([
      makeBuildGear('BodyArmour', {
        priority: {
          required: [
            makePriority('energy_shield_+%', '#% increased Energy Shield', true, 1),
            makePriority('pseudo.pseudo_total_elemental_resistance', '+#% total Elemental Resistance', true, 2, 40)
          ],
          optional: [makePriority('base_maximum_life', '+# to Maximum Life', false, 1)]
        }
      }),
      makeBuildGear('Ring', {
        priority: {
          required: [makePriority('base_maximum_mana', '+# to Maximum Mana', true, 1)],
          optional: []
        }
      })
    ])

    // Ctrl+Alt+C rare hybrid ES/Evasion armour with open Prefix
    const advRaw = [
      'Item Class: Body Armours',
      'Rarity: Rare',
      'Wraith Shroud',
      'Waxed Jacket',
      '--------',
      'Evasion Rating: 410 (augmented)',
      'Energy Shield: 195 (augmented)',
      '--------',
      'Requirements:',
      'Level: 62',
      'Dex: 72',
      'Int: 72',
      '--------',
      'Item Level: 78',
      '--------',
      '{ Prefix Modifier "Seraphim\'s" (Tier: 2) }',
      '72% increased Evasion and Energy Shield',
      '{ Suffix Modifier "of the Drake" (Tier: 2) }',
      '+28% to Fire Resistance',
      '{ Suffix Modifier "of the Walrus" (Tier: 3) }',
      '+22% to Cold Resistance'
    ].join('\n')

    const parsedChest = parsePoe2Clipboard(advRaw)
    expect(parsedChest?.kind).toBe('equipment')
    if (parsedChest?.kind === 'equipment') {
      const chestVerdict = evaluateItemVerdict(parsedChest, sheet)
      expect(chestVerdict.verdict).toBe('upgrade')
      expect(chestVerdict.matchedRequired).toHaveLength(2)
      expect(chestVerdict.craftingHint).toMatch(/1P\/2S/)
      expect(chestVerdict.craftingHint).toMatch(/Maximum Life/i)
    }

    // Swapping a +35 Int ring for a +0 Int ring breaks BodyArmour's 160 Int requirement
    const equippedRing = makeEquipment({
      name: 'Int Ring',
      slotCandidates: ['Ring', 'Ring2'],
      attributes: { int: 35 },
      explicits: ['+35 to Intelligence', '+50 to maximum Mana']
    })
    const equippedChest = makeEquipment({
      itemClass: 'Body Armours',
      name: 'Archmage Robe',
      slotCandidates: ['BodyArmour'],
      requirements: { int: 160 }
    })
    const candidateRing = makeEquipment({
      name: 'Mana Loop',
      slotCandidates: ['Ring'],
      explicits: ['+120 to maximum Mana']
    })
    const character = makeCharacter({
      attributes: { str: 50, dex: 50, int: 175 },
      equipped: { Ring: equippedRing, BodyArmour: equippedChest }
    })

    const ringVerdict = evaluateItemVerdict(candidateRing, sheet, { character })
    expect(ringVerdict.deltas?.int).toBe(-35)
    expect(
      ringVerdict.warnings.some((w) => /Intelligence to 140/i.test(w) && /Archmage Robe/i.test(w))
    ).toBe(true)
  })

  it('routes skill-level priorities without "all" or "skill_gem_level" through matchSkillLevelPriority', () => {
    const sheet = makeSheet([
      makeBuildGear('Weapon', {
        name: 'Lightning Wand',
        priority: {
          required: [
            makePriority('trade_lightning_level', '# to Level of Lightning Spell Skills', true, 1, 2)
          ],
          optional: []
        }
      })
    ])

    // Exact category mod with "all"
    const lightningWand = makeEquipment({
      itemClass: 'Wands',
      name: 'Sparkling Wand',
      baseType: 'Attuned Wand',
      slotCandidates: ['Weapon'],
      explicits: ['+2 to Level of all Lightning Spell Skills']
    })
    const lightningVerdict = evaluateItemVerdict(lightningWand, sheet)
    expect(lightningVerdict.matchedRequired.map((s) => s.id)).toEqual(['trade_lightning_level'])
    expect(lightningVerdict.verdict).toBe('upgrade')

    // Broader "+2 to Level of all Spell Skills" also satisfies Lightning Spell Skills (proves matchSkillLevelPriority ran)
    const spellWand = makeEquipment({
      itemClass: 'Wands',
      name: 'Arcane Wand',
      baseType: 'Attuned Wand',
      slotCandidates: ['Weapon'],
      explicits: ['+2 to Level of all Spell Skills']
    })
    const spellVerdict = evaluateItemVerdict(spellWand, sheet)
    expect(spellVerdict.matchedRequired.map((s) => s.id)).toEqual(['trade_lightning_level'])
    expect(spellVerdict.verdict).toBe('upgrade')

    // Incompatible element must NOT match
    const fireWand = makeEquipment({
      itemClass: 'Wands',
      name: 'Ember Wand',
      baseType: 'Attuned Wand',
      slotCandidates: ['Weapon'],
      explicits: ['+4 to Level of all Fire Spell Skills']
    })
    const fireVerdict = evaluateItemVerdict(fireWand, sheet)
    expect(fireVerdict.matchedRequired).toEqual([])
    expect(fireVerdict.verdict).toBe('sell')
  })

  it('does not match Maximum Resistance priorities against ordinary Fire/Cold/Lightning/Chaos Resistance rolls', () => {
    const sheet = makeSheet([
      makeBuildGear('BodyArmour', {
        name: 'Max Res Chest',
        priority: {
          required: [
            makePriority('base_maximum_fire_damage_resistance_%', '+#% to Maximum Fire Resistance', true, 1, 2),
            makePriority('max_chaos_res', 'Maximum Chaos Resistance', true, 2)
          ],
          optional: []
        }
      })
    ])

    const ordinaryResChest = makeEquipment({
      itemClass: 'Body Armours',
      name: 'Ordinary Plate',
      baseType: 'Full Plate',
      slotCandidates: ['BodyArmour'],
      explicits: ['+45% to Fire Resistance', '+31% to Chaos Resistance'],
      resistances: { fire: 45, chaos: 31 }
    })
    const ordinaryVerdict = evaluateItemVerdict(ordinaryResChest, sheet)
    expect(ordinaryVerdict.matchedRequired).toEqual([])
    expect(ordinaryVerdict.missingRequired).toHaveLength(2)
    expect(ordinaryVerdict.verdict).toBe('sell')

    const realMaxResChest = makeEquipment({
      itemClass: 'Body Armours',
      name: 'Phoenix Bastion',
      baseType: 'Full Plate',
      slotCandidates: ['BodyArmour'],
      explicits: ['+2% to Maximum Fire Resistance', '+2% to Maximum Chaos Resistance']
    })
    const maxVerdict = evaluateItemVerdict(realMaxResChest, sheet)
    expect(maxVerdict.matchedRequired).toHaveLength(2)
    expect(maxVerdict.verdict).toBe('upgrade')
  })

  it('rates equal-score rare armour/ES/evasion defence upgrades as upgrade instead of sidegrade', () => {
    const sheet = makeSheet([
      makeBuildGear('BodyArmour', {
        name: 'ES Chest',
        priority: {
          required: [
            makePriority('base_maximum_energy_shield', '+# to Maximum Energy Shield', true, 1),
            makePriority('base_fire_damage_resistance_%', '+#% to Fire Resistance', true, 2)
          ],
          optional: []
        }
      })
    ])

    const equippedEs = makeEquipment({
      itemClass: 'Body Armours',
      name: 'Old Vest',
      baseType: 'Vile Robe',
      slotCandidates: ['BodyArmour'],
      defences: { energyShield: 300 },
      resistances: { fire: 35 },
      explicits: ['+60 to maximum Energy Shield', '+35% to Fire Resistance']
    })
    const betterEs = makeEquipment({
      ...equippedEs,
      name: 'Better Vest',
      defences: { energyShield: 360 }
    })
    const tinyEsBump = makeEquipment({
      ...equippedEs,
      name: 'Tiny Bump Vest',
      defences: { energyShield: 310 }
    })

    expect(evaluateItemVerdict(betterEs, sheet, { equipped: { BodyArmour: equippedEs } }).verdict).toBe('upgrade')
    expect(evaluateItemVerdict(tinyEsBump, sheet, { equipped: { BodyArmour: equippedEs } }).verdict).toBe('sidegrade')

    // Armour (+80) and Evasion (+80) defence upgrades on equal score
    const armourSheet = makeSheet([
      makeBuildGear('BodyArmour', {
        priority: {
          required: [makePriority('base_maximum_life', '+# to Maximum Life', true, 1)],
          optional: []
        }
      })
    ])
    const eqArmour = makeEquipment({
      itemClass: 'Body Armours',
      name: 'Old Plate',
      baseType: 'Iron Cuirass',
      slotCandidates: ['BodyArmour'],
      defences: { armour: 500, evasion: 200 },
      explicits: ['+90 to maximum Life']
    })
    const betterArmour = makeEquipment({
      ...eqArmour,
      name: 'Heavy Plate',
      defences: { armour: 600, evasion: 200 }
    })
    const betterEvasion = makeEquipment({
      ...eqArmour,
      name: 'Nimble Garb',
      defences: { armour: 500, evasion: 300 }
    })
    expect(evaluateItemVerdict(betterArmour, armourSheet, { equipped: { BodyArmour: eqArmour } }).verdict).toBe('upgrade')
    expect(evaluateItemVerdict(betterEvasion, armourSheet, { equipped: { BodyArmour: eqArmour } }).verdict).toBe('upgrade')
  })

  it('skips Offhand/Offhand2 for 1H weapons when the build target offhand is a Focus/Shield/Buckler/Quiver', () => {
    const casterSheet = makeSheet([
      makeBuildGear('Weapon', {
        name: 'Arc Wand',
        baseType: 'Siphoning Wand',
        priority: {
          required: [makePriority('spell_damage_+%', '#% increased Spell Damage', true, 1)],
          optional: []
        }
      }),
      makeBuildGear('Offhand', {
        name: 'Storm Focus',
        baseType: 'Plumed Focus',
        priority: {
          required: [makePriority('spell_damage_+%', '#% increased Spell Damage', true, 1)],
          optional: []
        }
      })
    ])

    const strongWeapon = makeEquipment({
      itemClass: 'Wands',
      name: 'Equipped Wand',
      baseType: 'Siphoning Wand',
      slotCandidates: ['Weapon', 'Weapon2'],
      explicits: ['110% increased Spell Damage']
    })
    const candidateSceptre = makeEquipment({
      itemClass: 'Sceptres',
      name: 'Rattling Branch',
      baseType: 'Rattling Sceptre',
      slotCandidates: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
      explicits: ['85% increased Spell Damage']
    })

    // Even with Offhand empty (higher naive upgradeDelta), 1H weapon must NOT target the Plumed Focus slot
    const verdict = evaluateItemVerdict(candidateSceptre, casterSheet, {
      equipped: { Weapon: strongWeapon }
    })
    expect(verdict.slot).toBe('Weapon')

    // When the build genuinely uses a 1H weapon / Sceptre in Offhand, Offhand IS eligible
    const dualWieldSheet = makeSheet([
      makeBuildGear('Weapon', {
        name: 'Main Mace',
        baseType: 'Brigand Mace',
        priority: {
          required: [makePriority('physical_damage_+%', '#% increased Physical Damage', true, 1)],
          optional: []
        }
      }),
      makeBuildGear('Offhand', {
        name: 'Offhand Mace',
        baseType: 'War Pick',
        priority: {
          required: [makePriority('physical_damage_+%', '#% increased Physical Damage', true, 1)],
          optional: []
        }
      })
    ])
    const eqMainMace = makeEquipment({
      itemClass: 'One Hand Maces',
      name: 'Strong Main Mace',
      baseType: 'Brigand Mace',
      slotCandidates: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
      explicits: ['150% increased Physical Damage']
    })
    const candidateMace = makeEquipment({
      itemClass: 'One Hand Maces',
      name: 'Second Mace',
      baseType: 'War Pick',
      slotCandidates: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
      explicits: ['120% increased Physical Damage']
    })
    const dualVerdict = evaluateItemVerdict(candidateMace, dualWieldSheet, {
      equipped: { Weapon: eqMainMace }
    })
    expect(dualVerdict.slot).toBe('Offhand')
  })
})
