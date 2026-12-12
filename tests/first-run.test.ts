import { it, expect } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_SETTINGS as settings, type AppState } from '@shared/types'
import { FirstRun, importComplete } from '../src/renderer/src/views/FirstRun'
const render = (override: Partial<AppState>) => {
  const state = {
    settings,
    library: [],
    character: { level: 1 },
    ee2: { config: null, detected: false, conflicts: [] },
    hotkeyErrors: [],
    game: { running: false },
    displays: [{ width: 1920, height: 1080, primary: true }],
    ...override
  } as unknown as AppState
  return renderToStaticMarkup(h(FirstRun, { state, go: () => {}, finish: () => {}, configure: () => {} }))
}
it('offers standalone import without assuming a client or price checker is installed', () => {
  const html = render({})
  expect(html).toContain('Browse Maxroll')
  expect(html).toContain('Import a build')
  expect(html).toContain('Waiting for Path of Exile 2')
  expect(html).toContain('1920')
  expect(html).not.toContain('Link this session')
})
it('accepts a short planner ID and waits for capture before completing setup', () => {
  expect(render({})).not.toContain('type="url"')
  expect(importComplete({ ok: true, key: 'guide:test', pending: true })).toBe(false)
  expect(importComplete({ ok: false, error: 'Offline' })).toBe(false)
  expect(importComplete({ ok: true, key: 'planner:5b9x6007' })).toBe(true)
})
it('describes the actual dock target when the game is on a different display', () => {
  const displays = [
    { id: '11', label: 'Game display', hasGame: true, primary: true, width: 5120, height: 2160, scale: 1.5 },
    {
      id: '12',
      label: 'Companion display',
      hasGame: false,
      primary: false,
      width: 1920,
      height: 1080,
      scale: 1
    }
  ]
  expect(render({ displays })).toContain('Game display')
  expect(render({ displays, settings: { ...settings, display: '12' } })).toContain('Companion display')
  expect(render({ displays, settings: { ...settings, display: '13' } })).toContain('Game display')
})
it('requires confirmation before linking a candidate stream and reflects remapped controls', () => {
  const html = render({
    settings: {
      ...settings,
      geForceNow: true,
      geForceNowBrowser: true,
      hotkeys: { ...settings.hotkeys, toggleCodex: 'F12' }
    },
    game: { foreground: false, running: false, cloud: 'candidate' }
  })
  expect(html).toContain('Link this session')
  expect(html).not.toContain('Ctrl+C')
  expect(html).toContain('Shift+F8')
  expect(html).toContain('F12')
  expect(html).not.toContain('Stream linked')
  const linked = render({
    settings: { ...settings, geForceNow: true },
    game: { foreground: false, running: true, cloud: 'bound' }
  })
  expect(linked).toContain('Stream linked')
  expect(linked).not.toContain('Link this session')
})
