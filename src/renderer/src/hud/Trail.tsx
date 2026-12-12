import { useEffect, useMemo, useRef, useState } from 'react'
import { poe2 } from '@r/lib/bridge'
import type { PassiveTreeViewModel } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'
import { passiveRoute } from '@shared/passive-route'
import { navigationHints } from '@shared/passive-navigation'
import { drawMap, navigationCamera } from '../views/build/PassiveMap'

export function usePassiveTrail(entry: LibraryEntry | undefined, variant: number, level: number, updatedAt?: number) {
  const [loaded, setLoaded] = useState<{ source: string; tree: PassiveTreeViewModel }>()
  const key = entry?.key
  const source = JSON.stringify([key, entry?.addedAt, entry?.capturedAt, variant, level, updatedAt])
  const tree = loaded?.source === source ? loaded.tree : undefined
  useEffect(() => {
    if (!key) return
    let active = true
    void poe2.invoke('build:tree', key, variant).then(tree => {
      if (tree && active) setLoaded({ source, tree })
    }).catch(() => {})
    return () => { active = false }
  }, [source, key, variant])
  const marker = entry?.passiveMarkers?.[variant]
  const route = useMemo(
    () => tree && passiveRoute(tree, level, entry?.passiveBonus, marker),
    [tree, level, entry?.passiveBonus, marker]
  )
  const hints = useMemo(() => tree && route && navigationHints(tree, route), [tree, route])
  return { tree, route, hints }
}

export function Trail({
  trail: { tree, route, hints }, focus, compact = false
}: {
  trail: ReturnType<typeof usePassiveTrail>
  focus?: number
  compact?: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    if (!tree || !el || !route || !hints) return
    const point = focus !== undefined ? route.byId.get(focus) : route.next ?? route.current
    if (!point) return
    let raf = 0, active = true
    const paint = () => {
      if (!active || raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        const bounds = navigationCamera(point, hints.from, el.clientWidth, el.clientHeight, compact ? 0.38 : 0.55)
        const nodes = tree.nodes.filter(n =>
          !n.ascendancyName && n.kind !== 'ascendancyStart' && n.kind !== 'ascendancy' &&
          Math.abs(n.x - bounds.x) < el.clientWidth / bounds.z &&
          Math.abs(n.y - bounds.y) < el.clientHeight / bounds.z
        )
        drawMap(el, null, bounds, tree, route, nodes, focus, new Set(), paint, { hints })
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
  }, [route, hints, focus, tree, compact])
  if (!route?.points.length) return null
  return (
    <section className={compact ? 'trail trail-compact' : 'trail'}>
      <canvas aria-label="Nearby passives. Arrows show guide links. Dashed circles mark nearby alternatives." ref={canvas} />
    </section>
  )
}
