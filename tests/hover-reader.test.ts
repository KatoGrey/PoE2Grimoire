import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { Inlays } from '../src/main/live/inlays'
import { GameDataStore } from '../src/main/gamedata/store'
import { normalizeSettings } from '../src/main/settings'
import type { CompanionState } from '../src/shared/poe2-types'

const env = vi.hoisted(() => ({ pointer: { x: 450, y: 400 }, spawn: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: env.spawn }))
vi.mock('electron', () => ({
  screen: {
    getCursorScreenPoint: () => ({ ...env.pointer }),
    dipToScreenRect: (_: unknown, rect: unknown) => rect,
    screenToDipRect: (_: unknown, rect: unknown) => rect
  }
}))

it('reads once per inspection press, drops outdated OCR and stops when disabled', async () => {
  vi.useFakeTimers()
  const input = new PassThrough(),
    output = new PassThrough(),
    kill = vi.fn()
  const child = Object.assign(new EventEmitter(), {
    stdin: input,
    stdout: output,
    stderr: new PassThrough(),
    kill
  })
  env.spawn.mockReturnValue(child)
  const show = vi.fn(),
    hide = vi.fn()
  let foreground = false
  let pressed = false
  const state = {
    skillStep: {
      name: 'Act 2',
      groups: [{ active: { name: 'Viper Strike' }, supports: [{ name: 'Vampirism' }] }]
    }
  } as unknown as CompanionState
  const runner = new Inlays('fixture', new GameDataStore('unused'), {
    game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
    available: () => foreground,
    inspectHeld: () => pressed,
    cloud: () => false,
    hwnd: () => 1n,
    keys: () => ({ skills: false, cancel: false }),
    avoid: () => [],
    current: () => null,
    build: () => ({ state, gear: [] }),
    show,
    hide,
    changed: () => {}
  })
  const options = normalizeSettings({ inlay: { hover: true, prices: false, delay: 400 } }).inlay
  const lines = JSON.stringify([{ text: 'VIPER STRIKE', x: 254, y: 220, width: 152, height: 18 }]) + '\n'
  try {
    runner.configure(options, 'Standard')
    await vi.advanceTimersByTimeAsync(1200)
    expect(env.spawn).not.toHaveBeenCalled()
    foreground = true
    await vi.advanceTimersByTimeAsync(3000)
    expect(env.spawn).not.toHaveBeenCalled()
    pressed = true
    await vi.advanceTimersByTimeAsync(500)
    expect(input.read().toString()).toBe('viewport 0 0 1600 900 0\n')
    env.pointer.x += 100
    output.write(lines)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(4000)
    expect(input.read()).toBeNull()
    pressed = false
    await vi.advanceTimersByTimeAsync(150)
    pressed = true
    await vi.advanceTimersByTimeAsync(500)
    expect(input.read().toString()).toBe('viewport 0 0 1600 900 0\n')
    output.write(lines)
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][2].links[0]).toMatchObject({ name: 'Vampirism', socket: 1 })
    env.pointer = { x: 290, y: 228 }
    await vi.advanceTimersByTimeAsync(50)
    expect(show).toHaveBeenCalledTimes(2)
    expect(show.mock.calls[1][2].name).toBe('Viper Strike')
    expect(input.read()).toBeNull()
    hide.mockClear()
    foreground = false
    await vi.advanceTimersByTimeAsync(100)
    expect(hide).toHaveBeenCalled()
    runner.configure({ ...options, hover: false }, 'Standard')
    expect(kill).toHaveBeenCalledOnce()
    expect(runner.status.reader).toBe('Off')
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    runner.stop()
    vi.useRealTimers()
  }
})

it('prices a stacked label under a stationary pointer and retains its count on cached hover', async () => {
  vi.useFakeTimers()
  const input = new PassThrough()
  const output = new PassThrough()
  env.spawn.mockReturnValue(
    Object.assign(new EventEmitter(), {
      stdin: input,
      stdout: output,
      stderr: new PassThrough(),
      kill: vi.fn()
    })
  )
  const show = vi.fn()
  const data = new GameDataStore('unused')
  vi.spyOn(data, 'get').mockReturnValue({ items: { belt: { name: 'Leather Belt', item_class: 'Belts' } } })
  let held = false
  const runner = new Inlays('fixture', data, {
    game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
    available: () => true,
    inspectHeld: () => held,
    cloud: () => true,
    hwnd: () => 37n,
    keys: () => ({ skills: false, cancel: false }),
    avoid: () => [],
    current: () => null,
    build: () => ({ state: {} as CompanionState, gear: [] }),
    show,
    hide: vi.fn(),
    changed: vi.fn()
  })
  vi.spyOn(runner.market, 'leagues').mockResolvedValue(['Standard'])
  vi.spyOn(runner.market, 'load').mockImplementation(async (_, category) => {
    const value = { unit: 'exalted', low: 5, high: 5 }
    if (category === 'Currency') return new Map([['divineorb', { ...value, name: 'Divine Orb' }]])
    if (category === 'UniqueWeapons') return new Map([['widowhail', { ...value, name: 'Widowhail' }]])
    return new Map()
  })
  try {
    env.pointer = { x: 450, y: 400 }
    runner.configure(normalizeSettings({ inlay: { hover: true } }).inlay, 'Standard')
    await vi.advanceTimersByTimeAsync(925)
    held = true
    await vi.advanceTimersByTimeAsync(40)
    expect(input.read()?.toString()).toBe('stream 37 viewport 0 0 1600 900 0\n')
    output.write(
      JSON.stringify([
        { x: 80, y: 210, width: 100, height: 18, text: 'Widowhail' },
        { x: 410, y: 394, width: 140, height: 7, text: '12x Divine Orb' },
        { x: 520, y: 520, width: 125, height: 19, text: 'Leather Belt' }
      ]) + '\n'
    )
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][2].name).toBe('Divine Orb')
    expect(show.mock.calls[0].slice(3)).toEqual(['Currency', 12])
    // A base with no matching build target cannot produce an inlay.
    expect(runner.status.reader).toBe('Hover · 2 labels')
    held = false
    env.pointer.x += 300
    await vi.advanceTimersByTimeAsync(40)
    env.pointer.x -= 300
    await vi.advanceTimersByTimeAsync(40)
    expect(show).toHaveBeenCalledTimes(2)
    expect(show.mock.calls[1].slice(3)).toEqual(['Currency', 12])
    expect(input.read()).toBeNull()
  } finally {
    runner.stop()
    vi.useRealTimers()
  }
})
