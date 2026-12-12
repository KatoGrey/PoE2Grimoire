import { describe, expect, it } from 'vitest'
import { evaluateItemVerdict } from '../src/main/poe2/item-verdict'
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
