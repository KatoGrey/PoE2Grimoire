import { useEffect, useRef, useState, useMemo } from 'react'
import { poe2 } from '@r/lib/bridge'
import type { PassiveTreeViewModel } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'
import { passiveRoute } from '@shared/passive-route'
import { drawMap, fit } from '../views/build/PassiveMap'

export function Trail({
  entry,
  variant,
  level,
  focus,
  compact = false,
  updatedAt
}: {
  entry: LibraryEntry
  variant: number
  level: number
  focus?: number
  compact?: boolean
  updatedAt?: number
}) {
  const [tree, setTree] = useState<PassiveTreeViewModel>()
  const [expanded, setExpanded] = useState(true)
  const canvas = useRef<HTMLCanvasElement>(null)
  const marker = entry.passiveMarkers?.[variant]
  useEffect(() => {
    let active = true
    setTree(undefined)
    void poe2
      .invoke('build:tree', entry.key, variant)
      .then((t) => {
        if (t && active) setTree(t)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [entry.key, entry.capturedAt, level, variant, updatedAt])
  const route = useMemo(
    () => tree && passiveRoute(tree, level, entry.passiveBonus, marker),
    [tree, level, entry.passiveBonus, marker]
  )
  useEffect(() => {
    const el = canvas.current
    if (!tree || !el || !route || !expanded) return
    const { current, next, byId } = route
    const point = focus !== undefined ? byId.get(focus) : (next ?? current)
    if (!point) return
    const bounds = fit(
      current && Math.hypot(current.x - point.x, current.y - point.y) < 1200 ? [point, current] : [point],
      el.clientWidth,
      el.clientHeight,
      150
    )
    bounds.z = Math.min(0.34, bounds.z)
    const nodes = tree.nodes.filter(
      (n) =>
        Math.abs(n.x - bounds.x) < el.clientWidth / bounds.z &&
        Math.abs(n.y - bounds.y) < el.clientHeight / bounds.z
    )
    let raf = 0,
      active = true
    const paint = () => {
      if (!active || raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        drawMap(el, null, bounds, tree, route, nodes, focus, new Set(), paint)
      })
    }
    paint()
    const size = new ResizeObserver(paint)
    size.observe(el)
    return () => {
      active = false
      size.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [route, focus, tree, expanded])
  if (!route?.points.length) return null
  return (
    <section className={compact ? 'trail trail-compact' : 'trail'}>
      {expanded && <canvas aria-label="Nearby passives on your guide" ref={canvas} />}
      {!compact && (
        <div>
          <button
            type="button"
            aria-expanded={expanded}
            className="btn btn-sm"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Hide map' : 'Show map'}
          </button>
          {route.next && (
            <button
              className="btn btn-primary btn-sm"
              type="button"
              onClick={() =>
                void poe2.invoke('library:marker', entry.key, variant, route.next!.id, false, route.next!.visit)
              }
            >
              ✓ Mark #{route.next.order} taken
            </button>
          )}
        </div>
      )}
    </section>
  )
}
