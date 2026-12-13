import { useMemo, useState } from 'react'
import { compareDrops, type DropSelection } from '@shared/drop-comparison'
import { GEAR_SLOT_LABELS, type BubblePayload } from '@shared/poe2-types'
import { Art } from './Art'
import '../styles/drop-comparison.css'

type Comparison = ReturnType<typeof compareDrops>
type Drop = Comparison['drops'][number]
const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' })

function origin(drop: Drop) {
  const source = drop.source === 'paste' ? 'Pasted' : drop.source === 'ee2-ctrl-d' ? 'EE2' : 'Copied'
  const time = new Date(drop.at)
  return [source, Number.isFinite(time.valueOf()) && clock.format(time), drop.league].filter(Boolean).join(' · ')
}

function Picker({ side, drop, options, choose }: {
  side: 'A' | 'B'
  drop: Drop
  options: Drop[]
  choose: (id: string) => void
}) {
  const { item } = drop
  const name = item.name || item.baseType
  const base = [
    name !== item.baseType && item.baseType, item.ilvl && 'iLvl ' + item.ilvl,
    item.corrupted && 'Corrupted', item.mirrored && 'Mirrored'
  ].filter(Boolean).join(' · ')
  return (
    <label className="dc-picker">
      <span className="dc-symbol">
        <Art icon={drop.icon} name={name} gear size={32} />
        <strong>{side}</strong>
      </span>
      <span className="dc-item">
        <b data-rarity={item.rarity}>{name}</b>
        {base && <span>{base}</span>}
        <small>{origin(drop)}</small>
      </span>
      <select aria-label={'Drop ' + side} value={drop.id} onChange={e => choose(e.target.value)}>
        {options.map(option => (
          <option key={option.id} value={option.id}>
            {[option.item.name, option.item.name !== option.item.baseType && option.item.baseType,
              origin(option)].filter(Boolean).join(' · ')}
          </option>
        ))}
      </select>
    </label>
  )
}

function value(n: number | undefined, unit = '', signed = false) {
  if (n === undefined) return '—'
  const sign = n < 0 ? '−' : signed && n > 0 ? '+' : ''
  return sign + Math.abs(n) + unit
}

function Readings({ rows, onlyA, onlyB }: Comparison) {
  const changedLines = onlyA.length + onlyB.length
  const hasChanges = rows.some(row => row.delta)
  return (
    <>
      {rows.length > 0 && (
        <table className="selectable" aria-label="Item rolls from A to B, including implicits and runes">
          <thead>
            <tr>
              <th scope="col">Item rolls</th>
              <th scope="col">A</th>
              <th scope="col">B</th>
              <th scope="col">B − A</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{value(row.before, row.unit)}</td>
                <td>{value(row.after, row.unit)}</td>
                <td data-change={row.delta ? row.delta > 0 ? 'gain' : 'loss' : undefined}>
                  {value(row.delta, row.unit, true)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.some(row => row.delta === undefined) && <small>— means no reading. Changes need both values.</small>}
      {rows.some(row => row.label === 'Weapon DPS') && <small>Weapon DPS is for attacks before skills and crit.</small>}
      {!hasChanges && !changedLines && <small>No changes among shared rolls or modifier lines.</small>}
      {changedLines > 0 && (
        <details className="dc-lines" open={!hasChanges}>
          <summary>Different modifiers <small>A · {onlyA.length} &nbsp; B · {onlyB.length}</small></summary>
          <div className="selectable">
            {[onlyA, onlyB].map((lines, i) => (
              <div key={i}>
                <b>{i ? 'Only on B' : 'Only on A'}</b>
                {!lines.length && <small>No distinct lines</small>}
                {lines.map(({ text, source }, index) => (
                  <p key={index}><span>{source}</span> {text}</p>
                ))}
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  )
}

export function DropComparison({ checks }: { checks: BubblePayload[] }) {
  const [selection, setSelection] = useState<DropSelection>()
  const view = useMemo(() => compareDrops(checks, selection), [checks, selection])
  const { drops, alternatives, a, b, slot, slots, stale } = view
  // Keep open comparisons tied to check IDs while new copies arrive or prices refresh.
  const choosePair = (id?: string) => {
    const next = compareDrops(checks, { a: id })
    setSelection({ a: next.a?.id, b: next.b?.id })
  }
  return (
    <details
      className="dc-panel"
      onToggle={e => {
        if (e.target !== e.currentTarget) return
        setSelection(e.currentTarget.open ? { a: a?.id, b: b?.id } : undefined)
      }}
    >
      <summary>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="M2 7h18l-4-4M22 17H4l4 4M12 9l2 3-2 3-2-3z" />
        </svg>
        <strong>Compare drops</strong>
        <small>{stale ? 'Choose again' : slot ? GEAR_SLOT_LABELS[slot] : b ? 'Choose slot' : 'Same slot'}</small>
      </summary>
      <div className="dc-body">
        {stale ? (
          <div className="dc-tools" role="status">
            <small>A selected check has left the journal.</small>
            <button type="button" className="btn btn-sm" onClick={() => choosePair()}>Reset selection</button>
          </div>
        ) : !a ? (
          <small>Copy or paste two different identified items for the same slot.</small>
        ) : (
          <>
            <div className="dc-pair">
              <Picker side="A" drop={a} options={drops} choose={choosePair} />
              {b && (
                <Picker side="B" drop={b} options={alternatives} choose={id => setSelection({ a: a.id, b: id })} />
              )}
            </div>
            {!b ? (
              <small>Copy or paste a different identified item that fits the same slot as A.</small>
            ) : (
              <>
                <div className="dc-tools">
                  {slots.length === 1 ? <b>{GEAR_SLOT_LABELS[slots[0]]}</b> : (
                    <div role="group" aria-label="Choose the shared slot">
                      {slots.map(key => (
                        <button key={key} type="button" className="btn btn-sm" aria-pressed={slot === key}
                          onClick={() => setSelection({ a: a.id, b: b.id, slot: key })}>
                          {GEAR_SLOT_LABELS[key]}
                        </button>
                      ))}
                    </div>
                  )}
                  <button type="button" className="btn btn-sm" onClick={() => setSelection({ a: b.id, b: a.id, slot })}>
                    Swap A / B
                  </button>
                </div>
                {slot ? <Readings key={a.id + ':' + b.id} {...view} /> : <small>Choose a shared slot to compare rolls.</small>}
              </>
            )}
          </>
        )}
      </div>
    </details>
  )
}
