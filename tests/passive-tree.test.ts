import { describe, expect, it } from 'vitest'
import { buildPassiveTreeView, replayPassiveHistory } from '../src/main/build/passive-tree'
import type { GuideDoc } from '@shared/types'

function makeSampleTreeData() {
  return {
    passive_skills: {
      '1': { id: 1, name: 'Sorceress Start', isClassStart: true, stats: [] },
      '10': { id: 10, name: 'Attribute Node', stats: ['+5 to any Attribute'] },
      '11': { id: 11, name: 'Early Mana', stats: ['12% increased Maximum Mana'] },
      '12': { id: 12, name: 'Pure Power', isNotable: true, stats: ['2% increased Lightning Damage per 10 Intelligence'] },
      '13': { id: 13, name: 'Arcane Surge', isNotable: true, stats: ['10% increased Cast Speed'] },
      '20': { id: 20, name: 'Lightning Branch I', stats: ['15% increased Lightning Damage'] },
      '30': { id: 30, name: 'Cold Branch II', stats: ['15% increased Cold Damage'] },
      '40': { id: 40, name: 'Jewel Socket', isJewelSocket: true, stats: [] },
      '50': { id: 50, name: 'Chaos Inoculation', isKeystone: true, stats: ['Maximum Life becomes 1'] },
      '60': {
        id: 60,
        name: 'Stormweaver Start',
        isAscendancyStart: true,
        ascendancyName: 'Stormweaver',
        stats: []
      },
      '61': {
        id: 61,
        name: 'Storm Small',
        isAscendancy: true,
        ascendancyName: 'Stormweaver',
        stats: ['10% increased Elemental Damage']
      },
      '62': {
        id: 62,
        name: 'Strike Twice',
        isNotable: true,
        isAscendancy: true,
        ascendancyName: 'Stormweaver',
        stats: ['Targets can be affected by two of your Shocks at the same time']
      }
    },
    passive_tree: {
      constants: {
        orbitRadii: [0, 100, 200, 300],
        skillsPerOrbit: [1, 12, 16, 24]
      },
      groups: {
        '1': { x: 0, y: 0 },
        '2': { x: 500, y: 0 },
        '3': { x: 1000, y: 500 }
      },
      nodes: {
        // Group 1, orbit 0 (center): (0, 0)
        '1': { skill: 1, group: 1, orbit: 0, orbitIndex: 0, out: ['10'] },
        // Group 1, orbit 1 (r=100, 12 slots): idx 0 -> 12 o'clock (0, -100), idx 3 -> 3 o'clock (100, 0), idx 11 -> 11 o'clock (-50, -86.6025)
        '10': { skill: 10, group: 1, orbit: 1, orbitIndex: 0, out: ['11', '12', '40'] },
        '11': { skill: 11, group: 1, orbit: 1, orbitIndex: 3, out: ['10'] },
        '12': { skill: 12, group: 1, orbit: 1, orbitIndex: 11, out: ['10', '20', '30'] },
        // Group 2, orbit 2 (r=200, 16 slots -> special GGG angles: idx 1 = 30 deg, idx 2 = 45 deg)
        '13': { skill: 13, group: 2, orbit: 2, orbitIndex: 1, out: ['50'] },
        '50': { skill: 50, group: 2, orbit: 2, orbitIndex: 2, out: [] },
        // Weapon set branches from 12
        '20': { skill: 20, group: 2, orbit: 1, orbitIndex: 0, out: ['13'] },
        '30': { skill: 30, group: 2, orbit: 1, orbitIndex: 6, out: [] },
        // Jewel socket
        '40': { skill: 40, group: 1, orbit: 2, orbitIndex: 4, out: [] },
        // Ascendancy group 3
        '60': { skill: 60, group: 3, orbit: 0, orbitIndex: 0, out: ['61'] },
        '61': { skill: 61, group: 3, orbit: 1, orbitIndex: 0, out: ['62'] },
        '62': { skill: 62, group: 3, orbit: 1, orbitIndex: 3, out: [] }
      }
    }
  }
}

