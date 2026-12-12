import { describe, expect, it } from 'vitest'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import {
  closestPreset,
  describeScreen,
  fitHudHeight,
  fitLayout,
  hudPosition,
  LAYOUT_PRESETS,
  panelRect,
  WIDE_PANEL_MAX,
  WIDE_PANEL_SHARE,
  widePanelRect
} from '@shared/layout'
import { PEEK_OPACITY_MAX, PEEK_OPACITY_MIN, peekWindowState } from '@shared/peek'
import { TAB_ORDER, tabForDigit } from '@shared/tabs'
import {
  GEAR_SLOT_KEYS,
  GEAR_SLOT_LABELS,
  type Poe2BuildSheet,
  type Poe2JewelItem,
  type Poe2PlannerProfile
} from '@shared/poe2-types'

describe('parseMaxrollPoe2Url', () => {
  it('parses PoE 2 build guide URLs', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide'))
      .toEqual({ kind: 'guide', slug: 'arc-stormweaver-build-guide' })
  })

  it('parses PoE 2 build guide URLs with www, trailing slash, query, or hash', () => {
    expect(parseMaxrollPoe2Url('https://www.maxroll.gg/poe2/build-guides/spark-archmage-guide/?utm=1#skills'))
      .toEqual({ kind: 'guide', slug: 'spark-archmage-guide' })
  })

  it('parses PoE 2 planner URLs without a variant hash', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/planner/ir20u90w'))
      .toEqual({ kind: 'planner', id: 'ir20u90w' })
  })

  it('parses PoE 2 planner URLs with a 1-based variant hash into a 0-based variant index', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/planner/ir20u90w#1'))
      .toEqual({ kind: 'planner', id: 'ir20u90w', variant: 0 })
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/planner/ir20u90w#2'))
      .toEqual({ kind: 'planner', id: 'ir20u90w', variant: 1 })
  })

  it('ignores non-positive or non-numeric planner hashes', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/planner/ir20u90w#0'))
      .toEqual({ kind: 'planner', id: 'ir20u90w' })
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/planner/ir20u90w#notes'))
      .toEqual({ kind: 'planner', id: 'ir20u90w' })
  })

  it('returns kind other for other maxroll.gg/poe2 URLs', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/build-guides'))
      .toEqual({ kind: 'other', url: 'https://maxroll.gg/poe2/build-guides' })
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe2/tierlists/leveling-tier-list'))
      .toEqual({ kind: 'other', url: 'https://maxroll.gg/poe2/tierlists/leveling-tier-list' })
  })

  it('rejects D4, PoE 1, non-Maxroll, non-HTTP, and invalid URLs', () => {
    expect(parseMaxrollPoe2Url('https://maxroll.gg/d4/build-guides/foo')).toBeNull()
    expect(parseMaxrollPoe2Url('https://maxroll.gg/d4/planner/abc123')).toBeNull()
    expect(parseMaxrollPoe2Url('https://maxroll.gg/poe/build-guides/foo')).toBeNull()
    expect(parseMaxrollPoe2Url('https://maxroll.gg/')).toBeNull()
    expect(parseMaxrollPoe2Url('https://example.com/poe2/planner/abc')).toBeNull()
    expect(parseMaxrollPoe2Url('ftp://maxroll.gg/poe2/planner/abc')).toBeNull()
    expect(parseMaxrollPoe2Url('not a url')).toBeNull()
    expect(parseMaxrollPoe2Url('')).toBeNull()
  })
})

describe('layout helpers', () => {
  it('fits comfortable panel width and UI scale for standard and ultrawide displays', () => {
    const fhd = fitLayout(1920, 1080, 1)
    expect(fhd.panelWidth).toBeGreaterThanOrEqual(420)
    expect(fhd.uiScale).toBeGreaterThanOrEqual(0.9)
    expect(fhd.uiScale).toBeLessThanOrEqual(1.4)

    const uw = fitLayout(3440, 1440, 1)
    expect(uw.panelWidth).toBeLessThanOrEqual(Math.round(3440 * 0.24))
    expect(uw.uiScale).toBe(1)
  })

  it('finds the closest layout preset by aspect ratio and height', () => {
    expect(closestPreset(1920, 1080).id).toBe('1080p')
    expect(closestPreset(3440, 1440).id).toBe('uw1440')
    expect(closestPreset(3840, 2160).id).toBe('4k')
    expect(LAYOUT_PRESETS.length).toBeGreaterThanOrEqual(8)
  })

  it('computes docked panel and wide panel rectangles within the work area', () => {
    const area = { x: 0, y: 0, width: 2560, height: 1440 }
    const right = panelRect(area, { width: 560, dock: 'right', gapTop: 0.05, gapBottom: 0.05 })
    expect(right.x).toBe(2560 - 560)
    expect(right.width).toBe(560)
    expect(right.y).toBe(Math.round(1440 * 0.05))

    const left = panelRect(area, { width: 560, dock: 'left', gapTop: 0, gapBottom: 0 })
    expect(left.x).toBe(0)
    expect(left.height).toBe(1440)

    const wide = widePanelRect(area, { width: 560, dock: 'right', gapTop: 0, gapBottom: 0 })
    expect(wide.width).toBe(Math.round(Math.min(WIDE_PANEL_MAX, area.width * WIDE_PANEL_SHARE)))
    expect(wide.x).toBe(area.width - wide.width)
  })

  it('positions HUD anchors and clamps HUD height inside the work area', () => {
    const area = { x: 0, y: 0, width: 1920, height: 1080 }
    const custom = hudPosition(area, 'custom', { width: 320, height: 200 }, { x: 120, y: 240 })
    expect(custom).toEqual({ x: 120, y: 240 })

    const right = hudPosition(area, 'right', { width: 320, height: 200 })
    expect(right.x).toBeLessThan(area.width - 320)

    const fitted = fitHudHeight(area, 950, 500)
    expect(fitted.y + fitted.height).toBeLessThanOrEqual(area.height)
    expect(describeScreen(2560, 1440, 1.25)).toBe('2560×1440 at 125%')
    expect(describeScreen(1920, 1080, 1)).toBe('1920×1080')
  })
})

