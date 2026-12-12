import { describe, expect, it } from 'vitest'
import { adviseForGem } from '../src/main/poe2/gem-advisor'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'
import type {
  GemRef,
  ParsedSkillGem,
  ParsedSupportGem,
  ParsedUncutGem,
  Poe2BuildSheet,
  Poe2GameDataKind,
  SkillGroup,
  SkillStep
} from '@shared/poe2-types'

function makeLookup() {
  const bundle: Partial<Record<Poe2GameDataKind, unknown>> = {
    data: {
      icons: {
        arc_icon: 'gems/arc',
        spark_icon: 'gems/spark',
        tempo_icon: 'gems/arcane_tempo'
      },
      active_skills: {
        'Metadata/Items/Gems/SkillGemArc': {
          id: 'Metadata/Items/Gems/SkillGemArc',
          name: 'Arc',
          attribute: 'int',
          icon: 'arc_icon',
          gem_tags: ['Lightning', 'Spell', 'Chaining']
        },
        'Metadata/Items/Gems/SkillGemSpark': {
          id: 'Metadata/Items/Gems/SkillGemSpark',
          name: 'Spark',
          attribute: 'int',
          icon: 'spark_icon',
          gem_tags: ['Lightning', 'Spell', 'Projectile']
        },
        'Metadata/Items/Gems/SkillGemOrbOfStorms': {
          id: 'Metadata/Items/Gems/SkillGemOrbOfStorms',
          name: 'Orb of Storms',
          attribute: 'int',
          gem_tags: ['Lightning', 'Spell']
        },
        'Metadata/Items/Gems/SkillGemBallLightning': {
          id: 'Metadata/Items/Gems/SkillGemBallLightning',
          name: 'Ball Lightning',
          attribute: 'int',
          gem_tags: ['Lightning', 'Spell', 'Projectile']
        },
        'Metadata/Items/Gems/SpiritGemArchmage': {
          id: 'Metadata/Items/Gems/SpiritGemArchmage',
          name: 'Archmage',
          attribute: 'int',
          spiritCost: 100,
          is_spirit: true,
          gem_tags: ['Lightning', 'Persistent']
        },
        'Metadata/Items/Gems/MetaGemCastOnShock': {
          id: 'Metadata/Items/Gems/MetaGemCastOnShock',
          name: 'Cast on Shock',
          attribute: 'int',
          spiritCost: 60,
          is_meta: true,
          gem_tags: ['Meta', 'Persistent']
        }
      },
      granted_effects: {
        'Metadata/Items/Gems/SupportGemArcaneTempoTwo': {
          id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
          name: 'Arcane Tempo II',
          support: true,
          attribute: 'int',
          icon: 'tempo_icon',
          gem_tags: ['Support', 'Spell']
        },
        'Metadata/Items/Gems/SupportGemControlledDestructionOne': {
          id: 'Metadata/Items/Gems/SupportGemControlledDestructionOne',
          name: 'Controlled Destruction I',
          support: true,
          attribute: 'int',
          gem_tags: ['Support', 'Spell']
        },
        'Metadata/Items/Gems/SupportGemLightningMasteryThree': {
          id: 'Metadata/Items/Gems/SupportGemLightningMasteryThree',
          name: 'Lightning Mastery III',
          support: true,
          attribute: 'int',
          gem_tags: ['Support', 'Lightning']
        },
        'Metadata/Items/Gems/SupportGemClarityOne': {
          id: 'Metadata/Items/Gems/SupportGemClarityOne',
          name: 'Clarity I',
          support: true,
          attribute: 'int',
          spiritCost: 10,
          gem_tags: ['Support']
        }
      }
    },
    gemAcquisition: {
      skills: {
        'Metadata/Items/Gems/SkillGemSpark': { uncutKind: 'skill', tier: 1, requiredLevel: 1 },
        'Metadata/Items/Gems/SkillGemOrbOfStorms': { uncutKind: 'skill', tier: 3, requiredLevel: 6 },
        'Metadata/Items/Gems/SkillGemArc': { uncutKind: 'skill', tier: 5, requiredLevel: 14 },
        'Metadata/Items/Gems/SkillGemBallLightning': { uncutKind: 'skill', tier: 11, requiredLevel: 41 }
      },
      spirit: {
        'Metadata/Items/Gems/MetaGemCastOnShock': { uncutKind: 'spirit', tier: 8, requiredLevel: 26 },
        'Metadata/Items/Gems/SpiritGemArchmage': { uncutKind: 'spirit', tier: 14, requiredLevel: 58 }
      },
      supports: {
        'Metadata/Items/Gems/SupportGemControlledDestructionOne': {
          uncutKind: 'support',
          tier: 1,
          requiredLevel: 1
        },
        'Metadata/Items/Gems/SupportGemClarityOne': {
          uncutKind: 'support',
          tier: 1,
          requiredLevel: 1
        },
        'Metadata/Items/Gems/SupportGemArcaneTempoTwo': {
          uncutKind: 'support',
          tier: 2,
          requiredLevel: 22
        },
        'Metadata/Items/Gems/SupportGemLightningMasteryThree': {
          uncutKind: 'support',
          tier: 3,
          requiredLevel: 52
        }
      }
    }
  }
  return createGameDataLookup(bundle)
}

