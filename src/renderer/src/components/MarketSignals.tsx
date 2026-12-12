import { useEffect, useMemo, useState } from 'react'
import type { EconomyResponse, EconomyRow, ExchangeRate } from '@shared/economy'
import { marketLifetime } from '@shared/economy'
import { recent, observed } from '@shared/deal-math'
import { localHistory, readWindow, recordWindow, rateMarkers, type Sample } from '@shared/market-tape'
import '../styles/signals.css'
const fmt = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const snapTime = (n: number) =>
  new Date(n).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export function RateBar({ rate, index, offer }: { rate: ExchangeRate; index?: number; offer?: number }) {
  const markers = rateMarkers(rate, offer, index)
  if (!markers) return null
  const pieces = [
    { label: 'Average', value: rate.average, at: markers.mean, color: '#a3dac4' },
    { label: 'Index', value: index, at: markers.index, color: '#eac078' },
    { label: 'Offer', value: offer, at: markers.offer, color: '#d1c6f9' }
  ].filter((x) => x.at != null && x.value != null)
  return (
    <div className="sg-rates">
      <div className="sg-band" aria-hidden>
        <div style={{ left: markers.low + '%', right: 100 - markers.high + '%' }} />
        {pieces.map(({ label, at, color }) => (
          <i key={label} style={{ left: at + '%', color }} />
        ))}
      </div>
      <div className="sg-legend">
        {pieces.map(({ label, value, color }) => (
          <span key={label} style={{ color }}>
            {label} <b>{fmt(value!)}</b>
          </span>
        ))}
      </div>
      {offer != null && (offer < rate.low || offer > rate.high) && (
        <small className="eco-loss">Outside the last hour’s traded range</small>
      )}
    </div>
  )
}

function read(key: string) {
  try {
    return readWindow(localStorage.getItem(key))
  } catch {
    return []
  }
}
export function useMarketHistory(data?: EconomyResponse) {
  const key = 'grimoire.hourly.v1.' + (data?.league ?? '')
  const [saved, setSaved] = useState<{ key: string; samples: Sample[] }>()
  useEffect(() => {
    if (!data || data.type !== 'Currency') return
    const old = read(key)
    const next = recordWindow(old, data)
    setSaved({ key, samples: next })
    if (old === next) return
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* No extra market requests or failure on a full disk. */
    }
  }, [data, key])
  return saved?.key === key ? saved.samples : []
}

export function HistoryPlot({
  data,
  row,
  samples
}: {
  data: EconomyResponse
  row: EconomyRow
  samples: Sample[]
}) {
  const hour = Math.floor(Date.now() / marketLifetime)
  const points = useMemo(() => localHistory(samples, data, row.id), [samples, data, row.id, hour])
  const [i, select] = useState<number>()
  if (points.length < 2 || !observed(row)) return null
  const first = points[0],
    last = points.at(-1)!
  const current = points[i ?? points.length - 1] ?? last
  const min = Math.min(...points.map((p) => p.price)),
    max = Math.max(...points.map((p) => p.price))
  const x = (ts: number) => 5 + (290 * (ts - first.ts)) / (last.ts - first.ts)
  const y = (value: number) => (max === min ? 38 : 70 - (64 * (value - min)) / (max - min))
  const diff = (100 * (current.price - first.price)) / first.price
  return (
    <section className="sg-history">
      <header>
        <h3>Local history</h3>
        <b className={diff < 0 ? 'eco-loss' : 'eco-gain'}>
          {diff > 0 ? '+' : ''}
          {Number(diff.toFixed(2))}%
        </b>
      </header>
      <div>
        <span>{snapTime(current.ts)}</span>
        <strong>
          {fmt(current.price)} {data.unit}
        </strong>
      </div>
      <svg
        role="img"
        aria-label={points.length + ' observed prices between ' + min + ' and ' + max + ' ' + data.unit}
        viewBox="0 0 300 76"
        preserveAspectRatio="none"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect(),
            to = ((e.clientX - r.left) * 300) / r.width
          select(
            points.reduce((a, p, b) => (Math.abs(x(p.ts) - to) < Math.abs(x(points[a].ts) - to) ? b : a), 0)
          )
        }}
        onPointerLeave={() => select(undefined)}
      >
        {[6, 38, 70].map((at) => (
          <path key={at} d={'M0 ' + at + 'H300'} stroke="#ae94622f" />
        ))}
        <path
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
          d={points
            .map(
              (p, n) =>
                (!n || p.ts - points[n - 1].ts > 1.5 * marketLifetime ? 'M' : 'L') + x(p.ts) + ' ' + y(p.price)
            )
            .join(' ')}
        />
        {points.map((p) => (
          <circle key={p.ts} cx={x(p.ts)} cy={y(p.price)} r={p === current ? 3.6 : 1.8} fill="currentColor" />
        ))}
      </svg>
      <small>
        {points.length} checks since {snapTime(first.ts)} ·{' '}
        {recent(data, data.league) ? 'poe.ninja' : 'Past observations'}
      </small>
    </section>
  )
}