describe('peekWindowState', () => {
  it('stays inactive when hidden, in window mode, or peek is disabled', () => {
    expect(peekWindowState({
      visible: false, overlay: true, peek: true, keyHeld: false, keyboardHeld: false, peekOpacity: 0.55
    })).toEqual({ active: false, ignoreMouse: false, opacity: null })

    expect(peekWindowState({
      visible: true, overlay: false, peek: true, keyHeld: false, keyboardHeld: false, peekOpacity: 0.55
    })).toEqual({ active: false, ignoreMouse: false, opacity: null })

    expect(peekWindowState({
      visible: true, overlay: true, peek: false, keyHeld: false, keyboardHeld: false, peekOpacity: 0.55
    })).toEqual({ active: false, ignoreMouse: false, opacity: null })
  })

  it('enables click-through and clamps opacity while peeking without key held', () => {
    expect(peekWindowState({
      visible: true, overlay: true, peek: true, keyHeld: false, keyboardHeld: false, peekOpacity: 0.55
    })).toEqual({ active: true, ignoreMouse: true, opacity: 0.55 })

    expect(peekWindowState({
      visible: true, overlay: true, peek: true, keyHeld: false, keyboardHeld: false, peekOpacity: 0.05
    })).toEqual({ active: true, ignoreMouse: true, opacity: PEEK_OPACITY_MIN })

    expect(peekWindowState({
      visible: true, overlay: true, peek: true, keyHeld: false, keyboardHeld: false, peekOpacity: 2
    })).toEqual({ active: true, ignoreMouse: true, opacity: PEEK_OPACITY_MAX })

    expect(peekWindowState({
      visible: true, overlay: true, peek: true, keyHeld: false, keyboardHeld: false, peekOpacity: Number.NaN
    })).toEqual({ active: true, ignoreMouse: true, opacity: 0.55 })
  })

  it('restores full opacity and click interactivity when peek key or keyboard is held', () => {
    expect(peekWindowState({
      visible: true, overlay: true, peek: true, keyHeld: true, keyboardHeld: false, peekOpacity: 0.55
    })).toEqual({ active: true, ignoreMouse: false, opacity: 1 })

    expect(peekWindowState({
      visible: true, overlay: true, peek: true, keyHeld: false, keyboardHeld: true, peekOpacity: 0.55
    })).toEqual({ active: true, ignoreMouse: false, opacity: 1 })
  })
})

describe('tabs', () => {
  it('maps digits 1..4 to TAB_ORDER and rejects invalid keys', () => {
    expect(TAB_ORDER).toEqual(['library', 'build', 'guide', 'browse'])
    expect(tabForDigit('1')).toBe('library')
    expect(tabForDigit('2')).toBe('build')
    expect(tabForDigit('3')).toBe('guide')
    expect(tabForDigit('4')).toBe('browse')
    expect(tabForDigit('5')).toBe('home')
    expect(tabForDigit('9')).toBe('stash')
    expect(tabForDigit('0')).toBeUndefined()
    expect(tabForDigit('a')).toBeUndefined()
  })
})

describe('poe2-types schema contracts', () => {
  it('constructs Poe2BuildSheet jewels cleanly with Poe2JewelItem without equipment-slot casts', () => {
    const jewel: Poe2JewelItem = {
      slot: 'Jewel',
      slotLabel: 'Jewel Socket',
      nodeId: 2491,
      itemId: '42',
      name: 'Prism of Belief',
      baseType: 'Diamond',
      rarity: 'unique',
      implicits: [],
      explicits: ['+3 to Level of all Arc Skills'],
      enchants: [],
      runes: [],
      sockets: 0,
      priority: { required: [], optional: [] }
    }
    const jewels: Poe2BuildSheet['jewels'] = [jewel]
    expect(jewels[0].slot).toBe('Jewel')
    expect(jewels[0].nodeId).toBe(2491)
    expect(GEAR_SLOT_KEYS).toHaveLength(17)
    for (const slot of GEAR_SLOT_KEYS) {
      expect(GEAR_SLOT_LABELS[slot]).toBeTruthy()
    }
  })

  it('accepts live Maxroll PoE 2 planner payloads with numeric item/jewel IDs, bitmask flags, and priority rank', () => {
    const profile: Poe2PlannerProfile = {
      id: 'ir20u90w',
      name: 'Arc Stormweaver',
      data: {
        items: {
          '101': { id: 101, base: 'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20', flags: 5, rarity: 2 },
          '202': { id: 202, base: 'Metadata/Items/Jewels/JewelInt', flags: 0, rarity: 3 }
        },
        profiles: [
          {
            name: 'Endgame',
            equipment: {
              variants: [
                {
                  items: { Weapon: 101, Helm: '102' },
                  priority: {
                    Weapon: {
                      required: [{ id: 'spell_damage', rank: 1, min: 100 }],
                      optional: [{ id: 'cast_speed', rank: 2 }]
                    }
                  }
                }
              ]
            },
            passives: {
              variants: [
                {
                  jewels: { '2491': 202 }
                }
              ]
            }
          }
        ]
      }
    }
    expect(profile.data.items['101'].flags).toBe(5)
    expect(profile.data.profiles[0].equipment?.variants?.[0].items?.Weapon).toBe(101)
    expect(profile.data.profiles[0].passives?.variants?.[0].jewels?.['2491']).toBe(202)
  })
})
