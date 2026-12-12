import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Library, sanitizeImportedDoc } from '../src/main/library'
import { importNativePlan } from '../src/main/build/native-import'
import { attachPlannerToGuide, guideFromLoaderData } from '../src/main/maxroll/capture'
import { Importer } from '../src/main/maxroll/importer'

vi.mock('../src/main/paths', () => ({ dataDir: () => { throw new Error('Expected an isolated library') } }))

const url = 'https://maxroll.gg/poe2/build-guides/example'
const key = 'guide:example'
const profile = (id: string) => ({
  id,
  name: 'Build ' + id,
  data: { items: {}, profiles: [{ name: 'Hidden', hidden: true }, { name: 'Act 1' }, { name: 'Maps' }] }
})
const post = { slug: 'example', title: 'Guide', category: 'Build Guides' }
const loader = (id: string, embedded?: string) => ({
  post: {
    ...post,
    gutenbergBlock: [{
      blockName: 'maxroll/planner-page',
      attributes: { link: 'https://maxroll.gg/poe2/planner/' + id + '#2' },
      plannerProfile: embedded ? profile(embedded) : undefined
    }]
  }
})
const old = guideFromLoaderData(loader('old123', 'old123'), url, 10)!
const pending = guideFromLoaderData(loader('new123'), url, 20)!

it('discards a stale embed while keeping the link’s visible variant for the matching response', async () => {
  const payload = loader('new123', 'old123')
  const captured = guideFromLoaderData(payload, url, 20)!
  expect(captured).toEqual(pending)
  expect(captured).toMatchObject({ plannerId: 'new123', defaultVariant: 1 })
  expect(captured.profile).toBeUndefined()
  expect(attachPlannerToGuide(captured, profile('old123'), 21)).toBe(captured)
  const requests: string[] = []
  const guide = await new Importer(async input => {
    requests.push(String(input))
    return String(input) === url
      ? new Response('<script>window.__remixContext = ' + JSON.stringify(payload) + ';</script>')
      : Response.json(profile('new123'))
  }).importUrl(url)
  expect(requests).toEqual([url, 'https://planners.maxroll.gg/profiles/poe2/new123'])
  expect(guide).toMatchObject({ plannerId: 'new123', profile: { id: 'new123' }, defaultVariant: 2 })
})

it('respects an explicit planner id on a block or post without a link', () => {
  const embedded = { plannerProfile: profile('old123') }
  for (const payload of [
    { ...post, ...embedded, plannerId: 'new123' },
    { ...post, gutenbergBlock: [{ ...embedded, attributes: { plannerId: 'new123' } }] }
  ]) {
    const guide = guideFromLoaderData({ post: payload }, url, 20)!
    expect(guide.plannerId).toBe('new123')
    expect(guide.profile).toBeUndefined()
  }
  expect(guideFromLoaderData({ post: { ...post, ...embedded } }, url, 20)).toMatchObject({
    plannerId: 'old123', profile: { id: 'old123' }
  })
})

const prefix = join(process.cwd(), 'tests', '.planner-identity-')
let dir: string
let library: Library
beforeEach(() => {
  dir = mkdtempSync(prefix)
  library = new Library(dir)
})
afterEach(() => {
  library.flush()
  if (dir.startsWith(prefix)) rmSync(dir, { recursive: true, force: true })
})

it.each(['add', 'capture', 'seen'] as const)('does not reuse a different planner during %s refresh', mode => {
  if (mode === 'seen') library.capture(old)
  else {
    library.add(old)
    library.patch(key, { notes: 'Keep me' })
    library.flush()
    library = new Library(dir)
  }
  if (mode === 'add') library.add(pending)
  else library.capture(pending)
  expect(library.doc(key)).toEqual(pending)
  expect(library.docsByPlannerId('old123')).toEqual([])
  expect(library.docsByPlannerId('new123')).toEqual([pending])
  if (mode !== 'seen') {
    expect(library.entry(key)).toMatchObject({ hasBuild: false, variants: [], notes: 'Keep me' })
    library.flush()
    library = new Library(dir)
    expect(library.doc(key)).toEqual(pending)
  }
  library.capture(attachPlannerToGuide(library.doc(key)!, profile('new123'), 21))
  expect(library.doc(key)).toMatchObject({ plannerId: 'new123', profile: { id: 'new123' }, defaultVariant: 2 })
  if (mode !== 'seen') expect(library.entry(key)?.variant).toBe(2)
})

it('preserves matching or unspecified references and checks profile.id for legacy documents', () => {
  library.add(old)
  library.capture({ ...pending, plannerId: undefined })
  expect(library.doc(key)).toMatchObject({ profile: old.profile, plannerId: 'old123', defaultVariant: 2 })
  library.add({ ...old, plannerId: undefined })
  library.capture({ ...pending, plannerId: 'old123' })
  expect(library.doc(key)).toMatchObject({ profile: old.profile, plannerId: 'old123', defaultVariant: 2 })
  library.add({ ...old, plannerId: undefined })
  library.capture(pending)
  expect(library.doc(key)).toEqual(pending)
})

it('recovers from a mixed identity saved by an older capture', () => {
  library.add({ ...old, plannerId: 'new123' })
  library.capture(pending)
  expect(library.doc(key)).toEqual(pending)
})

