import { useEffect, useMemo, useState, useRef } from 'react'
import type { AppState } from '@shared/types'
import {
  categories,
  exchangeCategories,
  stashCategories,
  type EconomyCategory,
  filterEconomy,
  isCategory,
  readMarketPreferences,
  type EconomyResponse,
  type EconomyRow,
  type EconomySort,
  type MarketPreferences
} from '@shared/economy'
import { poe2 } from '@r/lib/bridge'
import { Art } from '@r/components/Art'
import { useMarketHistory } from '@r/components/MarketSignals'
import { MarketDetail, detail } from '@r/components/MarketDetail'
import { Exchange, type ExchangeSeed } from '@r/components/Exchange'
import { Watchlist } from '@r/components/Watchlist'
import { marketWake } from '@r/lib/market-refresh'
import { useGoals } from '@r/lib/goals'
import { goalFor, goalKey, threshold, type Goals, type Goal } from '@shared/price-goals'
import { pendingMarket, consumeMarket, marketEvent, type MarketIntent } from '@r/lib/market-intent'
import '../styles/economy.css'
import '../styles/bourse.css'

const numbers = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 })
const volume = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const label = (unit: string) => unit.slice(0, 1).toUpperCase() + unit.slice(1)
const preferenceKey = (league: string) => 'grimoire.market.v1.' + league

function saved(league: string) {
  try {
    return readMarketPreferences(localStorage.getItem(preferenceKey(league)))
  } catch {
    return readMarketPreferences(null)
  }
}

function Scales() {
  return (
    <svg
      viewBox="0 0 44 44"
      width="38"
      height="38"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      aria-hidden
    >
      <circle cx="22" cy="22" r="20" opacity=".42" />
      <path d="M22 6l3 4-3 4-3-4zM22 14v19m-8 2 8-3 8 3M6 16l16-3 16 3M11 15 6 25h10zM33 15l-5 10h10z" />
      <path d="M6 25q5 8 10 0m12 0q5 8 10 0" fill="currentColor" />
    </svg>
  )
}

