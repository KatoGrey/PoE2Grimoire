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
    skillStep: { name: 'Act 2', groups: [{ active: { name: 'Viper Strike' }, supports: [{ name: 'Vampirism' }] }] }
  } as unknown as CompanionState
  const runner = new Inlays('fixture', new GameDataStore('unused'), {
    game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
    available: () => foreground,
    inspectHeld: () => pressed,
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
    expect(input.read().toString()).toBe('read\n')
    env.pointer.x += 100
    output.write(lines)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(4000)
    expect(input.read()).toBeNull()
    pressed = false
    await vi.advanceTimersByTimeAsync(150)
    pressed = true
    await vi.advanceTimersByTimeAsync(500)
    expect(input.read().toString()).toBe('read\n')
    output.write(lines)
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][2].links[0]).toMatchObject({ name: 'Vampirism', socket: 1 })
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
