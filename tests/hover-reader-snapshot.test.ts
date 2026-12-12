import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HoverReader } from '../src/main/live/reader'
import type { SnapshotPort } from '../src/main/live/snapshot'
import type { Box, Point } from '../src/main/live/hover'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn }))
const left = { text: 'Divine Orb', x: -4800, y: 400, width: 160, height: 40 }
const right = { text: 'Viper Strike', x: -400, y: 800, width: 180, height: 40 }
const viewport = { x: -2560, y: 0, width: 2560, height: 720 }
const scale = (r: Box, ratio: number) => ({
  x: r.x * ratio,
  y: r.y * ratio,
  width: r.width * ratio,
  height: r.height * ratio
})
const tick = () => vi.advanceTimersByTimeAsync(48)
const running: HoverReader[] = []
beforeEach(() => {
  vi.useFakeTimers()
  spawn.mockReset()
})
afterEach(() => {
  running.splice(0).forEach((r) => r.stop())
  vi.useRealTimers()
})

function harness() {
  const stdin = new PassThrough(),
    stdout = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdin, stdout, stderr: new PassThrough(), kill: vi.fn() })
  spawn.mockReturnValue(child)
  const state = {
    game: { ...viewport } as Box | undefined,
    pointer: { x: -2360, y: 212 } as Point | undefined,
    keys: {
      skills: false,
      passives: false,
      cancel: false,
      inspect: false,
      modified: false,
      inspectBlocked: false
    },
    tooltip: false,
    avoid: [] as Box[],
    cloud: false,
    hwnd: 0n
  }
  const accept = vi.fn(),
    hide = vi.fn(),
    status = vi.fn(),
    onLabel = vi.fn()
  const port: SnapshotPort = {
    game: () => state.game,
    keys: () => state.keys,
    delay: 150,
    cloud: () => state.cloud,
    hwnd: () => state.hwnd,
    toDip: (box) => scale(box, 0.5),
    toPhysical: (box) => scale(box, 2),
    known: (text) => ['Divine Orb', 'Viper Strike'].includes(text),
    avoid: () => state.avoid,
    onLabel
  }
  const reader = new HoverReader(
    'fixture',
    () => state.tooltip,
    () => state.pointer,
    hide,
    accept,
    status,
    port
  )
  running.push(reader)
  reader.start()
  return {
    state,
    reader,
    accept,
    hide,
    status,
    onLabel,
    child,
    request: () => stdin.read()?.toString(),
    respond: (lines: unknown = [left, right]) => stdout.write(JSON.stringify(lines) + '\n')
  }
}

it('uses one viewport snapshot for repeated hovers, and a second G closes without reading', async () => {
  const h = harness()
  await vi.advanceTimersByTimeAsync(6000)
  expect(spawn).not.toHaveBeenCalled()
  h.state.keys.skills = true
  await tick()
  expect(h.request()).toBe('viewport -5120 0 5120 1440 150\n')
  h.respond()
  await tick()
  expect(h.status).toHaveBeenCalledWith('Hover · 2 labels')
  expect(h.onLabel).toHaveBeenCalledWith(h.state.pointer, { ...left, ...scale(left, 0.5) })
  await vi.advanceTimersByTimeAsync(500)
  expect(h.onLabel).toHaveBeenCalledOnce()
  h.state.keys.skills = false
  h.state.pointer = { x: -164, y: 406 }
  await tick()
  expect(h.onLabel).toHaveBeenCalledTimes(2)
  expect(h.onLabel.mock.calls[1][1].text).toBe('Viper Strike')
  h.state.pointer = { x: -900, y: 200 }
  h.hide.mockClear()
  await tick()
  expect(h.hide).toHaveBeenCalledOnce()
  h.state.keys.skills = true
  await tick()
  h.state.pointer = { x: -2360, y: 212 }
  await tick()
  expect(h.onLabel).toHaveBeenCalledTimes(2)
  expect(h.request()).toBeUndefined()
})

