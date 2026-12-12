import { marketLifetime, type EconomyResponse, type ExchangeRate } from './economy'
import { observed, recent } from './deal-math'

export type Sample = { ts: number; league: string; unit: string; rows: [string, number][] }
const validPrice = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const validText = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 160
const within = (at: number, now: number) => at <= now && at > now - marketLifetime * 168
const latest = (at: number) => Math.floor(at / marketLifetime)
const cap = 168
// Bounded local observations of the currency board only. These are never reused for appraisals.
export function readWindow(raw: string | null, now = Date.now()): Sample[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw || '[]')
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const byHour = new Map<number, Sample>()
  for (const it of parsed.slice(-cap)) {
    if (
      !it ||
      !validPrice(it.ts) ||
      !within(it.ts, now) ||
      !validText(it.league) ||
      !validText(it.unit) ||
      !Array.isArray(it.rows)
    )
      continue
    const rows: [string, number][] = []
    const seen = new Set<string>()
    for (const row of it.rows.slice(0, 100)) {
      if (!Array.isArray(row) || !validText(row[0]) || !validPrice(row[1]) || seen.has(row[0])) continue
      rows.push([row[0], row[1]])
      seen.add(row[0])
    }
    if (rows.length) byHour.set(latest(it.ts), { ts: it.ts, league: it.league, unit: it.unit, rows })
  }
  return [...byHour.values()].sort((a, b) => a.ts - b.ts)
}
export function recordWindow(previous: Sample[], data: EconomyResponse, now = Date.now()) {
  const ts = data.fetched
  if (
    !ts ||
    data.type !== 'Currency' ||
    !recent(data, data.league, now) ||
    !validText(data.league) ||
    !validText(data.unit)
  )
    return previous
  const last = previous.at(-1)
  if (last && latest(last.ts) >= latest(ts) && last.ts <= now) return previous
  const records = new Map<string, number>()
  for (const row of data.rows) {
    if (!validText(row.id)) continue
    records.set(row.id, observed(row) && !records.has(row.id) ? row.price : 0)
  }
  const rows = [...records.entries()].filter(([, price]) => price > 0).slice(0, 100)
  if (!rows.length) return previous
  return [
    ...previous.filter((x) => within(x.ts, now)).slice(-cap + 1),
    { ts, league: data.league, unit: data.unit, rows }
  ]
}
export function localHistory(samples: Sample[], data: EconomyResponse, id: string, now = Date.now()) {
  if (data.type !== 'Currency') return []
  return samples.flatMap((s) => {
    if (s.league !== data.league || s.unit !== data.unit || !within(s.ts, now)) return []
    const price = s.rows.find(([key]) => key === id)?.[1]
    return validPrice(price) ? [{ ts: s.ts, price }] : []
  })
}
export function rateMarkers(rate: ExchangeRate, offer?: number, index?: number) {
  if (rate.rangeComplete === false) return
  const { low, high, average, volume } = rate
  if (![low, high, average, volume].every(validPrice) || average < low || average > high) return
  const all = [low, high, offer, index].filter(validPrice)
  const start = Math.min(...all),
    end = Math.max(...all)
  const at = (n?: number) =>
    validPrice(n) ? (start === end ? 50 : ((n - start) * 100) / (end - start)) : undefined
  return { low: at(low)!, high: at(high)!, mean: at(average)!, offer: at(offer), index: at(index) }
}
