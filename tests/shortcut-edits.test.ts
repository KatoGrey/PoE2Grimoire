import { it, expect, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { HotkeyManager, assertShortcutEdit, validateAccelerator } from '../src/main/hotkeys'
import { resolveSingleVk } from '../src/main/live/panel-companion'
import { normalizeSettings } from '../src/main/settings'
import type { Ee2ConfigSummary } from '@shared/poe2-types'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import { shortcutBindings, shortcutIssues, shortcutPatch, type ShortcutBindings } from '@shared/shortcuts'

const base = DEFAULT_SETTINGS
const chords = shortcutBindings(base)
const ee2: Ee2ConfigSummary = {
  configPath: '',
  loadedAt: 10,
  restoreClipboard: false,
  mapStats: [],
  hotkeys: ['f12', 'Numpad2'],
  priceCheckHotkeys: ['Alt+F3'],
  overlayKey: 'Ctrl+Shift+Q'
}

function edit(changes: Partial<ShortcutBindings>, settings: Settings = base) {
  const next = { ...shortcutBindings(settings), ...changes }
  return { ...settings, ...shortcutPatch(settings, next) }
}

function shortcuts() {
  const held = new Map<string, () => void>()
  const calls: string[] = []
  const handlers = {
    toggleCodex: vi.fn(),
    toggleHud: vi.fn(),
    workspace: vi.fn(),
    openSearch: vi.fn(),
    togglePeek: vi.fn()
  }
  const manager = new HotkeyManager(
    {
      register(acc, handler) {
        calls.push('register ' + acc)
        if (acc === 'F11') throw new Error('Invalid for platform')
        if (held.has(acc) || acc === 'F10') return false
        held.set(acc, handler)
        return true
      },
      unregister(acc) {
        calls.push('release ' + acc)
        held.delete(acc)
      }
    },
    handlers
  )
  manager.apply(base.hotkeys, true)
  calls.length = 0
  return { held, calls, handlers, manager }
}

it('preserves saved legacy bindings until edited and permits unrelated changes and incremental repair', () => {
  const prior = normalizeSettings({
    hotkeys: { toggleHud: 'F5', toggleCodex: 'Control+c' },
    companion: { skillsKey: 'G', passivesKey: 'G' }
  })
  expect(prior.hotkeys.toggleCodex).toBe('Control+c')
  expect(prior.companion.passivesKey).toBe('G')
  expect(() => assertShortcutEdit(prior, { ...prior, autoHide: !prior.autoHide }, ee2)).not.toThrow()
  expect(() =>
    assertShortcutEdit(prior, edit({ toggleCodex: 'F8', passivesKey: 'P' }, prior), ee2)
  ).not.toThrow()
  expect(shortcutIssues(shortcutBindings(prior), ee2)).toMatchObject({
    toggleHud: expect.stringMatching(/Exchange/),
    skillsKey: expect.stringMatching(/Passive/i)
  })
  expect(prior.hotkeys.toggleHud).toBe('F5')
  expect(shortcutIssues(chords, null)).toEqual({})
})

it.each([
  'Escape',
  'esc',
  'Shift+F8',
  'control+c',
  'Alt+Ctrl+C',
  'AltGr+C',
  'Ctrl+AltGr+C',
  'Ctrl+K',
  'Ctrl+Shift+K',
  'Tab',
  'ArrowDown',
  'Ctrl+V',
  'Ctrl+X',
  'Shift+Enter',
  'num5',
  'Ctrl+A',
  'Shift+Tab',
  'Win+K',
  'Meta+4',
  'Ctrl+Numpad2',
  'Control+1',
  'Ctrl+9',
  'G',
  'Shift+P',
  'Ctrl',
  'ctrl++P',
  'constructor'
])('keeps fixed shortcuts, typing and unsuitable keys out of global registrations (%s)', (key) => {
  const { manager, calls } = shortcuts()
  expect(validateAccelerator(key).ok).toBe(false)
  expect(() => assertShortcutEdit(base, edit({ toggleHud: key }), null, manager)).toThrow()
  expect(calls).toEqual([])
})

it.each(['Control+D', 'F9', 'f5', 'Alt+D', 'Shift+Space', 'Shift+Control+Q', 'Alt+F3', 'F12', 'num2'])(
  'conflicts with default and custom Exiled Exchange bindings for %s',
  (key) => {
    expect(shortcutIssues({ ...chords, toggleHud: key }, ee2).toggleHud).toMatch(/Exiled Exchange/)
    expect(() => assertShortcutEdit(base, edit({ toggleHud: key }), ee2)).toThrow(/Exiled Exchange/)
  }
)

it('releases matching keys when EE2 is detected later, even with different naming conventions', () => {
  const { manager, held } = shortcuts()
  const next = edit({ toggleHud: 'Ctrl+numadd', toggleCodex: 'Control+Plus', workspace: 'Ctrl+Alt+F3' })
  const cfg = { ...ee2, hotkeys: ['Ctrl+NumpadAdd', 'Ctrl+Equal', 'AltGr+F3'] }
  manager.apply(next.hotkeys, true, null)
  expect(held.has('Ctrl+numadd')).toBe(true)
  const conflicts = manager.apply(next.hotkeys, true, cfg).conflicts
  expect(conflicts).toHaveLength(3)
  expect(held.has('Ctrl+numadd')).toBe(false)
  expect(held.has('Ctrl+Plus')).toBe(false)
  expect(held.has('Ctrl+Alt+F3')).toBe(false)
  for (const key of ['toggleCodex', 'toggleHud', 'workspace'] as const) {
    expect(shortcutIssues(shortcutBindings(next), cfg)[key]).toMatch(/Exiled Exchange/)
  }
})

it('accepts only distinct single panel keys that resolve to valid Windows keys', () => {
  for (const bad of ['Ctrl+G', 'Shift', 'Enter', 'Esc', 'F25', 'G+G', 'G+', 'Unknown', 'VolumeUp']) {
    expect(resolveSingleVk(bad)).toBeNull()
    expect(shortcutIssues({ ...chords, skillsKey: bad }, null).skillsKey).toBeTruthy()
    expect(() => assertShortcutEdit(base, edit({ skillsKey: bad }))).toThrow()
  }
  for (const [first, second] of [
    ['H', 'h'],
    ['num3', 'Numpad3'],
    ['PgUp', 'PageUp'],
    ['Plus', '='],
    ['ArrowDown', 'Down']
  ]) {
    expect(resolveSingleVk(first)).not.toBeNull()
    expect(resolveSingleVk(first)).toBe(resolveSingleVk(second))
    const next = edit({ skillsKey: first, passivesKey: second })
    expect(() => assertShortcutEdit(base, next)).toThrow(/also|already|same|both/i)
    expect(shortcutIssues(shortcutBindings(next)).passivesKey).toBeTruthy()
  }
  expect(() => assertShortcutEdit(base, edit({ skillsKey: 'P', passivesKey: 'G' }))).not.toThrow()
  expect(() => assertShortcutEdit(base, edit({ skillsKey: 'F6' }))).toThrow()
  expect(() => assertShortcutEdit(base, edit({ skillsKey: 'F12' }), ee2)).toThrow(/Exiled Exchange/)
  expect(() => assertShortcutEdit(base, edit({ passivesKey: 'F8', toggleHud: 'F8' }))).toThrow()
})

it('allows unbinding optional keys, requires the main panel and HUD and flags duplicate normalized chords', () => {
  const next = edit({ workspace: '', openSearch: '', togglePeek: '' })
  expect(() => assertShortcutEdit(base, next)).not.toThrow()
  expect(shortcutIssues(shortcutBindings(next))).toEqual({})
  for (const field of ['toggleHud', 'toggleCodex'] as const)
    expect(() => assertShortcutEdit(base, edit({ [field]: '' }))).toThrow()
  expect(() => assertShortcutEdit(base, edit({ workspace: 'SHIFT+F6' }))).toThrow()
  expect(() =>
    assertShortcutEdit(base, edit({ workspace: 'control+SHIFT+f2', openSearch: 'shift+ctrl+F2' }))
  ).toThrow()
  expect(edit({ openSearch: ' shift + control + f2 ' }).hotkeys.openSearch).toBe('Ctrl+Shift+F2')
})

it.each(['F10', 'F11'])('keeps working keys when a second OS registration fails or throws (%s)', (busy) => {
  const { manager, calls, held, handlers } = shortcuts()
  const prior = new Set(held.keys())
  const next = edit({ toggleCodex: 'F8', toggleHud: busy })
  expect(() => assertShortcutEdit(base, next, null, manager)).toThrow(busy)
  expect(new Set(held.keys())).toEqual(prior)
  expect(calls).not.toContain('release F6')
  expect(calls).not.toContain('release F7')
  held.get('F6')!()
  expect(handlers.toggleCodex).toHaveBeenCalledOnce()
})

it('atomically retargets a swap and checks new keys before releasing old ones', () => {
  const { manager, calls, held, handlers } = shortcuts()
  const swapped = edit({ toggleCodex: 'F7', toggleHud: 'F6' })
  assertShortcutEdit(base, swapped, null, manager)
  expect(manager.apply(swapped.hotkeys, true).errors).toEqual([])
  expect(calls).toEqual([])
  held.get('F6')!()
  expect(handlers.toggleHud).toHaveBeenCalledOnce()
  expect(handlers.toggleCodex).not.toHaveBeenCalled()
  const next = edit({ toggleHud: 'F8' }, swapped)
  assertShortcutEdit(swapped, next, null, manager)
  expect(manager.apply(next.hotkeys, true).errors).toEqual([])
  expect(calls).toEqual(['register F8', 'release F6'])
  held.get('F8')!()
  expect(handlers.toggleHud).toHaveBeenCalledTimes(2)
  manager.apply(next.hotkeys, false)
  expect(held.size).toBe(0)
})

it('releases pending registrations after aborted or inactive edits', async () => {
  const { manager, held } = shortcuts()
  const next = edit({ toggleCodex: 'F8' })
  assertShortcutEdit(base, next, null, manager)
  await Promise.resolve()
  expect(held.has('F8')).toBe(false)
  expect(held.has('F6')).toBe(true)
  assertShortcutEdit(base, next, null, manager)
  manager.apply(next.hotkeys, false)
  expect(held.size).toBe(0)
  manager.dispose()
})

it('keeps only the configured resume key on pause, releases on blur and reclaims on resume', () => {
  const { manager, held, handlers, calls } = shortcuts()
  const next = edit({ toggleCodex: 'Alt+F8' })
  assertShortcutEdit(base, next, null, manager)
  expect(manager.apply(next.hotkeys, true, null, true).errors).toEqual([])
  expect(Array.from(held.keys())).toEqual(['Alt+F8'])
  held.get('Alt+F8')!()
  expect(handlers.toggleCodex).toHaveBeenCalledOnce()
  manager.apply(next.hotkeys, false, null, true)
  expect(held.size).toBe(0)
  manager.apply(next.hotkeys, true, null, true)
  expect(Array.from(held.keys())).toEqual(['Alt+F8'])
  calls.length = 0
  manager.apply(next.hotkeys, true, null, false)
  expect(calls).not.toContain('release Alt+F8')
  expect(new Set(held.keys())).toEqual(new Set(Object.values(next.hotkeys)))
})

it('respects EE2 and edited optional keys during pause', () => {
  const { manager, held } = shortcuts()
  const next = edit({ openSearch: 'F8' })
  const config = { ...ee2, hotkeys: ['F6'] }
  assertShortcutEdit(base, next, config, manager)
  const res = manager.apply(next.hotkeys, true, config, true)
  expect(res.conflicts).toHaveLength(1)
  expect(held.size).toBe(0)
  manager.apply(next.hotkeys, true, null, false)
  expect(held.has('F8')).toBe(true)
})

it('renders understandable key controls, conflict hints and save and reset buttons', async () => {
  const { ShortcutSettings } = await import('../src/renderer/src/components/ShortcutSettings')
  const settings = edit({ toggleCodex: 'F12', skillsKey: 'P' })
  const html = renderToStaticMarkup(createElement(ShortcutSettings, { settings, config: ee2 }))
  expect(html.match(/<input/g)).toHaveLength(7)
  expect(html).toContain('aria-invalid="true"')
  expect(html).toContain('Exiled Exchange 2')
  expect(html).toContain('Save shortcuts')
  expect(html).toContain('Use defaults')
  expect(html).toContain('Shift+F8')
})
