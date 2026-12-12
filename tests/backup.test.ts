import { describe, expect, it } from 'vitest'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type Character, type Pin } from '@shared/types'
import { portableCharacter, portableSettings, restorePins } from '../src/main/backup'
import { patchSettings } from '../src/main/settings'
import { parsePoe2Clipboard } from '../src/main/poe2/clipboard-parser'

const guides = [
  {
    key: 'guide:one',
    variants: [
      { index: 2, name: 'Endgame' },
      { index: 5, name: 'Mapping' }
    ]
  },
  { key: 'guide:notes', variants: [] }
]
const guideKey = guides[0].key
const skills: Pin = { kind: 'skills', id: 'skills:guide:one:2', guideKey, variant: 2, stepIndex: 0 }
const note: Pin = { kind: 'text', id: 'note', title: 'Reminder', body: 'Farm\nthen craft' }
const market: Pin = {
  kind: 'market',
  id: 'live-market',
  league: 'Standard',
  category: 'Currency',
  watch: ['exalted', 'divine']
}

describe('HUD pin restore', () => {
  it('round-trips every pin shape and keeps the sparse planner index, step zero and personal notes', () => {
    const pins: Pin[] = [
      skills,
      { kind: 'gear', id: 'gear', guideKey, variant: 5 },
      { kind: 'quests', id: 'quests', guideKey, variant: 2 },
      { kind: 'mynotes', id: 'notes', guideKey: 'guide:notes' },
      note,
      { ...note, id: 'other', guideKey, body: 'Only on this guide' },
      { kind: 'route', id: 'live-route' },
      { kind: 'play', id: 'live-play' },
      { kind: 'journey', id: 'live-journey' },
      market
    ]
    const raw = pins.map((pin) => ({ ...pin, extra: { ignored: true } }))
    const restored = restorePins(raw, guides)
    expect(restored).toEqual(pins)
    expect(restorePins(raw, guides, restored)).toEqual(pins)
    expect(raw[0].extra).toBeDefined()
  })

  it('preserves local cards over conflicting IDs, equivalent legacy build cards and live singletons', () => {
    const local = [note, skills, market]
    const imported = [
      { ...note, body: 'Overwrite?' },
      { ...skills, id: 'old-home-id' },
      { ...market, id: 'market-old', watch: ['other'] },
      { id: 'old-route', kind: 'route' },
      { id: 'another', kind: 'route' }
    ]
    const result = restorePins(imported, guides, local)
    expect(result).toEqual([...local, { id: 'live-route', kind: 'route' }])
    expect(local).toEqual([note, skills, market])
    expect(restorePins(imported, guides, result)).toEqual(result)
    expect(restorePins(undefined, guides, local)).toEqual(local)
  })

  it('rejects bad kinds, missing guides, unknown variants, bad step numbers and unsafe market subscriptions', () => {
    expect(
      restorePins(
        [
          null,
          false,
          3,
          {},
          { id: 'bad', kind: 'future' },
          { ...skills, id: ' ' },
          { ...skills, guideKey: 'missing' },
          { ...skills, variant: 0 },
          { ...skills, variant: 2.5 },
          { ...skills, stepIndex: -1 },
          { ...skills, stepIndex: NaN },
          { ...skills, stepIndex: '0' },
          { kind: 'mynotes', guideKey: 'missing', id: 'notes' },
          { ...note, body: [] },
          { ...note, title: {} },
          { ...market, league: 'Other|League' },
          { ...market, league: '\n' },
          { ...market, category: '__proto__' },
          { ...market, category: 'Future' },
          { ...market, watch: [{}] },
          { ...market, watch: [] },
          { ...market, watch: 'exalted' }
        ],
        guides
      )
    ).toEqual([])
    expect(restorePins({}, guides)).toEqual([])
    // Removing a guide in the app also preserves its independent text cards.
    expect(restorePins([{ ...note, guideKey: 'deleted' }], guides)).toEqual([note])
  })

  it('bounds the HUD and deduplicates watch rows, preserving complete variant IDs', () => {
    const watch = ['ring|Iron Ring|Fire', 'b', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(restorePins([{ ...market, watch }], guides)).toEqual([
      { ...market, watch: ['ring|Iron Ring|Fire', 'b', 'c', 'd', 'e', 'f'] }
    ])
    const many = Array.from({ length: 20 }, (_, i) => ({ ...note, id: String(i), body: 'Note ' + i }))
    expect(restorePins(many, guides, [skills])).toEqual([skills, ...many.slice(0, 11)])
    expect(restorePins(many, guides, [skills], 2)).toEqual([skills, many[0]])
  })

  it('cannot re-use a local card ID by changing its type or aliasing a live singleton', () => {
    expect(
      restorePins(
        [
          { kind: 'journey', id: note.id },
          { ...market, id: note.id }
        ],
        guides,
        [note]
      )
    ).toEqual([note])
    expect(restorePins([{ ...note, id: 'live-market' }, market], guides)).toEqual([market])
  })
})

describe('portable appearance', () => {
  it('applies only explicit display options, leaving all activation, access and device settings local', () => {
    const style = {
      accent: 'vaal',
      colorAid: true,
      reduceMotion: true,
      panelWidth: 700,
      panelOpacity: 0.91,
      uiScale: 1.2,
      peekOpacity: 0.4,
      fadeWhilePlaying: 0.8
    }
    const backup = {
      ...DEFAULT_SETTINGS,
      ...style,
      geForceNow: true,
      geForceNowBrowser: true,
      startWithWindows: true,
      importer: true,
      display: '7',
      windowBounds: { x: 5, y: 5, width: 400, height: 900 },
      journey: { enabled: true, path: 'local-file' },
      ee2: { watchClipboard: true, customConfigPath: 'other-path' },
      hotkeys: { toggleCodex: 'F9' },
      companion: { enabled: true, x: 5 },
      hud: { enabled: true, y: 17 },
      inlay: { hover: true, autoHover: true },
      autoUpdate: true,
      unknown: 'extra'
    }
    const patch = portableSettings(backup)
    expect(patch).toEqual(style)
    expect(portableSettings(patch)).toEqual(style)
    const local = patchSettings(DEFAULT_SETTINGS, {
      inlay: { ...DEFAULT_SETTINGS.inlay, hover: false },
      ee2: { ...DEFAULT_SETTINGS.ee2, watchClipboard: false }
    })
    expect(patchSettings(local, patch)).toEqual({ ...local, ...style })
  })

  it('skips malformed or out-of-range values rather than overwriting local choices', () => {
    for (const value of [
      null,
      0,
      [],
      'vaal',
      {
        accent: 'future',
        reduceMotion: 1,
        uiScale: NaN,
        panelWidth: 1200,
        panelOpacity: Infinity,
        peekOpacity: -1,
        fadeWhilePlaying: '1'
      }
    ])
      expect(portableSettings(value)).toEqual({})
    expect(portableSettings({ reduceMotion: false })).toEqual({ reduceMotion: false })
  })
})

const raw =
  'Item Class: Rings\nRarity: Rare\nStorm Loop\nIron Ring\n--------\nItem Level: 72\n--------\n+20% to Fire Resistance'
const ring = parsePoe2Clipboard(raw)
if (ring?.kind !== 'equipment') throw new Error('Invalid fixture')
const character: Character = {
  ...DEFAULT_CHARACTER,
  name: 'Ash',
  className: 'Witch',
  ascendancy: 'Infernalist',
  league: 'Standard',
  level: 73,
  equipped: { Ring2: ring },
  spirit: { total: 200, reserved: 75, manual: true },
  attributes: { str: 35, dex: 80, int: 123 },
  resistances: { fire: 75, cold: 71, lightning: 34, chaos: -12 },
  followingKey: guideKey,
  followingVariant: 5,
  updatedAt: 1700000000000
}

describe('portable character', () => {
  it('round-trips trusted stats and reparses saved gear instead of trusting mutable derived data', () => {
    const rawCharacter = JSON.parse(JSON.stringify(character))
    rawCharacter.equipped.Ring2.explicits = null
    rawCharacter.equipped.Ring2.resistances = { fire: 9876 }
    rawCharacter.equipped.Ring2.slotCandidates = ['Weapon']
    rawCharacter.equipped.Ring2.rawExtra = 'ignore'
    rawCharacter.extra = true
    rawCharacter.attributes.bad = true
    const restored = portableCharacter(rawCharacter, guides)
    expect(restored).toEqual(character)
    expect(restored?.equipped.Ring2).not.toBe(rawCharacter.equipped.Ring2)
    expect(rawCharacter.equipped.Ring2.explicits).toBeNull()
    expect(
      portableCharacter({ ...character, spirit: { total: 0, reserved: 0, manual: false } }, guides)?.spirit
        .manual
    ).toBe(false)
  })

  it('drops malformed, mismatched, non-equipment and unknown slots without losing a valid ring', () => {
    const equipped = {
      Ring2: { raw },
      Weapon: { raw },
      Ring: { raw: raw + '\n' + raw },
      Boots: { raw: {} },
      BodyArmour: { kind: 'equipment', raw: 'not a copied item', explicits: [] },
      Charm1: {
        raw: 'Item Class: Stackable Currency\nRarity: Currency\nDivine Orb\n--------\nStack Size: 1/10'
      },
      Unknown: ring,
      Helm: null
    }
    expect(portableCharacter({ ...character, equipped }, guides)?.equipped).toEqual({ Ring2: ring })
  })

  it('accepts only equipment rarities and safe numeric values from reparsed records', () => {
    const equipped = {
      Ring: { raw: raw.replace('Rare', 'constructor') },
      Ring2: { raw: raw.replace('+20% to Fire Resistance', '+9999999999999999999 to Intelligence') }
    }
    expect(portableCharacter({ ...character, equipped }, guides)?.equipped).toEqual({})
  })

  it('never restores an orphaned follow and leaves stale variants unselected', () => {
    const orphan = portableCharacter(character, [])
    expect(orphan?.followingKey).toBeUndefined()
    expect(orphan?.followingVariant).toBeUndefined()
    expect(portableCharacter({ ...character, followingVariant: 3 }, guides)?.followingVariant).toBeUndefined()
  })

  it('does not replace a character from a malformed record and strips invalid nested fields', () => {
    for (const bad of [undefined, null, [], {}, { name: 'Missing level' }, { ...character, level: '9' }])
      expect(portableCharacter(bad, guides)).toBeUndefined()
    const clean = portableCharacter(
      {
        ...character,
        spirit: { manual: true, total: Infinity, reserved: -1 },
        resistances: [],
        equipped: 'bad',
        attributes: { str: -3, dex: '4', int: NaN },
        league: {},
        updatedAt: Infinity
      },
      guides
    )
    expect(clean?.spirit).toEqual(DEFAULT_CHARACTER.spirit)
    expect(clean?.resistances).toEqual(DEFAULT_CHARACTER.resistances)
    expect(clean?.attributes).toEqual(DEFAULT_CHARACTER.attributes)
    expect(clean?.equipped).toEqual({})
    expect(clean?.league).toBeUndefined()
    expect(clean?.updatedAt).toBeUndefined()
  })
})

it('keeps validated sheet totals and entry time on private character restore', () => {
  const value = portableCharacter({ ...DEFAULT_CHARACTER, playerStats:{fire:0, dex:76, cold:-12, armor:-400}, statsAt:12345 },guides)
  expect(value?.playerStats).toEqual({fire:0,dex:76,cold:-12})
  expect(value?.statsAt).toBe(12345)
  expect(portableCharacter({...DEFAULT_CHARACTER,playerStats:{dex:-5},statsAt:12},guides)?.statsAt).toBeUndefined()
})
