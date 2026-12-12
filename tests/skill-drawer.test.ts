import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import type { Poe2BuildSheet, SkillStep } from '@shared/poe2-types'
import { DEFAULT_CHARACTER, type LibraryEntry } from '@shared/types'
import { SkillDrawer, SkillLinks } from '@r/hud/SkillDrawer'
import { poe2 } from '@r/lib/bridge'
import { SkillsView } from '@r/views/build/SkillsView'
import { GemShoppingList } from '@r/components/SkillPlanning'
import { saveLinkSelection, saveSocketLimit } from '@r/lib/skill-preferences'
import { planSkillGems } from '@r/lib/skill-plan'

const step: SkillStep = {
  name: 'Act II', index: 1, totalSpirit: 0,
  groups: [
    { id: 'ga', active: { id: 'a', name: 'Arc', kind: 'active', attribute: 'int' }, weaponSet: 'both',
      supports: [
        { id: 'p', name: 'Pierce II', kind: 'support', attribute: 'dex', uncutTier: 3 },
        { id: 't', name: 'Tempo', kind: 'support', attribute: 'int' },
        { id: 'b', name: 'Burn', kind: 'support', attribute: 'str' }
      ] },
    { id: 'gs', active: { id: 's', name: 'Spark', kind: 'active', attribute: 'int' }, weaponSet: 'both', supports: [] }
  ]
}
const props = {
  guideKey: 'g', variantIndex: 3, step, level: 15, open: true, checkHint: '',
  checks: { '3:p': true }, duplicates: {}, preview: false, changes: []
}
afterEach(() => { vi.unstubAllGlobals() })

it('restores a selected skill and shows the next missing socket before the next expansion', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value)
  })
  saveLinkSelection('g', 3, step, 0)
  saveSocketLimit('g', 3, step, 0, 2)
  const html = renderToStaticMarkup(h(SkillLinks, props))
  expect(html.match(/class="comp-active-row/g)).toHaveLength(1)
  expect(html).toMatch(/aria-label="2 sockets for Arc"[^>]*aria-pressed="true"/)
  expect(html).toMatch(/Next[^<]*<[^>]+>[^]*?Tempo/)
  expect(html).toContain('Socket 3')
  expect(html).toContain('Burn')
})

it('keeps checks visible but prevents acquiring, unchecking or setting sockets in a preview', () => {
  const html = renderToStaticMarkup(h(SkillLinks, { ...props, preview: true, changes: ['Add Spark'] }))
  const rows = html.match(/<button[^>]*class="comp-(?:active-row|sup-chip)[^>]*>/g) ?? []
  expect(rows).toHaveLength(5)
  expect(rows.every(row => row.includes('disabled=""'))).toBe(true)
  expect(html).toContain('Add Spark')
  expect(html).toContain('aria-pressed="true"')
  expect(html).not.toContain('sockets for Arc')
  expect(html).not.toContain('click to uncheck')
})

it('shows the correct target, cut and socket in the read-only shopping list', () => {
  const plan = planSkillGems(step, 3, { '3:a': true, '3:b': true, '3:s': true }, [1], 15)
  const html = renderToStaticMarkup(h(GemShoppingList, { plan }))
  expect(html).toContain('Uncut Support · Tier 3')
  expect(html).toContain('Arc #1')
  expect(html).toContain('Needs socket 2')
  expect(html).not.toContain('Burn')
  expect(html).not.toContain('Mark acquired')
})

it('uses the displayed variant’s manual stage for the build view and its shopping list', () => {
  const entry: LibraryEntry = {
    key: 'g', variant: 0, skillStep: 0, skillStepsByVariant: { 0: 0, 3: 1 }, checkedGems: props.checks,
    title: 'Guide', tags: [], url: '', hasBuild: true, variants: [], checkedGear: {}, notes: '', addedAt: 1, capturedAt: 1
  }
  const sheet = {
    variantIndex: 3, skillSteps: [{ ...step, name: 'Act I', index: 0, groups: [] }, step],
    rotations: [], spiritBudget: { total: 100, reserved: 0 }
  } as unknown as Poe2BuildSheet
  const html = renderToStaticMarkup(h(SkillsView, { entry, sheet, character: DEFAULT_CHARACTER }))
  expect(html).toContain('Tempo → Arc #2')
  expect(html).not.toContain('Pierce II → Arc #1')
  expect(html).toContain('2 sockets for Arc')
})

it('does not recommend clipboard matching when gem advice is disabled or a stream is unlinked', async () => {
  const state = await poe2.invoke('state:get')
  const companion = { ...state.companion, visible: true, skillStep: step, totalSteps: 2 }
  const disabled = { ...state, settings: { ...state.settings, ee2: { ...state.settings.ee2, watchClipboard: true, showGemAdvisor: false } } }
  const stream = { ...state, game: { ...state.game, cloud: 'candidate' as const } }
  const render = (current: typeof state) => renderToStaticMarkup(h(SkillDrawer, {
    guideKey: 'g', state: current, companion, meta: { variantIndex: 0 }
  }))
  expect(render(disabled)).not.toContain('Ctrl+C')
  expect(render(disabled)).toContain('Shift+F8')
  expect(render(stream)).not.toContain('Ctrl+C')
})
