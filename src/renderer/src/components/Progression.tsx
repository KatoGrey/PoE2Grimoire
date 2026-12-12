import {manualSkillStep} from '@shared/skill-selection'
import { useState, useEffect, useRef } from 'react'
import type { AppState, LibraryEntry } from '@shared/types'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import { selectSkillStepForLevel, nextMilestone, progressionChanges, stageAtLevel } from '@shared/progression'
import { poe2 } from '@r/lib/bridge'
import '../styles/progression.css'

export function Progression({
  state,
  entry,
  sheet,
  focusRequest
}: {
  focusRequest?: {kind: "level" | "stage"}
  state: AppState
  entry: LibraryEntry
  sheet: Poe2BuildSheet
}) {
  const { level } = state.character
  const [draft, setDraft] = useState(String(level))
  const [expanded, setExpanded] = useState(false)
  useEffect(() => setDraft(String(level)), [level])
  const section = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!focusRequest) return
    if (focusRequest.kind === 'stage') setExpanded(true)
    section.current?.scrollIntoView({block:'nearest'})
    if (focusRequest.kind === 'level') section.current?.querySelector('input')?.select()
  }, [focusRequest])
  const steps = sheet.skillSteps
  const auto = selectSkillStepForLevel(steps, level)
  const chosen = manualSkillStep(entry,sheet.variantIndex)
  const manual = chosen !== undefined && !!steps[chosen]
  const current = steps[manual ? chosen : auto]
  const next = nextMilestone(steps, level)
  const target = manual && chosen !== auto ? steps[auto] : next
  const diff = current && target ? progressionChanges(current, target) : []
  const recent = state.settings.journey.enabled && state.journey?.level
  const v = sheet.variants
  const proposed =
    v[
      stageAtLevel(
        v,
        level,
        v.findIndex((item) => item.index === sheet.variantIndex)
      )
    ]
  const applyStep = (i: number | null) => void poe2.invoke('library:skillStep', entry.key, i,sheet.variantIndex)
  const applyLevel = (n: number) => {
    if (!Number.isFinite(n) || n <= 0) {
      setDraft(String(level))
      return
    }
    const value = Math.max(1, Math.min(100, Math.round(n)))
    setDraft(String(value))
    if (level !== value) void poe2.invoke('character:patch', { level: value })
  }
  return (
    <section ref={section} className="guide-level">
      <div className="gl-controls">
        <div className="gl-level">
          <button
            aria-label="Previous character level"
            disabled={level === 1}
            onClick={() => applyLevel(level - 1)}
          >
            −
          </button>
          <label>
            Lv
            <input
              aria-label="Guide character level"
              value={draft}
              inputMode="numeric"
              onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 3))}
              onBlur={() => applyLevel(Number(draft))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />
          </label>
          <button
            aria-label="Next character level"
            disabled={level === 100}
            onClick={() => applyLevel(level + 1)}
          >
            +
          </button>
        </div>
        {steps.length > 0 && (
          <>
            <button
              className="gl-auto"
              title={manual?'Manual stage. Click to follow your character level.':'Your guide follows your saved level.'}
              aria-pressed={!manual}
              onClick={() => applyStep(null)}
            >
              {manual ? 'Manual · Match my level' : '✓ By level'}
            </button>
            <select
              aria-label="Guide step"
              value={manual ? chosen : auto}
              onChange={(e) => applyStep(Number(e.target.value))}
            >
              {steps.map((s, i) => (
                <option key={i} value={i}>
                  {s.name}
                  {s.minLevel ? ' · Lv ' + s.minLevel + '+' : ''}
                </option>
              ))}
            </select>
          </>
        )}
        {recent && recent !== level && (
          <button
            className="gl-auto"
            title="Confirm a level announcement from the game log"
            onClick={() => applyLevel(recent)}
          >
            Use logged Lv {recent}
          </button>
        )}
        {proposed && proposed.index !== sheet.variantIndex && (
          <button onClick={() => setExpanded(true)} title="View the recommended profile for your level">
            Suggested · {proposed.name}
          </button>
        )}
        <button className="gl-next" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {target
            ? (manual && chosen !== auto ? 'Recommended · ' : 'Next · ') +
              target.name +
              (target.minLevel ? ' at Lv ' + target.minLevel : '')
            : 'Progression'}{' '}
          {expanded ? '▴' : '▾'}
        </button>
      </div>
      {expanded && (
        <div className="gl-details">
          <div className="gl-path">
            {steps.map((s, i) => (
              <button key={i} aria-pressed={current === s} onClick={() => applyStep(i)}>
                {s.minLevel ? 'Lv ' + s.minLevel + ' · ' : ''}
                {s.name}
              </button>
            ))}
          </div>
          <div>
            {manual
              ? 'Manual step selected. Match my level resumes automatic changes.'
              : 'Skills follow your saved character level. Act names use approximate levels when a guide omits them.'}
          </div>
          {proposed && proposed.index !== sheet.variantIndex && (
            <button
              onClick={async () => {
                await poe2.invoke('library:variant', entry.key, proposed.index)
                if (state.following?.key === entry.key)
                  await poe2.invoke('library:follow', entry.key, proposed.index)
              }}
            >
              Switch to {proposed.name} for this level
            </button>
          )}
          {target && (
            <div className="gl-changes">
              <strong>{target.name}</strong>
              {diff.length ? diff.map((d, i) => <span key={i}>{d}</span>) : <span>No new skill links</span>}
            </div>
          )}
          <div>
            {[sheet.gearStage && 'Gear · ' + sheet.gearStage, sheet.treeStage && 'Tree · ' + sheet.treeStage]
              .filter(Boolean)
              .join('  /  ')}
          </div>
          <div className="gl-path">
            <span>Estimated passives · {Math.max(0, level - 1 + (entry.passiveBonus ?? 0))}</span>
            <button
              title="One fewer point"
              onClick={() =>
                void poe2.invoke(
                  'library:points',
                  entry.key,
                  Math.max(1 - level, (entry.passiveBonus ?? 0) - 1)
                )
              }
            >
              −
            </button>
            <button
              title="Add a quest point"
              onClick={() => void poe2.invoke('library:points', entry.key, (entry.passiveBonus ?? 0) + 1)}
            >
              +
            </button>
            <button onClick={() => void poe2.invoke('library:points', entry.key, 0)}>Reset</button>
          </div>
          <div>Adjust for quest points and refunds. The passive preview and P companion use this estimate.</div>
        </div>
      )}
    </section>
  )
}
