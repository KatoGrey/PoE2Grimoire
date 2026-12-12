import { deflateSync } from 'node:zlib'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  decodePob2Code,
  isAllowedPob2FilePath,
  listLocalPob2Builds,
  parsePob2Xml
} from '../src/main/build/pob2-import'
import { buildPassiveTreeView } from '../src/main/build/passive-tree'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { createGameDataLookup } from '../src/main/gamedata/lookup'

function encodePob2(xml: string): string {
  return deflateSync(Buffer.from(xml, 'utf8'))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function encodeTreeUrlV6(nodeIds: number[]): string {
  const buf = Buffer.alloc(7 + nodeIds.length * 2)
  buf.writeUInt32BE(6, 0) // version 6
  buf[4] = 0 // classId
  buf[5] = 1 // ascendancyId
  buf[6] = nodeIds.length
  nodeIds.forEach((id, idx) => buf.writeUInt16BE(id, 7 + idx * 2))
  const encoded = buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `https://www.pathofexile.com/passive-skill-tree/${encoded}`
}

const sampleLookup = createGameDataLookup({
  data: {
    items: {
      'Metadata/Items/Gems/SkillGemSpark': {
        id: 'Metadata/Items/Gems/SkillGemSpark',
        name: 'Spark',
        item_class: 'Skill Gem',
        attribute: 'int'
      },
      'Metadata/Items/Gems/SupportGemArcaneTempo': {
        id: 'Metadata/Items/Gems/SupportGemArcaneTempo',
        name: 'Arcane Tempo',
        item_class: 'Support Gem',
        attribute: 'int',
        is_support: true
      },
      'Metadata/Items/Gems/SupportGemPierce': {
        id: 'Metadata/Items/Gems/SupportGemPierce',
        name: 'Pierce',
        item_class: 'Support Gem',
        attribute: 'dex',
        is_support: true
      },
      'Metadata/Items/Gems/SkillGemArchmage': {
        id: 'Metadata/Items/Gems/SkillGemArchmage',
        name: 'Archmage',
        item_class: 'Spirit Gem',
        attribute: 'int',
        spirit_cost: 100
      }
    }
  },
  tree: {
    passive_skills: {
      '101': { id: 101, name: 'Pure Power', isNotable: true, stats: ['15% increased Lightning Damage'] },
      '102': { id: 102, name: 'Attribute', variant_type: 'GenericAttribute', stats: ['+5 to any Attribute'] },
      '103': { id: 103, name: 'Eldritch Battery', isKeystone: true, stats: ['Converts all Energy Shield to Mana'] },
      '104': { id: 104, name: 'Jewel Socket', isJewelSocket: true, stats: [] },
      '201': { id: 201, name: 'Lightning Mastery Node', stats: ['10% increased Lightning Damage'] },
      '202': { id: 202, name: 'Cold Swap Node', stats: ['10% increased Cold Damage'] }
    },
    passive_tree: {
      nodes: {
        '101': { id: 101, x: 0, y: 0, out: ['102'] },
        '102': { id: 102, x: 100, y: 0, out: ['103', '104'] },
        '103': { id: 103, x: 200, y: 0, out: [] },
        '104': { id: 104, x: 100, y: 100, out: [] },
        '201': { id: 201, x: 150, y: -50, out: [] },
        '202': { id: 202, x: 150, y: 50, out: [] }
      }
    }
  }
})

const SAMPLE_POB2_XML = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
  <Build level="92" className="Sorceress" ascendClassName="Stormweaver" mainSocketGroup="1" />
  <Notes>Use Spark for clear &amp; Orb of Storms on bosses.</Notes>
  <Tree activeSpec="2">
    <Spec title="Campaign Leveling" nodes="101,102">
      <Overrides>
        <Override nodeId="102" dn="Intelligence" />
      </Overrides>
    </Spec>
    <Spec title="Endgame Archmage" nodes="101,102,103,104" weapon1Nodes="201" weapon2Nodes="202">
      <Overrides>
        <Override nodeId="102" dn="Intelligence" />
      </Overrides>
      <Sockets>
        <Socket nodeId="104" itemId="20" />
      </Sockets>
    </Spec>
  </Tree>
  <Skills activeSkillSet="1">
    <SkillSet id="1" title="Endgame">
      <Skill label="Main Spark" enabled="true" slot="Weapon 1">
        <Gem nameSpec="Spark" skillId="SparkPlayer" gemId="Metadata/Items/Gems/SkillGemSpark" level="20" quality="20" enabled="true" />
        <Gem nameSpec="Arcane Tempo" skillId="SupportArcaneTempo" level="1" quality="0" enabled="true" />
        <Gem nameSpec="Pierce" skillId="SupportPierce" level="1" quality="0" enabled="true" />
        <Gem nameSpec="Disabled Support" skillId="SupportDisabled" level="1" quality="0" enabled="false" />
      </Skill>
      <Skill label="Boss Swap" enabled="true" slot="Weapon 1 Swap">
        <Gem nameSpec="Archmage" skillId="ArchmagePlayer" level="19" quality="10" enabled="true" />
      </Skill>
    </SkillSet>
  </Skills>
  <Items activeItemSet="1">
    <Item id="1">
Rarity: RARE
Tempest Spire
Attuned Wand
Item Level: 82
Quality: 20
Sockets: S S
Implicits: 1
Grants Skill: Level 18 Mana Drain
+4 to Level of all Lightning Spell Skills
85% increased Spell Damage
{crafted}+35% to Fire Resistance
{rune}Storm Rune
    </Item>
    <Item id="2">
Rarity: UNIQUE
Everlasting Gaze
Azure Amulet
Item Level: 75
Implicits: 2
{enchant}Allocates Pure Power
25% increased Mana Regeneration Rate
+50 to maximum Mana
Gain 24% of Maximum Mana as Extra Maximum Energy Shield
Corrupted
    </Item>
    <Item id="3">
Item Class: Shields
Rarity: RARE
Aegis Wall
Omen Crest Shield
--------
Quality: +20% (augmented)
Block chance: 26%
--------
Item Level: 81
--------
Sockets: S
--------
+22% to Cold Resistance (implicit)
--------
+110 to maximum Energy Shield
+42% to Lightning Resistance
    </Item>
    <Item id="4">Rarity: RARE\nSwap Wand\nSiphoning Wand\nImplicits: 0\n+2 to Level of all Spell Skills</Item>
    <Item id="5">Rarity: RARE\nSwap Focus\nCrystal Focus\nImplicits: 0\n+50 to maximum Energy Shield</Item>
    <Item id="6">Rarity: RARE\nMind Crown\nKamasan Tiara\nImplicits: 0\n+90 to maximum Energy Shield</Item>
    <Item id="7">Rarity: RARE\nStorm Shroud\nExpert Hexer's Robe\nImplicits: 0\n+240 to maximum Energy Shield</Item>
    <Item id="8">Rarity: RARE\nSpark Grip\nExpert Sombre Gloves\nImplicits: 0\n+30 to Intelligence</Item>
    <Item id="9">Rarity: RARE\nWind Stride\nExpert Silk Slippers\nImplicits: 0\n30% increased Movement Speed</Item>
    <Item id="10">Rarity: RARE\nStorm Band\nBreach Ring\nImplicits: 0\n+40% to Lightning Resistance</Item>
    <Item id="11">Rarity: UNIQUE\nDream Fragments\nSapphire Ring\nImplicits: 1\n+25% to Cold Resistance\n20% increased maximum Mana</Item>
    <Item id="12">Rarity: UNIQUE\nIngenuity\nUtility Belt\nImplicits: 0\n72% increased bonuses gained from Equipped Rings</Item>
    <Item id="13">Rarity: MAGIC\nPanicked Ultimate Life Flask\nImplicits: 0\nInstant Recovery when on Low Life</Item>
    <Item id="14">Rarity: MAGIC\nSaturated Ultimate Mana Flask\nImplicits: 0\n25% increased Charges</Item>
    <Item id="15">Rarity: MAGIC\nThawing Charm\nImplicits: 0\nUsed when you become Frozen</Item>
    <Item id="16">Rarity: MAGIC\nStone Charm\nImplicits: 0\nUsed when you are Stunned</Item>
    <Item id="17">Rarity: MAGIC\nGrounding Charm\nImplicits: 0\nUsed when you become Shocked</Item>
    <Item id="20">Rarity: UNIQUE\nAgainst the Darkness\nTime-Lost Diamond\nImplicits: 0\nSmall Passive Skills in Radius also grant +12 to Intelligence</Item>
    <ItemSet id="1" title="Endgame">
      <Slot name="Weapon 1" itemId="1" />
      <Slot name="Weapon 2" itemId="3" />
      <Slot name="Weapon 1 Swap" itemId="4" />
      <Slot name="Weapon 2 Swap" itemId="5" />
      <Slot name="Helmet" itemId="6" />
      <Slot name="Body Armour" itemId="7" />
      <Slot name="Gloves" itemId="8" />
      <Slot name="Boots" itemId="9" />
      <Slot name="Amulet" itemId="2" />
      <Slot name="Ring 1" itemId="10" />
      <Slot name="Ring 2" itemId="11" />
      <Slot name="Belt" itemId="12" />
      <Slot name="Flask 1" itemId="13" />
      <Slot name="Flask 2" itemId="14" />
      <Slot name="Charm 1" itemId="15" />
      <Slot name="Charm 2" itemId="16" />
      <Slot name="Charm 3" itemId="17" />
    </ItemSet>
  </Items>
</PathOfBuilding2>`

let tempDirs: string[] = []
afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true, maxRetries: 2 })
  }
})

describe('decodePob2Code', () => {
  it('decodes zlib-compressed base64url PoB2 share codes with whitespace cleanly', () => {
    const code = encodePob2(SAMPLE_POB2_XML)
    const wrapped = `  ${code.slice(0, 40)}\r\n  ${code.slice(40)}  `
    const decoded = decodePob2Code(wrapped)
    expect(decoded).toContain('<PathOfBuilding2>')
    expect(decoded).toContain('ascendClassName="Stormweaver"')
  })

  it('accepts raw <PathOfBuilding> and <PathOfBuilding2> XML directly', () => {
    const raw1 = '  <PathOfBuilding><Build className="Witch" level="50" /></PathOfBuilding>  '
    expect(decodePob2Code(raw1)).toBe('<PathOfBuilding><Build className="Witch" level="50" /></PathOfBuilding>')
    expect(decodePob2Code(SAMPLE_POB2_XML)).toContain('<PathOfBuilding2>')
  })

  it('rejects zip bombs exceeding the decompressed byte cap', () => {
    // Highly compressible 3 MiB XML payload (> 2 MiB cap) compresses to a few KB
    const bombXml = `<PathOfBuilding2><Notes>${'A'.repeat(3 * 1024 * 1024)}</Notes></PathOfBuilding2>`
    const bombCode = encodePob2(bombXml)
    expect(bombCode.length).toBeLessThan(20_000)
    expect(() => decodePob2Code(bombCode)).toThrow(/size|limit|large|2 MiB/i)
  })

  it('rejects oversized raw XML, invalid base64, and non-PoB payloads', () => {
    expect(() => decodePob2Code('')).toThrow(/empty|paste/i)
    expect(() => decodePob2Code('not!valid@base64###')).toThrow(/invalid/i)
    expect(() => decodePob2Code(encodePob2('<OtherXml><Foo /></OtherXml>'))).toThrow(/Path of Building/i)
    expect(() => decodePob2Code('<NotPob></NotPob>')).toThrow(/Path of Building/i)
    const hugeRaw = `<PathOfBuilding2><Notes>${'B'.repeat(2.5 * 1024 * 1024)}</Notes></PathOfBuilding2>`
    expect(() => decodePob2Code(hugeRaw)).toThrow(/size|limit|large|2 MiB/i)
  })
})

describe('parsePob2Xml', () => {
  it('keeps explicit gem IDs when the game dictionary has duplicate names and renamed supports', () => {
    // Reduced from data.min.json. Spark also appears as an item-granted trigger.
    const lookup = createGameDataLookup({ data: { items: {
      'Metadata/Items/Gems/SkillGemSpark': { name: 'Spark', skill_gem: { crafting_level: 1 } },
      'Metadata/Items/Gem/SkillGemUniqueEarthboundTriggeredSpark': { name: 'Spark', item_class: 'Active Skill Gem' },
      'Metadata/Items/Gems/SupportGemArcaneTempoTwo': { name: 'Rapid Casting II', skill_gem: { crafting_level: 4 } },
      'Metadata/Items/Gems/SupportGemPierceThree': { name: 'Pierce III', skill_gem: { crafting_level: 5 } }
    } } })
    const xml = `<PathOfBuilding2><Skills><Skill>
      <Gem nameSpec="Spark" gemId="Metadata/Items/Gems/SkillGemSpark" skillId="SparkPlayer" corrupted="true" />
      <Gem nameSpec="Arcane Tempo" gemId="Metadata/Items/Gems/SupportGemArcaneTempoTwo" level="1" />
      <Gem gemId="Metadata/Items/Gems/SupportGemPierceThree" />
    </Skill></Skills></PathOfBuilding2>`
    const { doc } = parsePob2Xml(encodePob2(xml), { lookup })
    const group = buildPoe2Sheet(doc, 0, lookup).skillSteps[0].groups[0]
    expect(group.active).toMatchObject({ id: 'Metadata/Items/Gems/SkillGemSpark', uncutTier: 1, corrupted: true })
    expect(group.supports).toMatchObject([
      { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo', name: 'Rapid Casting II', uncutTier: 4 },
      { id: 'Metadata/Items/Gems/SupportGemPierceThree', name: 'Pierce III', uncutTier: 5 }
    ])
  })

  it('resolves tiered supports without gemId from the skill ID, tiered name, or first tier', () => {
    const lookup = createGameDataLookup({ data: { items: {
      'Metadata/Items/Gems/SupportGemPierce': { name: 'Pierce I' },
      'Metadata/Items/Gems/SupportGemPierceTwo': { name: 'Pierce II' },
      'Metadata/Items/Gems/SupportGemChain': { name: 'Chain I' },
      'Metadata/Items/Gems/SupportGemMartialTempoTwo': { name: 'Rapid Attacks II' }
    } } })
    const xml = `<PathOfBuilding2><Skills><Skill>
      <Gem nameSpec="Lightning Arrow" />
      <Gem nameSpec="Pierce" skillId="SupportPiercePlayerTwo" level="1" />
      <Gem nameSpec="Rapid Attacks II Support" />
      <Gem nameSpec="Chain" />
    </Skill></Skills></PathOfBuilding2>`
    const { doc, stats } = parsePob2Xml(xml, { lookup })
    expect(stats.skills).toBe(1)
    const [group] = buildPoe2Sheet(doc, 0, lookup).skillSteps[0].groups
    expect(group.supports.map((s) => s.name)).toEqual(['Pierce II', 'Rapid Attacks II', 'Chain I'])
  })

  it('uses the support effect to disambiguate shared names and renamed tier families', () => {
    const lookup = createGameDataLookup({
      data: {
        items: {
          'Metadata/Items/Gems/SupportGemUnleash': { name: 'Unleash' },
          'Metadata/Items/Gem/SkillGemAscendancyUnleash': { name: 'Unleash', item_class: 'Active Skill Gem' },
          'Metadata/Items/Gems/SupportGemArcaneTempo': { name: 'Rapid Casting I' },
          'Metadata/Items/Gems/SupportGemArcaneTempoTwo': { name: 'Rapid Casting II' }
        }
      }
    })
    const xml = `<PathOfBuilding2><Skills><Skill>
      <Gem nameSpec="Arc" />
      <Gem nameSpec="Unleash" skillId="SupportUnleashPlayer" />
      <Gem nameSpec="Rapid Casting" skillId="SupportRapidCastingPlayerTwo" />
    </Skill></Skills></PathOfBuilding2>`
    const { doc } = parsePob2Xml(xml, { lookup })
    const [group] = buildPoe2Sheet(doc, 0, lookup).skillSteps[0].groups
    expect(group.supports.map((s) => s.id)).toEqual([
      'Metadata/Items/Gems/SupportGemUnleash',
      'Metadata/Items/Gems/SupportGemArcaneTempoTwo'
    ])
  })

  it('reads PoB2 WeaponSet and grouped AttributeOverride elements in each spec', () => {
    const xml = `<PathOfBuilding2><Build className="Sorceress" ascendClassName="Stormweaver" />
      <Tree activeSpec="2">
        <Spec nodes="101" ascendancyInternalId="Sorceress2" />
        <Spec nodes="101,102,103,104,201,202" ascendancyInternalId="Sorceress1">
          <WeaponSet1 nodes="201" /><WeaponSet2 nodes="202" />
          <Overrides><AttributeOverride strNodes="101" dexNodes="102,103" intNodes="104" /></Overrides>
        </Spec>
      </Tree></PathOfBuilding2>`
    const { doc, stats } = parsePob2Xml(xml, { lookup: sampleLookup })
    const profiles = doc.profile!.data.profiles
    const spec = profiles[1].passives!.variants![0]
    expect(stats.passives).toBe(6)
    expect(spec.history).toEqual([101, 102, 103, 104, { id: 201, set: 1 }, { id: 202, set: 2 }])
    expect(spec.attributes).toEqual({ 101: 'str', 102: 'dex', 103: 'dex', 104: 'int' })
    expect(profiles[0].ascendancy).toBe('Chronomancer')
    expect(profiles[1].ascendancy).toBe('Stormweaver')
  })

  it('selects the saved skill set by ID and skips removed and disabled skills in its count', () => {
    const xml = `<PathOfBuilding2><Build className="Sorceress" mainSocketGroup="2" />
      <Skills activeSkillSet="12">
        <SkillSet id="4" title="Other"><Skill><Gem nameSpec="Spark" /></Skill></SkillSet>
        <SkillSet id="12" title="Boss">
          <Skill><Gem nameSpec="Arc" enabled="false" /></Skill>
          <Skill slot="Weapon 1" set1="false" set2="true"><Gem nameSpec="Frostbolt" /></Skill>
          <Skill set1="true" set2="false"><Gem nameSpec="Frost Wall" /></Skill>
          <Skill removed="true"><Gem nameSpec="Removed skill" /></Skill>
        </SkillSet>
      </Skills></PathOfBuilding2>`
    const { doc, stats } = parsePob2Xml(xml)
    expect(doc.title).toContain('Frostbolt')
    expect(stats.skills).toBe(2)
    const steps = buildPoe2Sheet(doc, 0, sampleLookup, 74).skillSteps
    expect(steps.map((s) => s.name)).toEqual(['Boss', 'Other'])
    expect(steps[0].groups.map((g) => [g.active.name, g.enabled, g.weaponSet])).toEqual([
      ['Arc', false, 'both'], ['Frostbolt', true, 2], ['Frost Wall', true, 1]
    ])
  })

  it.each([
    '<PathOfBuilding2><Build level="50"/>',
    '<PathOfBuilding2><Tree><Spec nodes="1"/></PathOfBuilding2>',
    '<PathOfBuilding2><Build/></PathOfBuilding2><PathOfBuilding2/>',
    '<PathOfBuilding2><Build level=50/></PathOfBuilding2>',
    '<PathOfBuilding2/>'
  ])('rejects malformed or empty imports before creating a library entry (%s)', (xml) => {
    expect(() => parsePob2Xml(xml)).toThrow(/XML|build/i)
  })

  it('maps Build metadata, multi-Spec variants, weapon sets, jewels, skills, and all 17 PoB2 gear slots', () => {
    const result = parsePob2Xml(SAMPLE_POB2_XML, {
      titleFallback: 'Spark Archmage PoB2',
      lookup: sampleLookup,
      now: 1_750_000_000_000
    })

    expect(result.doc.key).toMatch(/^pob2:[a-z0-9_-]+$/i)
    expect(result.doc.source).toBe('import')
    expect(result.doc.tags).toContain('PoB2')
    expect(result.doc.className).toBe('Sorceress')
    expect(result.doc.ascendancy).toBe('Stormweaver')
    expect(result.doc.title).toBe('Spark Archmage PoB2')
    expect(result.doc.capturedAt).toBe(1_750_000_000_000)
    expect(result.doc.defaultVariant).toBe(1) // activeSpec="2" -> 0-based index 1

    expect(result.stats.passives).toBe(6) // 4 main + 1 weapon1 + 1 weapon2 in Endgame spec
    expect(result.stats.skills).toBe(2) // Main Spark + Boss Swap
    expect(result.stats.items).toBe(17) // all 17 paperdoll slots

    const profiles = result.doc.profile!.data.profiles
    expect(profiles).toHaveLength(2)
    expect(profiles[0].name).toBe('Campaign Leveling')
    expect(profiles[1].name).toBe('Endgame Archmage')
    expect(profiles[1].notes?.summary).toBe('Use Spark for clear & Orb of Storms on bosses.')

    // Verify full compatibility with buildPoe2Sheet
    const sheet = buildPoe2Sheet(result.doc, 1, sampleLookup, 92)
    expect(sheet.className).toBe('Sorceress')
    expect(sheet.ascendancy).toBe('Stormweaver')
    expect(sheet.level).toBe(92)
    expect(sheet.skillSteps).toHaveLength(1)
    expect(sheet.skillSteps[0].groups).toHaveLength(2)

    const sparkGroup = sheet.skillSteps[0].groups[0]
    expect(sparkGroup.active.id).toBe('Metadata/Items/Gems/SkillGemSpark')
    expect(sparkGroup.active.name).toBe('Spark')
    expect(sparkGroup.active.level).toBe(20)
    expect(sparkGroup.active.quality).toBe(20)
    expect(sparkGroup.weaponSet).toBe(1)
    expect(sparkGroup.supports.map((s) => s.id)).toEqual([
      'Metadata/Items/Gems/SupportGemArcaneTempo',
      'Metadata/Items/Gems/SupportGemPierce'
    ])

    const swapGroup = sheet.skillSteps[0].groups[1]
    expect(swapGroup.active.name).toBe('Archmage')
    expect(swapGroup.weaponSet).toBe(2)

    // Verify all 17 slots mapped cleanly
    const bySlot = new Map(sheet.gear.map((g) => [g.slot, g]))
    expect(bySlot.get('Weapon')?.name).toBe('Tempest Spire')
    expect(bySlot.get('Weapon')?.baseType).toBe('Attuned Wand')
    expect(bySlot.get('Weapon')?.sockets).toBe(2)
    expect(bySlot.get('Weapon')?.implicits).toEqual(['Grants Skill: Level 18 Mana Drain'])
    expect(bySlot.get('Weapon')?.explicits).toContain('+4 to Level of all Lightning Spell Skills')
    expect(bySlot.get('Weapon')?.explicits).toContain('+35% to Fire Resistance')
    expect(bySlot.get('Weapon')?.runes.map((r) => r.name)).toContain('Storm Rune')

    // Clipboard-formatted item in Offhand (Weapon 2)
    expect(bySlot.get('Offhand')?.name).toBe('Aegis Wall')
    expect(bySlot.get('Offhand')?.implicits).toEqual(['+22% to Cold Resistance'])
    expect(bySlot.get('Offhand')?.explicits).toContain('+110 to maximum Energy Shield')

    // Unique Amulet with enchant + anoint + corrupted
    expect(bySlot.get('Amulet')?.rarity).toBe('unique')
    expect(bySlot.get('Amulet')?.name).toBe('Everlasting Gaze')
    expect(bySlot.get('Amulet')?.corrupted).toBe(true)
    expect(bySlot.get('Amulet')?.anoint?.passiveName).toBe('Pure Power')

    // Swap slots, armour, rings, belt, flasks, charms
    expect(bySlot.get('Weapon2')?.name).toBe('Swap Wand')
    expect(bySlot.get('Offhand2')?.name).toBe('Swap Focus')
    expect(bySlot.get('Helm')?.name).toBe('Mind Crown')
    expect(bySlot.get('BodyArmour')?.name).toBe('Storm Shroud')
    expect(bySlot.get('Gloves')?.name).toBe('Spark Grip')
    expect(bySlot.get('Boots')?.name).toBe('Wind Stride')
    expect(bySlot.get('Ring')?.name).toBe('Storm Band')
    expect(bySlot.get('Ring2')?.name).toBe('Dream Fragments')
    expect(bySlot.get('Belt')?.name).toBe('Ingenuity')
    expect(bySlot.get('Flask1')?.name).toBe('Panicked Ultimate Life Flask')
    expect(bySlot.get('Flask2')?.name).toBe('Saturated Ultimate Mana Flask')
    expect(bySlot.get('Charm1')?.name).toBe('Thawing Charm')
    expect(bySlot.get('Charm2')?.name).toBe('Stone Charm')
    expect(bySlot.get('Charm3')?.name).toBe('Grounding Charm')

    // Verify passive tree view renders weapon sets, attribute choice, and socketed jewel
    const treeData = {
      passive_skills: {
        '101': { id: 101, name: 'Pure Power', isNotable: true, stats: ['15% increased Lightning Damage'] },
        '102': { id: 102, name: 'Attribute', variant_type: 'GenericAttribute', stats: ['+5 to any Attribute'] },
        '103': { id: 103, name: 'Eldritch Battery', isKeystone: true, stats: ['Converts all Energy Shield to Mana'] },
        '104': { id: 104, name: 'Jewel Socket', isJewelSocket: true, stats: [] },
        '201': { id: 201, name: 'Lightning Mastery Node', stats: ['10% increased Lightning Damage'] },
        '202': { id: 202, name: 'Cold Swap Node', stats: ['10% increased Cold Damage'] }
      },
      passive_tree: {
        nodes: {
          '101': { id: 101, x: 0, y: 0, out: ['102'] },
          '102': { id: 102, x: 100, y: 0, out: ['103', '104'] },
          '103': { id: 103, x: 200, y: 0, out: [] },
          '104': { id: 104, x: 100, y: 100, out: [] },
          '201': { id: 201, x: 150, y: -50, out: [] },
          '202': { id: 202, x: 150, y: 50, out: [] }
        }
      }
    }
    const view = buildPassiveTreeView(result.doc, 1, treeData, undefined, 92, sampleLookup)
    expect(view.allocatedIds).toEqual([101, 102, 103, 104, 201, 202])
    expect(view.weaponSet1Ids).toEqual([201])
    expect(view.weaponSet2Ids).toEqual([202])
    expect(view.nodes.find((n) => n.id === 102)?.attributeChoice).toBe('int')
    expect(view.nodes.find((n) => n.id === 104)?.jewelItem).toBe('Against the Darkness')
  })

  it('falls back to decoding <URL> when <Spec nodes> is empty', () => {
    const url = encodeTreeUrlV6([101, 102, 103])
    const xml = `<PathOfBuilding>
      <Build className="Witch" ascendClassName="Blood Mage" level="70" />
      <Tree activeSpec="1">
        <Spec title="URL Fallback" nodes="">
          <URL>${url}</URL>
        </Spec>
      </Tree>
    </PathOfBuilding>`

    const { doc, stats } = parsePob2Xml(xml)
    expect(stats.passives).toBe(3)
    const variant = doc.profile!.data.profiles[0]
    expect(variant.passives?.variants?.[0].history).toEqual([101, 102, 103])
  })

  it('handles direct <Skill> and <Slot> elements without SkillSet/ItemSet wrappers', () => {
    const xml = `<PathOfBuilding2>
      <Build className="Ranger" ascendClassName="Deadeye" level="85" />
      <Skills>
        <Skill enabled="true">
          <Gem nameSpec="Lightning Arrow" skillId="LightningArrow" level="18" quality="0" enabled="true" />
          <Gem nameSpec="Martial Tempo" skillId="SupportMartialTempo" level="1" quality="0" enabled="true" />
        </Skill>
      </Skills>
      <Items>
        <Item id="1">Rarity: UNIQUE\nWidowhail\nCrude Bow\nImplicits: 0\n250% increased bonuses gained from Equipped Quiver</Item>
        <Slot name="Weapon 1" itemId="1" />
      </Items>
    </PathOfBuilding2>`

    const { doc, stats } = parsePob2Xml(xml)
    expect(stats.skills).toBe(1)
    expect(stats.items).toBe(1)
    expect(doc.title).toContain('Lightning Arrow')
    expect(doc.title).toContain('Deadeye')
    const sheet = buildPoe2Sheet(doc, 0, createGameDataLookup({}), 85)
    expect(sheet.skillSteps[0].groups[0].active.name).toBe('Lightning Arrow')
    expect(sheet.skillSteps[0].groups[0].supports[0].name).toBe('Martial Tempo')
    expect(sheet.gear.find((g) => g.slot === 'Weapon')?.name).toBe('Widowhail')
  })
})

describe('listLocalPob2Builds & path validation', () => {
  it('discovers .xml files at root and 1 subfolder depth, ignores deeper folders and blocks traversal', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'grimoire-pob2-'))
    tempDirs.push(dir)
    const sub = join(dir, 'Endgame')
    const deep = join(sub, 'TooDeep')
    await mkdir(deep, { recursive: true })

    const rootBuild = join(dir, 'Spark.xml')
    const subBuild = join(sub, 'BossKiller.xml')
    const deepBuild = join(deep, 'Ignored.xml')
    const nonXml = join(dir, 'readme.txt')

    await writeFile(rootBuild, SAMPLE_POB2_XML, 'utf8')
    await writeFile(subBuild, SAMPLE_POB2_XML, 'utf8')
    await writeFile(deepBuild, SAMPLE_POB2_XML, 'utf8')
    await writeFile(nonXml, 'hello', 'utf8')

    const found = listLocalPob2Builds([dir])
    expect(found.map((b) => b.name).sort()).toEqual(['Endgame / BossKiller', 'Spark'])
    expect(found.every((b) => b.modifiedAt > 0)).toBe(true)

    expect(isAllowedPob2FilePath(rootBuild, [dir])).toBe(true)
    expect(isAllowedPob2FilePath(subBuild, [dir])).toBe(true)
    expect(isAllowedPob2FilePath(join(dir, '..', 'evil.xml'), [dir])).toBe(false)
    expect(isAllowedPob2FilePath(nonXml, [dir])).toBe(false)
  })
})