function makeGem(overrides: Partial<GemRef> & Pick<GemRef, 'id' | 'name' | 'kind' | 'attribute'>): GemRef {
  return { ...overrides }
}

function makeSheet(overrides?: Partial<Poe2BuildSheet>): Poe2BuildSheet {
  const arc = makeGem({
    id: 'Metadata/Items/Gems/SkillGemArc',
    name: 'Arc',
    kind: 'active',
    attribute: 'int',
    uncutTier: 5,
    requiredLevel: 14,
    icon: 'https://assets-ng.maxroll.gg/poe2/icons/gems/arc.webp'
  })
  const spark = makeGem({
    id: 'Metadata/Items/Gems/SkillGemSpark',
    name: 'Spark',
    kind: 'active',
    attribute: 'int',
    uncutTier: 1,
    requiredLevel: 1
  })
  const orb = makeGem({
    id: 'Metadata/Items/Gems/SkillGemOrbOfStorms',
    name: 'Orb of Storms',
    kind: 'active',
    attribute: 'int',
    uncutTier: 3,
    requiredLevel: 6
  })
  const ballLightning = makeGem({
    id: 'Metadata/Items/Gems/SkillGemBallLightning',
    name: 'Ball Lightning',
    kind: 'active',
    attribute: 'int',
    uncutTier: 11,
    requiredLevel: 41
  })
  const archmage = makeGem({
    id: 'Metadata/Items/Gems/SpiritGemArchmage',
    name: 'Archmage',
    kind: 'spirit',
    attribute: 'int',
    spiritCost: 100,
    uncutTier: 14,
    requiredLevel: 58
  })
  const castOnShock = makeGem({
    id: 'Metadata/Items/Gems/MetaGemCastOnShock',
    name: 'Cast on Shock',
    kind: 'meta',
    attribute: 'int',
    spiritCost: 60,
    uncutTier: 8,
    requiredLevel: 26
  })

  const tempo2 = makeGem({
    id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
    name: 'Arcane Tempo II',
    kind: 'support',
    attribute: 'int',
    tier: 2,
    uncutTier: 2,
    icon: 'https://assets-ng.maxroll.gg/poe2/icons/gems/arcane_tempo.webp'
  })
  const controlled1 = makeGem({
    id: 'Metadata/Items/Gems/SupportGemControlledDestructionOne',
    name: 'Controlled Destruction I',
    kind: 'support',
    attribute: 'int',
    tier: 1,
    uncutTier: 1
  })
  const mastery3 = makeGem({
    id: 'Metadata/Items/Gems/SupportGemLightningMasteryThree',
    name: 'Lightning Mastery III',
    kind: 'support',
    attribute: 'int',
    tier: 3,
    uncutTier: 3
  })
  const clarity1 = makeGem({
    id: 'Metadata/Items/Gems/SupportGemClarityOne',
    name: 'Clarity I',
    kind: 'support',
    attribute: 'int',
    tier: 1,
    uncutTier: 1,
    spiritCost: 10
  })

  const step0Groups: SkillGroup[] = [
    {
      id: '0:0:Metadata/Items/Gems/SkillGemArc',
      active: arc,
      supports: [tempo2, controlled1, mastery3],
      weaponSet: 1,
      sockets: 3,
      note: 'Main clear skill on Weapon Set I',
      enabled: true
    },
    {
      id: '0:1:Metadata/Items/Gems/SkillGemOrbOfStorms',
      active: orb,
      supports: [clarity1],
      weaponSet: 2,
      sockets: 2,
      enabled: true
    },
    {
      id: '0:2:Metadata/Items/Gems/MetaGemCastOnShock',
      active: castOnShock,
      supports: [],
      weaponSet: 'both',
      sockets: 2,
      enabled: true
    }
  ]

  const step1Groups: SkillGroup[] = [
    {
      id: '1:0:Metadata/Items/Gems/SkillGemArc',
      active: arc,
      supports: [tempo2, controlled1, mastery3],
      weaponSet: 1,
      sockets: 4,
      enabled: true
    },
    {
      id: '1:1:Metadata/Items/Gems/SkillGemBallLightning',
      active: ballLightning,
      supports: [clarity1],
      weaponSet: 2,
      sockets: 3,
      enabled: true
    },
    {
      id: '1:2:Metadata/Items/Gems/SpiritGemArchmage',
      active: archmage,
      supports: [],
      weaponSet: 'both',
      sockets: 2,
      enabled: true
    }
  ]

  const skillSteps: SkillStep[] = [
    {
      index: 0,
      name: 'Level 14: Act 2',
      minLevel: 14,
      groups: step0Groups,
      totalSpirit: 70
    },
    {
      index: 1,
      name: 'Level 65: Early Maps',
      minLevel: 65,
      groups: step1Groups,
      totalSpirit: 110
    }
  ]

  return {
    key: 'guide:stormweaver-arc',
    title: 'Stormweaver Arc',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    level: 90,
    variantIndex: 0,
    variantName: 'Endgame',
    variants: [{ index: 0, name: 'Endgame', level: 90, ascendancy: 'Stormweaver' }],
    lootfilterLinks: [],
    skillSteps,
    duplicateSupports: {},
    rotations: [],
    gear: [],
    jewels: [],
    spiritBudget: { total: 100, reserved: 70 },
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
    warnings: [],
    ...overrides
  }
}

