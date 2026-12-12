import { describe, expect, it } from 'vitest'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { buildReferenceCatalog } from '../src/main/gamedata/reference-data'
import { matchesOwnedEmotions } from '@shared/reference-types'

function makeSampleGameData() {
  const data = {
    soul_core_limits: {
      GenericLimit1: { limit: 1 },
      AbyssalEyeLimit1: { limit: 1 }
    },
    icons: {
      'currency/distilledemotions': [
        'diluteddistilledire',
        'diluteddistilledguilt',
        'distilledparanoia',
        'concentrateddistilledisolation'
      ],
      'currency/runes': ['firerune', 'coldrune'],
      'currency/soulcores': ['newsoulcoreice'],
      'currency/omens': ['voodooomens1dark', 'voodooomens2'],
      'currency/essence': ['lifeessencelesser'],
      '2dart/skillicons/passives': ['armourevasion', 'coldfirenode']
    },
    translations: [
      {
        name: 'global',
        data: [
          {
            ids: ['local_minimum_added_fire_damage', 'local_maximum_added_fire_damage'],
            English: [{ string: 'Adds {0} to {1} [Fire|Fire] Damage' }]
          },
          {
            ids: ['base_fire_damage_resistance_%'],
            English: [{ string: '{0}% to [Resistances|Fire Resistance]', format: ['+#'] }]
          },
          {
            ids: ['base_maximum_life'],
            English: [{ string: '{0} to maximum Life', format: ['+#'] }]
          },
          {
            ids: ['base_ignite_effect_+%'],
            English: [{ string: '{0}% increased [Ignite|Ignite] Magnitude' }]
          },
          {
            ids: ['non_skill_base_all_damage_%_to_gain_as_fire'],
            English: [{ string: 'Gain {0}% of Damage as Extra [Fire] Damage' }]
          }
        ]
      },
      {
        name: 'passive_skill',
        data: [
          {
            ids: ['armour_and_evasion_rating_+%'],
            English: [{ string: '{0}% increased [Armour] and [Evasion] Rating' }]
          },
          {
            ids: ['enemies_in_ignited_ground_take_+%_cold_damage'],
            English: [{ string: 'Enemies in Ignited Ground take {0}% increased Cold Damage' }]
          }
        ]
      }
    ],
    blight_recipes: [
      {
        oils: [
          'Metadata/Items/Currency/DistilledEmotion1',
          'Metadata/Items/Currency/DistilledEmotion1',
          'Metadata/Items/Currency/DistilledEmotion4'
        ],
        passive: 'armour_and_evasion14__'
      },
      {
        oils: [
          'Metadata/Items/Currency/DistilledEmotion4',
          'Metadata/Items/Currency/DistilledEmotion10',
          'Metadata/Items/Currency/DistilledEmotion10'
        ],
        passive: 'DeliriumAnoint_DesertsScorn'
      }
    ],
    items: {
      'Metadata/Items/Currency/DistilledEmotion1': {
        name: 'Diluted Liquid Ire',
        item_class: 'StackableCurrency',
        oil_tier: 1,
        visual_identity: { dds_file: 'currency/distilledemotions/diluteddistilledire' }
      },
      'Metadata/Items/Currency/DistilledEmotion2': {
        name: 'Diluted Liquid Guilt',
        item_class: 'StackableCurrency',
        oil_tier: 2,
        visual_identity: { dds_file: 'currency/distilledemotions/diluteddistilledguilt' }
      },
      'Metadata/Items/Currency/DistilledEmotion4': {
        name: 'Liquid Paranoia',
        item_class: 'StackableCurrency',
        oil_tier: 4,
        visual_identity: { dds_file: 'currency/distilledemotions/distilledparanoia' }
      },
      'Metadata/Items/Currency/DistilledEmotion10': {
        name: 'Concentrated Liquid Isolation',
        item_class: 'StackableCurrency',
        oil_tier: 10,
        visual_identity: { dds_file: 'currency/distilledemotions/concentrateddistilledisolation' }
      },
      'Metadata/Items/SoulCores/RuneFire': {
        name: 'Desert Rune',
        item_class: 'SoulCore',
        drop_level: 31,
        visual_identity: { dds_file: 'currency/runes/firerune' },
        soul_core: {
          type: 'Rune',
          stats: {
            'Martial Weapon': {
              stats: {
                local_minimum_added_fire_damage: 7,
                local_maximum_added_fire_damage: 11
              },
              bondedStats: {
                'base_ignite_effect_+%': 30
              }
            },
            'Wand or Staff': {
              stats: {
                'non_skill_base_all_damage_%_to_gain_as_fire': 14
              },
              bondedStats: {}
            },
            Armour: {
              stats: {
                'base_fire_damage_resistance_%': 14
              },
              bondedStats: {
                base_maximum_life: 20
              }
            }
          }
        }
      },
      'Metadata/Items/SoulCores/SoulCoreSpecial1': {
        name: "Hayoxi's Soul Core of Heatproofing",
        item_class: 'SoulCore',
        drop_level: 65,
        visual_identity: { dds_file: 'currency/soulcores/newsoulcoreice' },
        soul_core: {
          type: 'SoulCore',
          limit: 'GenericLimit1',
          stats: {
            Helmet: {
              stats: {
                'base_armour_%_applies_to_cold_damage': 40
              },
              bondedStats: {}
            }
          }
        }
      },
      'Metadata/Items/SoulCores/AmanamusGaze': {
        name: "Amanamu's Gaze",
        item_class: 'SoulCore',
        drop_level: 65,
        soul_core: {
          type: 'AbyssalEye',
          limit: 'AbyssalEyeLimit1',
          stats: {
            Helmet: {
              stats: { 'base_maximum_life': 30 },
              bondedStats: {}
            }
          }
        }
      },
      'Metadata/Items/SoulCores/TalismanSpecial1': {
        name: 'Idol of Sirrius',
        item_class: 'SoulCore',
        drop_level: 65,
        soul_core: {
          type: 'Idol',
          stats: {
            Gloves: {
              stats: { 'attack_speed_+%': 8 },
              bondedStats: {}
            }
          }
        }
      },
      'Metadata/Items/QuestItems/SoulCores/RuneBlankQuest': {
        name: 'Blank Rune',
        item_class: 'QuestItem'
      },
      'Metadata/Items/Currency/CurrencyLesserEssenceLife': {
        name: 'Lesser Essence of the Body',
        item_class: 'StackableCurrency',
        visual_identity: { dds_file: 'currency/essence/lifeessencelesser' }
      },
      'Metadata/Items/Currency/CurrencyLesserEssenceDefences': {
        name: 'Lesser Essence of Enhancement',
        item_class: 'StackableCurrency'
      },
      'Metadata/Items/Currency/CurrencyPerfectEssenceLife': {
        name: 'Perfect Essence of the Body',
        item_class: 'StackableCurrency'
      },
      'Metadata/Items/Currency/CurrencyEssenceAbyss': {
        name: 'Essence of the Abyss',
        item_class: 'StackableCurrency'
      },
      'Metadata/Items/Currency/OmenOnChaosLowestLevelMod': {
        name: 'Omen of Whittling',
        item_class: 'Omen',
        visual_identity: { dds_file: 'currency/omens/voodooomens1dark' },
        properties: {
          description: 'While this item is active in your inventory your next\nChaos Orb will remove the lowest level modifier'
        }
      },
      'Metadata/Items/Currency/OmenOnExaltAddPrefixes': {
        name: 'Omen of Sinistral Exaltation',
        item_class: 'Omen',
        visual_identity: { dds_file: 'currency/omens/voodooomens2' },
        properties: {
          description: 'While active your next [Exalted Orb] will add only [Prefix] modifiers'
        }
      },
      'Metadata/Items/Currency/OmenOnDeathPreventExpLoss': {
        name: 'Omen of Amelioration',
        item_class: 'Omen',
        properties: {
          description: 'Prevents 75% of experience loss on death'
        }
      },
      'Metadata/Items/Currency/OmenOnVaalRemoveDoNothingOutcome': {
        name: 'Omen of Corruption',
        item_class: 'Omen',
        properties: {
          description: 'Removes the no-change outcome from your next Vaal Orb'
        }
      },
      'Metadata/Items/Currency/OmenOnAlchemyMaximumPrefixes': {
        name: 'Omen of Sinistral Alchemy',
        item_class: 'Omen',
        properties: {
          description: 'Your next Orb of Alchemy grants maximum Prefix modifiers'
        }
      },
      'Metadata/Items/Expedition/Expedition2LogbookSpecial': {
        name: "Aldur's Saga",
        item_class: 'Omen',
        properties: { description: 'Logbook saga, not a crafting Omen' }
      }
    },
    essences: {
      'Metadata/Items/Currency/CurrencyLesserEssenceLife': {
        tier: 0,
        upgrade: 'Metadata/Items/Currency/CurrencyEssenceLife',
        mods: [
          { type: 'ArmourBelt', mod: 'IncreasedLife3' },
          { type: 'AmuletRing', mod: 'IncreasedLife2' }
        ]
      },
      'Metadata/Items/Currency/CurrencyLesserEssenceDefences': {
        tier: 0,
        mods: [
          {
            type: 'ArmourBelt',
            display_mod: 'EssenceDisplayDefences1',
            random_mods: ['LocalArmour1', 'LocalEvasion1']
          }
        ]
      },
      'Metadata/Items/Currency/CurrencyPerfectEssenceLife': {
        tier: 1,
        mods: [{ type: 'ArmourBelt', mod: 'IncreasedLife3' }]
      },
      'Metadata/Items/Currency/CurrencyEssenceAbyss': {
        tier: 1,
        mods: [
          {
            type: 'ArmourBelt',
            text: '[MarkofAbyssalLord|Mark of the Abyssal Lord]',
            random_mods: ['EssenceAbyssPrefix', 'EssenceAbyssSuffix']
          }
        ]
      }
    },
    essence_categories: {
      ArmourBelt: {
        item_classes: ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt'],
        text: '[EquipArmour|Armour] or Belt'
      },
      AmuletRing: {
        item_classes: ['Ring', 'Amulet'],
        text: '[Jewellery]'
      }
    },
    mods: {
      IncreasedLife3: {
        stats: [{ id: 'base_maximum_life', min: 30, max: 39 }]
      },
      IncreasedLife2: {
        stats: [{ id: 'base_maximum_life', min: 20, max: 29 }]
      },
      EssenceDisplayDefences1: {
        stats: [{ id: 'essence_grants_armour_evasion_energy_shield_+%_', min: 27, max: 42 }]
      }
    }
  }

  const tree = {
    passive_skills: {
      armour_and_evasion14__: {
        name: 'Sturdy Metal',
        icon: '2dart/skillicons/passives/armourevasion',
        stats: { 'armour_and_evasion_rating_+%': 30 },
        is_notable: true
      },
      DeliriumAnoint_DesertsScorn: {
        name: "Desert's Scorn",
        icon: '2dart/skillicons/passives/coldfirenode',
        stats: { 'enemies_in_ignited_ground_take_+%_cold_damage': 25 },
        is_notable: true,
        is_anointment_only: true
      }
    }
  }

  return { data, tree }
}

