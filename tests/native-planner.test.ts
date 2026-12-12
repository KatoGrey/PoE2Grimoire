import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { makeNativePlan, parseNativePlan, saveNativePlan } from '../src/main/build/native-planner'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import type { GuideDoc } from '@shared/types'

const attack = 'Metadata/Items/Gems/SkillGemViperStrike'
const spell = 'Metadata/Items/Gems/SkillGemShroud'
const support = 'Metadata/Items/Gem/SupportGemConceal'
const tree = {
  passive_tree: {
    nodes: {
      '1': { skill_id: 'attack_speed25' },
      '2': { skill_id: 'dexterity5' },
      '3': { skill_id: 'AscendancyShadow1Notable7' },
      '4': { skill_id: 'oldNode' }
    }
  },
  passive_skills: {
    attack_speed25: { name: 'Attack Damage' },
    dexterity5: { name: 'Attribute', variant_type: 'GenericAttribute' },
    AscendancyShadow1Notable7: { name: 'Into the Shadows', variant_type: 'AscendancyShadow1Notable7' },
    AscendancyShadow1Notable7a: { name: 'Veil of Night' }
  },
  passive_variants: { AscendancyShadow1Notable7: { skills: ['AscendancyShadow1Notable7a'] } }
}
const lookup = createGameDataLookup({ tree })
const doc: GuideDoc = {
  key: 'planner:demo',
  title: 'Demo',
  tags: [],
  toc: [],
  capturedAt: 12,
  source: 'page',
  url: 'https://maxroll.gg/poe2/planner/demo',
  profile: {
    id: 'demo',
    name: 'Demo',
    data: {
      profiles: [
        { name: 'Other', ascendancy: 'Witch3' },
        {
          name: 'Leveling',
          class: 'DexIntFour',
          ascendancy: 'Shadow1',
          skills: {
            steps: [
              { name: 'Start', minLevel: 1, skills: [{ gems: [attack] }] },
              { name: 'Act 2', minLevel: 16, skills: [{ gems: [spell, support], weaponSet: 1 }] }
            ]
          },
          passives: {
            variants: [
              {
                history: [4, 1, { id: 2, set: 1 }, { id: 3, set: 2 }, { remove: [4] }],
                attributes: { '2': 1, '3': 0 }
              }
            ]
          },
          equipment: {
            active: 0,
            variants: [
              { items: { Weapon: 'a', Flask2: 'b', Charm1: 'c' }, buildMetadata: { minLevel: 0 } },
              { items: { Weapon2: 'd' }, buildMetadata: { minLevel: 30 } }
            ]
          }
        }
      ],
      items: {
        a: { name: 'Dagger' },
        b: { name: 'Mana Flask' },
        c: { name: 'Stone Charm' },
        d: { name: 'Longbow' }
      }
    }
  }
}

it('keeps later campaign bands when two quest steps share level 2', () => {
  const guide = structuredClone(doc)
  guide.profile!.data.profiles[1].skills = {
    step: 2,
    steps: [
      { name: 'Level 2: Clearfell', skills: [{ gems: [attack] }] },
      { name: 'Level 2: Defeat Areagne', skills: [{ gems: [spell] }] },
      { name: 'Level 3 to 5', skills: [{ gems: [attack, support] }] },
      { name: 'Act 2', skills: [{ gems: [spell] }] }
    ]
  }
  const plan = makeNativePlan(guide, buildPoe2Sheet(guide, 1, lookup), tree, lookup)
  const skills = JSON.parse(plan.code).skills
  expect(skills.map((s: { level_interval: number[] }) => s.level_interval)).toEqual([
    [2, 2],
    [3, 5],
    [16, 100]
  ])
  expect(skills[0]).toMatchObject({ id: spell, additional_text: expect.stringContaining('Clearfell') })
})

