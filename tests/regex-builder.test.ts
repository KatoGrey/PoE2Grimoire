import { describe, expect, it } from 'vitest'
import {
  POE2_REGEX_MAX_LEN,
  REGEX_CHIP_GROUPS,
  buildVendorRegexPresets,
  composeCustomRegex,
  composeMixedRegex
} from '@shared/regex-builder'
import type { Ee2MapStat, Poe2BuildSheet } from '@shared/poe2-types'

function makeSheet(overrides: Partial<Poe2BuildSheet> = {}): Poe2BuildSheet {
  return {
    key: 'guide:spark',
    title: 'Spark Archmage Stormweaver',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 92,
    variantIndex: 0,
    variantName: 'Endgame CI',
    variants: [{ index: 0, name: 'Endgame CI' }],
    lootfilterLinks: [],
    skillSteps: [
      {
        index: 0,
        name: 'Endgame',
        totalSpirit: 100,
        groups: [
          {
            id: '0:0:Spark',
            weaponSet: 'both',
            active: {
              id: 'Spark',
              name: 'Spark',
              kind: 'active',
              attribute: 'int',
              tags: ['Lightning', 'Spell', 'Projectile']
            },
            supports: []
          }
        ]
      }
    ],
    duplicateSupports: {},
    rotations: [],
    gear: [
      {
        slot: 'Weapon',
        slotLabel: 'Weapon I',
        name: 'Endgame Wand',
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
          optional: []
        }
      },
      {
        slot: 'Boots',
        slotLabel: 'Boots',
        name: 'ES Boots',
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
            { id: 'base_maximum_energy_shield', label: '+# to maximum Energy Shield', required: true, rank: 2 }
          ],
          optional: []
        }
      },
      {
        slot: 'Amulet',
        slotLabel: 'Amulet',
        name: 'Spirit Amulet',
        baseType: 'Solar Amulet',
        rarity: 'rare',
        implicits: [],
        explicits: [],
        enchants: [],
        runes: [],
        sockets: 0,
        priority: {
          required: [
            { id: 'base_spirit', label: '+# to Spirit', required: true, rank: 1 }
          ],
          optional: []
        }
      }
    ],
    jewels: [],
    spiritBudget: { total: 100, reserved: 100 },
    passivesSummary: {
      totalPoints: 95,
      ascendancyPoints: 8,
      weaponSet1Points: 0,
      weaponSet2Points: 0,
      keystones: ['Chaos Inoculation', 'Mind Over Matter'],
      notables: [],
      attributePicks: { str: 0, dex: 0, int: 20 }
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

describe('composeCustomRegex — PoE 2 250-char search box formatter', () => {
  it('formats include and exclude terms cleanly and escapes unsafe regex metacharacters', () => {
    const res = composeCustomRegex(['+2 to Level', 'movement speed', 'movement speed'], ['reflect', 'cannot reg[en]'])
    expect(res.maxLen).toBe(POE2_REGEX_MAX_LEN)
    expect(res.truncated).toBe(false)
    expect(res.length).toBe(res.pattern.length)
    expect(res.pattern).toBe('"\\+2 to Level|movement speed" "!reflect|cannot reg\\[en\\]"')
    // Both groups must compile as valid JS RegExp without throwing
    expect(() => new RegExp('\\+2 to Level|movement speed', 'i')).not.toThrow()
    expect(() => new RegExp('reflect|cannot reg\\[en\\]', 'i')).not.toThrow()
  })

  it('strictly enforces the 250-character limit and marks truncated when over budget', () => {
    const manyTerms = Array.from({ length: 40 }, (_, i) => `long_modifier_token_${i}`)
    const res = composeCustomRegex(manyTerms, ['reflect', 'cannot regen'])
    expect(res.truncated).toBe(true)
    expect(res.length).toBeLessThanOrEqual(250)
    expect(res.pattern.length).toBe(res.length)
    expect(res.pattern.endsWith('\\')).toBe(false)
  })

  it('returns empty string cleanly when no valid terms are supplied', () => {
    const res = composeCustomRegex(['  ', ''], [''])
    expect(res).toEqual({ pattern: '', length: 0, maxLen: 250, truncated: false })
  })

  it('preserves raw wildcards in danger chips via composeMixedRegex while escaping free-text literals', () => {
    const dangerChips = REGEX_CHIP_GROUPS.find((g) => g.id === 'waystone-danger')!.chips
    const eleRef = dangerChips.find((c) => c.id === 'ex-ele-ref')!.term
    const maxRes = dangerChips.find((c) => c.id === 'ex-max-res')!.term

    const mixed = composeMixedRegex({
      rawInclude: ['movement speed'],
      literalInclude: ['+2 to Level'],
      rawExclude: [eleRef, maxRes],
      literalExclude: ['cannot reg[en]']
    })

    expect(mixed.pattern).toBe('"movement speed|\\+2 to Level" "!reflect.*elemental|maximum.*res|cannot reg\\[en\\]"')
    expect(mixed.pattern).not.toContain('reflect\\.\\*elemental')
    expect(mixed.pattern).not.toContain('maximum\\.\\*res')
  })
})

describe('buildVendorRegexPresets — build-tailored PoE 2 presets', () => {
  it('generates all 4 presets tailored to an ES/CI Elemental Caster build and respects EE2 danger rules', () => {
    const ee2Rules: Ee2MapStat[] = [
      { matcher: 'Players are cursed with Temporal Chains', decision: 'danger' },
      { matcher: 'Monsters fire 2 additional Projectiles', decision: 'warning' }
    ]
    const presets = buildVendorRegexPresets(makeSheet(), ee2Rules)
    expect(presets).toHaveLength(4)
    expect(presets.map((p) => p.id)).toEqual(['vendor', 'waystones', 'salvage', 'bases'])

    for (const p of presets) {
      expect(p.pattern.length).toBeGreaterThan(0)
      expect(p.pattern.length).toBeLessThanOrEqual(POE2_REGEX_MAX_LEN)
    }

    // 1. Vendor preset includes movement speed, spell/gem level, spirit, ES
    const vendor = presets.find((p) => p.id === 'vendor')!
    expect(vendor.pattern.toLowerCase()).toMatch(/mov|ms/)
    expect(vendor.pattern.toLowerCase()).toContain('spell')
    expect(vendor.pattern.toLowerCase()).toContain('spirit')
    expect(vendor.pattern.toLowerCase()).toContain('energy shield')

    // 2. Waystones preset excludes elemental reflect, no regen, less recovery, maximum.*res, and EE2 danger rule
    const waystones = presets.find((p) => p.id === 'waystones')!
    expect(waystones.pattern).toContain('!')
    expect(waystones.pattern.toLowerCase()).toContain('reflect.*elemental')
    expect(waystones.pattern.toLowerCase()).toContain('maximum.*res')
    expect(waystones.excludeTerms).toContain('maximum.*res')
    expect(waystones.pattern.toLowerCase()).toContain('cannot reg')
    expect(waystones.pattern.toLowerCase()).toContain('less rec')
    expect(waystones.pattern.toLowerCase()).toContain('temporal chains')

    // 3. Salvage preset includes superior/sockets/quality
    const salvage = presets.find((p) => p.id === 'salvage')!
    expect(salvage.pattern.toLowerCase()).toContain('superior')
    expect(salvage.pattern.toLowerCase()).toContain('sockets')
    expect(salvage.pattern.toLowerCase()).toContain('quality')

    // 4. Bases preset uses active build's gear base types
    const bases = presets.find((p) => p.id === 'bases')!
    expect(bases.pattern).toContain('Siphoning Wand')
    expect(bases.pattern).toContain('Satin Slippers')
    expect(bases.pattern).toContain('Solar Amulet')
  })

  it('produces valid generic PoE 2 presets when no build sheet is loaded', () => {
    const presets = buildVendorRegexPresets(null)
    expect(presets).toHaveLength(4)
    for (const p of presets) {
      expect(p.pattern.length).toBeGreaterThan(0)
      expect(p.pattern.length).toBeLessThanOrEqual(POE2_REGEX_MAX_LEN)
    }
  })
})