function makeParsedSkillGem(overrides?: Partial<ParsedSkillGem>): ParsedSkillGem {
  return {
    kind: 'skill_gem',
    raw: 'Arc',
    name: 'Arc',
    gemKind: 'active',
    level: 14,
    quality: 0,
    corrupted: false,
    gemTags: ['Lightning', 'Spell'],
    isSupport: false,
    ...overrides
  }
}

function makeParsedSupportGem(overrides?: Partial<ParsedSupportGem>): ParsedSupportGem {
  return {
    kind: 'support_gem',
    raw: 'Arcane Tempo II',
    name: 'Arcane Tempo II',
    quality: 0,
    corrupted: false,
    tier: 2,
    gemTags: ['Support', 'Spell'],
    isSupport: true,
    ...overrides
  }
}

function makeParsedUncutGem(overrides?: Partial<ParsedUncutGem>): ParsedUncutGem {
  return {
    kind: 'uncut_gem',
    raw: 'Uncut Support Gem',
    name: 'Uncut Support Gem',
    uncutKind: 'support',
    level: 2,
    ...overrides
  }
}

describe('Gem Advisor (adviseForGem)', () => {
  describe('Skill Gems', () => {
    it('returns ordered recommendedSupports, exact weaponSet, note, and checked states across all key formats', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()
      const entry = makeParsedSkillGem({ name: 'Arc' })

      const advice = adviseForGem(entry, sheet, {
        characterLevel: 30,
        variantIndex: 0,
        checkedGems: {
          '0:0:Metadata/Items/Gems/SupportGemArcaneTempoTwo': true,
          '0:Metadata/Items/Gems/SupportGemControlledDestructionOne': true,
          'Metadata/Items/Gems/SupportGemLightningMasteryThree': false
        },
        lookup
      })

      expect(advice.kind).toBe('skill_gem')
      expect(advice.inBuild).toBe(true)
      expect(advice.skillName).toBe('Arc')
      expect(advice.gemId).toBe('Metadata/Items/Gems/SkillGemArc')
      expect(advice.stepName).toBe('Level 14: Act 2')
      expect(advice.weaponSet).toBe(1)
      expect(advice.note).toBe('Main clear skill on Weapon Set I')
      expect(advice.warnings).toEqual([])
      expect(advice.recommendedSupports).toHaveLength(3)
      expect(advice.recommendedSupports?.map((s) => [s.socketIndex, s.name, s.checked])).toEqual([
        [1, 'Arcane Tempo II', true],
        [2, 'Controlled Destruction I', true],
        [3, 'Lightning Mastery III', false]
      ])
    })

    it('preserves weaponSet 2 and both accurately and respects bare gemId checked keys', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()

      const orbAdvice = adviseForGem(makeParsedSkillGem({ name: 'orb of storms' }), sheet, {
        stepIndex: 0,
        checkedGems: { 'Metadata/Items/Gems/SupportGemClarityOne': true },
        lookup
      })
      expect(orbAdvice.inBuild).toBe(true)
      expect(orbAdvice.weaponSet).toBe(2)
      expect(orbAdvice.recommendedSupports?.[0]?.checked).toBe(true)

      const metaAdvice = adviseForGem(
        makeParsedSkillGem({ name: 'Cast on Shock', gemKind: 'meta', spiritCost: 60 }),
        sheet,
        { stepIndex: 0, lookup }
      )
      expect(metaAdvice.inBuild).toBe(true)
      expect(metaAdvice.weaponSet).toBe('both')
      expect(metaAdvice.spiritCost).toBe(60)
    })

    it('populates alsoUsedOn and warns on duplicate supports for non-Gemling ascendancies', () => {
      const lookup = makeLookup()
      const sheet = makeSheet({ ascendancy: 'Stormweaver' })
      // Add Arcane Tempo II to Orb of Storms as well (2 skills sharing 1 support)
      sheet.skillSteps[0].groups[1].supports.push({
        id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
        name: 'Arcane Tempo II',
        kind: 'support',
        attribute: 'int',
        tier: 2
      })

      const advice = adviseForGem(makeParsedSkillGem({ name: 'Arc' }), sheet, {
        stepIndex: 0,
        lookup
      })

      expect(advice.inBuild).toBe(true)
      expect(advice.recommendedSupports?.[0]?.alsoUsedOn).toEqual(['Orb of Storms'])
      expect(advice.warnings.some((w) => /Arcane Tempo II/i.test(w) && /Orb of Storms/i.test(w))).toBe(true)
    })

    it('allows 2 copies of a support for Gemling Legionnaire without warning, but warns on 3 copies', () => {
      const lookup = makeLookup()
      const tempo2: GemRef = {
        id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
        name: 'Arcane Tempo II',
        kind: 'support',
        attribute: 'int',
        tier: 2
      }

      // 2 copies on Gemling Legionnaire -> alsoUsedOn populated, NO duplicate warning
      const gemlingSheet2 = makeSheet({ className: 'Mercenary', ascendancy: 'Gemling Legionnaire' })
      gemlingSheet2.skillSteps[0].groups[1].supports.push(tempo2)

      const advice2 = adviseForGem(makeParsedSkillGem({ name: 'Arc' }), gemlingSheet2, {
        stepIndex: 0,
        lookup
      })
      expect(advice2.recommendedSupports?.[0]?.alsoUsedOn).toEqual(['Orb of Storms'])
      expect(advice2.warnings.filter((w) => /duplicate|copy|copies/i.test(w))).toEqual([])

      // 3 copies on Gemling Legionnaire -> alsoUsedOn has both other skills AND warning emitted
      const gemlingSheet3 = makeSheet({ className: 'Mercenary', ascendancy: 'Gemling Legionnaire' })
      gemlingSheet3.skillSteps[0].groups[1].supports.push(tempo2)
      gemlingSheet3.skillSteps[0].groups[2].supports.push(tempo2)

      const advice3 = adviseForGem(makeParsedSkillGem({ name: 'Arc' }), gemlingSheet3, {
        stepIndex: 0,
        lookup
      })
      expect(advice3.recommendedSupports?.[0]?.alsoUsedOn).toEqual(['Orb of Storms', 'Cast on Shock'])
      expect(
        advice3.warnings.some((w) => /Arcane Tempo II/i.test(w) && /Gemling Legionnaire/i.test(w))
      ).toBe(true)
    })

    it('emits Spirit budget warning when active step reservation exceeds spiritBudget.total', () => {
      const lookup = makeLookup()
      const sheet = makeSheet({ spiritBudget: { total: 100, reserved: 110 } })

      const advice = adviseForGem(
        makeParsedSkillGem({ name: 'Archmage', gemKind: 'spirit', spiritCost: 100 }),
        sheet,
        { characterLevel: 70, lookup }
      )

      expect(advice.inBuild).toBe(true)
      expect(advice.stepName).toBe('Level 65: Early Maps')
      expect(advice.warnings.some((w) => /spirit/i.test(w) && /110/.test(w) && /100/.test(w))).toBe(true)
    })

    it('reports later-step skills with "Used later in <Step Name>" and marks unused skills inBuild: false', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()

      const futureAdvice = adviseForGem(makeParsedSkillGem({ name: 'Ball Lightning' }), sheet, {
        characterLevel: 20,
        lookup
      })
      expect(futureAdvice.inBuild).toBe(true)
      expect(futureAdvice.headline).toContain('Used later in Level 65: Early Maps')
      expect(futureAdvice.stepName).toBe('Level 65: Early Maps')

      const unusedAdvice = adviseForGem(makeParsedSkillGem({ name: 'Flameblast' }), sheet, {
        characterLevel: 20,
        lookup
      })
      expect(unusedAdvice.inBuild).toBe(false)
      expect(unusedAdvice.headline).toMatch(/Flameblast/i)
      expect(unusedAdvice.recommendedSupports).toBeUndefined()
    })
  })

  describe('Uncut Gems', () => {
    it('ranks Uncut Support Gem Tier 2 recommendations: primary unchecked -> secondary unchecked -> checked optional, excluding Tier 3', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()

      const advice = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'support', level: 2, name: 'Uncut Support Gem' }),
        sheet,
        {
          stepIndex: 0,
          checkedGems: {
            '0:Metadata/Items/Gems/SupportGemControlledDestructionOne': true
          },
          lookup
        }
      )

      expect(advice.kind).toBe('uncut_gem')
      expect(advice.inBuild).toBe(true)
      const recs = advice.uncutRecommendations ?? []
      // Lightning Mastery III (tier 3) MUST be excluded for a Tier 2 uncut gem
      expect(recs.some((r) => r.name === 'Lightning Mastery III')).toBe(false)
      expect(recs.map((r) => [r.name, r.priority, r.checked, r.targetSkill])).toEqual([
        ['Arcane Tempo II', 'primary', false, 'Arc'],
        ['Clarity I', 'secondary', false, 'Orb of Storms'],
        ['Controlled Destruction I', 'optional', true, 'Arc']
      ])
      expect(recs[0].reason).toBe('Cut Arcane Tempo II → link to Arc')
    })

    it('filters Uncut Skill Gem and Uncut Spirit Gem by uncut level and gem kind', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()

      // Level 4 Uncut Skill Gem: Orb of Storms (uncutTier 3) unlocks, Arc (uncutTier 5) does not
      const skillAdvice = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'skill', level: 4, name: 'Uncut Skill Gem' }),
        sheet,
        { stepIndex: 0, lookup }
      )
      expect(skillAdvice.inBuild).toBe(true)
      expect(skillAdvice.uncutRecommendations?.map((r) => r.name)).toEqual(['Orb of Storms'])

      // Level 10 Uncut Spirit Gem: Cast on Shock (meta, uncutTier 8) unlocks, Archmage (14) does not
      const spiritAdvice = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'spirit', level: 10, name: 'Uncut Spirit Gem' }),
        sheet,
        { stepIndex: 0, lookup }
      )
      expect(spiritAdvice.inBuild).toBe(true)
      expect(spiritAdvice.uncutRecommendations?.map((r) => r.name)).toEqual(['Cast on Shock'])
      expect(spiritAdvice.uncutRecommendations?.[0]?.kind).toBe('meta')
    })

    it('surfaces upcoming step gems as optional when all active-step gems for that uncutKind are checked', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()

      const advice = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'skill', level: 12, name: 'Uncut Skill Gem' }),
        sheet,
        {
          stepIndex: 0,
          checkedGems: {
            '0:Metadata/Items/Gems/SkillGemArc': true,
            '0:Metadata/Items/Gems/SkillGemOrbOfStorms': true
          },
          lookup
        }
      )

      expect(advice.inBuild).toBe(true)
      const ball = advice.uncutRecommendations?.find((r) => r.name === 'Ball Lightning')
      expect(ball).toBeDefined()
      expect(ball?.priority).toBe('optional')
      expect(ball?.checked).toBe(false)
      expect(ball?.reason).toMatch(/Early Maps/i)
    })

    it('integrates cleanly with parsePoe2Clipboard on real Uncut Support Gem text', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()
      const raw = [
        'Item Class: Uncut Support Gems',
        'Rarity: Currency',
        'Uncut Support Gem',
        '--------',
        'Tier: 2',
        '--------',
        'Right click to engrave a Support Gem.'
      ].join('\n')

      const parsed = parsePoe2Clipboard(raw)
      expect(parsed?.kind).toBe('uncut_gem')
      if (parsed?.kind === 'uncut_gem') {
        const advice = adviseForGem(parsed, sheet, { stepIndex: 0, lookup })
        expect(advice.inBuild).toBe(true)
        expect(advice.uncutRecommendations?.[0]?.name).toBe('Arcane Tempo II')
      }
    })

    it('converts character requiredLevel to PoE 2 uncut gem level when uncutTier and gemAcquisition are absent (offline fallback)', () => {
      const offlineLookup = createGameDataLookup({})
      const offlineSheet = makeSheet({
        skillSteps: [
          {
            index: 0,
            name: 'Endgame',
            minLevel: 65,
            totalSpirit: 100,
            groups: [
              {
                id: '0:0:Metadata/Items/Gems/SpiritGemArchmage',
                active: {
                  id: 'Metadata/Items/Gems/SpiritGemArchmage',
                  name: 'Archmage',
                  kind: 'spirit',
                  attribute: 'int',
                  spiritCost: 100,
                  requiredLevel: 58
                },
                supports: [],
                weaponSet: 'both',
                enabled: true
              }
            ]
          }
        ]
      })

      // Uncut Spirit Gem Level 8 should exclude Archmage (requiredLevel 58 -> Uncut Level 13)
      const lvl8 = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'spirit', level: 8, name: 'Uncut Spirit Gem' }),
        offlineSheet,
        { stepIndex: 0, lookup: offlineLookup }
      )
      expect(lvl8.inBuild).toBe(false)
      expect(lvl8.uncutRecommendations).toEqual([])

      // Uncut Spirit Gem Level 13 should recommend Archmage
      const lvl13 = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'spirit', level: 13, name: 'Uncut Spirit Gem' }),
        offlineSheet,
        { stepIndex: 0, lookup: offlineLookup }
      )
      expect(lvl13.inBuild).toBe(true)
      expect(lvl13.uncutRecommendations?.map((r) => r.name)).toEqual(['Archmage'])

      // Uncut Spirit Gem Level 20 should also recommend Archmage
      const lvl20 = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'spirit', level: 20, name: 'Uncut Spirit Gem' }),
        offlineSheet,
        { stepIndex: 0, lookup: offlineLookup }
      )
      expect(lvl20.inBuild).toBe(true)
      expect(lvl20.uncutRecommendations?.map((r) => r.name)).toEqual(['Archmage'])
    })
  })

  describe('Support Gems', () => {
    it('lists every active-step skill linking the support with weaponSet, socketIndex, and checked state', () => {
      const lookup = makeLookup()
      const sheet = makeSheet({ ascendancy: 'Stormweaver' })
      sheet.skillSteps[0].groups[1].supports.push({
        id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
        name: 'Arcane Tempo II',
        kind: 'support',
        attribute: 'int',
        tier: 2
      })

      const advice = adviseForGem(makeParsedSupportGem({ name: 'Arcane Tempo II' }), sheet, {
        stepIndex: 0,
        checkedGems: { '0:0:Metadata/Items/Gems/SupportGemArcaneTempoTwo': true },
        lookup
      })

      expect(advice.kind).toBe('support_gem')
      expect(advice.inBuild).toBe(true)
      expect(advice.usedBySkills).toEqual([
        {
          skillId: 'Metadata/Items/Gems/SkillGemArc',
          skillName: 'Arc',
          weaponSet: 1,
          checked: true,
          socketIndex: 1
        },
        {
          skillId: 'Metadata/Items/Gems/SkillGemOrbOfStorms',
          skillName: 'Orb of Storms',
          weaponSet: 2,
          checked: false,
          socketIndex: 2
        }
      ])
      expect(advice.warnings.some((w) => /Arcane Tempo II/i.test(w))).toBe(true)
    })

    it('notes future steps for a support gem not yet linked in active step, and marks unused supports inBuild: false', () => {
      const lookup = makeLookup()
      const sheet = makeSheet()
      sheet.skillSteps[1].groups[0].supports.push({
        id: 'Metadata/Items/Gems/SupportGemInspirationOne',
        name: 'Inspiration I',
        kind: 'support',
        attribute: 'int',
        tier: 1
      })

      const futureSupport = adviseForGem(makeParsedSupportGem({ name: 'Inspiration I' }), sheet, {
        stepIndex: 0,
        lookup
      })
      expect(futureSupport.inBuild).toBe(true)
      expect(futureSupport.headline).toContain('Used later in Level 65: Early Maps')
      expect(futureSupport.usedBySkills?.[0]?.skillName).toBe('Arc')

      const unusedSupport = adviseForGem(makeParsedSupportGem({ name: 'Brutality I' }), sheet, {
        stepIndex: 0,
        lookup
      })
      expect(unusedSupport.inBuild).toBe(false)
      expect(unusedSupport.usedBySkills).toEqual([])
    })

    it('recommends a separate ordinary support for the second skill without a conflict warning', () => {
      const sheet = makeSheet({ ascendancy: 'Assassin' })
      const groups = sheet.skillSteps[0].groups
      const support = groups[0].supports[0]
      support.reusableSupport = true
      groups[1].supports.push({ ...support })
      const opts = { lookup: makeLookup(), stepIndex: 0 }
      const copies = adviseForGem(makeParsedUncutGem({ uncutKind: 'support', level: 2 }), sheet, opts)
      expect(copies.uncutRecommendations?.filter(r => r.gemId === support.id)).toHaveLength(2)
      const skill = adviseForGem(makeParsedSkillGem({ name: 'Arc' }), sheet, opts)
      expect(skill.warnings.some(w => w.includes(support.name))).toBe(false)
      const gem = adviseForGem(makeParsedSupportGem({ name: support.name }), sheet, opts)
      expect(gem.warnings).toEqual([])
    })

    it('allows Gemling Legionnaire to receive an uncut support recommendation for a 2nd copy when the 1st copy is checked', () => {
      const lookup = makeLookup()
      const gemlingSheet = makeSheet({ className: 'Mercenary', ascendancy: 'Gemling Legionnaire' })
      gemlingSheet.skillSteps[0].groups[1].supports.push({
        id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo',
        name: 'Arcane Tempo II',
        kind: 'support',
        attribute: 'int',
        tier: 2
      })

      const advice = adviseForGem(
        makeParsedUncutGem({ uncutKind: 'support', level: 2 }),
        gemlingSheet,
        {
          stepIndex: 0,
          checkedGems: {
            '0:0:Metadata/Items/Gems/SupportGemArcaneTempoTwo': true
          },
          lookup
        }
      )

      const secondCopy = advice.uncutRecommendations?.find(
        (r) => r.name === 'Arcane Tempo II' && r.targetSkill === 'Orb of Storms'
      )
      expect(secondCopy).toBeDefined()
      expect(secondCopy?.checked).toBe(false)
      expect(secondCopy?.priority).toBe('secondary')
    })

    it('handles builds with no skill steps gracefully across all gem kinds', () => {
      const lookup = makeLookup()
      const emptySheet = makeSheet({ skillSteps: [] })

      expect(adviseForGem(makeParsedSkillGem(), emptySheet, { lookup }).inBuild).toBe(false)
      expect(adviseForGem(makeParsedSupportGem(), emptySheet, { lookup }).inBuild).toBe(false)
      expect(adviseForGem(makeParsedUncutGem(), emptySheet, { lookup }).inBuild).toBe(false)
    })
  })
})
