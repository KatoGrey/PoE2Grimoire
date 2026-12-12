import { describe, expect, it } from 'vitest'
import type { PassiveNodeView } from '@shared/poe2-types'
import { summarizePassiveTreeStats } from '@shared/passive-stats-summary'

function makeNode(partial: Partial<PassiveNodeView> & { id: number; name: string }): PassiveNodeView {
  return {
    kind: 'small',
    x: 0,
    y: 0,
    stats: [],
    taken: true,
    ...partial
  }
}

describe('summarizePassiveTreeStats', () => {
  it('charges the larger weapon set once and counts only the selected set’s bonuses and milestones', () => {
    const nodes = [
      makeNode({ id: 1, name: 'Shared', stats: ['+10 to Strength'] }),
      makeNode({ id: 2, name: 'Heavy', weaponSet: 1, kind: 'notable', stats: ['+15 to Strength'] }),
      makeNode({ id: 3, name: 'Glass', weaponSet: 2, kind: 'keystone', stats: ['-5 to Strength'] }),
      makeNode({ id: 4, name: 'Socket', weaponSet: 2, kind: 'jewel' })
    ]
    const now = new Set([1, 2, 3])
    const plan = new Set([1, 2, 3, 4])
    const first = summarizePassiveTreeStats(nodes, now, plan)
    const second = summarizePassiveTreeStats(nodes, now, plan, 2)
    for (const summary of [first, second]) {
      expect(summary).toMatchObject({ currentPoints: 2, plannedPoints: 3, hasWeaponSets: true })
    }
    expect(first.rows).toMatchObject([{ key: 'str', current: 25, planned: 25 }])
    expect(first.notables).toEqual({ current: 1, planned: 1 })
    expect(first.keystones.planned).toEqual([])
    expect(first.jewelSockets.planned).toBe(0)
    expect(second.rows).toMatchObject([{ key: 'str', current: 5, planned: 5 }])
    expect(second.notables.planned).toBe(0)
    expect(second.keystones.current).toEqual(['Glass'])
    expect(second.jewelSockets).toEqual({ current: 0, planned: 1 })
  })

  it('uses the checkpoint weapon assignments before a refund and retake changes them', () => {
    const first = makeNode({ id: 1, name: 'Haste', stats: ['4% increased Movement Speed'] })
    const second = makeNode({ id: 2, name: 'Mana', stats: ['+20 to maximum Mana'], weaponSet: 2 })
    const visits = new Map([[1, first], [2, second]])
    const final = [{ ...first, weaponSet: 2 as const }, { ...second, weaponSet: 1 as const }]
    const summary = summarizePassiveTreeStats(final, visits, new Set([1, 2]), 1)
    expect(summary.currentPoints).toBe(2)
    expect(summary.plannedPoints).toBe(1)
    expect(summary.rows).toMatchObject([
      { key: 'manaFlat', current: 0, planned: 20 },
      { key: 'moveSpeed', current: 4, planned: 0 }
    ])
  })

  it('ignores attribute scaling, conditional resistances and wrapped conditions', () => {
    const node = makeNode({
      id: 1,
      name: 'Natural Immunity',
      stats: [
        '+2 to Stun Threshold per Strength',
        '+2 to Ailment Threshold per Dexterity',
        '+1 to Stun Threshold per Dexterity',
        '+10 to Intelligence while Shapeshifted',
        '+10% to Fire Resistance while you have a Totem',
        '+5% to Fire Resistance per Cold Resistance',
        '12% increased Damage\nwhile holding a Shield',
        'While Shapeshifted:\n+12 to Strength',
        '+5 to Strength and Intelligence',
        '+7% to Cold and Lightning Resistances'
      ]
    })
    const ids = new Set([1])
    expect(summarizePassiveTreeStats([node], ids, ids).rows).toMatchObject([
      { key: 'str', current: 5 },
      { key: 'int', current: 5 },
      { key: 'coldRes', current: 7 },
      { key: 'lightningRes', current: 7 }
    ])
  })

  it('keeps spell and attack critical modifiers separate from global bonuses', () => {
    const node = makeNode({
      id: 1,
      name: 'Critical Hit',
      stats: [
        '12% increased Critical Hit Chance for Spells',
        '20% increased Critical Hit Chance with Attacks',
        '10% reduced Critical Hit Chance',
        '15% increased Critical Spell Damage Bonus',
        '25% increased Critical Damage Bonus for Attack Damage',
        '15% increased Critical Damage Bonus',
        '50% increased Critical Damage Bonus with Crossbows'
      ]
    })
    const ids = new Set([1])
    const summary = summarizePassiveTreeStats([node], ids, ids)
    expect(Object.fromEntries(summary.rows.map((r) => [r.key, r.current]))).toEqual({
      critChance: -10,
      spellCritChance: 12,
      attackCritChance: 20,
      critBonus: 15,
      spellCritBonus: 15,
      attackCritBonus: 25
    })
  })

  it('counts an already resolved travel choice once and keeps independent multiline bonuses', () => {
    const node = makeNode({
      id: 1,
      name: 'Attribute',
      attributeChoice: 'str',
      stats: ['+5 to Strength\n8% increased Attack Speed']
    })
    const ids = new Set([1])
    const summary = summarizePassiveTreeStats([node], ids, ids)
    expect(summary.rows).toMatchObject([{ key: 'str', current: 5 }, { key: 'attackSpeed', current: 8 }])
  })

  it('includes common direct bonuses from the planner without folding scoped variants into them', () => {
    const node = makeNode({
      id: 1,
      name: 'Planner modifiers',
      stats: [
        '15% increased Mana Regeneration Rate',
        '10% increased Life Regeneration rate',
        '5% increased Block chance',
        '12% increased Stun Threshold',
        '4% faster start of Energy Shield Recharge',
        '20% slower start of Energy Shield Recharge',
        '5% faster start of Energy Shield Recharge while Shapeshifted',
        '12% increased Accuracy Rating',
        '30% increased Stun Buildup',
        '15% increased Freeze Buildup',
        '8% reduced Skill Effect Duration',
        '12% increased Area of Effect',
        '6% increased Cooldown Recovery Rate',
        '5% increased Projectile Speed',
        '15% increased Totem Damage',
        '10% increased Attack Area Damage',
        '10% increased Area of Effect for Attacks',
        '15% increased Damage with Two Handed Weapons',
        '20% increased Accuracy Rating while Shapeshifted',
        'Minions have 15% increased maximum Life'
      ]
    })
    const ids = new Set([1])
    const summary = summarizePassiveTreeStats([node], ids, ids)
    expect(Object.fromEntries(summary.rows.map((r) => [r.key, r.current]))).toEqual({
      manaRegen: 15, lifeRegen: 10, blockChance: 5, stunThreshold: 12, esRechargeStart: -16,
      accuracy: 12, stunBuildup: 30, freezeBuildup: 15, skillDuration: -8, areaOfEffect: 12,
      cooldownRecovery: 6, projectileSpeed: 5, totemDmg: 15, attackAreaDmg: 10
    })
  })

  it('aggregates Current Checkpoint vs Full Build stats across Attributes, Defences, and Offence', () => {
    const nodes: PassiveNodeView[] = [
      makeNode({ id: 1, name: 'Start', kind: 'classStart' }),
      makeNode({
        id: 10,
        name: 'Travel Attribute',
        stats: ['+5 to any Attribute'],
        attributeChoice: 'int'
      }),
      makeNode({
        id: 11,
        name: 'Travel Attribute 2',
        stats: ['+5 to any Attribute'],
        attributeChoice: 'dex'
      }),
      makeNode({
        id: 12,
        name: 'Dual Attribute',
        stats: ['+5 to Dexterity and Intelligence', '+10 to all Attributes']
      }),
      makeNode({
        id: 13,
        name: 'Arcane Bulwark',
        kind: 'notable',
        stats: [
          '25% increased Maximum Energy Shield',
          '+12% to Fire and Cold Resistances',
          '+15 to Spirit'
        ]
      }),
      makeNode({
        id: 14,
        name: 'Tempest Surge',
        kind: 'notable',
        stats: [
          '20% increased Spell Damage',
          '15% increased Lightning Damage',
          '8% increased Cast Speed',
          '25% increased Critical Hit Chance',
          '+20% to Critical Damage Bonus'
        ]
      }),
      makeNode({
        id: 15,
        name: 'Jewel Socket',
        kind: 'jewel',
        stats: []
      }),
      makeNode({
        id: 16,
        name: 'Chaos Inoculation',
        kind: 'keystone',
        stats: ['Maximum Life becomes 1', 'Immune to Chaos Damage']
      }),
      makeNode({
        id: 17,
        name: 'Fleetfoot',
        kind: 'notable',
        stats: ['8% increased Movement Speed', '20% increased Evasion Rating', '10% increased Attack and Cast Speed']
      }),
      makeNode({
        id: 18,
        name: 'Jewel Socket 2',
        kind: 'jewel',
        stats: []
      }),
      makeNode({
        id: 19,
        name: 'Eldritch Battery',
        kind: 'keystone',
        stats: ['Converts all Energy Shield to Mana']
      })
    ]

    const takenUpTo = new Set([1, 10, 12, 13, 15, 16])
    const allPlanned = new Set([1, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19])

    const summary = summarizePassiveTreeStats(nodes, takenUpTo, allPlanned)

    // Excludes classStart from point counts
    expect(summary.currentPoints).toBe(5)
    expect(summary.plannedPoints).toBe(10)

    const byKey = new Map(summary.rows.map((r) => [r.key, r]))

    // Attributes: node 10 (+5 int), node 11 (+5 dex, planned only), node 12 (+5 dex & +5 int, +10 all)
    expect(byKey.get('int')).toMatchObject({ current: 10, planned: 10, category: 'attributes', unit: 'flat' })
    expect(byKey.get('dex')).toMatchObject({ current: 5, planned: 10, category: 'attributes', unit: 'flat' })
    expect(byKey.get('allAttr')).toMatchObject({ current: 10, planned: 10, category: 'attributes', unit: 'flat' })
    expect(byKey.has('str')).toBe(false)

    // Defences
    expect(byKey.get('esPct')).toMatchObject({ current: 25, planned: 25, category: 'defences', unit: 'pct' })
    expect(byKey.get('evasionPct')).toMatchObject({ current: 0, planned: 20, category: 'defences', unit: 'pct' })
    expect(byKey.get('fireRes')).toMatchObject({ current: 12, planned: 12, category: 'defences', unit: 'pct' })
    expect(byKey.get('coldRes')).toMatchObject({ current: 12, planned: 12, category: 'defences', unit: 'pct' })
    expect(byKey.get('spirit')).toMatchObject({ current: 15, planned: 15, category: 'defences', unit: 'flat' })

    // Offence
    expect(byKey.get('spellDmg')).toMatchObject({ current: 0, planned: 20, category: 'offence', unit: 'pct' })
    expect(byKey.get('lightningDmg')).toMatchObject({ current: 0, planned: 15, category: 'offence', unit: 'pct' })
    expect(byKey.get('castSpeed')).toMatchObject({ current: 0, planned: 18, category: 'offence', unit: 'pct' })
    expect(byKey.get('attackSpeed')).toMatchObject({ current: 0, planned: 10, category: 'offence', unit: 'pct' })
    expect(byKey.get('critChance')).toMatchObject({ current: 0, planned: 25, category: 'offence', unit: 'pct' })
    expect(byKey.get('critBonus')).toMatchObject({ current: 0, planned: 20, category: 'offence', unit: 'pct' })
    expect(byKey.get('moveSpeed')).toMatchObject({ current: 0, planned: 8, category: 'offence', unit: 'pct' })

    // Keystones, notables, jewel sockets
    expect(summary.keystones.current).toEqual(['Chaos Inoculation'])
    expect(summary.keystones.planned).toEqual(['Chaos Inoculation', 'Eldritch Battery'])
    expect(summary.notables).toEqual({ current: 1, planned: 3 })
    expect(summary.jewelSockets).toEqual({ current: 1, planned: 2 })
  })

  it('subtracts negative and reduced stats cleanly and handles combined defences & damage lines', () => {
    const nodes: PassiveNodeView[] = [
      makeNode({
        id: 1,
        name: 'Heavy Plate',
        stats: [
          '30% increased Armour and Energy Shield',
          '10% reduced Movement Speed',
          '12% increased Fire and Lightning Damage'
        ]
      }),
      makeNode({
        id: 2,
        name: 'Glass Cannon',
        stats: [
          '15% reduced Maximum Energy Shield',
          '5% increased Movement Speed',
          '-10 to Strength',
          '+25 to Strength'
        ]
      }),
      makeNode({
        id: 3,
        name: 'Hybrid Speed',
        stats: [
          '6% increased Skill Speed',
          '+10% to all Elemental Resistances',
          '8% increased Maximum Life',
          '12% increased Maximum Mana'
        ]
      })
    ]

    const ids = new Set([1, 2, 3])
    const summary = summarizePassiveTreeStats(nodes, ids, ids)
    const byKey = new Map(summary.rows.map((r) => [r.key, r]))

    expect(byKey.get('armourPct')?.current).toBe(30)
    expect(byKey.get('esPct')?.current).toBe(15) // 30 - 15
    expect(byKey.get('moveSpeed')?.current).toBe(-5) // -10 + 5
    expect(byKey.get('str')?.current).toBe(15) // 25 - 10
    expect(byKey.get('fireDmg')?.current).toBe(12)
    expect(byKey.get('lightningDmg')?.current).toBe(12)
    expect(byKey.get('skillSpeed')?.current).toBe(6)
    expect(byKey.get('allEleRes')?.current).toBe(10)
    expect(byKey.get('lifePct')?.current).toBe(8)
    expect(byKey.get('manaPct')?.current).toBe(12)
  })

  it('ignores per-scaling and enemy-targeted conditional lines while still aggregating minion damage', () => {
    const nodes: PassiveNodeView[] = [
      makeNode({
        id: 1,
        name: 'Pure Power',
        kind: 'notable',
        stats: [
          '2% increased Lightning Damage per 10 Intelligence',
          'Enemies take 15% increased Fire Damage',
          '+1% to Maximum Fire Resistance',
          'Minions deal 25% increased Damage'
        ]
      })
    ]
    const ids = new Set([1])
    const summary = summarizePassiveTreeStats(nodes, ids, ids)
    const byKey = new Map(summary.rows.map((r) => [r.key, r]))

    expect(byKey.has('lightningDmg')).toBe(false)
    expect(byKey.has('fireDmg')).toBe(false)
    expect(byKey.has('fireRes')).toBe(false)
    expect(byKey.get('minionDmg')?.current).toBe(25)
  })
})