describe('buildReferenceCatalog — real data.min.json & tree405.json indexing', () => {
  it('resolves blight_recipes into ordered Liquid Emotions & Anoints with stats, icons, and anointOnly flag', () => {
    const { data, tree } = makeSampleGameData()
    const lookup = createGameDataLookup({ data, tree })
    const catalog = buildReferenceCatalog(data, tree, lookup)

    expect(catalog.source).toBe('gamedata')
    expect(catalog.emotions.map((e) => [e.tier, e.name])).toEqual([
      [1, 'Diluted Liquid Ire'],
      [2, 'Diluted Liquid Guilt'],
      [4, 'Liquid Paranoia'],
      [10, 'Concentrated Liquid Isolation']
    ])
    expect(catalog.emotions[0].icon).toContain('#tile=0')

    expect(catalog.anoints).toHaveLength(2)
    const sturdy = catalog.anoints.find((a) => a.passiveKey === 'armour_and_evasion14__')
    expect(sturdy).toBeDefined()
    expect(sturdy!.passiveName).toBe('Sturdy Metal')
    expect(sturdy!.anointOnly).toBe(false)
    expect(sturdy!.stats).toEqual(['30% increased Armour and Evasion Rating'])
    expect(sturdy!.icon).toContain('#tile=0')
    expect(sturdy!.emotions.map((e) => e.name)).toEqual([
      'Diluted Liquid Ire',
      'Diluted Liquid Ire',
      'Liquid Paranoia'
    ])

    const desert = catalog.anoints.find((a) => a.passiveKey === 'DeliriumAnoint_DesertsScorn')
    expect(desert).toBeDefined()
    expect(desert!.passiveName).toBe("Desert's Scorn")
    expect(desert!.anointOnly).toBe(true)
    expect(desert!.stats).toEqual(['Enemies in Ignited Ground take 25% increased Cold Damage'])
  })

  it('indexes Runes, Soul Cores, and Idols with per-slot stats and bondedStats while skipping quest items', () => {
    const { data, tree } = makeSampleGameData()
    const lookup = createGameDataLookup({ data, tree })
    const catalog = buildReferenceCatalog(data, tree, lookup)

    expect(catalog.runes.map((r) => r.name)).not.toContain('Blank Rune')
    expect(catalog.runes).toHaveLength(4)

    const desertRune = catalog.runes.find((r) => r.id === 'Metadata/Items/SoulCores/RuneFire')
    expect(desertRune).toBeDefined()
    expect(desertRune!.kind).toBe('Rune')
    expect(desertRune!.limit).toBeUndefined()
    expect(desertRune!.dropLevel).toBe(31)
    expect(desertRune!.icon).toContain('#tile=0')

    const martial = desertRune!.effects.find((e) => e.slot === 'Martial Weapon')
    expect(martial?.stats).toEqual(['Adds 7 to 11 Fire Damage'])
    expect(martial?.bondedStats).toEqual(['30% increased Ignite Magnitude'])

    const armour = desertRune!.effects.find((e) => e.slot === 'Armour')
    expect(armour?.stats).toEqual(['+14% to Fire Resistance'])
    expect(armour?.bondedStats).toEqual(['+20 to maximum Life'])

    const soulCore = catalog.runes.find((r) => r.id === 'Metadata/Items/SoulCores/SoulCoreSpecial1')
    expect(soulCore?.kind).toBe('SoulCore')
    expect(soulCore?.limit).toEqual({ group: 'GenericLimit1', count: 1 })
    expect(soulCore?.effects[0].slot).toBe('Helmet')
    expect(soulCore?.effects[0].stats[0]).toContain('40')

    const idol = catalog.runes.find((r) => r.id === 'Metadata/Items/SoulCores/TalismanSpecial1')
    expect(idol?.kind).toBe('Idol')
    expect(idol?.kindLabel).toBe('Idol')

    const gaze = catalog.runes.find((r) => r.id === 'Metadata/Items/SoulCores/AmanamusGaze')
    expect(gaze?.kind).toBe('AbyssalEye')
    expect(gaze?.kindLabel).toBe('Abyssal Eye')
    expect(gaze?.limit).toEqual({ group: 'AbyssalEyeLimit1', count: 1 })
  })

  it('resolves item types and shared socket limits without treating unknown types as idols', () => {
    const socketable = (type: string, limit?: string) => ({
      name: type, item_class: 'SoulCore', soul_core: {
        type, limit, stats: { Helmet: { stats: ['Effect'] } }
      }
    })
    const data = {
      soul_core_limits: { AncientAugment: { limit: 1 }, GenericLimit1: { limit: 1 } },
      items: {
        'Metadata/Items/SoulCores/First': socketable('AbyssalEye', 'GenericLimit1'),
        'Metadata/Items/SoulCores/Second': socketable('CongealedMist', 'AncientAugment'),
        'Metadata/Items/SoulCores/Third': socketable('Unrecognised', 'missing')
      }
    }
    const catalog = buildReferenceCatalog(data, {}, createGameDataLookup({ data }))
    const byName = new Map(catalog.runes.map((r) => [r.name, r]))
    expect(byName.get('AbyssalEye')).toMatchObject({ kind: 'AbyssalEye', limit: { group: 'GenericLimit1', count: 1 } })
    expect(byName.get('CongealedMist')).toMatchObject({ kind: 'CongealedMist', limit: { group: 'AncientAugment', count: 1 } })
    expect(byName.get('Unrecognised')?.kind).toBe('Other')
    expect(byName.get('Unrecognised')?.limit).toBeUndefined()
  })

  it('rejects missing ingredients, incomplete triples, conflicting orders and unmatched passive keys', () => {
    const { data, tree } = makeSampleGameData()
    const r = data.blight_recipes[0]
    const recipes = [
      { ...r, oils: r.oils.slice(1) },
      { ...r, oils: [...r.oils, r.oils[0]] },
      { ...r, oils: ['missing', ...r.oils.slice(1)] },
      { ...r, passive: 'missing' }
    ]
    const index = (blight_recipes: typeof recipes) =>
      buildReferenceCatalog({ ...data, blight_recipes }, tree, createGameDataLookup({ data, tree }))
    expect(index(recipes).anoints).toEqual([])
    expect(index([r, { ...r, passive: data.blight_recipes[1].passive }]).anoints).toEqual([])
    expect(index([r, r]).anoints).toHaveLength(1)
    expect(buildReferenceCatalog(data, {}, createGameDataLookup({ data })).anoints).toEqual([])
  })

  it('does not mix bundled socketables or recipes into a partial cached catalog', () => {
    const { data, tree } = makeSampleGameData()
    const catalog = buildReferenceCatalog({ essences: data.essences }, tree, createGameDataLookup({ data, tree }))
    expect(catalog.source).toBe('gamedata')
    expect(catalog.anoints).toEqual([])
    expect(catalog.runes).toEqual([])
  })

  it('indexes Essences including multi-option display_mod/text/random_mods and sets targetRarity accurately', () => {
    const { data, tree } = makeSampleGameData()
    const lookup = createGameDataLookup({ data, tree })
    const catalog = buildReferenceCatalog(data, tree, lookup)

    expect(catalog.essences).toHaveLength(4)
    const body = catalog.essences.find((e) => e.name === 'Lesser Essence of the Body')!
    expect(body.tier).toBe(0)
    expect(body.targetRarity).toBe('magic')
    expect(body.icon).toContain('#tile=0')
    expect(body.modEffects).toHaveLength(2)
    expect(body.modEffects[0].category).toBe('Armour or Belt')
    expect(body.modEffects[0].itemClasses).toContain('Body Armour')
    expect(body.modEffects[0].statSummary).toContain('30')
    expect(body.modEffects[0].statSummary).toContain('39')
    expect(body.modEffects[0].statSummary.toLowerCase()).toContain('life')
    expect(body.modEffects[0].statIds).toEqual(['base_maximum_life'])

    const enhancement = catalog.essences.find((e) => e.name === 'Lesser Essence of Enhancement')!
    expect(enhancement.targetRarity).toBe('magic')
    expect(enhancement.modEffects).toHaveLength(1)
    expect(enhancement.modEffects[0].statSummary).toContain('27')
    expect(enhancement.modEffects[0].statIds).toEqual([])

    const perfectBody = catalog.essences.find((e) => e.name === 'Perfect Essence of the Body')!
    expect(perfectBody.tier).toBe(1)
    expect(perfectBody.targetRarity).toBe('rare')

    const abyss = catalog.essences.find((e) => e.name === 'Essence of the Abyss')!
    expect(abyss.targetRarity).toBe('rare')
    expect(abyss.modEffects).toHaveLength(1)
    expect(abyss.modEffects[0].statSummary).toBe('Mark of the Abyssal Lord')
    expect(abyss.modEffects[0].statIds).toEqual([])
  })

  it('keeps random, text-only and unresolved effects available as reference without guaranteeing them', () => {
    const { data, tree } = makeSampleGameData()
    const id = 'Metadata/Items/Currency/CurrencyLesserEssenceLife'
    const possible = { type: 'ArmourBelt', mod: 'IncreasedLife3' }
    const indexed = {
      ...data,
      essences: {
        [id]: { tier: 0, mods: [
          { type: 'ArmourBelt', display_mod: 'IncreasedLife3' },
          { type: 'ArmourBelt', random_mods: ['IncreasedLife3', 'IncreasedLife2'] },
          { ...possible, random_mods: ['IncreasedLife2'] },
          { ...possible, text: 'Allocates a random Notable Passive Skill' },
          { ...possible, mod: 'AbsentFromTheCache' }
        ] }
      }
    }
    const [entry] = buildReferenceCatalog(indexed, tree, createGameDataLookup({ data: indexed, tree })).essences
    expect(entry.modEffects).toHaveLength(5)
    expect(entry.modEffects[1].statSummary).toContain('30')
    expect(entry.modEffects[1].statSummary).toContain('20')
    expect(entry.modEffects.every((effect) => effect.statIds?.length === 0)).toBe(true)
  })

  it('uses the item description over tier, and leaves unrelated or ambiguous item rarities unknown', () => {
    const { data, tree } = makeSampleGameData()
    const effect = { type: 'ArmourBelt', mod: 'IncreasedLife3' }
    const indexed = {
      ...data,
      items: {
        alloy: { name: 'Celestial Alloy', properties: { description:
          'Removes a random modifier and augments a [ItemRarity|Rare] item with a new guaranteed modifier'
        } },
        magic: { name: 'Upgrade', properties: { description:
          'Upgrades a [ItemRarity|Magic] item to a [ItemRarity|Rare] item, adding a guaranteed modifier'
        } },
        other: { name: 'Unknown', properties: { description: 'Use on an item' } }
      },
      essences: {
        alloy: { tier: 0, mods: [effect] },
        magic: { tier: 1, mods: [effect] },
        other: { tier: 0, mods: [effect] },
        missing: { mods: [effect] }
      }
    }
    const entries = buildReferenceCatalog(indexed, tree, createGameDataLookup({ data: indexed, tree })).essences
    const byId = new Map(entries.map((e) => [e.id, e]))
    expect(byId.get('alloy')?.targetRarity).toBe('rare')
    expect(byId.get('magic')?.targetRarity).toBe('magic')
    expect(byId.get('other')?.targetRarity).toBeUndefined()
    expect(byId.get('missing')?.targetRarity).toBeUndefined()
  })

  it('indexes crafting & survival Omens with clean summaries and excludes non-Omen Sagas', () => {
    const { data, tree } = makeSampleGameData()
    const lookup = createGameDataLookup({ data, tree })
    const catalog = buildReferenceCatalog(data, tree, lookup)

    expect(catalog.omens.map((o) => o.name)).not.toContain("Aldur's Saga")
    expect(catalog.omens).toHaveLength(5)

    const byName = new Map(catalog.omens.map((o) => [o.name, o]))
    expect(byName.get('Omen of Whittling')?.category).toBe('chaos')
    expect(byName.get('Omen of Sinistral Exaltation')?.category).toBe('exalt')
    expect(byName.get('Omen of Sinistral Exaltation')?.summary).not.toContain('[')
    expect(byName.get('Omen of Amelioration')?.category).toBe('survival')
    expect(byName.get('Omen of Corruption')?.category).toBe('vaal')
    expect(byName.get('Omen of Sinistral Alchemy')?.category).toBe('alchemy')
  })
})