it('exports the selected profile with native skill IDs and weapon sets after refunds', () => {
  const sheet = buildPoe2Sheet(doc, 1, lookup)
  const plan = makeNativePlan(doc, sheet, tree, lookup)
  expect(plan).toMatchObject({
    className: 'Shadow',
    ascendancy: 'Assassin',
    passives: 3,
    skills: 2,
    supports: 1,
    slots: 4
  })
  const build = JSON.parse(plan.code)
  expect(build.ascendancy).toBe('Shadow1')
  expect(build.passives).toMatchObject([
    { id: 'attack_speed25' },
    { id: 'dexterity5', weapon_set: 1, additional_text: expect.stringContaining('Dexterity') },
    {
      id: 'AscendancyShadow1Notable7',
      weapon_set: 2,
      additional_text: expect.stringContaining('Veil of Night')
    }
  ])
  expect(build.skills).toMatchObject([
    { id: attack, level_interval: [0, 15] },
    { id: spell, level_interval: [16, 100], support_skills: [{ id: support, level_interval: [16, 100] }] }
  ])
  expect(build.skills[1]).not.toHaveProperty('weapon_set')
  expect(build.skills[1].additional_text).toContain('Weapon set 1')
  expect(build.inventory_slots).toMatchObject([
    { inventory_id: 'Weapon1', level_interval: [0, 29], additional_text: expect.stringContaining('Dagger') },
    { inventory_id: 'Flask1', slot_x: 1 },
    { inventory_id: 'Trinket1', slot_x: 2 },
    { inventory_id: 'Weapon2', level_interval: [30, 100], additional_text: expect.stringContaining('Longbow') }
  ])
  expect(parseNativePlan(plan.code).code).toBe(plan.code)
})

it('uses zero in the context of each passive variant and excludes mastery art', () => {
  const guide = structuredClone(doc)
  guide.profile!.data.profiles[1].passives = {
    history: [4, 1, 2, 3],
    attributes: { 1: 0, 2: 0, 3: 0 }
  }
  const data = { ...tree, passive_skills: { ...tree.passive_skills, oldNode: { is_just_icon: true } } }
  const plan = makeNativePlan(guide, buildPoe2Sheet(guide, 1, lookup), data, lookup)
  expect(JSON.parse(plan.code).passives).toMatchObject([
    { id: 'attack_speed25', additional_text: 'Allocation step 1' },
    { id: 'dexterity5', additional_text: expect.stringContaining('Choose Strength') },
    { id: 'AscendancyShadow1Notable7', additional_text: expect.stringContaining('Choose Veil of Night') }
  ])
})

it('warns on unmapped IDs and never invents native passive, ascendancy, or skill IDs', () => {
  const sheet = buildPoe2Sheet(doc, 1, lookup)
  sheet.skillSteps[0].groups[0].active.id = 'Unknown'
  const plan = makeNativePlan(doc, sheet, {})
  expect(plan.passives).toBe(0)
  expect(plan.skills).toBe(1)
  expect(plan.code).not.toContain('Unknown')
  expect(plan.warnings.join(' ')).toMatch(/passive/i)
  expect(plan.warnings.join(' ')).toMatch(/gem/i)
  expect(() => makeNativePlan(doc, buildPoe2Sheet(doc, 0, lookup), {})).toThrow()
})

it('uses chronological trees and gear, keeps refunded nodes early and merges unchanged passive hints', () => {
  const guide = structuredClone(doc)
  const variant = guide.profile!.data.profiles[1]
  variant.passives = {
    active: 1,
    variants: [
      { name: 'Act 1', history: [1, 2] },
      { name: 'Act 2', history: [1, { id: 3, set: 1 }], buildMetadata: { minLevel: 19 } },
      { name: 'Level 40+', history: [1, { id: 3, set: 2 }] }
    ]
  }
  const sets = variant.equipment!.variants!
  sets[1].buildMetadata = undefined
  sets[1].name = 'Level 22+'
  const plan = makeNativePlan(guide, buildPoe2Sheet(guide, 1, lookup, 41), tree, lookup)
  const raw = JSON.parse(plan.code)
  expect(raw.passives).toMatchObject([
    { id: 'attack_speed25', level_interval: [0, 100] },
    { id: 'dexterity5', level_interval: [0, 18] },
    { id: 'AscendancyShadow1Notable7', level_interval: [19, 39], weapon_set: 1 },
    { id: 'AscendancyShadow1Notable7', level_interval: [40, 100], weapon_set: 2 }
  ])
  expect(raw.inventory_slots[0].level_interval).toEqual([0, 21])
  expect(raw.inventory_slots.at(-1).level_interval).toEqual([22, 100])
})

