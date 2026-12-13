import { useEffect, useRef, useState } from 'react'
import { Sigil } from '@r/components/Sigil'
import { poe2 } from '@r/lib/bridge'
import {
  GOALS_PER_SLOT, HUNT_LABELS, MAX_GOAL, supportsHuntMetric,
  type HuntMetric, type HuntPatch, type HuntTarget
} from '@shared/hunt'
import { GEAR_SLOT_KEYS, GEAR_SLOT_LABELS, type GearSlotKey } from '@shared/poe2-types'
import type { Settings } from '@shared/types'
import './PersonalGoals.css'

interface GoalProps {
  settings: Settings
  guideKey: string
  plannerId?: string
  variant: number
  following: boolean
  pinnedSlot?: GearSlotKey
  defaultSlot: GearSlotKey
}

const percent = new Set<HuntMetric>(['attack', 'cast', 'movement', 'spell', 'fire', 'cold', 'lightning', 'chaos', 'block'])

const statGroups: Record<string, HuntMetric[]> = {
  'Weapon damage': ['dps', 'pdps', 'edps', 'chaosDps'],
  Resources: ['life', 'mana', 'spirit'],
  'Speed and damage': ['movement', 'attack', 'cast', 'spell'],
  Resistances: ['fire', 'cold', 'lightning', 'chaos'],
  Defences: ['armour', 'evasion', 'energyShield', 'block'],
  Attributes: ['strength', 'dexterity', 'intelligence'],
  'Skill levels': [
    'skills', 'spellSkills', 'meleeSkills', 'projectileSkills', 'minionSkills',
    'lightningSpellSkills', 'fireSpellSkills', 'coldSpellSkills', 'chaosSpellSkills', 'physicalSpellSkills'
  ]
}

export function PersonalGoals({ settings, guideKey, plannerId, variant, following, pinnedSlot, defaultSlot }: GoalProps) {
  const saved = (settings.hunt ?? []).filter(goal =>
    goal.key === guideKey && goal.plannerId === plannerId && goal.variant === variant
  )
  const [slot, setSlot] = useState(pinnedSlot ?? saved[0]?.slot ?? defaultSlot)
  // Incidental hover must never redirect a draft to another slot.
  useEffect(() => {
    if (pinnedSlot) setSlot(pinnedSlot)
  }, [pinnedSlot])

  const counts = new Map<GearSlotKey, number>()
  for (const goal of saved) counts.set(goal.slot, (counts.get(goal.slot) ?? 0) + 1)
  const scope = counts.size === 1 ? GEAR_SLOT_LABELS[saved[0].slot] : `${counts.size} slots`

  return (
    <details className="hunt-panel">
      <summary>
        <Sigil name="build" />
        <span className="font-display">Personal goals</span>
        <span className="hunt-summary num">
          {saved.length ? `${scope} · ${saved.length} goal${saved.length === 1 ? '' : 's'}` : 'Set minimums'}
        </span>
      </summary>
      <div className="hunt-content">
        <div className="hunt-context">
          <label>
            Slot
            <select className="field-select" value={slot} onChange={e => setSlot(e.target.value as GearSlotKey)}>
              {GEAR_SLOT_KEYS.map(id => (
                <option key={id} value={id}>
                  {GEAR_SLOT_LABELS[id]}{counts.has(id) ? ` (${counts.get(id)})` : ''}
                </option>
              ))}
            </select>
          </label>
          <span className="num">{counts.get(slot) ?? 0} / {GOALS_PER_SLOT} goals</span>
        </div>
        <SlotGoals
          key={slot}
          target={{ key: guideKey, plannerId, variant, slot }}
          goals={saved.filter(goal => goal.slot === slot).map(({ metric, min }) => ({ metric, min }))}
        />
        <p>
          {following ? 'Saved on this PC for this variant.' : 'Choose Follow Build to check drops against this variant.'}
          {' '}Guide scores stay the same.
        </p>
      </div>
    </details>
  )
}

type Minimum = HuntPatch['goals'][number]
interface SlotProps {
  target: HuntTarget
  goals: Minimum[]
}

