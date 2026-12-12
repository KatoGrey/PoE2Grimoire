import type { ParsedClipboardEntry, PriceInfo } from '@shared/poe2-types'
import { priceEvidence, priceKey, priceTarget, titleEvidence, type PriceEvidence } from '@shared/price'
import {
  isCategory,
  marketLifetime as lifetime,
  parseEconomy,
  stashCategories,
  type EconomyCategory,
  type EconomyData,
  type EconomyRequest,
  type EconomyResponse
} from '@shared/economy'
export { exchangeType as currencyType, uniqueCategory as uniqueType } from '@shared/price'

export const marketKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const endpoint = 'https://poe.ninja/poe2/api/economy/'
const validLeague = (league: string) =>
  typeof league === 'string' && !!league.trim() && league.length <= 80 && !/[\u0000-\u001f|]/.test(league)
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
  const ambiguous = new Set<string>()
  for (const { name, price: value, base } of data.rows) {
    const key = marketKey(name)
    if (!key || ambiguous.has(key)) continue
    const prev = rows.get(key)
    if (prev && priceKey(prev.name) !== priceKey(name)) {
      // OCR ignores punctuation. Do not let a lossy key select a different item.
      ambiguous.add(key)
      rows.delete(key)
      continue
    }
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

interface Snapshot {
  rows: Rows
  data: EconomyData
  time: number
  etag?: string
}
const contact = process.env.POE2GRIMOIRE_CONTACT?.replace(/[^ -~]/g, '').trim()
export class Market {
  private cache = new Map<string, Snapshot>()
  private requests = new Map<string, Promise<Rows | undefined>>()
  private retryAfter = 0
  private leagueList?: Promise<string[]>
  private leagueExpiry = 0
  private leagueEtag?: string
  private leagueIds: string[] = []
  private headers = {
    'User-Agent': 'PoE2Grimoire (local desktop overlay' + (contact ? '; ' + contact : '') + ')'
  }
  constructor(private request: typeof fetch = fetch) {}

  private backoff(r: Response) {
    const retry = r.headers.get('retry-after')
    const seconds = Number(retry) || (Date.parse(retry ?? '') - Date.now()) / 1000 || 0
    this.retryAfter = Math.max(
      this.retryAfter,
      Date.now() + Math.max(seconds, r.status === 429 ? 600 : 60) * 1000
    )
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
    if (!validLeague(request?.league) || !isCategory(request.type)) return empty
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
      status: !loaded
        ? 'stale'
        : !saved.data.rows.length
          ? 'empty'
          : before === saved.time
            ? 'cached'
            : 'fresh'
    }
  }

  load(league: string, type: Category): Promise<Rows | undefined> {
    if (!validLeague(league) || !isCategory(type)) return Promise.resolve(undefined)
    league = league.trim()
    if (Date.now() < this.leagueExpiry && this.leagueIds.length && !this.leagueIds.includes(league))
      return Promise.resolve(new Map())
    const key = league + '|' + type
    const old = this.cache.get(key)
    if (old && old.time <= Date.now() && Date.now() - old.time < lifetime) return Promise.resolve(old.rows)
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

  async inspect(league: string, item: ParsedClipboardEntry): Promise<PriceEvidence> {
    const type = priceTarget(item)
    const data = type ? await this.explore({ league, type }) : undefined
    return priceEvidence(league, item, data)
  }

  async quote(league: string, type: Category, name: string, stack?: number): Promise<PriceInfo> {
    const rows = await this.load(league, type)
    const quantity = stack && Number.isSafeInteger(stack) && stack > 0 ? stack : undefined
    const saved = rows && this.cache.get(league.trim() + '|' + type)
    if (!saved || saved.rows !== rows)
      return { league, stack: quantity, status: rows ? 'missing' : 'unavailable' }
    return titleEvidence(
      {
        league: league.trim(),
        stack: quantity,
        status: 'missing',
        category: type,
        source: 'poe.ninja',
        feed: Object.hasOwn(stashCategories, type) ? 'stash' : 'exchange',
        name,
        fetched: saved.time
      },
      saved.data
    )
  }
}
