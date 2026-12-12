import { useId, useState } from 'react'
import { convertPrice, type EconomyResponse, type EconomyRow } from '@shared/economy'
import { HistoryPlot, RateBar, useMarketHistory } from './MarketSignals'
import { useExchange } from './Exchange'
import { readCount, unitName, recent, observed } from '@shared/deal-math'
import { describeGoal, threshold, type Goal } from '@shared/price-goals'
import { type ExchangeSeed } from './Exchange'
import { Art } from './Art'
const fmt = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 }).format
const percent = (n: number) => (n > 0 ? '+' : '') + fmt(n) + '%'
export const detail = (row: EconomyRow) =>
  [row.base, row.variant, row.corrupted && 'Corrupted'].filter(Boolean).join(' · ')
export function Trend({ row }: { row: EconomyRow }) {
  const id = useId()
  const [cursor, setCursor] = useState<number>()
  const points = row.samples.flatMap((n, i) => (n == null ? [] : [{ i, n }]))
  const count = points.length
  const vs = row.pair ? ' vs ' + row.pair : ''
  const change = row.change
  const current = cursor != null ? row.samples[cursor] : change
  const pos = current == null || current === 0 ? '' : current < 0 ? 'eco-loss' : 'eco-gain'
  const lo = Math.min(0, ...points.map((p) => p.n)),
    hi = Math.max(0, ...points.map((p) => p.n))
  const y = (n: number) => (hi === lo ? 45 : 82 - ((n - lo) * 74) / (hi - lo))
  const x = (i: number) => 3 + (294 * i) / Math.max(row.samples.length - 1, 1)
  const sections: { i: number; n: number }[][] = []
  for (const point of points) {
    if (row.samples[point.i - 1] == null) sections.push([])
    sections.at(-1)!.push(point)
  }
  return (
    <div className="mk-trend">
      <header>
        <span>
          {cursor == null ? 'Recent trend' + vs : 'Sample ' + (cursor + 1) + ' / ' + row.samples.length}
        </span>
        <b className={pos}>{current == null ? '—' : percent(current)}</b>
      </header>
      {count < 2 ? (
        <small>Waiting for a second observation.</small>
      ) : (
        <svg
          aria-label={'Relative price change' + vs}
          role="img"
          className={change != null && change < 0 ? 'eco-loss' : 'eco-gain'}
          viewBox="0 0 300 90"
          preserveAspectRatio="none"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            setCursor(
              Math.max(
                0,
                Math.min(
                  row.samples.length - 1,
                  Math.round(
                    ((((e.clientX - rect.left) * 300) / rect.width - 3) / 294) * (row.samples.length - 1)
                  )
                )
              )
            )
          }}
          onPointerLeave={() => setCursor(undefined)}
        >
          <defs>
            <linearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="currentColor" stopOpacity=".26" />
              <stop offset="100%" stopColor="currentColor" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[8, 45, 82].map((line) => (
            <path key={line} d={'M0 ' + line + 'H300'} stroke="#baa7842a" />
          ))}
          <path d={'M0 ' + y(0) + 'H300'} stroke="#b9a58a88" strokeDasharray="3 4" />
          {sections.map((part) => {
            const path = part.map(({ i, n }) => x(i) + ' ' + y(n)).join(' L')
            return (
              <g key={part[0].i}>
                <path d={'M' + path + 'V88H' + x(part[0].i) + 'Z'} fill={'url(#' + id + ')'} />
                <path
                  d={'M' + path}
                  stroke="currentColor"
                  fill="none"
                  strokeWidth={1.65}
                  vectorEffect="non-scaling-stroke"
                />
                {part.map((p) => (
                  <circle
                    key={p.i}
                    cx={x(p.i)}
                    cy={y(p.n)}
                    r={p.i === cursor ? 3.4 : 2.2}
                    fill="currentColor"
                  />
                ))}
              </g>
            )
          })}
          {cursor != null && <path d={'M' + x(cursor) + ' 0V90'} stroke="#fff9" />}
        </svg>
      )}
      {count > 1 && (
        <small>
          {count} observations · {percent(Math.min(...points.map((p) => p.n)))} to{' '}
          {percent(Math.max(...points.map((p) => p.n)))}
        </small>
      )}
    </div>
  )
}
function Target({
  goal,
  save,
  data,
  row
}: {
  goal?: Goal
  save: (g?: Goal) => void
  data: EconomyResponse
  row: EconomyRow
}) {
  const [price, setPrice] = useState(String(goal?.price ?? Number(row.price.toPrecision(5))))
  const [side, setSide] = useState<Goal['side']>(goal?.side ?? 'below')
  const numeric = Number(price)
  const valid = /^\d*\.?\d+(e-?\d+)?$/i.test(price) && numeric > 0 && Number.isFinite(numeric)
  const signal = goal ? threshold(data, row, goal, data.league) : null
  return (
    <section className="mk-target">
      <header>
        <h3>Price target</h3>
        {goal && (
          <button className="ex-text" onClick={() => save()}>
            Clear
          </button>
        )}
      </header>
      <div>
        <select
          aria-label="Target direction"
          value={side}
          onChange={(e) => setSide(e.target.value === 'above' ? 'above' : 'below')}
        >
          <option value="below">At or below</option>
          <option value="above">At or above</option>
        </select>
        <input
          aria-label="Target price"
          value={price}
          inputMode="decimal"
          onChange={(e) => setPrice(e.target.value)}
          aria-invalid={!valid}
        />
        <span>{data.unit}</span>
      </div>
      <button
        className="btn"
        disabled={!valid || (goal?.price === numeric && goal.unit === data.unit && goal.side === side)}
        onClick={() => save({ price: numeric, side, unit: data.unit })}
      >
        {goal ? 'Update target' : 'Watch at this price'}
      </button>
      <small className={signal === 'hit' ? 'eco-gain' : ''}>
        {goal
          ? (signal === 'hit'
              ? 'Target reached · '
              : signal === 'unknown'
                ? 'Rate unavailable · '
                : 'Watching · ') + describeGoal(goal)
          : 'See target hits on your watchlist and pinned HUD.'}
      </small>
    </section>
  )
}
interface DetailProps {
  data: EconomyResponse
  row: EconomyRow
  exchange?: (seed: ExchangeSeed) => void
  goal?: Goal
  save?: (goal?: Goal) => void
}
export function MarketDetail({ data, row, exchange, goal, save }: DetailProps) {
  const log = useMarketHistory(data)
  const unit = unitName(data.unit)
  const reference = useExchange(
    data.league,
    row.name,
    exchange && unit !== row.name && !row.variant && !row.corrupted ? unit : row.name
  )
  const [quantity, setQuantity] = useState('1')
  const [currency, setCurrency] = useState(data.unit)
  const [show, setShow] = useState(false)
  const count = readCount(quantity)
  const rates = Object.entries(data.rates)
  const chosen = rates.find(([key]) => key === currency) ?? [data.unit, 1]
  const active = observed(row)
  const value = active ? convertPrice(row.price, count ?? 0, chosen[1]) : undefined
  return (
    <aside className="mk-detail" data-open={show}>
      <div className="mk-crest">
        <Art name={row.name} gear icon={row.icon} size={65} />
        <div>
          <h3>{row.name}</h3>
          <small>
            {detail(row) || 'Per item'} · {active ? fmt(row.price) + ' ' + data.unit : 'No recent volume'}
          </small>
        </div>
        <button aria-expanded={show} className="mk-reveal ex-text" onClick={() => setShow(!show)}>
          {show ? 'Close' : 'Details'}
        </button>
      </div>
      <div className="mk-sum">
        <div className="eco-math">
          <input
            aria-label="Quantity"
            inputMode="numeric"
            aria-invalid={!count}
            maxLength={12}
            value={quantity}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <span aria-hidden>≈</span>
          <output className="selectable" aria-label="Estimated total">
            {value === undefined ? '—' : fmt(value)}
          </output>
          <select aria-label="Convert to" value={chosen[0]} onChange={(e) => setCurrency(e.target.value)}>
            {rates.map(([key]) => (
              <option key={key} value={key}>
                {key.slice(0, 1).toUpperCase() + key.slice(1)}
              </option>
            ))}
          </select>
        </div>
        <div className="mk-quick">
          {[1, 10, 20, 100].map((n) => (
            <button
              className="ex-text"
              key={n}
              onClick={() => setQuantity(String(n))}
              aria-pressed={count === n}
            >
              ×{n}
            </button>
          ))}
          {exchange && (
            <button
              className="btn"
              disabled={!count}
              onClick={() => exchange({ from: row.name, quantity: count })}
            >
              Exchange ›
            </button>
          )}
        </div>
      </div>
      <div className="mk-extra">
        {reference?.rate && reference.hour && (
          <section className="sg-reference">
            <header>
              <h3>Completed trades</h3>
              <small>GGG</small>
            </header>
            <p>
              <strong>
                {fmt(reference.rate.average)} {data.unit}
              </strong>{' '}
              per item · {reference.rate.volume.toLocaleString()} traded
            </p>
            <RateBar
              rate={reference.rate}
              index={active && recent(data, data.league) ? row.price : undefined}
            />
            <small>
              {reference.rate.rangeComplete !== false && (
                <>
                  {fmt(reference.rate.low)} – {fmt(reference.rate.high)} {data.unit} ·{' '}
                </>
              )}
              {new Date(reference.hour).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
              {new Date(reference.hour + 3600000).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit'
              })}
            </small>
          </section>
        )}
        <HistoryPlot key={'history' + row.id} data={data} row={row} samples={log} />
        <Trend row={row} key={row.id} />
        {row.pair && row.pairRate != null && (
          <small className="mk-pair">
            Top pair · {fmt(row.pairRate)} {row.pair} per item
          </small>
        )}
        {save && <Target key={row.id + data.unit} goal={goal} save={save} data={data} row={row} />}
      </div>
    </aside>
  )
}
