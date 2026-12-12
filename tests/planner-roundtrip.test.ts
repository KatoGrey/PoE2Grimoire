import { expect, it } from 'vitest'
import { importNativePlan } from '../src/main/build/native-import'
import { makeNativePlan, parseNativePlan } from '../src/main/build/native-planner'
import { buildPassiveTreeView } from '../src/main/build/passive-tree'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import type { Poe2PlannerVariant } from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'

const nodes = {
  1: { skill_id: 'attack_speed25', x: 1, y: 1 },
  2: { skill_id: 'dexterity5', x: 2, y: 2 },
  3: { skill_id: 'ward1', x: 3, y: 3 }
}
const tree = {
  passive_tree: { nodes },
  passive_skills: {
    attack_speed25: { name: 'Attack Damage' },
    dexterity5: { name: 'Attribute', variant_type: 'GenericAttribute' },
    ward1: { name: 'Ward' }
  }
}
const spark = 'Metadata/Items/Gems/SkillGemSpark'
const support = 'Metadata/Items/Gem/SupportGemFastForward'
const lookup = createGameDataLookup({ tree })

function guide(data: Partial<Poe2PlannerVariant>): GuideDoc {
  return {
    key: 'planner:demo',
    title: 'Demo',
    tags: [],
    toc: [],
    capturedAt: 12,
    source: 'page',
    url: 'https://maxroll.gg/poe2/planner/demo#1',
    profile: {
      id: 'demo',
      name: 'Demo',
      data: {
        profiles: [{ name: 'First' }, { name: 'Draft', hidden: true }, { name: 'Leveling', ...data }],
        items: { a: { name: 'Dagger' }, b: { name: 'Staff' }, c: { name: 'Longbow' } }
      }
    }
  }
}
function exportGuide(doc: GuideDoc) {
  return makeNativePlan(doc, buildPoe2Sheet(doc, 2, lookup, 5), tree, lookup)
}

it('preserves allocation order after the start of a path changes, including a shared weapon-set suffix', () => {
  const plan = exportGuide(guide({
    passives: { variants: [
      { name: 'Level 1', history: [1, { id: 2, set: 2 }] },
      { name: 'Level 10', history: [3, { id: 2, set: 2 }] }
    ] }
  }))
  const { doc } = importNativePlan(plan.code, tree)
  expect(buildPassiveTreeView(doc, 0, tree, undefined, 9).allocationOrder).toEqual([1, 2])
  expect(buildPassiveTreeView(doc, 0, tree, undefined, 10)).toMatchObject({
    allocationOrder: [3, 2], weaponSet2Ids: [2]
  })
})

it('keeps dated refunds and set changes in a single author history within its enclosing level band', () => {
  const plan = exportGuide(guide({
    passives: { variants: [
      { name: 'Level 1', history: [
        { name: 'Level 2', add: [1], set1: [2] },
        { name: 'Level 10', remove: [1], add: [3], set2: [2] }
      ] },
      { name: 'Level 20', history: [3] }
    ] }
  }))
  const { doc } = importNativePlan(plan.code, tree)
  const view = (level: number) => buildPassiveTreeView(doc, 0, tree, undefined, level)
  expect(view(1).allocationOrder).toEqual([])
  expect(view(9)).toMatchObject({ allocationOrder: [1, 2], weaponSet1Ids: [2] })
  expect(view(10)).toMatchObject({ allocationOrder: [2, 3], weaponSet2Ids: [2] })
  expect(view(20).allocationOrder).toEqual([3])
})

it('reports undated refunds and Atlas omissions without mixing Atlas IDs into the character tree', () => {
  const plan = exportGuide(guide({
    passives: { history: [1, { remove: [1], add: [2] }] },
    atlas: { variants: [{ nodes: [3] }] }
  }))
  expect(JSON.parse(plan.code).passives).toMatchObject([{ id: 'dexterity5' }])
  expect(plan.warnings.join(' ')).toMatch(/refund/i)
  expect(plan.warnings.join(' ')).toMatch(/atlas/i)
})

it('keeps flat Atlas histories visible on the sheet and separate from the exported character tree', () => {
  const doc = guide({ passives: { history: [1] }, atlas: { history: [2, 3, { remove: [2] }] } })
  expect(buildPoe2Sheet(doc, 2, lookup).atlasNodes.map((n) => n.id)).toEqual([3])
  const plan = exportGuide(doc)
  expect(plan.warnings.join(' ')).toMatch(/atlas/i)
  expect(JSON.parse(plan.code).passives).toMatchObject([{ id: 'attack_speed25' }])
})

it('retains baseline Atlas nodes when the author also provides later changes', () => {
  const doc = guide({ atlas: { variants: [{ nodes: [1, 2], history: [{ remove: [2], add: [3] }] }] } })
  expect(buildPoe2Sheet(doc, 2, lookup).atlasNodes.map((n) => n.id)).toEqual([1, 3])
})