function SlotGoals({ target, goals }: SlotProps) {
  const [editing, setEditing] = useState<HuntMetric>()
  const [selected, setSelected] = useState<HuntMetric>()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reset, setReset] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const groups = Object.entries(statGroups).map(([group, ids]) => ({
    group, stats: ids.filter(id => supportsHuntMetric(target.slot, id))
  })).filter(({ stats }) => stats.length)
  const taken = (id: HuntMetric) => goals.some(goal => goal.metric === id && id !== editing)
  const preferred = target.slot === 'Boots' ? 'movement' : target.slot === 'Gloves' ? 'attack' : undefined
  const available = groups.flatMap(({ stats }) => stats).find(id => !taken(id))
  const metric = selected ?? (preferred && !taken(preferred) ? preferred : available ?? 'life')
  const min = Number(value)
  const invalid = !Number.isInteger(min) || min < 1 || min > MAX_GOAL

  function draft(goal?: Minimum) {
    setReset(false)
    setFailed(false)
    setEditing(goal?.metric)
    setSelected(goal?.metric)
    setValue(goal ? String(goal.min) : '')
    if (goal) requestAnimationFrame(() => input.current?.select())
  }

  async function save(next: Minimum[]) {
    if (busy) return
    setBusy(true)
    setFailed(false)
    try {
      await poe2.invoke('hunt:set', { ...target, goals: next })
      draft()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hunt-editor" aria-busy={busy}>
      {(editing || goals.length < GOALS_PER_SLOT) && (
        <form onSubmit={event => {
          event.preventDefault()
          if (invalid || taken(metric)) return
          const next = { metric, min }
          void save(editing ? goals.map(goal => goal.metric === editing ? next : goal) : [...goals, next])
        }}>
          <label>
            Stat
            <select className="field-select" value={metric} disabled={busy}
              onChange={e => { setSelected(e.target.value as HuntMetric); setValue('') }}>
              {groups.map(({ group, stats }) => (
                <optgroup key={group} label={group}>
                  {stats.map(id => <option key={id} value={id} disabled={taken(id)}>{HUNT_LABELS[id]}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            At least{percent.has(metric) ? ' (%)' : ''}
            <input ref={input} className="field-input num" inputMode="numeric" type="number"
              required min={1} max={MAX_GOAL} step={1} value={value} disabled={busy}
              onChange={e => setValue(e.target.value)} />
          </label>
          <button className="btn btn-primary" type="submit" disabled={busy || invalid}>
            {editing ? 'Save goal' : 'Add goal'}
          </button>
          {editing && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => draft()}>Cancel</button>}
          {value && invalid && <span role="alert">Enter a whole number from 1 to 99,999.</span>}
        </form>
      )}
      {goals.length > 0 && (
        <div className="hunt-saved" aria-live="polite">
          {goals.map(goal => (
            <div className="hunt-row" key={goal.metric} data-editing={editing === goal.metric}>
              <span>{HUNT_LABELS[goal.metric]}</span>
              <strong className="num">≥ {goal.min}{percent.has(goal.metric) ? '%' : ''}</strong>
              <button type="button" className="btn btn-ghost" disabled={busy}
                aria-label={`Edit ${HUNT_LABELS[goal.metric]}`} onClick={() => draft(goal)}>Edit</button>
              <button type="button" className="btn btn-ghost" disabled={busy}
                aria-label={`Remove ${HUNT_LABELS[goal.metric]}`} title="Remove goal"
                onClick={() => void save(goals.filter(g => g.metric !== goal.metric))}>×</button>
            </div>
          ))}
          {goals.length > 1 && (
            <div className="hunt-reset">
              {reset && <button type="button" className="btn btn-ghost" onClick={() => setReset(false)}>Cancel</button>}
              <button type="button" className={`btn ${reset ? 'btn-danger' : 'btn-ghost'}`} disabled={busy}
                onClick={() => reset ? void save([]) : setReset(true)}>
                {reset ? `Clear ${GEAR_SLOT_LABELS[target.slot]} goals` : 'Reset slot'}
              </button>
            </div>
          )}
        </div>
      )}
      {failed && <span role="alert">Couldn’t save these goals. Try again.</span>}
    </div>
  )
}
