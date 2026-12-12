import { it, expect } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PassiveDrawer } from '@r/hud/PassiveDrawer'
import type { CompanionState } from '@shared/poe2-types'

const companion: CompanionState = {
  visible: true, mode: 'passives', guideKey: 'build', characterLevel: 15,
  stepIndex: 0, totalSteps: 0, checkedGems: {}, duplicateSupports: {},
  passivePosition: { id: 1, name: 'Mana Leech', confirmed: false, order: 22, total: 70 },
  passiveRefunds: ['Strength'],
  passiveNextSteps: [
    { id: 2, name: 'Siphon', stats: ['12% increased Armour'], order: 23, visit: 1, kind: 'small', weaponSet: 1 },
    { id: 3, name: 'Travel', stats: [], attributeChoice: 'dex', order: 24, visit: 1, kind: 'small' },
    { id: 4, name: 'Final', stats: [], order: 25, visit: 1, kind: 'notable' }
  ],
  nextNotable: { id: 4, name: 'Final', stats: [], stepsAway: 3 }
}
const markup = (state: CompanionState) =>
  renderToStaticMarkup(h(PassiveDrawer, { companion: state, variant: 0 }))

it('shows the source, next action, nearby milestone, sets, travel and refunds together', () => {
  const html = markup(companion)
  for (const text of ['Level estimate', 'Mana Leech', 'Mark #23 taken', 'Siphon', 'Set I',
    'Dexterity', 'Strength', '12% Armour', 'Final', '3 steps', 'Review to #24', 'Enlarge'])
    expect(html).toContain(text)
})

it('keeps a completed confirmed route distinct from a missing tree', () => {
  const end = markup({ ...companion, passivePosition: { ...companion.passivePosition!, confirmed: true },
    passiveNextSteps: [], nextNotable: undefined })
  expect(end).toContain('My marker')
  expect(end).toContain('End of planned route')
  expect(end).toContain('Use level')
  expect(markup({ ...companion, passivePosition: undefined, passiveNextSteps: undefined,
    nextNotable: undefined })).toContain('No passive route')
})