it('keeps the author selection for alternatives and avoids duplicate gem IDs in a single level band', () => {
  const guide = structuredClone(doc)
  const variant = guide.profile!.data.profiles[1]
  variant.passives = {
    active: 1,
    variants: [
      { name: 'Fast', history: [1] },
      { name: 'Safe', history: [2] }
    ]
  }
  variant.skills = {
    step: 1,
    steps: [
      { name: 'Fast', skills: [{ gems: [attack] }] },
      { name: 'Safe', skills: [{ gems: [spell, support] }, { gems: [spell, support] }] }
    ]
  }
  const plan = makeNativePlan(guide, buildPoe2Sheet(guide, 1, lookup), tree, lookup)
  const raw = JSON.parse(plan.code)
  expect(raw.passives).toMatchObject([{ id: 'dexterity5', level_interval: [0, 100] }])
  expect(raw.skills).toMatchObject([{ id: spell, level_interval: [0, 100] }])
  expect(plan.warnings.join(' ')).toMatch(/skill/i)
})

it('accepts native JSON with string shorthands, scalar intervals, optional slots and Unicode text', () => {
  const plan = parseNativePlan(
    '\uFEFF' +
      JSON.stringify({
        name: '氷',
        ascendancy: 'Witch3b',
        passives: ['strength89', { id: 'attributes20-', level_interval: 5 }],
        skills: [attack, { id: spell, support_skills: [support] }],
        inventory_slots: [{ inventory_id: 'Ring1', unique_name: "Kalandra's Touch" }]
      })
  )
  expect(plan).toMatchObject({
    name: '氷',
    className: 'Witch',
    ascendancy: 'Abyssal Lich',
    passives: 2,
    skills: 2,
    supports: 1,
    slots: 1
  })
})

it.each([
  'not a build',
  '{}',
  '{"name":"bad","skills":[{"id":"invalid"}]}',
  '{"name":"bad","passives":["10364"]}',
  '{"name":"bad","passives":[{"id":"strength89","weapon_set":3}]}',
  '{"name":"bad","passives":[{"id":"strength89","level_interval":[45,30]}]}',
  '{"name":"bad","link":"file:///C:/invalid","passives":["strength89"]}',
  '{"name":"bad","__proto__":{},"passives":["strength89"]}'
])('rejects invalid or unsafe native code %s', (code) => {
  expect(() => parseNativePlan(code)).toThrow()
})

it('bounds import work before validating large arrays entry by entry', () => {
  const code = JSON.stringify({ name: 'Oversized', passives: Array(4097).fill('strength89') })
  expect(() => parseNativePlan(code)).toThrow(/too many passive/i)
  const group = { id: spell, support_skills: Array(64).fill(support) }
  expect(() => parseNativePlan(JSON.stringify({ name: 'Oversized', skills: [group] }))).toThrow(
    /too many support/i
  )
})

it('writes only new files in the chosen directory and revalidates untrusted plans', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'grimoire-native-'))
  try {
    const target = join(dir, 'BuildPlanner')
    const plan = parseNativePlan(JSON.stringify({ name: '../..\\CON:*?. ', passives: ['strength89'] }))
    const first = await saveNativePlan(target, plan)
    expect(dirname(first)).toBe(target)
    expect(basename(first)).toMatch(/\.build$/)
    await writeFile(first, 'existing')
    const results = await Promise.all([saveNativePlan(target, plan), saveNativePlan(target, plan)])
    expect(new Set(results).size).toBe(2)
    expect(await readFile(first, 'utf8')).toBe('existing')
    for (const file of results) expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(JSON.parse(plan.code))
    await expect(saveNativePlan(target, { ...plan, code: '{}' })).rejects.toThrow()
    expect(await readdir(target)).toHaveLength(3)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
