import { useEffect, useState } from 'react'

// The elapsed time comes from timestamps, so no ticks are needed while hidden.
export function watchVisibleClock(page: EventTarget & { hidden: boolean }, period: number, tick: () => void) {
  let timer: ReturnType<typeof setInterval> | undefined
  const stop = () => {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }
  const sync = () => {
    if (page.hidden) return stop()
    if (timer !== undefined) return
    tick()
    timer = setInterval(tick, period)
  }
  page.addEventListener('visibilitychange', sync)
  sync()
  return () => {
    page.removeEventListener('visibilitychange', sync)
    stop()
  }
}

export function useVisibleClock(period: number, since?: number, count = 0) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!since && !count) return
    return watchVisibleClock(document, period, () => setNow(Date.now()))
  }, [period, since, count])
  return now
}
