import { describe, expect, it } from 'vitest'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import {
  buildPoe2Sheet,
  detectDuplicateSupports,
  selectSkillStepForLevel
} from '../src/main/build/sheet'
import { buildPassiveTreeView } from '../src/main/build/passive-tree'
import { diffVariants } from '../src/main/build/diff'
import { GEAR_SLOT_KEYS, type GemRef, type Poe2GameDataKind, type SkillGroup, type SkillStep } from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'

function makeGameDataBundle(): Partial<Record<Poe2GameDataKind, unknown>> {
  return {
    data: {
      gem_tags: {
        lightning: 'Lightning',
        spell: 'Spell',
        chaining: 'Chaining',
        persistent: 'Persistent',
        meta: 'Meta',
        support: 'Support'
      },
      icons: {
        arc_icon: 'gems/arc',
        spark_icon: 'gems/spark',
        tempo_icon: 'gems/arcane_tempo',
        conc_icon: 'gems/concentrated_effect'
      },
      active_skills: {
        'Metadata/Items/Gems/SkillGemArc': {
          id: 'Metadata/Items/Gems/SkillGemArc',
          name: 'Arc',
          attribute: 'int',
          icon: 'arc_icon',
          gem_tags: ['lightning', 'spell', 'chaining']
        },
        'Metadata/Items/Gems/SkillGemSpark': {
          id: 'Metadata/Items/Gems/SkillGemSpark',
          name: 'Spark',
          attribute: 'int',
          icon: 'spark_icon',
          gem_tags: ['lightning', 'spell']
        },
        'Metadata/Items/Gems/SkillGemOrbOfStorms': {
          id: 'Metadata/Items/Gems/SkillGemOrbOfStorms',
          name: 'Orb of Storms',
          attribute: 'int',
          icon: 'gems/orb_of_storms',
          gem_tags: ['lightning', 'spell']
        },
        'Metadata/Items/Gems/SpiritGemArchmage': {
          id: 'Metadata/Items/Gems/SpiritGemArchmage',
          name: 'Archmage',
          attribute: 'int',
          spiritCost: 100,
          is_spirit: true,
          icon: 'gems/archmage',
          gem_tags: ['lightning', 'persistent']
        },
        'Metadata/Items/Gems/SpiritGemBlink': {
          id: 'Metadata/Items/Gems/SpiritGemBlink',
          name: 'Blink',
          attribute: 'int',
          spiritCost: 60,
          is_spirit: true,
          icon: 'gems/blink',
          gem_tags: ['persistent']
        },
        'Metadata/Items/Gems/MetaGemCastOnShock': {
          id: 'Metadata/Items/Gems/MetaGemCastOnShock',
          name: 'Cast on Shock',
          attribute: 'int',
          spiritCost: 60,
          is_meta: true,
          icon: 'gems/cast_on_shock',
          gem_tags: ['meta', 'persistent']
        }
      },
      granted_effects: {
        'Metadata/Items/Gems/SupportGemArcaneTempoTwo': {
          id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
          name: 'Arcane Tempo II',
          support: true,
          attribute: 'int',
          icon: 'tempo_icon',
          gem_tags: ['support', 'spell']
        },
        'Metadata/Items/Gems/SupportGemControlledDestructionOne': {
          id: 'Metadata/Items/Gems/SupportGemControlledDestructionOne',
          name: 'Controlled Destruction I',
          support: true,
          attribute: 'int',
          icon: 'gems/controlled_destruction',
          gem_tags: ['support', 'spell']
        },
        'Metadata/Items/Gems/SupportGemLightningMasteryThree': {
          id: 'Metadata/Items/Gems/SupportGemLightningMasteryThree',
          name: 'Lightning Mastery III',
          support: true,
          attribute: 'int',
          icon: 'gems/lightning_mastery',
          gem_tags: ['support', 'lightning']
        },
        'Metadata/Items/Gems/SupportGemClarityOne': {
          id: 'Metadata/Items/Gems/SupportGemClarityOne',
          name: 'Clarity I',
          support: true,
          attribute: 'int',
          spiritCost: 10,
          icon: 'gems/clarity',
          gem_tags: ['support']
        }
      },
      items: {
        'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20': {
          id: 'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20',
          name: 'Chiming Staff',
          item_class: 'Staff',
          icon: 'items/chiming_staff',
          implicits: ['Grants Skill: Sigil of Power']
        },
        'Metadata/Items/Weapons/OneHandWeapons/Wands/Wand14': {
          id: 'Metadata/Items/Weapons/OneHandWeapons/Wands/Wand14',
          name: 'Siphoning Wand',
          item_class: 'Wand',
          icon: 'items/siphoning_wand'
        },
        'Metadata/Items/Armours/BodyArmours/BodyInt16': {
          id: 'Metadata/Items/Armours/BodyArmours/BodyInt16',
          name: 'Tattered Robe',
          item_class: 'Body Armour',
          icon: 'items/tattered_robe'
        },
        'Metadata/Items/Amulets/Amulet10': {
          id: 'Metadata/Items/Amulets/Amulet10',
          name: 'Stellar Amulet',
          item_class: 'Amulet',
          icon: 'items/stellar_amulet',
          implicits: ['+7 to All Attributes']
        },
        'Metadata/Items/Jewels/JewelInt': {
          id: 'Metadata/Items/Jewels/JewelInt',
          name: 'Sapphire',
          item_class: 'Jewel',
          icon: 'items/sapphire_jewel'
        },
        'Metadata/Items/SoulCores/RuneLightningGreater': {
          id: 'Metadata/Items/SoulCores/RuneLightningGreater',
          name: 'Greater Storm Rune',
          item_class: 'Rune',
          icon: 'items/greater_storm_rune',
          implicits: ['Adds 1 to 20 Lightning Damage']
        },
        'Metadata/Items/SoulCores/SoulCoreAzcapa': {
          id: 'Metadata/Items/SoulCores/SoulCoreAzcapa',
          name: 'Soul Core of Azcapa',
          item_class: 'Soul Core',
          icon: 'items/soul_core_azcapa',
          implicits: ['+15 to Spirit']
        }
      },
      mods: {
        local_spell_damage_pct: { text: '#% increased Spell Damage' },
        cast_speed_pct: { text: '#% increased Cast Speed' }
      },
      liquid_emotions: {
        '0': { id: 'DistilledIre', name: 'Distilled Ire' },
        '1': { id: 'DistilledGuilt', name: 'Distilled Guilt' },
        '2': { id: 'DistilledEnvy', name: 'Distilled Envy' }
      }
    },
    gemAcquisition: {
      'Metadata/Items/Gems/SkillGemArc': { kind: 'skill', tier: 5, requiredLevel: 14 },
      'Metadata/Items/Gems/SkillGemSpark': { kind: 'skill', tier: 1, requiredLevel: 1 },
      'Metadata/Items/Gems/SkillGemOrbOfStorms': { kind: 'skill', tier: 3, requiredLevel: 6 },
      'Metadata/Items/Gems/SpiritGemArchmage': { kind: 'spirit', tier: 14, requiredLevel: 58 },
      'Metadata/Items/Gems/SpiritGemBlink': { kind: 'spirit', tier: 8, requiredLevel: 26 },
      'Metadata/Items/Gems/MetaGemCastOnShock': { kind: 'spirit', tier: 8, requiredLevel: 26 },
      'Metadata/Items/Gems/SupportGemArcaneTempoTwo': { kind: 'support', tier: 2, requiredLevel: 22 },
      'Metadata/Items/Gems/SupportGemControlledDestructionOne': { kind: 'support', tier: 1, requiredLevel: 1 },
      'Metadata/Items/Gems/SupportGemLightningMasteryThree': { kind: 'support', tier: 3, requiredLevel: 41 },
      'Metadata/Items/Gems/SupportGemClarityOne': { kind: 'support', tier: 1, requiredLevel: 1 }
    },
    tree: {
      passive_skills: {
        '42105': {
          id: 42105,
          name: 'Pure Power',
          notable: true,
          stats: ['2% increased Lightning Damage per 10 Intelligence'],
          icon: 'passives/pure_power',
          recipe: [0, 0, 2]
        },
        '42106': {
          id: 42106,
          name: 'Lightning Rod',
          notable: true,
          stats: ['30% increased Lightning Damage'],
          recipe: [1, 1, 2]
        },
        '50001': {
          id: 50001,
          name: 'Chaos Inoculation',
          keystone: true,
          stats: ['Maximum Life becomes 1, Immune to Chaos Damage and Bleeding']
        },
        '61001': {
          id: 61001,
          name: 'Strike Twice',
          notable: true,
          isAscendancy: true,
          ascendancyName: 'Stormweaver',
          stats: ['Targets can be affected by two of your Shocks at the same time']
        },
        '88001': {
          id: 88001,
          name: 'Local Knowledge',
          notable: true,
          stats: ['40% increased chance for Waystones to drop']
        }
      }
    },
    tradeStats: {
      stats: {
        'lightning_spell_skill_gem_level_+': '+# to Level of all Lightning Spell Skills',
        'explicit.stat_max_mana': '+# to Maximum Mana'
      }
    },
    uniques: {
      ghostwrithe: {
        id: 'ghostwrithe',
        name: 'Ghostwrithe',
        base: 'Tattered Robe',
        stats: ['+100 to Maximum Energy Shield', '50% of Maximum Life Converted to Energy Shield'],
        flavour: 'A whisper woven into tattered silk.',
        icon: 'uniques/ghostwrithe'
      },
      against_the_darkness: {
        id: 'against_the_darkness',
        name: 'Against the Darkness',
        base: 'Time-Lost Diamond',
        stats: ['Small Passive Skills in Radius also grant +4% to Lightning Resistance'],
        icon: 'uniques/against_the_darkness'
      }
    }
  }
}

