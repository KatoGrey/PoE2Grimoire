import type { PriceInfo } from '@shared/poe2-types'
import {
  isCategory,
  parseEconomy,
  stashCategories,
  type EconomyCategory,
  type EconomyData,
  type EconomyRequest,
  type EconomyResponse
} from '@shared/economy'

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
export type Category = EconomyCategory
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
  return quotes(parseEconomy(data))
}

function quotes(data: EconomyData): Rows {
  const rows: Rows = new Map()
  for (const { name, price: value, base } of data.rows) {
    const key = marketKey(name)
    if (!key) continue
    const prev = rows.get(key)
    rows.set(key, {
      name,
      unit: data.unit,
      low: Math.min(prev?.low ?? value, value),
      high: Math.max(prev?.high ?? value, value),
      ...(base ? { baseType: base } : {})
    })
  }
  return rows
}

export function currencyType(name: string): Category {
  if (/^omen of /i.test(name)) return 'Ritual'
  if (/ rune$/i.test(name)) return 'Runes'
  if (/^liquid /i.test(name)) return 'Delirium'
  if (/ catalyst$/i.test(name)) return 'Breach'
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
  data: EconomyData
  time: number
  etag?: string
}
const lifetime = 3600000
const contact = process.env.POE2GRIMOIRE_CONTACT?.replace(/[^ -~]/g, '').trim()
export class Market {
  private cache = new Map<string, Snapshot>()
  private requests = new Map<string, Promise<Rows | undefined>>()
  private retryAfter = 0
  private leagueList?: Promise<string[]>
  private leagueExpiry = 0
  private leagueEtag?: string
  private leagueIds: string[] = []
  private headers = { 'User-Agent': 'PoE2Grimoire (local desktop overlay' + (contact ? '; ' + contact : '') + ')' }
  constructor(private request: typeof fetch = fetch) {}

  private backoff(r: Response) {
    const retry = r.headers.get('retry-after')
    const seconds = Number(retry) || (Date.parse(retry ?? '') - Date.now()) / 1000 || 0
    this.retryAfter = Math.max(this.retryAfter, Date.now() + Math.max(seconds, r.status === 429 ? 600 : 60) * 1000)
  }

  leagues() {
    if (this.leagueList && Date.now() < this.leagueExpiry) return this.leagueList
    if (Date.now() < this.retryAfter) return this.leagueList ?? Promise.resolve([])
    this.leagueExpiry = Date.now() + lifetime
    return (this.leagueList = this.request(endpoint + 'leagues', {
      headers: { ...this.headers, ...(this.leagueEtag ? { 'If-None-Match': this.leagueEtag } : {}) },
      signal: AbortSignal.timeout(8000)
    })
      .then(async (r): Promise<string[]> => {
        if (r.status === 304) return this.leagueIds
        if (!r.ok) {
          this.backoff(r)
          return []
        }
        const data: unknown = await r.json()
        if (!Array.isArray(data)) return []
        this.leagueIds = data.flatMap((row) => (record(row) && typeof row.id === 'string' ? [row.id] : []))
        this.leagueEtag = r.headers.get('etag') ?? undefined
        return this.leagueIds
      })
      .catch(() => [])
      .then((list) => {
        if (!list.length) this.leagueExpiry = Date.now() + 60000
        return list
      }))
  }

  async explore(request: EconomyRequest): Promise<EconomyResponse> {
    const league = typeof request?.league === 'string' ? request.league.trim() : ''
    const empty: EconomyResponse = {
      league,
      type: request?.type,
      status: 'unavailable',
      leagues: [],
      unit: '',
      rates: {},
      rows: []
    }
    if (!league || league.length > 80 || !isCategory(request.type)) return empty
    empty.leagues = await this.leagues()
    if (empty.leagues.length && !empty.leagues.includes(league)) return { ...empty, status: 'empty' }
    const key = league + '|' + request.type
    const before = this.cache.get(key)?.time
    const loaded = await this.load(league, request.type)
    const saved = this.cache.get(key)
    if (!loaded || !saved) empty.retryAt = this.retryAfter
    if (!saved || (!loaded && !saved.rows.size)) return empty
    return {
      ...empty,
      ...saved.data,
      fetched: saved.time,
      status: !loaded ? 'stale' : !saved.data.rows.length ? 'empty' : before === saved.time ? 'cached' : 'fresh'
    }
  }

  load(league: string, type: Category): Promise<Rows | undefined> {
    const key = league + '|' + type
    const old = this.cache.get(key)
    if (old && Date.now() - old.time < lifetime) return Promise.resolve(old.rows)
    if (Date.now() < this.retryAfter) return Promise.resolve(undefined)
    const pending = this.requests.get(key)
    if (pending) return pending
    const path = Object.hasOwn(stashCategories, type) ? 'stash/current/item' : 'exchange/current'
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
          this.backoff(r)
          return undefined
        }
        const raw: unknown = await r.json()
        const data = parseEconomy(raw)
        if (!record(raw) || !Array.isArray(raw.lines) || (raw.lines.length && !data.rows.length)) {
          // Keep any usable previous snapshot if the provider changed shape.
          this.retryAfter = Math.max(this.retryAfter, Date.now() + 60000)
          return old ? undefined : new Map<string, Quote>()
        }
        const rows = quotes(data)
        this.cache.set(key, { rows, data, time: Date.now(), etag: r.headers.get('etag') ?? undefined })
        return rows
      })
      .catch(() => {
        this.retryAfter = Math.max(this.retryAfter, Date.now() + 60000)
        return undefined
      })
      .finally(() => this.requests.delete(key))
    this.requests.set(key, task)
    return task
  }

  async quote(league: string, type: Category, name: string, stack?: number): Promise<PriceInfo> {
    const rows = await this.load(league, type)
    const value = rows?.get(marketKey(name))
    if (!value) return { league, stack, status: rows ? 'missing' : 'unavailable' }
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
