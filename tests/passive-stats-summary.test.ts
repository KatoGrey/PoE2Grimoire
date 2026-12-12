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
