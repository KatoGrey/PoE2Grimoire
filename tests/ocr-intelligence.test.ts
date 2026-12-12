import { describe, expect, it } from 'vitest'
import {
  buildOcrUncutGemHint,
  buildPassiveRouteProgress,
  collectTooltipBodyLines,
  evaluateOcrGearMods,
  matchOcrPassiveNode,
  parseOcrUncutGem,
  parseOcrWaystone
} from '../src/main/live/ocr-intelligence'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { normalizeSettings, patchSettings } from '../src/main/settings'
import { DEFAULT_SETTINGS } from '@shared/types'
import type {
  Ee2MapStat,
  PassiveTreeViewModel,
  Poe2BuildSheet,
  Poe2GearItem
} from '@shared/poe2-types'
import type { TextLine } from '../src/main/live/hover'

function line(text: string, x: number, y: number, width = 220, height = 18): TextLine {
  return { text, x, y, width, height }
}

const lookup = createGameDataLookup({})

function makeSheet(): Poe2BuildSheet {
  return {
    key: 'guide:stormweaver-arc',
    title: 'Stormweaver Arc',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 85,
    variantIndex: 0,
    variantName: 'Endgame',
    variants: [{ index: 0, name: 'Endgame' }],
    lootfilterLinks: [],
    skillSteps: [
      {
        index: 0,
        name: 'Act 2',
        minLevel: 16,
        totalSpirit: 30,
        groups: [
          {
            id: '0:0:arc',
            weaponSet: 'both',
            active: {
              id: 'SkillGemArc',
              name: 'Arc',
              kind: 'active',
              attribute: 'int',
              uncutTier: 5,
              icon: 'https://assets-ng.maxroll.gg/poe2/icons/arc.webp#tile=0',
              tags: ['Spell', 'Lightning']
            },
            supports: [
              {
                id: 'SupportGemArcaneTempoTwo',
                name: 'Arcane Tempo II',
                kind: 'support',
                attribute: 'int',
                tier: 2,
                icon: 'https://assets-ng.maxroll.gg/poe2/icons/arcanetempo.webp#tile=1'
              },
              {
                id: 'SupportGemUnleash',
                name: 'Unleash',
                kind: 'support',
                attribute: 'int',
                tier: 1,
                icon: 'https://assets-ng.maxroll.gg/poe2/icons/unleash.webp#tile=2'
              },
              {
                id: 'SupportGemLightningInfusion',
                name: 'Lightning Infusion',
                kind: 'support',
                attribute: 'int',
                tier: 1,
                icon: 'https://assets-ng.maxroll.gg/poe2/icons/infusion.webp#tile=3'
              },
              {
                id: 'SupportGemControlledDestruction',
                name: 'Controlled Destruction',
                kind: 'support',
                attribute: 'int',
                tier: 2,
                icon: 'https://assets-ng.maxroll.gg/poe2/icons/controlled.webp#tile=4'
              },
              {
                id: 'SupportGemConsideredCasting',
                name: 'Considered Casting',
                kind: 'support',
                attribute: 'int',
                tier: 2,
                icon: 'https://assets-ng.maxroll.gg/poe2/icons/considered.webp#tile=5'
              }
            ]
          },
          {
            id: '0:1:archmage',
            weaponSet: 'both',
            active: {
              id: 'SpiritGemArchmage',
              name: 'Archmage',
              kind: 'spirit',
              attribute: 'int',
              spiritCost: 100,
              uncutTier: 8,
              icon: 'https://assets-ng.maxroll.gg/poe2/icons/archmage.webp#tile=0',
              tags: ['Spell', 'Lightning', 'Spirit']
            },
            supports: []
          }
        ]
      }
    ],
    duplicateSupports: {},
    rotations: [],
    gear: [],
    jewels: [],
    spiritBudget: { total: 100, reserved: 100 },
    passivesSummary: {
      totalPoints: 80,
      ascendancyPoints: 8,
      weaponSet1Points: 0,
      weaponSet2Points: 0,
      keystones: ['Mind Over Matter'],
      notables: ['Wild Storm', 'Pure Power'],
      attributePicks: { str: 0, dex: 0, int: 12 }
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

describe('parseOcrUncutGem & buildOcrUncutGemHint', () => {
  const sheet = makeSheet()

  it('detects Uncut Support Gem with Tier line and builds a Cut this next hint with top 4 links', () => {
    const lines = [
      line('Uncut Support Gem', 500, 300, 180, 20),
      line('Item Level: 48', 520, 330, 140, 16),
      line('Tier: 2', 540, 354, 100, 16),
      line('Right click to engrave a Support Gem', 470, 390, 240, 16)
    ]
    const match = parseOcrUncutGem(lines, { x: 580, y: 420 })
    expect(match).not.toBeNull()
    expect(match!.entry).toMatchObject({
      kind: 'uncut_gem',
      uncutKind: 'support',
      level: 2
    })

    const hint = buildOcrUncutGemHint(match!, sheet, {
      characterLevel: 25,
      lookup
    })
    expect(hint.name).toBe('Uncut Support Gem (Tier 2)')
    expect(hint.caption).toBe('Cut this next · Act 2')
    expect(hint.tone).toBe('good')
    expect(hint.links).toHaveLength(4)
    expect(hint.links?.[0]).toMatchObject({
      name: 'Arcane Tempo II',
      icon: 'https://assets-ng.maxroll.gg/poe2/icons/arcanetempo.webp#tile=1',
      socket: 1
    })
    expect(hint.detail).toContain('Cut Arcane Tempo II → link to Arc')
  })

  it('detects Uncut Skill Gem level while ignoring Item Level', () => {
    const lines = [
      line('Uncut Skill Gem', 400, 260, 170, 20),
      line('Item Level: 64', 410, 290, 150, 16),
      line('Level: 9', 420, 314, 120, 16)
    ]
    const match = parseOcrUncutGem(lines, { x: 460, y: 340 })
    expect(match?.entry).toMatchObject({ uncutKind: 'skill', level: 9 })
    const hint = buildOcrUncutGemHint(match!, sheet, { characterLevel: 40, lookup })
    expect(hint.name).toBe('Uncut Skill Gem (Lv 9)')
    expect(hint.links?.[0]?.name).toBe('Arc')
  })

  it('detects Uncut Spirit Gem with inline (Level N) title', () => {
    const lines = [line('Uncut Spirit Gem (Level 8)', 400, 260, 230, 20)]
    const match = parseOcrUncutGem(lines, { x: 490, y: 290 })
    expect(match?.entry).toMatchObject({ uncutKind: 'spirit', level: 8 })
    const hint = buildOcrUncutGemHint(match!, sheet, { characterLevel: 40, lookup })
    expect(hint.name).toBe('Uncut Spirit Gem (Lv 8)')
    expect(hint.links?.[0]?.name).toBe('Archmage')
  })

  it('returns null when no uncut gem header is near cursor', () => {
    const lines = [line('Divine Orb', 400, 260, 140, 20), line('Stack Size: 5 / 20', 400, 290, 160, 16)]
    expect(parseOcrUncutGem(lines, { x: 450, y: 280 })).toBeNull()
  })

  it('does not fake Level 1 on a bare Uncut Skill Gem ground label or Requirements Level line', () => {
    const bare = parseOcrUncutGem([line('Uncut Skill Gem', 400, 260, 160, 20)], { x: 450, y: 270 })
    expect(bare).not.toBeNull()
    expect(bare!.levelKnown).toBe(false)
    const bareHint = buildOcrUncutGemHint(bare!, sheet, { characterLevel: 40, lookup })
    expect(bareHint.name).toBe('Uncut Skill Gem')
    expect(bareHint.caption).toContain('Hover tooltip for level')
    expect(bareHint.tone).toBeUndefined()
    expect(bareHint.links).toBeUndefined()

    // A Level: 42 line under Requirements: must NOT be treated as gem level
    const reqOnly = parseOcrUncutGem(
      [
        line('Uncut Skill Gem', 400, 260, 160, 20),
        line('Requirements:', 410, 290, 120, 16),
        line('Level: 42', 410, 312, 90, 16)
      ],
      { x: 450, y: 290 }
    )
    expect(reqOnly?.levelKnown).toBe(false)

    // Roman numeral support tier III (and I..V) parsed cleanly
    const roman = parseOcrUncutGem(
      [line('Uncut Support Gem', 400, 260, 170, 20), line('Tier: III', 420, 290, 90, 16)],
      { x: 460, y: 280 }
    )
    expect(roman?.levelKnown).toBe(true)
    expect(roman?.entry.level).toBe(3)
  })
})

describe('parseOcrWaystone', () => {
  const sheet = makeSheet()

  it('flags lethal build-breaking Waystone mods as AVOID with tone bad', () => {
    const lines = [
      line('Blighted Mire', 520, 220, 140, 20),
      line('Waystone (Tier 15)', 500, 246, 180, 20),
      line('Waystone Tier: 15', 520, 276, 140, 16),
      line('Waystone Drop Chance: +180%', 480, 300, 220, 16),
      line('Players cannot Regenerate Life, Mana or Energy Shield', 420, 332, 340, 16),
      line('Monsters reflect 18% of Elemental Damage', 440, 356, 300, 16),
      line('35% increased Monster Pack Size', 460, 380, 260, 16)
    ]
    const res = parseOcrWaystone(lines, { x: 560, y: 410 }, sheet)
    expect(res).not.toBeNull()
    expect(res!.hint.name).toBe('Waystone (Tier 15)')
    expect(res!.hint.tone).toBe('bad')
    expect(res!.hint.caption).toBe('AVOID WAYSTONE · 2 danger mods')
    expect(res!.hint.detail).toContain('cannot Regenerate')
    expect(res!.hint.detail).toContain('reflect')
  })

  it('flags warning-only Waystone mods as CAUTION with tone warn (including EE2 rules)', () => {
    const ee2Rules: Ee2MapStat[] = [
      { matcher: 'Monsters fire # additional Projectiles', decision: 'warning' }
    ]
    const lines = [
      line('Waystone (Tier 12)', 500, 240, 180, 20),
      line('Waystone Tier: 12', 520, 270, 140, 16),
      line('Monsters fire 2 additional Projectiles', 460, 304, 260, 16),
      line('25% increased Item Rarity', 490, 328, 200, 16)
    ]
    const res = parseOcrWaystone(lines, { x: 560, y: 350 }, sheet, ee2Rules)
    expect(res).not.toBeNull()
    expect(res!.hint.tone).toBe('warn')
    expect(res!.hint.caption).toBe('CAUTION · 1 warning mod')
    expect(res!.hint.detail).toContain('additional Projectiles')
  })

  it('marks clean Waystones as SAFE TO RUN with tone good', () => {
    const lines = [
      line('Waystone Tier: 14', 500, 250, 160, 20),
      line('30% increased Monster Pack Size', 460, 286, 240, 16),
      line('40% increased Rarity of Items found in this Area', 430, 310, 300, 16)
    ]
    const res = parseOcrWaystone(lines, { x: 550, y: 330 }, sheet)
    expect(res).not.toBeNull()
    expect(res!.hint.tone).toBe('good')
    expect(res!.hint.caption).toBe('SAFE TO RUN · Tier 14')
    expect(res!.hint.detail).toContain('safe mod')
  })

  it('warns UNIDENTIFIED instead of SAFE TO RUN and ignores bare ground Waystone labels', () => {
    const unidLines = [
      line('Waystone (Tier 15)', 500, 240, 180, 20),
      line('Waystone Tier: 15', 520, 270, 140, 16),
      line('Unidentified', 530, 298, 120, 16)
    ]
    const unid = parseOcrWaystone(unidLines, { x: 560, y: 290 }, sheet)
    expect(unid).not.toBeNull()
    expect(unid!.hint.caption).toBe('UNIDENTIFIED · Tier 15')
    expect(unid!.hint.tone).toBe('warn')

    // Bare ground label with no tooltip body must return null
    const groundOnly = parseOcrWaystone([line('Waystone (Tier 15)', 500, 240, 180, 20)], { x: 560, y: 250 }, sheet)
    expect(groundOnly).toBeNull()
  })

  it('joins tightly-spaced wrapped capitalized Waystone danger mods and strips Area/Delirium/Note metadata', () => {
    const lines = [
      line('Waystone (Tier 15)', 500, 200, 180, 20),
      line('Waystone Tier: 15', 520, 226, 140, 16),
      line('Area Level: 79', 520, 248, 120, 16),
      line('Magic Monsters: +25%', 500, 270, 180, 16),
      line('Rare Monsters: +30%', 500, 292, 180, 16),
      line('Delirium: 40%', 520, 314, 120, 16),
      line('Players cannot', 510, 342, 140, 16),
      line('Regenerate Life, Mana or Energy Shield', 450, 362, 280, 16),
      line('Monsters reflect 18% of', 490, 386, 190, 16),
      line('Elemental Damage', 510, 406, 150, 16),
      line('Waystones can only be used once.', 460, 434, 240, 16),
      line('Note: ~price 10 exalted', 490, 456, 180, 16)
    ]
    const res = parseOcrWaystone(lines, { x: 560, y: 360 }, sheet)
    expect(res).not.toBeNull()
    expect(res!.hint.tone).toBe('bad')
    expect(res!.hint.caption).toBe('AVOID WAYSTONE · 2 danger mods')
    expect(res!.waystone.mods).toHaveLength(2)
  })
})

describe('matchOcrPassiveNode', () => {
  const tree: PassiveTreeViewModel = {
    nodes: [
      {
        id: 1,
        name: 'Wild Storm',
        kind: 'notable',
        x: 0,
        y: 0,
        stats: ['15% more Maximum Lightning Damage'],
        icon: 'https://assets-ng.maxroll.gg/poe2/icons/wildstorm.webp#tile=0',
        taken: true,
        order: 12
      },
      {
        id: 2,
        name: 'Pure Power',
        kind: 'notable',
        x: 10,
        y: 0,
        stats: ['2% increased Lightning Damage per 10 Intelligence'],
        icon: 'https://assets-ng.maxroll.gg/poe2/icons/purepower.webp#tile=1',
        taken: true,
        order: 24
      },
      {
        id: 3,
        name: 'Mind Over Matter',
        kind: 'keystone',
        x: 20,
        y: 0,
        stats: ['All Damage is taken from Mana before Life'],
        icon: 'https://assets-ng.maxroll.gg/poe2/icons/mom.webp#tile=2',
        taken: true,
        order: 45
      },
      {
        id: 4,
        name: 'Spaghettiification',
        kind: 'notable',
        x: 30,
        y: 0,
        stats: ['3% increased Movement Speed', '29% increased Chaos Damage'],
        icon: 'https://assets-ng.maxroll.gg/poe2/icons/spag.webp#tile=3',
        taken: false
      },
      {
        id: 5,
        name: 'Heavy Frost',
        kind: 'notable',
        x: 40,
        y: 0,
        stats: ['Hits ignore Elemental Resistances of Frozen Enemies'],
        icon: 'https://assets-ng.maxroll.gg/poe2/icons/frost.webp#tile=4',
        taken: false
      },
      {
        id: 6,
        name: 'Constant Gale',
        kind: 'notable',
        ascendancyName: 'Stormweaver',
        x: 50,
        y: 0,
        stats: ['You have Arcane Surge'],
        icon: 'https://assets-ng.maxroll.gg/poe2/icons/gale.webp#tile=5',
        taken: true,
        order: 22
      },
      {
        id: 7,
        name: 'Spell Damage',
        kind: 'ascendancy',
        ascendancyName: 'Stormweaver',
        x: 60,
        y: 0,
        stats: ['10% increased Spell Damage'],
        taken: true,
        order: 21
      }
    ],
    edges: [],
    bounds: { minX: 0, maxX: 60, minY: 0, maxY: 0 },
    steps: [
      { index: 0, name: 'Early', addedCount: 2, removedCount: 0, cumulativePoints: 2, keyNodes: ['Wild Storm'], additions: [{ id: 1 }, { id: 7 }] },
      { index: 1, name: 'Mid', addedCount: 2, removedCount: 0, cumulativePoints: 4, keyNodes: ['Constant Gale', 'Pure Power'], additions: [{ id: 6 }, { id: 2 }] },
      { index: 2, name: 'Late', addedCount: 1, removedCount: 0, cumulativePoints: 5, keyNodes: ['Mind Over Matter'], additions: [{ id: 3 }] }
    ],
    activeStepIndex: 2,
    allocatedIds: [1, 7, 6, 2, 3],
    allocationOrder: [1, 7, 6, 2, 3],
    weaponSet1Ids: [],
    weaponSet2Ids: [],
    totalPoints: 5,
    ascendancyPoints: 2,
    attributeTotals: { str: 0, dex: 0, int: 0 }
  }

  it('classifies ALREADY TAKEN, UP NEXT, IN BUILD, Ascendancy notable, and AMULET ANOINT TARGET', () => {
    const taken = matchOcrPassiveNode(
      [line('Wild Storm', 500, 300, 140, 20), line('15% more Maximum Lightning Damage', 460, 326, 240, 16)],
      { x: 540, y: 315 },
      tree,
      20
    )
    expect(taken?.hint).toMatchObject({
      name: 'Wild Storm',
      caption: 'ALREADY TAKEN · #12',
      tone: 'good',
      icon: 'https://assets-ng.maxroll.gg/poe2/icons/wildstorm.webp#tile=0'
    })

    const upNext = matchOcrPassiveNode(
      [line('Pure Power', 500, 300, 140, 20), line('2% increased Lightning Damage per 10 Intelligence', 430, 326, 300, 16)],
      { x: 540, y: 315 },
      tree,
      20
    )
    expect(upNext?.hint).toMatchObject({
      name: 'Pure Power',
      caption: 'UP NEXT · #24 (+4 pts)',
      tone: 'good'
    })

    const later = matchOcrPassiveNode(
      [line('Mind Over Matter', 500, 300, 180, 20), line('All Damage is taken from Mana before Life', 440, 326, 280, 16)],
      { x: 540, y: 315 },
      tree,
      20
    )
    expect(later?.hint).toMatchObject({
      name: 'Mind Over Matter',
      caption: 'IN BUILD · #45',
      tone: 'warn'
    })

    const asc = matchOcrPassiveNode(
      [line('Constant Gale', 500, 300, 160, 20), line('You have Arcane Surge', 480, 326, 180, 16)],
      { x: 540, y: 315 },
      tree,
      20
    )
    expect(asc?.hint).toMatchObject({
      name: 'Constant Gale',
      caption: 'UP NEXT · #22 (+2 pts)',
      tone: 'good'
    })

    const anoint = matchOcrPassiveNode(
      [line('Spaghettiification', 500, 300, 180, 20), line('29% increased Chaos Damage', 460, 326, 220, 16)],
      { x: 540, y: 315 },
      tree,
      20,
      'Spaghettiification'
    )
    expect(anoint?.hint).toMatchObject({
      name: 'Spaghettiification',
      caption: 'AMULET ANOINT TARGET',
      tone: 'good'
    })
  })

  it('excludes small ascendancy travel nodes and rejects gem/item tooltips or unrelated stat lines', () => {
    // Small ascendancy travel node (kind === 'ascendancy') must NEVER trigger
    expect(
      matchOcrPassiveNode(
        [line('Spell Damage', 500, 300, 140, 20), line('10% increased Spell Damage', 460, 326, 220, 16)],
        { x: 540, y: 315 },
        tree,
        20
      )
    ).toBeNull()

    // Gem/Item tooltip with Item Level / Cost / Cast Time / Quality must NEVER trigger passive card
    expect(
      matchOcrPassiveNode(
        [
          line('Wild Storm', 500, 300, 140, 20),
          line('Cost: 24 Mana', 500, 324, 140, 16),
          line('Cast Time: 0.70 sec', 490, 344, 160, 16),
          line('15% more Maximum Lightning Damage', 460, 368, 240, 16)
        ],
        { x: 540, y: 315 },
        tree,
        20
      )
    ).toBeNull()

    // Full-frame OCR without matching node stat keywords must NOT trigger
    expect(
      matchOcrPassiveNode(
        [line('Wild Storm', 500, 300, 140, 20), line('+30 to Strength', 500, 326, 140, 16)],
        { x: 540, y: 315 },
        tree,
        20
      )
    ).toBeNull()

    // Cached single-line snapshot hover (cachedLabelOnly: true) still matches taken notables
    const cached = matchOcrPassiveNode(
      [line('Wild Storm', 500, 300, 140, 20)],
      { x: 540, y: 315 },
      tree,
      20,
      undefined,
      { cachedLabelOnly: true }
    )
    expect(cached?.hint.caption).toBe('ALREADY TAKEN · #12')
  })

  it('syncs main and ascendancy lane progress 1:1 with passiveRoute checkpoints', () => {
    // Main checkpoint at Wild Storm (id 1); Ascendancy checkpoint NOT taken yet (undefined)
    const progress = buildPassiveRouteProgress(tree, 5, 0, 1, undefined)

    const mainTaken = matchOcrPassiveNode(
      [line('Wild Storm', 500, 300, 140, 20), line('15% more Maximum Lightning Damage', 460, 326, 240, 16)],
      { x: 540, y: 315 },
      tree,
      0,
      undefined,
      { progress }
    )
    expect(mainTaken?.hint.caption).toBe('ALREADY TAKEN · #1')

    const mainNext = matchOcrPassiveNode(
      [line('Pure Power', 500, 300, 140, 20), line('2% increased Lightning Damage per 10 Intelligence', 430, 326, 300, 16)],
      { x: 540, y: 315 },
      tree,
      0,
      undefined,
      { progress }
    )
    expect(mainNext?.hint.caption).toBe('UP NEXT · #4 (+1 pts)')

    // Ascendancy lane uses ascendancyMarkers independently — Constant Gale is NOT marked taken when ascMarker is unset
    const ascNext = matchOcrPassiveNode(
      [line('Constant Gale', 500, 300, 160, 20), line('You have Arcane Surge', 480, 326, 180, 16)],
      { x: 540, y: 315 },
      tree,
      0,
      undefined,
      { progress }
    )
    expect(ascNext?.hint.caption).toBe('UP NEXT · #3 (+2 pts)')

    // Once ascendancy marker is set to Constant Gale (id 6), it shows ALREADY TAKEN!
    const ascDoneProgress = buildPassiveRouteProgress(tree, 5, 0, 1, 6)
    const ascTaken = matchOcrPassiveNode(
      [line('Constant Gale', 500, 300, 160, 20), line('You have Arcane Surge', 480, 326, 180, 16)],
      { x: 540, y: 315 },
      tree,
      0,
      undefined,
      { progress: ascDoneProgress }
    )
    expect(ascTaken?.hint.caption).toBe('ALREADY TAKEN · #3')
  })

  it('marks unallocated notable as NOT IN ACTIVE BUILD only when stat lines confirm a passive tooltip', () => {
    // Bare UI text without stat lines must NOT false-trigger
    expect(
      matchOcrPassiveNode([line('Heavy Frost', 500, 300, 140, 20)], { x: 540, y: 315 }, tree, 20)
    ).toBeNull()

    // With passive tooltip stat lines underneath, confirms unallocated notable
    const unallocated = matchOcrPassiveNode(
      [
        line('Heavy Frost', 500, 300, 140, 20),
        line('Hits ignore Elemental Resistances of Frozen Enemies', 430, 332, 300, 16)
      ],
      { x: 540, y: 315 },
      tree,
      20
    )
    expect(unallocated?.hint).toMatchObject({
      name: 'Heavy Frost',
      caption: 'NOT IN ACTIVE BUILD'
    })
    expect(unallocated?.hint.tone).toBeUndefined()
  })
})

describe('evaluateOcrGearMods', () => {
  const bootsTarget: Poe2GearItem = {
    slot: 'Boots',
    slotLabel: 'Boots',
    name: 'Rare Boots',
    baseType: 'Feathered Sandals',
    rarity: 'rare',
    implicits: [],
    explicits: [],
    enchants: [],
    runes: [],
    sockets: 0,
    priority: {
      required: [
        { id: 'movement_velocity', label: '#% increased Movement Speed', required: true, rank: 1 },
        { id: 'maximum_life', label: '+# to Maximum Life', required: true, rank: 2 },
        { id: 'fire_res', label: '+#% to Fire Resistance', required: true, rank: 3 }
      ],
      optional: [
        { id: 'energy_shield', label: '+# to Maximum Energy Shield', required: false, rank: 1 },
        { id: 'chaos_res', label: '+#% to Chaos Resistance', required: false, rank: 2 }
      ]
    }
  }

  it('matches visible OCR priority mods and sets tone good when >= 2 match', () => {
    const res = evaluateOcrGearMods('Feathered Sandals', bootsTarget, [
      'Energy Shield: 78 (augmented)',
      'Requires Level 52, 62 Int',
      '30% increased Movement Speed',
      '+74 to maximum Life',
      '+29% to Chaos Resistance (augmented)'
    ])
    expect(res).not.toBeNull()
    expect(res!.matchedCount).toBe(3)
    expect(res!.tone).toBe('good')
    expect(res!.summary).toContain('✓ Matched:')
    expect(res!.summary).toContain('Movement Speed')
    expect(res!.summary).toContain('Maximum Life')
    expect(res!.summary).toContain('Chaos Resistance')
    expect(res!.summary).toContain('Missing:')
    expect(res!.summary).toContain('Fire Resistance')
  })

  it('does not set tone good when fewer than 2 priorities match', () => {
    const res = evaluateOcrGearMods('Feathered Sandals', bootsTarget, [
      '+42 to maximum Life',
      '+14 to Intelligence'
    ])
    expect(res).not.toBeNull()
    expect(res!.matchedCount).toBe(1)
    expect(res!.tone).toBeUndefined()
    expect(res!.summary).toContain('✓ Matched: Maximum Life')
    expect(res!.summary).toContain('Missing:')
  })

  it('returns null when no modifier lines are visible in OCR', () => {
    const res = evaluateOcrGearMods('Feathered Sandals', bootsTarget, [
      'Energy Shield: 45',
      'Item Level: 72',
      'Requires Level 45, 50 Int'
    ])
    expect(res).toBeNull()
  })

  it('parses Sceptre Spirit header, joins wrapped gear mods, filters weapon metadata, and respects body vertical-gap cutoff', () => {
    const sceptreTarget: Poe2GearItem = {
      slot: 'Offhand',
      slotLabel: 'Off-Hand I',
      name: 'Rattling Sceptre',
      baseType: 'Rattling Sceptre',
      rarity: 'rare',
      implicits: [],
      explicits: [],
      enchants: [],
      runes: [],
      sockets: 0,
      priority: {
        required: [
          { id: 'spirit', label: '+# to Spirit', required: true, rank: 1 },
          { id: 'lightning_spell_level', label: '+# to Level of all Lightning Spell Skills', required: true, rank: 2 }
        ],
        optional: []
      }
    }
    const res = evaluateOcrGearMods('Rattling Sceptre', sceptreTarget, [
      'Spirit: 100',
      'Fire Damage: 12-20',
      'Reload Time: 0.50 seconds',
      '+2 to Level of all Lightning',
      'Spell Skills',
      'Note: ~price 5 divine'
    ])
    expect(res).not.toBeNull()
    expect(res!.matchedCount).toBe(2)
    expect(res!.tone).toBe('good')
    expect(res!.summary).toContain('Spirit')
    expect(res!.summary).toContain('Level of all Lightning Spell Skills')

    // Short 4-char wrapped tails like "Life" join properly onto dangling mod lines
    const wrappedTail = evaluateOcrGearMods('Feathered Sandals', bootsTarget, [
      '+74 to maximum',
      'Life',
      '30% increased Movement Speed'
    ])
    expect(wrappedTail).not.toBeNull()
    expect(wrappedTail!.matchedCount).toBe(2)
    expect(wrappedTail!.summary).toContain('Maximum Life')

    // Vertical-gap cutoff stops collecting stray ground text far below a short tooltip
    const title = line('Feathered Sandals', 500, 200, 180, 20)
    const collected = collectTooltipBodyLines(title, [
      title,
      line('+65 to maximum Life', 500, 230, 180, 16),
      line('30% increased Movement Speed', 490, 254, 200, 16),
      line('Stray Ground Loot Below Gap', 500, 360, 200, 16)
    ])
    expect(collected.map((l) => l.text)).toEqual(['+65 to maximum Life', '30% increased Movement Speed'])
  })
})

describe('v0.6.0 hover and cloud settings defaults & normalization', () => {
  it('defaults to key-triggered hover on fresh installs while preserving existing user profiles and clamping dwellMs', () => {
    // Fresh install passes DEFAULT_SETTINGS through normalizeSettings
    const fresh = normalizeSettings(DEFAULT_SETTINGS)
    expect(fresh.inlay.hover).toBe(true)
    expect(fresh.inlay.autoHover).toBe(false)
    expect(fresh.inlay.dwellMs).toBe(260)
    expect(fresh.geForceNowBrowser).toBe(false)

    // Existing v0.5.0 profile without autoHover/hover preserves false
    const legacy = normalizeSettings({ inlay: { hover: true, dwellMs: 50 }, geForceNowBrowser: 'true' })
    expect(legacy.inlay.hover).toBe(true)
    expect(legacy.inlay.autoHover).toBe(false)
    expect(legacy.inlay.dwellMs).toBe(150)
    expect(legacy.geForceNowBrowser).toBe(false)

    // Clamps upper bound and supports explicit patching
    const patched = patchSettings(legacy, {
      geForceNow: true,
      geForceNowBrowser: true,
      inlay: { ...legacy.inlay, autoHover: true, dwellMs: 2000 }
    })
    expect(patched.inlay.autoHover).toBe(true)
    expect(patched.inlay.dwellMs).toBe(800)
    expect(patched.geForceNow).toBe(true)
    expect(patched.geForceNowBrowser).toBe(true)
  })
})
