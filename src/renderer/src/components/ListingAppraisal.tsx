import { useEffect, useState } from 'react'
import { appraiseListings, type ReviewedAsk } from '@shared/appraisal'
import type { ComparisonPlan, PricedExample } from '@shared/comparables'
import { marketLifetime, type EconomyResponse } from '@shared/economy'
import type { BubblePayload } from '@shared/poe2-types'
import { maxExamples, maxPaste, parseListingBlocks } from '@r/lib/listingPaste'

const format = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const unitLabel = (unit: string) => (unit === 'exalted' ? 'ex' : unit === 'divine' ? 'div' : unit)
const amount = (n: number, u: string) => format(n) + ' ' + unitLabel(u)
const stamp = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

// Invalidate visible prices exactly when a sample or its rates expire, with no polling.
export function useListingTime(timestamps: (number | undefined)[]) {
  const [, refresh] = useState(0)
  const now = Date.now()
  const next = Math.min(
    ...timestamps.flatMap((t) => (t && t <= now && t + marketLifetime > now ? [t + marketLifetime] : []))
  )
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => refresh((n) => n + 1), Math.max(0, next - Date.now() + 1))
    return () => clearTimeout(timer)
  }, [next])
  return now
}

function RollRow({
  row,
  unit,
  toggle,
  remove
}: {
  row: ReviewedAsk
  unit: string
  toggle: () => void
  remove?: () => void
}) {
  const quoted = row.amount > 0 && Number.isFinite(row.amount)
  return (
    <div className="cmp-review" data-match={!row.reason}>
      <div className="cmp-spread">
        <b>{row.name}</b>
        {quoted && <strong>{amount(row.amount, row.unit)}</strong>}
      </div>
      <div className="cmp-spread">
        <small>
          {row.pasted ? 'Pasted' : 'Copied'} · {stamp(row.at)}
        </small>
        {!!row.converted && unit !== row.unit && <small>≈ {amount(row.converted, unit)}</small>}
      </div>
      {row.rolls.length > 0 && (
        <div className="cmp-rolls">
          {row.rolls.map((roll, i) => (
            <span key={i} data-match={roll.matches} title={roll.text}>
              {roll.term} <b>{roll.value === undefined ? (roll.matches ? '✓' : '—') : format(roll.value)}</b>
              {roll.value !== undefined && roll.target !== undefined && roll.value !== roll.target && (
                <small> vs {format(roll.target)}</small>
              )}
            </span>
          ))}
        </div>
      )}
      <div className="cmp-spread">
        <span>{row.reason || 'Included'}</span>
        <div className="cmp-row">
          {(!row.reason || row.reason === 'Skipped') && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={toggle}>
              {row.reason ? 'Restore' : 'Skip'}
            </button>
          )}
          {remove && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={remove}>
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function ListingAppraisal({
  check,
  history,
  plan,
  league,
  snapshot,
  edit,
  transfer,
  canTransfer,
  editing
}: {
  check: BubblePayload
  history: BubblePayload[]
  plan: ComparisonPlan
  league: string
  snapshot?: EconomyResponse
  edit: () => void
  transfer: (text: string, unit: string) => void
  canTransfer: boolean
  editing: boolean
}) {
  const [pasted, setPasted] = useState<PricedExample[]>([])
  const [text, setText] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const [unit, setUnit] = useState('')
  const [omit, setOmit] = useState<string[]>([])
  const [includeOutliers, setIncludeOutliers] = useState(false)
  const now = useListingTime([
    check.at,
    snapshot?.fetched,
    ...history.map((r) => r.at),
    ...pasted.map((r) => r.at)
  ])
  const report = appraiseListings(check, history, {
    league,
    snapshot,
    unit,
    omit,
    includeOutliers,
    plan,
    pasted,
    now
  })
  const { summary, confidence, explanation, selected, matches, excluded } = report
  const all = [...matches, ...excluded]
  const units = [
    ...new Set([
      report.unit,
      'exalted',
      'divine',
      'chaos',
      'regal',
      ...all.filter((r) => r.amount > 0).map((r) => r.unit)
    ])
  ]
  const amounts = matches.map((r) => r.askText).join('\n')
  const unavailable = excluded.filter((r) => r.reason === 'Missing rate').length
  const groups = new Map<string, number>()
  for (const row of excluded) {
    if (row.reason) groups.set(row.reason, (groups.get(row.reason) ?? 0) + 1)
  }
  function addExamples() {
    const parsed = parseListingBlocks(text, league)
    if (parsed.errors.length) return setErrors(parsed.errors)
    if (pasted.length + parsed.listings.length > maxExamples)
      return setErrors(['Keep up to ' + maxExamples + ' pasted examples. Remove one to add another.'])
    setPasted([...parsed.listings, ...pasted])
    setText('')
    setErrors([])
  }
  return (
    <section className="cmp-stack cmp-appraisal" aria-label="Local appraisal">
      <div className="cmp-estimate" data-ready={!!summary} aria-live="polite">
        <div className="cmp-spread">
          <small>Matched asks · {league}</small>
          <span className="cmp-confidence">{confidence}</span>
        </div>
        {summary ? (
          <>
            <strong>
              {amount(summary.median, summary.unit)} <small>median ask</small>
            </strong>
            <div className="cmp-priceband" aria-hidden="true">
              {matches.map((r) => (
                <i
                  key={r.id}
                  style={{
                    left:
                      (summary.high === summary.low
                        ? 50
                        : (100 * (r.converted! - summary.low)) / (summary.high - summary.low)) + '%'
                  }}
                />
              ))}
            </div>
            <div className="cmp-spread">
              <span>{amount(summary.low, summary.unit)} low</span>
              <span>{amount(summary.high, summary.unit)} high</span>
            </div>
            <small>
              Middle 50% · {format(summary.q1)} – {amount(summary.q3, summary.unit)}
            </small>
          </>
        ) : (
          <strong>
            {matches.length
              ? matches.map((r) => amount(r.converted!, report.unit)).join(' · ')
              : 'No matching asks'}
            {matches.length > 0 && <small> observed</small>}
          </strong>
        )}
        {report.askDifference !== undefined && (
          <b>
            {Math.abs(report.askDifference) < 0.05
              ? 'This ask matches the median'
              : 'This ask is ' +
                format(Math.abs(report.askDifference)) +
                '% ' +
                (report.askDifference > 0 ? 'above' : 'below') +
                ' the median'}
          </b>
        )}
        <small>{explanation}</small>
        {!check.price?.league && (
          <small>This check has no league. Only pasted {league} examples can be compared.</small>
        )}
        {matches.length > 0 && <small>Local asks from the last hour. Sales are unconfirmed.</small>}
      </div>
      <div className="cmp-spread">
        <span>
          {matches.length} matched · {excluded.length} excluded
        </span>
        <select
          aria-label="Appraisal currency"
          className="field-select"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
        >
          <option value="">{unit ? 'Auto' : 'Auto · ' + unitLabel(report.unit)}</option>
          {units.map((u) => (
            <option key={u} value={u}>
              {unitLabel(u)}
            </option>
          ))}
        </select>
      </div>
      {unavailable > 0 && (
        <small className="cmp-warning">
          {unavailable} missing {league} conversion{unavailable === 1 ? '' : 's'}. Choose the original
          currency to review those asks.
        </small>
      )}
      <div className="cmp-rolls cmp-target">
        {selected.map((f, i) => (
          <span key={i} title={f.term + ' ' + (f.min || 'any') + ' – ' + (f.max || 'any')}>
            {f.text}
          </span>
        ))}
        <button className="btn btn-sm" type="button" onClick={edit}>
          {editing ? 'Done editing' : 'Adjust rolls'}
        </button>
      </div>
      {!editing && (
        <>
          {all.length > 0 && (
            <details className="cmp-drawer">
              <summary>
                Review prices &amp; rolls <small>{all.length}</small>
              </summary>
              <div className="cmp-stack">
                <small>
                  Listing rolls appear first, followed by yours. A missing or out-of-range selected roll
                  excludes the item.
                </small>
                {groups.size > 0 && (
                  <small>{[...groups].map(([why, n]) => n + ' ' + why.toLowerCase()).join(' · ')}</small>
                )}
                {report.outliers > 0 && (
                  <label className="cmp-option">
                    <input
                      type="checkbox"
                      className="poe-check"
                      checked={includeOutliers}
                      onChange={(e) => setIncludeOutliers(e.target.checked)}
                    />
                    Include prices below ⅓ or above 3× the median ({report.outliers})
                  </label>
                )}
                {all.map((row) => (
                  <RollRow
                    key={row.id}
                    row={row}
                    unit={report.unit}
                    toggle={() =>
                      setOmit(omit.includes(row.id) ? omit.filter((id) => id !== row.id) : [...omit, row.id])
                    }
                    remove={
                      pasted.some((s) => s.id === row.id)
                        ? () => setPasted(pasted.filter((s) => s.id !== row.id))
                        : undefined
                    }
                  />
                ))}
                {matches.length > 0 && (
                  <button
                    type="button"
                    className="btn"
                    disabled={!canTransfer || amounts.length > 2000}
                    onClick={() => transfer(amounts, report.unit)}
                  >
                    {canTransfer
                      ? 'Use matching prices in manual sample'
                      : 'Clear manual sample to import prices'}
                  </button>
                )}
                <small>
                  Matches require the same league, base, rarity and corruption. Repeated copies count once.
                  With five or more asks, prices outside ⅓–3× the median are flagged.
                </small>
              </div>
            </details>
          )}
          <details className="cmp-drawer">
            <summary>
              Paste listed gear <small>{pasted.length ? pasted.length + ' added' : '+ Add'}</small>
            </summary>
            <div className="cmp-stack">
              <label>
                English item descriptions · {league}
                <textarea
                  className="field-textarea"
                  spellCheck={false}
                  rows={5}
                  value={text}
                  placeholder={'Item Class: Boots\nRarity: Rare\n…\nNote: ~price 12 exalted'}
                  onChange={(e) => {
                    setText(e.target.value)
                    setErrors([])
                  }}
                />
              </label>
              <small>
                Paste complete items with a price note. If missing, add a final line like “Price: 12 ex”.
                Verify the league before adding. Pasted gear stays in this editor only.
              </small>
              {(errors.length > 0 || text.length > maxPaste) && (
                <small role="alert">
                  {text.length > maxPaste ? 'Paste fewer items at once.' : errors.join(' ')}
                </small>
              )}
              <div className="cmp-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!text.trim() || text.length > maxPaste}
                  onClick={addExamples}
                >
                  Add examples
                </button>
                {!!pasted.length && (
                  <button type="button" className="btn btn-ghost" onClick={() => setPasted([])}>
                    Clear pasted gear
                  </button>
                )}
              </div>
            </div>
          </details>
        </>
      )}
    </section>
  )
}