function makeRichGuideDoc(): GuideDoc {
  return {
    key: 'guide:arc-stormweaver',
    url: 'https://maxroll.gg/poe2/build-guides/arc-stormweaver',
    slug: 'arc-stormweaver',
    title: 'Arc Stormweaver Build Guide',
    author: 'CrouchingTuna',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    patch: '0.2.0',
    updated: '2026-04-12',
    tags: ['Endgame', 'Bossing'],
    toc: [],
    plannerId: 'ir20u90w',
    defaultVariant: 1,
    capturedAt: 1_740_000_000_000,
    source: 'page',
    profile: {
      id: 'ir20u90w',
      name: 'Arc Stormweaver',
      class: 'Sorceress',
      ascendancy: 'Stormweaver',
      date: '2026-04-10T18:22:00.000Z',
      patch: '0.2.0',
      user: { username: 'CrouchingTuna' },
      data: {
        activeProfile: 1,
        lootfilterLinks: [
          { name: 'NeverSink Strict', url: 'https://www.filterblade.xyz/?profile=arc' },
          'https://www.pathofexile.com/account/view-profile/test/item-filters'
        ],
        globalNotes: { summary: 'Stack Intelligence and Mana for huge Archmage scaling.' },
        items: {
          '101': {
            id: 101,
            base: 'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20',
            name: 'Storm Conduit',
            ilvl: 82,
            quality: 20,
            rarity: 2,
            corrupted: true,
            sockets: [
              'Metadata/Items/SoulCores/RuneLightningGreater',
              'Metadata/Items/SoulCores/RuneLightningGreater'
            ],
            explicits: ['+5 to Level of all Lightning Spell Skills', '110% increased Spell Damage']
          },
          '102': {
            id: 102,
            base: 'Metadata/Items/Weapons/OneHandWeapons/Wands/Wand14',
            name: 'Tempest Twig',
            ilvl: 78,
            rarity: 'rare',
            sockets: ['Metadata/Items/SoulCores/RuneLightningGreater'],
            explicits: ['+3 to Level of all Lightning Spell Skills']
          },
          '103': {
            id: 103,
            base: 'Metadata/Items/Armours/BodyArmours/BodyInt16',
            name: 'Ghostwrithe',
            rarity: 3,
            unique: 'ghostwrithe',
            ilvl: 75,
            sockets: ['Metadata/Items/SoulCores/SoulCoreAzcapa']
          },
          '104': {
            id: 104,
            base: 'Metadata/Items/Amulets/Amulet10',
            name: 'Astral Torc',
            rarity: 'rare',
            ilvl: 84,
            anoint: 42105,
            explicits: ['+45 to Spirit', '+140 to Maximum Mana']
          },
          '105': {
            id: 105,
            base: 'Metadata/Items/Amulets/Amulet10',
            name: 'Astral Torc',
            rarity: 'rare',
            ilvl: 84,
            anoint: 42106,
            explicits: ['+45 to Spirit', '+140 to Maximum Mana']
          },
          '201': {
            id: 201,
            base: 'Metadata/Items/Jewels/JewelInt',
            name: 'Against the Darkness',
            rarity: 'unique',
            unique: 'against_the_darkness',
            ilvl: 82
          }
        },
        profiles: [
          {
            name: 'Hidden Draft',
            hidden: true,
            class: 'Sorceress',
            ascendancy: 'Stormweaver',
            level: 10
          },
          {
            name: 'Campaign',
            class: 'Sorceress',
            ascendancy: 'Stormweaver',
            level: 65,
            gggBuildId: 'ggg-arc-campaign',
            equipment: {
              active: 0,
              variants: [
                {
                  name: 'Campaign Gear',
                  items: {
                    Weapon: 102,
                    BodyArmour: '103',
                    Amulet: 104
                  },
                  priority: {
                    Weapon: {
                      required: [{ id: 'lightning_spell_skill_gem_level_+', rank: 1, min: 3 }],
                      optional: [{ id: 'local_spell_damage_pct', rank: 2, min: 60 }]
                    },
                    Gloves: {
                      required: [{ id: 'explicit.stat_max_mana', rank: 1, min: 80 }],
                      optional: [{ id: 'cast_speed_pct', rank: 2 }]
                    }
                  }
                }
              ]
            },
            skills: {
              steps: [
                {
                  name: 'Level 2: Clearfell',
                  minLevel: 2,
                  skills: [
                    {
                      gems: [
                        { id: 'Metadata/Items/Gems/SkillGemSpark', level: 2 },
                        { id: 'Metadata/Items/Gems/SupportGemControlledDestructionOne' }
                      ],
                      weaponSet: 'both'
                    }
                  ]
                },
                {
                  name: 'Level 22+',
                  skills: [
                    {
                      gems: [
                        { id: 'Metadata/Items/Gems/SkillGemArc', level: 11, quality: 20 },
                        { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo' },
                        { id: 'Metadata/Items/Gems/SupportGemControlledDestructionOne' }
                      ],
                      weaponSet: 1,
                      sockets: 4,
                      note: 'Main clear and bossing skill'
                    },
                    {
                      gems: [
                        { id: 'Metadata/Items/Gems/SkillGemOrbOfStorms', level: 10 },
                        { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo' }
                      ],
                      weaponSets: [2]
                    },
                    {
                      gems: [
                        { id: 'Metadata/Items/Gems/SpiritGemArchmage', level: 14 },
                        { id: 'Metadata/Items/Gems/SupportGemClarityOne' }
                      ],
                      weaponSet: 'both'
                    },
                    {
                      gems: [{ id: 'Metadata/Items/Gems/SpiritGemBlink', level: 8 }],
                      weaponSet: 2
                    },
                    {
                      gems: [{ id: 'Metadata/Items/Gems/MetaGemCastOnShock', level: 8 }],
                      weaponSet: 1
                    }
                  ]
                }
              ]
            },
            passives: {
              variants: [
                {
                  name: 'Campaign Tree',
                  history: [
                    { name: 'Act 1', add: [10, 11, 42105], set1: [20], set2: [30] },
                    { name: 'Ascendancy', add: [61001, 12], remove: [11] }
                  ],
                  attributes: { '10': 2, '12': 0, '11': 1 },
                  jewels: { '2491': 201 }
                }
              ]
            },
            atlas: {
              variants: [{ name: 'Starter Atlas', nodes: [88001] }]
            },
            questMods: {
              QuestFlagRewardPassiveMedallionCharmCharges: true,
              QuestFlagRewardPassiveSnakeLadyPotion_Stun: true,
              QuestFlagRewardPassiveJusticeScaleActive: 'LifeFlask',
              QuestFlagRewardPassiveAct4Totem: 'Spirit',
              QuestFlagRewardPassiveTattoo1_: 'Dexterity',
              QuestFlagRewardPassiveTattoo2_: 'ColdResistance',
              QuestFlagRewardPassiveTattoo3_: 'FireResistance',
              act1: 'king_in_the_mists_spirit',
              disabledFlag: false
            },
            skillRotations: [
              {
                name: 'Single Target',
                description: 'Drop Orb of Storms before spamming Arc.',
                steps: [
                  { skillId: 'Metadata/Items/Gems/SkillGemOrbOfStorms', note: 'Cast on boss' },
                  { skill: 'Arc', note: 'Spam until shocked' }
                ]
              }
            ],
            widgetNotes: {
              skills: 'Keep Archmage active once you reach 100+ Spirit.'
            }
          },
          {
            name: 'Endgame',
            class: 'Sorceress',
            ascendancy: 'Stormweaver',
            level: 95,
            equipment: {
              variants: [
                {
                  name: 'Endgame Gear',
                  items: {
                    Weapon: 101,
                    BodyArmour: '103',
                    Amulet: 105
                  },
                  priority: {
                    Weapon: {
                      required: [{ id: 'lightning_spell_skill_gem_level_+', rank: 1, min: 5 }],
                      optional: [{ id: 'local_spell_damage_pct', rank: 2, min: 100 }]
                    },
                    Gloves: {
                      required: [{ id: 'explicit.stat_max_mana', rank: 1, min: 120 }],
                      optional: [{ id: 'cast_speed_pct', rank: 2 }]
                    }
                  }
                }
              ]
            },
            skills: {
              steps: [
                {
                  name: 'Endgame',
                  skills: [
                    {
                      gems: [
                        { id: 'Metadata/Items/Gems/SkillGemArc', level: 20, quality: 20 },
                        { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo' },
                        { id: 'Metadata/Items/Gems/SupportGemLightningMasteryThree' }
                      ],
                      weaponSet: 'both'
                    },
                    {
                      gems: [{ id: 'Metadata/Items/Gems/SpiritGemArchmage', level: 20 }],
                      weaponSet: 'both'
                    }
                  ]
                }
              ]
            },
            passives: {
              variants: [
                {
                  name: 'Endgame CI Tree',
                  history: [
                    { name: 'Endgame', add: [10, 12, 42105, 50001, 61001], set1: [20, 21], set2: [30, 31] }
                  ],
                  attributes: { '10': 2, '12': 2 },
                  jewels: { '2491': 201 }
                }
              ]
            }
          }
        ]
      }
    }
  }
}

function makeGem(id: string, name: string, kind: GemRef['kind'] = 'support'): GemRef {
  return { id, name, kind, attribute: 'int' }
}

function makeGroup(
  activeName: string,
  supports: Array<{ id: string; name: string }>,
  opts?: { weaponSet?: 1 | 2 | 'both'; enabled?: boolean }
): SkillGroup {
  return {
    id: `0:${activeName}`,
    active: makeGem(`Metadata/Items/Gems/SkillGem${activeName.replace(/\s+/g, '')}`, activeName, 'active'),
    supports: supports.map((s) => makeGem(s.id, s.name, 'support')),
    weaponSet: opts?.weaponSet ?? 'both',
    enabled: opts?.enabled ?? true
  }
}

it('matches the canvas for mixed attribute and ascendancy choices and ignores decorative icons', () => {
  const doc = makeRichGuideDoc()
  doc.profile!.data.profiles[1].passives = {
    history: [1, 2, 3, 4],
    attributes: { 1: 0, 2: 0, 3: 0 }
  }
  const tree = {
    passive_tree: {
      nodes: {
        1: { skill_id: 'travel' }, 2: { skill_id: 'variant' },
        3: { skill_id: 'ordinary' }, 4: { skill_id: 'art' }
      }
    },
    passive_skills: {
      travel: { variant_type: 'GenericAttribute' },
      variant: { variant_type: 'AscendancyChoice', ascendancy: 'Shadow1' },
      ordinary: { name: 'Reduced Detection', ascendancy: 'Shadow1' },
      art: { is_just_icon: true, icon: 'passives/one' }
    }
  }
  const lookup = createGameDataLookup({ tree })
  const summary = buildPoe2Sheet(doc, 1, lookup).passivesSummary
  expect(summary.attributePicks).toEqual({ str: 1, dex: 0, int: 0 })
  expect(summary.allocatedIds).toEqual([1, 2, 3])
  expect(summary.attributePicks).toEqual(buildPassiveTreeView(doc, 1, tree).attributeTotals)
})

it('replays single-node and grouped Maxroll allocations with named skills and orbit positions', () => {
  const doc = makeRichGuideDoc()
  const variant = doc.profile!.data.profiles[1]
  variant.ascendancy = 'Shadow1'
  variant.passives = { variants: [{ history: [
    10364, { id: 42857, set: 1 }, { add: [{ id: 7576, set: 2 }, 11312] }
  ] }] }
  const tree = {
    passive_tree: {
      groups: { 1201: { x: 1800, y: -1200 } },
      nodes: {
        10364: { skill_id: 'attack_speed25', parent: 1201, radius: 1, position: 0 },
        42857: { skill_id: 'speed' }, 7576: { skill_id: 'speed' },
        11312: { skill_id: 'AscendancyShadow1Notable7' }
      }
    },
    passive_skills: {
      attack_speed25: { name: 'Attack Damage' }, speed: { name: 'Speed' },
      AscendancyShadow1Notable7: { name: 'Into the Shadows', is_notable: true, ascendancy: 'Shadow1' }
    }
  }
  const view = buildPassiveTreeView(doc, 1, tree)
  expect(view.allocationOrder).toEqual([10364, 42857, 7576, 11312])
  expect(view.nodes.find(n => n.id === 10364)).toMatchObject({ name: 'Attack Damage', x: 1800, y: -1282 })
  expect(view.nodes.find(n => n.id === 11312)).toMatchObject({ kind: 'notable', ascendancyName: 'Assassin' })
  expect(view.nodes.find(n => n.id === 42857)?.weaponSet).toBe(1)
  expect(view.nodes.find(n => n.id === 7576)?.weaponSet).toBe(2)
  expect(view.totalPoints).toBe(2)
  expect(view.ascendancyPoints).toBe(1)
  const lookup = createGameDataLookup({ tree })
  expect(lookup.passiveNode(11312)).toMatchObject({ name: 'Into the Shadows', isNotable: true })
  expect(buildPoe2Sheet(doc, 1, lookup).passivesSummary.ascendancyPoints).toBe(1)
})

describe('selectSkillStepForLevel', () => {
  it('keeps later act labels after explicit leveling ranges in planner order', () => {
    const doc = makeRichGuideDoc()
    doc.profile!.data.profiles[1].skills!.steps = [
      'Level 2: Clearfell', 'Level 2: Defeat Areagne', 'Level 3 to 5', 'Level 6 to 13', 'Act 1', 'Act 2'
    ].map(name => ({ name, skills: [] }))
    const { skillSteps } = buildPoe2Sheet(doc, 1, createGameDataLookup({}))
    expect(selectSkillStepForLevel(skillSteps, 1)).toBe(0)
    expect(selectSkillStepForLevel(skillSteps, 13)).toBe(3)
    expect(selectSkillStepForLevel(skillSteps, 14)).toBe(4)
    expect(selectSkillStepForLevel(skillSteps, 16)).toBe(5)
  })

  const steps: SkillStep[] = [
    { index: 0, name: 'Level 2: Clearfell', groups: [], totalSpirit: 0 },
    { index: 1, name: 'Level 3 to 5', groups: [], totalSpirit: 0 },
    { index: 2, name: 'Level 14 - Act 2', groups: [], totalSpirit: 0 },
    { index: 3, name: 'Level 22+', groups: [], totalSpirit: 0 },
    { index: 4, name: 'Act 3 (Lv 35)', groups: [], totalSpirit: 0 },
    { index: 5, name: 'Maps', groups: [], totalSpirit: 0 },
    { index: 6, name: 'Endgame', groups: [], totalSpirit: 0 }
  ]

  it('returns 0 when steps are empty or character level is undefined or below all steps', () => {
    expect(selectSkillStepForLevel([], 10)).toBe(0)
    expect(selectSkillStepForLevel(steps, undefined)).toBe(0)
    expect(selectSkillStepForLevel(steps, 1)).toBe(0)
  })

  it('parses Maxroll PoE 2 leveling step names and picks the highest matching minLevel <= level', () => {
    expect(selectSkillStepForLevel(steps, 2)).toBe(0)
    expect(selectSkillStepForLevel(steps, 3)).toBe(1)
    expect(selectSkillStepForLevel(steps, 5)).toBe(1)
    expect(selectSkillStepForLevel(steps, 10)).toBe(1)
    expect(selectSkillStepForLevel(steps, 14)).toBe(2)
    expect(selectSkillStepForLevel(steps, 22)).toBe(3)
    expect(selectSkillStepForLevel(steps, 35)).toBe(4)
    expect(selectSkillStepForLevel(steps, 65)).toBe(5)
    expect(selectSkillStepForLevel(steps, 80)).toBe(6)
    expect(selectSkillStepForLevel(steps, 99)).toBe(6)
  })

  it('respects explicit step.minLevel and Campaign/Maps/Endgame labels', () => {
    const custom: SkillStep[] = [
      { index: 0, name: 'Campaign', groups: [], totalSpirit: 0 },
      { index: 1, name: 'Mid Swap', minLevel: 42, groups: [], totalSpirit: 0 },
      { index: 2, name: 'Endgame', groups: [], totalSpirit: 0 }
    ]
    expect(selectSkillStepForLevel(custom, 10)).toBe(0)
    expect(selectSkillStepForLevel(custom, 41)).toBe(0)
    expect(selectSkillStepForLevel(custom, 42)).toBe(1)
    expect(selectSkillStepForLevel(custom, 90)).toBe(2)
  })
})

describe('detectDuplicateSupports (Review Focus #5)', () => {
  it('flags support gems used on 2+ distinct active skills across weapon sets, normalizing canonical IDs', () => {
    const groups: SkillGroup[] = [
      makeGroup(
        'Arc',
        [
          { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo', name: 'Arcane Tempo II' },
          { id: 'Metadata/Items/Gems/SupportGemControlledDestructionOne', name: 'Controlled Destruction I' }
        ],
        { weaponSet: 1 }
      ),
      makeGroup(
        'Orb of Storms',
        [{ id: 'metadata/items/gems/supportgemarcanetempotwo', name: 'Arcane Tempo II' }],
        { weaponSet: 2 }
      ),
      makeGroup(
        'Disabled Skill',
        [{ id: 'Metadata/Items/Gems/SupportGemControlledDestructionOne', name: 'Controlled Destruction I' }],
        { enabled: false }
      )
    ]

    const dups = detectDuplicateSupports(groups)
    expect(dups.size).toBe(1)
    expect(dups.get('metadata/items/gems/supportgemarcanetempotwo')).toEqual(['Arc', 'Orb of Storms'])
  })

  it('does not flag a single active skill listing the same support twice', () => {
    const groups: SkillGroup[] = [
      makeGroup('Arc', [
        { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo', name: 'Arcane Tempo II' },
        { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo', name: 'Arcane Tempo II' }
      ])
    ]
    expect(detectDuplicateSupports(groups).size).toBe(0)
  })

  it('allows up to 2 copies for Gemling Legionnaire ascendancy but still flags 3+ copies', () => {
    const twoSkills: SkillGroup[] = [
      makeGroup('Arc', [{ id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo', name: 'Arcane Tempo II' }]),
      makeGroup('Spark', [{ id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo', name: 'Arcane Tempo II' }])
    ]
    expect(detectDuplicateSupports(twoSkills, { ascendancy: 'Gemling Legionnaire' }).size).toBe(0)
    expect(detectDuplicateSupports(twoSkills, { ascendancy: 'poe2/gemling-legionnaire' }).size).toBe(0)
    expect(detectDuplicateSupports(twoSkills, { ascendancy: 'Stormweaver' }).size).toBe(1)

    const threeSkills: SkillGroup[] = [
      ...twoSkills,
      makeGroup('Orb of Storms', [{ id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo', name: 'Arcane Tempo II' }])
    ]
    const gemlingThree = detectDuplicateSupports(threeSkills, { ascendancy: 'Gemling Legionnaire' })
    expect(gemlingThree.get('metadata/items/gems/supportgemarcanetempotwo')).toEqual([
      'Arc',
      'Spark',
      'Orb of Storms'
    ])
  })
})

describe('buildPoe2Sheet', () => {
  it('uses the named support tier for badges and shopping while keeping its separate crafting level', () => {
    const doc = makeRichGuideDoc()
    const closeCombat = 'Metadata/Items/Gems/SupportGemCloseCombat'
    const pierce = 'Metadata/Items/Gems/SupportGemPierceTwo'
    const lookup = createGameDataLookup({
      data: {
        items: {
          [closeCombat]: { name: 'Close Combat I', skill_gem: { crafting_level: 3 } },
          [pierce]: { name: 'Pierce II', skill_gem: { crafting_level: 3 } }
        }
      }
    })
    doc.profile!.data.profiles[1].skills = {
      steps: [{ skills: [{ gems: ['Spark', pierce] }, { gems: ['Strike', closeCombat] }] }]
    }
    const sheet = buildPoe2Sheet(doc, 1, lookup)
    expect(sheet.skillSteps[0].groups[0].supports[0]).toMatchObject({ name: 'Pierce II', tier: 2, uncutTier: 3 })
    expect(sheet.skillSteps[0].groups[1].supports[0]).toMatchObject({ name: 'Close Combat I', tier: 1, uncutTier: 3 })
    expect(sheet.shoppingList.uncutSupportGems).toMatchObject([
      { name: 'Close Combat I', tier: 1 },
      { name: 'Pierce II', tier: 2 }
    ])
  })

  it('builds a full PoE 2 sheet with all 17 gear slots, jewels, skills, weapon sets, Spirit budget, questMods, and shopping list', () => {
    const lookup = createGameDataLookup(makeGameDataBundle())
    const doc = makeRichGuideDoc()
    const sheet = buildPoe2Sheet(doc, 1, lookup)

    // Meta & visible variants (skipping hidden index 0 while preserving original indices 1 & 2)
    expect(sheet.key).toBe('guide:arc-stormweaver')
    expect(sheet.plannerId).toBe('ir20u90w')
    expect(sheet.title).toBe('Arc Stormweaver Build Guide')
    expect(sheet.author).toBe('CrouchingTuna')
    expect(sheet.className).toBe('Sorceress')
    expect(sheet.ascendancy).toBe('Stormweaver')
    expect(sheet.level).toBe(65)
    expect(sheet.variantIndex).toBe(1)
    expect(sheet.variantName).toBe('Campaign')
    expect(sheet.gggBuildId).toBe('ggg-arc-campaign')
    expect(sheet.variants).toEqual([
      { index: 1, name: 'Campaign', level: 65, ascendancy: 'Stormweaver' },
      { index: 2, name: 'Endgame', level: 95, ascendancy: 'Stormweaver' }
    ])
    expect(sheet.lootfilterLinks).toHaveLength(2)
    expect(sheet.lootfilterLinks[0]).toEqual({
      name: 'NeverSink Strict',
      url: 'https://www.filterblade.xyz/?profile=arc'
    })

    // All 17 PoE 2 slots present in canonical order
    expect(sheet.gear).toHaveLength(GEAR_SLOT_KEYS.length)
    expect(sheet.gear.map((g) => g.slot)).toEqual([...GEAR_SLOT_KEYS])

    const weapon = sheet.gear.find((g) => g.slot === 'Weapon')!
    expect(weapon.name).toBe('Tempest Twig')
    expect(weapon.baseType).toBe('Siphoning Wand')
    expect(weapon.rarity).toBe('rare')
    expect(weapon.weaponSet).toBe(1)
    expect(weapon.sockets).toBe(1)
    expect(weapon.runes[0].name).toBe('Greater Storm Rune')
    expect(weapon.priority.required[0]).toMatchObject({
      id: 'lightning_spell_skill_gem_level_+',
      label: '+3 to Level of all Lightning Spell Skills',
      required: true,
      rank: 1,
      min: 3
    })
    expect(weapon.priority.optional[0]).toMatchObject({
      id: 'local_spell_damage_pct',
      label: '60% increased Spell Damage',
      required: false,
      rank: 2,
      min: 60
    })

    const weapon2 = sheet.gear.find((g) => g.slot === 'Weapon2')!
    expect(weapon2.weaponSet).toBe(2)
    expect(weapon2.name).toBe('')

    const body = sheet.gear.find((g) => g.slot === 'BodyArmour')!
    expect(body.name).toBe('Ghostwrithe')
    expect(body.rarity).toBe('unique')
    expect(body.baseType).toBe('Tattered Robe')
    expect(body.explicits).toContain('+100 to Maximum Energy Shield')
    expect(body.runes[0].name).toBe('Soul Core of Azcapa')

    const amulet = sheet.gear.find((g) => g.slot === 'Amulet')!
    expect(amulet.anoint).toEqual({
      passiveId: 42105,
      passiveName: 'Pure Power',
      emotions: ['Distilled Ire', 'Distilled Ire', 'Distilled Envy'],
      stats: ['2% increased Lightning Damage per 10 Intelligence']
    })

    // Empty slot with priority stats still preserves priority
    const gloves = sheet.gear.find((g) => g.slot === 'Gloves')!
    expect(gloves.name).toBe('')
    expect(gloves.priority.required[0].label).toBe('+80 to Maximum Mana')

    // Jewels from passive tree socket
    expect(sheet.jewels).toHaveLength(1)
    expect(sheet.jewels[0]).toMatchObject({
      slot: 'Jewel',
      nodeId: 2491,
      name: 'Against the Darkness',
      rarity: 'unique',
      baseType: 'Sapphire'
    })

    // Skill steps, weaponSet, sockets, totalSpirit, and duplicateSupports
    expect(sheet.skillSteps).toHaveLength(2)
    expect(sheet.skillSteps[0].minLevel).toBe(2)
    expect(sheet.skillSteps[1].minLevel).toBe(22)

    const step2 = sheet.skillSteps[1]
    expect(step2.groups[0].active.name).toBe('Arc')
    expect(step2.groups[0].weaponSet).toBe(1)
    expect(step2.groups[0].sockets).toBe(4)
    expect(step2.groups[0].supports.map((s) => s.name)).toEqual(['Arcane Tempo II', 'Controlled Destruction I'])
    expect(step2.groups[0].supports[0].tier).toBe(2)
    expect(step2.groups[1].active.name).toBe('Orb of Storms')
    expect(step2.groups[1].weaponSet).toBe(2)

    // Spirit budget: Archmage (100) + Clarity (10) on 'both' = 110;
    // Set 1 has Cast on Shock (60), Set 2 has Blink (60) -> max(60, 60) = 60 -> total reserved = 170
    expect(step2.totalSpirit).toBe(170)
    // Base Spirit (100) + Amulet (+45 Spirit) + Soul Core of Azcapa (+15 Spirit) = 160
    expect(sheet.spiritBudget).toEqual({ total: 160, reserved: 170 })

    // Duplicate support detected on Arcane Tempo II (Arc + Orb of Storms)
    expect(sheet.duplicateSupports).toEqual({
      'metadata/items/gems/supportgemarcanetempotwo': ['Arc', 'Orb of Storms']
    })
    expect(sheet.warnings.some((w) => /Arcane Tempo II/i.test(w))).toBe(true)
    expect(sheet.warnings.some((w) => /Spirit/i.test(w))).toBe(true)

    // Rotations
    expect(sheet.rotations).toHaveLength(1)
    expect(sheet.rotations[0].title).toBe('Single Target')
    expect(sheet.rotations[0].steps.map((s) => s.skillName)).toEqual(['Orb of Storms', 'Arc'])

    // Quest rewards mapped from PoE 2 questMods flags
    expect(sheet.questRewards.length).toBeGreaterThanOrEqual(8)
    expect(sheet.questRewards.some((q) => /Medallion/i.test(q.quest) && /Charm/i.test(q.reward))).toBe(true)
    expect(sheet.questRewards.some((q) => /Venom Draught/i.test(q.quest) && /Stun/i.test(q.reward))).toBe(true)
    expect(sheet.questRewards.some((q) => /Justice/i.test(q.quest))).toBe(true)
    expect(sheet.questRewards.some((q) => /Totem/i.test(q.quest))).toBe(true)
    expect(sheet.questRewards.some((q) => /Tattoo 1/i.test(q.quest) && /Dexterity/i.test(q.reward))).toBe(true)
    expect(sheet.questRewards.some((q) => /Tattoo 2/i.test(q.quest) && /Cold Resistance/i.test(q.reward))).toBe(true)
    expect(sheet.questRewards.some((q) => /Tattoo 3/i.test(q.quest) && /Fire Resistance/i.test(q.reward))).toBe(true)
    expect(sheet.questRewards.some((q) => /King in the Mists/i.test(q.quest) && /30.*Spirit/i.test(q.reward))).toBe(true)

    // Shopping list
    expect(sheet.shoppingList.uncutSkillGems.map((g) => g.name)).toEqual(['Spark', 'Orb of Storms', 'Arc'])
    expect(sheet.shoppingList.uncutSpiritGems.map((g) => g.name)).toEqual(['Blink', 'Cast on Shock', 'Archmage'])
    expect(sheet.shoppingList.uncutSupportGems.find((g) => g.name === 'Arcane Tempo II')).toMatchObject({
      tier: 2,
      forSkills: ['Arc', 'Orb of Storms']
    })
    expect(sheet.shoppingList.uniques).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slot: 'BodyArmour', name: 'Ghostwrithe' }),
        expect.objectContaining({ slot: 'Jewel', name: 'Against the Darkness' })
      ])
    )
    expect(sheet.shoppingList.runes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Greater Storm Rune', count: 1, slots: ['Weapon'] }),
        expect.objectContaining({ name: 'Soul Core of Azcapa', count: 1, slots: ['BodyArmour'] })
      ])
    )
    expect(sheet.shoppingList.emotions).toEqual([
      { name: 'Distilled Ire', count: 2, forAnoint: 'Pure Power' },
      { name: 'Distilled Envy', count: 1, forAnoint: 'Pure Power' }
    ])
    expect(sheet.shoppingList.rareBases).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          slot: 'Weapon',
          baseType: 'Siphoning Wand',
          priorityPreview: ['+3 to Level of all Lightning Spell Skills', '60% increased Spell Damage']
        })
      ])
    )

    // Passives summary & Atlas nodes
    // History: add [10, 11, 42105], set1 [20], set2 [30]; then add [61001 (asc), 12], remove [11]
    // Remaining shared main: 10, 42105, 12 (3) + max(set1=1, set2=1) = 4; ascendancy = 1 (61001)
    expect(sheet.passivesSummary).toEqual({
      totalPoints: 4,
      ascendancyPoints: 1,
      weaponSet1Points: 1,
      weaponSet2Points: 1,
      keystones: [],
      notables: ['Pure Power', 'Strike Twice'],
      attributePicks: { str: 1, dex: 0, int: 1 },
      allocatedIds: [10, 42105, 20, 30, 61001, 12]
    })
    expect(sheet.atlasNodes).toEqual([
      { id: 88001, name: 'Local Knowledge', stats: ['40% increased chance for Waystones to drop'] }
    ])
    expect(sheet.notes.summary).toContain('Stack Intelligence')
    expect(sheet.notes.skills).toContain('Archmage')
  })

  it('gracefully builds a readable sheet when GameDataLookup is empty or profile is missing (Review Focus #4)', () => {
    const emptyLookup = createGameDataLookup({})
    const doc = makeRichGuideDoc()
    const sheet = buildPoe2Sheet(doc, 1, emptyLookup)

    expect(sheet.gear).toHaveLength(17)
    const weapon = sheet.gear.find((g) => g.slot === 'Weapon')!
    expect(weapon.baseType).toBe('Wand 14')
    expect(weapon.runes[0].name).toBe('Greater Lightning Rune')
    expect(weapon.priority.required[0].label).toBe('+3 to Level of all Lightning Spell Skills')

    const amulet = sheet.gear.find((g) => g.slot === 'Amulet')!
    expect(amulet.anoint).toEqual({ passiveId: 42105, passiveName: 'Passive 42105', emotions: [] })

    const step2 = sheet.skillSteps[1]
    expect(step2.groups[0].active.name).toBe('Arc')
    expect(step2.groups[0].supports[0].name).toBe('Arcane Tempo II')
    expect(step2.groups[0].supports[0].tier).toBe(2)

    // Duplicate-support warning uses humanized gem name even when GameDataLookup is empty (Review Focus #4 + #5)
    expect(sheet.warnings.some((w) => w.includes('"Arcane Tempo II"'))).toBe(true)
    expect(sheet.warnings.some((w) => /Arcanetempotwo/i.test(w))).toBe(false)

    // Missing profile doc does not throw
    const guideWithoutProfile: GuideDoc = { ...doc, profile: undefined }
    const fallbackSheet = buildPoe2Sheet(guideWithoutProfile, 0, emptyLookup)
    expect(fallbackSheet.title).toBe('Arc Stormweaver Build Guide')
    expect(fallbackSheet.gear).toHaveLength(17)
    expect(fallbackSheet.skillSteps).toEqual([])
    expect(fallbackSheet.warnings.length).toBeGreaterThan(0)
  })

  it('respects Gemling Legionnaire ascendancy in buildPoe2Sheet duplicateSupports and warnings (Review Focus #5)', () => {
    const lookup = createGameDataLookup(makeGameDataBundle())
    const doc = makeRichGuideDoc()
    // Campaign variant uses Arcane Tempo II on 2 skills (Arc & Orb of Storms)
    doc.profile!.data.profiles[1].class = 'Mercenary'
    doc.profile!.data.profiles[1].ascendancy = 'Gemling Legionnaire'

    const gemlingTwo = buildPoe2Sheet(doc, 1, lookup)
    expect(gemlingTwo.className).toBe('Mercenary')
    expect(gemlingTwo.ascendancy).toBe('Gemling Legionnaire')
    expect(gemlingTwo.duplicateSupports).toEqual({})
    expect(gemlingTwo.warnings.some((w) => /Duplicate support/i.test(w))).toBe(false)

    // Adding a 3rd active skill with Arcane Tempo II triggers a Gemling warning
    doc.profile!.data.profiles[1].skills!.steps![1].skills!.push({
      gems: [
        { id: 'Metadata/Items/Gems/SkillGemSpark', level: 10 },
        { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo' }
      ],
      weaponSet: 'both'
    })
    const gemlingThree = buildPoe2Sheet(doc, 1, lookup)
    expect(gemlingThree.duplicateSupports).toEqual({
      'metadata/items/gems/supportgemarcanetempotwo': ['Arc', 'Orb of Storms', 'Spark']
    })
    expect(gemlingThree.warnings.some((w) => /Gemling Legionnaire/i.test(w))).toBe(true)
  })

  it('resolves raw item stats maps, ignores anoint: 0, and falls back to guideSections for notes', () => {
    const lookup = createGameDataLookup(makeGameDataBundle())
    const doc = makeRichGuideDoc()
    doc.guideSections = [{ id: 'endgame', title: 'Endgame Scaling', text: 'Push T15 Waystones with Archmage.' }]
    doc.profile!.data.items['301'] = {
      id: 301,
      base: 'Metadata/Items/Amulets/Amulet10',
      name: 'Zero Anoint Amulet',
      rarity: 'rare',
      anoint: 0,
      stats: { 'explicit.stat_max_mana': 155 }
    }
    doc.profile!.data.profiles[1].equipment!.variants![0].items!.Amulet = 301

    const sheet = buildPoe2Sheet(doc, 1, lookup)
    const amulet = sheet.gear.find((g) => g.slot === 'Amulet')!
    expect(amulet.anoint).toBeUndefined()
    expect(amulet.explicits).toContain('+155 to Maximum Mana')
    expect(sheet.notes.endgame).toBe('Push T15 Waystones with Archmage.')
  })

  it('matches buildPassiveTreeView totalPoints and ascendancyPoints when class/ascendancy start nodes appear in history', () => {
    const bundle = makeGameDataBundle()
    const tree = {
      passive_skills: {
        '1': { id: 1, name: 'Sorceress Start', classStartIndex: 0, stats: [] },
        '10': { id: 10, name: 'Intelligence', stats: ['+5 to Intelligence'] },
        '12': { id: 12, name: 'Strength', stats: ['+5 to Strength'] },
        '20': { id: 20, name: 'Lightning Branch I', stats: ['15% increased Lightning Damage'] },
        '30': { id: 30, name: 'Cold Branch II', stats: ['15% increased Cold Damage'] },
        '42105': { id: 42105, name: 'Pure Power', notable: true, stats: ['2% increased Lightning Damage per 10 Intelligence'] },
        '61000': {
          id: 61000,
          name: 'Stormweaver Start',
          isAscendancyStart: true,
          ascendancyName: 'Stormweaver',
          stats: []
        },
        '61001': {
          id: 61001,
          name: 'Strike Twice',
          notable: true,
          isAscendancy: true,
          ascendancyName: 'Stormweaver',
          stats: ['Targets can be affected by two of your Shocks at the same time']
        }
      },
      passive_tree: {
        groups: { '1': { x: 0, y: 0 } },
        nodes: {
          '1': { skill: 1, group: 1, orbit: 0, orbitIndex: 0 },
          '10': { skill: 10, group: 1, orbit: 1, orbitIndex: 0 },
          '12': { skill: 12, group: 1, orbit: 1, orbitIndex: 1 },
          '20': { skill: 20, group: 1, orbit: 1, orbitIndex: 2 },
          '30': { skill: 30, group: 1, orbit: 1, orbitIndex: 3 },
          '42105': { skill: 42105, group: 1, orbit: 1, orbitIndex: 4 },
          '61000': { skill: 61000, group: 1, orbit: 2, orbitIndex: 0 },
          '61001': { skill: 61001, group: 1, orbit: 2, orbitIndex: 1 }
        }
      }
    }
    bundle.tree = tree

    const doc = makeRichGuideDoc()
    // Include both classStart (1) and ascendancyStart (61000) in history[]
    doc.profile!.data.profiles[1].passives!.variants![0].history = [
      { name: 'Act 1', add: [1, 10, 42105], set1: [20], set2: [30] },
      { name: 'Ascendancy', add: [61000, 61001, 12] }
    ]

    const lookup = createGameDataLookup(bundle)
    const sheet = buildPoe2Sheet(doc, 1, lookup)
    const treeView = buildPassiveTreeView(doc, 1, tree)

    // Class start (1) and Ascendancy start (61000) must NOT count toward totalPoints or ascendancyPoints
    expect(sheet.passivesSummary.totalPoints).toBe(4)
    expect(sheet.passivesSummary.ascendancyPoints).toBe(1)
    expect(sheet.passivesSummary.totalPoints).toBe(treeView.totalPoints)
    expect(sheet.passivesSummary.ascendancyPoints).toBe(treeView.ascendancyPoints)
  })
})

describe('diffVariants', () => {
  it('computes gear, priority, skill, support, passive, and notable/keystone diffs between two variants', () => {
    const lookup = createGameDataLookup(makeGameDataBundle())
    const doc = makeRichGuideDoc()
    const campaign = buildPoe2Sheet(doc, 1, lookup)
    const endgame = buildPoe2Sheet(doc, 2, lookup)

    const diff = diffVariants(campaign, endgame)

    expect(diff.fromIndex).toBe(1)
    expect(diff.toIndex).toBe(2)
    expect(diff.fromName).toBe('Campaign')
    expect(diff.toName).toBe('Endgame')

    // Weapon swapped Tempest Twig -> Storm Conduit; Amulet same name but anoint changed Pure Power -> Lightning Rod;
    // Gloves both empty but required priority changed +80 Mana -> +120 Mana; BodyArmour unchanged Ghostwrithe
    expect(diff.gearChanged.find((g) => g.slot === 'Weapon')).toEqual({
      slot: 'Weapon',
      slotLabel: 'Weapon I',
      from: 'Tempest Twig',
      to: 'Storm Conduit'
    })
    expect(diff.gearChanged.find((g) => g.slot === 'Amulet')?.from).toContain('Pure Power')
    expect(diff.gearChanged.find((g) => g.slot === 'Amulet')?.to).toContain('Lightning Rod')
    expect(diff.gearChanged.find((g) => g.slot === 'Gloves')?.from).toContain('+80 to Maximum Mana')
    expect(diff.gearChanged.find((g) => g.slot === 'Gloves')?.to).toContain('+120 to Maximum Mana')
    expect(diff.gearChanged.find((g) => g.slot === 'BodyArmour')).toBeUndefined()

    // Skills: Orb of Storms, Blink, Cast on Shock removed in Endgame
    expect(diff.skillsAdded).toEqual([])
    expect(diff.skillsRemoved).toEqual(['Orb of Storms', 'Blink', 'Cast on Shock'])

    // Supports on retained skills: Arc swaps Controlled Destruction I -> Lightning Mastery III; Archmage drops Clarity I
    expect(diff.supportsAdded).toEqual([{ skill: 'Arc', support: 'Lightning Mastery III' }])
    expect(diff.supportsRemoved).toEqual([
      { skill: 'Arc', support: 'Controlled Destruction I' },
      { skill: 'Archmage', support: 'Clarity I' }
    ])

    // Passives & Keystones/Notables
    expect(diff.passivesAdded).toEqual([50001, 21, 31])
    expect(diff.passivesRemoved).toEqual([])
    expect(diff.notablesAdded).toEqual(['Chaos Inoculation'])
    expect(diff.notablesRemoved).toEqual([])
  })

  it('produces an empty diff when comparing a variant against itself', () => {
    const lookup = createGameDataLookup(makeGameDataBundle())
    const sheet = buildPoe2Sheet(makeRichGuideDoc(), 1, lookup)
    const same = diffVariants(sheet, sheet)

    expect(same.gearChanged).toEqual([])
    expect(same.skillsAdded).toEqual([])
    expect(same.skillsRemoved).toEqual([])
    expect(same.supportsAdded).toEqual([])
    expect(same.supportsRemoved).toEqual([])
    expect(same.passivesAdded).toEqual([])
    expect(same.passivesRemoved).toEqual([])
    expect(same.notablesAdded).toEqual([])
    expect(same.notablesRemoved).toEqual([])
  })
})
