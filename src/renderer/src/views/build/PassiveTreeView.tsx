import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useBuildFocus } from '@r/lib/build-focus'
import type { PassiveNodeView as Node, PassiveTreeViewModel, Poe2BuildSheet } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'
import { poe2 } from '@r/lib/bridge'
import { Art } from '@r/components/Art'
import { passiveRoute, type PassiveMarker, type RoutePoint } from '@shared/passive-route'
import { summarizePassiveTreeStats, type PassiveStatCategory } from '@shared/passive-stats-summary'
import { drawMap, fit, locate, type Camera } from './PassiveMap'
import '../../styles/cartography.css'

interface Props {
  following: boolean
  level: number
  entry: LibraryEntry
  sheet: Poe2BuildSheet
  gameDataUpdatedAt?: number
}
type Region = 'main' | 'ascendancy' | 'atlas'
const title = (p: Node) =>
  p.attributeChoice
    ? { str: 'Strength', dex: 'Dexterity', int: 'Intelligence' }[p.attributeChoice] + ' +5'
    : p.name
const asc = (n: Node) => !!n.ascendancyName || n.kind === 'ascendancy' || n.kind === 'ascendancyStart'
const desc = (p: Node) =>
  [
    p.weaponSet === 1 ? 'Set I' : p.weaponSet === 2 ? 'Set II' : '',
    p.ascendancyName,
    p.jewelItem,
    p.stats[0] || p.kind.replace(/Start$/, ' start')
  ]
    .filter(Boolean)
    .join(' · ')
