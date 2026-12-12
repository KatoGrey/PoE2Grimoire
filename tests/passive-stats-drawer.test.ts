import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { PassiveStatsDrawer } from '@r/views/build/PassiveTreeView'
import { buildPassiveTreeView } from '../src/main/build/passive-tree'
import { passiveRoute } from '@shared/passive-route'
import type { GuideDoc } from '@shared/types'

const doc = {
  profile: {
    data: {
      profiles: [{
        passives: {
          history: [
            { add: [1, { id: 2, set: 1 }, { id: 3, set: 2 }] },
            { remove: [1, 2], add: [{ id: 2, set: 2 }] }
          ]
        }
      }]
    }
  }
} as unknown as GuideDoc
const tree = buildPassiveTreeView(doc, 0, {
  nodes: {
    1: { name: 'Temporary keystone', isKeystone: true },
    2: { name: 'Strength', stats: ['+15 to Strength'] },
    3: { name: 'Dexterity', stats: ['+10 to Dexterity'] }
  }
})

function drawer(weaponSet: 1 | 2, preview: number) {
  const route = passiveRoute(tree, 80, 0, undefined, preview)
  return renderToStaticMarkup(h(PassiveStatsDrawer, {
    nodes: tree.nodes,
    visited: route.visited,
    status: 'Preview',
    regionName: 'Passives',
    weaponSet,
    onWeaponSet: () => {},
    onClose: () => {}
  }))
}

it('shows the preview and its outgoing keystone without applying the final weapon assignments early', () => {
  const first = drawer(1, 0)
  expect(first).toContain('Preview')
  expect(first).toContain('Temporary keystone')
  expect(first).toContain('+15')
  expect(first).not.toContain('Dexterity')
  const second = drawer(2, 0)
  expect(second).toContain('Dexterity')
  expect(second).toContain('Strength')
  expect(second).toContain('+10')
  expect(second).toContain('+15')
})

it('removes refunded keystones and indicates an empty selected set at the last step', () => {
  const html = drawer(1, 1)
  expect(html).not.toContain('Temporary keystone')
  expect(html).not.toContain('Strength')
  expect(html).not.toContain('Dexterity')
  expect(html).toMatch(/no .+ bonuses/i)
})
