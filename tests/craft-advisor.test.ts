import { describe, expect, it } from 'vitest'
import { analyzeCraftItem, solveSocketGaps } from '@shared/craft-advisor'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { buildReferenceCatalog } from '../src/main/gamedata/reference-data'
import type { ParsedEquipment, Poe2BuildSheet } from '@shared/poe2-types'
import { DEFAULT_CHARACTER, type Character } from '@shared/types'

const fallbackCatalog = buildReferenceCatalog(undefined, undefined, createGameDataLookup({}))

function makeSheet(overrides: Partial<Poe2BuildSheet> = {}): Poe2BuildSheet {
  return {
    key: 'guide:spark',
    title: 'Spark Stormweaver',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 90,
    variantIndex: 0,
    variantName: 'Endgame',
    variants: [{ index: 0, name: 'Endgame' }],
    lootfilterLinks: [],
    skillSteps: [],
    duplicateSupports: {},
    rotations: [],
    gear: [
      {
        slot: 'Boots',
        slotLabel: 'Boots',
        name: 'Endgame ES Boots',
        baseType: 'Satin Slippers',
        rarity: 'rare',
        implicits: [],
        explicits: [],
        enchants: [],
        runes: [],
        sockets: 1,
        priority: {
          required: [
            { id: 'movement_velocity_+%', label: '#% increased Movement Speed', required: true, rank: 1 },
            { id: 'base_maximum_energy_shield', label: '+# to maximum Energy Shield', required: true, rank: 2 },
            { id: 'base_fire_damage_resistance_%', label: '+#% to Fire Resistance', required: true, rank: 3 }
          ],
          optional: [
            { id: 'base_cold_damage_resistance_%', label: '+#% to Cold Resistance', required: false, rank: 4 },
            { id: 'additional_intelligence', label: '+# to Intelligence', required: false, rank: 5 }
          ]
        }
      },
      {
        slot: 'Weapon',
        slotLabel: 'Weapon I',
        name: 'Spark Wand',
        baseType: 'Siphoning Wand',
        rarity: 'rare',
        implicits: [],
        explicits: [],
        enchants: [],
        runes: [],
        sockets: 1,
        priority: {
          required: [
            { id: 'lightning_spell_skill_gem_level_+', label: '+# to Level of all Lightning Spell Skills', required: true, rank: 1 },
            { id: 'spell_damage_+%', label: '#% increased Spell Damage', required: true, rank: 2 },
            { id: 'cast_speed_+%', label: '#% increased Cast Speed', required: true, rank: 3 }
          ],
          optional: [
            { id: 'base_maximum_mana', label: '+# to maximum Mana', required: false, rank: 4 }
          ]
        }
      }
    ],
    jewels: [],
    spiritBudget: { total: 100, reserved: 100 },
    passivesSummary: {
      totalPoints: 90,
      ascendancyPoints: 8,
      weaponSet1Points: 0,
      weaponSet2Points: 0,
      keystones: [],
      notables: [],
      attributePicks: { str: 0, dex: 0, int: 10 }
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
    warnings: [],
    ...overrides
  }
}

function makeEquip(overrides: Partial<ParsedEquipment> = {}): ParsedEquipment {
  return {
    kind: 'equipment',
    raw: '',
    itemClass: 'Boots',
    rarity: 'rare',
    name: 'Storm Stride',
    baseType: 'Satin Slippers',
    slotCandidates: ['Boots'],
    ilvl: 81,
    quality: 0,
    sockets: 0,
    runes: [],
    enchants: [],
    requirements: { level: 65, int: 80 },
    implicits: [],
    explicits: [],
    fractured: [],
    desecrated: [],
    corrupted: false,
    ...overrides
  }
}

describe('analyzeCraftItem — crafting plans across PoE 2 item rarities and states', () => {
  it('keeps magic-only essences off a Normal base and offers Transmute and Alchemy as alternatives', () => {
    const boots = makeEquip({ rarity: 'normal', name: 'Satin Slippers', explicits: [] })
    const plan = analyzeCraftItem(boots, makeSheet(), fallbackCatalog, {
      'Orb of Alchemy': 0.5,
      'Essence of Haste': 2,
      'Omen of Sinistral Alchemy': 18
    })

    expect(plan.matchedSlot).toBe('Boots')
    expect(plan.missingPriorities.length).toBeGreaterThanOrEqual(3)
    expect(plan.steps.some((s) => /Transmutation/i.test(s.currency))).toBe(true)
    expect(plan.steps.some((s) => s.essence)).toBe(false)
    expect(plan.steps.some((s) => /Alchemy/i.test(s.currency) && /Sinistral Alchemy/i.test(s.omen ?? ''))).toBe(true)
    expect(plan.steps.find((s) => s.essence)).toBeUndefined()
  })

  it('plans Magic item upgrades with Augmentation (<2 mods), matching Essence, and Regal Orb', () => {
    const magicBoots = makeEquip({
      rarity: 'magic',
      name: 'Sprinter Satin Slippers',
      explicits: ['25% increased Movement Speed'],
      advancedAffixes: {
        prefixes: [{ name: "Sprinter's", tier: 2, text: '25% increased Movement Speed' }],
        suffixes: [],
        maxPrefixes: 1,
        maxSuffixes: 1,
        openPrefixes: 0,
        openSuffixes: 1
      }
    })
    const plan = analyzeCraftItem(magicBoots, makeSheet(), fallbackCatalog)

    expect(plan.affixPrecision).toBe('exact')
    expect(plan.openPrefixes).toBe(0)
    expect(plan.openSuffixes).toBe(1)
    expect(plan.matchedPriorities.some((p) => /Movement Speed/i.test(p.label))).toBe(true)
    expect(plan.steps.some((s) => /Augmentation/i.test(s.currency))).toBe(true)
    expect(plan.steps.find((s) => s.essence)?.essence).toBe('Essence of Insulation')
    expect(plan.steps.some((s) => /Regal Orb/i.test(s.currency))).toBe(true)
  })

  it('uses exact Ctrl+Alt+C open Prefix/Suffix slots to recommend Sinistral/Dextral/Greater Exaltation with live rates', () => {
    const rareBoots = makeEquip({
      rarity: 'rare',
      quality: 12,
      sockets: 0,
      explicits: [
        '30% increased Movement Speed',
        '+45 to maximum Energy Shield',
        '+32% to Cold Resistance'
      ],
      advancedAffixes: {
        prefixes: [
          { name: "Cheetah's", tier: 1, text: '30% increased Movement Speed' },
          { name: 'Resplendent', tier: 3, text: '+45 to maximum Energy Shield' }
        ],
        suffixes: [{ name: 'of the Yeti', tier: 2, text: '+32% to Cold Resistance' }],
        maxPrefixes: 3,
        maxSuffixes: 3,
        openPrefixes: 1,
        openSuffixes: 2
      }
    })

    const plan = analyzeCraftItem(rareBoots, makeSheet(), fallbackCatalog, {
      'Exalted Orb': 1,
      'Omen of Dextral Exaltation': 45,
      'Omen of Greater Exaltation': 30,
      "Artificer's Orb": 0.4,
      "Armourer's Scrap": 0.1
    })

    expect(plan.affixPrecision).toBe('exact')
    expect(plan.tip).toBeUndefined()
    expect(plan.openPrefixes).toBe(1)
    expect(plan.openSuffixes).toBe(2)
    // Missing Fire Resistance is a suffix -> recommends Omen of Dextral Exaltation
    const dextral = plan.steps.find((s) => /Omen of Dextral Exaltation/i.test(s.omen ?? ''))
    expect(dextral).toBeDefined()
    expect(dextral!.estimatedCost).toBe(46) // 45 omen + 1 exalt
    // Has 3 open slots -> recommends Omen of Greater Exaltation
    expect(plan.steps.some((s) => /Omen of Greater Exaltation/i.test(s.omen ?? ''))).toBe(true)
    // Missing socket & quality -> Artificer's Orb and Armourer's Scrap
    expect(plan.steps.some((s) => /Artificer's Orb/i.test(s.currency))).toBe(true)
    expect(plan.steps.some((s) => /Armourer's Scrap/i.test(s.currency))).toBe(true)
  })

  it('shows Ctrl+Alt+C tip on standard Ctrl+C copies and recommends Omen of Whittling for low-tier dead mods', () => {
    const standardCopy = makeEquip({
      rarity: 'rare',
      explicits: ['30% increased Movement Speed', '+12 to Accuracy Rating']
    })
    const stdPlan = analyzeCraftItem(standardCopy, makeSheet(), fallbackCatalog)
    expect(stdPlan.affixPrecision).toBe('estimated')
    expect(stdPlan.tip).toContain('Ctrl+Alt+C')
    expect(stdPlan.steps.some(s=>s.omen)).toBe(false)

    const withDeadLowTier = makeEquip({
      rarity: 'rare',
      quality: 20,
      sockets: 1,
      explicits: [
        '30% increased Movement Speed',
        '+55 to maximum Energy Shield',
        '+4 to maximum Life',
        '+38% to Fire Resistance',
        '+25% to Cold Resistance',
        '+6% to Light Radius'
      ],
      advancedAffixes: {
        prefixes: [
          { name: "Cheetah's", tier: 1, text: '30% increased Movement Speed' },
          { name: 'Resplendent', tier: 2, text: '+55 to maximum Energy Shield' },
          { name: 'Hale', tier: 10, text: '+4 to maximum Life' }
        ],
        suffixes: [
          { name: 'of the Magma', tier: 1, text: '+38% to Fire Resistance' },
          { name: 'of the Penguin', tier: 3, text: '+25% to Cold Resistance' },
          { name: 'of the Moth', tier: 8, text: '+6% to Light Radius' }
        ],
        maxPrefixes: 3,
        maxSuffixes: 3,
        openPrefixes: 0,
        openSuffixes: 0
      }
    })
    const whittlePlan = analyzeCraftItem(withDeadLowTier, makeSheet(), fallbackCatalog, {
      'Chaos Orb': 4,
      'Omen of Whittling': 120
    })
    const whittle = whittlePlan.steps.find((s) => /Omen of Whittling/i.test(s.omen ?? ''))
    expect(whittle).toBeDefined()
    expect(whittle!.estimatedCost).toBe(124)
    expect(whittle!.reason).not.toContain('+4 to maximum Life')
    expect(whittle!.risk).toBe('high')

    // Finished 6-mod item also gets a Vaal Orb / Omen of Corruption risk assessment warning
    const vaal = whittlePlan.steps.find((s) => /Vaal Orb/i.test(s.currency))
    expect(vaal).toBeDefined()
    expect(vaal!.risk).toBe('high')
    expect(vaal!.reason.toLowerCase()).toMatch(/irreplaceable|backup|brick/)
  })

  it('blocks affix crafting on Corrupted items and notes open Rune/Soul Core sockets only', () => {
    const corrupted = makeEquip({
      rarity: 'rare',
      corrupted: true,
      sockets: 1,
      explicits: ['25% increased Movement Speed']
    })
    const plan = analyzeCraftItem(corrupted, makeSheet(), fallbackCatalog)

    expect(plan.corrupted).toBe(true)
    expect(plan.steps).toHaveLength(1)
    expect(plan.steps[0].title.toLowerCase()).toContain('corrupted')
    expect(plan.steps[0].reason.toLowerCase()).toContain('rune')
    expect(plan.steps.some((s) => /Exalted|Chaos|Vaal|Essence/i.test(s.currency))).toBe(false)
  })
})

describe('solveSocketGaps — Rune & Soul Core Gap Optimizer', () => {
  it('recommends exact Runes & Soul Cores for uncapped Fire/Cold/Lightning/Chaos resistances, attributes, and Spirit deficit', () => {
    const char: Character = {
      ...DEFAULT_CHARACTER,
      level: 85,
      resistances: { fire: 45, cold: 75, lightning: 58, chaos: -10 },
      attributes: { str: 40, dex: 60, int: 110 },
      spirit: { total: 100, reserved: 130 },
      equipped: {
        Weapon: makeEquip({
          itemClass: 'Wands',
          slotCandidates: ['Weapon'],
          requirements: { level: 70, int: 135 }
        })
      }
    }

    const gaps = solveSocketGaps(char, fallbackCatalog.runes, makeSheet())

    const fire = gaps.find((g) => g.stat === 'Fire Resistance')
    expect(fire).toBeDefined()
    expect(fire!.deficit).toBe(30)
    expect(fire!.recommendedSlot).toBe('Armour')
    expect(fire!.rune.name).toMatch(/Desert Rune/i)
    expect(fire!.socketsNeeded).toBeGreaterThanOrEqual(2)

    // Cold is already 75% capped -> no recommendation
    expect(gaps.find((g) => g.stat === 'Cold Resistance')).toBeUndefined()

    const lightning = gaps.find((g) => g.stat === 'Lightning Resistance')
    expect(lightning).toBeDefined()
    expect(lightning!.rune.name).toMatch(/Storm Rune/i)

    const chaos = gaps.find((g) => g.stat === 'Chaos Resistance')
    expect(chaos).toBeDefined()
    expect(chaos!.rune.name).toMatch(/Tacati/i)

    const intGap = gaps.find((g) => g.stat === 'Intelligence')
    expect(intGap).toBeDefined()
    expect(intGap!.deficit).toBe(25)

    const spiritGap = gaps.find((g) => g.stat === 'Spirit')
    expect(spiritGap).toBeDefined()
    expect(spiritGap!.deficit).toBe(30)
    expect(spiritGap!.rune.name).toMatch(/Azcapa/i)
  })

  it('skips Chaos Resistance gap when build has Chaos Inoculation keystone', () => {
    const ciSheet = makeSheet({
      passivesSummary: {
        totalPoints: 90,
        ascendancyPoints: 8,
        weaponSet1Points: 0,
        weaponSet2Points: 0,
        keystones: ['Chaos Inoculation'],
        notables: [],
        attributePicks: { str: 0, dex: 0, int: 10 }
      }
    })
    const char: Character = {
      ...DEFAULT_CHARACTER,
      level: 85,
      resistances: { fire: 75, cold: 75, lightning: 75, chaos: -40 },
      spirit: { total: 120, reserved: 100 }
    }

    const gaps = solveSocketGaps(char, fallbackCatalog.runes, ciSheet)
    expect(gaps.find((g) => g.stat === 'Chaos Resistance')).toBeUndefined()
  })
})
