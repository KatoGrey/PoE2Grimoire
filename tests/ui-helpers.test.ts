import { describe, expect, it } from 'vitest'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'
import {
  countSupportOccurrencesInStep,
  detectStepDuplicateSupports,
  formatSignedDelta,
  getSheetGemCheckStatus,
  isEditableTarget,
  isGemChecked,
  planGroupGemToggleOps,
  planSheetGemToggleOps,
  planStepGemToggleOps,
  resolveOverlayBuildMeta,
  type GemToggleOp
} from '@r/lib/ui-helpers'

function applyOps(state: Record<string, boolean>, ops: GemToggleOp[]): Record<string, boolean> {
  const next = { ...state }
  for (const op of ops) {
    if (op.checked) next[op.key] = true
    else delete next[op.key]
  }
  return next
}

function makeSheet(ascendancy = 'Stormweaver'): Poe2BuildSheet {
  return {
    key: 'guide:test',
    title: 'Test Build',
    className: ascendancy === 'Gemling Legionnaire' ? 'Mercenary' : 'Sorceress',
    ascendancy,
    level: 85,
    variantIndex: 0,
    variantName: 'Endgame',
    variants: [{ index: 0, name: 'Endgame' }],
    lootfilterLinks: [],
    skillSteps: [
      {
        index: 0,
        name: 'Level 2: Clearfell',
        minLevel: 2,
        totalSpirit: 30,
        groups: [
          {
            id: '0:0:Spark',
            weaponSet: 'both',
            active: { id: 'Spark', name: 'Spark', kind: 'active', attribute: 'int' },
            supports: [
              { id: 'ArcaneTempo', name: 'Arcane Tempo', kind: 'support', attribute: 'int', tier: 1 },
              { id: 'Pierce', name: 'Pierce', kind: 'support', attribute: 'dex', tier: 1 }
            ]
          },
          {
            id: '0:1:OrbOfStorms',
            weaponSet: 'both',
            active: { id: 'OrbOfStorms', name: 'Orb of Storms', kind: 'active', attribute: 'int' },
            supports: [
              { id: 'ArcaneTempo', name: 'Arcane Tempo', kind: 'support', attribute: 'int', tier: 1 }
            ]
          }
        ]
      }
    ],
    duplicateSupports: {},
    rotations: [],
    gear: [],
    jewels: [],
    spiritBudget: { total: 100, reserved: 30 },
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

describe('isEditableTarget', () => {
  it('returns true for text-entry inputs, textarea, select, and contentEditable', () => {
    expect(isEditableTarget({ tagName: 'INPUT', type: 'text' })).toBe(true)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'search' })).toBe(true)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'url' })).toBe(true)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'number' })).toBe(true)
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true)
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true)
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
  })

  it('returns false for checkboxes, range sliders, radios, buttons, disabled/readonly inputs, and null', () => {
    expect(isEditableTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'radio' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'range' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'button' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'submit' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'reset' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'color' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'file' })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'text', disabled: true })).toBe(false)
    expect(isEditableTarget({ tagName: 'INPUT', type: 'text', readOnly: true })).toBe(false)
    expect(isEditableTarget({ tagName: 'BUTTON' })).toBe(false)
    expect(isEditableTarget({ tagName: 'DIV' })).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
  })
})

