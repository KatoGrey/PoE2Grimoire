import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import {
  buildPin,
  distinctPins,
  pinnedBuildSheets,
  samePin,
  upsertPin,
  type HudBuildSheet
} from '@shared/hud-pins'
import { DEFAULT_SETTINGS, type GuideDoc, type LibraryEntry, type Pin } from '@shared/types'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import { HudPinCard } from '@r/hud/Hud'
import { poe2 } from '@r/lib/bridge'
import { toggleHudPin } from '@r/lib/toggle-pin'

const lookup = createGameDataLookup({})
const key = 'guide:first'
const doc: GuideDoc = {
  key,
  url: '',
  title: 'The Guide',
  capturedAt: 10,
  source: 'import',
  tags: [],
  toc: [],
  profile: {
    id: 'first',
    name: 'The Guide',
    data: {
      items: { one: { name: 'Early boots' }, two: { name: 'Late boots' } },
      profiles: [
        { name: 'Starter', equipment: { items: { Boots: 'one' } } },
        { name: 'Hidden', hidden: true },
        { name: 'Endgame', equipment: { items: { Boots: 'two' } } }
      ]
    }
  }
}
const entry: LibraryEntry = {
  key,
  title: doc.title,
  customName: 'Frost build',
  url: '',
  tags: [],
  hasBuild: true,
  variants: [
    { index: 0, name: 'Starter' },
    { index: 2, name: 'Endgame' }
  ],
  variant: 0,
  skillStep: 0,
  checkedGear: { '0:Boots': true },
  checkedGems: { '2:1:0:tempo': true },
  checkedQuests: {},
  addedAt: 1,
  capturedAt: 10,
  notes: 'Bring a cold charm.'
}
function sheet(guideKey: string, variant: number): Poe2BuildSheet {
  const built = buildPoe2Sheet({ ...doc, key: guideKey }, variant, lookup)
  built.questRewards = [
    { id: 'idol', act: 'Act 1', quest: 'Lost Idol', choice: '', reward: 'Cold resistance' }
  ]
  built.skillSteps = ['Levelling', 'Maps'].map((name, index) => ({
    index,
    name,
    minLevel: index ? 60 : 1,
    totalSpirit: 0,
    groups: [
      {
        id: 'group',
        weaponSet: 'both',
        active: {
          name: index ? 'Ice Nova' : 'Frostbolt',
          id: 'skill',
          kind: 'active',
          attribute: 'int',
          description: 'Large gem description'
        },
        supports: [{ name: 'Arcane Tempo', id: 'tempo', kind: 'support', attribute: 'int' }]
      }
    ]
  }))
  return built
}
const gear = buildPin('gear', key, 2)
const skills = buildPin('skills', key, 2)
const quests = buildPin('quests', key, 2)
const notes = buildPin('mynotes', key, 2)
const legacy: Pin = { id: 'gear-home-' + key, kind: 'gear', guideKey: key, variant: 2 }
const journey: Pin = { id: 'live-journey', kind: 'journey' }
const text: Pin = { id: 'note', kind: 'text', guideKey: key, title: 'Copied', body: 'Copied text' }
const market: Pin = {
  id: 'market',
  kind: 'market',
  league: 'Standard',
  category: 'Currency',
  watch: ['divine']
}
const all = pinnedBuildSheets([gear, skills, quests], sheet)
function render(
  pin: React.ComponentProps<typeof HudPinCard>['pin'],
  builds: HudBuildSheet[] = all,
  libraryEntry: LibraryEntry | null = entry
) {
  return renderToStaticMarkup(
    createElement(HudPinCard, {
      pin,
      builds,
      entry: libraryEntry ?? undefined,
      charLevel: 74,
      unlocked: true,
      onUnpin: () => {}
    })
  )
}
afterEach(() => vi.restoreAllMocks())

it('deduplicates old Home and Build ids by content and preserves other variants, notes and fixed skill steps', () => {
  expect(gear.id).toBe('gear:guide:first:2')
  expect(samePin(gear, legacy)).toBe(true)
  const other = buildPin('gear', key, 0)
  const fixed: Pin = { kind: 'skills', guideKey: key, variant: 2, id: 'older', stepIndex: 0 }
  const pins = [legacy, other, market, text, skills, fixed, journey]
  const saved = structuredClone(pins)
  expect(upsertPin(pins, gear)).toEqual([other, market, text, skills, fixed, journey, gear])
  expect(upsertPin([legacy, other, gear], journey)).toEqual([other, gear, journey])
  expect(distinctPins([...pins, gear])).toEqual([other, market, text, skills, fixed, journey, gear])
  expect(upsertPin([market], { ...market, watch: ['chaos'] })).toEqual([{ ...market, watch: ['chaos'] }])
  expect(samePin(notes, buildPin('mynotes', key, 0))).toBe(true)
  expect(pins).toEqual(saved)
})