function makePassiveDoc(): GuideDoc {
  return {
    key: 'planner:tree123',
    url: 'https://maxroll.gg/poe2/planner/tree123',
    title: 'Arc Stormweaver',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    tags: [],
    toc: [],
    capturedAt: 1_740_000_000_000,
    source: 'page',
    profile: {
      id: 'tree123',
      name: 'Arc Stormweaver',
      class: 'Sorceress',
      ascendancy: 'Stormweaver',
      data: {
        items: {
          '901': { id: 901, name: 'Against the Darkness', rarity: 'unique' }
        },
        profiles: [
          {
            name: 'Endgame',
            class: 'Sorceress',
            ascendancy: 'Stormweaver',
            level: 90,
            passives: {
              variants: [
                {
                  name: 'Main Tree',
                  history: [
                    {
                      name: 'Act 1-2',
                      add: [1, 10, 11, 12, 40],
                      set1: [20],
                      set2: [30]
                    },
                    {
                      name: 'Endgame Respec',
                      remove: [11],
                      add: [13, 50, 60, 61, 62]
                    }
                  ],
                  attributes: {
                    '10': 2,
                    '11': 0,
                    '20': 1
                  },
                  jewels: {
                    '40': 901
                  }
                }
              ]
            }
          }
        ]
      }
    }
  }
}

