import type { PriceInfo } from '@shared/poe2-types'

export const marketKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const endpoint = 'https://poe.ninja/poe2/api/economy/'
export const uniqueTypes = [
  'UniqueWeapons',
  'UniqueArmours',
  'UniqueAccessories',
  'UniqueFlasks',
  'UniqueCharms',
  'UniqueJewels'
] as const
export type Category = (typeof uniqueTypes)[number] | 'Currency' | 'Essences' | 'SoulCores' | 'Fragments'
interface Quote {
  name: string
  low: number
  high: number
  unit: string
  baseType?: string
}
type Rows = Map<string, Quote>
const record = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object'

export function priceRows(data: unknown): Rows {
  const rows: Rows = new Map()
  if (!record(data) || !record(data.core) || !Array.isArray(data.lines)) return rows
  const unit = data.core.primary
  if (typeof unit !== 'string' || !unit.trim()) return rows
  const names = new Map<unknown, string>()
  if (Array.isArray(data.items))
    for (const item of data.items) {
      if (record(item) && item.id != null && typeof item.name === 'string') names.set(item.id, item.name)
    }
  for (const line of data.lines) {
    if (!record(line)) continue
    const value = line.primaryValue
    const name = typeof line.name === 'string' ? line.name : names.get(line.id)
    if (!name || typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue
    const key = marketKey(name)
    if (!key) continue
    const prev = rows.get(key)
    rows.set(key, {
      name,
      unit,
      low: Math.min(prev?.low ?? value, value),
      high: Math.max(prev?.high ?? value, value),
      ...(typeof line.baseType === 'string' ? { baseType: line.baseType } : {})
    })
  }
  return rows
}

export function currencyType(name: string): Category {
  if (/essence of/i.test(name)) return 'Essences'
  if (/soul core/i.test(name)) return 'SoulCores'
  if (/fragment|splinter|breachstone/i.test(name)) return 'Fragments'
  return 'Currency'
}

export function uniqueType(slot?: string): Category {
  if (/Ring|Belt|Amulet/.test(slot ?? '')) return 'UniqueAccessories'
  if (/Flask/.test(slot ?? '')) return 'UniqueFlasks'
  if (/Charm/.test(slot ?? '')) return 'UniqueCharms'
  if (/Jewel/.test(slot ?? '')) return 'UniqueJewels'
  if (/Boots|Gloves|Helm|Body|Offhand/.test(slot ?? '')) return 'UniqueArmours'
  return 'UniqueWeapons'
}

interface Snapshot {
  rows: Rows
  time: number
  etag?: string
}
export class Market {
  private cache = new Map<string, Snapshot>()
  private requests = new Map<string, Promise<Rows | undefined>>()
  private retryAfter = 0
  private leagueList?: Promise<string[]>
  private headers = { 'User-Agent': 'PoE2Grimoire/0.2 (local desktop overlay)' }
  constructor(private request: typeof fetch = fetch) {}

  leagues() {
    return (this.leagueList ??= this.request(endpoint + 'leagues', {
      headers: this.headers,
      signal: AbortSignal.timeout(8000)
    })
      .then(async (r) => (r.ok ? await r.json() : []))
      .then((data: unknown) =>
        Array.isArray(data)
          ? data.flatMap((row) => (record(row) && typeof row.id === 'string' ? [row.id] : []))
          : []
      )
      .catch(() => []))
  }

  load(league: string, type: Category): Promise<Rows | undefined> {
    const key = league + '|' + type
    const old = this.cache.get(key)
    if (old && Date.now() - old.time < 3600000) return Promise.resolve(old.rows)
    if (Date.now() < this.retryAfter) return Promise.resolve(undefined)
    const pending = this.requests.get(key)
    if (pending) return pending
    const path = type.startsWith('Unique') ? 'stash/current/item' : 'exchange/current'
    const url = endpoint + path + '/overview?' + new URLSearchParams({ league, type })
    const task = this.request(url, {
      headers: { ...this.headers, ...(old?.etag ? { 'If-None-Match': old.etag } : {}) },
      signal: AbortSignal.timeout(9500)
    })
      .then(async (r) => {
        if (r.status === 304 && old) {
          old.time = Date.now()
          return old.rows
        }
        if (!r.ok) {
          const retry = r.headers.get('retry-after')
          const seconds = Number(retry) || (Date.parse(retry ?? '') - Date.now()) / 1000 || 0
          this.retryAfter = Date.now() + Math.max(seconds, r.status === 429 ? 600 : 60) * 1000
          return undefined
        }
        const rows = priceRows(await r.json())
        this.cache.set(key, { rows, time: Date.now(), etag: r.headers.get('etag') ?? undefined })
        return rows
      })
      .catch(() => {
        this.retryAfter = Date.now() + 60000
        return undefined
      })
      .finally(() => this.requests.delete(key))
    this.requests.set(key, task)
    return task
  }

  async quote(league: string, type: Category, name: string, stack?: number): Promise<PriceInfo> {
    const rows = await this.load(league, type)
    const value = rows?.get(marketKey(name))
    if (!value) return { league, status: rows ? 'missing' : 'unavailable' }
    return {
      league,
      status: 'quoted',
      stack,
      unit: value.unit,
      low: value.low,
      high: value.high,
      fetched: this.cache.get(league + '|' + type)?.time
    }
  }
}
