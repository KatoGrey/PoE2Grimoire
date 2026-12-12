import { describe, expect, it } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { cycleHoverInlay } from '../src/main/settings'
import { InlayControls } from '../src/renderer/src/components/InlayControls'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type AppState, type GuideDoc } from '../src/shared/types'

describe('Maxroll art', () => {
  const lookup = createGameDataLookup({
    data: {
      icons: { '2dart/skillicons': ['a', 'strike'], 'gems/new': ['support'], daggers: ['knife'] },
      active_skills: {
        strikeSkill: { icon: '2dart/skillicons/strike', description: 'Deal [Physical|Physical damage].' }
      },
      granted_effects: { strikeEffect: { active_skill: 'strikeSkill' } },
      items: {
        strike: {
          name: 'Strike',
          item_class: 'Active Skill Gem',
          skill_gem: { effects: [{ granted_effect: 'strikeEffect' }] }
        },
        support: {
          name: 'Impact',
          item_class: 'Support Skill Gem',
          visual_identity: { dds_file: 'gems/new/support' }
        },
        knife: { name: 'Knife', visual_identity: { dds_file: 'daggers/knife' } }
      }
    }
  })
  it('uses linked active skill art and inventory tile zero', () => {
    expect(lookup.gemById('strike').icon).toMatch(/2dart\.skillicons\.webp.*#tile=1$/)
    expect(lookup.gemById('strike').description).toBe('Deal Physical damage.')
    expect(lookup.gemById('support').icon).toMatch(/gems\.new\.webp.*#tile=0$/)
    expect(lookup.itemBase('knife').icon).toMatch(/daggers\.webp.*#tile=0$/)
  })
  it('brings slot advice into equipment hovers', () => {
    const doc = {
      key: 'key',
      title: 'Test',
      profile: {
        data: {
          items: { 1: { base: 'knife' } },
          profiles: [
            {
              equipment: {
                variants: [
                  {
                    items: { Weapon: 1 },
                    slotMetadata: {
                      Weapon: { notes: { root: { children: [{ children: [{ text: 'Try attack speed.' }] }] } } }
                    }
                  }
                ]
              }
            }
          ]
        }
      }
    } as unknown as GuideDoc
    expect(buildPoe2Sheet(doc, 0, lookup).gear.find((x) => x.slot === 'Weapon')?.notes).toBe('Try attack speed.')
  })
})

describe('InlayControls and hover mode cycling', () => {
  it('cycles hover cleanly Off -> Auto -> Shift+F8 -> Off so upgraders can reach Auto in one flow', () => {
    const off = { ...DEFAULT_SETTINGS.inlay, hover: false, autoHover: false }
    const s1 = cycleHoverInlay(off)
    expect(s1).toMatchObject({ hover: true, autoHover: true })
    const s2 = cycleHoverInlay(s1)
    expect(s2).toMatchObject({ hover: true, autoHover: false })
    const s3 = cycleHoverInlay(s2)
    expect(s3).toMatchObject({ hover: false, autoHover: false })

    // v0.5.0 upgrader (hover: true, autoHover: false) -> Off -> Auto
    const upgrader = { ...DEFAULT_SETTINGS.inlay, hover: true, autoHover: false }
    const next1 = cycleHoverInlay(upgrader)
    expect(next1.hover).toBe(false)
    const next2 = cycleHoverInlay(next1)
    expect(next2).toMatchObject({ hover: true, autoHover: true })
  })

  it('aligns InlayControls display strictly with Boolean(settings.inlay.autoHover)', () => {
    const baseState: AppState = {
      fullscreen: false,
      recentChecks: [],
      settings: DEFAULT_SETTINGS,
      library: [],
      tab: 'home',
      buildSubTab: 'gear',
      game: { running: false, foreground: false },
      codexVisible: true,
      codexFocused: true,
      pins: [],
      hudOn: true,
      gameData: { ready: false, kinds: {} },
      hotkeyErrors: [],
      ee2: { detected: false, config: null, conflicts: [] },
      companion: { visible: false, mode: 'skills', stepIndex: 0, totalSteps: 0, checkedGems: {}, duplicateSupports: {} },
      displays: [],
      appVersion: '0.6.0',
      character: DEFAULT_CHARACTER
    }

    // autoHover: undefined with hover: true must show Shift+F8 (matching inlays.ts!), NOT Auto
    const htmlLegacy = renderToStaticMarkup(
      h(InlayControls, {
        state: { ...baseState, settings: { ...DEFAULT_SETTINGS, inlay: { ...DEFAULT_SETTINGS.inlay, hover: true, autoHover: undefined } } }
      })
    )
    expect(htmlLegacy).toContain('Shift+F8')
    expect(htmlLegacy).not.toContain('hover-auto')

    const htmlAuto = renderToStaticMarkup(
      h(InlayControls, {
        state: { ...baseState, settings: { ...DEFAULT_SETTINGS, inlay: { ...DEFAULT_SETTINGS.inlay, hover: true, autoHover: true } } }
      })
    )
    expect(htmlAuto).toContain('hover-auto')
    expect(htmlAuto).toContain('Auto')

    const htmlOff = renderToStaticMarkup(
      h(InlayControls, {
        state: { ...baseState, settings: { ...DEFAULT_SETTINGS, inlay: { ...DEFAULT_SETTINGS.inlay, hover: false, autoHover: true } } }
      })
    )
    expect(htmlOff).toContain('Off')
    expect(htmlOff).not.toContain('hover-auto')
  })
})