it('inspects the current tooltip on Shift+F8, then only uses exact visible cached labels', async () => {
  const h = harness()
  h.state.tooltip = true
  await tick()
  expect(h.request()).toBe('viewport -5120 0 5120 1440 0\n')
  const body = { text: 'Stack Size: 3/10', x: -4800, y: 455, width: 150, height: 35 }
  h.respond([left, body, right, { ...left, x: -1500, text: 'Pick up Divine Orb' }])
  expect(h.accept).toHaveBeenCalledWith(h.state.pointer, [left, body])
  await tick()
  expect(h.onLabel).not.toHaveBeenCalled()
  h.state.pointer = { x: -720, y: 214 }
  await tick()
  expect(h.onLabel).not.toHaveBeenCalled()
  h.state.pointer = { x: -167, y: 409 }
  await tick()
  expect(h.onLabel).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(90000)
  expect(h.request()).toBeUndefined()
  expect(h.status).toHaveBeenLastCalledWith('Ready · Shift+F8')
  h.state.pointer = { x: -2360, y: 212 }
  await tick()
  expect(h.onLabel).toHaveBeenCalledOnce()
})

it('supports a one-shot local inspect without a persistent screen scan', async () => {
  const h = harness()
  h.state.keys.inspect = true
  await tick()
  expect(h.request()).toBeUndefined()
  h.state.keys.inspect = false
  await tick()
  expect(h.request()).toBe('read\n')
  h.respond([left])
  await vi.advanceTimersByTimeAsync(1000)
  expect(h.request()).toBeUndefined()
  expect(h.accept).toHaveBeenCalledOnce()
  h.state.pointer = { x: -164, y: 406 }
  await tick()
  expect(h.onLabel).not.toHaveBeenCalled()
})

it.each(['foreground', 'bounds', 'escape', 'clear', 'timeout'] as const)(
  'drops pending results after %s and never retries a held key',
  async (reason) => {
    const h = harness()
    h.state.keys.passives = true
    await tick()
    expect(h.request()).toContain('viewport')
    if (reason === 'foreground') h.state.game = undefined
    if (reason === 'bounds') h.state.game!.width -= 200
    if (reason === 'escape') h.state.keys.cancel = true
    if (reason === 'clear') h.reader.clear()
    if (reason === 'timeout') await vi.advanceTimersByTimeAsync(7000)
    await tick()
    h.state.game = { ...viewport }
    h.state.keys.cancel = false
    h.respond()
    await vi.advanceTimersByTimeAsync(500)
    expect(h.request()).toBeUndefined()
    expect(h.accept).not.toHaveBeenCalled()
    expect(h.onLabel).not.toHaveBeenCalled()
    expect(h.child.kill).toHaveBeenCalledOnce()
  }
)

it('ignores invalid, offscreen, covered and ambiguous OCR hits', async () => {
  const h = harness()
  h.state.keys.skills = true
  h.state.avoid = [{ x: -2400, y: 200, width: 90, height: 20 }]
  await tick()
  h.respond([
    left,
    { ...left, x: 1000 },
    { ...left, width: -1 },
    null,
    1,
    { ...left, text: 'You have picked up Divine Orb' },
    right,
    { ...right, text: 'Divine Orb' }
  ])
  await tick()
  h.state.pointer = { x: -164, y: 406 }
  await tick()
  expect(h.onLabel).not.toHaveBeenCalled()
})

it('discards expired cache and all pending reads on stop', async () => {
  const h = harness()
  h.state.keys.skills = true
  await tick()
  h.respond()
  await tick()
  expect(h.onLabel).toHaveBeenCalledOnce()
  h.reader.stop()
  expect(h.child.kill).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
  h.state.pointer = { x: -164, y: 406 }
  h.respond()
  await tick()
  expect(h.onLabel).toHaveBeenCalledOnce()
})

