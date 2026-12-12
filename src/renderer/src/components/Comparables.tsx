import { useEffect, useMemo, useState } from 'react'
import { poe2 } from '@r/lib/bridge'
import type { BubblePayload } from '@shared/poe2-types'
import { officialSearch, tradePage } from '@shared/trade'
import {
  askAnalysis,
  nearbyAsks,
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
  unit?: string
  rates?: Record<string, number>
  copy?: (text: string) => void
  open?: (url: string) => void
}

const number = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const unitLabel = (unit: string) => (unit === 'exalted' ? 'ex' : unit === 'divine' ? 'div' : unit)
const date = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function load(key: string, league: string) {
  try {
    return readComparison(localStorage.getItem(key), league)
  } catch {
    return null
  }
}

export function RecentOffers({ check, history }: { check: BubblePayload; history: BubblePayload[] }) {
  const offers = nearbyAsks(check, history)
  if (!offers.length) return null
  return (
    <div className="cmp-snapshot">
      <small>Similar items · copied asks this session</small>
      {offers.slice(0, 2).map((o) => (
        <b key={o.id}>
          {o.name} · {number(o.amount)} {unitLabel(o.unit)}
        </b>
      ))}
      {offers.length > 2 && <small>{offers.length - 2} more in Trade</small>}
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
        My comparison · {league} · {date(saved.at)}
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

function FilterEditor({ check, league, copy }: ItemProps & { copy: (text: string) => void }) {
  const [tolerance, setTolerance] = useState(10)
  const [plan, setPlan] = useState(() => comparisonPlan(check))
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
        Item or base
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
            Choose comparable stats. Click a roll to copy its search term. A blank limit leaves that side open.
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
                {f.selected && (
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
  unit,
  rates = {},
  copy,
  open,
  storageKey
}: ComparisonProps & { storageKey: string }) {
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
  const table = { ...rates }
  if (unit) table[currencyKey(unit)] = 1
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
  const recent = nearbyAsks(check, history)
  const original = copiedAsk(check.price?.asking)
  const withOriginal = [asks.trim(), original].filter(Boolean).join('\n')
  const { errors, summary, prices } = askAnalysis(asks, output, table)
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
        In game, <b>Shift + Alt + click</b> your item to fill the Market filters.
      </div>
      <div className="cmp-switch">
        <button type="button" aria-pressed={!filters} onClick={() => setFilters(false)}>
          Player asks
        </button>
        <button type="button" aria-pressed={filters} onClick={() => setFilters(true)}>
          Item filters
        </button>
      </div>
      <div hidden={!filters}>
        <FilterEditor check={check} league={league} copy={copyText} />
      </div>
      <div hidden={filters}>
        <div className="cmp-stack">
          {recent.length > 0 && (
            <div className="cmp-stack">
              <small>
                Similar copied asks · same base, rarity and corruption. For rare items, the suggested filters
                allow about 10% variation. Verify other stats before pricing.
              </small>
              {recent.map((o) => {
                const label = o.amount + ' ' + o.unit
                return (
                  <button
                    type="button"
                    className="btn"
                    key={o.id}
                    disabled={asks.length + label.length + 1 > 2000 || asks.split('\n').includes(label)}
                    onClick={() => setAsks([asks.trim(), label].filter(Boolean).join('\n'))}
                  >
                    + {o.name} · {label}
                  </button>
                )
              })}
            </div>
          )}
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
              + Add copied ask · {original}
            </button>
          )}
          <label>
            Comparable listings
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
            <span>Unit for bare prices and totals</span>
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
            One ask per line or comma. Use a decimal point. For a stack enter total / count, e.g. 18 ex / 2.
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
          {unit && Object.keys(rates).length > 0 && (
            <small>
              poe.ninja rates · 1 {unitLabel(currencyKey(unit))}
              {Object.entries(table)
                .filter(([k, v]) => currencyKey(k) !== currencyKey(unit) && Number.isFinite(v) && v > 0)
                .map(([k, v]) => ' = ' + number(v) + ' ' + unitLabel(currencyKey(k)))
                .join('')}
            </small>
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
