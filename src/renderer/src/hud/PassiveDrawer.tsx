import { useEffect, useState } from 'react'
import { Art } from '@r/components/Art'
import { MarkerReview, NavigationCue, StatMilestone } from '@r/components/PassiveGuidance'
import { poe2 } from '@r/lib/bridge'
import { usePassiveMarker } from '@r/lib/use-passive-marker'
import type { CompanionState } from '@shared/poe2-types'
import { routeStep } from '@shared/route-card'
import type { LibraryEntry } from '@shared/types'
import { Trail, usePassiveTrail } from './Trail'
import '../styles/passive-drawer.css'

interface Props {
  companion: CompanionState
  entry?: LibraryEntry
  variant: number
  updatedAt?: number
}

export function PassiveDrawer({ companion: c, entry, variant, updatedAt }: Props) {
  const [large, enlarge] = useState(false)
  const [map, showMap] = useState(true)
  const [focus, setFocus] = useState<number>()
  const source = entry?.key === c.guideKey ? entry : undefined
  const trail = usePassiveTrail(source, variant, c.characterLevel ?? 1, updatedAt)
  const marker = usePassiveMarker(source, variant, trail.route)
  const pos = c.passivePosition
  const points = c.passiveNextSteps ?? []
  const next = points[0]
  useEffect(() => setFocus(undefined), [next?.order, variant, c.guideKey])
  const goals = [['Notable', c.nextNotable], ['Keystone', c.nextKeystone]] as const
  return (
    <div className="pg-pane" data-large={large}>
      <div className="pg-bar">
        <strong>Navigate</strong>
        <button className="btn btn-sm" aria-expanded={large} onClick={() => { enlarge(!large); showMap(true) }}>
          {large ? 'Compact' : 'Enlarge'}
        </button>
        {trail.route?.points.length ? (
          <button className="btn btn-sm" aria-expanded={map} onClick={() => showMap(!map)}>
            {map ? 'Hide map' : 'Show map'}
          </button>
        ) : null}
        <button className="btn btn-sm" onClick={() => void poe2.invoke('openBuildSection', c.guideKey!, 'tree', variant)}>
          Open Tree
        </button>
      </div>
      {(pos || next) && (
        <>
          <div className="pg-position">
            {pos && <Art icon={pos.icon} name={pos.name} size={26} />}
            <span>{pos ? (pos.confirmed ? 'My marker' : 'Level estimate') + ' · #' + pos.order + '/' + pos.total : 'Start of route'}
              {pos && <b>{pos.name}</b>}
            </span>
            {pos?.confirmed && !marker.review && (
              <button className="btn btn-sm" disabled={marker.disabled} onClick={marker.clear}>Use level</button>
            )}
          </div>
          {map && <Trail trail={trail} compact={!large} focus={focus} />}
          <div className="pg-next">
            {!!c.passiveRefunds?.length && <div className="pg-warning">Refund first · {c.passiveRefunds.join(' · ')}</div>}
            {next ? (
              <>
                <div className="pg-sequence" aria-label="Upcoming route">
                  {pos?.confirmed ? 'You' : pos ? 'Estimate' : 'Start'}
                  {points.slice(0, 3).map(p => <span key={p.order}> → #{p.order}</span>)}
                </div>
                <div className="pg-target">
                  <Art icon={next.icon} name={next.name} size={large ? 43 : 33} />
                  <div><b>Next · {routeStep(next)}</b>
                    {!next.attributeChoice && next.stats.length > 0 && <div>{next.stats.slice(0, 2).join(' · ')}</div>}
                  </div>
                </div>
                {trail.hints && <NavigationCue hints={trail.hints} />}
              </>
            ) : <b>End of planned route</b>}
            <MarkerReview marker={marker} tree={trail.tree} />
            {!marker.review && (
              <div className="pg-actions">
                {next && <button className="btn btn-sm btn-primary" disabled={marker.disabled}
                  title="Record progress in Grimoire only" onClick={() => marker.request(next)}>
                  Mark #{next.order} taken
                </button>}
                {marker.undo && <button className="btn btn-sm" disabled={marker.disabled} onClick={marker.undo}>Undo</button>}
              </div>
            )}
            {next && <StatMilestone points={trail.route?.upcoming ?? points} />}
          </div>
          {goals.some(([, goal]) => goal) && (
            <div className="comp-milestones">
              {goals.map(([kind, goal]) => goal && (
                <div className={'comp-milestone ' + kind.toLowerCase()} key={kind}>
                  <div className="comp-milestone-top">
                    <span className="comp-milestone-kind">Next {kind}</span>
                    <span className="comp-milestone-dist">{goal.stepsAway} {goal.stepsAway === 1 ? 'step' : 'steps'}</span>
                  </div>
                  <div className="comp-milestone-name" title={goal.name}>{goal.name}</div>
                  {goal.stats[0] && <div className="comp-milestone-stat" title={goal.stats[0]}>{goal.stats[0]}</div>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {!pos && !next && <div className="comp-empty compact">No passive route. Choose a build with a tree.</div>}
      {points.length > 1 && !marker.review && (
        <div className="comp-body" key={next.order}>
          <div className="comp-passive-list" onPointerLeave={() => setFocus(undefined)}>
            {points.slice(1).map(p => (
              <div className={'comp-passive-row kind-' + p.kind} key={p.order}
                onPointerEnter={() => setFocus(p.id)}>
                <button className="btn btn-sm" disabled={marker.disabled} aria-label={'Review to #' + p.order}
                  title="Review progress through this step" onClick={() => marker.request(p)}>
                  <Art icon={p.icon} name={p.name} size={24} />
                  <span className="comp-passive-order">#{p.order}</span>
                </button>
                <div className="comp-passive-main">
                  <div className="comp-passive-head">
                    <span className="comp-passive-name">{routeStep(p)}</span>
                    {p.kind !== 'small' && <span className={'comp-node-tag ' + p.kind}>{p.kind}</span>}
                  </div>
                  {!p.attributeChoice && <div className="comp-passive-stats">{p.stats.slice(0, 2).join(' · ')}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
