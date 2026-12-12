import type { ParsedClipboardEntry, PriceInfo } from '@shared/poe2-types'
import {
  currencyCatalog,
  type ExchangeRequest,
  type ExchangeRate,
  type ExchangeResponse
} from '@shared/exchange'
import { priceKey, priceName, priceTarget } from '@shared/price'
import type { GameDataLookup } from '../gamedata/lookup'

type Lookup = Pick<GameDataLookup, 'itemBase' | 'gemByName'>
type Rows = NonNullable<PriceInfo['exchange']>['rows']
type Pairs = Map<string, ExchangeRate | null>
type Digest = Map<string, Map<string, Pairs>>
const HOUR = 3600000
const prefix = 'Metadata/Items/Currency/Currency'
const known = new Map<string, string>()
const aliases = new Map<string, string>()
const units = new Map<string, string>()
for (const [name, suffix, shorthand] of currencyCatalog) {
  const id = prefix + suffix
  const slug = priceKey(name).replaceAll("'", '').replaceAll(' ', '-')
  known.set(priceKey(name), id)
  aliases.set(slug, id)
  if (shorthand) aliases.set(shorthand, id)
  units.set(id, shorthand === 'alch' ? 'alchemy' : (shorthand ?? name))
}
aliases.set('alchemy', prefix + 'UpgradeToRare')

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^Metadata\/Items\/[A-Za-z0-9_/-]+$/.test(value)
}
function input(value: unknown, max: number) {
  return typeof value === 'string' && value.length <= max && !/[\u0000-\u001f]/.test(value)
    ? value.trim()
    : ''
}