describe('buildReferenceCatalog — graceful fallback without cached game data', () => {
  it('withholds recipes offline and limits socket advice to known core effects', () => {
    const emptyLookup = createGameDataLookup({})
    const catalog = buildReferenceCatalog(undefined, undefined, emptyLookup)

    expect(catalog.source).toBe('fallback')
    expect(catalog.anoints).toEqual([])
    expect(catalog.emotions).toEqual([])
    const effects = (name: string) => catalog.runes.find((r) => r.name === name)?.effects
    expect(effects('Greater Desert Rune')).toContainEqual({ slot: 'Martial Weapon', stats: ['Adds 13 to 16 Fire Damage'] })
    expect(effects('Soul Core of Tacati')).toContainEqual({ slot: 'Armour', stats: ['+13% to Chaos Resistance'] })
    expect(effects('Soul Core of Azcapa')?.some((e) => e.slot === 'Armour')).toBe(false)
    expect(effects('Resolve Rune')).toContainEqual({ slot: 'All', stats: ['+9 to Intelligence'] })
    expect(catalog.runes.length).toBeGreaterThanOrEqual(12)
    const runeNames = catalog.runes.map((r) => r.name)
    expect(runeNames).toContain('Desert Rune')
    expect(runeNames).toContain('Glacial Rune')
    expect(runeNames).toContain('Storm Rune')
    expect(runeNames).toContain('Iron Rune')
    expect(runeNames).toContain('Greater Desert Rune')
    expect(runeNames).toContain('Soul Core of Tacati')

    expect(catalog.essences.length).toBeGreaterThanOrEqual(8)
    expect(catalog.essences.every((e) => e.targetRarity && e.modEffects.every((m) => m.statIds?.length))).toBe(true)
    expect(catalog.omens.length).toBeGreaterThanOrEqual(8)
    expect(catalog.omens.some((o) => o.name === 'Omen of Whittling')).toBe(true)
    expect(catalog.omens.some((o) => o.name === 'Omen of Sinistral Exaltation')).toBe(true)
  })
})

