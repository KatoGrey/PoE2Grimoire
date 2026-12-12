import { useEffect, useMemo, useReducer } from 'react'
import { mergeCraftPrices } from '@shared/craft-prices'
import { marketLifetime } from '@shared/economy'
import type { useRates } from './quotes'

type Board = ReturnType<typeof useRates>

export function useCraftPrices(
  league: string,
  enabled: boolean,
  first: Board,
  second?: Board,
  third?: Board
) {
  const [revision, expire] = useReducer((n: number) => n + 1, 0)
  const { data: a } = first
  const b = second?.data
  const c = third?.data
  const prices = useMemo(
    () => mergeCraftPrices(league, enabled ? [a, b, c] : []),
    [league, enabled, a, b, c, revision]
  )

  // Retire a snapshot at expiry, even if the refresh request is still in flight.
  useEffect(() => {
    if (!prices.fetched) return
    const wait = Math.max(0, prices.fetched + marketLifetime - Date.now())
    const timer = setTimeout(expire, wait)
    return () => clearTimeout(timer)
  }, [prices])

  const loading = [first, second, third].some((board) => board && !board.data && !board.error)
  const available = Object.keys(prices.mergedRates).length > 0
  const status = !enabled
    ? 'Prices off'
    : available
      ? 'poe.ninja estimates'
      : loading
        ? 'Checking prices…'
        : 'Prices unavailable'
  const source =
    available && prices.fetched
      ? league + ' · poe.ninja · Oldest snapshot ' + new Date(prices.fetched).toLocaleTimeString()
      : league + ' · ' + status
  return { ...prices, status, source }
}
