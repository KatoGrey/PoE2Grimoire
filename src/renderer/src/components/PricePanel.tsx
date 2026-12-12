import type { PriceInfo } from '@shared/poe2-types'
import '../styles/quotes.css'
const number = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const time = (value: number) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const range = (a: number, b: number | undefined, u?: string) =>
  number(a) + (b !== undefined && b !== a ? ' – ' + number(b) : '') + ' ' + (u || '')
export function PricePanel({
  price: p,
  compact = false,
  open
}: {
  price: PriceInfo
  compact?: boolean
  open?: () => void
}) {
  const count = p.stack ?? 1
  const quoted = p.status === 'quoted' && p.low !== undefined
  const stale = !!p.fetched && Date.now() - p.fetched >= 3600000
  const note = p.asking
  const rate = p.exchange
  const priceReason =
    p.reason === 'No supported market category.'
      ? 'Compare the base and individual rolls in the Market.'
      : p.reason
  const compare =
    note && quoted && !stale && p.unit === note.unit && p.low !== undefined && p.low === p.high && p.low > 0
      ? (note.amount / note.quantity / p.low - 1) * 100
      : undefined
  return (
    <section className="quote-panel">
      <header>
        <span>
          {p.category || quoted ? 'poe.ninja' : 'Player trade'} · {p.league}
        </span>
        <span>{p.fetched ? (stale ? 'Earlier · ' : 'As of ') + time(p.fetched) : ''}</span>
      </header>
      {quoted ? (
        <>
          <div className="qp-total">
            <strong>{range(p.totalLow ?? p.low!, p.totalHigh ?? p.high, p.unit)}</strong>
            <span>{count > 1 ? '× ' + count : p.feed === 'stash' ? 'Listed estimate' : 'Estimate'}</span>
          </div>
          {count > 1 && (
            <div className="qp-row">
              <span>Per item</span>
              <b>{range(p.low!, p.high, p.unit)}</b>
            </div>
          )}
          {!!p.equivalents?.length && (
            <div className="qp-alts">
              {p.equivalents.slice(0, compact ? 2 : 5).map((r) => (
                <span key={r.unit}>≈ {range(r.low * count, r.high * count, r.unit)}</span>
              ))}
            </div>
          )}
          <div className="qp-stats">
            {p.variant && <span>{p.variant}</span>}
            {p.matches !== undefined && p.matches > 1 && <span>{p.matches} variants</span>}
            {p.listings !== undefined && <span>{number(p.listings)} listings</span>}
            {p.volume !== undefined && (
              <span>
                {number(p.volume)} {p.unit} volume
              </span>
            )}
            {p.change !== undefined && (
              <span className={p.change < 0 ? 'qp-loss' : 'qp-gain'}>
                {p.change > 0 ? '+' : ''}
                {number(p.change)}% {p.pair ? 'vs ' + p.pair : 'trend'}
              </span>
            )}
          </div>
          {p.reason && <small>{p.reason}</small>}
        </>
      ) : p.status === 'loading' ? (
        <small>Checking league prices…</small>
      ) : (
        <>
          <small>{priceReason || 'No reliable estimate for this item.'}</small>
          {!rate && (
            <div className="qp-tip">
              <b>Shift + Alt + click</b> item for Market filters
            </div>
          )}
        </>
      )}
      {note && (
        <div className="qp-ask">
          <div className="qp-row">
            <b>Copied asking price</b>
            <strong>
              {number(note.amount / note.quantity)} {note.unit} each
            </strong>
          </div>
          {note.quantity > 1 && (
            <small>
              {number(note.amount)} {note.unit} for {note.quantity}
            </small>
          )}
          {compare !== undefined && (
            <small>
              {' '}
              {compare > 0 ? '+' : ''}
              {number(compare)}% vs index
            </small>
          )}
        </div>
      )}
      {rate && (
        <div className="qp-fill">
          <header>
            <span>GGG · Trades</span>
            <span>
              {time(rate.hour)} – {time(rate.hour + 3600000)}
            </span>
          </header>
          {rate.rows.slice(0, compact ? 1 : 4).map((r) => (
            <div key={r.unit}>
              <div className="qp-row">
                <b>
                  {number(r.average)} {r.unit} each
                </b>
                <span>{number(r.volume)} traded</span>
              </div>
              <small>
                {r.high !== r.low && <>Range {range(r.low, r.high, r.unit)} · </>}
                {count > 1 ? 'Stack ≈ ' + number(count * r.average) + ' ' + r.unit : 'Volume-weighted average'}
              </small>
            </div>
          ))}
          {!compact && (
            <small>
              {new Date(rate.hour).toLocaleDateString()} · Direct exchanges during this hour. Extremes may
              include unusual trades.
            </small>
          )}
        </div>
      )}
      {open && (
        <button type="button" className="qp-button" onClick={open}>
          <span>Compare player listings</span>
          <b>Trade desk ›</b>
        </button>
      )}
    </section>
  )
}
