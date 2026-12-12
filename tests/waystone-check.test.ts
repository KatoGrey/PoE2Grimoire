import { describe, expect, it } from 'vitest'
import { checkWaystoneDanger } from '../src/main/poe2/waystone-check'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import {
  GEAR_SLOT_LABELS,
  type Ee2MapStat,
  type ParsedWaystone,
  type Poe2BuildSheet,
  type SkillGroup
} from '@shared/poe2-types'

function makeSheet(overrides?: {
  className?: string
  ascendancy?: string
  title?: string
  keystones?: string[]
  notables?: string[]
  groups?: SkillGroup[]
  gearPriorities?: Array<{ id: string; label: string }>
}): Poe2BuildSheet {
  const groups: SkillGroup[] = overrides?.groups ?? [
    {
      id: '0:0:Metadata/Items/Gems/SkillGemArc',
      active: {
        id: 'Metadata/Items/Gems/SkillGemArc',
        name: 'Arc',
        kind: 'active',
        attribute: 'int',
        tags: ['Lightning', 'Spell']
      },
      supports: [],
      weaponSet: 1,
      enabled: true
    },
    {
      id: '0:1:Metadata/Items/Gems/SpiritGemArchmage',
      active: {
        id: 'Metadata/Items/Gems/SpiritGemArchmage',
        name: 'Archmage',
        kind: 'spirit',
        attribute: 'int',
        spiritCost: 100,
        tags: ['Lightning', 'Persistent']
      },
      supports: [],
      weaponSet: 'both',
      enabled: true
    }
  ]

  return {
    key: 'guide:test',
    title: overrides?.title ?? 'Stormweaver Arc Archmage',
    className: overrides?.className ?? 'Sorceress',
    ascendancy: overrides?.ascendancy ?? 'Stormweaver',
    level: 90,
    variantIndex: 0,
    variantName: 'Endgame',
    variants: [{ index: 0, name: 'Endgame', level: 90 }],
    lootfilterLinks: [],
    skillSteps: [
      {
        index: 0,
        name: 'Endgame',
        minLevel: 80,
        groups,
        totalSpirit: 100
      }
    ],
    duplicateSupports: {},
    rotations: [],
    gear: overrides?.gearPriorities
      ? [
          {
            slot: 'BodyArmour',
            slotLabel: GEAR_SLOT_LABELS.BodyArmour,
            name: 'Chest',
            rarity: 'rare',
            implicits: [],
            explicits: [],
            enchants: [],
            runes: [],
            sockets: 0,
            priority: {
              required: overrides.gearPriorities.map((p, idx) => ({
                id: p.id,
                label: p.label,
                required: true,
                rank: idx + 1
              })),
              optional: []
            }
          }
        ]
      : [],
    jewels: [],
    spiritBudget: { total: 100, reserved: 100 },
    passivesSummary: {
      totalPoints: 80,
      ascendancyPoints: 8,
      weaponSet1Points: 0,
      weaponSet2Points: 0,
      keystones: overrides?.keystones ?? ['Chaos Inoculation', 'Mind Over Matter'],
      notables: overrides?.notables ?? [],
      attributePicks: { str: 0, dex: 0, int: 40 }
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

function makeWaystone(mods: string[], overrides?: Partial<ParsedWaystone>): ParsedWaystone {
  return {
    kind: 'waystone',
    raw: 'raw',
    name: 'Dread Waystone',
    baseType: 'Waystone (Tier 15)',
    rarity: 'rare',
    tier: 15,
    corrupted: false,
    mods,
    ...overrides
  }
}

describe('Waystone Danger Engine (checkWaystoneDanger)', () => {
  it('flags No Regeneration, Less Recovery Rate, and Elemental Reflect as avoid for ES/Mana elemental builds', () => {
    const sheet = makeSheet({
      keystones: ['Chaos Inoculation', 'Mind Over Matter']
    })

    const waystone = makeWaystone([
      'Players cannot Regenerate Life, Mana or Energy Shield',
      'Players have 60% less Recovery Rate of Life and Energy Shield',
      'Monsters reflect 18% of Elemental Damage',
      '25% increased Monster Life'
    ])

    const verdict = checkWaystoneDanger(waystone, sheet)
    expect(verdict.risk).toBe('avoid')
    expect(verdict.safeCount).toBe(1)
    expect(verdict.flaggedMods).toHaveLength(3)
    expect(verdict.flaggedMods.every((f) => f.severity === 'avoid' && f.source === 'build')).toBe(true)
    expect(verdict.headline).toMatch(/avoid/i)
  })

  it('flags Physical Reflect for physical builds without flagging Elemental Reflect', () => {
    const physSheet = makeSheet({
      className: 'Warrior',
      ascendancy: 'Titan',
      title: 'Titan Sunder Physical Slam',
      keystones: [],
      gearPriorities: [{ id: 'base_armour', label: '#% increased Armour' }],
      groups: [
        {
          id: '0:0:Metadata/Items/Gems/SkillGemSunder',
          active: {
            id: 'Metadata/Items/Gems/SkillGemSunder',
            name: 'Sunder',
            kind: 'active',
            attribute: 'str',
            tags: ['Attack', 'Physical', 'Slam']
          },
          supports: [],
          weaponSet: 1,
          enabled: true
        }
      ]
    })

    const waystone = makeWaystone([
      'Monsters reflect 18% of Physical Damage',
      'Monsters reflect 18% of Elemental Damage',
      'Players have 40% less Armour',
      '20% increased Monster Life'
    ])

    const verdict = checkWaystoneDanger(waystone, physSheet)
    expect(verdict.risk).toBe('avoid')
    expect(verdict.flaggedMods.map((f) => [f.mod, f.severity, f.source])).toEqual([
      ['Monsters reflect 18% of Physical Damage', 'avoid', 'build'],
      ['Players have 40% less Armour', 'caution', 'build']
    ])
    expect(verdict.safeCount).toBe(2)
  })

  it('matches Exiled Exchange 2 map rules with # numeric template wildcards and ignores desirable/seen decisions', () => {
    const sheet = makeSheet({
      className: 'Ranger',
      ascendancy: 'Deadeye',
      title: 'Deadeye Physical Bow',
      keystones: [],
      groups: [
        {
          id: '0:0:Metadata/Items/Gems/SkillGemSnipe',
          active: {
            id: 'Metadata/Items/Gems/SkillGemSnipe',
            name: 'Snipe',
            kind: 'active',
            attribute: 'dex',
            tags: ['Attack', 'Physical', 'Bow']
          },
          supports: [],
          weaponSet: 1,
          enabled: true
        }
      ]
    })

    const ee2Rules: Ee2MapStat[] = [
      { matcher: 'Monsters have +#% Monster Movement Speed', decision: 'warning' },
      { matcher: 'Area has patches of Burning Ground', decision: 'danger' },
      { matcher: 'Monsters gain #% of Damage as Extra Cold Damage', decision: 'danger' },
      { matcher: '#% increased Monster Life', decision: 'desirable' },
      { matcher: '#% increased Magic Monsters', decision: 'seen' }
    ]

    const waystone = makeWaystone([
      'Area has patches of Burning Ground',
      'Monsters gain 35% of Damage as Extra Cold Damage',
      'Monsters have +25% Monster Movement Speed',
      '30% increased Monster Life',
      '40% increased Magic Monsters'
    ])

    const verdict = checkWaystoneDanger(waystone, sheet, ee2Rules)
    expect(verdict.risk).toBe('avoid')
    expect(verdict.safeCount).toBe(2)
    expect(verdict.flaggedMods.map((f) => [f.mod, f.severity, f.source])).toEqual([
      ['Area has patches of Burning Ground', 'avoid', 'ee2'],
      ['Monsters gain 35% of Damage as Extra Cold Damage', 'avoid', 'ee2'],
      ['Monsters have +25% Monster Movement Speed', 'caution', 'ee2']
    ])
  })

  it('flags general PoE 2 high-lethality mods as caution and respects CI immunity to extra Chaos damage', () => {
    const ciSheet = makeSheet({
      keystones: ['Chaos Inoculation']
    })

    const waystone = makeWaystone([
      '-12% maximum Player Resistances',
      'Monsters deal 38% extra Damage as Fire',
      'Monsters have 300% increased Critical Hit Chance',
      'Monsters deal 35% extra Damage as Chaos',
      'Area contains 3 additional Packs of Magic Monsters'
    ])

    const verdict = checkWaystoneDanger(waystone, ciSheet)
    expect(verdict.risk).toBe('caution')
    expect(verdict.flaggedMods).toHaveLength(3)
    expect(verdict.flaggedMods.every((f) => f.severity === 'caution' && f.source === 'general')).toBe(true)
    expect(verdict.flaggedMods.some((f) => /Chaos/i.test(f.mod))).toBe(false)
    expect(verdict.safeCount).toBe(2)
  })

  it('deduplicates overlapping rules by mod text keeping highest severity (avoid > caution)', () => {
    const sheet = makeSheet({
      keystones: ['Chaos Inoculation']
    })

    const ee2Rules: Ee2MapStat[] = [
      // EE2 marks No Regen as only warning, while build marks it avoid -> avoid wins!
      { matcher: 'Players cannot Regenerate Life, Mana or Energy Shield', decision: 'warning' },
      // EE2 marks -max res as danger, while general marks it caution -> avoid (ee2) wins!
      { matcher: '-#% maximum Player Resistances', decision: 'danger' }
    ]

    const waystone = makeWaystone([
      'Players cannot Regenerate Life, Mana or Energy Shield',
      '-12% maximum Player Resistances'
    ])

    const verdict = checkWaystoneDanger(waystone, sheet, ee2Rules)
    expect(verdict.risk).toBe('avoid')
    expect(verdict.flaggedMods).toHaveLength(2)
    expect(verdict.safeCount).toBe(0)
    expect(verdict.flaggedMods[0]).toMatchObject({
      mod: 'Players cannot Regenerate Life, Mana or Energy Shield',
      severity: 'avoid',
      source: 'build'
    })
    expect(verdict.flaggedMods[1]).toMatchObject({
      mod: '-12% maximum Player Resistances',
      severity: 'avoid',
      source: 'ee2'
    })
  })

  it('returns safe for benign waystones and integrates with parsePoe2Clipboard', () => {
    const sheet = makeSheet()
    const raw = [
      'Item Class: Waystones',
      'Rarity: Rare',
      'Gilded Crossing',
      'Waystone (Tier 15)',
      '--------',
      'Waystone Tier: 15',
      'Waystone Drop Chance: +180%',
      '--------',
      'Item Level: 81',
      '--------',
      '25% increased Monster Life',
      '30% increased Magic Monsters'
    ].join('\n')

    const parsed = parsePoe2Clipboard(raw)
    expect(parsed?.kind).toBe('waystone')
    if (parsed?.kind === 'waystone') {
      const verdict = checkWaystoneDanger(parsed, sheet)
      expect(verdict.risk).toBe('safe')
      expect(verdict.flaggedMods).toEqual([])
      expect(verdict.safeCount).toBe(2)
      expect(verdict.headline).toMatch(/safe/i)
    }
  })

  it('flags Cannot Leech as avoid for leech builds and Less Evasion / Less Energy Shield as caution for matching builds', () => {
    const leechEvasionSheet = makeSheet({
      className: 'Ranger',
      ascendancy: 'Deadeye',
      title: 'Deadeye Leech Evasion',
      keystones: [],
      notables: ['Soul Thief', 'Essence Siphon'],
      gearPriorities: [
        { id: 'base_evasion', label: '#% increased Evasion' },
        { id: 'life_leech', label: '2% of Attack Damage Leeched as Life' }
      ],
      groups: [
        {
          id: '0:0:Metadata/Items/Gems/SkillGemLightningArrow',
          active: {
            id: 'Metadata/Items/Gems/SkillGemLightningArrow',
            name: 'Lightning Arrow',
            kind: 'active',
            attribute: 'dex',
            tags: ['Attack', 'Lightning', 'Bow']
          },
          supports: [],
          weaponSet: 1,
          enabled: true
        }
      ]
    })

    const ws1 = makeWaystone([
      'Monsters cannot be Leeched from',
      'Players have 40% less Evasion',
      'Players have 30% less Energy Shield'
    ])

    const v1 = checkWaystoneDanger(ws1, leechEvasionSheet)
    expect(v1.risk).toBe('avoid')
    expect(v1.flaggedMods.map((f) => [f.mod, f.severity, f.source])).toEqual([
      ['Monsters cannot be Leeched from', 'avoid', 'build'],
      ['Players have 40% less Evasion', 'caution', 'build']
    ])
    expect(v1.safeCount).toBe(1)

    // ES build gets caution for Less Energy Shield
    const esSheet = makeSheet({ keystones: ['Chaos Inoculation'] })
    const ws2 = makeWaystone(['Players have 30% less Energy Shield'])
    const v2 = checkWaystoneDanger(ws2, esSheet)
    expect(v2.risk).toBe('caution')
    expect(v2.flaggedMods[0]).toMatchObject({
      mod: 'Players have 30% less Energy Shield',
      severity: 'caution',
      source: 'build'
    })
  })

  it('flags Monsters gain #% of Physical/Elemental/Chaos Damage as Extra Damage while preserving CI Chaos immunity', () => {
    const ciSheet = makeSheet({ keystones: ['Chaos Inoculation'] })
    const nonCiSheet = makeSheet({ keystones: [] })

    const ws = makeWaystone([
      'Monsters gain 35% of Physical Damage as Extra Cold Damage',
      'Monsters gain 30% of Elemental Damage as Extra Fire Damage',
      'Monsters gain 35% of Physical Damage as Extra Chaos Damage'
    ])

    const ciVerdict = checkWaystoneDanger(ws, ciSheet)
    expect(ciVerdict.risk).toBe('caution')
    expect(ciVerdict.flaggedMods.map((f) => f.mod)).toEqual([
      'Monsters gain 35% of Physical Damage as Extra Cold Damage',
      'Monsters gain 30% of Elemental Damage as Extra Fire Damage'
    ])
    expect(ciVerdict.safeCount).toBe(1)

    const nonCiVerdict = checkWaystoneDanger(ws, nonCiSheet)
    expect(nonCiVerdict.risk).toBe('caution')
    expect(nonCiVerdict.flaggedMods).toHaveLength(3)
    expect(nonCiVerdict.safeCount).toBe(0)
  })
})