function Sparkline({ row }: { row: EconomyRow }) {
  const values = row.samples.filter((x): x is number => x !== null)
  if (values.length < 2) return null
  const min = Math.min(...values),
    max = Math.max(...values)
  // Leave holes in the line where poe.ninja has no observations.
  const path = row.samples
    .map((v, i) => {
      if (v === null) return ''
      const x = 2 + (i / (row.samples.length - 1)) * 70
      const y = max === min ? 12 : 22 - ((v - min) / (max - min)) * 20
      return (row.samples[i - 1] == null ? 'M' : 'L') + x + ' ' + y + 'h0'
    })
    .join(' ')
  return (
    <svg className="eco-spark" viewBox="0 0 74 24" aria-hidden>
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

interface QuotesProps {
  data: EconomyResponse
  watch: string[]
  toggle: (id: string) => void
  goals?: Goals
  update?: (id: string, goal?: Goal) => void
  exchange?: (seed: ExchangeSeed) => void
  start?: string
  query?: string
}
export function MarketQuotes({ data, watch, toggle, goals = {}, update, exchange, start, query }: QuotesProps) {
  const [search, setSearch] = useState(query ?? '')
  const scroller = useRef<HTMLDivElement>(null)
  const [onlyWatched, setOnlyWatched] = useState(false)
  const [sort, setSort] = useState<EconomySort>('activity')
  const [ascending, setAscending] = useState(false)
  const [selection, setSelection] = useState<string>(start ?? '')
  const stash = Object.hasOwn(stashCategories, data.type)
  const activity = stash ? 'Listings' : 'Volume'
  const results = useMemo(
    () => filterEconomy(data.rows, search, sort, ascending, onlyWatched ? watch : undefined),
    [data.rows, search, sort, ascending, onlyWatched, watch]
  )
  const selected =
    results.find((row) => row.id === selection) ??
    (selection ? undefined : results.find((row) => row.id === 'divine')) ??
    results[0]
  useEffect(() => {
    if (selection && selected?.id === selection)
      scroller.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest' })
  }, [selection, selected?.id])
  const pick = (column: EconomySort) => {
    setAscending(sort === column ? !ascending : column === 'name')
    setSort(column)
  }
  const heading = (column: EconomySort, title: string) => (
    <button
      type="button"
      onClick={() => pick(column)}
      className={'eco-' + column}
      aria-pressed={sort === column}
    >
      {title}
      {sort === column && (ascending ? ' ↑' : ' ↓')}
    </button>
  )
  return (
    <div className="mk-board" data-chosen={!!selected}>
      <div className="eco-toolbar">
        <input
          type="search"
          aria-label="Filter items"
          placeholder={'Find in ' + data.rows.length + ' · ↑ ↓ select'}
          onKeyDown={(e) => {
            if (!selected || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              setSelection(
                results[
                  Math.min(
                    results.length - 1,
                    Math.max(0, results.indexOf(selected) + (e.key === 'ArrowUp' ? -1 : 1))
                  )
                ].id
              )
            } else if (e.key === 'Enter') {
              e.preventDefault()
              if (!e.repeat) toggle(selected.id)
            }
          }}
          title="Up and down to select · Enter to star"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          className="btn eco-watch"
          aria-pressed={onlyWatched}
          onClick={() => setOnlyWatched(!onlyWatched)}
          title="Only show watched items in this category"
        >
          ★ Only · {watch.length}
        </button>
      </div>
      {selected && (
        <MarketDetail
          data={data}
          row={selected}
          goal={goalFor(goals, data.type, selected.id)}
          exchange={stash ? undefined : exchange}
          save={update ? (goal) => update(selected.id, goal) : undefined}
        />
      )}
      <div className="eco-grid eco-head">
        <span aria-hidden />
        {heading('name', 'Item')}
        {heading('price', label(data.unit))}
        {heading('activity', activity)}
        {heading('change', 'Trend')}
      </div>
      <div className="eco-scroll" ref={scroller} key={[sort, ascending, search, onlyWatched].join('|')}>
        {results.map((row) => {
          const watching = watch.includes(row.id)
          const goal = goalFor(goals, data.type, row.id)
          const hit = goal && threshold(data, row, goal, data.league) === 'hit'
          const trend = row.change
          const change = trend === undefined ? '—' : (trend > 0 ? '+' : '') + numbers.format(trend) + '%'
          const count = row.listings ?? row.volume
          const stats = count == null ? '—' : volume.format(count)
          const tooltip = row.pair ? 'Recent trend against ' + row.pair : 'Recent price trend'
          return (
            <div key={row.id} className="eco-grid eco-row" data-active={selected?.id === row.id}>
              <button
                className="eco-star"
                data-hit={!!hit}
                title={hit ? 'Target reached' : watching ? 'Remove from watchlist' : 'Star this item'}
                aria-pressed={watching}
                aria-label={(watching ? 'Remove ' : 'Watch ') + row.name}
                onClick={() => toggle(row.id)}
              >
                {hit ? '✓' : watching ? '★' : '☆'}
              </button>
              <button
                className="eco-pick"
                aria-pressed={selected?.id === row.id}
                onClick={() => setSelection(row.id)}
              >
                <span className="eco-name">
                  {row.icon && <Art icon={row.icon} name={row.name} gear size={28} />}
                  <span>
                    <strong>{row.name}</strong>
                    {detail(row) && <small>{detail(row)}</small>}
                  </span>
                </span>
                <span className="eco-price">{numbers.format(row.price)}</span>
                <span className="eco-activity" title={stash ? 'Current listings' : 'Volume in ' + data.unit}>
                  {stats}
                </span>
                <span
                  className={'eco-change ' + (!trend ? '' : trend > 0 ? 'eco-gain' : 'eco-loss')}
                  title={tooltip}
                >
                  <Sparkline row={row} />
                  {change}
                </span>
              </button>
            </div>
          )
        })}
        {!results.length && (
          <div className="eco-empty">
            <h3>{onlyWatched && !watch.length ? 'Watch an item with ☆' : 'No matching items'}</h3>
            <button
              className="btn"
              onClick={() => {
                setOnlyWatched(false)
                setSearch('')
              }}
            >
              Show all {categories[data.type]}
            </button>
          </div>
        )}
      </div>
      <footer className="eco-foot">
        {results.length} of {data.rows.length} ·{' '}
        {stash
          ? 'Listing estimates vary by roll.'
          : 'Volume in ' + data.unit + '. Trends follow the most traded pair.'}
      </footer>
    </div>
  )
}

export function Economy({ state }: { state: AppState }) {
  const { inlay } = state.settings
  const auto = state.ee2.config?.leagueId || state.character.league || 'Standard'
  const league = inlay.league || auto
  const [leagues, setLeagues] = useState(state.inlayStatus?.leagues ?? [])
  return (
    <MarketLeague
      key={league}
      state={state}
      league={league}
      override={inlay.league}
      auto={auto}
      choices={[...new Set([league, ...leagues, auto])]}
      onLeagues={setLeagues}
      onLeague={(next) => void poe2.invoke('settings:patch', { inlay: { ...inlay, league: next } })}
    />
  )
}

interface LeagueProps {
  state: AppState
  league: string
  override: string
  auto: string
  choices: string[]
  onLeagues: (leagues: string[]) => void
  onLeague: (league: string) => void
}
function MarketLeague({ state, league, override, auto, choices, onLeagues, onLeague }: LeagueProps) {
  const [prefs, setPrefs] = useState<MarketPreferences>(() => saved(league))
  const [mode, setMode] = useState<MarketIntent['mode']>('prices')
  const [focus, setFocus] = useState<{ id?: string; query?: string; stamp: number }>()
  const [seed, setSeed] = useState<ExchangeSeed>()
  const { goals, save, temporary } = useGoals(league)
  const count = Object.values(prefs.watch).reduce((n, list) => n + list.length, 0)
  const [reply, setReply] = useState<EconomyResponse>()
  const [refresh, setRefresh] = useState(0)
  const [busy, setBusy] = useState(true)
  const [now, setNow] = useState(Date.now)
  const lastRefresh = useRef<Partial<Record<EconomyCategory, number>>>({})
  const type = prefs.type
  const data = reply?.type === type ? reply : undefined
  useMarketHistory(data)
  const watched = prefs.watch[type] ?? []
  const pinned = state.pins.find((p) => p.kind === 'market')
  const here = pinned?.kind === 'market' && pinned.category === type && pinned.league === league
  const setPin = async (watch: string[], category = type) => {
    if (!watch.length) {
      await poe2.invoke(
        'pins:set',
        state.pins.filter((p) => p.kind !== 'market')
      )
      return
    }
    await poe2.invoke('pins:add', {
      kind: 'market',
      id: 'live-market',
      league,
      category,
      watch: watch.slice(0, 6)
    })
    if (!state.hudOn) await poe2.invoke('hud:toggle')
    if (!state.settings.hud.enabled)
      await poe2.invoke('settings:patch', { hud: { ...state.settings.hud, enabled: true } })
  }
  const change = (next: MarketPreferences) => {
    setPrefs(next)
    try {
      localStorage.setItem(preferenceKey(league), JSON.stringify(next))
    } catch {
      /* Keep the in-memory watchlist if storage is unavailable. */
    }
  }
  function toggle(id: string, category = type) {
    const before = prefs.watch[category] ?? []
    const remove = before.includes(id)
    const ids = remove ? before.filter((i) => i !== id) : [...before, id]
    if (pinned?.kind === 'market' && pinned.category === category && pinned.league === league)
      void setPin(ids, category)
    change({ ...prefs, watch: { ...prefs.watch, [category]: ids } })
    if (remove) save({ ...goals, [goalKey(category, id)]: undefined })
  }
  function update(id: string, goal?: Goal) {
    if (goal && !watched.includes(id)) toggle(id)
    save({ ...goals, [goalKey(type, id)]: goal })
  }
  const exchange = (value: ExchangeSeed) => {
    setSeed(value)
    setMode('exchange')
    setFocus({ stamp: Date.now() })
  }
  useEffect(() => {
    function apply(intent: MarketIntent) {
      consumeMarket()
      setMode(intent.mode)
      if (intent.mode === 'prices' && intent.type) setPrefs((current) => ({ ...current, type: intent.type! }))
      if (intent.mode === 'exchange') setSeed(intent.seed)
      setFocus({ query: intent.mode === 'prices' ? intent.query : undefined, stamp: Date.now() })
    }
    const start = pendingMarket()
    if (start) apply(start)
    const handle = (e: Event) => apply((e as CustomEvent<MarketIntent>).detail)
    window.addEventListener(marketEvent, handle)
    return () => window.removeEventListener(marketEvent, handle)
  }, [])
  useEffect(() => {
    let current = true
    setBusy(true)
    void poe2
      .invoke('economy:explore', { league, type })
      .then((result) => {
        if (!current) return
        setReply(result)
        if (result?.leagues.length) onLeagues(result.leagues)
      })
      .catch(() => {
        if (current) setReply(undefined)
      })
      .finally(() => {
        if (current) {
          setBusy(false)
          setNow(Date.now())
        }
      })
    return () => {
      current = false
    }
  }, [league, type, refresh, onLeagues])

  const nextCheck = data?.retryAt ?? (data?.fetched ? data.fetched + 3600000 : 0)
  useEffect(() => {
    const delay = marketWake(Date.now(), nextCheck, state.codexVisible, busy, lastRefresh.current[type] ?? 0)
    if (delay === undefined) return
    const timer = setTimeout(() => {
      const time = Date.now()
      setNow(time)
      if (time >= nextCheck && data?.rows.length) {
        lastRefresh.current[type] = time
        setRefresh((n) => n + 1)
      }
    }, delay + 100)
    return () => clearTimeout(timer)
  }, [nextCheck, type, busy, state.codexVisible, data?.rows.length])
  const stale = data?.status === 'stale' || (!!data?.rows.length && nextCheck <= now)
  const unavailable = !data || data.status === 'unavailable'
  const alternative = data?.leagues[0]
  const status = busy
    ? 'Checking…'
    : unavailable
      ? 'Unavailable'
      : stale
        ? 'Older snapshot'
        : data.status === 'empty'
          ? 'No quotes'
          : data.status === 'cached'
            ? 'Cached'
            : 'Checked'
  const option = ([key, name]: [string, string]) => {
    const count = isCategory(key) && prefs.watch[key]?.length
    return (
      <option key={key} value={key}>
        {name}
        {count ? ' · ★ ' + count : ''}
      </option>
    )
  }
  return (
    <section className="eco" aria-label="Market">
      <div className="eco-inner" data-view={mode}>
        <header className="eco-title">
          <Scales />
          <div>
            <h2>Market</h2>
            <small>{mode === 'exchange' ? 'GGG · poe.ninja' : 'poe.ninja · Hourly estimates'}</small>
          </div>
          {mode === 'prices' && (watched.length > 0 || pinned) && (
            <button
              type="button"
              className="btn eco-pin"
              title="Pin up to six stars from one league and category to the in-game HUD"
              onClick={() => void setPin(here ? [] : watched)}
            >
              {here || !watched.length ? 'Unpin HUD' : pinned ? 'Replace HUD' : 'Pin to HUD'}
            </button>
          )}
          {mode === 'prices' && (
            <>
              <div className="eco-status" role="status" data-stale={stale || unavailable}>
                {status}
                {data?.fetched && !busy && (
                  <small title={new Date(data.fetched).toLocaleString()}>{time(data.fetched)}</small>
                )}
              </div>
              <button
                className="btn"
                disabled={busy || now < nextCheck}
                aria-label="Refresh market"
                title={now < nextCheck ? 'Refresh available at ' + time(nextCheck) : 'Refresh market'}
                onClick={() => {
                  lastRefresh.current[type] = Date.now()
                  setRefresh((n) => n + 1)
                }}
              >
                ↻
              </button>
            </>
          )}
        </header>
        {temporary && <small role="alert">Targets are temporary. Local storage is unavailable.</small>}
        <div className="mk-tools">
          <nav aria-label="Market views">
            <button aria-pressed={mode === 'prices'} onClick={() => setMode('prices')}>
              Prices
            </button>
            <button aria-pressed={mode === 'exchange'} onClick={() => setMode('exchange')}>
              Exchange
            </button>
            <button aria-pressed={mode === 'watch'} onClick={() => setMode('watch')}>
              ★ Watchlist{count ? ' · ' + count : ''}
            </button>
          </nav>
          <div className="eco-selectors">
            <label>
              Shared price league
              <select
                value={override}
                onChange={(e) => onLeague(e.target.value)}
                title="Shared with Stash and hover prices"
              >
                <option value="">Auto · {auto}</option>
                {choices.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            {mode === 'prices' && (
              <label>
                Category
                <select
                  value={type}
                  onChange={(e) => {
                    const next = e.target.value
                    if (isCategory(next)) {
                      setFocus(undefined)
                      change({ ...prefs, type: next })
                    }
                  }}
                >
                  <optgroup label="Currency exchange">
                    {Object.entries(exchangeCategories).map(option)}
                  </optgroup>
                  <optgroup label="Listed items">{Object.entries(stashCategories).map(option)}</optgroup>
                </select>
              </label>
            )}
          </div>
        </div>
        {mode === 'exchange' ? (
          <Exchange key={focus?.stamp} seed={seed} league={league} other={data} />
        ) : mode === 'watch' ? (
          <Watchlist
            league={league}
            goals={goals}
            watch={prefs.watch}
            remove={(key, id) => toggle(id, key)}
            browse={() => setMode('prices')}
            open={(key, id) => {
              setFocus({ id, stamp: Date.now() })
              change({ ...prefs, type: key })
              setMode('prices')
            }}
          />
        ) : data?.rows.length ? (
          <MarketQuotes
            key={type + String(focus?.stamp)}
            start={focus?.id}
            query={focus?.query}
            data={data}
            watch={watched}
            toggle={toggle}
            exchange={exchange}
            goals={goals}
            update={update}
          />
        ) : (
          <div className="eco-empty" role="status">
            <Scales />
            <h3>
              {busy ? 'Checking prices…' : unavailable ? 'Market unavailable' : 'No quotes in this league'}
            </h3>
            {!busy &&
              (unavailable ? (
                <span>
                  {nextCheck > now
                    ? 'Try again after ' + time(nextCheck) + '.'
                    : 'Check your connection and refresh.'}
                </span>
              ) : (
                <>
                  <span>
                    poe.ninja has no {categories[type].toLowerCase()} prices for {league}.
                  </span>
                  {alternative && alternative !== league && (
                    <button className="btn btn-primary" onClick={() => onLeague(alternative)}>
                      Try {alternative}
                    </button>
                  )}
                  {type !== 'Currency' && (
                    <button className="btn" onClick={() => change({ ...prefs, type: 'Currency' })}>
                      View currency
                    </button>
                  )}
                </>
              ))}
          </div>
        )}
      </div>
    </section>
  )
}
