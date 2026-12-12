import { expect, it } from 'vitest'
import { importNativePlan } from '../src/main/build/native-import'
import { makeNativePlan } from '../src/main/build/native-planner'
import { buildPassiveTreeView } from '../src/main/build/passive-tree'
import { buildPoe2Sheet, selectSkillStepForLevel } from '../src/main/build/sheet'
import { createGameDataLookup } from '../src/main/gamedata/lookup'

const tree = {
  passive_tree: {
    nodes: {
      81: { skill_id: 'spell9', x: -80, y: 11, connections: [{ id: 40 }] },
      40: { skill_id: 'attribute3', x: -20, y: 15, connections: [{ id: 29 }] },
      29: { skill_id: 'ward1', x: 60, y: 23 },
      12: { skill_id: 'AscendancyWitch2Notable3', x: 15, y: 40 },
      78: { skill_id: 'attribute4', x: 22, y: 90 }
    }
  },
  passive_skills: {
    spell9: { name: 'Spell Damage' },
    attribute3: { name: 'Attribute', variant_type: 'GenericAttribute' },
    attribute4: { name: 'Attribute', variant_type: 'GenericAttribute' },
    ward1: { name: 'Ward', is_keystone: true },
    AscendancyWitch2Notable3: { name: 'Blood Magic', ascendancy: 'Witch2', is_notable: true }
  }
}
const lookup = createGameDataLookup({ tree })
const spark = 'Metadata/Items/Gems/SkillGemSpark'
const arc = 'Metadata/Items/Gems/SkillGemArc'
const support = 'Metadata/Items/Gem/SupportGemFastForward'
const extra = 'Metadata/Items/Gems/SupportGemShock'
const value = {
  name: 'Test ladder',
  author: 'Example',
  ascendancy: 'Witch2',
  link: 'https://maxroll.gg/poe2/planner/testcode',
  description: '<b>{Use the wand}\r\nthen swap.',
  passives: [
    'spell9',
    { id: 'attribute3', additional_text: '<m>{<blue>{Intelligence +5 is recommended}}' },
    { id: 'ward1', level_interval: [0, 21], weapon_set: 1 },
    { id: 'ward1', level_interval: [22, 100], weapon_set: 2 },
    { id: 'attribute4', level_interval: 22, additional_text: 'Next node: Strength' },
    { id: 'AscendancyWitch2Notable3', level_interval: 31 }
  ],
  skills: [
    { id: spark, level_interval: [0, 15], support_skills: [support] },
    {
      id: arc,
      level_interval: [16, 100],
      additional_text: 'Weapon set 2',
      support_skills: [support, { id: extra, level_interval: [20, 30], additional_text: '<b>{After shock}' }]
    }
  ],
  inventory_slots: [
    { inventory_id: 'Ring1', unique_name: "Kalandra's Touch", level_interval: [24, 100] },
    { inventory_id: 'Flask1', slot_x: 1, additional_text: 'Mana Flask\r\n<gold>{Recovery}' }
  ]
}

it('maps native IDs in authored order to real graph nodes, sets, choices and ascendancy points', () => {
  const { doc, warnings, mappedPassives } = importNativePlan(JSON.stringify(value), tree, 77)
  expect(mappedPassives).toBe(6)
  expect(warnings).toEqual([])
  expect(doc).toMatchObject({
    title: value.name,
    author: 'Example',
    capturedAt: 77,
    className: 'Witch',
    ascendancy: 'Blood Mage',
    url: value.link,
    source: 'import'
  })
  const view = (level: number) => buildPassiveTreeView(doc, 0, tree, undefined, level)
  expect(view(21)).toMatchObject({ allocationOrder: [81, 40, 29], weaponSet1Ids: [29], weaponSet2Ids: [] })
  expect(view(22)).toMatchObject({
    allocationOrder: [81, 40, 29, 78],
    weaponSet1Ids: [],
    weaponSet2Ids: [29]
  })
  const final = view(31)
  expect(final.allocationOrder).toEqual([81, 40, 29, 78, 12])
  expect(final.nodes.find((n) => n.id === 40)).toMatchObject({ attributeChoice: 'int', x: -20, y: 15 })
  expect(final.nodes.find((n) => n.id === 78)?.attributeChoice).toBeUndefined()
  expect(final.edges.filter((e) => e.taken)).toHaveLength(2)
  expect(final.steps).toHaveLength(5)
  expect(buildPoe2Sheet(doc, 0, lookup, 31).passivesSummary).toMatchObject({
    ascendancyPoints: 1,
    keystones: ['Ward'],
    notables: ['Blood Magic'],
    weaponSet2Points: 1
  })
})

it('skips decorative IDs and ignores attribute-like tooltips on ordinary nodes', () => {
  const data = { ...tree, passive_skills: { ...tree.passive_skills, ward1: { is_just_icon: true } } }
  const code = JSON.stringify({
    name: 'Travel',
    passives: [
      'ward1',
      { id: 'spell9', additional_text: 'Choose Strength' },
      { id: 'attribute3', additional_text: 'Choose Strength' }
    ]
  })
  const result = importNativePlan(code, data)
  expect(result.mappedPassives).toBe(2)
  expect(buildPassiveTreeView(result.doc, 0, data)).toMatchObject({
    allocationOrder: [81, 40],
    attributeTotals: { str: 1, dex: 0, int: 0 }
  })
})

