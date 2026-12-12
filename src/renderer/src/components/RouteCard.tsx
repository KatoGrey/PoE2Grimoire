import { useState } from 'react'
import type { CompanionState } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'
import { routeStep, nearestLandmark } from '@shared/route-card'
import { poe2 } from '@r/lib/bridge'
import { Trail } from '@r/hud/Trail'
import { Art } from './Art'
import '../styles/route-card.css'

interface Props {
  companion: CompanionState
  entry?: LibraryEntry
  variant: number
  interactive: boolean
  compact?: boolean
  updatedAt?: number
}
type Place = { id: number; visit?: number }
type Change = { key: string; variant: number; at: Place; back: Place | null }
export function RouteCard({ companion: c, entry, variant, interactive, compact = false, updatedAt }: Props) {
  const [change, remember] = useState<Change>()
  const [pending, wait] = useState(false)
  const [feedback, say] = useState('')
  const [focus, focusOn] = useState<number>()
  const pos = c.passivePosition
  const points = c.passiveNextSteps ?? []
  const next = points[0]
  const goal = nearestLandmark(c)
  const key = c.guideKey
  const undo =
    change &&
    key === change.key &&
    variant === change.variant &&
    pos?.confirmed &&
    pos.id === change.at.id &&
    pos.visit === change.at.visit
      ? change
      : undefined
  const save = async (where: Place | null, back = false) => {
    if (!key || pending) return
    wait(true)
    say('')
    try {
      await poe2.invoke('library:marker', key, variant, where?.id ?? null, false, where?.visit)
      remember(
        where && !back
          ? { key, variant, at: where, back: pos?.confirmed ? { id: pos.id, visit: pos.visit } : null }
          : undefined
      )
    } catch {
      say('Could not update your marker. Try again.')
    } finally {
      wait(false)
    }
  }
  const path = pos || next
  return (
    <div className="rt-route" data-compact={compact}>
      {!path && (
        <div className="rt-empty">No passive route. Follow a build with a tree to see the next point.</div>
      )}
      {path && (
        <>
          <div className="rt-now">
            <span>
              {pos ? (pos.confirmed ? 'My marker' : 'Level estimate') + ' · #' + pos.order : 'Start of route'}
            </span>
            {pos && <b title={pos.name}>{pos.name}</b>}
          </div>
          {entry && entry.key === key && (
            <Trail
              entry={entry}
              variant={variant}
              updatedAt={updatedAt}
              level={c.characterLevel ?? 1}
              compact
              focus={interactive ? focus : undefined}
            />
          )}
          {!!c.passiveRefunds?.length && (
            <div className="rt-refund">Refund first · {c.passiveRefunds.join(' · ')}</div>
          )}
          {next ? (
            <div className="rt-steps" onMouseLeave={() => focusOn(undefined)}>
              {points.slice(0, compact ? 1 : 3).map((p, i) => (
                <div className="rt-step" key={p.order} onMouseEnter={() => interactive && focusOn(p.id)}>
                  <Art icon={p.icon} name={p.name} size={i ? 22 : 33} />
                  <div>
                    <span>{i ? '#' + p.order : 'Next · #' + p.order}</span> <b>{routeStep(p)}</b>
                    {i === 0 && !p.attributeChoice && p.stats.length > 0 && p.stats[0] !== p.name && (
                      <small>{p.stats.slice(0, compact ? 1 : 2).join(' · ')}</small>
                    )}
                  </div>
                </div>
              ))}
              {goal && goal.stepsAway > (compact ? 1 : 3) && (
                <div className="rt-goal">
                  <span>+{goal.stepsAway} steps</span> {goal.name}
                </div>
              )}
            </div>
          ) : (
            <div className="rt-empty">End of planned route</div>
          )}
        </>
      )}
      {interactive && key && (
        <div className="rt-controls">
          {next && (
            <button
              disabled={pending}
              className="rt-confirm"
              title="Record progress in Grimoire only"
              onClick={() => void save(next)}
            >
              Mark #{next.order} taken
            </button>
          )}
          {undo && (
            <button disabled={pending} onClick={() => void save(undo.back, true)}>
              Undo
            </button>
          )}
          {pos?.confirmed && (
            <button disabled={pending} onClick={() => void save(null)}>
              Use level
            </button>
          )}
          <button
            className="rt-tree"
            onClick={() => void poe2.invoke('openBuildSection', key, 'tree', variant)}
          >
            Open tree ›
          </button>
          {feedback && <span role="alert">{feedback}</span>}
        </div>
      )}
    </div>
  )
}
