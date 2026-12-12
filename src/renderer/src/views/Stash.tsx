import { useState } from 'react'
import { inventoryValue, searchTerms, type Holding } from '@shared/workspace'
import type { AppState } from '@shared/types'
import { poe2 } from '@r/lib/bridge'
import { priceLeague, useCurrentSheet } from './Home'
import { useRates } from '@r/lib/quotes'
import { Sigil } from '@r/components/Sigil'

type Ledger = {
  items: Holding[]
  snapshots: Array<{ at: number; total: number; unit: string; lines: number; missing: number }>
  searches: string[]
}
function readLedger(key: string): Ledger {
  try {
    const x = JSON.parse(localStorage.getItem(key) || '{}')
    if (Array.isArray(x.items) && Array.isArray(x.snapshots) && Array.isArray(x.searches)) return x
  } catch {}
  return { items: [], snapshots: [], searches: [] }
}
const fmt = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 3 })

export function Stash({ state }: { state: AppState }) {
  const league = priceLeague(state)
  return <StashBook key={league} state={state} league={league} />
}
function StashBook({ state, league }: { state: AppState; league: string }) {
  const store = 'grimoire.stash.1.' + league
  const [ledger, set] = useState<Ledger>(() => readLedger(store))
  const [notice, say] = useState('')
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('1')
  const [query, setQuery] = useState('')
  const { data, error } = useRates(league)
  const { doc } = useCurrentSheet(state)
  const update = (next: Partial<Ledger>) => {
    const value = { ...ledger, ...next }
    set(value)
    try {
      localStorage.setItem(store, JSON.stringify(value))
      say('')
    } catch {
      say('Storage unavailable. Changes will only last until you leave this tab.')
    }
  }
  const rates = (data?.rows ?? []).map((r) => ({ name: r.name, value: r.price }))
  const value = inventoryValue(ledger.items, rates)
  const catalog = Array.from(
    new Set([
      ...rates.map((r) => r.name),
      'Divine Orb',
      'Exalted Orb',
      'Chaos Orb',
      'Orb of Alchemy',
      'Vaal Orb',
      'Regal Orb'
    ])
  )
  const search = query
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean)
  const expression = searchTerms(search)
  const recent = state.recentChecks
    .filter((x) => x.kind === 'inlay' && x.price?.league === league && !x.hint.caption.startsWith('Unique'))
    .slice(0, 5)
  const suggestions = [
    ...new Set([
      ...(doc?.gear.map((g) => g.baseType || g.name) ?? []),
      ...(state.companion.skillStep?.groups.map((g) => g.active.name) ?? [])
    ])
  ]
    .filter(Boolean)
    .slice(0, 22)
  const write = (term: string) =>
    void poe2.invoke('app:copy', term).then(
      () => say('Copied · Paste into the in-game search box'),
      () => say('Copy failed')
    )
  const valid = Number.isSafeInteger(+amount) && +amount > 0 && +amount <= 999999999
  const market = () => void poe2.invoke('ui:tab', 'market')
  return (
    <div className="gr-scroll">
      <div className="gr-limit gr-ledger">
        <div className="gr-ledger-top">
          <div>
            <div className="gr-kicker">
              <i />
              {league}
            </div>
            <h1>Stash ledger</h1>
          </div>
          <button className="gr-action" onClick={market}>
            Change league ›
          </button>
        </div>
        <div className="gr-dash">
          <div className="gr-col">
            <section className="gr-window">
              <header>
                <Sigil name="stash" />
                <h2>Currency holdings</h2>
              </header>
              <div className="gr-pad">
                <h1>{rates.length ? fmt(value.total) + ' ' + data?.unit : '—'}</h1>
                <p>
                  {ledger.items.length} currencies · {value.missing} unpriced ·{' '}
                  {data?.status === 'stale' ? 'Last known prices' : 'poe.ninja estimates'}
                </p>
                {!rates.length && (
                  <p>
                    {data || error
                      ? 'No rates available. You can record quantities or select another league in Market.'
                      : 'Checking league prices…'}
                  </p>
                )}
                <form
                  className="gr-row"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!valid || !name.trim()) return
                    const typed = name.trim(),
                      resolved = catalog.find((t) => t.toLowerCase() === typed.toLowerCase()) ?? typed
                    update({
                      items: [
                        { name: resolved, count: +amount },
                        ...ledger.items.filter((h) => h.name.toLowerCase() !== typed.toLowerCase())
                      ]
                    })
                    setName('')
                    setAmount('1')
                  }}
                >
                  <input
                    list="gr-coins"
                    aria-label="Currency"
                    placeholder="Currency name"
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <datalist id="gr-coins">
                    {catalog.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                  <input
                    aria-label="Quantity"
                    type="number"
                    min={1}
                    max={999999999}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                  <button className="gr-action primary" disabled={!valid || !name.trim()}>
                    Set amount
                  </button>
                </form>
                <div className="gr-suggest">
                  {catalog.slice(0, 6).map((n) => (
                    <button key={n} onClick={() => setName(n)}>
                      {n}
                    </button>
                  ))}
                </div>
                {!!recent.length && (
                  <>
                    <p>From your item checks</p>
                    <div className="gr-suggest">
                      {recent.map(
                        (h) =>
                          h.kind === 'inlay' && (
                            <button
                              key={h.id}
                              onClick={() => {
                                setName(h.hint.name)
                                setAmount(String(h.price?.stack ?? ''))
                              }}
                            >
                              {h.hint.name}
                            </button>
                          )
                      )}
                    </div>
                  </>
                )}
                {ledger.items.map((h, i) => {
                  const rate = rates.find((r) => r.name.toLowerCase() === h.name.toLowerCase())
                  return (
                    <div key={h.name} className="gr-holding">
                      <button
                        title="Edit quantity"
                        onClick={() => {
                          setName(h.name)
                          setAmount(String(h.count))
                        }}
                      >
                        {h.count} × {h.name}
                      </button>
                      <b>{rate ? fmt(rate.value * h.count) + ' ' + data?.unit : 'Unpriced'}</b>
                      <button
                        aria-label={'Remove ' + h.name}
                        onClick={() => update({ items: ledger.items.filter((_, idx) => idx !== i) })}
                      >
                        ×
                      </button>
                    </div>
                  )
                })}
              </div>
              <footer>
                Enter quantities manually. Setting an amount replaces the previous count for this league. Unpriced
                items are excluded.
              </footer>
            </section>
            <section className="gr-window">
              <header>
                <Sigil name="market" />
                <h2>Value history</h2>
                <button
                  className="gr-text"
                  disabled={!data || data.status === 'stale' || !value.total}
                  onClick={() =>
                    data &&
                    update({
                      snapshots: [
                        {
                          at: Date.now(),
                          total: value.total,
                          unit: data.unit,
                          lines: ledger.items.length,
                          missing: value.missing
                        },
                        ...ledger.snapshots
                      ].slice(0, 60)
                    })
                  }
                >
                  Save snapshot
                </button>
              </header>
              <div className="gr-pad">
                {!ledger.snapshots.length
                  ? 'Save a priced total to compare how your stash changes over time.'
                  : ledger.snapshots.map((s, i) => {
                      const prev = ledger.snapshots[i + 1]
                      const change =
                        prev?.unit === s.unit && !s.missing && !prev.missing ? s.total - prev.total : undefined
                      return (
                        <div className="gr-holding" key={s.at}>
                          <span>
                            {new Date(s.at).toLocaleString()}
                            <small>
                              {s.lines} currencies · {s.missing} unpriced
                            </small>
                          </span>
                          <b>
                            {fmt(s.total)} {s.unit}
                          </b>
                          {change !== undefined && (
                            <span>
                              {change >= 0 ? '+' : ''}
                              {fmt(change)}
                            </span>
                          )}
                        </div>
                      )
                    })}
              </div>
            </section>
          </div>
          <div className="gr-col">
            <section className="gr-window">
              <header>
                <Sigil name="library" />
                <h2>Stash search</h2>
              </header>
              <div className="gr-pad">
                <p>
                  Choose gear and skills from your build or type comma-separated terms. Copy a search to highlight
                  matching items in game.
                </p>
                <input
                  placeholder="Iron Ring, Face Mask"
                  aria-label="Search terms"
                  value={query}
                  maxLength={150}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <div className="gr-suggest">
                  {suggestions.map((n) => (
                    <button
                      key={n}
                      aria-pressed={search.includes(n)}
                      onClick={() =>
                        setQuery((search.includes(n) ? search.filter((x) => x !== n) : [...search, n]).join(', '))
                      }
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <div className="gr-exp">
                  {expression ||
                    (query ? 'Shorten the expression to 50 characters or fewer.' : 'Choose a term to start.')}
                </div>
                <div className="gr-row">
                  <button className="gr-action primary" disabled={!expression} onClick={() => write(expression)}>
                    Copy search
                  </button>
                  <button
                    className="gr-action"
                    disabled={!expression || ledger.searches.includes(expression)}
                    onClick={() => update({ searches: [expression, ...ledger.searches].slice(0, 40) })}
                  >
                    Save
                  </button>
                  <button className="gr-text" onClick={() => setQuery('')}>
                    Clear
                  </button>
                </div>
                {!!ledger.searches.length && <p>Saved searches · Click to copy</p>}
                {ledger.searches.map((s) => (
                  <div className="gr-holding" key={s}>
                    <button onClick={() => write(s)}>{s}</button>
                    <button
                      title="Remove saved search"
                      onClick={() => update({ searches: ledger.searches.filter((t) => t !== s) })}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <div role="status">{notice}</div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
