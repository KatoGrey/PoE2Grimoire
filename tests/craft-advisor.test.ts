import { describe, expect, it } from 'vitest'
import { analyzeCraftItem, solveSocketGaps } from '@shared/craft-advisor'
import { inferTemplateItemClass } from '@shared/craft-base'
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
      'Orb of Transmutation': 0.05,
      'Orb of Alchemy': 0.5,
      'Omen of Sinistral Alchemy': 18
    })

    expect(plan.matchedSlot).toBe('Boots')
    expect(plan.maxPrefixes).toBe(0)
    expect(plan.maxSuffixes).toBe(0)
    expect(plan.missingPriorities.length).toBeGreaterThanOrEqual(3)
    expect(plan.steps.some((s) => /Transmutation/i.test(s.currency))).toBe(true)
    expect(plan.steps.some((s) => s.essence)).toBe(false)
    expect(plan.steps.some((s) => /Alchemy/i.test(s.currency) && /Sinistral Alchemy/i.test(s.omen ?? ''))).toBe(true)
    expect(plan.steps.find((s) => s.essence)).toBeUndefined()
    const transmute = plan.steps.find((s) => /Transmutation/i.test(s.currency))
    expect(transmute).toBeDefined()
    expect(transmute!.reason).toMatch(/Magic/)
    expect(plan.steps.some((s) => /Perfect Essence/i.test(s.essence ?? s.currency))).toBe(false)
    const alch = plan.steps.find((s) => /Alchemy/i.test(s.currency) && /Sinistral Alchemy/i.test(s.omen ?? ''))
    expect(alch).toBeDefined()
    expect(alch!.estimatedCost).toBe(18.5)
  })

  it('plans Magic item upgrades with Augmentation (<2 mods), Magic-to-Rare (tier 0) Essence only, and Regal Orb', () => {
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
    expect(plan.steps.some((s) => /Essence/i.test(s.essence ?? s.currency))).toBe(true)
    expect(plan.steps.some((s) => /Perfect Essence/i.test(s.essence ?? s.currency))).toBe(false)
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

  it('does NOT waste Sinistral/Dextral Exaltation when the opposite affix side is already full and recommends Perfect Essence + Crystallisation on Rares', () => {
    const fullPrefixesBoots = makeEquip({
      rarity: 'rare',
      quality: 20,
      sockets: 1,
      explicits: [
        '30% increased Movement Speed',
        '+55 to maximum Energy Shield',
        '+30 to maximum Life',
        '+32% to Cold Resistance'
      ],
      advancedAffixes: {
        prefixes: [
          { name: "Cheetah's", tier: 1, text: '30% increased Movement Speed' },
          { name: 'Resplendent', tier: 2, text: '+55 to maximum Energy Shield' },
          { name: 'Stout', tier: 5, text: '+30 to maximum Life' }
        ],
        suffixes: [{ name: 'of the Yeti', tier: 2, text: '+32% to Cold Resistance' }],
        maxPrefixes: 3,
        maxSuffixes: 3,
        openPrefixes: 0,
        openSuffixes: 2
      }
    })

    // Only Exalted Orb priced; Omens unpriced -> combined Omen step must NOT return ~1 ex!
    const plan = analyzeCraftItem(fullPrefixesBoots, makeSheet(), fallbackCatalog, {
      'Exalted Orb': 1,
      'Perfect Essence of Flames': 25
    })

    expect(plan.steps.some((s) => /Sinistral Exaltation|Dextral Exaltation/i.test(s.omen ?? ''))).toBe(false)
    const plainExalt = plan.steps.find((s) => s.id === 'rare-exalt')
    expect(plainExalt?.reason.toLowerCase()).toContain('guaranteed')
    // Greater Exaltation has unpriced Omen -> estimatedCost must be undefined (not 1!)
    const greater = plan.steps.find((s) => /Greater Exaltation/i.test(s.omen ?? ''))
    expect(greater?.estimatedCost).toBeUndefined()
    // Perfect Essence of Flames is not an armour modifier. Supply an explicit
    // target to check that a compatible rare-only replacement still works.
    expect(plan.steps.some(s=>s.essence==='Perfect Essence of Flames')).toBe(false)
    const sheet=makeSheet()
    sheet.gear[0].priority.required.unshift({id:'base_spirit_from_equipment',label:'+# to Spirit',required:true,rank:1})
    const exact=analyzeCraftItem(fullPrefixesBoots,sheet,{...fallbackCatalog,essences:[{
      id:'CurrencyVerisiumAlloy8',name:'Mystic Alloy',tier:1,targetRarity:'rare',
      modEffects:[{category:'Boots',itemClasses:['Boots'],statIds:['base_spirit_from_equipment'],statSummary:'+10 to Spirit'}]
    }]})
    const replacement=exact.steps.find(s=>s.essence==='Mystic Alloy')
    expect(replacement?.omen).toMatch(/Crystallisation/i)
    expect(replacement?.risk).toBe('high')
  })

  it('sets 0/0 affix slots for Uniques, 2/2 for Rare Jewels, 1/1 for Flasks, multiplies Artificer cost, and isolates modMatchesAnyPriority', () => {
    const uniqueBody = makeEquip({
      itemClass: 'Body Armours',
      slotCandidates: ['BodyArmour'],
      rarity: 'unique',
      name: 'Ghostwrithe',
      baseType: 'Tattered Robe',
      sockets: 0,
      quality: 0,
      defences: { energyShield: 250 },
      explicits: ['+100 to maximum Energy Shield']
    })
    const uniquePlan = analyzeCraftItem(uniqueBody, makeSheet(), fallbackCatalog, {
      "Artificer's Orb": 0.5
    })
    expect(uniquePlan.maxPrefixes).toBe(0)
    expect(uniquePlan.maxSuffixes).toBe(0)
    expect(uniquePlan.openPrefixes).toBe(0)
    expect(uniquePlan.openSuffixes).toBe(0)
    // Body Armour needs 2 sockets -> 2 * 0.5 = 1
    expect(uniquePlan.steps.find((s) => /Artificer's Orb/i.test(s.currency))?.estimatedCost).toBe(1)

    const rareJewel = makeEquip({
      itemClass: 'Jewels',
      slotCandidates: [],
      rarity: 'rare',
      name: 'Hypnotic Eye',
      baseType: 'Sapphire',
      explicits: ['10% increased Spell Damage']
    })
    const jewelPlan = analyzeCraftItem(rareJewel, null, fallbackCatalog)
    expect(jewelPlan.maxPrefixes).toBe(2)
    expect(jewelPlan.maxSuffixes).toBe(2)

    const magicFlask = makeEquip({
      itemClass: 'Life Flasks',
      slotCandidates: ['Flask1'],
      rarity: 'magic',
      name: 'Ultimate Life Flask',
      baseType: 'Ultimate Life Flask',
      explicits: ['25% increased Amount Recovered']
    })
    const flaskPlan = analyzeCraftItem(magicFlask, null, fallbackCatalog)
    expect(flaskPlan.maxPrefixes).toBe(1)
    expect(flaskPlan.maxSuffixes).toBe(1)

    // Multi-line hybrid affix should match priority AND unrelated mod should NOT falsely match item-level defences
    const hybridBoots = makeEquip({
      rarity: 'rare',
      defences: { energyShield: 220 },
      explicits: ['+40 to maximum Energy Shield', '+10 to Light Radius'],
      advancedAffixes: {
        prefixes: [
          { name: 'Hybrid', tier: 2, text: '30% increased Energy Shield\n+40 to maximum Energy Shield' }
        ],
        suffixes: [{ name: 'of the Moth', tier: 7, text: '+10% to Light Radius' }],
        maxPrefixes: 3,
        maxSuffixes: 3,
        openPrefixes: 2,
        openSuffixes: 2
      }
    })
    const hybridPlan = analyzeCraftItem(hybridBoots, makeSheet(), fallbackCatalog)
    expect(hybridPlan.prefixes[0].matchesPriority).toBe(true)
    expect(hybridPlan.suffixes[0].matchesPriority).toBe(false)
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

  it('respects character level tiers (Lesser at lvl 20, Perfect at lvl 80), prefers All-slot attribute runes, and excludes limit-restricted pinnacle runes', () => {
    const runesWithPinnacle = [
      ...fallbackCatalog.runes,
      // Exercise both ends of the captured tier range independently of the offline subset.
      ...([['Lesser', 5, 10, 6], ['Perfect', 65, 22, 15]] as const).flatMap(
        ([tier, dropLevel, fire, strength]) => [
          {
            id: 'RuneFire' + tier, name: tier + ' Desert Rune', kind: 'Rune' as const, dropLevel,
            effects: [{ slot: 'Armour', stats: ['+' + fire + '% to Fire Resistance'] }]
          },
          {
            id: 'RuneStrength' + tier, name: tier + ' Robust Rune', kind: 'Rune' as const, dropLevel,
            effects: [{ slot: 'All', stats: ['+' + strength + ' to Strength'] }]
          }
        ]
      ),
      {
        id: 'Metadata/Items/SoulCores/LegacyOfGreymake',
        name: 'Legacy of Greymake',
        kind: 'SoulCore' as const,
        dropLevel: 65,
        limit: {group:'AldursLegacyLimit1',count:1},
        effects: [{ slot: 'Armour', stats: ['+40% to Fire Resistance'] }]
      }
    ]

    const lvl20: Character = {
      ...DEFAULT_CHARACTER,
      level: 20,
      resistances: { fire: 35, cold: 75, lightning: 75, chaos: 0 },
      attributes: { str: 20, dex: 20, int: 20 },
      equipped: {
        Helm: makeEquip({ itemClass: 'Helmets', slotCandidates: ['Helm'], requirements: { str: 30 } })
      }
    }
    const lowGaps = solveSocketGaps(lvl20, runesWithPinnacle, null)
    const lowFire = lowGaps.find((g) => g.stat === 'Fire Resistance')
    expect(lowFire?.rune.name).toBe('Lesser Desert Rune')
    const lowStr = lowGaps.find((g) => g.stat === 'Strength')
    expect(lowStr?.recommendedSlot).toBe('All')
    expect(lowStr?.rune.name).toMatch(/Lesser Robust Rune/i)

    const lvl80: Character = {
      ...DEFAULT_CHARACTER,
      level: 80,
      resistances: { fire: 35, cold: 75, lightning: 75, chaos: 50 },
      attributes: { str: 20, dex: 100, int: 100 },
      equipped: {
        Helm: makeEquip({ itemClass: 'Helmets', slotCandidates: ['Helm'], requirements: { str: 40 } })
      }
    }
    const highGaps = solveSocketGaps(lvl80, runesWithPinnacle, null)
    const highFire = highGaps.find((g) => g.stat === 'Fire Resistance')
    // Must pick unrestricted Perfect Desert Rune, NEVER limit-restricted Legacy of Greymake!
    expect(highFire?.rune.name).toBe('Perfect Desert Rune')
    expect(highFire?.rune.limit).toBeUndefined()
    const highStr = highGaps.find((g) => g.stat === 'Strength')
    expect(highStr?.recommendedSlot).toBe('All')
    expect(highStr?.rune.name).toMatch(/Perfect Robust Rune/i)
  })
})

describe('inferTemplateItemClass', () => {
  it('returns fixed slot classes immediately for non-weapon/offhand slots without running weapon regexes', () => {
    expect(
      inferTemplateItemClass({
        slot: 'BodyArmour',
        slotLabel: 'Body Armour',
        baseType: 'Energy Shield Body Armour',
        name: 'Energy Shield Body Armour'
      })
    ).toBe('Body Armours')

    expect(
      inferTemplateItemClass({
        slot: 'Gloves',
        slotLabel: 'Gloves',
        baseType: 'Spiked Gloves',
        name: 'Spiked Gloves'
      })
    ).toBe('Gloves')

    expect(
      inferTemplateItemClass({
        slot: 'Flask1',
        slotLabel: 'Flask 1',
        baseType: 'Ultimate Life Flask',
        name: 'Bubbling Ultimate Life Flask'
      })
    ).toBe('Flasks')

    expect(
      inferTemplateItemClass({
        slot: 'Charm1',
        slotLabel: 'Charm 1',
        baseType: 'Thawing Charm',
        name: 'Thawing Charm'
      })
    ).toBe('Charms')
  })

  it('infers weapon and offhand classes with word boundaries for Spiked Buckler, Felled Greatclub, Shortbow, Longbow, and Crossbows', () => {
    expect(
      inferTemplateItemClass({
        slot: 'Offhand',
        slotLabel: 'Off-Hand I',
        baseType: 'Spiked Buckler',
        name: 'Spiked Buckler'
      })
    ).toBe('Bucklers')

    expect(
      inferTemplateItemClass({
        slot: 'Weapon',
        slotLabel: 'Weapon I',
        baseType: 'Felled Greatclub',
        name: 'Felled Greatclub'
      })
    ).toBe('Two Hand Maces')

    expect(
      inferTemplateItemClass({
        slot: 'Weapon',
        slotLabel: 'Weapon I',
        baseType: 'Shortbow',
        name: 'Shortbow'
      })
    ).toBe('Bows')

    expect(
      inferTemplateItemClass({
        slot: 'Weapon',
        slotLabel: 'Weapon I',
        baseType: 'Longbow',
        name: 'Longbow'
      })
    ).toBe('Bows')

    expect(
      inferTemplateItemClass({
        slot: 'Weapon',
        slotLabel: 'Weapon I',
        baseType: 'Dyad Crossbow',
        name: 'Dyad Crossbow'
      })
    ).toBe('Crossbows')
  })
})
