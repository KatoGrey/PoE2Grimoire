import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { GameDataStore } from '../src/main/gamedata/store'
import type { Poe2GameDataKind } from '@shared/poe2-types'

const tempDirs: string[] = []

it('reads nested support requirements and separates repeatable gems from Lineage and persistent effects', () => {
  const support = (tags: string[]) => ({
    item_class: 'Support Skill Gem',
    skill_gem: { requirements: { dex: 100 }, effects: [{ tags: ['support', ...tags] }], crafting_level: 2 }
  })
  const lookup = createGameDataLookup({ data: { items: {
    ordinary: support(['attack']), lineage: support(['lineage']), reserved: support(['persistent'])
  } } })
  expect(lookup.gemById('ordinary')).toMatchObject({ attribute: 'dex', uncutTier: 2, reusableSupport: true })
  expect(lookup.gemById('lineage').reusableSupport).toBeFalsy()
  expect(lookup.gemById('reserved').reusableSupport).toBeFalsy()
})

it('labels the Shadow planner before the game data finishes loading', () => {
  const lookup = createGameDataLookup({})
  expect(lookup.ascendancyLabel('DexIntFour').className).toBe('Shadow')
  expect(lookup.ascendancyLabel('Shadow1').ascendancy).toBe('Assassin')
})

it('resolves planner class and ascendancy IDs stored as game data dictionary keys', () => {
  const lookup = createGameDataLookup({ data: { characters: {
    IntFourb: { name: 'Sorceress', ascendancies: { StormID: { name: 'Stormweaver' } } }
  } } })
  expect(lookup.ascendancyLabel('IntFourb').className).toBe('Sorceress')
  expect(lookup.ascendancyLabel('StormID').ascendancy).toBe('Stormweaver')
})

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'poe2grimoire-gamedata-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeGameDataBundle(): Partial<Record<Poe2GameDataKind, unknown>> {
  return {
    data: {
      version: '0.2.1',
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
        tempo_icon: 'gems/arcane_tempo'
      },
      characters: [
        {
          id: 'Sorceress',
          name: 'Sorceress',
          ascendancies: [
            { id: 'Stormweaver', name: 'Stormweaver' },
            { id: 'Chronomancer', name: 'Chronomancer' }
          ]
        }
      ],
      active_skills: {
        'Metadata/Items/Gems/SkillGemArc': {
          id: 'Metadata/Items/Gems/SkillGemArc',
          name: 'Arc',
          attribute: 'int',
          icon: 'arc_icon',
          gem_tags: ['lightning', 'spell', 'chaining']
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
        }
      },
      items: {
        'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20': {
          id: 'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20',
          name: 'Chiming Staff',
          item_class: 'Quarterstaff',
          icon: 'items/chiming_staff',
          implicits: ['Grants Skill: Sigil of Power']
        },
        'Metadata/Items/SoulCores/RuneLightningGreater': {
          id: 'Metadata/Items/SoulCores/RuneLightningGreater',
          name: 'Greater Storm Rune',
          item_class: 'Rune',
          icon: 'items/greater_storm_rune'
        }
      },
      mods: {
        local_spell_damage_pct: {
          text: '#% increased Spell Damage'
        }
      },
      liquid_emotions: {
        '0': { id: 'DistilledIre', name: 'Distilled Ire' },
        '1': { id: 'DistilledGuilt', name: 'Distilled Guilt' },
        '2': { id: 'DistilledEnvy', name: 'Distilled Envy' }
      }
    },
    gemAcquisition: {
      'Metadata/Items/Gems/SkillGemArc': {
        kind: 'skill',
        tier: 5,
        requiredLevel: 14
      },
      'Metadata/Items/Gems/SupportGemArcaneTempoTwo': {
        kind: 'support',
        tier: 2,
        requiredLevel: 22
      },
      Archmage: {
        kind: 'spirit',
        tier: 14,
        requiredLevel: 58
      }
    },
    tree: {
      passive_skills: {
        '42105': {
          id: 42105,
          name: 'Pure Power',
          notable: true,
          stats: ['2% increased Lightning Damage per 10 Intelligence'],
          icon: 'passives/pure_power',
          recipe: [0, 1, 2]
        },
        '50001': {
          id: 50001,
          name: 'Chaos Inoculation',
          keystone: true,
          stats: ['Maximum Life becomes 1, Immune to Chaos Damage and Bleeding'],
          icon: 'passives/ci'
        },
        '61001': {
          id: 61001,
          name: 'Strike Twice',
          notable: true,
          isAscendancy: true,
          ascendancyName: 'Stormweaver',
          stats: ['Targets can be affected by two of your Shocks at the same time'],
          icon: 'passives/strike_twice'
        }
      },
      passive_tree: {
        nodes: {
          '42105': { id: 42105, group: 12, orbit: 3 }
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
      }
    }
  }
}