describe('matchesOwnedEmotions — multiset duplicate-emotion recipe matching', () => {
  const ire = { id: 'ire', name: 'Diluted Liquid Ire', tier: 1 }
  const greed = { id: 'greed', name: 'Diluted Liquid Greed', tier: 3 }
  const ireIreGreed = { emotions: [ire, ire, greed] }
  const tripleIre = { emotions: [ire, ire, ire] }

  it('rejects duplicate-emotion recipes when owned count is insufficient and matches when counts cover multiplicity', () => {
    expect(matchesOwnedEmotions(ireIreGreed, {})).toBe(false)
    expect(matchesOwnedEmotions(ireIreGreed, { ire: 1, greed: 1 })).toBe(false)
    expect(matchesOwnedEmotions(ireIreGreed, { ire: 2, greed: 1 })).toBe(true)
    expect(matchesOwnedEmotions(tripleIre, { ire: 2 })).toBe(false)
    expect(matchesOwnedEmotions(tripleIre, { ire: 3 })).toBe(true)
  })

  it('requires a complete recipe and whole quantities for each ingredient', () => {
    expect(matchesOwnedEmotions({ emotions: [ire] }, { ire: 1 })).toBe(false)
    expect(matchesOwnedEmotions(ireIreGreed, { ire: Number.NaN, greed: 1 })).toBe(false)
    expect(matchesOwnedEmotions(ireIreGreed, { ire: 2.1, greed: 1 })).toBe(false)
    expect(matchesOwnedEmotions(ireIreGreed, { ire: 2, greed: Infinity })).toBe(false)
  })
})
