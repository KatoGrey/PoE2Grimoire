import type { ReactNode } from 'react'
import { canPlanCraft, inspectGear, largestChanges } from '@r/lib/inspection'
import { GEAR_SLOT_KEYS, GEAR_SLOT_LABELS, type GearSlotKey, type ItemVerdict } from '@shared/poe2-types'
import { verdictForSlot, type GearChange, type GearPriority } from '@shared/gear-comparison'
import { GoalMeters } from '@r/components/FieldCard'
import '../styles/gear-comparison.css'
import '../styles/inspection.css'

export interface GearComparisonProps {
  verdict: ItemVerdict
  slot?: GearSlotKey
  children?: ReactNode
  onSlotChange: (slot: GearSlotKey) => void
}

function signed(value: number) {
  return value > 0 ? '+' + value : value < 0 ? '−' + Math.abs(value) : '0'
}

function Change({ row, compare }: { row: GearChange; compare: boolean }) {
  const unit = row.unit ?? ''
  return (
    <tr>
      <th scope="row">{row.label}</th>
      {compare && <td>{row.before}{unit}</td>}
      <td>{row.after}{unit}</td>
      {compare && row.delta !== undefined && (
        <td className={row.delta > 0 ? 'gc-gain' : 'gc-loss'}>
          {signed(row.delta)}{unit}
        </td>
      )}
    </tr>
  )
}

