import { useState } from 'react'
import type { CompanionState } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'
import { routeStep, nearestLandmark } from '@shared/route-card'
import { poe2 } from '@r/lib/bridge'
import { Trail, usePassiveTrail } from '@r/hud/Trail'
import { usePassiveMarker } from '@r/lib/use-passive-marker'
import { MarkerReview, NavigationCue, StatMilestone } from './PassiveGuidance'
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
export function RouteCard({ companion: c, entry, variant, interactive, compact = false, updatedAt }: Props) {
  const [focus, focusOn] = useState<number>()
  const pos = c.passivePosition
  const points = c.passiveNextSteps ?? []
  const next = points[0]
  const goal = nearestLandmark(c)
  const key = c.guideKey
  const source = entry?.key === key ? entry : undefined
  const trail = usePassiveTrail(source, variant, c.characterLevel ?? 1, updatedAt)
  const marker = usePassiveMarker(source, variant, interactive ? trail.route : undefined)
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
          <Trail trail={trail} compact focus={interactive ? focus : undefined} />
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
                  {interactive && i > 0 && !marker.review && (
                    <button className="rt-review" type="button" disabled={marker.disabled}
                      aria-label={'Review to #' + p.order} onClick={() => marker.request(p)}>
                      Review ›
                    </button>
                  )}
                </div>
              ))}
              {!compact && trail.hints && <NavigationCue hints={trail.hints} />}
              <StatMilestone points={trail.route?.upcoming ?? points} />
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
          <MarkerReview marker={marker} tree={trail.tree} />
          {next && !marker.review && (
            <button
              disabled={marker.disabled}
              className="rt-confirm"
              title="Record progress in Grimoire only"
              onClick={() => marker.request(next)}
            >
              Mark #{next.order} taken
            </button>
          )}
          {marker.undo && !marker.review && (
            <button disabled={marker.disabled} onClick={marker.undo}>
              Undo
            </button>
          )}
          {pos?.confirmed && !marker.review && (
            <button disabled={marker.disabled} onClick={marker.clear}>
              Use level
            </button>
          )}
          <button
            className="rt-tree"
            onClick={() => void poe2.invoke('openBuildSection', key, 'tree', variant)}
          >
            Open tree ›
          </button>
        </div>
      )}
    </div>
  )
}