export function PassiveTreeView(props: Props) {
  const { entry, sheet, level, gameDataUpdatedAt } = props
  const [tree, setTree] = useState<PassiveTreeViewModel | null>()
  const [atlas, setAtlas] = useState(false)
  const [busy, setBusy] = useState(false)
  useBuildFocus('node',entry.key,sheet.variantIndex,()=>{
    if(atlas)setAtlas(false)
    return false
  })
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let alive = true
    setTree(undefined)
    void poe2
      .invoke('build:tree', entry.key, sheet.variantIndex, undefined, atlas ? 'atlas' : 'main')
      .then((t) => {
        if (alive) setTree(t)
      })
      .catch(() => {
        if (alive) setTree(null)
      })
    return () => {
      alive = false
    }
  }, [entry.key, sheet.variantIndex, entry.capturedAt, level, gameDataUpdatedAt, atlas, refresh])
  if (tree === undefined) return <div className="codex-scroll">Charting passives…</div>
  if (!tree?.nodes.length)
    return (
      <div className="codex-scroll">
        <h3>{atlas ? 'Atlas' : 'Passive tree'} data unavailable</h3>
        <p>Open the planner in Maxroll or refresh the tree and icon data.</p>
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await poe2.invoke('gamedata:refresh')
            } finally {
              setBusy(false)
              setRefresh((n) => n + 1)
            }
          }}
        >
          {busy ? 'Loading…' : 'Refresh game data'}
        </button>
        {atlas && (
          <button className="btn" onClick={() => setAtlas(false)}>
            Return to passives
          </button>
        )}
        <p>{[...sheet.passivesSummary.keystones, ...sheet.passivesSummary.notables].join(' · ')}</p>
      </div>
    )
  return <TreeMap {...props} tree={tree} atlas={atlas} onAtlas={() => setAtlas(!atlas)} />
}
function TreeMap({
  tree,
  atlas,
  onAtlas,
  following,
  entry,
  sheet,
  level
}: Props & { tree: PassiveTreeViewModel; atlas: boolean; onAtlas: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    mini = useRef<HTMLCanvasElement>(null)
  const [preview, setPreview] = useState<number>()
  const [region, setRegion] = useState<Region>(atlas ? 'atlas' : 'main')
  const trial = region === 'ascendancy'
  const marker = (trial ? entry.ascendancyMarkers : entry.passiveMarkers)?.[sheet.variantIndex]
  const route = useMemo(
    () =>
      passiveRoute(
        tree,
        level,
        entry.passiveBonus,
        atlas ? undefined : marker,
        atlas ? tree.steps.length - 1 : preview,
        region
      ),
    [tree, level, entry.passiveBonus, marker, preview, atlas, region]
  )
  const near = route.current ?? route.next
  function savedProgress() {
    return passiveRoute(tree, level, entry.passiveBonus, marker, undefined, region)
  }
  const [search, setSearch] = useState('')
  const [index, setIndex] = useState(0)
  const [selection, setPinned] = useState<PassiveMarker>()
  const pinned = typeof selection === 'number' ? selection : selection?.id
  const pinnedPoint = selection === undefined ? undefined : route.pointFor(selection)
  const [hover, setHover] = useState<number>()
  const [expanded, setExpanded] = useState(false)
  const [detail, setDetail] = useState(false)
  const [showStats, setShowStats] = useState(false)
  const [zoom, setZoom] = useState(0)
  const [compare, setCompare] = useState<PassiveTreeViewModel>()
  const [peer, setPeer] = useState('')
  const [nativePlans, setNativePlans] = useState<LibraryEntry[]>([])
  useEffect(() => {
    if (!atlas)
      void poe2
        .invoke('state:get')
        .then((s) =>
          setNativePlans(
            s.library.filter(
              (e) =>
                e.key !== entry.key &&
                (entry.key.startsWith('native:') || e.key.startsWith('native:')) &&
                e.hasBuild
            )
          )
        )
  }, [atlas, entry.key])
  useEffect(() => {
    let alive = true
    setCompare(undefined)
    if (peer)
      void poe2.invoke('build:tree', peer).then((t) => {
        if (alive && t) setCompare(t)
      })
    return () => {
      alive = false
    }
  }, [peer])
  const differences = useMemo(() => {
    if (!compare) return
    const a = new Set(tree.allocatedIds),
      b = new Set(compare.allocatedIds)
    const left = tree.allocatedIds.filter((id) => !b.has(id)),
      right = compare.allocatedIds.filter((id) => !a.has(id))
    const others = new Map(compare.nodes.filter((n) => n.taken).map((n) => [n.id, n]))
    const changes = tree.nodes
      .filter(
        (n) =>
          n.taken &&
          b.has(n.id) &&
          (n.weaponSet !== others.get(n.id)?.weaponSet ||
            n.attributeChoice !== others.get(n.id)?.attributeChoice)
      )
      .map((n) => ({ node: n, other: others.get(n.id)! }))
    return {
      shared: a.size - left.length,
      left,
      right,
      changes,
      ids: new Set([...left, ...right, ...changes.map((c) => c.node.id)])
    }
  }, [tree, compare])
  const selectedAsc =
    region === 'ascendancy' && pinned !== undefined
      ? (route.byId.get(pinned)?.ascendancyName ?? tree.ascendancyName)
      : tree.ascendancyName
  const nodes = useMemo(
    () =>
      tree.nodes.filter(
        (n) => atlas || (region === 'ascendancy' ? asc(n) && n.ascendancyName === selectedAsc : !asc(n))
      ),
    [region, tree, atlas, selectedAsc]
  )
  const matches = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return []
    return tree.nodes
      .filter(
        (n) =>
          (!asc(n) || n.ascendancyName === tree.ascendancyName) &&
          [title(n), n.name, n.jewelItem, ...n.stats].some((s) => s?.toLowerCase().includes(q))
      )
      .sort((a, b) => Number(b.taken) - Number(a.taken) || (a.order ?? Infinity) - (b.order ?? Infinity))
  }, [search, tree])
  const glow = useMemo(
    () => (search ? new Set(matches.map((n) => n.id)) : (differences?.ids ?? new Set<number>())),
    [matches, differences, search]
  )
  const statsSummary = useMemo(() => {
    if (!showStats) return null
    const plannedIds = new Set(nodes.filter((n) => n.taken).map((n) => n.id))
    const takenIds = atlas ? plannedIds : route.done
    return summarizePassiveTreeStats(nodes, takenIds, plannedIds)
  }, [showStats, nodes, atlas, route.done])
  const focus = hover ?? pinned
  const point =
    hover !== undefined
      ? route.pointById.get(hover)
      : pinned !== undefined
        ? pinnedPoint
        : (route.next ?? route.current)
  const selected = point ?? (focus !== undefined ? route.byId.get(focus) : undefined)
  const isMarked = route.confirmed && point !== undefined && route.current === point
  const camera = useRef<Camera>({ x: 0, y: 0, z: 0.29 }),
    overview = useRef(camera.current)
  const draw = useRef(() => {}),
    frame = useRef(0)
  const paint = useCallback(() => {
    if (!frame.current)
      frame.current = requestAnimationFrame(() => {
        frame.current = 0
        draw.current()
      })
  }, [])
  const apply = useCallback(
    (v: Camera) => {
      camera.current = v
      setZoom(Math.round(v.z * 1000))
      paint()
    },
    [paint]
  )
  const moveTo = useCallback(
    (p: Node | RoutePoint | undefined, pin = true) => {
      if (!p) return
      if (!atlas) setRegion(asc(p) ? 'ascendancy' : 'main')
      setHover(undefined)
      setPinned(pin ? ('visit' in p ? { id: p.id, visit: p.visit } : p.id) : undefined)
      apply({ x: p.x, y: p.y, z: Math.max(0.34, camera.current.z) })
    },
    [atlas, apply]
  )
  function fitTo(whole: boolean) {
    const c = canvas.current!
    const path = nodes.filter((n) => n.taken || route.pointById.has(n.id))
    if (selectedAsc === tree.ascendancyName) setPinned(undefined)
    setHover(undefined)
    apply(fit(!whole && path.length ? path : nodes, c.clientWidth, c.clientHeight))
  }
  useLayoutEffect(() => {
    draw.current = () => {
      if (!canvas.current || !mini.current) return
      overview.current = drawMap(
        canvas.current,
        mini.current,
        camera.current,
        tree,
        route,
        nodes,
        focus,
        glow,
        paint
      )
    }
    paint()
  }, [tree, route, nodes, focus, glow, paint])
  useLayoutEffect(() => {
    const c = canvas.current!
    const ob = new ResizeObserver(paint)
    ob.observe(c)
    if (near && !atlas) moveTo(near, false)
    else fitTo(!near)
    const wheel = (ev: WheelEvent) => {
      ev.preventDefault()
      const b = c.getBoundingClientRect()
      changeZoom(
        Math.exp(-Math.max(-320, Math.min(320, ev.deltaY)) * 0.0018),
        ev.clientX - b.left - b.width / 2,
        ev.clientY - b.top - b.height / 2
      )
    }
    c.addEventListener('wheel', wheel, { passive: false })
    return () => {
      ob.disconnect()
      c.removeEventListener('wheel', wheel)
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
  }, [])
  const drag = useRef<{ x: number; y: number; start: Camera; moved: boolean } | null>(null)
  function changeZoom(f: number, dx = 0, dy = 0) {
    const a = camera.current,
      z = Math.max(0.009, Math.min(1.15, a.z * f))
    apply({ x: a.x + dx * (1 / a.z - 1 / z), y: a.y + dy * (1 / a.z - 1 / z), z })
  }
  function hit(e: React.MouseEvent<HTMLCanvasElement>) {
    const b = e.currentTarget.getBoundingClientRect()
    return locate(nodes, camera.current, e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2)
  }
  function scrub(i: number) {
    const step = Math.min(tree.steps.length - 1, Math.max(-1, i))
    setPreview(step)
    const all = passiveRoute(tree, level, entry.passiveBonus, undefined, step, 'atlas')
    moveTo(all.current ?? all.next)
  }
  function save(p?: RoutePoint) {
    void poe2.invoke('library:marker', entry.key, sheet.variantIndex, p?.id ?? null, trial, p?.visit)
    setPreview(undefined)
    const auto = passiveRoute(tree, level, entry.passiveBonus, undefined, undefined, region)
    moveTo(p ?? auto.current ?? auto.next, false)
  }
  function cycle(inc: number) {
    if (!matches.length) return
    const i = (index + inc + matches.length) % matches.length
    setIndex(i)
    moveTo(matches[i])
    setDetail(true)
  }
  function switchRegion() {
    const dest = region === 'main' ? 'ascendancy' : 'main'
    const part = tree.nodes.filter((n) =>
      dest === 'main' ? !asc(n) : n.ascendancyName === tree.ascendancyName
    )
    const selected = part.filter((n) => n.taken)
    setRegion(dest)
    setPreview(undefined)
    setDetail(false)
    setPinned(undefined)
    setHover(undefined)
    const c = canvas.current!
    apply(fit(dest === 'main' && selected.length ? selected : part, c.clientWidth, c.clientHeight, 135))
  }
  const status =
    preview !== undefined ? 'Preview' : route.confirmed ? 'My marker' : trial ? 'Trials' : 'Level estimate'
  const step = tree.steps[route.step]
  const regionName = region === 'ascendancy' ? selectedAsc : atlas ? 'Atlas' : 'Passives'
  useBuildFocus('node',entry.key,sheet.variantIndex,({name})=>{
    if(atlas)return false
    const live=tree.nodes.filter(n=>n.name?.toLowerCase()===name.toLowerCase()&&(!asc(n)||n.ascendancyName===tree.ascendancyName))
    const p=live.find(n=>n.taken)??live[0]
    setSearch(name)
    setIndex(0)
    if(p){moveTo(p);setDetail(true)}
  })
  const jump = (p: Node | RoutePoint) => {
    moveTo(p)
    setDetail(true)
  }
  const strip = route.upcoming.slice(0, expanded ? route.upcoming.length : 6)
  const marked = route.current
  const refunded = step?.refunds?.map((id) => route.byId.get(id)?.name).filter(Boolean)
  return (
    <div className="path-atlas">
      <div className="pa-tools">
        <button className="pa-gold" onClick={() => moveTo(near, false)} disabled={atlas || !near}>
          ◎ Find me
        </button>
        <button onClick={() => fitTo(false)}>Fit route</button>
        <button onClick={() => fitTo(true)}>Full tree</button>
        {!atlas && tree.ascendancyBounds && (
          <button onClick={switchRegion}>{region === 'ascendancy' ? 'Passives' : tree.ascendancyName}</button>
        )}
        <button onClick={onAtlas}>{atlas ? '← Character' : 'Atlas'}</button>
        <button
          type="button"
          className={showStats ? 'pa-gold' : ''}
          aria-pressed={showStats}
          title="Show allocated passive stat totals (Checkpoint vs Full Build)"
          onClick={() => setShowStats((v) => !v)}
        >
          Stats
        </button>
        <div className="pa-search">
          <input
            type="search"
            aria-label="Find a passive or stat"
            placeholder="Search nodes or stats"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setIndex(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') cycle(pinned === matches[index]?.id ? (e.shiftKey ? -1 : 1) : 0)
            }}
          />
          {search && (
            <button disabled={!matches.length} onClick={() => cycle(pinned === matches[index]?.id ? 1 : 0)}>
              {matches.length
                ? (pinned === matches[index]?.id ? index + 1 : 1) + ' / ' + matches.length + ' ›'
                : 'No match'}
            </button>
          )}
        </div>
        {nativePlans.length > 0 && (
          <select aria-label="Compare with saved build" value={peer} onChange={(e) => setPeer(e.target.value)}>
            <option value="">Compare builds</option>
            {nativePlans.map((e) => (
              <option key={e.key} value={e.key}>
                {e.customName ?? e.title}
              </option>
            ))}
          </select>
        )}
      </div>
      {differences && (
        <div className="pa-diff">
          <span>{differences.shared} shared</span>
          {differences.changes.map(({ node, other }) => (
            <button key={node.id} onClick={() => jump(node)}>
              {node.name} · {node.attributeChoice ?? (node.weaponSet ? 'Set ' + node.weaponSet : 'Common')} /{' '}
              {other.attributeChoice ?? (other.weaponSet ? 'Set ' + other.weaponSet : 'Common')}
            </button>
          ))}
          {[
            ...differences.left.map((id) => [id, 'This build'] as const),
            ...differences.right.map((id) => [id, 'Other build'] as const)
          ].map(([id, label]) => {
            const n = route.byId.get(id)
            return (
              n && (
                <button key={id} onClick={() => jump(n)}>
                  {label} · {n.name}
                </button>
              )
            )
          })}
        </div>
      )}
      <div className="pa-space">
        <div className="pa-stage">
          <canvas
            className="pa-canvas"
            ref={canvas}
            tabIndex={0}
            aria-label="Passive map. Drag to move, scroll to zoom, click a node to inspect. Use arrow keys to pan."
            onKeyDown={(e) => {
              const { x, y, z } = camera.current
              if (e.key === '+' || e.key === '=') changeZoom(1.3)
              else if (e.key === '-') changeZoom(1 / 1.3)
              else if (e.key === 'Home') moveTo(near, false)
              else if (e.key.startsWith('Arrow'))
                apply({
                  x: x + ((e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0) * 70) / z,
                  y: y + ((e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0) * 70) / z,
                  z
                })
              else return
              e.preventDefault()
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX, y: e.clientY, start: camera.current, moved: false }
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d) {
                setHover(hit(e)?.id)
                return
              }
              const dx = e.clientX - d.x,
                dy = e.clientY - d.y
              if (!d.moved && Math.hypot(dx, dy) < 4) return
              d.moved = true
              setHover(undefined)
              const { x, y, z } = d.start
              apply({ x: x - dx / z, y: y - dy / z, z })
            }}
            onPointerUp={(e) => {
              if (drag.current && !drag.current.moved) {
                const n = hit(e)
                setPinned(n?.id)
                setDetail(!!n)
              }
              drag.current = null
            }}
            onPointerCancel={() => {
              drag.current = null
            }}
            onPointerLeave={() => setHover(undefined)}
            onDoubleClick={(e) => {
              const n = hit(e)
              if (n) moveTo(n)
              changeZoom(1.4)
            }}
          />
          <div className="pa-zoom">
            <button aria-label="Zoom in" onClick={() => changeZoom(1.3)}>
              +
            </button>
            <span>{zoom}%</span>
            <button aria-label="Zoom out" onClick={() => changeZoom(0.76)}>
              −
            </button>
          </div>
          <div className="pa-caption">
            {regionName}
            <small>
              {nodes.length.toLocaleString()} nodes · {tree.totalPoints} planned pts
              {tree.ascendancyPoints ? ' + ' + tree.ascendancyPoints + ' asc.' : ''}
            </small>
          </div>
          <canvas
            ref={mini}
            className="pa-mini"
            title="Click to recenter"
            aria-label="Minimap"
            onClick={(e) => {
              const b = e.currentTarget.getBoundingClientRect(),
                { x, y, z } = overview.current
              apply({
                x: x + (e.clientX - b.left - b.width / 2) / z,
                y: y + (e.clientY - b.top - b.height / 2) / z,
                z: Math.max(camera.current.z, 0.115)
              })
            }}
          />
          <div className="pa-legend">
            <span>
              ●{' '}
              {atlas
                ? 'Planned'
                : preview !== undefined
                  ? 'Preview'
                  : route.confirmed
                    ? 'Marked'
                    : trial
                      ? 'Trials'
                      : 'Estimate'}
            </span>
            <span>● Ahead</span>
            {!!tree.weaponSet1Ids.length && <span>● Set I</span>}
            {!!tree.weaponSet2Ids.length && <span>● Set II</span>}
          </div>
          {showStats && statsSummary && (
            <section
              className="pa-stats-drawer"
              aria-label="Allocated Passive Tree Stats"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerMove={(e) => e.stopPropagation()}
              onWheel={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <header className="pa-stats-head">
                <div>
                  <strong>Allocated Stats</strong>
                  <small>
                    {statsSummary.currentPoints} / {statsSummary.plannedPoints} pts
                  </small>
                </div>
                <button
                  type="button"
                  aria-label="Close stats drawer"
                  onClick={() => setShowStats(false)}
                >
                  ×
                </button>
              </header>
              <div className="pa-stats-cols">
                <span>Stat</span>
                <span>Now</span>
                <span>Full</span>
              </div>
              <div className="pa-stats-scroll">
                {(
                  [
                    ['attributes', 'Attributes'],
                    ['defences', 'Defences'],
                    ['offence', 'Offence']
                  ] as Array<[PassiveStatCategory, string]>
                ).map(([cat, label]) => {
                  const rows = statsSummary.byCategory[cat]
                  if (rows.length === 0) return null
                  const fmt = (v: number, unit: 'flat' | 'pct'): string => {
                    const sign = v > 0 ? '+' : ''
                    return unit === 'pct' ? `${sign}${v}%` : `${sign}${v}`
                  }
                  return (
                    <div key={cat} className="pa-stats-group">
                      <div className="pa-stats-cat">{label}</div>
                      {rows.map((r) => (
                        <div key={r.key} className="pa-stats-row">
                          <span className="pa-stats-label">{r.label}</span>
                          <span className="pa-stats-val now">{fmt(r.current, r.unit)}</span>
                          <span className="pa-stats-val full">{fmt(r.planned, r.unit)}</span>
                        </div>
                      ))}
                    </div>
                  )
                })}
                {statsSummary.rows.length === 0 && (
                  <div className="pa-stats-empty">No numeric passive stats in this view yet.</div>
                )}
                <div className="pa-stats-group">
                  <div className="pa-stats-cat">Milestones</div>
                  <div className="pa-stats-row">
                    <span className="pa-stats-label">Notables</span>
                    <span className="pa-stats-val now">{statsSummary.notables.current}</span>
                    <span className="pa-stats-val full">{statsSummary.notables.planned}</span>
                  </div>
                  <div className="pa-stats-row">
                    <span className="pa-stats-label">Jewel Sockets</span>
                    <span className="pa-stats-val now">{statsSummary.jewelSockets.current}</span>
                    <span className="pa-stats-val full">{statsSummary.jewelSockets.planned}</span>
                  </div>
                  {statsSummary.keystones.planned.length > 0 && (
                    <div className="pa-stats-keystones">
                      <div className="pa-stats-ks-title">
                        Keystones ({statsSummary.keystones.current.length}/{statsSummary.keystones.planned.length})
                      </div>
                      <div className="pa-stats-ks-list">
                        {statsSummary.keystones.planned.map((ks) => {
                          const active = statsSummary.keystones.current.includes(ks)
                          return (
                            <span
                              key={ks}
                              className={`pa-stats-ks-pill ${active ? 'taken' : 'ahead'}`}
                            >
                              {active ? '◆ ' : '◇ '}
                              {ks}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
        <aside className={'pa-rail' + (detail ? ' pa-inspecting' : '') + (expanded ? ' pa-expanded' : '')}>
          {!atlas && (
            <div className="pa-location">
              <button onClick={() => moveTo(near, false)} disabled={!near}>
                {near && <Art icon={near.icon} name={near.name} size={32} />}
                <span>
                  <small>
                    {status} · {route.allocatedPoints} pts
                  </small>
                  <b>{marked ? '#' + marked.order + ' ' + title(marked) : 'Start of route'}</b>
                </span>
              </button>
              {preview !== undefined ? (
                <button
                  onClick={() => {
                    setPreview(undefined)
                    const saved = savedProgress()
                    moveTo(saved.current ?? saved.next, false)
                  }}
                >
                  Return
                </button>
              ) : (
                marker !== undefined && (
                  <button title="Clear my marker" onClick={() => save()}>
                    {trial ? 'Reset' : 'Use level'}
                  </button>
                )
              )}
            </div>
          )}
          {selected && (
            <div className="pa-detail">
              <div className="pa-node">
                <Art icon={selected.icon} name={selected.name} size={44} />
                <div>
                  <small>
                    {point && point === route.next
                      ? 'Up next'
                      : point
                        ? 'Step ' + (point.stepIndex + 1)
                        : 'Inspect'}{' '}
                    · {selected.kind} {selected.weaponSet ? '· Set ' + selected.weaponSet : ''}{' '}
                    {selected.ascendancyName ? '· ' + selected.ascendancyName : ''}
                  </small>
                  <strong>{title(selected)}</strong>
                </div>
                {detail && (
                  <button
                    aria-label="Close node detail"
                    onClick={() => {
                      setDetail(false)
                      setPinned(undefined)
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
              {selected.stats.map((s, i) => (
                <div className="pa-stat" key={i}>
                  {s}
                </div>
              ))}
              {selected.jewelItem && <div>{selected.jewelItem}</div>}
              {selected.flavourText && <em>{selected.flavourText}</em>}
              {!atlas && point && (
                <div className="pa-set">
                  <button onClick={() => moveTo(selected)}>Locate</button>
                  <button
                    className="pa-gold"
                    onClick={() => save(point)}
                    disabled={isMarked}
                  >
                    {isMarked ? '✓ Marked' : 'I’m here · #' + point.order}
                  </button>
                </div>
              )}
            </div>
          )}
          {!atlas && (
            <button className="pa-list-head" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
              <span>Upcoming · {route.upcoming.length}</span>
              {expanded ? 'Collapse' : 'View all'}
            </button>
          )}
          <div className="pa-list">
            {atlas && (
              <p>
                {tree.totalPoints
                  ? 'Guide allocations'
                  : 'No Atlas route in this build. Browse the Atlas or search a stat.'}
              </p>
            )}
            {!atlas && !route.points.length && <p>There is no passive path in this variant.</p>}
            {!atlas && route.points.length > 0 && !strip.length && <p>End of planned route.</p>}
            {(atlas ? route.points : strip).map((p) => (
              <button key={p.order} className={pinnedPoint === p ? 'pa-active' : ''} onClick={() => jump(p)}>
                <span>{p.order}</span>
                <Art icon={p.icon} name={p.name} size={27} />
                <span>
                  <b>{title(p)}</b>
                  <small>{desc(p)}</small>
                </span>
              </button>
            ))}
          </div>
        </aside>
      </div>
      {!atlas && tree.steps.length > 0 && (
        <div className="pa-scrub">
          <button disabled={route.step < 0} aria-label="Previous step" onClick={() => scrub(route.step - 1)}>
            ‹
          </button>
          <select
            aria-label="Preview planner step"
            value={route.step}
            onChange={(e) => scrub(Number(e.target.value))}
          >
            <option value={-1}>Start</option>
            {tree.steps.map((s) => (
              <option key={s.index} value={s.index}>
                {s.name} · {s.cumulativePoints} pts
              </option>
            ))}
          </select>
          <input
            type="range"
            aria-label="Allocation history"
            min={-1}
            max={tree.steps.length - 1}
            value={route.step}
            onChange={(e) => scrub(Number(e.target.value))}
          />
          <span>
            {route.step + 1}/{tree.steps.length}
          </span>
          <button
            disabled={route.step >= tree.steps.length - 1}
            aria-label="Next step"
            onClick={() => scrub(route.step + 1)}
          >
            ›
          </button>
          <button
            title={following ? 'Open passive companion' : 'Follow this build and open its passive companion'}
            onClick={async () => {
              if (!following) await poe2.invoke('library:follow', entry.key, sheet.variantIndex)
              await poe2.invoke('companion:toggle', 'passives')
            }}
          >
            {following ? 'P' : 'Follow + P'}
          </button>
        </div>
      )}
      {!!refunded?.length && <div className="pa-refund">Refund · {refunded.join(', ')}</div>}
    </div>
  )
}