function reopen() {
  library.flush()
  library = new Library(dir)
}

it.each(['add', 'capture', 'delayed'] as const)(
  'keeps renamed guide progress separate across %s planner replacements and restarts',
  mode => {
    library.add(old)
    library.setVariant(key, 1)
    library.patch(key, {
      customName: 'Personal favourite', notes: 'Guide notes', passiveBonus: 3,
      passiveMarkers: { 1: 17 }, ascendancyMarkers: { 2: 23 }
    })
    library.setSkillStep(key, 0, 1)
    library.setSkillStep(key, 4, 2)
    library.toggleGear(key, 1, 'Boots', true)
    library.toggleGemChecked(key, '2:Spark', true)
    library.toggleQuest(key, 'idol', true)
    const guide = {
      customName: 'Personal favourite', notes: 'Guide notes', passiveBonus: 3,
      checkedQuests: { idol: true }
    }
    reopen()
    if (mode === 'delayed') {
      library.capture(pending)
      reopen()
      expect(library.entry(key)).toMatchObject({ ...guide, hasBuild: false, checkedGear: {}, checkedGems: {} })
      expect(library.entry(key)?.skillStep).toBeUndefined()
    }
    const next = { ...attachPlannerToGuide(pending, profile('new123'), 21), title: 'Updated guide' }
    library[mode === 'add' ? 'add' : 'capture'](next)
    expect(library.entry(key)).toMatchObject({
      ...guide, title: 'Updated guide', hasBuild: true, variant: 2, checkedGear: {}, checkedGems: {}
    })
    expect(library.entry(key)?.skillStepsByVariant).toBeUndefined()
    expect(library.entry(key)?.skillStep).toBeUndefined()
    expect(library.entry(key)?.passiveMarkers).toBeUndefined()
    expect(library.entry(key)?.ascendancyMarkers).toBeUndefined()
    library.setSkillStep(key, 1)
    library.toggleGear(key, 2, 'Ring', true)
    library.capture({ ...next, title: 'Renamed again' })
    reopen()
    library.capture({ ...old, profile: undefined })
    reopen()
    library.capture(old)
    expect(library.entry(key)).toMatchObject({
      ...guide, variant: 1, skillStep: 0, skillStepsByVariant: { 1: 0, 2: 4 },
      checkedGear: { '1:Boots': true }, checkedGems: { '2:Spark': true },
      passiveMarkers: { 1: 17 }, ascendancyMarkers: { 2: 23 }
    })
    expect(library.entry(key)?.checkedGear).not.toHaveProperty('2:Ring')
    library.add(next)
    expect(library.entry(key)).toMatchObject({ ...guide, variant: 2, skillStep: 1, checkedGear: { '2:Ring': true } })
    expect(library.entry(key)?.checkedGear).not.toHaveProperty('1:Boots')
  }
)

it('keeps inactive planner progress through a backup round trip and validates its fields', () => {
  library.add(old)
  library.setSkillStep(key, 3, 1)
  library.toggleGear(key, 1, 'Helm', true)
  library.capture(attachPlannerToGuide(pending, profile('new123'), 21))
  const backup = JSON.parse(JSON.stringify(library.doc(key)))
  expect(backup.plannerProgressById?.old123?.skillStepsByVariant).toEqual({ 1: 3 })
  const archived = backup.plannerProgressById.old123
  archived.notes = 'Unexpected notes'
  archived.skillStepsByVariant['2'] = -4
  archived.checkedGear['2:Boots'] = 'false'
  const restored = sanitizeImportedDoc(backup)!
  const other = new Library(join(dir, 'restore'))
  try {
    other.add(restored)
    other.patch(key, { notes: 'Current notes' })
    other.capture(old)
    expect(other.entry(key)?.notes).toBe('Current notes')
    expect(other.entry(key)?.checkedGear).toEqual({ '1:Helm': true })
    expect(other.entry(key)?.skillStepsByVariant).toEqual({ 1: 3 })
  } finally {
    other.flush()
  }
})

it('keeps a more complete native tree on a degraded re-import and accepts an improved mapping', () => {
  const code = JSON.stringify({
    name: 'Sparks', passives: ['ward1', 'ward2'], skills: ['Metadata/Items/Gems/SkillGemSpark']
  })
  const complete = { nodes: { 1: { skill_id: 'ward1' }, 2: { skill_id: 'ward2' } } }
  const partial = { nodes: { 1: { skill_id: 'ward1' } } }
  const initial = library.addNative(importNativePlan(code, partial, 10))
  library.patch(initial.doc.key, { notes: 'Keep my notes' })
  const upgraded = library.addNative(importNativePlan(code, complete, 20))
  expect(upgraded.mappedPassives).toBe(2)
  reopen()
  for (const tree of [partial, undefined]) {
    const saved = library.addNative(importNativePlan(code, tree, 30))
    expect(saved.warnings[0]).toMatch(/kept/i)
    expect(saved.mappedPassives).toBe(2)
    expect(saved.doc).toEqual(upgraded.doc)
    reopen()
    expect(library.doc(initial.doc.key)).toEqual(upgraded.doc)
    expect(library.entry(initial.doc.key)).toMatchObject({ capturedAt: 20, notes: 'Keep my notes' })
  }
})