describe('gem check-off sync across SkillsView, PlanView, and Companion', () => {
  it('syncs per-group keys from Companion/SkillsView cleanly into PlanView check & uncheck', () => {
    const sheet = makeSheet('Stormweaver')
    let checkedGems: Record<string, boolean> = { '0:0:0:Spark': true }

    expect(getSheetGemCheckStatus(checkedGems, sheet, 'Spark', 0)).toEqual({
      checked: true,
      checkedCount: 1,
      totalCount: 1
    })

    // Unchecking from PlanView must clear the per-group key so SkillsView/Companion also uncheck
    const clearOps = planSheetGemToggleOps(checkedGems, sheet, 'Spark', false)
    checkedGems = applyOps(checkedGems, clearOps)
    expect(checkedGems).toEqual({})
    expect(
      isGemChecked(checkedGems, {
        variantIndex: 0,
        stepIndex: 0,
        groupIndex: 0,
        groupId: '0:0:Spark',
        gemId: 'Spark'
      })
    ).toBe(false)
  })

  it('tracks Gemling Legionnaire duplicate supports per group and stays synced with PlanView', () => {
    const sheet = makeSheet('Gemling Legionnaire')
    const step = sheet.skillSteps[0]
    expect(countSupportOccurrencesInStep(step, 'ArcaneTempo')).toBe(2)

    let checkedGems: Record<string, boolean> = {}
    const ref0 = { variantIndex: 0, stepIndex: 0, groupIndex: 0, groupId: '0:0:Spark', gemId: 'ArcaneTempo' }
    const ref1 = { variantIndex: 0, stepIndex: 0, groupIndex: 1, groupId: '0:1:OrbOfStorms', gemId: 'ArcaneTempo' }

    // 1. Check only Group 0 in SkillsView
    checkedGems = applyOps(checkedGems, planGroupGemToggleOps(checkedGems, sheet, ref0, true, true))
    expect(isGemChecked(checkedGems, ref0)).toBe(true)
    expect(isGemChecked(checkedGems, ref1)).toBe(false)
    expect(getSheetGemCheckStatus(checkedGems, sheet, 'ArcaneTempo', 0)).toEqual({
      checked: false,
      checkedCount: 1,
      totalCount: 2
    })

    // 2. Check Group 1 in SkillsView -> PlanView marks 2/2 checked
    checkedGems = applyOps(checkedGems, planGroupGemToggleOps(checkedGems, sheet, ref1, true, true))
    expect(getSheetGemCheckStatus(checkedGems, sheet, 'ArcaneTempo', 0)).toEqual({
      checked: true,
      checkedCount: 2,
      totalCount: 2
    })

    // 3. Uncheck from PlanView -> clears BOTH copies
    checkedGems = applyOps(checkedGems, planSheetGemToggleOps(checkedGems, sheet, 'ArcaneTempo', false))
    expect(isGemChecked(checkedGems, ref0)).toBe(false)
    expect(isGemChecked(checkedGems, ref1)).toBe(false)
    expect(getSheetGemCheckStatus(checkedGems, sheet, 'ArcaneTempo', 0)).toEqual({
      checked: false,
      checkedCount: 0,
      totalCount: 2
    })

    // 4. Check from PlanView -> checks both copies via variant key
    checkedGems = applyOps(checkedGems, planSheetGemToggleOps(checkedGems, sheet, 'ArcaneTempo', true))
    expect(isGemChecked(checkedGems, ref0)).toBe(true)
    expect(isGemChecked(checkedGems, ref1)).toBe(true)

    // 5. Uncheck ONLY Group 1 in SkillsView -> clears variant key and preserves Group 0
    checkedGems = applyOps(checkedGems, planGroupGemToggleOps(checkedGems, sheet, ref1, false, true))
    expect(isGemChecked(checkedGems, ref0)).toBe(true)
    expect(isGemChecked(checkedGems, ref1)).toBe(false)
    expect(getSheetGemCheckStatus(checkedGems, sheet, 'ArcaneTempo', 0)).toEqual({
      checked: false,
      checkedCount: 1,
      totalCount: 2
    })
  })

  it('respects Gemling Legionnaire 2-copy allowance in duplicate support detection', () => {
    const stormSheet = makeSheet('Stormweaver')
    const gemlingSheet = makeSheet('Gemling Legionnaire')

    expect(Object.keys(detectStepDuplicateSupports(stormSheet.skillSteps[0].groups, 'Stormweaver'))).toEqual([
      'arcanetempo'
    ])
    expect(
      Object.keys(detectStepDuplicateSupports(gemlingSheet.skillSteps[0].groups, 'Gemling Legionnaire'))
    ).toEqual([])
  })

  it('syncs Companion/Bubble planStepGemToggleOps cleanly with SkillsView & PlanView across steps', () => {
    const stormSheet = makeSheet('Stormweaver')
    const step = stormSheet.skillSteps[0]

    // Suppose an older step stored a per-group key and a legacy groupId key (`step:group:activeId:gemId`)
    // alongside variant 1 keys (both 2-part and 4-part) that must stay untouched
    let checkedGems: Record<string, boolean> = {
      '0:2:0:Pierce': true,
      '2:0:Spark:Pierce': true,
      '1:Pierce': true,
      '1:2:0:Pierce': true
    }

    const uncheckOps = planStepGemToggleOps(
      checkedGems,
      step,
      { variantIndex: 0, stepIndex: 0, groupIndex: 0, groupId: '0:0:Spark', gemId: 'Pierce' },
      false,
      false
    )
    checkedGems = applyOps(checkedGems, uncheckOps)

    // Variant 0 & legacy groupId keys cleared; Variant 1 (2-part and 4-part) untouched
    expect(checkedGems).toEqual({ '1:Pierce': true, '1:2:0:Pierce': true })

    // Checking from Companion/Bubble sets variant-level key so PlanView & SkillsView reflect checked
    const checkOps = planStepGemToggleOps(
      checkedGems,
      step,
      { variantIndex: 0, stepIndex: 0, groupIndex: 0, groupId: '0:0:Spark', gemId: 'Pierce' },
      true,
      false
    )
    checkedGems = applyOps(checkedGems, checkOps)
    expect(getSheetGemCheckStatus(checkedGems, stormSheet, 'Pierce', 0)).toEqual({
      checked: true,
      checkedCount: 1,
      totalCount: 1
    })

    // Gemling per-group uncheck from Companion preserves sibling group copy when broad key was set
    const gemlingSheet = makeSheet('Gemling Legionnaire')
    let gemlingChecked: Record<string, boolean> = { '0:ArcaneTempo': true }
    gemlingChecked = applyOps(
      gemlingChecked,
      planStepGemToggleOps(
        gemlingChecked,
        gemlingSheet.skillSteps[0],
        { variantIndex: 0, stepIndex: 0, groupIndex: 1, groupId: '0:1:OrbOfStorms', gemId: 'ArcaneTempo' },
        false,
        true
      )
    )
    expect(
      isGemChecked(gemlingChecked, {
        variantIndex: 0,
        stepIndex: 0,
        groupIndex: 0,
        groupId: '0:0:Spark',
        gemId: 'ArcaneTempo'
      })
    ).toBe(true)
    expect(
      isGemChecked(gemlingChecked, {
        variantIndex: 0,
        stepIndex: 0,
        groupIndex: 1,
        groupId: '0:1:OrbOfStorms',
        gemId: 'ArcaneTempo'
      })
    ).toBe(false)
  })

  it('resolves overlay build metadata and formats signed deltas cleanly', () => {
    const library: LibraryEntry[] = [
      {
        key: 'guide:spark',
        title: 'Spark Archmage',
        className: 'Sorceress',
        ascendancy: 'Stormweaver',
        tags: [],
        url: 'https://maxroll.gg/poe2/build-guides/spark',
        hasBuild: true,
        variants: [
          { index: 0, name: 'Campaign', ascendancy: 'Stormweaver' },
          { index: 1, name: 'Endgame', ascendancy: 'Gemling Legionnaire' }
        ],
        variant: 0,
        checkedGear: {},
        checkedGems: {},
        notes: '',
        addedAt: 1,
        capturedAt: 1
      }
    ]

    const followed = resolveOverlayBuildMeta(library, { key: 'guide:spark', variant: 1 }, 'guide:spark')
    expect(followed.variantIndex).toBe(1)
    expect(followed.ascendancy).toBe('Gemling Legionnaire')

    const byName = resolveOverlayBuildMeta(library, undefined, 'guide:spark', 'Endgame')
    expect(byName.variantIndex).toBe(1)

    expect(formatSignedDelta(18.4, '%')).toBe('+18%')
    expect(formatSignedDelta(-12, '%')).toBe('-12%')
    expect(formatSignedDelta(0)).toBe('0')
  })
})
