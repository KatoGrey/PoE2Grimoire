import type { ReactNode } from 'react'
import type { PriceInfo } from '@shared/poe2-types'
import { currentMarketData, validAsk } from '@shared/trade'
import { inspectionQuote, sameCurrency, supportedQuote, variantRange } from '@r/lib/inspection'
import { useListingTime } from './ListingAppraisal'
import '../styles/quotes.css'
import '../styles/inspection.css'

const positive = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0
const number = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const percent = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 2, signDisplay: 'exceptZero' }) + '%'
const hour = 3600000
const stamp = (value: number) => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const range = (a: number, b: number, unit: string) =>
  number(a) + (b !== a ? ' – ' + number(b) : '') + ' ' + unit

function missingPrice(p: PriceInfo, league: string, now: number) {
  if (p.league !== league) return 'Different league. Check again in ' + league + '.'
  if (p.status === 'loading') return 'Checking prices…'
  if (p.snapshot === 'stale' || (p.status === 'quoted' && !currentMarketData(p, league, now)))
    return 'No current price. Check again to refresh.'
  if (p.status === 'quoted') return 'No reliable estimate for this item.'
  if (p.reason === 'No supported market category.') return 'No index price. Compare the base and rolls.'
  return p.reason || (p.status === 'unavailable' ? 'Market unavailable.' : 'No reliable estimate for this item.')
}

function completedHour(rate: PriceInfo['exchange'], now: number, name?: string) {
  if (!rate || !positive(rate.hour) || rate.hour + hour > now) return
  const rows = rate.rows.filter(r =>
    r.unit.trim() && !sameCurrency(r.unit, name) && positive(r.volume) && positive(r.average))
  if (rows.length) return { hour: rate.hour, rows }
}

function CompletedTrades({ rate, count }: {
  rate: NonNullable<PriceInfo['exchange']>
  count: number
}) {
  return (
    <div className="qp-fill">
      <header>
        <span>GGG · Completed trades</span>
        <span>{stamp(rate.hour)} – {new Date(rate.hour + hour).toLocaleTimeString([], { timeStyle: 'short' })}</span>
      </header>
      {rate.rows.map(r => (
        <div key={r.unit}>
          <div className="qp-row">
            <b>{number(r.average)} {r.unit} each</b>
            <span>{number(r.volume)} traded</span>
          </div>
          <small>
            {r.rangeComplete !== false && positive(r.low) && positive(r.high) && r.high > r.low &&
              <>Range {range(r.low, r.high, r.unit)} · </>}
            {count > 1 && positive(count * r.average) ? 'Stack ≈ ' + number(count * r.average) + ' ' + r.unit : 'Volume-weighted average'}
          </small>
        </div>
      ))}
      <small>Direct exchanges during this hour. Extremes may include unusual trades.</small>
    </div>
  )
}

type Quote = NonNullable<ReturnType<typeof inspectionQuote>>

function QuoteAmounts({ quote }: { quote: Quote }) {
  const { low, high, count, unit, totalLow, totalHigh } = quote
  return (
    <div className="qp-total">
      <strong>{range(low, high, unit)} each</strong>
      {count > 1 && <span>Stack × {number(count)} · <b>{range(totalLow, totalHigh, unit)}</b></span>}
    </div>
  )
}

function IndexEvidence({ quote, price: p, name }: { quote: Quote; price: PriceInfo; name?: string }) {
  const { count } = quote
  const equivalents = p.equivalents?.filter(
    r => r.unit.trim() && !sameCurrency(r.unit, quote.unit) && !sameCurrency(r.unit, name) &&
      positive(r.low * count) && r.high >= r.low && positive(r.high * count)
  )
  return (
    <>
      <div className="qp-stats">
        {p.variant && <span>{p.variant}</span>}
        {p.listings !== undefined && <span>{number(p.listings)} listings</span>}
        {p.volume !== undefined && <span>{number(p.volume)} {p.unit} volume</span>}
        {p.change !== undefined && Number.isFinite(p.change) && (
          <span className={p.change < 0 ? 'qp-loss' : 'qp-gain'}>
            {percent(p.change)} {p.pair ? 'vs ' + p.pair : 'trend'}
          </span>
        )}
      </div>
      {!!equivalents?.length && (
        <div className="qp-alts">
          {count > 1 ? 'Stack' : 'Per item'}
          {equivalents.slice(0, 5).map(r => (
            <span key={r.unit}>≈ {range(r.low * count, r.high * count, r.unit)}</span>
          ))}
        </div>
      )}
      <small>{p.reason || (p.feed === 'stash'
        ? 'Listing estimate. Individual rolls can differ.'
        : 'The market index estimates value. Actual trades can differ.')}</small>
    </>
  )
}

