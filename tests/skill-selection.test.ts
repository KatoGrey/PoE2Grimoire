import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { manualSkillStep, validManualStep } from '@shared/skill-selection'
import type { GuideDoc, LibraryEntry } from '@shared/types'
import { Library } from '../src/main/library'

vi.mock('../src/main/paths', () => ({ dataDir: () => { throw new Error('Expected an isolated library') } }))

let dir: string
let library: Library
const key = 'guide:demo'
const doc: GuideDoc = {
  key, title: 'Demo', source: 'import', url: '', tags: [], toc: [], capturedAt: 1,
  profile: {
    id: 'demo', name: 'Demo',
    data: { items: {}, profiles: [{ name: 'Campaign' }, { name: 'Hidden', hidden: true }, { name: 'Endgame' }] }
  }
}
const entry = () => library.entry(key)!
const prefix = join(process.cwd(), 'tests', '.skill-selection-')
beforeEach(() => {
  dir = mkdtempSync(prefix)
  library = new Library(dir)
  library.add(doc)
})
afterEach(() => {
  library.flush()
  if (dir.startsWith(prefix)) rmSync(dir, { recursive: true, force: true })
})

function reload(patch?: Partial<LibraryEntry>) {
  library.flush()
  if (patch) {
    const path = join(dir, 'library.json')
    const [stored] = JSON.parse(readFileSync(path, 'utf8'))
    writeFileSync(path, JSON.stringify([{ ...stored, ...patch }]))
  }
  library = new Library(dir)
}

it('ignores saved steps missing from a refreshed variant without discarding the preference', () => {
  reload({ variant: 0, skillStep: 0, skillStepsByVariant: { 0: 0, 2: 3 } })
  expect(validManualStep(entry(), 0, 1)).toBe(0)
  expect(validManualStep(entry(), 2, 2)).toBeUndefined()
  expect(validManualStep(entry(), 2, 3)).toBeUndefined()
  expect(validManualStep(entry(), 2, 4)).toBe(3)
  expect(manualSkillStep(entry(), 2)).toBe(3)
})

it('validates legacy step bounds against the requested variant and requires a real step count', () => {
  const legacy = { variant: 2, skillStep: 1 }
  expect(validManualStep(legacy, 2, 2)).toBe(1)
  expect(validManualStep(legacy, 2, 1)).toBeUndefined()
  expect(validManualStep(legacy, 0, 2)).toBeUndefined()
  expect(validManualStep(undefined, 2, 2)).toBeUndefined()
  for (const total of [-1, 0, 2.5, NaN, Infinity]) {
    expect(validManualStep(legacy, 2, total)).toBeUndefined()
  }
})

it('migrates the original manual step on first switch, including step zero and noncontiguous variants', () => {
  reload({ skillStep: 0 })
  expect(entry().skillStepsByVariant).toBeUndefined()
  expect(manualSkillStep(entry(), 0)).toBe(0)
  expect(manualSkillStep(entry(), 2)).toBeUndefined()
  expect(manualSkillStep(undefined, 0)).toBeUndefined()
  library.setVariant(key, 2)
  expect(entry().skillStep).toBeUndefined()
  expect(entry().skillStepsByVariant).toEqual({ 0: 0 })
  library.setSkillStep(key, 3)
  reload()
  expect(entry()).toMatchObject({ variant: 2, skillStep: 3, skillStepsByVariant: { 0: 0, 2: 3 } })
  expect(manualSkillStep(entry(), 0)).toBe(0)
  expect(manualSkillStep(entry(), 2)).toBe(3)
  library.setVariant(key, 0)
  expect(entry().skillStep).toBe(0)
  library.setSkillStep(key, null)
  expect(entry().skillStep).toBeUndefined()
  expect(entry().skillStepsByVariant).toEqual({ 2: 3 })
  library.setVariant(key, 2)
  expect(entry().skillStep).toBe(3)
})

it('updates or clears a followed variant without moving the selected variant or changing its mirror', () => {
  reload({ variant: 2, skillStep: 3 })
  library.setSkillStep(key, 0, 0)
  expect(entry()).toMatchObject({ variant: 2, skillStep: 3, skillStepsByVariant: { 0: 0, 2: 3 } })
  library.setSkillStep(key, null, 0)
  reload()
  expect(entry()).toMatchObject({ variant: 2, skillStep: 3, skillStepsByVariant: { 2: 3 } })
  library.setVariant(key, 0)
  expect(entry().skillStep).toBeUndefined()
})

it('saves the old variant before a guide refresh switches to another visible variant', () => {
  reload({ variant: 2, skillStep: 2 })
  library.capture({ ...doc, capturedAt: 2, profile: {
    ...doc.profile!, data: { items: {}, profiles: [{ name: 'Campaign' }] }
  } })
  expect(entry().variant).toBe(0)
  expect(entry().skillStep).toBeUndefined()
  library.add(doc)
  library.setVariant(key, 2)
  expect(entry().skillStep).toBe(2)
})

it('handles backup patches with a manual step and a per-variant map in one update', () => {
  library.patch(key, { variant: 2, skillStep: 3, skillStepsByVariant: { 0: 1, 2: 3 } })
  library.patch(key, { notes: 'Keep' })
  library.setVariant(key, 0)
  expect(entry()).toMatchObject({ variant: 0, skillStep: 1, notes: 'Keep' })
  library.patch(key, { variant: 2 })
  expect(entry().skillStep).toBe(3)
  library.patch(key, { skillStep: undefined })
  reload()
  expect(entry().skillStep).toBeUndefined()
  expect(entry().skillStepsByVariant).toEqual({ 0: 1 })
})

it('rejects malformed selections and cannot overwrite a valid step by targeting a hidden or absent variant', () => {
  reload({ variant: 2, skillStepsByVariant: { 2: 0, 0: -3, '-1': 2, '05': 4, bad: 6 } as Record<number, number> })
  expect(entry().skillStepsByVariant).toEqual({ 2: 0 })
  expect(entry().skillStep).toBe(0)
  for (const variant of [-1, 1, 3, NaN, Infinity, 2.1]) library.setSkillStep(key, 7, variant)
  library.setSkillStep(key, NaN)
  expect(entry()).toMatchObject({ variant: 2, skillStep: 0, skillStepsByVariant: { 2: 0 } })
})

it('does not attach a hidden profile’s old selection to the visible fallback on load or import', () => {
  reload({ variant: 1, skillStep: 4 })
  expect(entry().variant).toBe(0)
  expect(entry().skillStep).toBeUndefined()
  expect(entry().skillStepsByVariant).toEqual({ 1: 4 })
  library.patch(key, { variant: 1, skillStep: 2 })
  expect(entry().variant).toBe(0)
  expect(entry().skillStep).toBeUndefined()
  expect(entry().skillStepsByVariant).toEqual({ 1: 2 })
})
