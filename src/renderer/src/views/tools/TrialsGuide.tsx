import { useMemo, useState } from 'react'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import {
  buildTrialHudPinText,
  gradeTrialsForBuild,
  type TrialGrade,
  type TrialKind
} from '@shared/trials-guide'
import { deriveBuildTraits } from '../../../../main/poe2/waystone-check'
import { Sigil } from '@r/components/Sigil'

export interface TrialsGuideProps {
  sheet: Poe2BuildSheet | null
  pinText: (id: string, title: string, body: string) => void
  isPinned: (id: string) => boolean
}

type GradeFilter = 'all' | TrialGrade

const GRADE_LABEL: Record<TrialGrade, string> = {
  killer: 'RUN-KILLER',
  caution: 'CAUTION',
  safe: 'SAFE',
  boon: 'BOON / PRIORITY'
}

const GRADE_PILL: Record<TrialGrade, string> = {
  killer: 'pill-bad',
  caution: 'pill-warn',
  safe: 'pill-good',
  boon: 'pill-accent'
}

export function TrialsGuide({ sheet, pinText, isPinned }: TrialsGuideProps) {
  const [trial, setTrial] = useState<TrialKind>('sekhemas')
  const [filter, setFilter] = useState<GradeFilter>('all')
  const [query, setQuery] = useState('')

  const allEntries = useMemo(() => gradeTrialsForBuild(sheet), [sheet])
  const trialEntries = useMemo(() => allEntries.filter((e) => e.trial === trial), [allEntries, trial])

  const traitBadges = useMemo(() => {
    if (!sheet) return []
    const t = deriveBuildTraits(sheet)
    const tags: string[] = []
    if (t.hasChaosInoculation) tags.push('Chaos Inoculation')
    if (t.hasMindOverMatter) tags.push('Mind Over Matter')
    if (t.usesEnergyShield) tags.push('Energy Shield')
    if (t.usesEvasion) tags.push('Evasion')
    if (t.usesArmour) tags.push('Armour')
    if (t.usesMana) tags.push('Mana Sustain')
    if (t.damageTypes.elemental) tags.push('Elemental')
    if (t.damageTypes.physical) tags.push('Physical')
    return tags
  }, [sheet])

  const counts = useMemo(() => {
    const c: Record<GradeFilter, number> = { all: trialEntries.length, killer: 0, caution: 0, boon: 0, safe: 0 }
    for (const e of trialEntries) c[e.grade]++
    return c
  }, [trialEntries])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return trialEntries.filter((e) => {
      if (filter !== 'all' && e.grade !== filter) return false
      if (!q) return true
      return `${e.name} ${e.category} ${e.effect} ${e.buildNote}`.toLowerCase().includes(q)
    })
  }, [trialEntries, filter, query])

  const pinId = `trial-killers-${trial}`
  const pinned = isPinned(pinId)
  const handlePinKillers = (): void => {
    const { title, body } = buildTrialHudPinText(allEntries, trial, 6)
    pinText(pinId, title, body)
  }

  return (
    <div className="tl-container">
      <section className="tl-panel">
        <div className="tl-panel-head">
          <span className="tl-panel-title">Ascendancy Trials Survival Guide</span>
          <div className="tl-row">
            <button
              type="button"
              className={`btn btn-sm ${trial === 'sekhemas' ? 'btn-primary' : ''}`}
              onClick={() => setTrial('sekhemas')}
            >
              Trial of the Sekhemas
            </button>
            <button
              type="button"
              className={`btn btn-sm ${trial === 'chaos' ? 'btn-primary' : ''}`}
              onClick={() => setTrial('chaos')}
            >
              Trial of Chaos
            </button>
          </div>
        </div>

        <div className="tl-panel-body">
          <div className="tl-row-between">
            <div className="tl-row" style={{ gap: 6 }}>
              <span className="tl-muted">
                {sheet ? `Graded for ${sheet.title}:` : 'Follow a build for custom grading:'}
              </span>
              {traitBadges.map((b) => (
                <span key={b} className="pill pill-accent">
                  {b}
                </span>
              ))}
            </div>
            <button
              type="button"
              className={`btn btn-sm ${pinned ? 'btn-primary' : ''}`}
              onClick={handlePinKillers}
            >
              <Sigil name="pin" />
              {pinned ? 'Run-Killers Pinned' : 'Pin Top Run-Killers to HUD'}
            </button>
          </div>

          <div className="tl-row">
            <input
              type="search"
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
              aria-label="Search trial modifiers"
              placeholder="Search affliction, boon, relic, or Ultimatum modifier…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {(
              [
                ['killer', 'Run-Killers'],
                ['caution', 'Caution'],
                ['boon', 'Boons'],
                ['safe', 'Safe'],
                ['all', 'All']
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`tl-chip-toggle ${key === 'killer' ? 'exclude' : ''}`}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
              >
                {label} ({counts[key]})
              </button>
            ))}
          </div>
        </div>
      </section>

      {visible.length === 0 ? (
        <div className="tl-panel">
          <div className="tl-panel-body tl-muted">No matching trial entries for the current search/filter.</div>
        </div>
      ) : (
        <div className="tl-grid-2">
          {visible.map((entry) => (
            <article key={entry.id} className={`tl-trial-card grade-${entry.grade}`}>
              <div className="tl-row-between">
                <span className="tl-trial-name">{entry.name}</span>
                <div className="tl-row" style={{ gap: 5 }}>
                  <span className="pill">{entry.category}</span>
                  <span className={`pill ${GRADE_PILL[entry.grade]}`}>{GRADE_LABEL[entry.grade]}</span>
                </div>
              </div>
              <div className="tl-muted">{entry.effect}</div>
              <div className="tl-trial-note">{entry.buildNote}</div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