function resolveId(name: string, lookup?: Lookup): string | undefined {
  if (!name) return
  const label = priceKey(name)
  const direct = known.get(label)
  if (direct) return direct
  const gem = /^uncut (skill|support|spirit) gem \(level ([1-9]|1\d|20)\)$/.exec(label)
  if (gem) {
    if (gem[1] === 'support' && Number(gem[2]) > 5) return
    const kind = gem[1] === 'skill' ? 'Skill' : gem[1] === 'support' ? 'Support' : 'Reservation'
    return 'Metadata/Items/Gems/' + kind + 'GemUncut' + gem[2]
  }
  const flux = /^thaumaturgic flux \(level ([1-9]|1\d|20)\)$/.exec(label)
  if (flux) return prefix + 'SetKalguuranSkillGemLevel' + flux[1]
  if (!lookup || /^(?:uncut (?:skill|support|spirit) gem|thaumaturgic flux)\b/.test(label)) return

  // The game's display-name index can also resolve fuzzy keys or fall back
  // to the supplied string. Verify both the actual name and the metadata ID.
  const ids = new Set<string>()
  for (const item of [lookup.itemBase(label), lookup.gemByName(label)]) {
    if (item && validId(item.id) && priceKey(item.name) === label) ids.add(item.id)
  }
  return ids.size === 1 ? [...ids][0] : undefined
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function indexMarkets(markets: unknown[]): Digest {
  const digest: Digest = new Map()
  for (const raw of markets) {
    if (!raw || typeof raw !== 'object') continue
    const market = raw as Record<string, unknown>
    const { league, market_id, market_pair, volume_traded } = market
    if (typeof league !== 'string' || !Array.isArray(market_pair) || market_pair.length !== 2) continue
    const [a, b] = market_pair
    if (!validId(a) || !validId(b) || a === b || (market_id != null && market_id !== a + '|' + b)) continue
    const volume = volume_traded as Record<string, unknown> | null
    const x = volume?.[a],
      y = volume?.[b]
    // A book with stock and no fills is common and provides no price.
    if (!count(x) || !count(y)) continue
    const ranges: Array<[number, number]> = []
    for (const value of [market.lowest_ratio, market.highest_ratio]) {
      const ratio = value as Record<string, unknown> | null
      const left = ratio?.[a],
        right = ratio?.[b]
      if (count(left) && count(right)) ranges.push([left, right])
    }
    const items = digest.get(league) ?? new Map<string, Pairs>()
    digest.set(league, items)
    function add(from: string, to: string, amount: number, average: number, ratios: number[]) {
      const pairs = items.get(from) ?? new Map<string, ExchangeRate | null>()
      // Ratio order reverses with direction. The aggregate alone cannot establish
      // either extreme, even when one of the two bounds was supplied.
      const low = Math.min(...ratios)
      const high = Math.max(...ratios)
      const complete = ratios.length === 2 && low <= average && average <= high
      const rate: ExchangeRate = complete
        ? { average, volume: amount, low, high }
        : { average, volume: amount, low: average, high: average, rangeComplete: false }
      // GGG emits one record per unordered pair and league. Never combine duplicates.
      pairs.set(to, pairs.has(to) ? null : rate)
      items.set(from, pairs)
    }
    add(
      a,
      b,
      x,
      y / x,
      ranges.map(([l, r]) => r / l)
    )
    add(
      b,
      a,
      y,
      x / y,
      ranges.map(([l, r]) => l / r)
    )
  }
  return digest
}

function rowsFor(digest: Digest, league: string, id: string) {
  const rows: Rows = []
  for (const [other, rate] of digest.get(league)?.get(id) ?? []) {
    const unit = units.get(other)
    if (rate && unit) rows.push({ unit, ...rate })
  }
  return rows.sort((a, b) => b.volume - a.volume)
}

export function exchangeRows(data: unknown, league: string, id: string): Rows {
  if (!data || typeof data !== 'object' || !('markets' in data) || !Array.isArray(data.markets)) return []
  return rowsFor(indexMarkets(data.markets), league, id)
}

/** One GGG hourly digest covers every league and pair. Never transmit item text. */
export class ExchangeHistory {
  private cached?: { hour: number; response: Promise<Digest | undefined> }
  private retryAt = 0
  constructor(
    private request: typeof fetch = fetch,
    private now = Date.now
  ) {}

  private hour() {
    return Math.floor(this.now() / HOUR) * HOUR - HOUR
  }

  private async download(hour: number): Promise<Digest | undefined> {
    try {
      const contact = process.env.POE2GRIMOIRE_CONTACT?.replace(/[^ -~]/g, '').trim()
      const r = await this.request('https://web.poecdn.com/api/currency-exchange/poe2/' + hour / 1000, {
        headers: {
          'User-Agent': 'PoE2Grimoire (local desktop overlay' + (contact ? '; ' + contact : '') + ')'
        },
        signal: AbortSignal.timeout(8000)
      })
      if (!r.ok) {
        const header = r.headers.get('retry-after') ?? ''
        const retry = /^\d+$/.test(header) ? this.now() + Number(header) * 1000 : Date.parse(header)
        this.retryAt = Math.max(
          this.now() + (r.status === 429 ? 600000 : 60000),
          Number.isFinite(retry) ? retry : 0
        )
        return
      }
      const body = await r.json()
      if (body?.next_change_id === hour / 1000) {
        // Per GGG this is the end of the published stream; wait for the next boundary.
        this.retryAt = hour + 2 * HOUR
        return
      }
      if (body?.next_change_id !== (hour + HOUR) / 1000 || !Array.isArray(body.markets)) {
        this.retryAt = this.now() + 60000
        return
      }
      return indexMarkets(body.markets)
    } catch {
      this.retryAt = this.now() + 60000
      return
    }
  }

  private async digest(hour: number) {
    if (this.now() < this.retryAt) return
    if (this.cached?.hour !== hour) this.cached = { hour, response: this.download(hour) }
    const entry = this.cached
    const digest = await entry.response
    if (!digest && entry === this.cached) this.cached = undefined
    return hour === this.hour() ? digest : undefined
  }

  async compare(request: ExchangeRequest, lookup?: Lookup): Promise<ExchangeResponse> {
    const league = input(request?.league, 80),
      from = input(request?.from, 160),
      to = input(request?.to, 160)
    const args = { league, from, to }
    const a = aliases.get(priceKey(from)) ?? resolveId(from, lookup)
    const b = aliases.get(priceKey(to)) ?? resolveId(to, lookup)
    if (!league || !a || !b || a === b) return { ...args, status: 'unsupported' }
    const hour = this.hour()
    const digest = await this.digest(hour)
    if (!digest) return { ...args, status: 'unavailable', retryAt: this.retryAt || undefined }
    const items = digest.get(league)
    const rate = items?.get(a)?.get(b),
      reciprocal = items?.get(b)?.get(a)
    if (!rate || !reciprocal) return { ...args, status: 'empty', hour }
    return { ...args, status: 'traded', hour, rate, reciprocal }
  }

  async history(league: string, id: string): Promise<PriceInfo['exchange']> {
    if (!validId(id) || !input(league, 80)) return
    const hour = this.hour()
    const digest = await this.digest(hour)
    if (!digest) return
    const rows = rowsFor(digest, league.trim(), id)
    return rows.length ? { hour, rows } : undefined
  }

  async forItem(league: string, item: ParsedClipboardEntry, lookup?: Lookup): Promise<PriceInfo['exchange']> {
    if (
      !priceTarget(item) ||
      (item.kind !== 'currency' && item.kind !== 'uncut_gem' && item.kind !== 'support_gem')
    )
      return
    const id = resolveId(priceName(item), lookup)
    if (id) return this.history(league, id)
  }
}

export function listedPrice(raw: string): PriceInfo['asking'] {
  const notes = raw.split(/\r?\n/).filter((line) => /^Note:/i.test(line))
  if (notes.length !== 1) return
  const m = /^Note:\s*~(?:price|b\/o)\s+(\d+(?:\.\d+)?)(?:\/(\d+))?\s+([a-z0-9_-]{1,60})\s*$/i.exec(notes[0])
  if (!m) return
  const amount = Number(m[1]),
    quantity = Number(m[2] ?? 1)
  if (amount > 0 && amount <= Number.MAX_SAFE_INTEGER && count(quantity))
    return { unit: m[3].toLowerCase(), amount, quantity }
}
