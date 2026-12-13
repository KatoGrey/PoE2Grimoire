import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageIdle, canUnload } from '../src/main/web/idle'

afterEach(() => vi.useRealTimers())
const base = {
  url: 'https://maxroll.gg/poe2/build-guides/guide-name',
  edited: false, loading: false, active: false, interacted: false, playing: false
}
describe('Maxroll idle views', () => {
  it('keeps editors, authentication, and user input alive', () => {
    expect(canUnload(base)).toBe(true)
    expect(canUnload({ ...base, interacted: true })).toBe(true)
    expect(canUnload({ ...base, url: 'https://maxroll.gg/poe2/' })).toBe(true)
    for (const url of ['https://maxroll.gg/poe2/planner','https://discord.com/oauth2/authorize',
      'https://example.org/poe2', 'https://maxroll.gg/poe2/account', 'about:blank']) {
      expect(canUnload({ ...base, url })).toBe(false)
    }
    const saved = { ...base, url: 'https://maxroll.gg/poe2/planner/ab34cd#2' }
    expect(canUnload(saved)).toBe(true)
    expect(canUnload({ ...saved, interacted: true })).toBe(false)
    for (const key of ['edited','active','playing','loading']) {
      expect(canUnload({ ...base, [key]: true })).toBe(false)
    }
  })

  it('detaches once after a grace period, cancels on reopen, and retries a busy page', () => {
    vi.useFakeTimers()
    const suspend = vi.fn().mockReturnValueOnce(false).mockReturnValue(true)
    const idle = new PageIdle(suspend, 100)
    idle.hidden()
    vi.advanceTimersByTime(95)
    idle.visible()
    vi.advanceTimersByTime(110)
    expect(suspend).not.toHaveBeenCalled()
    idle.hidden()
    vi.advanceTimersByTime(90)
    idle.hidden()
    vi.advanceTimersByTime(10)
    expect(suspend).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(400)
    expect(suspend).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })
})