describe('GameDataLookup — graceful fallbacks on empty or partial data (Review Focus #4)', () => {
  it('humanizes PoE 2 metadata IDs cleanly for gems, runes, and stats without loaded data', () => {
    const empty = createGameDataLookup({})

    expect(empty.humanizeMetadataId('Metadata/Items/Gems/SupportGemArcaneTempoTwo')).toBe('Arcane Tempo II')
    expect(empty.humanizeMetadataId('Metadata/Items/Gems/SkillGemArc')).toBe('Arc')
    expect(empty.humanizeMetadataId('Metadata/Items/SoulCores/RuneLightningGreater')).toBe('Greater Lightning Rune')
    expect(empty.humanizeMetadataId('lightning_spell_skill_gem_level_+')).toBe(
      '+# to Level of all Lightning Spell Skills'
    )
    expect(empty.humanizeMetadataId('Metadata/Items/Gems/MetaGemCastOnShock')).toBe('Cast on Shock')
    expect(empty.humanizeMetadataId('Metadata/Items/Gems/SkillGemChosenOne')).toBe('Chosen One')
    expect(empty.humanizeMetadataId('Metadata/Items/Gems/SupportArcaneTempo')).toBe('Arcane Tempo')
    expect(empty.humanizeMetadataId('Metadata/Items/Gems/SupportiveStrikeOne')).toBe('Supportive Strike One')
  })

  it('returns readable fallback objects from gemById, itemBase, and modLabel when data.min.json is not loaded', () => {
    const empty = createGameDataLookup({})

    const support = empty.gemById('Metadata/Items/Gems/SupportGemArcaneTempoTwo')
    expect(support).toEqual({
      id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
      name: 'Arcane Tempo II',
      kind: 'support',
      attribute: 'none',
      tags: []
    })

    const skill = empty.gemById('Metadata/Items/Gems/SkillGemArc')
    expect(skill.name).toBe('Arc')
    expect(skill.kind).toBe('active')

    const spirit = empty.gemById('Metadata/Items/Gems/SpiritGemArchmage')
    expect(spirit.name).toBe('Archmage')
    expect(spirit.kind).toBe('spirit')

    const meta = empty.gemById('Metadata/Items/Gems/MetaGemCastOnShock')
    expect(meta.name).toBe('Cast on Shock')
    expect(meta.kind).toBe('meta')

    const pathPrefixedSupport = empty.gemById('Metadata/Items/Gems/SupportArcaneTempo')
    expect(pathPrefixedSupport.name).toBe('Arcane Tempo')
    expect(pathPrefixedSupport.kind).toBe('support')

    const supportiveActive = empty.gemById('Metadata/Items/Gems/SupportiveStrikeOne')
    expect(supportiveActive.name).toBe('Supportive Strike One')
    expect(supportiveActive.kind).toBe('active')

    const rune = empty.itemBase('Metadata/Items/SoulCores/RuneLightningGreater')
    expect(rune.name).toBe('Greater Lightning Rune')
    expect(rune.itemClass).toBe('Rune')

    expect(empty.modLabel('lightning_spell_skill_gem_level_+')).toBe('+# to Level of all Lightning Spell Skills')
    expect(empty.modLabel('lightning_spell_skill_gem_level_+', 3)).toBe('+3 to Level of all Lightning Spell Skills')
    expect(empty.modLabel('brand_new_patch_stat_+%')).toBe('#% increased Brand New Patch Stat')
    expect(empty.modLabel('brand_new_patch_stat_+%', 25)).toBe('25% increased Brand New Patch Stat')

    expect(empty.gemByName('Arc')).toBeUndefined()
    expect(empty.passiveNode(42105)).toBeUndefined()
    expect(empty.anointRecipe(42105)).toBeUndefined()
    expect(empty.uniqueById('ghostwrithe')).toBeUndefined()
  })

  it('gracefully handles brand-new patch IDs even when partial data is loaded', () => {
    const partial = createGameDataLookup({
      gemAcquisition: {
        'Metadata/Items/Gems/SupportGemTemporalSurgeThree': {
          kind: 'support',
          tier: 3,
          requiredLevel: 41
        }
      }
    })

    const newGem = partial.gemById('Metadata/Items/Gems/SupportGemTemporalSurgeThree')
    expect(newGem.name).toBe('Temporal Surge III')
    expect(newGem.kind).toBe('support')
    expect(newGem.uncutTier).toBe(3)
    expect(newGem.requiredLevel).toBe(41)

    expect(partial.gemAcquisition('Metadata/Items/Gems/SupportGemTemporalSurgeThree')).toEqual({
      uncutKind: 'support',
      tier: 3,
      requiredLevel: 41
    })
  })
})