it('a close event before the next poll consumes the closing key edge', async () => {
  const h = harness()
  h.state.keys.skills = true
  await tick()
  expect(h.request()).toContain('viewport')
  h.respond()
  h.state.keys.skills = false
  await tick()
  h.state.keys.skills = true
  h.reader.clear()
  await tick()
  expect(h.request()).toBeUndefined()
  expect(h.status).toHaveBeenLastCalledWith('Ready · Shift+F8')
})

it('drops visible labels on foreground loss, even when held on return', async () => {
  const h = harness()
  h.state.keys.skills = true
  await tick()
  h.request()
  h.respond()
  expect(h.onLabel).toHaveBeenCalledOnce()
  h.state.game = undefined
  await tick()
  h.state.game = { ...viewport }
  h.state.pointer = { x: -164, y: 406 }
  await tick()
  expect(h.onLabel).toHaveBeenCalledOnce()
  expect(h.request()).toBeUndefined()
})

it('uses only exact stack-prefixed names and excludes unknown labels', async () => {
  const h = harness()
  h.state.keys.skills = true
  await tick()
  h.respond([
    { ...left, text: '3x Divine Orb' },
    { ...right, text: 'This grants Viper Strike' }
  ])
  expect(h.onLabel).toHaveBeenCalledWith(h.state.pointer, { ...left, ...scale(left, 0.5) })
  expect(h.status).toHaveBeenLastCalledWith('Hover · 1 label')
})

it('requires a verified stream HWND before a cloud request and drops replaced targets', async () => {
  const h = harness()
  h.state.cloud = true
  h.state.keys.skills = true
  await tick()
  expect(h.request()).toBeUndefined()
  h.state.keys.skills = false
  h.state.hwnd = 4294967297n
  await tick()
  h.state.keys.skills = true
  await tick()
  expect(h.request()).toBe('stream 4294967297 viewport -5120 0 5120 1440 150\n')
  h.state.hwnd = 77n
  h.respond()
  await tick()
  expect(h.onLabel).not.toHaveBeenCalled()
  expect(h.request()).toBeUndefined()
})

it('discards stream hits when authorization ends even if the local game is the same size', async () => {
  const h = harness()
  h.state.cloud = true
  h.state.hwnd = 912n
  h.state.keys.skills = true
  await tick()
  h.request()
  h.respond()
  expect(h.onLabel).toHaveBeenCalledOnce()
  h.state.cloud = false
  h.state.pointer = { x: -164, y: 406 }
  await tick()
  expect(h.onLabel).toHaveBeenCalledOnce()
  expect(h.request()).toBeUndefined()
})

it('cannot create a second key edge by releasing a modifier while G or Alt is held', async () => {
  const h = harness()
  h.state.keys.modified = true
  h.state.keys.skills = true
  await tick()
  h.state.keys.modified = false
  await tick()
  h.state.keys.skills = false
  h.state.keys.inspect = true
  h.state.keys.inspectBlocked = true
  await tick()
  h.state.keys.inspectBlocked = false
  await tick()
  expect(h.request()).toBeUndefined()
  expect(spawn).not.toHaveBeenCalled()
})

it.each(['cancel', 'modifier', 'panel', 'focus', 'stream', 'resize'] as const)(
  'cancels pending Left Alt taps on %s and never reads on release',
  async (reason) => {
    const h = harness()
    h.state.keys.inspect = true
    h.state.keys.modified = true
    await tick()
    if (reason === 'cancel') h.state.keys.cancel = true
    if (reason === 'modifier') h.state.keys.inspectBlocked = true
    if (reason === 'panel') h.state.keys.skills = true
    if (reason === 'focus') h.state.game = undefined
    if (reason === 'stream') {
      h.state.cloud = true
      h.state.hwnd = 32n
    }
    if (reason === 'resize') h.state.game!.width -= 200
    await tick()
    h.state.game = { ...viewport }
    h.state.cloud = false
    h.state.keys.cancel = h.state.keys.inspectBlocked = h.state.keys.skills = false
    await tick()
    h.state.keys.inspect = h.state.keys.modified = false
    await tick()
    expect(spawn).not.toHaveBeenCalled()
  }
)