it('maps native IDs from flat and array-shaped node data, independent of array position', () => {
  const doc = guide({ passives: { history: [3, 1] } })
  const flatData = { nodes: [{ id: 1, ...nodes[1] }, { id: 3, ...nodes[3] }] }
  const plan = makeNativePlan(doc, buildPoe2Sheet(doc, 2, lookup), flatData, lookup)
  expect(JSON.parse(plan.code).passives).toMatchObject([{ id: 'ward1' }, { id: 'attack_speed25' }])
})

it('exports the indicated author gear set when level 5 would otherwise select an unrelated set', () => {
  const plan = exportGuide(guide({
    equipment: { active: 2, variants: [
      { name: 'Level 1', items: { Weapon: 'a' } },
      { name: 'Level 20 Burst', items: { Weapon: 'b' } },
      { name: 'Level 20 Defence', items: { Weapon: 'c' } }
    ] }
  }))
  expect(plan.warnings.join(' ')).toContain('Defence')
  expect(JSON.parse(plan.code).inventory_slots).toMatchObject([
    { inventory_id: 'Weapon1', additional_text: 'Longbow' }
  ])
})

it('exports the selected public variant URL and keeps a provided build ID separate from native JSON', () => {
  const plan = exportGuide(guide({ gggBuildId: 'ggg-arc-campaign', passives: { history: [1] } }))
  expect(JSON.parse(plan.code).link).toBe('https://maxroll.gg/poe2/planner/demo#2')
  expect(plan.gggBuildId).toBe('ggg-arc-campaign')
  expect(plan.code).not.toContain('ggg-arc-campaign')
})

it('offers a captured build ID without manufacturing exportable code for an empty profile', () => {
  const plan = exportGuide(guide({ gggBuildId: 'ggg-arc-campaign' }))
  expect(plan.gggBuildId).toBe('ggg-arc-campaign')
  expect(plan.code).toBe('')
  expect(plan.warnings.join(' ')).toMatch(/\.build/)
  expect(() => parseNativePlan(plan.code)).toThrow()
})

it('refuses to export an embedded profile from a different planner than the requested source', () => {
  const doc = guide({ passives: { history: [1] } })
  doc.plannerId = 'another'
  expect(() => exportGuide(doc)).toThrow(/planner/i)
})

it('does not carry a disabled support into the sheet, shopping list or native skill entry', () => {
  const doc = guide({ skills: { steps: [
    { name: 'Start', skills: [{ gems: [spark, { id: support, enabled: false }] }] }
  ] } })
  const sheet = buildPoe2Sheet(doc, 2, lookup)
  expect(sheet.skillSteps[0].groups[0].supports).toEqual([])
  expect(JSON.stringify(sheet.shoppingList)).not.toContain(support)
  expect(exportGuide(doc).supports).toEqual(0)
})

it('keeps the main skill on both weapon sets when only an alternate link specifies set 2', () => {
  const plan = exportGuide(guide({ skills: { steps: [
    { name: 'Start', skills: [{ gems: [spark] }, { gems: [spark, support], weaponSet: 2 }] }
  ] } }))
  const { doc } = importNativePlan(plan.code, tree)
  const group = buildPoe2Sheet(doc, 0, lookup).skillSteps[0].groups[0]
  expect(group.note).toContain('Weapon set 2')
  expect(group.weaponSet).toBe('both')
})

it('warns when slots overlap, then picks the remaining recommendation after the first expires', () => {
  const code = JSON.stringify({ name: 'Rings', inventory_slots: [
    { inventory_id: 'Ring1', unique_name: 'First', level_interval: [1, 10] },
    { inventory_id: 'Ring1', unique_name: 'Second', level_interval: [8, 20] }
  ] })
  const { doc, warnings } = importNativePlan(code, tree)
  const ring = (level: number) => buildPoe2Sheet(doc, 0, lookup, level).gear.find((g) => g.slot === 'Ring')
  expect(ring(9)?.name).toBe('First')
  expect(ring(11)?.name).toBe('Second')
  expect(warnings.join(' ')).toMatch(/overlap.*(?:gear|inventory)/i)
})

it('rejects imports without any usable local slot, passive or skill', () => {
  const code = JSON.stringify({ name: 'Unsupported', inventory_slots: [{ inventory_id: 'Unknown1' }] })
  expect(() => importNativePlan(code, tree)).toThrow(/slot|equipment/i)
})

it('avoids marking the tree as available when the only mapped passive is outside playable levels', () => {
  const code = JSON.stringify({ name: 'Inactive', passives: [{ id: 'ward1', level_interval: [0, 0] }], skills: [spark] })
  const { mappedPassives, warnings } = importNativePlan(code, tree)
  expect(mappedPassives).toBe(0)
  expect(warnings.join(' ')).toMatch(/level/i)
})

it('keeps usable skills offline with a warning and retains the original tree for a later re-import', () => {
  const code = JSON.stringify({ name: 'Offline', passives: ['ward1'], skills: [spark] })
  const { doc, warnings, mappedPassives } = importNativePlan(code, undefined)
  expect(mappedPassives).toBe(0)
  expect(warnings.join(' ')).toMatch(/tree/i)
  expect(buildPoe2Sheet(doc, 0, lookup).skillSteps[0].groups[0].active.id).toBe(spark)
  expect(importNativePlan(doc.nativeCode!, tree).mappedPassives).toBe(1)
})
