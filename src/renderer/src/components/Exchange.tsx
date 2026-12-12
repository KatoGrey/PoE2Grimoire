import { RateBar, useMarketHistory } from './MarketSignals'
import { useEffect, useState } from 'react'
import { exchangeCurrencies, type EconomyResponse, type ExchangeResponse } from '@shared/economy'
import {
  compareExchange,
  dealBreakdown,
  displayUnits,
  indexFor,
  integerPairs,
  listedRatio,
  readCount,
  observed,
  suggestReceipt,
  recent,
  unitName
} from '@shared/deal-math'
import { poe2 } from '@r/lib/bridge'
import { useRates } from '@r/lib/quotes'
import { Art } from './Art'

export type ExchangeSeed = { from: string; to?: string; quantity?: number }
const fmt = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 }).format
const exact = new Intl.NumberFormat('en-US').format
const pct = (n: number) => (n > 0 ? '+' : '') + Number(n.toFixed(2)) + '%'
const hour = (n: number) => new Date(n).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const tone = (n: number) => (Math.abs(n) < 0.005 ? '' : n > 0 ? 'eco-gain' : 'eco-loss')

export function useExchange(league: string, from: string, to: string) {
  const [reply, setReply] = useState<ExchangeResponse>()
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    setReply(undefined)
    if (from === to) return
    const request = { league, from, to }
    const run = async () => {
      setReply(undefined)
      const next = await poe2
        .invoke('economy:exchange', request)
        .catch((): ExchangeResponse => ({ ...request, status: 'unavailable' }))
      if (!active || !next) return
      setReply(next)
      if (next.status !== 'unsupported') {
        const at = next.retryAt ?? (next.hour ? next.hour + 7200000 : Date.now() + 60000)
        timer = setTimeout(run, Math.max(30000, Math.min(2147483647, at - Date.now() + 1000)))
      }
    }
    void run()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [league, from, to])
  if (reply?.hour && reply.hour !== (Math.floor(Date.now() / 3600000) - 1) * 3600000) return undefined
  return reply?.from === from && reply.to === to && reply.league === league ? reply : undefined
}
type Line = { name: string; count: string }
const batch = ({ name, count }: Line) => ({ name, quantity: readCount(count) ?? 0 })
const line = (name: string, count = '1'): Line => ({ name, count })
function Side({
  label,
  lines,
  names,
  art,
  change,
  automatic
}: {
  label: string
  lines: Line[]
  names: string[]
  art: Map<string, string | undefined>
  change: (next: Line[]) => void
  automatic?: boolean
}) {
  return (
    <section className="ex-side">
      <header>
        <h3>{label}</h3>
        {automatic && <small>Suggested</small>}
      </header>
      {lines.map(({ name, count }, i) => {
        const update = (edit: Partial<Line>) =>
          change(lines.map((item, j) => (j === i ? { ...item, ...edit } : item)))
        return (
          <div className="ex-line" key={i}>
            <Art name={name} icon={art.get(name)} size={37} gear />
            <select
              aria-label={label + ' item ' + (i + 1)}
              value={name}
              onChange={(e) => update({ name: e.target.value })}
            >
              {names.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
            <input
              inputMode="numeric"
              aria-label={label + ' quantity ' + (i + 1)}
              value={count}
              maxLength={12}
              placeholder="Qty"
              aria-invalid={!readCount(count)}
              title="Whole items from 1 to 10,000,000"
              onFocus={(e) => e.target.select()}
              onChange={(e) => update({ count: e.target.value })}
            />
            {i > 0 && (
              <button
                className="ex-text"
                aria-label={'Remove ' + name}
                onClick={() => change(lines.filter((_, j) => i !== j))}
              >
                ×
              </button>
            )}
          </div>
        )
      })}
      {lines.length < 6 && (
        <button
          className="ex-text"
          onClick={() =>
            change([...lines, line(names.find((n) => !lines.some((l) => l.name === n)) ?? names[0])])
          }
        >
          + Add currency
        </button>
      )}
    </section>
  )
}

export function Exchange({
  league,
  seed,
  other
}: {
  league: string
  seed?: ExchangeSeed
  other?: EconomyResponse
}) {
  const { data, error } = useRates(league)
  useMarketHistory(data)
  const first = seed?.from || 'Divine Orb'
  const [give, setGive] = useState([line(first, String(seed?.quantity ?? 1))])
  const [get, setGet] = useState([
    line(seed?.to || (first === 'Exalted Orb' ? 'Divine Orb' : 'Exalted Orb'), '')
  ])
  const [source, setSource] = useState<'index' | 'trades'>('trades')
  const [auto, setAuto] = useState(true)
  const [display, setDisplay] = useState('Exalted Orb')
  const mixed = give.length > 1 || get.length > 1
  const from = give[0].name,
    to = get[0].name
  const response = useExchange(league, from, to)
  const direct = response?.rate
  const index = indexFor(data, league)
  const extra = other?.type !== 'Currency' ? other : undefined
  const focus = extra?.rows.filter((r) => r.name === first)
  if (
    recent(extra, league) &&
    extra.unit === data?.unit &&
    index.size &&
    focus?.length === 1 &&
    observed(focus[0]) &&
    !focus[0].variant &&
    !focus[0].corrupted &&
    !index.has(first)
  )
    index.set(first, focus[0].price)
  const art = new Map([...(data?.rows ?? []), ...(extra?.rows ?? [])].map((r) => [r.name, r.icon] as const))
  const names = displayUnits(data, [
    ...exchangeCurrencies,
    first,
    ...give.map((l) => l.name),
    ...get.map((l) => l.name)
  ])
  const giveOne = batch(give[0])
  const base = compareExchange(giveOne, { name: to, quantity: 1 }, index)
  const byTrades = !!direct && (source === 'trades' || !base?.index)
  const price = byTrades ? direct!.average : base?.index
  const suggested = price ? suggestReceipt(price, giveOne.quantity) : undefined
  const getting = auto && !mixed ? [line(to, suggested ? String(suggested) : '')] : get
  const getOne = batch(getting[0])
  const units = [...index.keys()]
  const unit = index.has(display) ? display : unitName(data?.unit ?? 'exalted')
  const deal = dealBreakdown(give.map(batch), getting.map(batch), index, unit)
  const quote = compareExchange(giveOne, getOne, index)
  const ratio = listedRatio(giveOne, getOne)
  const picks = price ? integerPairs(price, giveOne.quantity) : []
  const drift = price && quote ? (quote.offer / price - 1) * 100 : undefined
  const invalid = [...give, ...getting].some((l) => !readCount(l.count))
  const choose = (a: number, b: number) => {
    setGive([line(from, String(a))])
    setGet([line(to, String(b))])
    setAuto(false)
  }
  const swap = () => {
    if (auto && !getting[0].count) {
      setGive([line(to)])
      setGet([line(from, '')])
      return
    }
    setGive(getting)
    setGet(give)
    setAuto(false)
  }
  const reset = () => {
    setGive([line(first, String(seed?.quantity ?? 1))])
    setGet([line(seed?.to || (first === 'Exalted Orb' ? 'Divine Orb' : 'Exalted Orb'), '')])
    setAuto(true)
    setSource('trades')
  }
  const updateGive = (next: Line[]) => {
    if (next.length > 1 && auto) {
      setGet(getting)
      setAuto(false)
    }
    setGive(next)
  }
  const updateGet = (next: Line[]) => {
    if (next[0].count !== getting[0].count || next.length > 1) setAuto(false)
    setGet(next)
  }
  const same = from === to
  return (
    <div className="ex-scroll">
      <div className="ex-tray">
        <Side label="You give" lines={give} names={names} art={art} change={updateGive} />
        <button className="ex-swap btn" aria-label="Swap sides" onClick={swap}>
          ⇄
        </button>
        <Side
          label="You receive"
          lines={getting}
          names={names}
          art={art}
          change={updateGet}
          automatic={!mixed && auto && !!suggested}
        />
      </div>
      <div className="ex-result" aria-live="polite">
        <div>
          {!mixed && same ? (
            'Choose two different currencies.'
          ) : invalid ? (
            auto && !suggested && price && giveOne.quantity ? (
              picks.length ? (
                'Rounding changes the rate by over 2%. Choose a whole lot below.'
              ) : (
                'No whole lot within 2%. Change quantity or enter a counteroffer.'
              )
            ) : (
              'Enter whole quantities on both sides.'
            )
          ) : mixed ? (
            deal ? (
              <>
                <b className={tone(deal.percent)}>{pct(deal.percent)}</b> vs index · {fmt(deal.give)} →{' '}
                {fmt(deal.get)} {unit}
              </>
            ) : index.size ? (
              'Missing a rate for one or more currencies.'
            ) : (
              'No current index for this league.'
            )
          ) : quote ? (
            <>
              <strong>
                {fmt(quote.offer)} {to}
              </strong>{' '}
              per {from}{' '}
              {drift !== undefined && (
                <b className={tone(drift)}>
                  {pct(drift)} vs {byTrades ? 'trades' : 'index'}
                </b>
              )}
            </>
          ) : null}
          {!mixed && !same && ratio && (
            <small>
              Requested / offered &nbsp; <span className="selectable">{ratio}</span>
              {quote?.percent !== undefined && byTrades ? ' · ' + pct(quote.percent) + ' vs index' : ''}
            </small>
          )}
          {mixed && deal && (
            <small>
              Net {deal.delta > 0 ? '+' : ''}
              {fmt(deal.delta)} {unit} · before fees
            </small>
          )}
        </div>
        {mixed && units.length > 0 && (
          <select aria-label="Value offer in" value={unit} onChange={(e) => setDisplay(e.target.value)}>
            {units.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        )}
        <button className="btn" onClick={reset}>
          Reset
        </button>
      </div>
      {!mixed && !same && price && (
        <div className="ex-picks">
          <span>Whole lots</span>
          {picks.map((p) => (
            <button
              className="btn"
              key={p.give}
              onClick={() => choose(p.give, p.get)}
              title={pct(p.percent) + ' from ' + (byTrades ? 'GGG average' : 'index')}
            >
              {exact(p.give)} → {exact(p.get)}
            </button>
          ))}
          {!picks.length && <small>No whole lots within 2% at this quantity.</small>}
          {!auto && (
            <button className="ex-text" onClick={() => setAuto(true)}>
              Suggest quantity
            </button>
          )}
        </div>
      )}
      {!mixed && !same && (
        <div className="ex-sources">
          <section data-chosen={byTrades}>
            <header>
              <h3>Completed trades</h3>
              <small>GGG</small>
            </header>
            {direct && response?.hour ? (
              <>
                <strong>
                  {fmt(direct.average)} {to}
                </strong>
                <div>
                  per {from}
                  {direct.rangeComplete !== false && (
                    <>
                      {' '}
                      · {fmt(direct.low)} – {fmt(direct.high)}
                    </>
                  )}
                </div>
                <RateBar rate={direct} index={base?.index} offer={quote?.offer} />
                <p>
                  {exact(direct.volume)} × {from} traded for {exact(response.reciprocal!.volume)} × {to}.
                </p>
                <small>
                  {new Date(response.hour).toLocaleDateString()} · {hour(response.hour)} –{' '}
                  {hour(response.hour + 3600000)} local
                </small>
                <button
                  className="btn"
                  aria-pressed={byTrades}
                  onClick={() => {
                    setSource('trades')
                    setAuto(true)
                  }}
                >
                  {byTrades && auto ? 'Using average' : 'Use average'}
                </button>
              </>
            ) : (
              <p>
                {!response
                  ? 'Checking the last completed hour…'
                  : response.status === 'empty'
                    ? 'No direct trades in this league during the last hour.'
                    : response.status === 'unsupported'
                      ? 'No direct exchange data for this pair.'
                      : 'Exchange history unavailable.'}
              </p>
            )}
          </section>
          <section data-chosen={!byTrades && !!base?.index}>
            <header>
              <h3>Market index</h3>
              <small>poe.ninja</small>
            </header>
            {base?.index ? (
              <>
                <strong>
                  {fmt(base.index)} {to}
                </strong>
                <div>per {from}</div>
                <p>
                  {exact(giveOne.quantity)} × {from} ≈ {fmt(base.total!)} {to}
                </p>
                <small>Hourly estimate · {hour(data!.fetched!)} local</small>
                <button
                  className="btn"
                  aria-pressed={!byTrades}
                  onClick={() => {
                    setSource('index')
                    setAuto(true)
                  }}
                >
                  {!byTrades && auto ? 'Using index' : 'Use index'}
                </button>
              </>
            ) : (
              <p>
                {!giveOne.quantity
                  ? 'Enter how many you will give.'
                  : !data && !error
                    ? 'Checking prices…'
                    : 'No current rate for this pair in ' + league + '.'}
              </p>
            )}
          </section>
        </div>
      )}
      {mixed && (
        <div className="ex-sources">
          {[give, getting].map((side, i) => (
            <section key={i}>
              <h3>{i ? 'Receiving' : 'Giving'}</h3>
              {side.map(({ name, count }, k) => {
                const p = index.get(name),
                  q = readCount(count),
                  u = index.get(unit)
                return (
                  <div className="ex-batch" key={k}>
                    <span>
                      {count} × {name}
                    </span>
                    <b>{p && q && u ? fmt((p * q) / u) + ' ' + unit : '—'}</b>
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      )}
      <footer className="eco-foot">
        {mixed
          ? 'Mixed offers use poe.ninja estimates for every line.'
          : 'Historical rates can differ from open orders. Ratios exclude fees.'}{' '}
        No trades are placed.
      </footer>
    </div>
  )
}
