import type { GoalCheck, VisibleStat } from '@shared/field-read'
import type { InlayHint } from '@shared/poe2-types'
import { Art } from './Art'
import '../styles/field-card.css'

function signed(value: number) {
  return (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value)
}
function compact(label: string) {
  const short = label.replace(/^Level of all /i, '').replace(/^Maximum (life|mana)$/i, '$1')
    .replace(/ resistance$/i, ' res.').replace(/^Total /, '')
  return short[0].toUpperCase() + short.slice(1)
}

export function GoalMeters({ goals, estimate = false }: { goals?: GoalCheck[]; estimate?: boolean }) {
  if (!goals?.length) return null
  return <div className="field-goals" aria-label="Personal goals">
    <div className="field-caption">Personal goals<span>{estimate ? 'Screen estimate' : 'At check time'}</span></div>
    {goals.map(({ label, min, value, unit = '', met }) => {
      const progress = value === undefined ? 0 : Math.max(0, Math.min(100, value / min * 100))
      return <div className="field-goal" key={label} data-state={value === undefined ? 'unknown' : met ? 'met' : 'short'}>
        <div>
          <b>{compact(label)}</b>
          <span>{value === undefined ? '—' : value + unit} / {min}{unit}</span>
          <strong>{value === undefined ? (estimate ? 'Not read' : 'No value') :
            met ? (estimate ? 'On target' : '✓ Met') : Math.round((min - value) * 100) / 100 + unit + ' short'}</strong>
        </div>
        <div className="field-meter" aria-hidden><i style={{ width: progress + '%' }}/></div>
      </div>
    })}
  </div>
}

function Stat({ row }: { row: VisibleStat }) {
  const additive = !/DPS|Attacks \/ sec|Weapon crit|^(Armour|Evasion|Energy shield|Block)$/.test(row.label)
  return <div className="field-row">
    <strong>{additive ? signed(row.value) : row.value}{row.unit}</strong>
    <span>{compact(row.label)}</span>
    {row.delta !== undefined && <b data-up={row.delta > 0}>{signed(row.delta)}{row.unit}</b>}
  </div>
}

export function FieldCard({ hint }: { hint: InlayHint }) {
  const field = hint.field
  if (!field) return null
  const { status, rows, guide, goals, compared } = field
  const cap = 8
  const showDeltas = !!compared && rows.slice(0, cap).some(row => row.delta !== undefined)
  return <article className="field-card" aria-label="Equipment preview">
    <div className="field-title">
      <Art icon={hint.icon} name={hint.name} size={42} gear/>
      <div><small>{hint.caption}</small><strong>{hint.name}</strong></div>
    </div>
    {status === 'values' ? <>
      <GoalMeters goals={goals} estimate/>
      {rows.length > 0 && <>
        <div className="field-caption">{goals.length ? 'Visible stats' : 'Screen estimate'}
          {showDeltas ? <span>vs {compared}</span> : <span>{rows.length > cap ? cap + ' of ' + rows.length : rows.length} stats</span>}
        </div>
        <div className="field-grid">{rows.slice(0, cap).map((row, i) => <Stat key={i} row={row}/>)}</div>
      </>}
      {guide.length > 0 && <div className="field-guide"><b>{field.basis === 'example' ? 'Also on example' : 'Guide match'}</b> {guide.join(' · ')}</div>}
      {hint.detail && <div className="field-note">{hint.detail}</div>}
    </> : <p>{status === 'hidden' ? 'Unidentified · modifiers are hidden.' : field.cached
      ? 'Saved name only. Press Shift+F8 over the tooltip to read stats.'
      : 'Item name recognized. No stat values were readable.'}</p>}
    {status !== 'hidden' && <div className="field-footer">
      {field.incomplete && status === 'values' && <span>Partial read · </span>}
      {field.cloud ? 'Check values on the stream' : field.canCopy === false
        ? 'Paste item text in Trade → Recent' : <><kbd>Ctrl+C</kbd> for full item text</>}
      {field.alternate && <span> · Also tracked in {field.alternate}</span>}
    </div>}
  </article>
}
