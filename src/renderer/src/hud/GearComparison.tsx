import { useState } from 'react'
import { GEAR_SLOT_KEYS, GEAR_SLOT_LABELS, type GearSlotKey, type ItemVerdict } from '@shared/poe2-types'
import { verdictForSlot, type GearChange, type GearPriority } from '@shared/gear-comparison'
import '../styles/gear-comparison.css'

export interface GearComparisonProps {
  verdict: ItemVerdict
  slot?: GearSlotKey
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
      {row.delta !== undefined && (
        <td className={row.delta > 0 ? 'gc-gain' : 'gc-loss'}>
          {signed(row.delta)}{unit}
        </td>
      )}
    </tr>
  )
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

function ComparisonBody({ verdict }: { verdict: ReturnType<typeof verdictForSlot> }) {
  const [expanded, setExpanded] = useState(false)
  const data = verdict.comparison
  if (!data) return null
  const { equippedName, equippedScore, rows, priorities, basis } = data
  const required = priorities.filter(p => p.required)
  const matched = required.filter(p => p.met).length
  const optional = priorities.filter(p => !p.required)
  const lost = required.filter(p => p.wasMet && !p.met)
  const unmet = lost[0] ?? required.find(p => !p.met)
  const visible = expanded ? rows : rows.slice(0, 5)
  const dps = verdict.deltas?.dpsDeltaPct
  const compare = !!equippedName

  return (
    <>
      <div className="gc-equipped">
        <span className="gc-caption">My Gear</span>
        <strong title={equippedName}>{equippedName || 'No saved item'}</strong>
        {equippedScore !== undefined && (
          <span className="gc-fit" title="Build fit · saved gear → copied item">
            Fit {equippedScore} → {verdict.score}
          </span>
        )}
      </div>
      {!!priorities.length && !verdict.item.unidentified && (
        <details className="gc-priorities">
          <summary>
            <span>Build priorities</span>
            <span className={matched === required.length ? 'gc-gain' : 'gc-neutral'}>
              {!!required.length && <>{matched}/{required.length} required</>}
              {!!optional.length && <>{required.length ? ' · ' : ''}{optional.filter(p => p.met).length}/{optional.length} optional</>}
            </span>
          </summary>
          <ul>
            {priorities.map((p, i) => <Priority key={i} entry={p} />)}
          </ul>
          {basis === 'priorities' && (
            <div className="gc-note">
              {required.length && optional.length
                ? 'Fit gives 70 points to required stats, 25 to optional stats and 5 to the base.'
                : 'Fit gives 90 points to priority stats and 10 to the base.'}
              {' '}Higher-ranked stats weigh more.
            </div>
          )}
        </details>
      )}
      {unmet && !verdict.item.unidentified && (
        <div className={'gc-note gc-missing' + (lost.length ? ' gc-loss' : '')}>
          {lost.length ? 'Would lose' : 'Missing'} · {unmet.label.replace(/#|\{0\}/g, String(unmet.min ?? '#'))}
          {lost.length > 1 && <> + {lost.length - 1} more</>}
        </div>
      )}
      {data.example && (
        <div className="gc-note">
          Matches {data.example.matched}/{data.example.total} mod types on the example item. The guide gives no stat priorities.
        </div>
      )}
      {basis === 'unique' && !verdict.isTargetUnique && verdict.targetName && (
        <div className="gc-note">Build target · {verdict.targetName}</div>
      )}
      {rows.length ? (
        <>
          <table aria-label="Item stats, including implicit and rune bonuses">
            <thead>
              <tr>
                <th scope="col">{compare ? 'Stat changes' : 'Item stats'}</th>
                {compare && <th scope="col">Gear</th>}
                <th scope="col">Copy</th>
                {compare && <th scope="col">Change</th>}
              </tr>
            </thead>
            <tbody>{visible.map(row => <Change key={row.label} compare={compare} row={row} />)}</tbody>
          </table>
          {rows.length > 5 && (
            <button className="gc-more" aria-expanded={expanded} type="button" onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Show fewer stats' : 'Show ' + (rows.length - 5) + ' more'}
            </button>
          )}
          {dps !== undefined && dps !== 0 && (
            <div className="gc-note">Weapon DPS {signed(dps)}% · attacks only, before skills and crit.</div>
          )}
        </>
      ) : !verdict.item.unidentified && (
        <div className="gc-note">{compare ? 'No comparable stat changes found.' : 'Save a piece in this slot to compare rolls.'}</div>
      )}
    </>
  )
}

export function GearComparison({ verdict, slot, onSlotChange }: GearComparisonProps) {
  const initial = verdictForSlot(verdict)
  const current = verdictForSlot(verdict, slot)
  if (!current.comparison || !current.slot) return null
  const options = GEAR_SLOT_KEYS.filter(key => key === verdict.slot || initial.alternatives?.some(v => v.slot === key))
  return (
    <section className="gc-panel" aria-label="Compare with My Gear">
      {options.length > 1 && (
        <div className="gc-slots" role="group" aria-label="Compare slot">
          {options.map(key => {
            const option = verdictForSlot(verdict, key)
            return (
              <button
                type="button"
                key={key}
                aria-pressed={key === current.slot}
                title={option.comparison?.equippedName || 'No saved item'}
                onClick={() => onSlotChange(key)}
              >
                {GEAR_SLOT_LABELS[key]}
              </button>
            )
          })}
        </div>
      )}
      <ComparisonBody key={current.slot} verdict={current} />
    </section>
  )
}
