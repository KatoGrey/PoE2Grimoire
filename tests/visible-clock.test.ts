import { expect, it, vi } from 'vitest'
import { watchVisibleClock } from '../src/renderer/src/lib/visible-clock'

it('stops ticking while hidden, catches up immediately and never duplicates timers', () => {
  vi.useFakeTimers()
  try {
    const page = Object.assign(new EventTarget(), { hidden: true })
    const tick = vi.fn()
    const toggle = (hidden: boolean) => {
      page.hidden = hidden
      page.dispatchEvent(new Event('visibilitychange'))
    }
    const stop = watchVisibleClock(page, 1000, tick)
    vi.advanceTimersByTime(60_000)
    expect(tick).not.toHaveBeenCalled()
    toggle(false)
    expect(tick).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(2000)
    expect(tick).toHaveBeenCalledTimes(3)
    toggle(true)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    toggle(false)
    expect(tick).toHaveBeenCalledTimes(4)
    toggle(false)
    expect(vi.getTimerCount()).toBe(1)
    stop()
    toggle(true)
    toggle(false)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
