import { afterEach, describe, expect, it, vi } from 'vitest'
import { IdleWindow, deliveries, HotCache } from '../src/main/live/resources'

afterEach(() => vi.useRealTimers())

describe('gameplay resources', () => {
  it('sends a final hide update, sleeps in the background, and wakes with fresh state', () => {
    const target = { codex: false, hud: false, companion: false, bubble: false }
    expect(deliveries(target, true, false)).toEqual({ ...target, codex: true })
    expect(deliveries(target, false, false)).toBeUndefined()
    expect(deliveries({ ...target, bubble: true }, false, false)).toEqual({ ...target, bubble: true })
    expect(deliveries({ ...target, codex: true }, false, false)).toEqual({ ...target, codex: true })
    expect(deliveries(target, false, true)).toEqual({ ...target, codex: true })
  })

  it('keeps repeated checks warm and only frees an idle hidden window once', () => {
    vi.useFakeTimers()
    const events: string[] = []
    const lease = new IdleWindow(() => ({
      visible: false, unhook: () => events.push('unhook'),
      win: { isDestroyed: () => false, destroy: () => events.push('destroy') }
    }), 100)
    expect(lease.current).toBeUndefined()
    const first = lease.open()
    lease.rest()
    vi.advanceTimersByTime(92)
    expect(lease.open()).toBe(first)
    vi.advanceTimersByTime(98)
    expect(events).toEqual([])
    lease.rest()
    vi.advanceTimersByTime(80)
    lease.rest()
    vi.advanceTimersByTime(20)
    expect(events).toEqual(['unhook','destroy'])
    expect(lease.current).toBeUndefined()
    expect(lease.open()).not.toBe(first)
  })

  it('does not dispose a live window and cancels pending work at shutdown', () => {
    vi.useFakeTimers()
    const destroy = vi.fn()
    const lease = new IdleWindow(() => ({ visible: true as boolean, unhook: vi.fn(), win: { isDestroyed: () => false, destroy } }), 10)
    const first = lease.open()
    lease.rest()
    vi.advanceTimersByTime(20)
    first.visible = false
    lease.rest()
    lease.stop()
    vi.advanceTimersByTime(20)
    expect(destroy).not.toHaveBeenCalled()
    expect(first.unhook).toHaveBeenCalledOnce()
  })

  it('keeps enabled windows ready throughout play and releases them when the session ends', () => {
    vi.useFakeTimers()
    const destroy = vi.fn()
    const lease = new IdleWindow(() => ({ visible: false, unhook: vi.fn(), win: { isDestroyed: () => false, destroy } }), 100)
    lease.prepare(true)
    expect(lease.current).toBeDefined()
    const first = lease.open()
    lease.rest()
    vi.advanceTimersByTime(500)
    expect(lease.current).toBe(first)
    lease.prepare(false)
    vi.advanceTimersByTime(100)
    expect(lease.current).toBeUndefined()
    expect(destroy).toHaveBeenCalledOnce()
  })

  it('evicts large inactive trees incrementally and keeps the one being used', () => {
    const c = new HotCache<number>(3)
    c.set('playing', 1)
    c.set('old', 2)
    c.set('recent', 3)
    expect(c.get('playing')).toBe(1)
    c.set('new', 4)
    expect(c.get('old')).toBeUndefined()
    c.set('new', 5)
    expect(c.get('new')).toBe(5)
    expect(c.get('playing')).toBe(1)
    expect(c.get('recent')).toBe(3)
    c.clear()
    expect(c.get('playing')).toBeUndefined()
  })
})
