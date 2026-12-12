import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { countEntryChecklist } from '@r/lib/ui-helpers'
import { HudPinCard } from '@r/hud/Hud'
import { buildPin, pinnedBuildSheets } from '@shared/hud-pins'
import type { GuideDoc } from '@shared/types'
import { Library } from '../src/main/library'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { importNativePlan } from '../src/main/build/native-import'
import { createGameDataLookup } from '../src/main/gamedata/lookup'

vi.mock('../src/main/paths', () => ({ dataDir: () => { throw Error('Expected an isolated Library') } }))

const key = 'guide:stages'
const doc: GuideDoc = {
  key, title: 'Stages', source: 'import', tags: [], toc: [], url: '', capturedAt: 1,
  profile: {
    id: 'stages', name: 'Stages',
    data: {
      items: {
        pair: { name: 'Early boots', explicits: ['+38 to maximum Life'] },
        another: { name: 'Late boots', explicits: ['+79 to maximum Life'] },
        ring: { name: 'Gold Ring' },
        copy: { name: 'Gold Ring', icon: 'art-only-change' }
      },
      profiles: [
        {
          name: 'Campaign',
          equipment: { variants: [
            { name: 'Level 1–19', items: { Boots: 'pair', Ring: 'ring' } },
            { name: 'Level 20+', items: { Boots: 'another', Ring: 'copy' } }
          ] },
          skills: { steps: [
            { name: 'Level 1–19', skills: [
              { gems: ['Disabled'], enabled: false },
              { gems: ['Spark', 'Tempo'] }
            ] },
            { name: 'Level 20+', skills: [{ gems: ['Arc'] }] }
          ] }
        },
        { name: 'Private', hidden: true },
        { name: 'Alt', equipment: { items: { Boots: 'another' } } }
      ]
    }
  }
}
const lookup = createGameDataLookup({})
const sheet = (level = 10, variant = 0, guide = doc) => buildPoe2Sheet(guide, variant, lookup, level)
const target = (level: number, slot: string, variant = 0, guide = doc) =>
  sheet(level, variant, guide).gear.find((item) => item.slot === slot)!.targetId
const prefix = join(process.cwd(), 'tests', '.gear-progress-')
let dir: string
let library: Library
const entry = () => library.entry(key)!
const count = (level: number) => countEntryChecklist(entry(), sheet(level, entry().variant), level)
const reload = () => {
  library.flush()
  library = new Library(dir)
}
beforeEach(() => {
  dir = mkdtempSync(prefix)
  library = new Library(dir)
  library.add(doc)
})
afterEach(() => {
  library.flush()
  if (dir.startsWith(prefix)) rmSync(dir, { recursive: true, force: true })
})

it('checks distinct targets within a slot and retains unchanged items through a level transition', () => {
  library.toggleGear(key, 0, 'Boots', true, target(19, 'Boots'))
  library.toggleGear(key, 0, 'Ring', true, target(19, 'Ring'))
  expect(count(19)).toMatchObject({ gearTotal: 2, gearChecked: 2 })
  expect(count(20)).toMatchObject({ gearTotal: 2, gearChecked: 1 })
  library.toggleGear(key, 0, 'Boots', true, target(20, 'Boots'))
  library.toggleGear(key, 0, 'Boots', false, target(19, 'Boots'))
  reload()
  expect(count(20).gearChecked).toBe(2)
  expect(count(19).gearChecked).toBe(1)
})

it('keeps checks scoped to the selected profile and slot, even when two targets match', () => {
  library.toggleGear(key, 0, 'Boots', true, target(20, 'Boots'))
  library.setVariant(key, 2)
  expect(count(20)).toMatchObject({ gearTotal: 1, gearChecked: 0 })
  library.toggleGear(key, 2, 'Boots', true, target(20, 'Boots', 2))
  library.setVariant(key, 0)
  library.toggleGear(key, 0, 'Boots', false, target(20, 'Boots'))
  expect(count(20).gearChecked).toBe(0)
  library.setVariant(key, 2)
  expect(count(20).gearChecked).toBe(1)
})

it('keeps an unchanged item with a new reference, and reopens reused ids with different requirements', () => {
  expect(target(10, 'Ring')).toBeTruthy()
  expect(target(10, 'Ring')).toBe(target(20, 'Ring'))
  const update = structuredClone(doc)
  update.profile!.data.items.pair.explicits = ['+120 to maximum Life']
  expect(target(10, 'Boots')).not.toBe(target(10, 'Boots', 0, update))
  const reset = structuredClone(doc)
  reset.profile!.data.profiles[0].equipment!.variants![0].priority = { Boots: { required: ['Movement Speed'] } }
  expect(target(10, 'Boots')).not.toBe(target(10, 'Boots', 0, reset))
})

it('treats priority-only slots as gear goals and skips empty planner slots', () => {
  const guide = structuredClone(doc)
  const stages = guide.profile!.data.profiles[0].equipment!.variants!
  stages[0].priority = { Belt: { required: ['Fire Resistance'] } }
  stages[1].priority = { Belt: { required: ['Cold Resistance'] } }
  const belt = target(5, 'Belt', 0, guide)
  expect(belt).toBeTruthy()
  expect(target(8, 'Helm', 0, guide)).toBeUndefined()
  library.toggleGear(key, 0, 'Belt', true, belt)
  const counts = (level: number) => countEntryChecklist(entry(), sheet(level, 0, guide), level)
  expect(counts(5)).toMatchObject({ gearTotal: 3, gearChecked: 1 })
  expect(counts(22)).toMatchObject({ gearTotal: 3, gearChecked: 0 })
  const [card] = pinnedBuildSheets([buildPin('gear', key, 0)], () => sheet(22, 0, guide))
  expect(card.gear).toHaveLength(3)
  expect(card.gear.find((g) => g.slot === 'Belt')).toMatchObject({
    targetId: target(22, 'Belt', 0, guide), priorities: ['Cold Resistance']
  })
})