it('honors support-only changes without extending the parent skill window', () => {
  const { doc } = importNativePlan(JSON.stringify(value), tree)
  const { skillSteps: steps } = buildPoe2Sheet(doc, 0, lookup)
  expect(steps.map((s) => [s.minLevel, s.maxLevel])).toEqual([
    [1, 15],
    [16, 19],
    [20, 30],
    [31, 100]
  ])
  const active = (level: number) => steps[selectSkillStepForLevel(steps, level)].groups[0]
  expect(active(15).active.id).toBe(spark)
  expect(active(16).active.id).toBe(arc)
  expect(active(16).weaponSet).toBe(2)
  expect(active(19).supports.map((s) => s.id)).toEqual([support])
  expect(active(20).supports.map((s) => s.id)).toEqual([support, extra])
  expect(active(30).note).toContain('After shock')
  expect(active(31).supports.map((s) => s.id)).toEqual([support])
})

it('preserves original build data independently from the web and maps inventory hints by level', () => {
  const input = '\uFEFF' + JSON.stringify(value, null, 4)
  const { doc } = importNativePlan(input, tree)
  expect(doc.nativeCode).toBe(input)
  expect(doc.key).toMatch(/^native:[0-9a-f]{24}$/)
  expect(doc.key).toBe(importNativePlan(JSON.stringify(value), tree).doc.key)
  expect(doc.key).not.toBe(importNativePlan(JSON.stringify({ ...value, name: 'Other' }), tree).doc.key)
  const low = buildPoe2Sheet(doc, 0, lookup, 23)
  expect(low.plannerId).toBeUndefined()
  expect(low.notes.summary).toContain('Use the wand')
  expect(low.gear.find((g) => g.slot === 'Flask2')?.notes).toContain('Recovery')
  expect(low.gear.find((g) => g.slot === 'Ring')?.name).toBe('')
  expect(buildPoe2Sheet(doc, 0, lookup, 24).gear.find((g) => g.slot === 'Ring')?.name).toBe("Kalandra's Touch")
  expect(JSON.parse(makeNativePlan(doc, low, tree).code)).toEqual(value)
})

it('skips unresolved or ambiguous IDs with a warning and never assigns synthetic coordinates', () => {
  const partialTree = {
    nodes: {
      12: { skill_id: 'spell9' },
      13: { skill_id: 'spell9' },
      14: { skill_id: 'ward1', x: 7, y: 9 }
    }
  }
  const code = JSON.stringify({ name: 'Partial', passives: ['spell9', 'missing', 'ward1'] })
  const { doc, warnings, mappedPassives } = importNativePlan(code, partialTree)
  expect(mappedPassives).toBe(1)
  expect(warnings.join(' ')).toMatch(/2 .*passive/i)
  expect(buildPassiveTreeView(doc, 0, partialTree).allocationOrder).toEqual([14])
  expect(() => importNativePlan(code, undefined)).toThrow(/tree/i)
  expect(() => importNativePlan('not a build', tree)).toThrow(/JSON/)
})

it('keeps a skills-only local plan independent of the game cache and ignores unrelated links', () => {
  const code = JSON.stringify({
    name: 'Offline',
    link: 'https://example.org/',
    skills: [
      { id: spark, level_interval: [10, 20], support_skills: [{ id: support, level_interval: [1, 24] }] }
    ]
  })
  const { doc, mappedPassives } = importNativePlan(code, undefined)
  expect(mappedPassives).toBe(0)
  expect(doc.url).toBe('')
  const { skillSteps } = buildPoe2Sheet(doc, 0, lookup)
  expect(skillSteps.map((s) => [s.minLevel, s.maxLevel, s.groups.length])).toEqual([
    [1, 9, 0],
    [10, 20, 1],
    [21, 100, 0]
  ])
})

it('infers a missing ascendancy only from consistent mapped native passive metadata', () => {
  const inferred = importNativePlan(
    JSON.stringify({ name: 'Tree only', passives: ['AscendancyWitch2Notable3'] }),
    tree
  )
  expect(inferred.doc).toMatchObject({ className: 'Witch', ascendancy: 'Blood Mage' })
  expect(buildPoe2Sheet(inferred.doc, 0, lookup).ascendancy).toBe('Blood Mage')
  const conflict = importNativePlan(
    JSON.stringify({ name: 'Two choices', passives: ['AscendancyWitch2Notable3', 'ward1'] }),
    {
      ...tree,
      passive_skills: { ...tree.passive_skills, ward1: { ascendancy: 'Warrior1' } }
    }
  )
  expect(conflict.doc.ascendancy).toBeUndefined()
  expect(conflict.warnings.join(' ')).toMatch(/ascendanc/i)
})

it('uses the first overlapping passive recommendation and handles single-level lower bounds', () => {
  const code = JSON.stringify({
    name: 'Overlapping',
    passives: [
      { id: 'spell9', weapon_set: 1, level_interval: [5] },
      { id: 'spell9', weapon_set: 2, level_interval: 8 }
    ]
  })
  const { doc, warnings } = importNativePlan(code, tree)
  expect(buildPassiveTreeView(doc, 0, tree, undefined, 4).allocatedIds).toEqual([])
  expect(buildPassiveTreeView(doc, 0, tree, undefined, 9)).toMatchObject({
    weaponSet1Ids: [81],
    weaponSet2Ids: []
  })
  expect(warnings.join(' ')).toMatch(/overlap/i)
})
