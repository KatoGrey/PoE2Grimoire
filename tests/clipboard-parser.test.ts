import { describe, expect, it } from 'vitest'
import { isPoe2ClipboardText, parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import type {
  ParsedCurrency,
  ParsedEquipment,
  ParsedSkillGem,
  ParsedSupportGem,
  ParsedUncutGem,
  ParsedWaystone
} from '@shared/poe2-types'

/* ------------------------------------------------------------------ */
/* PoE 2 Clipboard Fixtures                                            */
/* ------------------------------------------------------------------ */

const RARE_STAFF_STANDARD = [
  'Item Class: Staves',
  'Rarity: Rare',
  'Blight Song',
  'Chiming Staff',
  '--------',
  'Quality: +20% (augmented)',
  'Sockets: S S',
  '--------',
  'Requirements:',
  'Level: 65',
  'Int: 151 (unmet)',
  '--------',
  'Item Level: 78',
  '--------',
  'Grants Skill: Level 18 Sigil of Power (implicit)',
  '--------',
  '20% increased Spell Damage (rune)',
  '+12% to Lightning Resistance (rune)',
  '--------',
  '+5 to Level of all Lightning Spell Skills',
  '118% increased Spell Damage',
  'Gain 24% of Damage as Extra Lightning Damage',
  '31% increased Cast Speed',
  '+112 to maximum Mana',
  '+28 to Intelligence',
  '--------',
  'Corrupted'
].join('\n')

const RARE_QUARTERSTAFF_WEAPON = [
  'Item Class: Quarterstaves',
  'Rarity: Rare',
  'Storm Pillar',
  'Gothic Quarterstaff',
  '--------',
  'Quality: +20% (augmented)',
  'Physical Damage: 120-200 (augmented)',
  'Elemental Damage: 40-80 (augmented), 20-60 (augmented)',
  'Chaos Damage: 10-30 (augmented)',
  'Critical Hit Chance: 11.50% (augmented)',
  'Attacks per Second: 1.50 (augmented)',
  'Sockets: S S',
  '--------',
  'Requirements:',
  'Level: 72',
  'Dex: 110',
  'Int: 110',
  '--------',
  'Item Level: 80',
  '--------',
  '140% increased Physical Damage',
  'Adds 40 to 80 Fire Damage',
  'Adds 20 to 60 Lightning Damage',
  '+20 to Strength and Dexterity'
].join('\n')

const CTRL_ALT_C_BODY_ARMOUR = [
  'Item Class: Body Armours',
  'Rarity: Rare',
  'Brimstone Shell',
  "Expert Hexer's Robe",
  '--------',
  'Quality: +20% (augmented)',
  'Energy Shield: 512 (augmented)',
  'Sockets: S S',
  '--------',
  'Requirements:',
  'Level: 75',
  'Int: 157',
  '--------',
  'Item Level: 81',
  '--------',
  '{ Rune }',
  '20% increased Armour, Evasion and Energy Shield (rune)',
  '--------',
  '{ Prefix Modifier "Unassailable" (Tier: 2) — Defences, Energy Shield }',
  '102(92-109)% increased Energy Shield',
  '(Energy Shield protects your Life from Damage)',
  '{ Prefix Modifier "Resplendent" (Tier: 1) — Defences, Energy Shield }',
  '+68(61-72) to maximum Energy Shield',
  '{ Suffix Modifier "of the Phoenix" (Tier: 1) — Elemental, Fire, Resistance }',
  '+43(41-45)% to Fire Resistance',
  '{ Suffix Modifier "of the Yeti" (Tier: 2) — Elemental, Cold, Resistance }',
  '+37(36-40)% to Cold Resistance',
  '--------',
  'Note: ~price 12 divine'
].join('\n')

const CTRL_ALT_C_HYBRID_AND_FRACTURED = [
  'Item Class: Helmets',
  'Rarity: Rare',
  'Grim Crown',
  'Expert Feathered Tiara',
  '--------',
  'Armour: 240 (augmented)',
  'Evasion Rating: 185 (augmented)',
  '--------',
  'Requirements:',
  'Level: 70',
  'Str: 65',
  'Dex: 65',
  '--------',
  'Item Level: 82',
  '--------',
  '{ Fractured Prefix Modifier "Sanguine" (Tier: 2) — Life, Defences }',
  '+38(35-42) to maximum Life (fractured)',
  '+24(20-28) to Armour (fractured)',
  '{ Prefix Modifier "Fecund" (Tier: 1) — Life }',
  '+95(90-99) to maximum Life',
  '{ Desecrated Suffix Modifier "of the Abyss" (Tier: 1) — Chaos, Resistance }',
  '+27(24-28)% to Chaos Resistance (desecrated)'
].join('\n')

const UNIQUE_AMULET_ANOINT = [
  'Item Class: Amulets',
  'Rarity: Unique',
  'Astramentis',
  'Stellar Amulet',
  '--------',
  'Requirements:',
  'Level: 24',
  '--------',
  'Item Level: 75',
  '--------',
  'Allocates Pure Power (enchant)',
  '--------',
  '+6 to all Attributes (implicit)',
  '--------',
  '+94 to all Attributes',
  '+14% to all Elemental Resistances',
  '+15% to Fire and Chaos Resistances',
  '+35 to Spirit',
  '-4 Physical Damage taken from Attack Hits',
  '--------',
  '"To be one with the stars is to know no bounds."',
  '--------',
  'Mirrored'
].join('\n')

const ACTIVE_SKILL_GEM = [
  'Item Class: Skill Gems',
  'Rarity: Gem',
  'Spark',
  '--------',
  'Spell, Projectile, Lightning',
  'Level: 14',
  'Cost: 42 Mana',
  'Cast Time: 0.70 sec',
  'Critical Hit Chance: 9.00%',
  'Quality: +20% (augmented)',
  '--------',
  'Requirements:',
  'Level: 58',
  'Int: 133',
  '--------',
  'Sockets: S S S',
  '--------',
  'Launches unpredictable sparks that move randomly until they hit an enemy or expire.',
  '--------',
  'Corrupted'
].join('\n')

const SPIRIT_GEM_VIA_RESERVATION = [
  'Item Class: Skill Gems',
  'Rarity: Gem',
  'Archmage',
  '--------',
  'Persistent, Buff, Lightning, Spell',
  'Level: 16',
  'Reservation: 100 Spirit',
  'Quality: +10% (augmented)',
  '--------',
  'Requires: Level 68, 151 Int',
  '--------',
  'Sockets: S S',
  '--------',
  'While active, Non-Channelling Spells gain extra Lightning damage based on your Maximum Mana.'
].join('\n')

const SPIRIT_GEM_VIA_CLASS = [
  'Item Class: Spirit Gems',
  'Rarity: Gem',
  'Herald of Ice',
  '--------',
  'Persistent, Buff, Attack, AoE, Cold',
  'Level: 12',
  'Reservation: 30 Spirit',
  '--------',
  'Requirements:',
  'Level: 48',
  'Dex: 62',
  'Int: 62',
  '--------',
  'Shattering an enemy causes an explosion of ice.'
].join('\n')

const META_GEM = [
  'Item Class: Skill Gems',
  'Rarity: Gem',
  'Cast on Shock',
  '--------',
  'Meta, Persistent, Trigger',
  'Level: 15 (Max)',
  'Reservation: 60 Spirit',
  'Quality: +15% (augmented)',
  '--------',
  'Requirements:',
  'Level: 64',
  'Int: 142',
  '--------',
  'Sockets: S S S S',
  '--------',
  'Gains Energy when you Shock enemies and triggers socketed Spells.'
].join('\n')

const SUPPORT_GEM_WITH_TIER = [
  'Item Class: Support Gems',
  'Rarity: Gem',
  'Arcane Tempo II',
  '--------',
  'Support, Spell',
  'Tier: 2',
  'Cost Multiplier: 120%',
  'Quality: +5% (augmented)',
  '--------',
  'Requires: Level 22, 5 Int',
  '--------',
  'Supports Spells, causing them to cast faster.'
].join('\n')

const SUPPORT_GEM_WITH_SPIRIT_RESERVATION = [
  'Item Class: Support Gems',
  'Rarity: Gem',
  'Clarity I',
  '--------',
  'Support, Persistent',
  'Reservation: 10 Spirit',
  '--------',
  'Requirements:',
  'Int: 5',
  '--------',
  'Supports Persistent Buff Skills, granting Mana Regeneration while active.'
].join('\n')

const UNCUT_SKILL_GEM = [
  'Item Class: Uncut Skill Gems',
  'Rarity: Currency',
  'Uncut Skill Gem',
  '--------',
  'Level: 7',
  '--------',
  'Right click to engrave a Skill Gem.'
].join('\n')

const UNCUT_SUPPORT_GEM_LEVEL = [
  'Item Class: Uncut Support Gems',
  'Rarity: Currency',
  'Uncut Support Gem',
  '--------',
  'Level: 2',
  '--------',
  'Right click to engrave a Support Gem.'
].join('\n')

const UNCUT_SUPPORT_GEM_TIER = [
  'Item Class: Uncut Support Gems',
  'Rarity: Currency',
  'Uncut Support Gem',
  '--------',
  'Tier: 3',
  '--------',
  'Right click to engrave a Support Gem.'
].join('\n')

const UNCUT_SPIRIT_GEM = [
  'Item Class: Uncut Spirit Gems',
  'Rarity: Currency',
  'Uncut Spirit Gem',
  '--------',
  'Level: 8',
  '--------',
  'Right click to engrave a Spirit Gem.'
].join('\n')

const RARE_WAYSTONE_STANDARD = [
  'Item Class: Waystones',
  'Rarity: Rare',
  'Dread Passage',
  'Waystone (Tier 12)',
  '--------',
  'Waystone Tier: 12',
  'Waystone Drop Chance: +180% (augmented)',
  'Item Rarity: +45% (augmented)',
  '--------',
  'Item Level: 79',
  '--------',
  'Area contains 20 additional packs of Monsters',
  'Monsters deal 28% of Damage as Extra Lightning',
  'Players have -10% to all Maximum Resistances',
  '--------',
  'Corrupted',
  '--------',
  'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.'
].join('\n')

const RARE_WAYSTONE_ADVANCED = [
  'Item Class: Waystones',
  'Rarity: Rare',
  'Blighted Reach',
  'Waystone (Tier 15)',
  '--------',
  'Waystone Tier: 15',
  'Waystone Drop Chance: +240% (augmented)',
  '--------',
  'Item Level: 81',
  '--------',
  '{ Prefix Modifier "Fecund" (Tier: 1) }',
  'Area contains 20(18-22) additional packs of Monsters',
  '{ Prefix Modifier "Shocking" (Tier: 1) }',
  'Monsters deal 28(25-30)% of Damage as Extra Lightning',
  '{ Suffix Modifier "of Exposure" (Tier: 1) }',
  'Players have -10(-12--8)% to all Maximum Resistances',
  '--------',
  'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.'
].join('\n')

const LIFE_FLASK = [
  'Item Class: Life Flasks',
  'Rarity: Magic',
  'Bubbling Ultimate Life Flask of the Brewer',
  '--------',
  'Recovers 920 Life over 3.00 Seconds',
  'Consumes 10 of 75 Charges on use',
  'Currently has 75 Charges',
  '--------',
  'Requirements:',
  'Level: 60',
  '--------',
  'Item Level: 72',
  '--------',
  '50% of Recovery applied Instantly',
  'Gains 0.25 Charges per Second',
  '--------',
  'Right click to drink. Can only hold charges while in belt. Refill at Wells or by killing monsters.'
].join('\n')

const MANA_FLASK_ADVANCED = [
  'Item Class: Mana Flasks',
  'Rarity: Magic',
  'Abundant Ultimate Mana Flask',
  '--------',
  'Recovers 410 Mana over 3.00 Seconds',
  'Consumes 10 of 75 Charges on use',
  'Currently has 75 Charges',
  '--------',
  'Requirements:',
  'Level: 60',
  '--------',
  'Item Level: 70',
  '--------',
  '{ Prefix Modifier "Abundant" (Tier: 1) }',
  '38(35-40)% increased Amount Recovered',
  '--------',
  'Right click to drink. Can only hold charges while in belt. Refill at Wells or by killing monsters.'
].join('\n')

const THAWING_CHARM = [
  'Item Class: Charms',
  'Rarity: Magic',
  'Dousing Thawing Charm of the Bear',
  '--------',
  'Lasts 3.00 Seconds',
  'Consumes 40 of 80 Charges on use',
  'Currently has 80 Charges',
  'Used when you become Frozen',
  '--------',
  'Requirements:',
  'Level: 24',
  '--------',
  'Item Level: 68',
  '--------',
  'Immune to Freeze (implicit)',
  '--------',
  '{ Prefix Modifier "Dousing" (Tier: 1) }',
  '25(20-30)% increased Duration',
  '{ Suffix Modifier "of the Bear" (Tier: 2) }',
  '20(18-22)% reduced Charges per use',
  '--------',
  'Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.'
].join('\n')

const EXALTED_ORB = [
  'Item Class: Stackable Currency',
  'Rarity: Currency',
  'Exalted Orb',
  '--------',
  'Stack Size: 14/20',
  '--------',
  'Augments a rare item with a new random modifier',
  '--------',
  'Right click this item then left click a rare item to apply it.'
].join('\n')

const IRON_RUNE = [
  'Item Class: Socketable',
  'Rarity: Currency',
  'Iron Rune',
  '--------',
  'Stack Size: 1,250/5,000',
  '--------',
  'Martial Weapon: 20% increased Physical Damage',
  'Armour: 20% increased Armour, Evasion and Energy Shield',
  '--------',
  'Place into an empty Rune Socket in a Martial Weapon or Armour to apply its effect to that item.'
].join('\n')

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

describe('PoE 2 clipboard parser — non-PoE2 & malformed rejection', () => {
  const nonPoe2Samples = [
    '',
    '   \r\n\t  ',
    'https://maxroll.gg/poe2/build-guides/spark-stormweaver',
    'const x = { itemClass: "Staves", rarity: "Rare" };',
    'Just some plain text copied from Discord chat.',
    '@Seller Hi, I would like to buy your Blight Song Chiming Staff listed for 5 divine in Standard',
    'Section One\n--------\nSection Two\n--------\nSection Three',
    'Item Class: Staves',
    'Item Class: Staves\nRarity: Rare',
    'Item Class: Staves\nRarity: Rare\nBlight Song',
    'Item Class: Staves\nRarity: Rare\nBlight Song\n--------\n',
    'Item Class: Staves\nRarity: MythicLegendary\nBlight Song\n--------\nItem Level: 70',
    'Rarity: Rare\nSome random title\n--------\nNot actually Path of Exile content at all'
  ]

  it.each(nonPoe2Samples)('rejects non-PoE2 or truncated clipboard text: %j', (sample) => {
    expect(isPoe2ClipboardText(sample)).toBe(false)
    expect(parsePoe2Clipboard(sample)).toBeNull()
  })

  it('never throws and never produces NaN on malformed PoE 2 item bodies', () => {
    const malformed = [
      'Item Class: Quarterstaves',
      'Rarity: Rare',
      'Broken Stick',
      'Gothic Quarterstaff',
      '--------',
      'Quality: +abc%',
      'Physical Damage: 100-',
      'Attacks per Second: notanumber',
      'Armour: ???',
      'Sockets: ???',
      '--------',
      'Requirements:',
      'Level: bad',
      'Int: nope',
      '--------',
      'Item Level: NaN',
      '--------',
      '{ Prefix Modifier "Unclosed Header',
      '+xyz% to Fire Resistance'
    ].join('\n')

    expect(() => isPoe2ClipboardText(malformed)).not.toThrow()
    expect(() => parsePoe2Clipboard(malformed)).not.toThrow()

    const parsed = parsePoe2Clipboard(malformed) as ParsedEquipment | null
    expect(parsed).not.toBeNull()
    expect(parsed?.kind).toBe('equipment')
    expect(parsed?.ilvl).toBeUndefined()
    expect(parsed?.quality).toBeUndefined()
    expect(parsed?.weaponDps).toBeUndefined()
    expect(parsed?.defences).toBeUndefined()
    expect(parsed?.sockets).toBe(0)
    expect(parsed?.explicits).not.toContain('{ Prefix Modifier "Unclosed Header')
  })
})

describe('PoE 2 clipboard parser — line endings & standard equipment', () => {
  it('parses standard rare 2H staff with runes, implicit skill, requirements, and corrupted flag', () => {
    expect(isPoe2ClipboardText(RARE_STAFF_STANDARD)).toBe(true)
    const entry = parsePoe2Clipboard(RARE_STAFF_STANDARD) as ParsedEquipment
    expect(entry).not.toBeNull()
    expect(entry.kind).toBe('equipment')
    expect(entry.raw).toBe(RARE_STAFF_STANDARD)
    expect(entry.itemClass).toBe('Staves')
    expect(entry.rarity).toBe('rare')
    expect(entry.name).toBe('Blight Song')
    expect(entry.baseType).toBe('Chiming Staff')
    expect(entry.slotCandidates).toEqual(['Weapon', 'Weapon2'])
    expect(entry.quality).toBe(20)
    expect(entry.sockets).toBe(2)
    expect(entry.ilvl).toBe(78)
    expect(entry.requirements).toEqual({ level: 65, int: 151 })
    expect(entry.implicits).toEqual(['Grants Skill: Level 18 Sigil of Power'])
    expect(entry.runes).toEqual([
      '20% increased Spell Damage',
      '+12% to Lightning Resistance'
    ])
    expect(entry.explicits).toEqual([
      '+5 to Level of all Lightning Spell Skills',
      '118% increased Spell Damage',
      'Gain 24% of Damage as Extra Lightning Damage',
      '31% increased Cast Speed',
      '+112 to maximum Mana',
      '+28 to Intelligence'
    ])
    expect(entry.resistances).toEqual({ lightning: 12 })
    expect(entry.attributes).toEqual({ int: 28 })
    expect(entry.corrupted).toBe(true)
    expect(entry.advancedAffixes).toBeUndefined()
    expect(entry.weaponDps).toBeUndefined()
  })

  it('produces identical structured output for CRLF (\\r\\n) and LF (\\n) line endings', () => {
    const crlf = '\uFEFF' + RARE_STAFF_STANDARD.replace(/\n/g, '\r\n')
    expect(isPoe2ClipboardText(crlf)).toBe(true)

    const lfParsed = parsePoe2Clipboard(RARE_STAFF_STANDARD) as ParsedEquipment
    const crlfParsed = parsePoe2Clipboard(crlf) as ParsedEquipment

    expect({ ...crlfParsed, raw: '' }).toEqual({ ...lfParsed, raw: '' })
  })

  it('calculates physical, elemental, chaos, and total weapon DPS rounded to 1 decimal', () => {
    const entry = parsePoe2Clipboard(RARE_QUARTERSTAFF_WEAPON) as ParsedEquipment
    expect(entry.kind).toBe('equipment')
    expect(entry.slotCandidates).toEqual(['Weapon', 'Weapon2'])
    // phys: ((120+200)/2)*1.5 = 240
    // ele: (((40+80)/2) + ((20+60)/2))*1.5 = (60+40)*1.5 = 150
    // chaos: ((10+30)/2)*1.5 = 30
    // total: 420
    expect(entry.weaponDps).toEqual({
      physical: 240,
      elemental: 150,
      chaos: 30,
      total: 420,
      aps: 1.5,
      critChance: 11.5
    })
    expect(entry.attributes).toEqual({ str: 20, dex: 20 })
    expect(entry.requirements).toEqual({ level: 72, dex: 110, int: 110 })
    expect(entry.corrupted).toBe(false)
  })

  it('rounds fractional weapon DPS cleanly to 1 decimal place', () => {
    const bow = [
      'Item Class: Bows',
      'Rarity: Rare',
      'Wind Razor',
      'Expert Dualstring Bow',
      '--------',
      'Physical Damage: 101-202 (augmented)',
      'Critical Hit Chance: 6.25%',
      'Attacks per Second: 1.35 (augmented)',
      '--------',
      'Item Level: 79',
      '--------',
      '120% increased Physical Damage'
    ].join('\n')

    const entry = parsePoe2Clipboard(bow) as ParsedEquipment
    // ((101+202)/2) * 1.35 = 151.5 * 1.35 = 204.525 -> 204.5
    expect(entry.weaponDps).toEqual({
      physical: 204.5,
      elemental: 0,
      chaos: 0,
      total: 204.5,
      aps: 1.35,
      critChance: 6.25
    })
  })

  it('parses unique amulet with Allocates anoint, all-attributes, all-elemental resists, spirit, mirrored, and skips flavor text', () => {
    const entry = parsePoe2Clipboard(UNIQUE_AMULET_ANOINT) as ParsedEquipment
    expect(entry.kind).toBe('equipment')
    expect(entry.rarity).toBe('unique')
    expect(entry.name).toBe('Astramentis')
    expect(entry.baseType).toBe('Stellar Amulet')
    expect(entry.slotCandidates).toEqual(['Amulet'])
    expect(entry.anoint).toBe('Pure Power')
    expect(entry.enchants).toEqual(['Allocates Pure Power'])
    expect(entry.implicits).toEqual(['+6 to all Attributes'])
    expect(entry.explicits).toEqual([
      '+94 to all Attributes',
      '+14% to all Elemental Resistances',
      '+15% to Fire and Chaos Resistances',
      '+35 to Spirit',
      '-4 Physical Damage taken from Attack Hits'
    ])
    // Flavor text MUST NOT leak into explicits
    expect(entry.explicits.some((m) => m.includes('stars'))).toBe(false)
    expect(entry.attributes).toEqual({ str: 100, dex: 100, int: 100 })
    expect(entry.resistances).toEqual({ fire: 29, cold: 14, lightning: 14, chaos: 15 })
    expect(entry.spirit).toBe(35)
    expect(entry.mirrored).toBe(true)
    expect(entry.corrupted).toBe(false)
  })

  it('maps PoE 2 item classes to accurate slotCandidates and extracts defences/spirit', () => {
    const sceptre = [
      'Item Class: Sceptres',
      'Rarity: Rare',
      'Spirit Call',
      'Rattling Sceptre',
      '--------',
      'Spirit: 148 (augmented)',
      'Quality: +20% (augmented)',
      '--------',
      'Item Level: 78',
      '--------',
      '48% increased Spirit'
    ].join('\n')

    const parsedSceptre = parsePoe2Clipboard(sceptre) as ParsedEquipment
    expect(parsedSceptre.slotCandidates).toEqual(['Weapon', 'Offhand', 'Weapon2', 'Offhand2'])
    expect(parsedSceptre.spirit).toBe(148)

    const shield = [
      'Item Class: Shields',
      'Rarity: Rare',
      'Iron Wall',
      'Expert Stone Tower Shield',
      '--------',
      'Block chance: 28% (augmented)',
      'Armour: 482 (augmented)',
      '--------',
      'Item Level: 80',
      '--------',
      '+85 to maximum Life'
    ].join('\n')

    const parsedShield = parsePoe2Clipboard(shield) as ParsedEquipment
    expect(parsedShield.slotCandidates).toEqual(['Offhand', 'Offhand2'])
    expect(parsedShield.defences).toEqual({ armour: 482, block: 28 })

    const classExpectations: Array<[string, string[]]> = [
      ['Crossbows', ['Weapon', 'Weapon2']],
      ['Two Hand Maces', ['Weapon', 'Weapon2']],
      ['Two Hand Swords', ['Weapon', 'Weapon2']],
      ['Two Hand Axes', ['Weapon', 'Weapon2']],
      ['Two-Handed Maces', ['Weapon', 'Weapon2']],
      ['One-Handed Swords', ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']],
      ['Wands', ['Weapon', 'Weapon2']],
      ['Wand', ['Weapon', 'Weapon2']],
      ['One Hand Maces', ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']],
      ['Spears', ['Weapon', 'Weapon2']],
      ['Flails', ['Weapon', 'Weapon2']],
      ['Talismans', ['Weapon', 'Weapon2']],
      ['Talisman', ['Weapon', 'Weapon2']],
      ['Daggers', ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']],
      ['Claws', ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']],
      ['One Hand Swords', ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']],
      ['One Hand Axes', ['Weapon', 'Offhand', 'Weapon2', 'Offhand2']],
      ['Bucklers', ['Offhand', 'Offhand2']],
      ['Foci', ['Offhand', 'Offhand2']],
      ['Quivers', ['Offhand', 'Offhand2']],
      ['Helmets', ['Helm']],
      ['Body Armours', ['BodyArmour']],
      ['Gloves', ['Gloves']],
      ['Boots', ['Boots']],
      ['Rings', ['Ring', 'Ring2']],
      ['Belts', ['Belt']],
      ['Jewels', []]
    ]

    for (const [itemClass, expectedSlots] of classExpectations) {
      const fixture = [
        `Item Class: ${itemClass}`,
        'Rarity: Normal',
        `Test ${itemClass}`,
        '--------',
        'Item Level: 50'
      ].join('\n')
      const parsed = parsePoe2Clipboard(fixture) as ParsedEquipment
      expect(parsed.kind).toBe('equipment')
      expect(parsed.slotCandidates).toEqual(expectedSlots)
    }
  })

  it('infers a main-hand talisman from older item copies', () => {
    const result = parsePoe2Clipboard('Rarity: Normal\nWolf Talisman\n--------\nItem Level: 32')
    expect(result).toMatchObject({ kind: 'equipment', slotCandidates: ['Weapon', 'Weapon2'] })
  })

  it('parses belts, jewels, unidentified items, and legacy Rarity-first items without leaking boilerplate', () => {
    const belt = [
      'Item Class: Belts',
      'Rarity: Rare',
      'Viper Clasp',
      'Utility Belt',
      '--------',
      'Charm Slots: 2',
      '--------',
      'Item Level: 74',
      '--------',
      '+92 to maximum Life',
      '+35% to Cold Resistance'
    ].join('\n')
    const parsedBelt = parsePoe2Clipboard(belt) as ParsedEquipment
    expect(parsedBelt.slotCandidates).toEqual(['Belt'])
    expect(parsedBelt.explicits).toEqual(['+92 to maximum Life', '+35% to Cold Resistance'])

    const jewel = [
      'Item Class: Jewels',
      'Rarity: Rare',
      'Sol Prism',
      'Sapphire',
      '--------',
      'Item Level: 80',
      '--------',
      '{ Prefix Modifier "Sparking" (Tier: 1) }',
      '12(10-15)% increased Lightning Damage',
      '{ Suffix Modifier "of Focus" (Tier: 1) }',
      '8(6-10)% increased Cast Speed',
      '--------',
      'Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.'
    ].join('\n')
    const parsedJewel = parsePoe2Clipboard(jewel) as ParsedEquipment
    expect(parsedJewel.slotCandidates).toEqual([])
    expect(parsedJewel.explicits).toEqual([
      '12% increased Lightning Damage',
      '8% increased Cast Speed'
    ])
    expect(parsedJewel.advancedAffixes).toEqual({
      prefixes: [{ name: 'Sparking', tier: 1, text: '12% increased Lightning Damage' }],
      suffixes: [{ name: 'of Focus', tier: 1, text: '8% increased Cast Speed' }],
      maxPrefixes: 2,
      maxSuffixes: 2,
      openPrefixes: 1,
      openSuffixes: 1
    })

    const unidentified = [
      'Item Class: Rings',
      'Rarity: Unique',
      'Breach Ring',
      '--------',
      'Item Level: 82',
      '--------',
      'Unidentified'
    ].join('\n')
    const parsedUnid = parsePoe2Clipboard(unidentified) as ParsedEquipment
    expect(parsedUnid.unidentified).toBe(true)
    expect(parsedUnid.explicits).toEqual([])
    expect(parsedUnid.name).toBe('Breach Ring')
    expect(parsedUnid.baseType).toBe('Breach Ring')

    const noItemClass = [
      'Rarity: Rare',
      'Storm Band',
      'Sapphire Ring',
      '--------',
      'Item Level: 75',
      '--------',
      '+25% to Cold Resistance (implicit)',
      '--------',
      '+75 to maximum Life',
      '+32% to Fire Resistance'
    ].join('\n')
    expect(isPoe2ClipboardText(noItemClass)).toBe(true)
    const parsedLegacy = parsePoe2Clipboard(noItemClass) as ParsedEquipment
    expect(parsedLegacy.kind).toBe('equipment')
    expect(parsedLegacy.slotCandidates).toEqual(['Ring', 'Ring2'])
    expect(parsedLegacy.resistances).toEqual({ cold: 25, fire: 32 })
  })
})

describe('PoE 2 clipboard parser — Ctrl+Alt+C advanced descriptions', () => {
  it('parses Ctrl+Alt+C rare body armour with prefixes, suffixes, open slots, cleaned roll ranges, and zero header leakage', () => {
    const entry = parsePoe2Clipboard(CTRL_ALT_C_BODY_ARMOUR) as ParsedEquipment
    expect(entry.kind).toBe('equipment')
    expect(entry.slotCandidates).toEqual(['BodyArmour'])
    expect(entry.defences).toEqual({ energyShield: 512 })
    expect(entry.runes).toEqual(['20% increased Armour, Evasion and Energy Shield'])
    expect(entry.explicits).toEqual([
      '102% increased Energy Shield',
      '+68 to maximum Energy Shield',
      '+43% to Fire Resistance',
      '+37% to Cold Resistance'
    ])
    // Never leak { ... Modifier ... }, reminder text, or Note: lines
    expect(entry.explicits.some((l) => l.includes('{') || l.includes('Note:'))).toBe(false)
    expect(entry.resistances).toEqual({ fire: 43, cold: 37 })
    expect(entry.advancedAffixes).toEqual({
      prefixes: [
        { name: 'Unassailable', tier: 2, text: '102% increased Energy Shield' },
        { name: 'Resplendent', tier: 1, text: '+68 to maximum Energy Shield' }
      ],
      suffixes: [
        { name: 'of the Phoenix', tier: 1, text: '+43% to Fire Resistance' },
        { name: 'of the Yeti', tier: 2, text: '+37% to Cold Resistance' }
      ],
      maxPrefixes: 3,
      maxSuffixes: 3,
      openPrefixes: 1,
      openSuffixes: 1
    })
  })

  it('handles hybrid multi-line affixes, fractured mods, and desecrated mods in Ctrl+Alt+C', () => {
    const entry = parsePoe2Clipboard(CTRL_ALT_C_HYBRID_AND_FRACTURED) as ParsedEquipment
    expect(entry.kind).toBe('equipment')
    expect(entry.defences).toEqual({ armour: 240, evasion: 185 })
    expect(entry.fractured).toEqual(['+38 to maximum Life', '+24 to Armour'])
    expect(entry.explicits).toEqual(['+95 to maximum Life'])
    expect(entry.desecrated).toEqual(['+27% to Chaos Resistance'])
    expect(entry.resistances).toEqual({ chaos: 27 })
    // Hybrid fractured prefix counts as 1 prefix, plus Fecund = 2 prefixes total, 1 open
    expect(entry.advancedAffixes).toEqual({
      prefixes: [
        { name: 'Sanguine', tier: 2, text: '+38 to maximum Life\n+24 to Armour' },
        { name: 'Fecund', tier: 1, text: '+95 to maximum Life' }
      ],
      suffixes: [
        { name: 'of the Abyss', tier: 1, text: '+27% to Chaos Resistance' }
      ],
      maxPrefixes: 3,
      maxSuffixes: 3,
      openPrefixes: 1,
      openSuffixes: 2
    })
  })
})

describe('PoE 2 clipboard parser — flasks & charms', () => {
  it('parses Life Flasks without leaking properties or drinking instructions into explicits', () => {
    const entry = parsePoe2Clipboard(LIFE_FLASK) as ParsedEquipment
    expect(entry.kind).toBe('equipment')
    expect(entry.slotCandidates).toEqual(['Flask1'])
    expect(entry.rarity).toBe('magic')
    expect(entry.requirements).toEqual({ level: 60 })
    expect(entry.ilvl).toBe(72)
    expect(entry.explicits).toEqual([
      '50% of Recovery applied Instantly',
      'Gains 0.25 Charges per Second'
    ])
  })

  it('parses Mana Flasks with 1P/1S advanced affix caps', () => {
    const entry = parsePoe2Clipboard(MANA_FLASK_ADVANCED) as ParsedEquipment
    expect(entry.kind).toBe('equipment')
    expect(entry.slotCandidates).toEqual(['Flask2'])
    expect(entry.explicits).toEqual(['38% increased Amount Recovered'])
    expect(entry.advancedAffixes).toEqual({
      prefixes: [{ name: 'Abundant', tier: 1, text: '38% increased Amount Recovered' }],
      suffixes: [],
      maxPrefixes: 1,
      maxSuffixes: 1,
      openPrefixes: 0,
      openSuffixes: 1
    })
  })

  it('parses Charms with implicit, 1P/1S caps, and all three Charm slot candidates', () => {
    const entry = parsePoe2Clipboard(THAWING_CHARM) as ParsedEquipment
    expect(entry.kind).toBe('equipment')
    expect(entry.slotCandidates).toEqual(['Charm1', 'Charm2', 'Charm3'])
    expect(entry.implicits).toEqual(['Immune to Freeze'])
    expect(entry.explicits).toEqual([
      '25% increased Duration',
      '20% reduced Charges per use'
    ])
    expect(entry.advancedAffixes).toEqual({
      prefixes: [{ name: 'Dousing', tier: 1, text: '25% increased Duration' }],
      suffixes: [{ name: 'of the Bear', tier: 2, text: '20% reduced Charges per use' }],
      maxPrefixes: 1,
      maxSuffixes: 1,
      openPrefixes: 0,
      openSuffixes: 0
    })
  })
})

describe('PoE 2 clipboard parser — skill, spirit, meta, support, and uncut gems', () => {
  it('parses Active Skill Gems with tags, level, quality, sockets, requirements, and corrupted flag', () => {
    const entry = parsePoe2Clipboard(ACTIVE_SKILL_GEM) as ParsedSkillGem
    expect(entry.kind).toBe('skill_gem')
    expect(entry.name).toBe('Spark')
    expect(entry.gemKind).toBe('active')
    expect(entry.level).toBe(14)
    expect(entry.quality).toBe(20)
    expect(entry.corrupted).toBe(true)
    expect(entry.sockets).toBe(3)
    expect(entry.spiritCost).toBeUndefined()
    expect(entry.gemTags).toEqual(['Spell', 'Projectile', 'Lightning'])
    expect(entry.requirements).toEqual({ level: 58, int: 133 })
    expect(entry.isSupport).toBe(false)
  })

  it('detects Spirit Gems from Reservation: X Spirit even when Item Class is Skill Gems', () => {
    const entry = parsePoe2Clipboard(SPIRIT_GEM_VIA_RESERVATION) as ParsedSkillGem
    expect(entry.kind).toBe('skill_gem')
    expect(entry.name).toBe('Archmage')
    expect(entry.gemKind).toBe('spirit')
    expect(entry.level).toBe(16)
    expect(entry.quality).toBe(10)
    expect(entry.spiritCost).toBe(100)
    expect(entry.sockets).toBe(2)
    expect(entry.requirements).toEqual({ level: 68, int: 151 })
    expect(entry.corrupted).toBe(false)
    expect(entry.isSupport).toBe(false)
  })

  it('detects Spirit Gems from Item Class: Spirit Gems', () => {
    const entry = parsePoe2Clipboard(SPIRIT_GEM_VIA_CLASS) as ParsedSkillGem
    expect(entry.kind).toBe('skill_gem')
    expect(entry.name).toBe('Herald of Ice')
    expect(entry.gemKind).toBe('spirit')
    expect(entry.level).toBe(12)
    expect(entry.quality).toBe(0)
    expect(entry.spiritCost).toBe(30)
    expect(entry.requirements).toEqual({ level: 48, dex: 62, int: 62 })
    expect(entry.isSupport).toBe(false)
  })

  it('detects Meta Gems via Meta tag even when they also reserve Spirit', () => {
    const entry = parsePoe2Clipboard(META_GEM) as ParsedSkillGem
    expect(entry.kind).toBe('skill_gem')
    expect(entry.name).toBe('Cast on Shock')
    expect(entry.gemKind).toBe('meta')
    expect(entry.level).toBe(15)
    expect(entry.quality).toBe(15)
    expect(entry.spiritCost).toBe(60)
    expect(entry.sockets).toBe(4)
    expect(entry.gemTags).toEqual(['Meta', 'Persistent', 'Trigger'])
    expect(entry.isSupport).toBe(false)
  })

  it('parses Support Gems with tier, tags, quality, requirements, and keeps spirit-reserving supports as support_gem', () => {
    const tempo = parsePoe2Clipboard(SUPPORT_GEM_WITH_TIER) as ParsedSupportGem
    expect(tempo.kind).toBe('support_gem')
    expect(tempo.name).toBe('Arcane Tempo II')
    expect(tempo.tier).toBe(2)
    expect(tempo.quality).toBe(5)
    expect(tempo.corrupted).toBe(false)
    expect(tempo.gemTags).toEqual(['Support', 'Spell'])
    expect(tempo.requirements).toEqual({ level: 22, int: 5 })
    expect(tempo.isSupport).toBe(true)

    const clarity = parsePoe2Clipboard(SUPPORT_GEM_WITH_SPIRIT_RESERVATION) as ParsedSupportGem
    expect(clarity.kind).toBe('support_gem')
    expect(clarity.name).toBe('Clarity I')
    expect(clarity.tier).toBe(1)
    expect(clarity.quality).toBe(0)
    expect(clarity.requirements).toEqual({ int: 5 })
    expect(clarity.isSupport).toBe(true)
  })

  it('parses Uncut Skill, Support (Level or Tier), and Spirit Gems', () => {
    const skill = parsePoe2Clipboard(UNCUT_SKILL_GEM) as ParsedUncutGem
    expect(skill).toEqual({
      kind: 'uncut_gem',
      raw: UNCUT_SKILL_GEM,
      name: 'Uncut Skill Gem',
      uncutKind: 'skill',
      level: 7
    })

    const supportByLevel = parsePoe2Clipboard(UNCUT_SUPPORT_GEM_LEVEL) as ParsedUncutGem
    expect(supportByLevel).toEqual({
      kind: 'uncut_gem',
      raw: UNCUT_SUPPORT_GEM_LEVEL,
      name: 'Uncut Support Gem',
      uncutKind: 'support',
      level: 2
    })

    const supportByTier = parsePoe2Clipboard(UNCUT_SUPPORT_GEM_TIER) as ParsedUncutGem
    expect(supportByTier).toEqual({
      kind: 'uncut_gem',
      raw: UNCUT_SUPPORT_GEM_TIER,
      name: 'Uncut Support Gem',
      uncutKind: 'support',
      level: 3
    })

    const spirit = parsePoe2Clipboard(UNCUT_SPIRIT_GEM) as ParsedUncutGem
    expect(spirit).toEqual({
      kind: 'uncut_gem',
      raw: UNCUT_SPIRIT_GEM,
      name: 'Uncut Spirit Gem',
      uncutKind: 'spirit',
      level: 8
    })

    const uncutUnderCurrencyClass = [
      'Item Class: Stackable Currency',
      'Rarity: Currency',
      'Uncut Spirit Gem',
      '--------',
      'Gem Level: 11',
      '--------',
      'Right click to engrave a Spirit Gem.'
    ].join('\n')
    const parsedFallback = parsePoe2Clipboard(uncutUnderCurrencyClass) as ParsedUncutGem
    expect(parsedFallback.kind).toBe('uncut_gem')
    expect(parsedFallback.uncutKind).toBe('spirit')
    expect(parsedFallback.level).toBe(11)
  })
})

describe('PoE 2 clipboard parser — waystones', () => {
  it('parses standard rare waystones with tier, drop chance, ilvl, mods, and corrupted status', () => {
    const entry = parsePoe2Clipboard(RARE_WAYSTONE_STANDARD) as ParsedWaystone
    expect(entry.kind).toBe('waystone')
    expect(entry.name).toBe('Dread Passage')
    expect(entry.baseType).toBe('Waystone (Tier 12)')
    expect(entry.rarity).toBe('rare')
    expect(entry.tier).toBe(12)
    expect(entry.ilvl).toBe(79)
    expect(entry.waystoneDropChance).toBe(180)
    expect(entry.corrupted).toBe(true)
    expect(entry.mods).toEqual([
      'Area contains 20 additional packs of Monsters',
      'Monsters deal 28% of Damage as Extra Lightning',
      'Players have -10% to all Maximum Resistances'
    ])
    expect(entry.prefixesCount).toBeUndefined()
    expect(entry.suffixesCount).toBeUndefined()
  })

  it('parses Ctrl+Alt+C waystones with prefix/suffix counts and never leaks affix headers into mods', () => {
    const entry = parsePoe2Clipboard(RARE_WAYSTONE_ADVANCED) as ParsedWaystone
    expect(entry.kind).toBe('waystone')
    expect(entry.tier).toBe(15)
    expect(entry.waystoneDropChance).toBe(240)
    expect(entry.prefixesCount).toBe(2)
    expect(entry.suffixesCount).toBe(1)
    expect(entry.mods).toEqual([
      'Area contains 20 additional packs of Monsters',
      'Monsters deal 28% of Damage as Extra Lightning',
      'Players have -10% to all Maximum Resistances'
    ])
    expect(entry.mods.some((m) => m.includes('{'))).toBe(false)
  })

  it('falls back to tier in baseType for normal waystones when Waystone Tier line is absent', () => {
    const normalWaystone = [
      'Item Class: Waystones',
      'Rarity: Normal',
      'Waystone (Tier 5)',
      '--------',
      'Item Level: 70',
      '--------',
      'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.'
    ].join('\n')

    const entry = parsePoe2Clipboard(normalWaystone) as ParsedWaystone
    expect(entry.kind).toBe('waystone')
    expect(entry.tier).toBe(5)
    expect(entry.rarity).toBe('normal')
    expect(entry.mods).toEqual([])
    expect(entry.corrupted).toBe(false)
  })
})

describe('PoE 2 clipboard parser — currency, runes, soul cores, emotions, catalysts', () => {
  it('parses Stackable Currency with stack sizes and description', () => {
    const entry = parsePoe2Clipboard(EXALTED_ORB) as ParsedCurrency
    expect(entry.kind).toBe('currency')
    expect(entry.name).toBe('Exalted Orb')
    expect(entry.itemClass).toBe('Stackable Currency')
    expect(entry.stackSize).toBe(14)
    expect(entry.maxStackSize).toBe(20)
    expect(entry.description).toContain('Augments a rare item with a new random modifier')
  })

  it('parses Socketable Runes with comma-formatted stack sizes and effect description', () => {
    const entry = parsePoe2Clipboard(IRON_RUNE) as ParsedCurrency
    expect(entry.kind).toBe('currency')
    expect(entry.name).toBe('Iron Rune')
    expect(entry.itemClass).toBe('Socketable')
    expect(entry.stackSize).toBe(1250)
    expect(entry.maxStackSize).toBe(5000)
    expect(entry.description).toContain('Martial Weapon: 20% increased Physical Damage')
    expect(entry.description).toContain('Armour: 20% increased Armour, Evasion and Energy Shield')
  })

  it('parses Soul Cores, Distilled Emotions, and Catalysts as currency', () => {
    const soulCore = [
      'Item Class: Runes',
      'Rarity: Currency',
      'Soul Core of Azcapa',
      '--------',
      'Stack Size: 2/10',
      '--------',
      'Martial Weapon: +15 to Spirit',
      'Armour: 10% increased Rarity of Items found'
    ].join('\n')
    const parsedCore = parsePoe2Clipboard(soulCore) as ParsedCurrency
    expect(parsedCore.kind).toBe('currency')
    expect(parsedCore.name).toBe('Soul Core of Azcapa')
    expect(parsedCore.stackSize).toBe(2)
    expect(parsedCore.maxStackSize).toBe(10)

    const emotion = [
      'Item Class: Stackable Currency',
      'Rarity: Currency',
      'Distilled Despair',
      '--------',
      'Stack Size: 3/10',
      '--------',
      'Can be combined with other Distilled Emotions to Instil Amulets with Notable Passive Skills.'
    ].join('\n')
    const parsedEmotion = parsePoe2Clipboard(emotion) as ParsedCurrency
    expect(parsedEmotion.kind).toBe('currency')
    expect(parsedEmotion.name).toBe('Distilled Despair')
  })
})

describe('PoE 2 clipboard parser — additional real-world variations', () => {
  it('parses catalyst Quality (Life Modifiers) on rings without leaking into explicits', () => {
    const ring = [
      'Item Class: Rings',
      'Rarity: Rare',
      'Soul Coil',
      'Prismatic Ring',
      '--------',
      'Quality (Life Modifiers): +20% (augmented)',
      '--------',
      'Requirements:',
      'Level: 54',
      '--------',
      'Item Level: 79',
      '--------',
      '+10% to all Elemental Resistances (implicit)',
      '--------',
      '+118 to maximum Life',
      '+34% to Lightning Resistance'
    ].join('\n')

    const parsed = parsePoe2Clipboard(ring) as ParsedEquipment
    expect(parsed.kind).toBe('equipment')
    expect(parsed.quality).toBe(20)
    expect(parsed.slotCandidates).toEqual(['Ring', 'Ring2'])
    expect(parsed.resistances).toEqual({ fire: 10, cold: 10, lightning: 44 })
    expect(parsed.explicits).toEqual(['+118 to maximum Life', '+34% to Lightning Resistance'])
  })

  it('strips Ctrl+Alt+C Unique Modifier headers, multi-line reminder tooltips, and unquoted unique flavor text', () => {
    const ghostwrithe = [
      'Item Class: Body Armours',
      'Rarity: Unique',
      'Ghostwrithe',
      'Tattered Robe',
      '--------',
      'Energy Shield: 120',
      '--------',
      'Item Level: 40',
      '--------',
      '{ Unique Modifier — Defences, Energy Shield }',
      '+100 to maximum Energy Shield',
      '(Energy Shield protects your Life from Damage,',
      'recharging after not taking Damage for a short time)',
      '{ Unique Modifier — Life, Defences }',
      '50% of Maximum Life Converted to Energy Shield',
      '{ Unique Modifier — Chaos, Resistance }',
      '+29(25-35)% to Chaos Resistance',
      '--------',
      'The dead have no need for flesh,',
      'only the will to persist.'
    ].join('\n')

    const parsed = parsePoe2Clipboard(ghostwrithe) as ParsedEquipment
    expect(parsed.kind).toBe('equipment')
    expect(parsed.rarity).toBe('unique')
    expect(parsed.defences).toEqual({ energyShield: 120 })
    expect(parsed.explicits).toEqual([
      '+100 to maximum Energy Shield',
      '50% of Maximum Life Converted to Energy Shield',
      '+29% to Chaos Resistance'
    ])
    expect(parsed.resistances).toEqual({ chaos: 29 })
    expect(parsed.advancedAffixes).toBeUndefined()
  })

  it('handles colon-less Requires line on gems and untagged Grants Skill on sceptres', () => {
    const gem = [
      'Item Class: Active Skill Gems',
      'Rarity: Gem',
      'Lightning Conduit',
      '--------',
      'Spell, Lightning, AoE',
      'Level: 17',
      'Cost: 64 Mana',
      '--------',
      'Requires Level 62, 138 Int',
      '--------',
      'Calls down a bolt of lightning on Shocked enemies.'
    ].join('\n')

    const parsedGem = parsePoe2Clipboard(gem) as ParsedSkillGem
    expect(parsedGem.kind).toBe('skill_gem')
    expect(parsedGem.gemKind).toBe('active')
    expect(parsedGem.level).toBe(17)
    expect(parsedGem.requirements).toEqual({ level: 62, int: 138 })

    const sceptre = [
      'Item Class: Sceptres',
      'Rarity: Rare',
      'Bone Beacon',
      'Rattling Sceptre',
      '--------',
      'Spirit: 100',
      'Grants Skill: Level 16 Skeletal Warrior',
      '--------',
      'Item Level: 75',
      '--------',
      '+2 to Level of all Minion Skills'
    ].join('\n')

    const parsedSceptre = parsePoe2Clipboard(sceptre) as ParsedEquipment
    expect(parsedSceptre.spirit).toBe(100)
    expect(parsedSceptre.implicits).toEqual(['Grants Skill: Level 16 Skeletal Warrior'])
    expect(parsedSceptre.explicits).toEqual(['+2 to Level of all Minion Skills'])
  })

  it('preserves explicit mods on an instilled Unique Waystone with preceding enchant section and strips flavor text', () => {
    const uniqueWaystone = [
      'Item Class: Waystones',
      'Rarity: Unique',
      'The Fractured Lake',
      'Waystone (Tier 14)',
      '--------',
      'Waystone Tier: 14',
      'Waystone Drop Chance: +150% (augmented)',
      '--------',
      'Item Level: 81',
      '--------',
      'Players in Area are 30% Delirious (enchant)',
      '--------',
      'Area contains two Unique Bosses',
      'Monsters deal 35% of Damage as Extra Cold',
      '--------',
      'Beneath the mirror lies only silence.',
      '--------',
      'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.'
    ].join('\n')

    const parsed = parsePoe2Clipboard(uniqueWaystone) as ParsedWaystone
    expect(parsed.kind).toBe('waystone')
    expect(parsed.rarity).toBe('unique')
    expect(parsed.tier).toBe(14)
    expect(parsed.waystoneDropChance).toBe(150)
    expect(parsed.mods).toEqual([
      'Players in Area are 30% Delirious',
      'Area contains two Unique Bosses',
      'Monsters deal 35% of Damage as Extra Cold'
    ])
    expect(parsed.mods.some((m) => m.includes('silence'))).toBe(false)
  })

  it('preserves explicit mods on Unique equipment preceded by tagged fractured/desecrated sections while still stripping flavor text', () => {
    const uniqueBody = [
      'Item Class: Body Armours',
      'Rarity: Unique',
      'Abyssal Shroud',
      'Tattered Robe',
      '--------',
      'Energy Shield: 150',
      '--------',
      'Item Level: 78',
      '--------',
      '+25% to Chaos Resistance (desecrated)',
      '--------',
      '+110 to maximum Energy Shield',
      '50% of Maximum Life Converted to Energy Shield',
      '--------',
      'Woven from the quiet between heartbeats.'
    ].join('\n')

    const parsed = parsePoe2Clipboard(uniqueBody) as ParsedEquipment
    expect(parsed.kind).toBe('equipment')
    expect(parsed.rarity).toBe('unique')
    expect(parsed.desecrated).toEqual(['+25% to Chaos Resistance'])
    expect(parsed.explicits).toEqual([
      '+110 to maximum Energy Shield',
      '50% of Maximum Life Converted to Energy Shield'
    ])
    expect(parsed.explicits.some((m) => m.includes('heartbeats'))).toBe(false)
    expect(parsed.resistances).toEqual({ chaos: 25 })
  })

  it('parses properties even when Spirit/defences share a section with tagged Grants Skill, reminders, or unrecognized property lines', () => {
    const sceptreMixed = [
      'Item Class: Sceptres',
      'Rarity: Rare',
      'Rattle Crown',
      'Rattling Sceptre',
      '--------',
      'Spirit: 100',
      '(Spirit is reserved by Persistent Skills)',
      'Grants Skill: Level 12 Skeletal Warrior (implicit)',
      '--------',
      'Item Level: 76',
      '--------',
      '+3 to Level of all Minion Skills'
    ].join('\n')

    const parsedSceptre = parsePoe2Clipboard(sceptreMixed) as ParsedEquipment
    expect(parsedSceptre.spirit).toBe(100)
    expect(parsedSceptre.implicits).toEqual(['Grants Skill: Level 12 Skeletal Warrior'])
    expect(parsedSceptre.explicits).toEqual(['+3 to Level of all Minion Skills'])

    const shieldWithUnknownProp = [
      'Item Class: Shields',
      'Rarity: Rare',
      'Aegis Bastion',
      'Expert Stone Tower Shield',
      '--------',
      'Quality: +20% (augmented)',
      'Block chance: 26% (augmented)',
      'Armour: 420 (augmented)',
      'Unrecognized Future Stat: 99',
      '--------',
      'Item Level: 80',
      '--------',
      '+95 to maximum Life'
    ].join('\n')

    const parsedShield = parsePoe2Clipboard(shieldWithUnknownProp) as ParsedEquipment
    expect(parsedShield.quality).toBe(20)
    expect(parsedShield.defences).toEqual({ block: 26, armour: 420 })
    expect(parsedShield.explicits).toContain('+95 to maximum Life')
    expect(parsedShield.explicits.some((l) => /^Quality:|^Block chance:|^Armour:/i.test(l))).toBe(false)
  })

  it('does not misroute Ctrl+Alt+C Prefix/Suffix modifiers whose name or tags contain Rune/Enchant/Implicit words', () => {
    const ring = [
      'Item Class: Rings',
      'Rarity: Rare',
      'Runic Loop',
      'Amethyst Ring',
      '--------',
      'Item Level: 82',
      '--------',
      '{ Prefix Modifier "Enchanted" (Tier: 1) — Mana }',
      '+85(80-89) to maximum Mana',
      '{ Suffix Modifier "of the Rune" (Tier: 2) — Chaos }',
      '+23(20-25)% to Chaos Resistance'
    ].join('\n')

    const parsed = parsePoe2Clipboard(ring) as ParsedEquipment
    expect(parsed.kind).toBe('equipment')
    expect(parsed.runes).toEqual([])
    expect(parsed.enchants).toEqual([])
    expect(parsed.explicits).toEqual(['+85 to maximum Mana', '+23% to Chaos Resistance'])
    expect(parsed.resistances).toEqual({ chaos: 23 })
    expect(parsed.advancedAffixes).toEqual({
      prefixes: [{ name: 'Enchanted', tier: 1, text: '+85 to maximum Mana' }],
      suffixes: [{ name: 'of the Rune', tier: 2, text: '+23% to Chaos Resistance' }],
      maxPrefixes: 3,
      maxSuffixes: 3,
      openPrefixes: 2,
      openSuffixes: 2
    })
  })
})