describe('GameDataLookup — full bundle resolution', () => {
  it('resolves gems, gem acquisition, item bases, uniques, mods, passives, anoints, ascendancies, and icons', () => {
    const lookup = createGameDataLookup(makeGameDataBundle())

    // Gems by ID & by name
    const arc = lookup.gemById('Metadata/Items/Gems/SkillGemArc')
    expect(arc).toEqual({
      id: 'Metadata/Items/Gems/SkillGemArc',
      name: 'Arc',
      kind: 'active',
      attribute: 'int',
      uncutTier: 5,
      requiredLevel: 14,
      icon: 'https://assets-ng.maxroll.gg/poe2/icons/gems/arc.webp',
      tags: ['Lightning', 'Spell', 'Chaining']
    })
    expect(lookup.gemByName('arc')?.id).toBe('Metadata/Items/Gems/SkillGemArc')

    const archmage = lookup.gemById('Metadata/Items/Gems/SpiritGemArchmage')
    expect(archmage.kind).toBe('spirit')
    expect(archmage.spiritCost).toBe(100)
    expect(archmage.uncutTier).toBe(14)

    const tempo = lookup.gemById('Metadata/Items/Gems/SupportGemArcaneTempoTwo')
    expect(tempo.kind).toBe('support')
    expect(tempo.name).toBe('Arcane Tempo II')
    expect(tempo.uncutTier).toBe(2)

    // Gem acquisition by ID and by name
    expect(lookup.gemAcquisition('Metadata/Items/Gems/SkillGemArc')).toEqual({
      uncutKind: 'skill',
      tier: 5,
      requiredLevel: 14
    })
    expect(lookup.gemAcquisition('archmage')).toEqual({
      uncutKind: 'spirit',
      tier: 14,
      requiredLevel: 58
    })

    // Item bases & uniques
    expect(lookup.itemBase('Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20')).toEqual({
      id: 'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20',
      name: 'Chiming Staff',
      itemClass: 'Quarterstaff',
      icon: 'https://assets-ng.maxroll.gg/poe2/icons/items/chiming_staff.webp',
      implicits: ['Grants Skill: Sigil of Power']
    })
    expect(lookup.uniqueById('ghostwrithe')).toEqual({
      id: 'ghostwrithe',
      name: 'Ghostwrithe',
      base: 'Tattered Robe',
      stats: ['+100 to Maximum Energy Shield', '50% of Maximum Life Converted to Energy Shield'],
      flavour: 'A whisper woven into tattered silk.',
      icon: 'https://assets-ng.maxroll.gg/poe2/icons/uniques/ghostwrithe.webp'
    })

    // Mod labels from trade_stats and data.mods (including positive and negative values)
    expect(lookup.modLabel('explicit.stat_max_mana', 120)).toBe('+120 to Maximum Mana')
    expect(lookup.modLabel('explicit.stat_max_mana', -15)).toBe('-15 to Maximum Mana')
    expect(lookup.modLabel('local_spell_damage_pct', 85)).toBe('85% increased Spell Damage')

    // Passive nodes & Distilled Emotion anoint recipes
    const purePower = lookup.passiveNode(42105)
    expect(purePower).toEqual({
      id: 42105,
      name: 'Pure Power',
      stats: ['2% increased Lightning Damage per 10 Intelligence'],
      isNotable: true,
      icon: 'https://assets-ng.maxroll.gg/poe2/icons/passives/pure_power.webp'
    })
    expect(lookup.passiveNode(50001)?.isKeystone).toBe(true)
    expect(lookup.passiveNode(61001)?.isAscendancy).toBe(true)
    expect(lookup.passiveNode(61001)?.ascendancyName).toBe('Stormweaver')

    const expectedRecipe = {
      passiveId: 42105,
      passiveName: 'Pure Power',
      emotions: ['Distilled Ire', 'Distilled Guilt', 'Distilled Envy'],
      stats: ['2% increased Lightning Damage per 10 Intelligence']
    }
    expect(lookup.anointRecipe(42105)).toEqual(expectedRecipe)
    expect(lookup.anointRecipe('pure power')).toEqual(expectedRecipe)

    // Ascendancy labels & icons
    expect(lookup.ascendancyLabel('poe2/stormweaver')).toEqual({
      className: 'Sorceress',
      ascendancy: 'Stormweaver',
      bgUrl: 'https://assets-ng.maxroll.gg/images/poe2/ascendancy-bkg/stormweaver.webp'
    })
    expect(lookup.ascendancyLabel('Blood Mage')).toEqual({
      className: 'Witch',
      ascendancy: 'Blood Mage',
      bgUrl: 'https://assets-ng.maxroll.gg/images/poe2/ascendancy-bkg/blood-mage.webp'
    })
    expect(lookup.ascendancyLabel('Sorceress')).toEqual({ className: 'Sorceress' })
    expect(lookup.ascendancyLabel(undefined)).toEqual({ className: 'Unknown' })

    expect(lookup.iconUrl('gems/arc')).toBe('https://assets-ng.maxroll.gg/poe2/icons/gems/arc.webp')
    expect(lookup.iconUrl('gems/arc.webp')).toBe('https://assets-ng.maxroll.gg/poe2/icons/gems/arc.webp')
    expect(lookup.iconUrl('https://cdn.example.com/x.webp')).toBe('https://cdn.example.com/x.webp')
    expect(lookup.iconUrl(undefined)).toBeUndefined()
    expect(lookup.iconUrl('')).toBeUndefined()
  })

  it('links split items -> granted_effects -> active_skills, passive_tree skill refs, and tradeStats.types', () => {
    const splitLookup = createGameDataLookup({
      data: {
        gem_tags: { cold: 'Cold', spell: 'Spell' },
        items: {
          'Metadata/Items/Gems/SkillGemFrostbolt': {
            name: 'Frostbolt',
            item_class: 'Skill Gems',
            granted_effect: 'FrostboltPlayer'
          }
        },
        granted_effects: {
          FrostboltPlayer: {
            id: 'FrostboltPlayer',
            base_item: 'Metadata/Items/Gems/SkillGemFrostbolt',
            active_skill: 'frostbolt',
            stat_requirements: { int: 100 }
          }
        },
        active_skills: {
          frostbolt: {
            id: 'frostbolt',
            display_name: 'Frostbolt',
            gem_tags: ['cold', 'spell'],
            icon: 'gems/frostbolt'
          }
        }
      },
      tree: {
        passive_skills: {
          '777': {
            id: 777,
            name: 'Heart of Ice',
            notable: true,
            stats: ['25% increased Cold Damage'],
            recipe: ['Distilled Ire', 'Distilled Ire', 'Distilled Envy']
          }
        },
        passive_tree: {
          nodes: {
            '9001': { skill: 777 }
          }
        },
        atlas_sub_trees: {
          breach: {
            nodes: {
              '88001': { id: 88001, name: 'Crumbling Walls', notable: true, stats: ['Breaches open faster'] }
            }
          }
        }
      },
      tradeStats: {
        types: [
          {
            label: 'Explicit',
            entries: [{ id: 'explicit.stat_cold_dmg', text: '#% increased Cold Damage' }]
          }
        ],
        aliases: {
          cold_damage_pct: 'explicit.stat_cold_dmg'
        }
      }
    })

    const frostbolt = splitLookup.gemById('Metadata/Items/Gems/SkillGemFrostbolt')
    expect(frostbolt).toEqual({
      id: 'Metadata/Items/Gems/SkillGemFrostbolt',
      name: 'Frostbolt',
      kind: 'active',
      attribute: 'int',
      icon: 'https://assets-ng.maxroll.gg/poe2/icons/gems/frostbolt.webp',
      tags: ['Cold', 'Spell']
    })
    expect(splitLookup.gemByName('Frostbolt')).toEqual(frostbolt)

    expect(splitLookup.passiveNode(9001)).toEqual({
      id: 9001,
      name: 'Heart of Ice',
      stats: ['25% increased Cold Damage'],
      isNotable: true
    })
    expect(splitLookup.anointRecipe(9001)?.emotions).toEqual(['Distilled Ire', 'Distilled Ire', 'Distilled Envy'])
    expect(splitLookup.passiveNode(88001)?.name).toBe('Crumbling Walls')

    expect(splitLookup.modLabel('explicit.stat_cold_dmg', 40)).toBe('40% increased Cold Damage')
    expect(splitLookup.modLabel('cold_damage_pct', 40)).toBe('40% increased Cold Damage')
  })

  it('exposes isClassStart and isAscendancyStart on ResolvedPassiveNode', () => {
    const startLookup = createGameDataLookup({
      tree: {
        passive_skills: {
          '1': { id: 1, name: 'Sorceress Start', classStartIndex: 0, stats: [] },
          '2': { id: 2, name: 'Warrior Start', isClassStart: true, stats: [] },
          '61000': {
            id: 61000,
            name: 'Stormweaver Start',
            isAscendancyStart: true,
            ascendancyName: 'Stormweaver',
            stats: []
          }
        }
      }
    })

    expect(startLookup.passiveNode(1)?.isClassStart).toBe(true)
    expect(startLookup.passiveNode(2)?.isClassStart).toBe(true)
    expect(startLookup.passiveNode(61000)?.isAscendancyStart).toBe(true)
    expect(startLookup.passiveNode(61000)?.isAscendancy).toBe(true)
  })
})

