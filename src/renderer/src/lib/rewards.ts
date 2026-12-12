import { useEffect, useState } from 'react'
import { remainingRewards } from '@shared/journey'
export const rewardKey = (build?: string) => 'journey:v1:' + (build ? 'build:' + build : 'unlinked')
export function useZoneTip(zone?: string, build?: string) {
  const key = rewardKey(build)
  const [, change] = useState(0)
  useEffect(() => {
    const listener = (event: StorageEvent) => {
      if (event.key === key) change((x) => x + 1)
    }
    window.addEventListener('storage', listener)
    return () => window.removeEventListener('storage', listener)
  }, [key])
  if (!zone) return
  let list: unknown
  try {
    list = JSON.parse(localStorage.getItem(key) ?? '[]')
  } catch {}
  return remainingRewards(zone, Array.isArray(list) ? list : [])[0]
}
