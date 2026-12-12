import { useEffect, useMemo, useState } from 'react'
import { poe2 } from '@r/lib/bridge'
import type { BubblePayload } from '@shared/poe2-types'
import { appraiseListings, currentSnapshot, rateTable } from '@shared/appraisal'
import { marketLifetime, type EconomyResponse } from '@shared/economy'
import { ListingAppraisal, useListingTime } from './ListingAppraisal'
import { officialSearch, tradePage } from '@shared/trade'
import {
  askAnalysis,
  copiedItem,
  type ComparisonPlan,
  copiedAsk,
  comparisonKey,
  comparisonPlan,
  currencyKey,
  filterNotes,
  readComparison,
  validRange,
  type AskSummary,
  type ComparisonFilter,
  type ComparisonRecord
} from '@shared/comparables'
import '../styles/comparables.css'

interface ItemProps {
  check: BubblePayload
  league: string
}
interface ComparisonProps extends ItemProps {
  history?: BubblePayload[]
  expanded?: boolean
  snapshot?: EconomyResponse
  stream?: boolean
  copy?: (text: string) => void
  open?: (url: string) => void
}

const number = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const unitLabel = (unit: string) => (unit === 'exalted' ? 'ex' : unit === 'divine' ? 'div' : unit)
const date = (at: number) =>
  new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function load(key: string, league: string) {
  try {
    return readComparison(localStorage.getItem(key), league)
  } catch {
    return null
  }
}

export function RecentOffers({
  check,
  history,
  snapshot
}: {
  check: BubblePayload
  history: BubblePayload[]
  snapshot?: EconomyResponse
}) {
  const now = useListingTime([snapshot?.fetched, ...history.map((r) => r.at)])
  const { matches, excluded, summary, confidence, unit } = appraiseListings(check, history, { snapshot, now })
  if (!matches.length) return null
  return (
    <div className="cmp-snapshot">
      <small>
        Local asks · {matches.length} matched{excluded.length > 0 && ' · ' + excluded.length + ' excluded'}
      </small>
      {summary ? (
        <>
          <b>
            Median {number(summary.median)} {unitLabel(unit)} · {confidence.toLowerCase()} confidence
          </b>
          <small>
            {number(summary.low)} – {number(summary.high)} {unitLabel(unit)} · Last hour
          </small>
        </>
      ) : (
        <>
          <b>{matches.map((o) => number(o.amount) + ' ' + unitLabel(o.unit)).join(' · ')}</b>
          <small>Need {3 - matches.length} more for a median. Review rolls in Trade.</small>
        </>
      )}
    </div>
  )
}
// The bubble and the desk run in separate renderer windows. Never poll for personal notes.
export function ComparisonSummary({ check, league }: ItemProps) {
  const key = useMemo(() => comparisonKey(check, league), [check, league])
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const changed = (e: StorageEvent) => {
      if (!e.key || e.key === key) setRefresh((v) => v + 1)
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [key])
  const saved = useMemo(() => load(key, league), [key, league, refresh])
  if (!saved || (!saved.note && !saved.summary)) return null
  const s = saved.summary
  return (
    <div className="cmp-snapshot">
      <small>
        {Date.now() - saved.at >= marketLifetime ? 'Earlier comparison' : 'My comparison'} · {league} ·{' '}
        {date(saved.at)}
      </small>
      {s && (
        <b>
          Median {number(s.median)} {unitLabel(s.unit)} · {s.count} {s.count === 1 ? 'ask' : 'asks'}
          {s.low !== s.high && ' · ' + number(s.low) + ' – ' + number(s.high)}
        </b>
      )}
      {saved.note && <span title={saved.note}>{saved.note}</span>}
    </div>
  )
}

function Evidence({ summary: s, quantity }: { summary: AskSummary; quantity: number }) {
  const unit = unitLabel(s.unit)
  const position = (value: number) => (s.low === s.high ? 50 : ((value - s.low) / (s.high - s.low)) * 100)
  return (
    <div className="cmp-evidence" aria-live="polite">
      <span>
        {s.count} player {s.count === 1 ? 'ask' : 'asks'} · per item
      </span>
      <strong>
        Median {number(s.median)} {unit}
      </strong>
      {s.low !== s.high && (
        <>
          <div className="cmp-track" aria-hidden="true">
            <i style={{ left: position(s.q1) + '%', right: 100 - position(s.q3) + '%' }} />
            <b style={{ left: position(s.median) + '%' }} />
          </div>
          <div className="cmp-spread">
            <span>Low {number(s.low)}</span>
            <span>High {number(s.high)}</span>
          </div>
          {s.count >= 4 && (
            <span>
              Middle 50% · {number(s.q1)} – {number(s.q3)} {unit}
            </span>
          )}
        </>
      )}
      {quantity > 1 && (
        <b>
          Stack of {quantity} · {number(quantity * s.median)} {unit}
        </b>
      )}
      <small>
        {s.count < 3
          ? 'Small sample. Compare more listings before pricing.'
          : 'Asking prices can differ from completed sales.'}
      </small>
    </div>
  )
}

