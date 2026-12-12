import { useEffect, useMemo, useRef } from 'react'
import { statMilestone, type navigationHints } from '@shared/passive-navigation'
import { routeStep, upcomingRefunds, type RouteStep } from '@shared/route-card'
import type { PassiveTreeViewModel } from '@shared/poe2-types'
import type { usePassiveMarker } from '@r/lib/use-passive-marker'
import '../styles/passive-guidance.css'

type Marker = ReturnType<typeof usePassiveMarker>

export function MarkerReview({ marker, tree }: { marker: Marker; tree?: PassiveTreeViewModel }) {
  const { review } = marker
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (review) panel.current?.scrollIntoView({ block: 'nearest' })
  }, [review?.point])
  if (!review) return marker.feedback ? <div className="pg-warning" role="alert">{marker.feedback}</div> : null
  const { point, distance, affected } = review
  const forward = distance > 0
  const refunds = forward && tree ? upcomingRefunds(tree, review.route, affected.at(-1)!.stepIndex) : []
  return (
    <section className="pg-review" aria-label="Review passive progress" ref={panel}>
      <b>{forward ? 'Mark ' : 'Move back '}{Math.abs(distance)} allocations {forward ? 'through' : 'to'} #{point.order}?</b>
      <div>{routeStep(point)} · Grimoire only</div>
      {!!refunds.length && <div className="pg-warning">Refunds on the way · {refunds.join(' · ')}</div>}
      <div className="pg-affected">
        {affected.map(p => <div key={p.order}>{forward ? 'Mark' : 'Unmark'} #{p.order} · {routeStep(p)}</div>)}
      </div>
      <div className="pg-actions">
        <button type="button" disabled={marker.disabled} onClick={marker.cancel}>Cancel</button>
        <button type="button" disabled={marker.disabled} onClick={marker.confirm}>
          {forward ? 'Confirm through' : 'Return to'} #{point.order}
        </button>
      </div>
    </section>
  )
}

export function StatMilestone({ points }: { points: RouteStep[] }) {
  const goal = useMemo(() => statMilestone(points), [points])
  if (!goal) return null
  return (
    <div className="pg-stat" title="Direct bonus on this node. Travel attributes and conditional effects are excluded.">
      <span>Stat · #{goal.order}</span> {goal.stat}
      {goal.weaponSet && (goal.weaponSet === 1 ? ' · Set I' : ' · Set II')}
      {' · '}{goal.away === 1 ? 'next' : goal.away + ' steps'}
    </div>
  )
}

export function NavigationCue({ hints }: { hints: ReturnType<typeof navigationHints> }) {
  const { from, direction, nearby } = hints
  if (!direction && !nearby.length) return null
  return (
    <div className="pg-cue">
      {direction && from && <div>Go <b>{direction}</b> from #{from.order} {routeStep(from)}</div>}
      {!!nearby.length && (
        <div className="pg-other">Off route · {nearby.map(n => n.name || n.stats[0] || '#' + n.id).join(' · ')}</div>
      )}
    </div>
  )
}