interface PriceProps {
  price: PriceInfo
  itemName?: string
  league?: string
  compact?: boolean
  pasted?: boolean
  stream?: boolean
  hover?: boolean
  enabled?: boolean
  actions?: ReactNode
  children?: ReactNode
}

export function PricePanel({
  price: p, itemName = p.name, league = p.league, compact, pasted, stream, hover, enabled = true, actions, children
}: PriceProps) {
  const now = useListingTime(enabled ? [p.fetched, p.exchange && p.exchange.hour + hour] : [])
  const quote = enabled ? inspectionQuote(p, league, now, itemName) : null
  // Undated journal records can be reviewed, but cannot drive a price or a comparison.
  const undated = enabled && !compact && !hover && p.league === league && !p.snapshot && p.fetched === undefined
    ? supportedQuote(p, itemName) : null
  const index = quote ?? undated
  const note = !hover && validAsk(p.asking) ? p.asking : undefined
  const rate = enabled && p.league === league && completedHour(p.exchange, now, itemName)
  const latest = rate && now < rate.hour + 2 * hour ? rate : undefined
  const traded = latest?.rows.find(row => sameCurrency(row.unit, quote?.unit ?? 'exalted')) ?? latest?.rows[0]
  const stack = positive(p.stack) && Number.isSafeInteger(p.stack) ? p.stack : 1
  const compare = note && quote && !variantRange(p) && quote.unit === note.unit
    ? (note.amount / note.quantity / quote.low - 1) * 100 : undefined
  const source = quote?.unit && quote.unit !== p.unit ? 'poe.ninja · Converted estimate'
    : quote ? (p.feed === 'stash' ? 'poe.ninja · Listing estimate' : 'poe.ninja · Index estimate')
    : latest ? 'GGG · Completed trades' : enabled && (p.category || p.status === 'quoted') ? 'poe.ninja' : 'Market'
  const fetched = enabled && positive(p.fetched) && p.fetched <= now ? p.fetched : undefined
  const showTip = enabled && !quote && !rate && !pasted && !stream && p.status === 'missing'
  return (
    <section className={'quote-panel inspect-price' + (hover ? ' glance-market' : '')} aria-label="Market price">
      <header>
        <span>{source} · {p.league}</span>
        {!quote && latest ? <span>{stamp(latest.hour)}</span> : fetched && <span>{stamp(fetched)}</span>}
      </header>
      {quote ? (
        <>
          <QuoteAmounts quote={quote} />
          {traded && <div className="qp-traded">
            <span>GGG · Last hour</span>
            <b>{number(traded.average)} {traded.unit} each</b>
            <span>{number(traded.volume)} traded</span>
          </div>}
          {variantRange(p) && <small className="qp-caution">
            {(p.matches ?? 0) > 1 ? p.matches + ' variants' : 'Price range'} · Check the exact roll.
          </small>}
        </>
      ) : traded ? (
        <>
          <div className="qp-total">
            <strong>{number(traded.average)} {traded.unit} each</strong>
            {stack > 1 && positive(traded.average * stack) && (
              <span>Stack × {number(stack)} ≈ <b>{number(traded.average * stack)} {traded.unit}</b></span>
            )}
          </div>
          <small>Hourly average · {number(traded.volume)} traded</small>
        </>
      ) : <small>{enabled ? missingPrice(p, league, now) : 'Built-in prices are off.'}</small>}
      {note && (
        <div className="qp-ask">
          <div className="qp-row">
            <b>{pasted ? 'Pasted asking price' : 'Copied asking price'}</b>
            <strong>{number(note.amount / note.quantity)} {note.unit} each</strong>
          </div>
          {note.quantity > 1 && <small>{number(note.amount)} {note.unit} for {number(note.quantity)}</small>}
          {compare !== undefined && Number.isFinite(compare) && <small> {percent(compare)} vs index</small>}
        </div>
      )}
      {!hover && <>
        {actions}
        {(index || showTip || rate || children) && (
          <details className="inspect-drawer qp-evidence">
            <summary>Market evidence<span>{rate ? 'GGG trades' : quote ? 'poe.ninja' : 'Listings'}</span></summary>
            <div className="qp-body">
              {undated && <><small>Undated reference · freshness unknown</small><QuoteAmounts quote={undated} /></>}
              {index && <IndexEvidence quote={index} price={p} name={itemName} />}
              {rate && <CompletedTrades rate={rate} count={stack} />}
              {!index && !rate && <small>Compare player asks for similar items. Only direct currency trades confirm an exchange.</small>}
              {showTip && <div className="qp-tip"><b>Shift + Alt + click</b> item for Market filters</div>}
              {children}
            </div>
          </details>
        )}
      </>}
    </section>
  )
}