it('collects only requested compact data once per guide and variant, never rewriting cached sheets', () => {
  const other = buildPin('gear', key, 0)
  const second = buildPin('skills', 'guide:second', 2)
  const cache = sheet(key, 2)
  const before = structuredClone(cache)
  const resolve = vi.fn((k: string, v: number) => (k === key && v === 2 ? cache : sheet(k, v)))
  const builds = pinnedBuildSheets(
    [gear, skills, quests, legacy, market, text, notes, other, journey, second],
    resolve
  )
  expect(resolve.mock.calls).toEqual([
    [key, 2],
    [key, 0],
    ['guide:second', 2]
  ])
  expect(builds).toHaveLength(3)
  expect(builds[0].gear.map((g) => g.name)).toEqual(['Late boots'])
  expect(builds[1].gear.map((g) => g.name)).toEqual(['Early boots'])
  expect(builds[1].skillSteps).toEqual([])
  expect(builds[2].gear).toEqual([])
  expect(builds[2].questRewards).toEqual([])
  expect(JSON.stringify(builds)).not.toMatch(/Large gem description|shoppingList|passivesSummary/)
  expect(cache).toEqual(before)
  expect(
    pinnedBuildSheets([journey, notes, text, market], () => {
      throw Error('No lookup needed')
    })
  ).toEqual([])
})

it('rejects deleted, malformed, clamped and mismatched references rather than substituting another build', () => {
  expect(pinnedBuildSheets([buildPin('gear',key,1)],sheet)).toEqual([])
  expect(pinnedBuildSheets([buildPin('gear',key,0)],()=>({...sheet(key,0),variants:[]}))).toEqual([])
  expect(pinnedBuildSheets([gear], () => null)).toEqual([])
  expect(pinnedBuildSheets([gear], () => sheet('another', 2))).toEqual([])
  expect(pinnedBuildSheets([buildPin('gear', key, 13)], sheet)).toEqual([])
  const read = vi.fn(sheet)
  expect(
    pinnedBuildSheets(
      [buildPin('gear', key, -1), buildPin('skills', key, NaN), buildPin('quests', '', 0)],
      read
    )
  ).toEqual([])
  expect(read).not.toHaveBeenCalled()
  const missing = render(gear, all, null)
  expect(missing).toMatch(/no longer|not in/i)
  expect(missing).toContain('Unpin')
  expect(missing).not.toContain('Late boots')
  expect(render(gear, pinnedBuildSheets([buildPin('gear', key, 0)], sheet))).toMatch(/unavailable/)
  expect(render(text, [], null)).toContain('Copied text')
  expect(render(notes, [], null)).not.toContain(entry.notes)
})

it('shows inactive variants without using library selection or invoking build IPC', () => {
  const invoke = vi.spyOn(poe2, 'invoke')
  const html = render(gear)
  expect(html).toContain('Frost build')
  expect(html).toContain('Endgame')
  expect(html).toContain('Late boots')
  expect(html).not.toContain('Early boots')
  expect(html).toContain('1/1 left')
  expect(render(gear, all, { ...entry, checkedGear: { '2:Boots': true } })).toContain('All build gear')
  const skill = render(skills)
  expect(skill).toContain('Ice Nova')
  expect(skill).toContain('hud-sup-tag checked')
  expect(skill).toContain('Arcane Tempo')
  expect(skill).not.toContain('Frostbolt')
  expect(render(skills, all, { ...entry, variant: 2 })).toContain('Frostbolt')
  expect(render({ kind: 'skills', guideKey: key, id: 'fixed', variant: 2, stepIndex: 0 })).toContain(
    'Frostbolt'
  )
  expect(render(quests)).toContain('Cold resistance')
  expect(render(quests, all, { ...entry, checkedQuests: { idol: true } })).toContain('All permanent quest')
  expect(render(notes)).toContain(entry.notes)
  expect(invoke).not.toHaveBeenCalled()
})

it('retains original group indices when an earlier skill is disabled', () => {
  const built = sheet(key, 2)
  const groups = built.skillSteps[1].groups
  groups.unshift({ ...groups[0], id: 'skip', enabled: false })
  const cards = pinnedBuildSheets([skills], () => built)
  expect(render(skills, cards)).toContain('hud-sup-tag missing')
  const progressed = { ...entry, checkedGems: { '2:1:1:tempo': true } }
  expect(render(skills, cards, progressed)).toContain('hud-sup-tag checked')
})

it('distinguishes empty targets, missing steps and completed checklists', () => {
  const empty = pinnedBuildSheets([skills, gear, quests], () => ({
    ...sheet(key, 2),
    skillSteps: [],
    gear: [],
    questRewards: []
  }))
  expect(render(gear, empty)).toContain('No gear targets')
  expect(render(skills, empty)).toContain('No skill links')
  expect(render(quests, empty)).toContain('No permanent campaign')
  const unavailable = render({ kind: 'skills', id: 'invalid', guideKey: key, variant: 2, stepIndex: 19 })
  expect(unavailable).toMatch(/step.*unavailable/)
  expect(unavailable).not.toContain('Ice Nova')
})

it('uses identical toggle semantics from either view, preserving existing unrelated pins and user settings', async () => {
  const invoke = vi.spyOn(poe2, 'invoke').mockResolvedValue(undefined)
  const settings = { ...DEFAULT_SETTINGS, hud: { ...DEFAULT_SETTINGS.hud, enabled: false } }
  const state = { settings, pins: [market, legacy, gear, journey], hudOn: false }
  const before = structuredClone(state)
  await toggleHudPin(state, gear)
  expect(invoke.mock.calls).toEqual([['pins:set', [market, journey]]])
  invoke.mockClear()
  await toggleHudPin(state, skills)
  expect(invoke.mock.calls).toEqual([
    ['pins:add', skills],
    ['hud:toggle'],
    ['settings:patch', { hud: { ...settings.hud, enabled: true } }]
  ])
  expect(state).toEqual(before)
})
