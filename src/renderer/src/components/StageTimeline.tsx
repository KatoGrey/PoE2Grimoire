import { useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { parseStepLevelRange } from '@shared/progression'
import { stageTransition, type StageChange, type StageSlot, type TimelinePlan } from '@shared/stage-timeline'
import { acquisitionHint } from '@r/lib/skill-plan'
import { Art } from './Art'
import { Sigil } from './Sigil'
import '../styles/stage-timeline.css'

export interface TimelineHandle {
  previewNext: () => void
}

interface Props {
  ref?: Ref<TimelineHandle>
  plan: TimelinePlan
  open: (section: 'skills' | 'plan') => void
}

function setName(slot: StageSlot) {
  return { 1: 'Set I', 2: 'Set II', both: 'Both sets' }[slot.weaponSet]
}

function slotLabel(slot: StageSlot) {
  if (!slot.socket) return setName(slot) + (slot.copy ? ' · Copy ' + slot.copy : '')
  const copy = slot.copy ? ' (' + slot.copy + ')' : ''
  const set = slot.weaponSet === 'both' ? '' : ' · ' + setName(slot)
  return slot.skill + copy + set + ' #' + slot.socket
}

function changeDetail(change: StageChange) {
  if (change.kind === 'move') return slotLabel(change.from) + ' → ' + slotLabel(change.to)
  const slot = change.kind === 'add' ? change.to : change.from
  if (slot.socket) return slotLabel(slot)
  const type = { active: 'Active skill', spirit: 'Spirit skill', meta: 'Meta skill', support: 'Support' }
  return type[change.gem.kind] + (slot.weaponSet === 'both' && !slot.copy ? '' : ' · ' + slotLabel(slot))
}

function GemChange({ change }: { change: StageChange }) {
  const { gem, kind } = change
  const hint = kind === 'add' && (gem.uncutTier || gem.requiredLevel) ? acquisitionHint(gem) : undefined
  return (
    <li data-change={kind} data-support={gem.kind === 'support'}>
      <Art icon={gem.icon} name={gem.name} size={32} />
      <div>
        <b>{{ add: 'Add', move: 'Move', remove: 'Remove' }[kind]}</b>{' '}
        <strong>{gem.name}</strong>
        <span>{changeDetail(change)}</span>
        {hint && <small>{hint}</small>}
      </div>
    </li>
  )
}

export function StageTimeline({ ref, plan, open }: Props) {
  const { steps, current, manual, next } = plan
  const [preview, select] = useState<number>()
  const [expanded, expand] = useState(false)
  const { index, before, stage, missing, changes, ranks } = useMemo(() => stageTransition(plan, preview), [plan, preview])
  const panelId = useId()
  const rail = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const show = (position?: number) => {
    select(position)
    expand(true)
  }
  useImperativeHandle(ref, () => ({
    previewNext() {
      show()
      toggle.current?.focus({ preventScroll: true })
      toggle.current?.scrollIntoView({ block: 'center' })
    }
  }))

  // Keep a long guide centred on the preview without scrolling Home on load or resize.
  useLayoutEffect(() => {
    const track = rail.current
    const marker = track?.children[index] as HTMLElement | undefined
    if (!track || !marker) return
    const centre = () => {
      track.scrollLeft = marker.offsetLeft - (track.clientWidth - marker.offsetWidth) / 2
    }
    centre()
    const observer = new ResizeObserver(centre)
    observer.observe(track)
    return () => observer.disconnect()
  }, [index])

  const spirit = before && before.totalSpirit !== stage.totalSpirit
    ? before.totalSpirit + ' → ' + stage.totalSpirit + ' Spirit'
    : stage.totalSpirit ? stage.totalSpirit + ' Spirit' : undefined
  const count = changes.length + ranks.length
  const summary = count ? count + (count === 1 ? ' change' : ' changes') : 'Review'
  return (
    <section className="stage-timeline" aria-label="Build timeline" onKeyDown={event => {
      if (event.key === 'Escape' && expanded) {
        event.stopPropagation()
        expand(false)
        toggle.current?.focus()
      }
    }}>
      <div className="st-head" onKeyDown={event => {
        const position = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: steps.length - 1 }[event.key]
        if (position === undefined) return
        event.preventDefault()
        if (!steps[position]) return
        show(position)
        const marker = rail.current?.children[position] as HTMLButtonElement | undefined
        marker?.focus({ preventScroll: true })
      }}>
        <div className="st-title">
          <Sigil name="journey" />
          <div>
            <h2>Build timeline</h2>
            <span>{manual && 'Manual · '}{next ? 'Stage ' + (current + 1) + ' of ' + steps.length : 'Final stage'}</span>
          </div>
        </div>
        <div className="st-path">
          <button type="button" aria-label="Preview previous stage" disabled={!index}
            onClick={() => show(index - 1)}>‹</button>
          <div className="st-track" role="group" aria-label="Preview a stage" ref={rail}>
            {steps.map((s, i) => {
              const level = s.minLevel ?? parseStepLevelRange(s.name).minLevel
              const label = level ? 'Lv ' + level : 'Stage ' + (i + 1)
              const status = i === current ? 'Current · ' : i === current + 1 ? 'Up next · ' : ''
              const note = level ? ' · Act levels may be approximate' : ''
              return (
                <button type="button" key={i} title={status + label + ' · ' + s.name + note}
                  aria-pressed={i === index} aria-current={i === current ? 'step' : undefined}
                  tabIndex={i === index ? 0 : -1} aria-controls={panelId} onClick={() => show(i)}>
                  <span>{status}{label}</span>
                  <strong>{s.name}</strong>
                </button>
              )
            })}
          </div>
          <button type="button" aria-label="Preview next stage" disabled={index === steps.length - 1}
            onClick={() => show(index + 1)}>›</button>
        </div>
        <button className="st-toggle" type="button" ref={toggle} aria-expanded={expanded} aria-controls={panelId}
          onClick={() => expand(!expanded)}>
          <span className="st-icons">
            {[...changes, ...ranks].slice(0, 3).map(({ gem }, i) => <Art key={i} icon={gem.icon} name={gem.name} size={24} />)}
          </span>
          {expanded ? 'Hide changes' : summary} <span aria-hidden="true">{expanded ? '▴' : '▾'}</span>
        </button>
      </div>
      <div id={panelId} hidden={!expanded}>
        <div className="st-boundary" aria-live="polite">
          <span>Preview · {before ? before.name + ' → ' : 'Starting setup · '}<strong>{stage.name}</strong></span>
          {!missing && spirit && <b>{spirit} reserved</b>}
        </div>
        {missing ? <p>No skill data for {stage.groups.length ? before?.name : stage.name}.</p> : changes.length ? (
          <ul className="st-changes" key={index} tabIndex={0} aria-label="Skill and socket changes">
            {changes.map((change, i) => <GemChange key={i} change={change} />)}
          </ul>
        ) : !ranks.length && <p>{before ? 'No changes to skills or links.' : 'No enabled skills in this stage.'}</p>}
        {ranks.length > 0 && (
          <details key={'ranks-' + index} className="st-ranks" open={ranks.length <= 3}>
            <summary>Gem levels &amp; quality · {ranks.length}</summary>
            <ul tabIndex={0} aria-label="Gem level and quality changes">
              {ranks.map(({ gem, slot, level, quality }, i) => (
                <li key={i}>
                  <Art icon={gem.icon} name={gem.name} size={22} />
                  <div>
                    <strong>{gem.name}</strong>
                    {(slot.socket || slot.copy || slot.weaponSet !== 'both') && ' · ' + slotLabel(slot)}
                    <span>{[
                      level && 'Lv ' + level.from + ' → ' + level.to,
                      quality && 'Quality ' + quality.from + '% → ' + quality.to + '%'
                    ].filter(Boolean).join(' · ')}</span>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        )}
        <footer>
          <span>Active stage · {steps[current].name}</span>
          <button type="button" onClick={() => open('skills')}>Open skills ›</button>
          <button type="button" onClick={() => open('plan')}>Shopping list ›</button>
        </footer>
      </div>
    </section>
  )
}