it('distinguishes native goals with the same short name but different stat hints', () => {
  const { doc: native } = importNativePlan(JSON.stringify({
    name: 'Boots', inventory_slots: [
      { inventory_id: 'Boots1', additional_text: 'Speed boots\n10% movement speed', level_interval: [1, 19] },
      { inventory_id: 'Boots1', additional_text: 'Speed boots\n25% movement speed', level_interval: 20 }
    ]
  }), {})
  library.add(native)
  const early = target(19, 'Boots', 0, native)
  const late = target(20, 'Boots', 0, native)
  expect(early).toBeTruthy()
  expect(late).toBeTruthy()
  expect(early).not.toBe(late)
  library.toggleGear(native.key, 0, 'Boots', true, early)
  expect(countEntryChecklist(library.entry(native.key)!, sheet(20, 0, native), 20).gearChecked).toBe(0)
})

it('migrates old slot-only checks at the saved level once, preserving unavailable entries', () => {
  library.toggleGear(key, 0, 'Boots', true)
  library.toggleGear(key, 0, 'Ring', true)
  library.toggleGear(key, 2, 'Boots', true)
  library.toggleGear(key, 2, 'Belt', true)
  reload()
  const resolve = vi.fn((_key: string, v: number) => sheet(10, v))
  library.migrateGearChecks(resolve)
  expect(resolve).toHaveBeenCalledTimes(2)
  expect(entry().checkedGear['2:Belt']).toBe(true)
  expect(count(10).gearChecked).toBe(2)
  reload()
  library.migrateGearChecks((_key, v) => sheet(28, v))
  expect(count(28).gearChecked).toBe(1)
  library.setVariant(key, 2)
  expect(count(28).gearChecked).toBe(1)
})

it('keeps checks through backup import and ignores malformed slots, ids or values', () => {
  const boot = target(10, 'Boots')
  library.toggleGear(key, 0, 'Boots', true, boot)
  const backup = JSON.parse(JSON.stringify(entry().checkedGear))
  library.toggleGear(key, 0, 'Boots', false, boot)
  library.restoreGearChecks(key, { ...backup, '0:Belt': 'false', '0:unknown': true,
    '0:Boots': true, '0:Boots:bad': true, '1.5:Ring': true, '0:Ring': false })
  expect(entry().checkedGear).toEqual(backup)
  expect(count(10).gearChecked).toBe(1)
  expect(count(20).gearChecked).toBe(0)
})

it('binds older renderer toggles to their current target once the resolver is available', () => {
  library.migrateGearChecks((_key, v) => sheet(12, v))
  library.toggleGear(key, 0, 'Boots', true)
  expect(count(12).gearChecked).toBe(1)
  expect(count(21).gearChecked).toBe(0)
  library.toggleGear(key, 0, 'Boots', false)
  expect(count(12).gearChecked).toBe(0)
})

it('renders the right remaining target on a pinned profile while browsing a different one', () => {
  library.toggleGear(key, 0, 'Boots', true, target(10, 'Boots'))
  library.setVariant(key, 2)
  const pin = buildPin('gear', key, 0)
  const render = (level: number) => renderToStaticMarkup(createElement(HudPinCard, {
    pin, entry: entry(), builds: pinnedBuildSheets([pin], (_key, v) => sheet(level, v)),
    charLevel: level, unlocked: false, onUnpin: () => {}
  }))
  expect(render(10)).toContain('1/2 left')
  expect(render(20)).toContain('Late boots')
  expect(render(20)).toContain('2/2 left')
})

it('counts the manual or level-selected step, preserving original indices around disabled groups', () => {
  library.toggleGemChecked(key, '0:0:1:Spark', true)
  library.toggleGemChecked(key, '0:0:1:Tempo', true)
  expect(count(10)).toMatchObject({ gemsChecked: 2, gemsTotal: 2, gemStep: 'Level 1–19' })
  expect(count(20)).toMatchObject({ gemsChecked: 0, gemsTotal: 1 })
  library.setSkillStep(key, 0)
  expect(count(20)).toMatchObject({ gemsChecked: 2, gemsTotal: 2 })
  library.setSkillStep(key, 99)
  expect(count(10)).toMatchObject({ gemsChecked: 2, gemsTotal: 2 })
})

it('labels the gear stage separately from pinned skills and never estimates missing totals', () => {
  library.setSkillStep(key, 0)
  const expected = sheet(20)
  expect(count(20)).toMatchObject({ gearStage: expected.gearStage, gemStep: expected.skillSteps[0].name })
  expect(countEntryChecklist(entry(), null, 20)).toEqual({
    gearChecked: 0, gearTotal: 0, gemsChecked: 0, gemsTotal: 0
  })
  expect(countEntryChecklist(entry(), sheet(20, 2), 20).gearTotal).toBe(0)
})
