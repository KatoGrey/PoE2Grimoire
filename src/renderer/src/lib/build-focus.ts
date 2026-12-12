import { useEffect, useRef } from 'react'
import type { BuildFocus } from '@shared/ipc'
// A build view can mount after the command, or already be visible. Consume once and only on the intended guide.
let waiting: { key: string; variant?: number; focus: BuildFocus; at: number } | undefined
const event = 'grimoire:build-focus'
export function focusBuild(key?: string, variant?: number, focus?: BuildFocus) {
  waiting = key && focus ? { key, variant, focus, at: Date.now() } : undefined
  if (waiting) window.dispatchEvent(new Event(event))
}
export function useBuildFocus<K extends BuildFocus['kind']>(
  kind: K,
  key: string,
  variant: number,
  handle: (focus: Extract<BuildFocus, { kind: K }>) => void | false
) {
  const latest = useRef(handle)
  latest.current = handle
  useEffect(() => {
    const consume = () => {
      if (
        !waiting ||
        waiting.key !== key ||
        waiting.focus.kind !== kind ||
        (waiting.variant != null && waiting.variant !== variant) ||
        Date.now() - waiting.at > 8000
      )
        return
      const value = waiting.focus
      if (latest.current(value as Extract<BuildFocus, { kind: K }>) !== false) waiting = undefined
    }
    consume()
    window.addEventListener(event, consume)
    return () => window.removeEventListener(event, consume)
  }, [key, variant, kind])
}
