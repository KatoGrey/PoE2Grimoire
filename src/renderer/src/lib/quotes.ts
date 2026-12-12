import { useEffect, useState } from 'react'
import type { EconomyResponse, EconomyCategory } from '@shared/economy'
import { poe2 } from './bridge'
export function useRates(league: string, enabled = true, type: EconomyCategory = 'Currency') {
  const [data, setData] = useState<EconomyResponse>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    setData(undefined)
    setError(false)
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout>
    const refresh = () =>
      void poe2
        .invoke('economy:explore', { league, type })
        .then((v) => {
          if (!live) return
          setData(v)
          setError(!v)
          const next = v?.retryAt ?? (v?.fetched ? v.fetched + 3600000 : Date.now() + 60000)
          timer = setTimeout(refresh, Math.max(30000, next - Date.now() + 500))
        })
        .catch(() => {
          if (live) {
            setData(undefined)
            setError(true)
            timer = setTimeout(refresh, 60000)
          }
        })
    refresh()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [league, enabled, type])
  return { data: data?.league === league && data.type === type ? data : undefined, error }
}
