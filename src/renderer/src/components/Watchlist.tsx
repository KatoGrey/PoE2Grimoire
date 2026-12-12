import { useEffect, useState } from 'react'
import { categories, isCategory, type MarketPreferences, type EconomyCategory } from '@shared/economy'
import { goalFor, describeGoal, threshold, type Goals } from '@shared/price-goals'
import { useRates } from '@r/lib/quotes'
import {useMarketHistory} from './MarketSignals'
import { Art } from './Art'
import { detail } from './MarketDetail'

interface WatchProps {
  league: string
  watch: MarketPreferences['watch']
  goals: Goals
  remove: (type: EconomyCategory, id: string) => void
  open: (type: EconomyCategory, id: string) => void
}
function Group({ league, type, watch, goals, open, remove }: { type: EconomyCategory } & WatchProps) {
  const { data, error } = useRates(league, true, type)
  useMarketHistory(data)
  const rows = new Map(data?.rows.map((r) => [r.id, r]))
  return (
    <section>
      <header>
        <h3>{categories[type]}</h3>
        <small>
          {!data && !error
            ? 'Checking…'
            : data?.status === 'stale'
              ? 'Older snapshot'
              : data?.rows.length
                ? 'poe.ninja'
                : 'Unavailable'}
        </small>
      </header>
      {watch[type]?.map((id) => {
        const row = rows.get(id)
        const goal = goalFor(goals, type, id)
        const signal = goal && row ? threshold(data, row, goal, league) : undefined
        const name = row?.name ?? id.replaceAll('-', ' ')
        return (
          <div className="mk-follow" key={id}>
            <button
              className="eco-star"
              title="Remove watch and price target"
              aria-label={'Remove ' + name}
              onClick={() => remove(type, id)}
            >
              ★
            </button>
            <button className="mk-follow-item" onClick={() => open(type, id)} disabled={!row}>
              {row && <Art icon={row.icon} gear size={30} name={name} />}
              <span>
                {name}
                {row && detail(row) && <small>{detail(row)}</small>}
                {goal && (
                  <small className={signal === 'hit' ? 'eco-gain' : ''}>
                    {signal === 'hit'
                      ? '✓ Target reached · '
                      : signal === 'unknown'
                        ? 'Waiting for rate · '
                        : ''}
                    {describeGoal(goal)}
                  </small>
                )}
              </span>
              <strong>
                {row ? Number(row.price.toPrecision(5)) + ' ' + data?.unit : '—'}
                {row?.change != null && (
                  <small className={row.change > 0 ? 'eco-gain' : row.change < 0 ? 'eco-loss' : ''}>
                    {row.change > 0 ? '+' : ''}
                    {Number(row.change.toPrecision(4))}%
                  </small>
                )}
              </strong>
            </button>
          </div>
        )
      })}
    </section>
  )
}
export function Watchlist(props: WatchProps & { browse: () => void }) {
  const types = Object.keys(props.watch)
    .filter(isCategory)
    .filter((k) => props.watch[k]?.length)
  // Stagger categories to avoid a burst of requests when opening a long list.
  const [visible, setVisible] = useState(1)
  useEffect(() => {
    if (visible >= types.length) return
    const timer = setTimeout(() => setVisible((n) => n + 1), 650)
    return () => clearTimeout(timer)
  }, [types.length, visible])
  return types.length ? (
    <div className="mk-watch">
      {types.slice(0, visible).map((type) => (
        <Group key={type} type={type} {...props} />
      ))}
      {visible < types.length && <small>Loading {types.length - visible} more categories…</small>}
    </div>
  ) : (
    <div className="eco-empty">
      <h3>No watched items in {props.league}</h3>
      <span>Star an item in Prices to see it here. Select Details to set a price target.</span>
      <button className="btn" onClick={props.browse}>
        Browse prices
      </button>
    </div>
  )
}
