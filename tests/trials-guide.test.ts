import { describe, expect, it } from 'vitest'
import {
  buildTrialHudPinText,
  gradeTrialsForBuild
} from '@shared/trials-guide'
import type { Poe2BuildSheet } from '@shared/poe2-types'

function makeSheet(overrides: Partial<Poe2BuildSheet>): Poe2BuildSheet {
  return {
    key: 'guide:test',
    title: 'Test Build',
    className: 'Sorceress',
    level: 90,
    variantIndex: 0,
    variantName: 'Endgame',
    variants: [{ index: 0, name: 'Endgame' }],
    lootfilterLinks: [],
    skillSteps: [],
    duplicateSupports: {},
    rotations: [],
    gear: [],
    jewels: [],
    spiritBudget: { total: 100, reserved: 60 },
    passivesSummary: {
      totalPoints: 90,
      ascendancyPoints: 8,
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

const ciStormweaver = makeSheet({
  title: 'Spark CI Stormweaver',
  className: 'Sorceress',
  ascendancy: 'Stormweaver',
  passivesSummary: {
    totalPoints: 95,
    ascendancyPoints: 8,
    weaponSet1Points: 0,
    weaponSet2Points: 0,
    keystones: ['Chaos Inoculation', 'Mind Over Matter'],
    notables: ['Patient Barrier'],
    attributePicks: { str: 0, dex: 0, int: 25 }
  },
  skillSteps: [
    {
      index: 0,
      name: 'Endgame',
      totalSpirit: 100,
      groups: [
        {
          id: '0:0:Spark',
          weaponSet: 'both',
          active: { id: 'Spark', name: 'Spark', kind: 'active', attribute: 'int', tags: ['Spell', 'Lightning'] },
          supports: []
        }
      ]
    }
  ]
})

const evasionAssassin = makeSheet({
  title: 'Poison Bow Assassin',
  className: 'Ranger',
  ascendancy: 'Deadeye',
  passivesSummary: {
    totalPoints: 90,
    ascendancyPoints: 8,
    weaponSet1Points: 0,
    weaponSet2Points: 0,
    keystones: ['Acrobatics'],
    notables: ['Blur'],
    attributePicks: { str: 0, dex: 25, int: 0 }
  },
  skillSteps: [
    {
      index: 0,
      name: 'Endgame',
      totalSpirit: 60,
      groups: [
        {
          id: '0:0:LA',
          weaponSet: 'both',
          active: { id: 'LA', name: 'Lightning Arrow', kind: 'active', attribute: 'dex', tags: ['Attack', 'Bow', 'Lightning'] },
          supports: []
        }
      ]
    }
  ]
})

const armourWarrior = makeSheet({
  title: 'Sunder Slam Titan',
  className: 'Warrior',
  ascendancy: 'Titan',
  passivesSummary: {
    totalPoints: 90,
    ascendancyPoints: 8,
    weaponSet1Points: 0,
    weaponSet2Points: 0,
    keystones: ["Giant's Blood", 'Unwavering Stance'],
    notables: ['Unstoppable Barrier'],
    attributePicks: { str: 30, dex: 0, int: 0 }
  },
  skillSteps: [
    {
      index: 0,
      name: 'Endgame',
      totalSpirit: 60,
      groups: [
        {
          id: '0:0:Sunder',
          weaponSet: 'both',
          active: { id: 'Sunder', name: 'Sunder', kind: 'active', attribute: 'str', tags: ['Attack', 'Melee', 'Slam', 'Physical'] },
          supports: []
        }
      ]
    }
  ]
})

describe('gradeTrialsForBuild — build-aware Sekhemas & Trial of Chaos grading', () => {
  it('grades ES/CI hazards (Hollow Effigy, Hungry Fangs, Reduced Recovery) as Run-Killers for ES/CI Stormweaver while Reduced Armour is safe', () => {
    const entries = gradeTrialsForBuild(ciStormweaver)
    const byId = new Map(entries.map((e) => [e.id, e]))

    expect(byId.get('sek-hollow-effigy')?.grade).toBe('killer')
    expect(byId.get('sek-hungry-fangs')?.grade).toBe('killer')
    expect(byId.get('sek-reduced-recovery')?.grade).toBe('killer')
    expect(byId.get('sek-glass-shard')?.grade).toBe('killer')
    expect(byId.get('sek-reduced-armour')?.grade).toBe('safe')
    expect(byId.get('sek-reduced-evasion')?.grade).toBe('safe')
    // Chaos Inoculation makes Chaos Clouds in Trial of Chaos completely safe!
    expect(byId.get('chaos-clouds')?.grade).toBe('safe')
    // CI + MoM/Mana caster still needs Mana Flasks -> Unquenchable Thirst must stay caution!
    expect(byId.get('sek-unquenchable-thirst')?.grade).toBe('caution')
  })

  it('marks Unquenchable Thirst safe only for CI builds that do not rely on Mana / MoM', () => {
    const ciBloodMagic = makeSheet({
      title: 'CI Blood Magic',
      className: 'Witch',
      passivesSummary: {
        totalPoints: 90,
        ascendancyPoints: 8,
        weaponSet1Points: 0,
        weaponSet2Points: 0,
        keystones: ['Chaos Inoculation', 'Blood Magic'],
        notables: [],
        attributePicks: { str: 0, dex: 0, int: 20 }
      }
    })
    const entries = gradeTrialsForBuild(ciBloodMagic)
    const byId = new Map(entries.map((e) => [e.id, e]))
    expect(byId.get('sek-unquenchable-thirst')?.grade).toBe('safe')
  })

  it('grades Reduced Evasion / Blind as Run-Killer for Evasion builds while Hollow Effigy & Reduced Armour are safe', () => {
    const entries = gradeTrialsForBuild(evasionAssassin)
    const byId = new Map(entries.map((e) => [e.id, e]))

    expect(byId.get('sek-reduced-evasion')?.grade).toBe('killer')
    expect(byId.get('sek-hollow-effigy')?.grade).toBe('safe')
    expect(byId.get('sek-reduced-armour')?.grade).toBe('safe')
  })

  it('grades Reduced Armour and Melee Chaos mods (Volatile Fiends, Armour Break, Ruin) as Run-Killers for Armour Warrior', () => {
    const entries = gradeTrialsForBuild(armourWarrior)
    const byId = new Map(entries.map((e) => [e.id, e]))

    expect(byId.get('sek-reduced-armour')?.grade).toBe('killer')
    expect(byId.get('sek-hollow-effigy')?.grade).toBe('safe')
    expect(byId.get('chaos-armour-break')?.grade).toBe('killer')
    expect(byId.get('chaos-volatile-fiends')?.grade).toBe('killer')
    expect(byId.get('chaos-ruin')?.grade).toBe('killer')
  })

  it('includes both Sekhemas (Afflictions, Boons, Rooms, Relics) and Trial of Chaos entries even without an active build', () => {
    const entries = gradeTrialsForBuild(null)
    const sekhemas = entries.filter((e) => e.trial === 'sekhemas')
    const chaos = entries.filter((e) => e.trial === 'chaos')

    expect(sekhemas.length).toBeGreaterThanOrEqual(15)
    expect(chaos.length).toBeGreaterThanOrEqual(8)
    expect(sekhemas.some((e) => e.grade === 'boon')).toBe(true)
    expect(sekhemas.some((e) => e.category === 'Room Priority')).toBe(true)
    expect(sekhemas.some((e) => e.category === 'Relic Priority')).toBe(true)

    const byId = new Map(entries.map((e) => [e.id, e]))
    expect(byId.get('chaos-armour-break')?.grade).toBe('caution')
    expect(byId.get('chaos-armour-break')?.buildNote.toLowerCase()).not.toContain('your build relies')
    expect(byId.get('chaos-resistant-monsters')?.grade).toBe('caution')
    expect(byId.get('chaos-resistant-monsters')?.buildNote.toLowerCase()).not.toContain('free modifier for physical')
  })
})

describe('buildTrialHudPinText — compact F7 HUD pin formatter', () => {
  it('formats top build-specific Run-Killers cleanly for HUD pinning within pin body limits', () => {
    const entries = gradeTrialsForBuild(ciStormweaver)
    const pin = buildTrialHudPinText(entries, 'sekhemas', 6)

    expect(pin.title).toContain('Sekhemas')
    expect(pin.body).toContain('Hollow Effigy')
    expect(pin.body.length).toBeLessThanOrEqual(600)
    expect(pin.body.split('\n').length).toBeLessThanOrEqual(6)

    const chaosPin = buildTrialHudPinText(entries, 'chaos', 5)
    expect(chaosPin.title).toContain('Chaos')
    expect(chaosPin.body.length).toBeGreaterThan(10)
    expect(chaosPin.body.length).toBeLessThanOrEqual(600)
  })
})