describe('GameDataStore — disk cache round-trip', () => {
  it('ignores identical page data across reloads while accepting same-version changes and a forced refresh', () => {
    const dir = makeTempDir()
    const first = JSON.stringify({ defaultVersion: 405, icons: { '2dart/skillicons': ['a', 'b'] } })
    const reordered = first.replace('["a","b"]', '["b","a"]')
    const store = new GameDataStore(dir)
    expect(store.ingest('data', first)).toBe(true)
    const original = store.lookup()
    expect(store.ingest('data', first)).toBe(false)
    expect(store.lookup()).toBe(original)
    const next = new GameDataStore(dir)
    next.load()
    expect(next.ingest('data', first)).toBe(false)
    expect(next.ingest('data', reordered)).toBe(true)
    expect(next.ingest('data', reordered, { force: true })).toBe(true)
    expect(next.ingest('data', first)).toBe(true)
  })

  it('keeps current gem artwork when another planner sends an older dictionary', () => {
    const dir = makeTempDir()
    const store = new GameDataStore(dir)
    const current = { defaultVersion: 405, icons: { '2dart/skillicons': ['duelistplungingblade'] } }
    const older = { defaultVersion: '404', icons: {} }
    store.ingest('data', older)
    expect(store.hasLegacyGameData()).toBe(true)
    store.ingest('data', current)
    expect(store.hasLegacyGameData()).toBe(false)
    const lookup = store.lookup()
    expect(store.ingest('data', JSON.stringify(older))).toBe(false)
    expect(store.ingest('data', {})).toBe(false)
    expect(store.lookup()).toBe(lookup)
    const reloaded = new GameDataStore(dir)
    reloaded.load()
    expect(reloaded.get('data')).toEqual(current)
    expect(reloaded.ingest('data', { ...current, defaultVersion: 406 })).toBe(true)
    expect(reloaded.ingest('data', current)).toBe(false)
  })

  it('recognizes a legacy preview tree cached as tree405 and clears the warning on a real Knight tree', () => {
    const dir = makeTempDir()
    const snapshot = (name: string) => ({
      passive_skills: { AscendancyDuelist2Notable5: { name } }
    })
    const obsolete = snapshot('[DNT-UNUSED] Duelist2Notable5')
    writeFileSync(join(dir, 'tree405.json'), JSON.stringify(obsolete))
    const store = new GameDataStore(dir)
    store.load()
    expect(store.hasLegacyGameData()).toBe(true)
    expect(store.get('tree')).toEqual(obsolete)
    store.ingest('tree', snapshot('Glorious Entrance'))
    expect(store.hasLegacyGameData()).toBe(false)
    const next = new GameDataStore(dir)
    next.load()
    expect(next.hasLegacyGameData()).toBe(false)
    expect(next.get('tree')).toEqual(snapshot('Glorious Entrance'))
  })

  it('persists ingested files to temp cacheDir and reloads them into a fresh instance', () => {
    const dir = makeTempDir()
    const store = new GameDataStore(dir)

    // Empty initial state
    expect(store.status()).toEqual({
      data: false,
      tree: false,
      endgame: false,
      gemAcquisition: false,
      tradeStats: false,
      uniques: false
    })
    expect(() => store.load()).not.toThrow()
    expect(store.lookup().gemById('Metadata/Items/Gems/SkillGemArc').name).toBe('Arc')

    const bundle = makeGameDataBundle()
    store.ingest('data', bundle.data)
    store.ingest('tree', bundle.tree)
    store.ingest('gemAcquisition', bundle.gemAcquisition)
    store.ingest('tradeStats', bundle.tradeStats)
    store.ingest('uniques', bundle.uniques)

    expect(store.status()).toEqual({
      data: true,
      tree: true,
      endgame: false,
      gemAcquisition: true,
      tradeStats: true,
      uniques: true
    })
    expect(store.get('data')).toEqual(bundle.data)
    expect(store.lookup().gemById('Metadata/Items/Gems/SkillGemArc').attribute).toBe('int')

    // Corrupt endgame.json on disk should not break reload of valid files
    writeFileSync(join(dir, 'endgame.json'), '{not-valid-json', 'utf8')

    const reloaded = new GameDataStore(dir)
    reloaded.load()
    expect(reloaded.status()).toEqual({
      data: true,
      tree: true,
      endgame: false,
      gemAcquisition: true,
      tradeStats: true,
      uniques: true
    })
    expect(reloaded.lookup().anointRecipe(42105)?.emotions).toEqual([
      'Distilled Ire',
      'Distilled Guilt',
      'Distilled Envy'
    ])
    expect(reloaded.lookup().uniqueById('ghostwrithe')?.name).toBe('Ghostwrithe')
  })

  it('accepts raw JSON strings in ingest and ignores invalid payloads without corrupting cache', () => {
    const dir = makeTempDir()
    const store = new GameDataStore(dir)

    store.ingest('uniques', JSON.stringify({ astramentis: { name: 'Astramentis', base: 'Stellar Amulet' } }))
    store.ingest('data', '{not-json')
    store.ingest('tree', null)

    expect(store.status().uniques).toBe(true)
    expect(store.status().data).toBe(false)
    expect(store.status().tree).toBe(false)
    expect(store.lookup().uniqueById('astramentis')?.name).toBe('Astramentis')
  })

  it('cache-busts sprite sheet URLs by tile content hash even when tile count is unchanged', () => {
    const lookupA = createGameDataLookup({
      data: {
        icons: { '2dart/skillicons/support': ['fowardswordsupport', 'ragesupport'] },
        items: {
          'Metadata/Items/Gems/SupportGemRage': {
            name: 'Rage I',
            skill_gem: { support_image: '2dart/skillicons/support/ragesupport' }
          }
        }
      }
    })
    const lookupB = createGameDataLookup({
      data: {
        icons: { '2dart/skillicons/support': ['blankbluesupport', 'ragesupport'] },
        items: {
          'Metadata/Items/Gems/SupportGemRage': {
            name: 'Rage I',
            skill_gem: { support_image: '2dart/skillicons/support/ragesupport' }
          }
        }
      }
    })

    const iconA = lookupA.gemById('Metadata/Items/Gems/SupportGemRage').icon
    const iconB = lookupB.gemById('Metadata/Items/Gems/SupportGemRage').icon
    expect(iconA).toMatch(/2dart\.skillicons\.support\.webp\?tiles=2&h=[a-f0-9]{8}#tile=1$/)
    expect(iconB).toMatch(/2dart\.skillicons\.support\.webp\?tiles=2&h=[a-f0-9]{8}#tile=1$/)
    expect(iconA).not.toBe(iconB)
  })

  it('flags outdated or missing game data via needsRefresh and guards against same-version icon count downgrades', () => {
    const dir = makeTempDir()
    const store = new GameDataStore(dir)
    expect(store.needsRefresh()).toBe(true)

    expect(
      store.ingest('data', {
        defaultVersion: 404,
        icons: { '2dart/skillicons': ['a'], '2dart/skillicons/support': ['s'] }
      })
    ).toBe(true)
    expect(store.ingest('tree', { passive_skills: {} })).toBe(true)
    expect(store.needsRefresh()).toBe(true)

    expect(
      store.ingest('data', {
        defaultVersion: 405,
        icons: { '2dart/skillicons': ['a', 'b', 'c'], '2dart/skillicons/support': ['s1', 's2'] }
      })
    ).toBe(true)
    expect(store.needsRefresh()).toBe(false)

    // Passive page capture serving an older 405 edge snapshot with fewer icons must not downgrade
    expect(
      store.ingest('data', {
        defaultVersion: 405,
        icons: { '2dart/skillicons': ['a', 'b'], '2dart/skillicons/support': ['s1', 's2'] }
      })
    ).toBe(false)

    // Explicit forced refresh from live origin is allowed to update same-version dictionary
    expect(
      store.ingest(
        'data',
        {
          defaultVersion: 405,
          icons: { '2dart/skillicons': ['a', 'b', 'c'], '2dart/skillicons/support': ['s1', 's3'] }
        },
        { force: true }
      )
    ).toBe(true)
  })
})