function targetRoll({ label, min }: GearPriority) {
  if (min === undefined) return label
  if (/#|\{0\}/.test(label)) return label.replace(/#|\{0\}/g, String(min))
  if (label.match(/-?\d+(?:\.\d+)?/g)?.map(Number).includes(min)) return label
  return label + ' ≥ ' + min + (label.includes('%') ? '%' : '')
}

function Priority({ entry }: { entry: GearPriority }) {
  const label = entry.label.replace(/\+?#|\{0\}/g, '').replace(/^%?\s*(?:to |increased )?/i, '').trim()
  const direction = entry.met ? 'Matched' : 'Missing'
  const state = entry.wasMet === undefined || entry.met === entry.wasMet
    ? direction
    : entry.met ? 'Gained' : 'Lost'
  const numeric = entry.before !== undefined || entry.after !== undefined
  const unit = /%/.test(entry.label) ? '%' : ''
  const value = (v?: number) => v === undefined ? '—' : v + unit
  return (
    <li title={entry.label}>
      <span>
        {label || entry.label}
        {entry.min !== undefined && !entry.label.includes(String(entry.min)) && <b> ≥ {value(entry.min)}</b>}
        {!entry.required && <small> · Optional</small>}
      </span>
      {numeric && <span className="gc-roll">
        {entry.wasMet !== undefined && <>{value(entry.before)} → </>}
        {value(entry.after)}
      </span>}
      <strong className={entry.met ? 'gc-gain' : entry.wasMet ? 'gc-loss' : 'gc-neutral'}>{state}</strong>
    </li>
  )
}

function Highlights({ rows }: { rows: GearChange[] }) {
  const gains = largestChanges(rows, 1)
  const losses = largestChanges(rows, -1)
  if (!gains.length && !losses.length) return null
  return (
    <div className="gc-changes" aria-label="Largest stat changes">
      {[gains, losses].map((group, i) => group.length > 0 && (
        <div key={i} className={i ? 'gc-loss' : 'gc-gain'}>
          <b>{i ? 'Loss' : 'Gain'}</b>
          {group.map(row => (
            <span key={row.label}>{row.label} <strong>{signed(row.delta)}{row.unit}</strong></span>
          ))}
        </div>
      ))}
    </div>
  )
}

type Selected = ReturnType<typeof verdictForSlot>
type Overview = ReturnType<typeof inspectGear>

function Overview({ current, view }: { current: Selected; view: Overview }) {
  const { comparison: data, item, score } = current
  const { risk, lost, saved, compared, scored, basis } = view
  const otherWarnings = current.warnings.filter(w => w !== risk)
  const unmet = lost[0] ?? data?.priorities.find(p => p.required && !p.met)
  return (
    <div className="gc-overview" data-tone={view.tone}>
      <div className="gc-line">
        <strong className="gc-badge">{view.badge.toUpperCase()}</strong>
        {scored && <span className="gc-score">
          {view.badge !== 'Build fit' && 'Build fit '}
          {compared && <>{data?.equippedScore} → </>}{Math.round(score)}/100
        </span>}
        {current.slot && <span>{GEAR_SLOT_LABELS[current.slot]}</span>}
      </div>
      {view.action && <div className="gc-advice">
        <strong>{view.action}</strong>
        {saved && <span> · My Gear · {data?.equippedName}</span>}
      </div>}
      <div className="gc-basis">{view.confidence}{basis && ' · ' + basis}</div>
      {saved && data && !item.unidentified && <Highlights rows={data.rows} />}
      {unmet && !item.unidentified && (
        <div className={'gc-concern' + (lost.length ? ' gc-loss' : '')}>
          {lost.length ? 'Would lose' : 'Missing'} · {targetRoll(unmet)}
          {lost.length > 1 && <> + {lost.length - 1} more</>}
        </div>
      )}
      {risk && <div className="gc-concern">
        <b>Risk</b> · {risk}
        {otherWarnings.length > 0 && <span> + {otherWarnings.length} more below</span>}
      </div>}
    </div>
  )
}

function Why({ current, view }: { current: Selected; view: Overview }) {
  const { comparison: data, item } = current
  const otherWarnings = current.warnings.filter(w => w !== view.risk)
  const priorities = item.unidentified ? [] : data?.priorities ?? []
  const optional = priorities.filter(p => !p.required)
  const craft = canPlanCraft(item) && current.craftingHint
  return (
    <details className="inspect-drawer gc-why">
      <summary>Why this verdict{otherWarnings.length > 0 && <span>{otherWarnings.length} more risks</span>}</summary>
      <div className="gc-explanation">
        {otherWarnings.map((warning, i) => <div key={i} className="gc-concern">{warning}</div>)}
        {item.unidentified ? 'Identify the item to check its rolls against the guide.'
          : view.compared ? 'The comparison uses the item saved in My Gear at check time. Fit measures guide coverage. Check character totals in game before swapping.'
          : view.scored ? 'Fit measures the guide target alone. A swap needs a scored item in the same slot.'
          : data?.example ? 'The guide shows an example without ranked priorities. Matching mod types alone cannot predict a better item.'
          : 'This check has no scored guide target. Compare the individual rolls against your gear.'}
        {!item.unidentified && current.reasons.map((line, i) => <div key={i}>{line}</div>)}
        {!!priorities.length && (
          <div className="gc-priorities">
            <b>Build priorities</b>
            <ul>{priorities.map((p, i) => <Priority key={i} entry={p} />)}</ul>
            {data?.basis === 'priorities' && (
              <div className="gc-note">
                {optional.length > 0 && optional.length < priorities.length
                  ? 'Fit gives 70 points to required stats, 25 to optional stats and 5 to the base.'
                  : 'Fit gives 90 points to priority stats and 10 to the base.'}
                {' '}Higher-ranked stats weigh more.
              </div>
            )}
          </div>
        )}
        {data?.basis === 'unique' && current.targetName && <div>Guide unique · {current.targetName}</div>}
        {craft && <div className="gc-craft"><b>Crafting</b> · {craft.split(';')[0]}. Rolls are random.</div>}
      </div>
    </details>
  )
}

function Stats({ current, compare }: { current: Selected; compare: boolean }) {
  const rows = current.comparison?.rows ?? []
  if (current.item.unidentified || !current.slot || !current.comparison) return null
  const dps = current.deltas?.dpsDeltaPct
  return (
    <details className="inspect-drawer">
      <summary>
        {compare ? 'Full comparison' : 'Item stats'}
        <span>{compare ? 'My Gear → Item' : 'No saved item'}</span>
      </summary>
      {rows.length ? (
        <>
          <table aria-label="Item stats, including implicit and rune bonuses">
            <thead>
              <tr>
                <th scope="col">{compare ? 'Stat changes' : 'Item stats'}</th>
                {compare && <th scope="col">Gear</th>}
                <th scope="col">Item</th>
                {compare && <th scope="col">Change</th>}
              </tr>
            </thead>
            <tbody>{rows.map(row => <Change key={row.label} compare={compare} row={row} />)}</tbody>
          </table>
          {compare && dps !== undefined && dps !== 0 && (
            <div className="gc-note">Weapon DPS {signed(dps)}% · attacks only, before skills and crit.</div>
          )}
        </>
      ) : (
        <div className="gc-note">{compare ? 'No comparable stat changes found.' : 'No measured rolls available.'}</div>
      )}
    </details>
  )
}

export function GearComparison({ verdict, slot, onSlotChange, children }: GearComparisonProps) {
  const initial = verdictForSlot(verdict)
  const current = verdictForSlot(verdict, slot)
  const view = inspectGear(current)
  const options = GEAR_SLOT_KEYS.filter(key => key === verdict.slot || initial.alternatives?.some(v => v.slot === key))
  return (
    <section className="gc-panel gc-inspect" aria-label="Compare with My Gear">
      {options.length > 1 && (
        <div className="gc-slots" role="group" aria-label="Compare slot">
          {options.map(key => (
            <button
              type="button"
              key={key}
              aria-pressed={key === current.slot}
              title={verdictForSlot(verdict, key).comparison?.equippedName || 'No saved item'}
              onClick={() => onSlotChange(key)}
            >
              {GEAR_SLOT_LABELS[key]}
            </button>
          ))}
        </div>
      )}
      <Overview current={current} view={view} />
      <GoalMeters goals={current.comparison?.goals}/>
      {children}
      <Stats key={current.slot} current={current} compare={view.saved} />
      <Why current={current} view={view} />
    </section>
  )
}