function FilterEditor({
  check,
  league,
  copy,
  plan,
  setPlan
}: ItemProps & { copy: (text: string) => void; plan: ComparisonPlan; setPlan: (p: ComparisonPlan) => void }) {
  const [tolerance, setTolerance] = useState(10)
  const update = (index: number, patch: Partial<ComparisonFilter>) =>
    setPlan({
      ...plan,
      filters: plan.filters.map((f, i) => (i === index ? { ...f, ...patch } : f))
    })
  const notes = filterNotes(plan, league)
  function changeTolerance(value: number) {
    const next = comparisonPlan(check, value)
    next.term = plan.term
    next.filters.forEach((f, i) => {
      f.selected = plan.filters[i].selected
    })
    setPlan(next)
    setTolerance(value)
  }
  return (
    <div className="cmp-stack">
      <label>
        Search term · copied to the trade site manually
        <span className="cmp-inline">
          <input
            value={plan.term}
            className="field-input"
            maxLength={180}
            onChange={(e) => setPlan({ ...plan, term: e.target.value })}
          />
          <button
            className="btn"
            type="button"
            disabled={!plan.term.trim()}
            onClick={() => copy(plan.term.trim())}
          >
            Copy
          </button>
        </span>
      </label>
      {plan.traits.length > 0 && <small>{plan.traits.join(' · ')}</small>}
      {plan.filters.length > 0 && (
        <>
          <div className="cmp-row">
            <span>Roll range</span>
            {[0, 10, 20].map((n) => (
              <button
                key={n}
                type="button"
                className="btn btn-sm"
                aria-pressed={n === tolerance}
                title="Recalculate ranges and replace custom limits"
                onClick={() => changeTolerance(n)}
              >
                {n ? '±' + n + '%' : 'Exact'}
              </button>
            ))}
          </div>
          <small>
            Checked rolls also filter the local appraisal. Leave either limit blank for an open range.
            Compound modifiers match exact text.
          </small>
          <div>
            {plan.filters.map((f, i) => (
              <div className="cmp-stat" key={i} data-on={f.selected}>
                <input
                  type="checkbox"
                  className="poe-check"
                  aria-label={'Include ' + f.text}
                  checked={f.selected}
                  onChange={(e) => update(i, { selected: e.target.checked })}
                />
                <button
                  className="cmp-mod"
                  type="button"
                  onClick={() => copy(f.term)}
                  title={'Copy “' + f.term + '”'}
                >
                  <small>{f.source} · Copy</small>
                  {f.text}
                </button>
                {f.selected && f.value !== undefined && (
                  <div className="cmp-limits">
                    {(['min', 'max'] as const).map((side) => (
                      <label key={side}>
                        {side === 'min' ? 'Min' : 'Max'}
                        <input
                          className="field-input"
                          inputMode="decimal"
                          maxLength={12}
                          aria-label={f.term + ' ' + side}
                          aria-invalid={!validRange(f)}
                          placeholder="Any"
                          value={f[side]}
                          onChange={(e) => update(i, { [side]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      {!notes && <small role="alert">Check the item name and the minimum and maximum values.</small>}
      <button type="button" className="btn" disabled={!notes} onClick={() => copy(notes)}>
        Copy filter checklist
      </button>
      <small>Use the checklist for reference. Set the filters individually on the trade site.</small>
    </div>
  )
}

function ItemComparison({
  check,
  league,
  history = [],
  snapshot,
  stream,
  copy,
  open,
  storageKey
}: ComparisonProps & { storageKey: string }) {
  const item = copiedItem(check)
  const gear = item?.kind === 'equipment' && ['rare', 'magic', 'unique'].includes(item.rarity)
  const [plan, setPlan] = useState(() => comparisonPlan(check))
  const now = useListingTime([snapshot?.fetched])
  const current = currentSnapshot(snapshot, league, now)
  const unit = current?.unit
  const [saved, setSaved] = useState(() => load(storageKey, league))
  const [note, setNote] = useState(saved?.note || '')
  const [asks, setAsks] = useState(saved?.asks || '')
  const [url, setUrl] = useState(saved?.url || '')
  const [output, setOutput] = useState(saved?.unit || currencyKey(unit || check.price?.unit || 'exalted'))
  const [filters, setFilters] = useState(false)
  const [message, setMessage] = useState('')
  const [remove, setRemove] = useState(false)
  const result = officialSearch(url)
  const badLink = !!url.trim() && result?.league !== league
  const page = !badLink && result ? result.url : tradePage(league)
  const table = rateTable(current, league, now)
  const currencies = [
    ...new Set([
      output,
      'exalted',
      'divine',
      'chaos',
      'regal',
      ...Object.keys(table)
        .map(currencyKey)
        .filter((k) => /^[a-z-]{1,40}$/.test(k))
    ])
  ]
  const original = check.price?.league === league ? copiedAsk(check.price?.asking) : ''
  const withOriginal = [asks.trim(), original].filter(Boolean).join('\n')
  const { errors, summary, prices, usedRates } = askAnalysis(asks, output, table)
  const dirty =
    (saved?.note || '') !== note ||
    (saved?.asks || '') !== asks ||
    (saved?.url || '') !== url ||
    (!!saved?.asks && saved.unit !== output)

  function store(record: ComparisonRecord | null) {
    try {
      if (record) localStorage.setItem(storageKey, JSON.stringify(record))
      else localStorage.removeItem(storageKey)
      setSaved(record)
      setNote(record?.note || '')
      setAsks(record?.asks || '')
      setUrl(record?.url || '')
      setRemove(false)
      setMessage(record ? 'Comparison saved on this device.' : 'Saved comparison removed.')
    } catch {
      setMessage('Local storage unavailable. Changes were not saved.')
    }
  }
  function copyText(text: string) {
    if (copy) return copy(text)
    void poe2.invoke('app:copy', text).then(
      () => setMessage('Copied.'),
      () => setMessage('Copy failed.')
    )
  }
  function visit() {
    if (!page) return
    if (open) return open(page)
    void poe2.invoke('trade:open', page).catch(() => setMessage('Could not open the trade page.'))
  }
  return (
    <div className="cmp-body cmp-stack" onChange={() => setMessage('')}>
      <div className="cmp-spread">
        <b>{league}</b>
        <button disabled={!page} className="btn btn-sm" type="button" onClick={visit}>
          {result && !badLink ? 'Open linked search ↗' : 'Trade site ↗'}
        </button>
      </div>
      <div className="cmp-tip">
        {check.source === 'paste' ? (
          gear
            ? 'Paste listed gear to compare rolls, or enter asking prices below.'
            : 'Enter asking prices below to compare player listings.'
        ) : (
          <>
            <b>Shift + Alt + click</b> the item in game to fill Market filters.
            {stream
              ? ' Use local pasted prices for a stream.'
              : ' Copy priced gear in game or enter asking prices below.'}
          </>
        )}
      </div>
      <div className="cmp-switch">
        <button type="button" aria-pressed={!filters} onClick={() => setFilters(false)}>
          Player asks
        </button>
        <button type="button" aria-pressed={filters} onClick={() => setFilters(true)}>
          Item filters
        </button>
      </div>
      {gear && (
        <ListingAppraisal
          check={check}
          history={history}
          league={league}
          snapshot={snapshot}
          plan={plan}
          editing={filters}
          edit={() => setFilters(!filters)}
          canTransfer={!asks.trim()}
          transfer={(text, unit) => {
            setAsks(text)
            setOutput(unit)
            setMessage('Matching prices added to the manual sample.')
          }}
        />
      )}
      <div hidden={!filters}>
        <FilterEditor check={check} league={league} copy={copyText} plan={plan} setPlan={setPlan} />
      </div>
      <div hidden={filters}>
        <div className="cmp-stack">
          <div className="cmp-manual">
            <b>Manual sample</b>
            <small>Enter observed asking prices. This sample is separate from roll matching.</small>
          </div>
          {original && (
            <button
              type="button"
              className="btn"
              disabled={withOriginal.length > 2000 || asks.split('\n').includes(original)}
              onClick={() => {
                setAsks(withOriginal)
                setMessage('')
              }}
            >
              + Use this item’s asking price · {original}
            </button>
          )}
          <label>
            Asking prices
            <textarea
              rows={3}
              className="field-textarea"
              spellCheck={false}
              value={asks}
              placeholder={'8 ex\n18 ex / 2\n0.5 div'}
              maxLength={2000}
              onChange={(e) => setAsks(e.target.value)}
            />
          </label>
          <div className="cmp-spread">
            <span>Currency for bare numbers &amp; totals</span>
            <select
              className="field-select"
              aria-label="Comparison currency"
              value={output}
              onChange={(e) => setOutput(e.target.value)}
            >
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <small>
            One price per line. Use decimal points without thousands separators. For a lot enter total /
            count, e.g. 18 ex / 2.
          </small>
          {errors.length > 0 && (
            <small role="alert">
              {errors[0]}
              {errors.length > 1 && ' +' + (errors.length - 1) + ' more'}
            </small>
          )}
          {summary && (
            <>
              <Evidence summary={summary} quantity={check.price?.stack || 1} />
              <small>
                Per item · {prices.slice(0, 10).map(number).join(' / ')}
                {prices.length > 10 && ' …'} {unitLabel(output)}
              </small>
            </>
          )}
          {unit && current?.fetched && Object.keys(table).length > 1 ? (
            <details className="cmp-drawer">
              <summary>
                poe.ninja rates <small>{date(current.fetched)}</small>
              </summary>
              <div>
                <small>
                  1 {unitLabel(currencyKey(unit))}
                  {Object.entries(table)
                    .filter(([k, v]) => currencyKey(k) !== currencyKey(unit) && Number.isFinite(v) && v > 0)
                    .map(([k, v]) => ' = ' + number(v) + ' ' + unitLabel(currencyKey(k)))
                    .join('')}
                </small>
              </div>
            </details>
          ) : (
            <small>Use one currency until current {league} rates are available.</small>
          )}
          <label>
            Official results link · optional
            <input
              className="field-input"
              value={url}
              maxLength={800}
              aria-invalid={badLink}
              placeholder="Paste a PoE 2 search link"
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          {badLink && <small role="alert">Use a {league} results page ending in a search ID.</small>}
          <label>
            My note
            <textarea
              rows={2}
              className="field-textarea"
              maxLength={1000}
              placeholder="Rolls, budget or next check"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {saved && (
            <small>
              Saved {date(saved.at)}
              {!saved.summary && saved.asks && ' · Check earlier amounts against current rates.'}
              {saved.summary &&
                ' · median ' + number(saved.summary.median) + ' ' + unitLabel(saved.summary.unit)}
            </small>
          )}
          <div className="cmp-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={badLink || !!errors.length || (!note.trim() && !result && !summary)}
              onClick={() =>
                store({
                  note: note.trim(),
                  asks: asks.trim(),
                  url: result?.url || '',
                  at: Date.now(),
                  unit: output,
                  ...(current?.fetched && Object.keys(usedRates).length
                    ? { basis: { at: current.fetched, league, rates: usedRates } }
                    : {}),
                  summary
                })
              }
            >
              Save comparison
            </button>
            {saved &&
              (remove ? (
                <>
                  <button type="button" className="btn btn-danger" onClick={() => store(null)}>
                    Confirm removal
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={() => setRemove(false)}>
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={() => setRemove(true)}>
                  Remove
                </button>
              ))}
          </div>
          <small role="status">
            {message ||
              (dirty ? 'Unsaved changes' : 'Saved notes and prices appear on future checks of these rolls.')}
          </small>
        </div>
      </div>
    </div>
  )
}

export function Comparables(props: ComparisonProps) {
  const [shown, setShown] = useState(!!props.expanded)
  const [started, setStarted] = useState(!!props.expanded)
  const key = useMemo(
    () => (started ? comparisonKey(props.check, props.league) : ''),
    [started, props.check, props.league]
  )
  return (
    <div className="cmp">
      <button
        className="cmp-launch"
        type="button"
        aria-expanded={shown}
        onClick={() => {
          setStarted(true)
          setShown(!shown)
        }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M3 3v18h18M8 17v-6m5 6V4m5 13V8" />
        </svg>
        <span>
          Compare player listings<small>{comparisonPlan(props.check).term}</small>
        </span>
        <b aria-hidden="true">{shown ? '−' : '+'}</b>
      </button>
      <div hidden={!shown}>{started && <ItemComparison key={key} {...props} storageKey={key} />}</div>
    </div>
  )
}
