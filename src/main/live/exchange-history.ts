import type { PriceInfo } from '@shared/poe2-types'

const units = new Map([
  ['Metadata/Items/Currency/CurrencyAddModToRare', 'exalted'],
  ['Metadata/Items/Currency/CurrencyModValues', 'divine'],
  ['Metadata/Items/Currency/CurrencyRerollRare', 'chaos'],
  ['Metadata/Items/Currency/CurrencyUpgradeToRare', 'alchemy'],
  ['Metadata/Items/Currency/CurrencyDuplicate', 'mirror']
])
type Rows = NonNullable<PriceInfo['exchange']>['rows']
function positive(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0
}
export function exchangeRows(data: unknown, league: string, id: string): Rows {
  const rows: Rows = []
  if (!data || typeof data !== 'object' || !('markets' in data) || !Array.isArray(data.markets)) return rows
  for (const m of data.markets) {
    if (
      m?.league !== league ||
      !Array.isArray(m.market_pair) ||
      m.market_pair.length !== 2 ||
      !m.market_pair.includes(id)
    )
      continue
    const other = m.market_pair.find((s: unknown) => s !== id)
    const unit = units.get(other)
    const a = m.volume_traded?.[id],
      b = m.volume_traded?.[other]
    if (!unit || !positive(a) || !positive(b)) continue
    const ratios = [m.lowest_ratio, m.highest_ratio].flatMap((r) =>
      positive(r?.[id]) && positive(r?.[other]) ? [r[other] / r[id]] : []
    )
    rows.push({
      unit,
      average: b / a,
      volume: a,
      low: Math.min(b / a, ...ratios),
      high: Math.max(b / a, ...ratios)
    })
  }
  return rows.sort((a, b) => b.volume - a.volume)
}

const HOUR = 3600000
/** One public digest covers every player choice this hour. Never transmit copied item text. */
export class ExchangeHistory {
  private cached?: { hour: number; response: Promise<unknown> }
  constructor(
    private request: typeof fetch = fetch,
    private now = Date.now
  ) {}
  async history(league: string, id: string): Promise<PriceInfo['exchange']> {
    if (!id.startsWith('Metadata/Items/')) return
    const hour = Math.floor(this.now() / HOUR) * HOUR - HOUR
    if (this.cached?.hour !== hour) {
      const response = this.request('https://web.poecdn.com/api/currency-exchange/poe2/' + hour / 1000, {
        headers: { 'User-Agent': 'PoE2Grimoire local desktop' },
        signal: AbortSignal.timeout(6000)
      })
        .then(async (r) => (r.ok ? await r.json() : undefined))
        .then((v) => (v?.next_change_id === (hour + HOUR) / 1000 ? v : undefined))
        .catch(() => undefined)
      this.cached = { hour, response }
    }
    const rows = exchangeRows(await this.cached.response, league, id)
    return rows.length ? { hour, rows } : undefined
  }
}

export function listedPrice(raw: string): PriceInfo['asking'] {
  const m = /^Note:\s*~(?:price|b\/o)\s+(\d+(?:\.\d+)?)(?:\/(\d+))?\s+([a-z0-9_-]{1,60})\s*$/im.exec(raw)
  if (!m) return
  const amount = Number(m[1]),
    quantity = Number(m[2] ?? 1)
  if (positive(amount) && positive(quantity) && Number.isSafeInteger(quantity))
    return { unit: m[3].toLowerCase(), amount, quantity }
}