describe('buildPassiveTreeView', () => {
  it('uses zero-based choices only on GenericAttribute nodes in a split tree', () => {
    const doc = makePassiveDoc()
    doc.profile!.data.profiles[0].passives = {
      history: [1, 2, 3, 4, 5],
      attributes: { 1: 0, 2: 1, 3: 2, 4: 0, 5: 0 }
    }
    const tree = {
      passive_tree: {
        nodes: {
          1: { skill_id: 'dexterity5' }, 2: { skill_id: 'travel2' }, 3: { skill_id: 'travel3' },
          4: { skill_id: 'alternate' }, 5: { skill_id: 'ordinary' }
        }
      },
      passive_skills: {
        dexterity5: { variant_type: 'GenericAttribute' },
        travel2: { variant_type: 'GenericAttribute' },
        travel3: { variant_type: 'GenericAttribute' },
        alternate: { variant_type: 'AscendancyChoice', is_notable: true, ascendancy: 'Shadow1' },
        ordinary: { name: 'Reduced Detection' }
      }
    }
    const view = buildPassiveTreeView(doc, 0, tree)
    expect(view.nodes.map(n => n.attributeChoice)).toEqual(['str', 'dex', 'int', undefined, undefined])
    expect(view.attributeTotals).toEqual({ str: 1, dex: 1, int: 1 })
  })

  it('omits blank ornaments and keeps visible mastery art off the allocation path', () => {
    const doc = makePassiveDoc()
    doc.profile!.data.profiles[0].passives = {
      history: [{ add: [1, 2, 3], set1: [2], set2: [3] }]
    }
    const tree = {
      passive_tree: {
        nodes: {
          1: { skill_id: 'ordinary', x: 1, y: 1, out: [2] },
          2: { skill_id: 'blank', x: 1, y: 1 },
          3: { skill_id: 'art', x: 2, y: 2 }
        }
      },
      passive_skills: {
        ordinary: { name: 'Real node' },
        blank: { is_just_icon: true, icon: '' },
        art: { is_just_icon: true, icon: 'passives/one', mastery: { effects: [] } }
      }
    }
    const view = buildPassiveTreeView(doc, 0, tree)
    expect(view.nodes.map(n => n.id)).toEqual([1, 3])
    expect(view.nodes[1]).toMatchObject({ kind: 'mastery', taken: false })
    expect(view.edges).toHaveLength(0)
    expect(view.allocationOrder).toEqual([1])
    expect(view.totalPoints).toBe(1)
    expect(view.steps[0].addedCount).toBe(1)
  })

  it('filters non-attribute choices from replay before counting even without a history', () => {
    const replay = replayPassiveHistory({ attributes: { 1: 0, 2: 0, 3: 1 } }, {
      describeNode: id => ({ isGenericAttribute: id === 1 })
    })
    expect([...replay.attributes]).toEqual([[1, 'str']])
    expect(replay.attributeTotals).toEqual({ str: 1, dex: 0, int: 0 })
  })

  it('computes 2D coordinates from orbitRadii & skillsPerOrbit including GGG 16-node non-uniform angles', () => {
    const view = buildPassiveTreeView(makePassiveDoc(), 0, makeSampleTreeData())

    const byId = new Map(view.nodes.map((n) => [n.id, n]))

    // Orbit 0 -> group center (0, 0)
    expect(byId.get(1)!.x).toBeCloseTo(0, 5)
    expect(byId.get(1)!.y).toBeCloseTo(0, 5)
    expect(byId.get(1)!.kind).toBe('classStart')

    // Orbit 1 (r=100, 12 slots): idx 0 = 12 o'clock (0, -100)
    expect(byId.get(10)!.x).toBeCloseTo(0, 5)
    expect(byId.get(10)!.y).toBeCloseTo(-100, 5)

    // Orbit 1 idx 3 = 3 o'clock (100, 0)
    expect(byId.get(11)!.x).toBeCloseTo(100, 5)
    expect(byId.get(11)!.y).toBeCloseTo(0, 5)

    // Orbit 1 idx 11 = 330 deg -> x = 100*sin(330) = -50, y = -100*cos(330) = -86.60254
    expect(byId.get(12)!.x).toBeCloseTo(-50, 4)
    expect(byId.get(12)!.y).toBeCloseTo(-86.60254, 4)
    expect(byId.get(12)!.kind).toBe('notable')

    // Group 2 (500, 0), orbit 2 (r=200, 16 slots -> special GGG angles: idx 1 = 30 deg, idx 2 = 45 deg)
    expect(byId.get(13)!.x).toBeCloseTo(500 + 200 * Math.sin(Math.PI / 6), 4)
    expect(byId.get(13)!.y).toBeCloseTo(-200 * Math.cos(Math.PI / 6), 4)
    expect(byId.get(50)!.x).toBeCloseTo(500 + 200 * Math.sin(Math.PI / 4), 4)
    expect(byId.get(50)!.y).toBeCloseTo(-200 * Math.cos(Math.PI / 4), 4)
    expect(byId.get(50)!.kind).toBe('keystone')

    // Bounds encompass all nodes accurately (highest Y extent is node 13 at 30 deg on r=200 -> -173.2051)
    expect(view.bounds.minX).toBeCloseTo(-50, 4)
    expect(view.bounds.maxX).toBeCloseTo(1100, 4)
    expect(view.bounds.minY).toBeCloseTo(-200 * Math.cos(Math.PI / 6), 4)
    expect(view.bounds.maxY).toBeCloseTo(500, 4)
  })

  it('replays history add/remove/set1/set2, tracks order, attributeChoice, jewelItem, ascendancy bounds, and stepIndex scrubbing', () => {
    const doc = makePassiveDoc()
    const tree = makeSampleTreeData()

    // Full replay (default stepIndex = last step = 1)
    const full = buildPassiveTreeView(doc, 0, tree)
    expect(full.activeStepIndex).toBe(1)
    expect(full.steps).toHaveLength(2)
    expect(full.steps[0]).toMatchObject({
      index: 0,
      name: 'Act 1-2',
      addedCount: 7,
      removedCount: 0,
      keyNodes: ['Pure Power']
    })
    expect(full.steps[1]).toMatchObject({
      index: 1,
      name: 'Endgame Respec',
      addedCount: 5,
      removedCount: 1,
      keyNodes: ['Arcane Surge', 'Chaos Inoculation', 'Strike Twice']
    })

    // Node 11 was added in step 0 and removed in step 1
    expect(full.allocatedIds).not.toContain(11)
    expect(full.allocatedIds).toContain(10)
    expect(full.allocatedIds).toContain(50)
    expect(full.weaponSet1Ids).toEqual([20])
    expect(full.weaponSet2Ids).toEqual([30])

    const byId = new Map(full.nodes.map((n) => [n.id, n]))
    expect(byId.get(11)!.taken).toBe(false)
    expect(byId.get(10)!.taken).toBe(true)
    expect(byId.get(10)!.order).toBe(2)
    expect(byId.get(10)!.attributeChoice).toBe('int')
    // Contiguous 1..N allocation order invariant holds even after respec removes node 11
    for (const node of full.nodes) {
      if (node.taken) {
        expect(full.allocationOrder[node.order! - 1]).toBe(node.id)
      }
    }
    expect(byId.get(20)!.weaponSet).toBe(1)
    expect(byId.get(20)!.attributeChoice).toBe('dex')
    expect(byId.get(30)!.weaponSet).toBe(2)
    expect(byId.get(40)!.kind).toBe('jewel')
    expect(byId.get(40)!.jewelItem).toBe('Against the Darkness')

    // Removed node 11's STR pick is NOT counted in attributeTotals at step 1
    expect(full.attributeTotals).toEqual({ str: 0, dex: 1, int: 1 })

    // Main points: shared non-start main nodes [10, 12, 40, 13, 50] (5) + max(set1=1, set2=1) = 6
    // (excludes classStart 1 and ascendancy nodes 60, 61, 62)
    expect(full.totalPoints).toBe(6)
    // Ascendancy points: [61, 62] = 2 (excludes ascendancyStart 60)
    expect(full.ascendancyPoints).toBe(2)
    expect(full.ascendancyName).toBe('Stormweaver')
    expect(full.ascendancyBounds).toBeDefined()
    expect(full.ascendancyBounds!.minX).toBeCloseTo(1000, 4)
    expect(full.ascendancyBounds!.maxX).toBeCloseTo(1100, 4)

    // Step 0 scrub: node 11 IS still taken, node 50 is NOT yet taken, STR pick IS counted
    const step0 = buildPassiveTreeView(doc, 0, tree, 0)
    expect(step0.activeStepIndex).toBe(0)
    expect(step0.steps).toHaveLength(2)
    expect(step0.allocatedIds).toContain(11)
    expect(step0.allocatedIds).not.toContain(50)
    expect(step0.attributeTotals).toEqual({ str: 1, dex: 1, int: 1 })
    expect(step0.ascendancyPoints).toBe(0)
  })

  it('builds deduplicated edges with curved shortest orbit arcs and Weapon Set coloring', () => {
    const view = buildPassiveTreeView(makePassiveDoc(), 0, makeSampleTreeData())

    const findEdge = (a: number, b: number) =>
      view.edges.find((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a))

    // No duplicate edges between 10 and 12 (both list each other in `out`)
    const edges10_12 = view.edges.filter(
      (e) => (e.from === 10 && e.to === 12) || (e.from === 12 && e.to === 10)
    )
    expect(edges10_12).toHaveLength(1)

    // 10 (orbit 1, idx 0 -> 12 o'clock) and 12 (orbit 1, idx 11 -> 11 o'clock) share group 1 & orbit 1 -> curved shortest arc (30 deg)
    const arc10_12 = edges10_12[0]
    expect(arc10_12.curved).toBe(true)
    expect(arc10_12.taken).toBe(true)
    expect(arc10_12.groupX).toBe(0)
    expect(arc10_12.groupY).toBe(0)
    expect(arc10_12.radius).toBe(100)
    expect(arc10_12.endAngle! - arc10_12.startAngle!).toBeCloseTo(Math.PI / 6, 4)

    // 12 (group 1) to 20 (group 2, set 1) -> straight edge colored as weaponSet 1
    const edge12_20 = findEdge(12, 20)!
    expect(edge12_20.curved).toBeUndefined()
    expect(edge12_20.taken).toBe(true)
    expect(edge12_20.weaponSet).toBe(1)

    // 12 (group 1) to 30 (group 2, set 2) -> straight edge colored as weaponSet 2
    const edge12_30 = findEdge(12, 30)!
    expect(edge12_30.taken).toBe(true)
    expect(edge12_30.weaponSet).toBe(2)

    // 10 to 11 (removed in step 1) -> not taken
    const edge10_11 = findEdge(10, 11)!
    expect(edge10_11.taken).toBe(false)
    expect(edge10_11.curved).toBe(true)
  })

  it('handles missing or partial treeData safely without throwing (Review Focus #4)', () => {
    const doc = makePassiveDoc()

    for (const missing of [undefined, null, {}, { passive_tree: {} }]) {
      const view = buildPassiveTreeView(doc, 0, missing)
      expect(view.nodes).toEqual([])
      expect(view.edges).toEqual([])
      expect(view.bounds).toEqual({ minX: 0, maxX: 0, minY: 0, maxY: 0 })
      expect(view.steps).toHaveLength(2)
      expect(view.allocatedIds).toContain(10)
      expect(view.allocatedIds).not.toContain(11)
      expect(view.weaponSet1Ids).toEqual([20])
      expect(view.weaponSet2Ids).toEqual([30])
      expect(view.attributeTotals).toEqual({ str: 0, dex: 1, int: 1 })
    }

    // Partial treeData where a node references an unknown group ID -> finite coordinates, no NaN
    const partial = {
      passive_tree: {
        nodes: {
          '10': { id: 10, name: 'Orphan Node', group: 999, orbit: 1, orbitIndex: 2, out: ['99999'] }
        }
      }
    }
    const partialView = buildPassiveTreeView(doc, 0, partial)
    expect(partialView.nodes).toHaveLength(1)
    expect(Number.isFinite(partialView.nodes[0].x)).toBe(true)
    expect(Number.isFinite(partialView.nodes[0].y)).toBe(true)
    expect(partialView.edges).toEqual([])
  })

  it('extracts edges from PoE 2 object-form connections ([{ id, orbit }]) and falls back to group.nodes when node omits group', () => {
    const doc = makePassiveDoc()
    const poe2Tree = {
      passive_tree: {
        constants: {
          orbitRadii: [0, 100, 200],
          skillsPerOrbit: [1, 12, 24]
        },
        groups: {
          '1': { x: 0, y: 0, nodes: [10, 12] },
          '2': { x: 400, y: 0, nodes: ['20'] }
        },
        nodes: {
          // Omit explicit `group` on node 10 and 12 to verify group.nodes fallback
          '10': {
            id: 10,
            name: 'Start Travel',
            orbit: 1,
            orbitIndex: 0,
            connections: [{ id: 12, orbit: 1 }, { id: 20, orbit: 0 }]
          },
          '12': {
            id: 12,
            name: 'Pure Power',
            isNotable: true,
            orbit: 1,
            orbitIndex: 11,
            connections: [{ id: 10, orbit: 1 }]
          },
          '20': {
            id: 20,
            name: 'Lightning Branch I',
            orbit: 0,
            orbitIndex: 0,
            connections: [{ node: 10, orbit: 0 }]
          }
        }
      }
    }

    const view = buildPassiveTreeView(doc, 0, poe2Tree)
    const byId = new Map(view.nodes.map((n) => [n.id, n]))

    // Coordinates computed via group.nodes fallback (group 1 at 0,0; group 2 at 400,0)
    expect(byId.get(10)!.x).toBeCloseTo(0, 4)
    expect(byId.get(10)!.y).toBeCloseTo(-100, 4)
    expect(byId.get(12)!.x).toBeCloseTo(-50, 4)
    expect(byId.get(12)!.y).toBeCloseTo(-86.60254, 4)
    expect(byId.get(20)!.x).toBeCloseTo(400, 4)
    expect(byId.get(20)!.y).toBeCloseTo(0, 4)

    // Deduplicated edges extracted from object-form `connections`
    expect(view.edges).toHaveLength(2)
    const curvedEdge = view.edges.find(
      (e) => (e.from === 10 && e.to === 12) || (e.from === 12 && e.to === 10)
    )!
    expect(curvedEdge).toBeDefined()
    expect(curvedEdge.taken).toBe(true)
    expect(curvedEdge.curved).toBe(true)
    expect(curvedEdge.radius).toBe(100)

    const crossGroupEdge = view.edges.find(
      (e) => (e.from === 10 && e.to === 20) || (e.from === 20 && e.to === 10)
    )!
    expect(crossGroupEdge).toBeDefined()
    expect(crossGroupEdge.taken).toBe(true)
    expect(crossGroupEdge.weaponSet).toBe(1)
    expect(crossGroupEdge.curved).toBeUndefined()
  })
})
