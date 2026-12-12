import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PassiveNodeView, PassiveTreeViewModel, Poe2BuildSheet } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'
import { poe2 } from '@r/lib/bridge'

import {passiveStepAt} from '@shared/progression'
interface PassiveTreeViewProps {
  level:number
  entry: LibraryEntry
  sheet: Poe2BuildSheet
  gameDataUpdatedAt?: number
}

interface Camera {
  cx: number
  cy: number
  scale: number
}

const NODE_RADIUS: Record<PassiveNodeView['kind'], number> = {
  small: 24,
  notable: 38,
  keystone: 54,
  jewel: 42,
  ascendancy: 32,
  ascendancyStart: 42,
  classStart: 56,
  mastery: 38
}

const ATTR_HEX = {
  str: '#d64545',
  dex: '#52c468',
  int: '#4e93f0'
} as const

function drawOctagon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 8) + (i * Math.PI) / 4
    const px = x + Math.cos(a) * r
    const py = y + Math.sin(a) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
}

export function PassiveTreeView({ entry, sheet, gameDataUpdatedAt,level }: PassiveTreeViewProps) {
  const [tree, setTree] = useState<PassiveTreeViewModel | null>(null)
  const [loading, setLoading] = useState(true)
  const [stepIndex, setStepIndex] = useState<number | undefined>(undefined)
  const [track,setTrack]=useState(true)
  const budget=Math.max(0,level-1+(entry.passiveBonus??0))
  const [search, setSearch] = useState('')
  const [matchCursor, setMatchCursor] = useState(0)
  const [hoveredNode, setHoveredNode] = useState<PassiveNodeView | null>(null)
  const [pinnedNode, setPinnedNode] = useState<PassiveNodeView | null>(null)
  const [dragging, setDragging] = useState(false)
  const [zoomPct, setZoomPct] = useState(100)
  const [refreshingData, setRefreshingData] = useState(false)

  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const camRef = useRef<Camera>({ cx: 0, cy: 0, scale: 0.08 })
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; cx: number; cy: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    cx: 0,
    cy: 0,
    moved: false
  })
  const initialFittedRef = useRef<string>('')

  // Reset step selection when switching build or variant
  useEffect(() => {
    setStepIndex(undefined)
    setTrack(true)
    setPinnedNode(null)
    setHoveredNode(null)
    initialFittedRef.current = ''
  }, [entry.key, sheet.variantIndex])

  useEffect(() => {
    let alive = true
    setLoading(true)
    void poe2
      .invoke('build:tree', entry.key, sheet.variantIndex, stepIndex)
      .then((vm) => {
        if (!alive) return
        const aligned=track&&vm?passiveStepAt(vm.steps,level,entry.passiveBonus):undefined
        if(track&&aligned!==stepIndex){setStepIndex(aligned);return}
        setTree(vm)
        setLoading(false)
      })
      .catch(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [entry.key, sheet.variantIndex, stepIndex, entry.capturedAt, gameDataUpdatedAt,level,entry.passiveBonus,track])

  const nodeMap = useMemo(() => {
    const map = new Map<number, PassiveNodeView>()
    if (tree) {
      for (const n of tree.nodes) map.set(n.id, n)
    }
    return map
  }, [tree])

  const matchedNodes = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q || !tree) return []
    return tree.nodes.filter(
      (n) =>
        n.name.toLowerCase().includes(q) ||
        n.stats.some((s) => s.toLowerCase().includes(q)) ||
        (n.jewelItem ?? '').toLowerCase().includes(q)
    )
  }, [tree, search])

  const matchedIds = useMemo(() => new Set(matchedNodes.map((n) => n.id)), [matchedNodes])

  const drawRef = useRef<() => void>(() => undefined)

  const fitBounds = useCallback(
    (bounds: { minX: number; maxX: number; minY: number; maxY: number }, padding = 360) => {
      const wrap = wrapRef.current
      if (!wrap) return
      const w = wrap.clientWidth || 700
      const h = wrap.clientHeight || 500
      const spanX = Math.max(400, bounds.maxX - bounds.minX + padding * 2)
      const spanY = Math.max(400, bounds.maxY - bounds.minY + padding * 2)
      const scale = Math.max(0.02, Math.min(0.65, Math.min(w / spanX, h / spanY)))
      camRef.current = {
        cx: (bounds.minX + bounds.maxX) / 2,
        cy: (bounds.minY + bounds.maxY) / 2,
        scale
      }
      setZoomPct(Math.round(scale * 1000))
      drawRef.current()
    },
    []
  )

  const fitAllocatedOrTree = useCallback(() => {
    if (!tree || tree.nodes.length === 0) return
    const taken = tree.nodes.filter((n) => n.taken)
    const target = taken.length >= 2 ? taken : tree.nodes
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const n of target) {
      if (n.x < minX) minX = n.x
      if (n.x > maxX) maxX = n.x
      if (n.y < minY) minY = n.y
      if (n.y > maxY) maxY = n.y
    }
    fitBounds({ minX, maxX, minY, maxY }, taken.length >= 2 ? 420 : 280)
  }, [tree, fitBounds])

  const focusAscendancy = useCallback(() => {
    if (!tree?.ascendancyBounds) return
    fitBounds(tree.ascendancyBounds, 260)
  }, [tree, fitBounds])

  const panToNode = useCallback((node: PassiveNodeView) => {
    camRef.current = {
      cx: node.x,
      cy: node.y,
      scale: Math.max(camRef.current.scale, 0.22)
    }
    setZoomPct(Math.round(camRef.current.scale * 1000))
    setPinnedNode(node)
    drawRef.current()
  }, [])

  // Fit initial viewport once tree loads for this build/variant
  useEffect(() => {
    if (!tree || tree.nodes.length === 0) return
    const fitKey = `${entry.key}:${sheet.variantIndex}`
    if (initialFittedRef.current !== fitKey) {
      initialFittedRef.current = fitKey
      fitAllocatedOrTree()
    }
  }, [tree, entry.key, sheet.variantIndex, fitAllocatedOrTree])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap || !tree || tree.nodes.length === 0) return

    const w = wrap.clientWidth
    const h = wrap.clientHeight
    if (w <= 0 || h <= 0) return

    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.save()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    const { cx, cy, scale } = camRef.current
    ctx.translate(w / 2, h / 2)
    ctx.scale(scale, scale)
    ctx.translate(-cx, -cy)

    // Viewport world culling bounds
    const pad = 600 / scale
    const viewMinX = cx - w / (2 * scale) - pad
    const viewMaxX = cx + w / (2 * scale) + pad
    const viewMinY = cy - h / (2 * scale) - pad
    const viewMaxY = cy + h / (2 * scale) + pad

    // 1. Draw unallocated edges first, then glowing allocated edges on top
    const drawEdgePass = (takenPass: boolean): void => {
      for (const edge of tree.edges) {
        if (edge.taken !== takenPass) continue
        const a = nodeMap.get(edge.from)
        const b = nodeMap.get(edge.to)
        if (!a || !b) continue
        if (
          Math.max(a.x, b.x) < viewMinX ||
          Math.min(a.x, b.x) > viewMaxX ||
          Math.max(a.y, b.y) < viewMinY ||
          Math.min(a.y, b.y) > viewMaxY
        ) {
          continue
        }

        ctx.beginPath()
        if (
          edge.curved &&
          edge.groupX !== undefined &&
          edge.groupY !== undefined &&
          edge.radius !== undefined &&
          edge.startAngle !== undefined &&
          edge.endAngle !== undefined
        ) {
          ctx.arc(edge.groupX, edge.groupY, edge.radius, edge.startAngle, edge.endAngle, false)
        } else {
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
        }

        if (!takenPass) {
          ctx.strokeStyle = 'rgba(94, 76, 50, 0.28)'
          ctx.lineWidth = Math.max(8, 1.2 / scale)
          ctx.shadowBlur = 0
        } else {
          const color =
            edge.weaponSet === 1 ? '#f0b84e' : edge.weaponSet === 2 ? '#4ecbf0' : '#dfba6f'
          ctx.strokeStyle = color
          ctx.lineWidth = Math.max(15, 2.8 / scale)
          ctx.shadowColor = color
          ctx.shadowBlur = 14
        }
        ctx.stroke()
      }
      ctx.shadowBlur = 0
    }

    drawEdgePass(false)
    drawEdgePass(true)

    // 2. Draw nodes (unallocated first, then allocated + highlighted)
    const activeInspectId = hoveredNode?.id ?? pinnedNode?.id

    const drawNodePass = (takenPass: boolean): void => {
      for (const node of tree.nodes) {
        if (node.taken !== takenPass) continue
        if (node.x < viewMinX || node.x > viewMaxX || node.y < viewMinY || node.y > viewMaxY) {
          continue
        }

        const r = NODE_RADIUS[node.kind]
        const isMatched = matchedIds.has(node.id)
        const isActive = node.id === activeInspectId

        const strokeColor = !node.taken
          ? node.kind === 'keystone' || node.kind === 'notable'
            ? '#6c5a3e'
            : '#3e3529'
          : node.weaponSet === 1
            ? '#f0b84e'
            : node.weaponSet === 2
              ? '#4ecbf0'
              : node.kind === 'ascendancy' || node.kind === 'ascendancyStart'
                ? '#f3d48c'
                : '#e5c176'

        const fillColor = !node.taken
          ? '#121218'
          : node.attributeChoice
            ? ATTR_HEX[node.attributeChoice]
            : node.kind === 'keystone'
              ? '#463315'
              : node.kind === 'notable'
                ? '#342815'
                : node.kind === 'jewel'
                  ? node.jewelItem
                    ? '#17424a'
                    : '#1f232c'
                  : node.kind === 'ascendancy' || node.kind === 'ascendancyStart'
                    ? '#423114'
                    : '#2b2419'

        // Search match halo
        if (isMatched) {
          ctx.beginPath()
          ctx.arc(node.x, node.y, r + 24, 0, Math.PI * 2)
          ctx.strokeStyle = '#52d6ce'
          ctx.lineWidth = Math.max(8, 2.2 / scale)
          ctx.shadowColor = '#52d6ce'
          ctx.shadowBlur = 18
          ctx.stroke()
          ctx.shadowBlur = 0
        }

        if (node.taken) {
          ctx.shadowColor = strokeColor
          ctx.shadowBlur = node.kind === 'keystone' ? 24 : node.kind === 'notable' ? 16 : 8
        }

        // Shape by PoE 2 node kind
        if (node.kind === 'keystone') {
          drawOctagon(ctx, node.x, node.y, r)
          ctx.fillStyle = fillColor
          ctx.fill()
          ctx.lineWidth = Math.max(10, 2.4 / scale)
          ctx.strokeStyle = isActive ? '#ffffff' : strokeColor
          ctx.stroke()

          // Inner bevel ring
          ctx.shadowBlur = 0
          drawOctagon(ctx, node.x, node.y, r * 0.72)
          ctx.lineWidth = Math.max(4, 1 / scale)
          ctx.strokeStyle = node.taken ? 'rgba(248, 224, 168, 0.7)' : 'rgba(140, 114, 72, 0.35)'
          ctx.stroke()
        } else if (node.kind === 'jewel') {
          drawDiamond(ctx, node.x, node.y, r)
          ctx.fillStyle = fillColor
          ctx.fill()
          ctx.lineWidth = Math.max(8, 2 / scale)
          ctx.strokeStyle = isActive ? '#ffffff' : node.jewelItem ? '#52d6ce' : strokeColor
          ctx.stroke()
        } else if (node.kind === 'notable' || node.kind === 'ascendancy' || node.kind === 'ascendancyStart') {
          ctx.beginPath()
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2)
          ctx.fillStyle = fillColor
          ctx.fill()
          ctx.lineWidth = Math.max(9, 2.2 / scale)
          ctx.strokeStyle = isActive ? '#ffffff' : strokeColor
          ctx.stroke()

          ctx.shadowBlur = 0
          ctx.beginPath()
          ctx.arc(node.x, node.y, r * 0.72, 0, Math.PI * 2)
          ctx.lineWidth = Math.max(3, 0.9 / scale)
          ctx.strokeStyle = node.taken ? 'rgba(248, 224, 168, 0.65)' : 'rgba(140, 114, 72, 0.3)'
          ctx.stroke()
        } else {
          ctx.beginPath()
          ctx.arc(node.x, node.y, r, 0, Math.PI * 2)
          ctx.fillStyle = fillColor
          ctx.fill()
          ctx.lineWidth = Math.max(6, 1.5 / scale)
          ctx.strokeStyle = isActive ? '#ffffff' : strokeColor
          ctx.stroke()
        }

        ctx.shadowBlur = 0

        // Travel-node STR/DEX/INT choice badge when zoomed in
        if (node.taken && node.attributeChoice && scale >= 0.09) {
          ctx.fillStyle = '#ffffff'
          ctx.font = `700 ${Math.max(16, Math.round(r * 0.85))}px "Alegreya Sans", sans-serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          const txt = scale >= 0.16 ? node.attributeChoice.toUpperCase() : node.attributeChoice[0].toUpperCase()
          ctx.fillText(txt, node.x, node.y + 1)
        }

        // Draw crisp label under taken Notables/Keystones when zoomed in
        if (
          (node.kind === 'keystone' || node.kind === 'notable' || isMatched) &&
          (node.taken || isMatched) &&
          scale >= 0.15
        ) {
          ctx.font = `600 ${Math.round(11 / scale)}px "Cinzel", serif`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'top'
          ctx.fillStyle = 'rgba(7, 7, 10, 0.86)'
          ctx.fillText(node.name, node.x + 2 / scale, node.y + r + 8 / scale)
          ctx.fillStyle = isMatched ? '#7ef0e8' : '#f2dfba'
          ctx.fillText(node.name, node.x, node.y + r + 6 / scale)
        }
      }
    }

    drawNodePass(false)
    drawNodePass(true)

    ctx.restore()
  }, [tree, nodeMap, matchedIds, hoveredNode, pinnedNode])

  // Keep drawRef synced & redraw whenever state or container size changes
  useEffect(() => {
    drawRef.current = draw
    draw()
  }, [draw, zoomPct])

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const ro = new ResizeObserver(() => draw())
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [draw])

  // Native non-passive wheel listener so cursor-centered zoom never logs passive warnings
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18
      const prev = camRef.current
      const nextScale = Math.max(0.018, Math.min(0.85, prev.scale * factor))
      const rect = wrap.getBoundingClientRect()
      const sx = e.clientX - rect.left - rect.width / 2
      const sy = e.clientY - rect.top - rect.height / 2
      const wx = prev.cx + sx / prev.scale
      const wy = prev.cy + sy / prev.scale
      camRef.current = {
        cx: wx - sx / nextScale,
        cy: wy - sy / nextScale,
        scale: nextScale
      }
      setZoomPct(Math.round(nextScale * 1000))
      drawRef.current()
    }
    wrap.addEventListener('wheel', onWheel, { passive: false })
    return () => wrap.removeEventListener('wheel', onWheel)
  }, [tree])

  const screenToWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const wrap = wrapRef.current
    if (!wrap) return { x: 0, y: 0 }
    const rect = wrap.getBoundingClientRect()
    const sx = clientX - rect.left
    const sy = clientY - rect.top
    const { cx, cy, scale } = camRef.current
    return {
      x: cx + (sx - rect.width / 2) / scale,
      y: cy + (sy - rect.height / 2) / scale
    }
  }

  const hitTestNode = (clientX: number, clientY: number): PassiveNodeView | null => {
    if (!tree) return null
    const { x, y } = screenToWorld(clientX, clientY)
    const { scale } = camRef.current
    const hitBonus = 10 / scale
    let best: PassiveNodeView | null = null
    let bestDist = Infinity
    for (const node of tree.nodes) {
      const r = NODE_RADIUS[node.kind] + hitBonus
      const dx = node.x - x
      const dy = node.y - y
      const d = Math.hypot(dx, dy)
      if (d <= r && d < bestDist) {
        best = node
        bestDist = d
      }
    }
    return best
  }

  const zoomBy = (factor: number, clientX?: number, clientY?: number): void => {
    const wrap = wrapRef.current
    const prev = camRef.current
    const nextScale = Math.max(0.018, Math.min(0.85, prev.scale * factor))
    if (wrap && clientX !== undefined && clientY !== undefined) {
      const rect = wrap.getBoundingClientRect()
      const sx = clientX - rect.left - rect.width / 2
      const sy = clientY - rect.top - rect.height / 2
      const wx = prev.cx + sx / prev.scale
      const wy = prev.cy + sy / prev.scale
      camRef.current = {
        cx: wx - sx / nextScale,
        cy: wy - sy / nextScale,
        scale: nextScale
      }
    } else {
      camRef.current = { ...prev, scale: nextScale }
    }
    setZoomPct(Math.round(nextScale * 1000))
    draw()
  }

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      cx: camRef.current.cx,
      cy: camRef.current.cy,
      moved: false
    }
    setDragging(true)
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX
      const dy = e.clientY - dragRef.current.startY
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true
      camRef.current = {
        ...camRef.current,
        cx: dragRef.current.cx - dx / camRef.current.scale,
        cy: dragRef.current.cy - dy / camRef.current.scale
      }
      draw()
      return
    }
    const hit = hitTestNode(e.clientX, e.clientY)
    setHoveredNode((prev) => (prev?.id === hit?.id ? prev : hit))
  }

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>): void => {
    const wasMoved = dragRef.current.moved
    dragRef.current.active = false
    setDragging(false)
    if (!wasMoved) {
      const hit = hitTestNode(e.clientX, e.clientY)
      setPinnedNode(hit)
    }
  }

  const jumpNextMatch = (): void => {
    if (matchedNodes.length === 0) return
    const idx = matchCursor % matchedNodes.length
    panToNode(matchedNodes[idx])
    setMatchCursor((idx + 1) % matchedNodes.length)
  }

  const handleRefreshGameData = async (): Promise<void> => {
    setRefreshingData(true)
    await poe2.invoke('gamedata:refresh').catch(() => undefined)
    setRefreshingData(false)
    const vm = await poe2.invoke('build:tree', entry.key, sheet.variantIndex, stepIndex).catch(() => null)
    if (vm) setTree(vm)
  }

  const inspectedNode = hoveredNode ?? pinnedNode
  const steps = tree?.steps ?? []
  const currentStepIdx = tree?.activeStepIndex ?? 0
  const currentStep = steps[currentStepIdx]
  const chooseStep=(index?:number)=>{setTrack(false);setStepIndex(index)}

  // Graceful fallback when tree405.json is not cached yet
  if (!loading && (!tree || tree.nodes.length === 0)) {
    const ps = sheet.passivesSummary
    return (
      <div className="codex-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="poe-card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="font-display" style={{ fontSize: '1.02em', color: 'var(--bronze-sheen)' }}>
            Passive Tree Graph Data Not Cached Yet
          </div>
          <div style={{ fontSize: '0.88em', color: 'var(--ink-dim)' }}>
            PoE2Grimoire needs Maxroll&apos;s <code style={{ color: 'var(--ink-bright)' }}>tree405.json</code> coordinates
            to draw the interactive canvas. Open the guide in the <strong>Guide</strong> tab (passive capture) or refresh
            game data directly.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void poe2.invoke('ui:tab', 'guide')}
            >
              Open Maxroll Guide to Load Tree Data
            </button>
            <button
              type="button"
              className="btn"
              disabled={refreshingData}
              onClick={() => void handleRefreshGameData()}
            >
              {refreshingData ? 'Refreshing Game Data…' : 'Refresh Game Data'}
            </button>
          </div>
        </div>

        <div className="poe-card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="poe-card-title">Passive Summary (Fallback List)</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <span className="pill pill-accent num">{ps.totalPoints} Passive Points</span>
            {ps.ascendancyPoints > 0 && (
              <span className="pill num">{ps.ascendancyPoints} Ascendancy</span>
            )}
            {ps.weaponSet1Points > 0 && (
              <span className="wset-badge set-1 num">Set I: {ps.weaponSet1Points}</span>
            )}
            {ps.weaponSet2Points > 0 && (
              <span className="wset-badge set-2 num">Set II: {ps.weaponSet2Points}</span>
            )}
            <span className="pill num" style={{ color: 'var(--attr-str)' }}>STR picks: {ps.attributePicks.str}</span>
            <span className="pill num" style={{ color: 'var(--attr-dex)' }}>DEX picks: {ps.attributePicks.dex}</span>
            <span className="pill num" style={{ color: 'var(--attr-int)' }}>INT picks: {ps.attributePicks.int}</span>
          </div>

          {ps.keystones.length > 0 && (
            <div>
              <div style={{ fontSize: '0.78em', color: 'var(--bronze-gilt)', marginBottom: 4 }}>Keystones</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {ps.keystones.map((k) => (
                  <span key={k} className="pill pill-accent">
                    ◆ {k}
                  </span>
                ))}
              </div>
            </div>
          )}

          {ps.notables.length > 0 && (
            <div>
              <div style={{ fontSize: '0.78em', color: 'var(--bronze-gilt)', marginBottom: 4 }}>
                Notables ({ps.notables.length})
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {ps.notables.map((n) => (
                  <span key={n} className="pill">
                    {n}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="tree-view">
      {/* Top Controls Bar */}
      <div className="tree-toolbar">
        <div className="tree-toolbar-group">
          <button className={'btn btn-sm '+(track?'btn-primary':'')} onClick={()=>setTrack(true)} title="Preview allocations for your estimated passive budget">Lv {level} · ~{budget} pts</button>
          <button className={'btn btn-sm '+(!track&&stepIndex===undefined?'btn-primary':'')} onClick={()=>chooseStep()}>Full tree</button>
          {track&&steps.length>0&&passiveStepAt(steps,level,entry.passiveBonus)===undefined&&<span>First step exceeds budget · full tree shown</span>}
        </div>
        <div className="tree-toolbar-group">
          {steps.length > 0 && (
            <>
              <button
                type="button"
                className="btn btn-sm"
                disabled={currentStepIdx <= 0}
                onClick={() => chooseStep(Math.max(0, currentStepIdx - 1))}
                title="Previous allocation step"
              >
                ◀
              </button>
              <select
                className="field-select"
                style={{ padding: '3px 7px', fontSize: '0.82em', maxWidth: 185 }}
                value={currentStepIdx}
                onChange={(e) => chooseStep(Number(e.target.value))}
                aria-label="Passive Allocation Step"
              >
                {steps.map((st) => (
                  <option key={st.index} value={st.index}>
                    {st.index + 1}/{steps.length}: {st.name} ({st.cumulativePoints} pts)
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm"
                disabled={currentStepIdx >= steps.length - 1}
                onClick={() => chooseStep(Math.min(steps.length - 1, currentStepIdx + 1))}
                title="Next allocation step"
              >
                ▶
              </button>
              {steps.length > 1 && (
                <input
                  type="range"
                  className="poe-range"
                  style={{ width: 92 }}
                  min={0}
                  max={steps.length - 1}
                  value={currentStepIdx}
                onChange={(e) => chooseStep(Number(e.target.value))}
                  aria-label="Scrub Passive Steps"
                />
              )}
            </>
          )}
        </div>

        <div className="tree-toolbar-group">
          <input
            type="search"
            className="field-input"
            style={{ width: 155, padding: '3px 8px', fontSize: '0.82em' }}
            placeholder="Search notables / stats…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setMatchCursor(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') jumpNextMatch()
            }}
          />
          {search.trim() && (
            <button
              type="button"
              className="btn btn-sm btn-primary num"
              disabled={matchedNodes.length === 0}
              onClick={jumpNextMatch}
            >
              {matchedNodes.length} hit{matchedNodes.length === 1 ? '' : 's'}
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={fitAllocatedOrTree}>
            Fit Tree
          </button>
          {tree?.ascendancyBounds && (
            <button type="button" className="btn btn-sm btn-primary" onClick={focusAscendancy}>
              {tree.ascendancyName ?? 'Ascendancy'}
            </button>
          )}
          <div className="segmented">
            <button type="button" onClick={() => zoomBy(1 / 1.25)} title="Zoom Out">
              −
            </button>
            <button type="button" onClick={fitAllocatedOrTree} className="num" title="Reset Zoom">
              {zoomPct}%
            </button>
            <button type="button" onClick={() => zoomBy(1.25)} title="Zoom In">
              +
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void poe2.invoke('companion:toggle', 'passives')}
            title="Toggle Live Passives Companion (P)"
          >
            <span className="kbd">P</span>
          </button>
        </div>
      </div>

      {/* Summary Metrics Strip */}
      {tree && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 6,
            padding: '5px 10px',
            background: 'rgba(9, 9, 13, 0.94)',
            borderBottom: '1px solid var(--bronze-dark)',
            fontSize: '0.78em'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="pill pill-accent num">{tree.totalPoints} Points</span>
            {tree.ascendancyPoints > 0 && (
              <span className="pill num">
                {tree.ascendancyName ?? 'Ascendancy'}: {tree.ascendancyPoints}
              </span>
            )}
            {tree.weaponSet1Ids.length > 0 && (
              <span className="wset-badge set-1 num">Set I: {tree.weaponSet1Ids.length}</span>
            )}
            {tree.weaponSet2Ids.length > 0 && (
              <span className="wset-badge set-2 num">Set II: {tree.weaponSet2Ids.length}</span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }} className="num">
            <span style={{ color: 'var(--attr-str)' }}>STR +{tree.attributeTotals.str * 5}</span>
            <span style={{ color: 'var(--attr-dex)' }}>DEX +{tree.attributeTotals.dex * 5}</span>
            <span style={{ color: 'var(--attr-int)' }}>INT +{tree.attributeTotals.int * 5}</span>
            {currentStep && currentStep.keyNodes.length > 0 && (
              <span style={{ color: 'var(--bronze-sheen)' }}>
                Step highlights: {currentStep.keyNodes.slice(0, 3).join(', ')}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Interactive HTML5 Canvas Stage (overlays mounted as siblings outside wrapRef so
          hovering, clicking, or scrolling .tree-inspector never fires canvas events) */}
      <div className="tree-stage">
        <div
          ref={wrapRef}
          className={`tree-canvas-wrap ${dragging ? 'dragging' : ''}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            dragRef.current.active = false
            setDragging(false)
            setHoveredNode(null)
          }}
          onDoubleClick={fitAllocatedOrTree}
        >
          <canvas ref={canvasRef} className="tree-canvas" />
        </div>

        {loading && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              background: 'rgba(7, 7, 10, 0.72)',
              color: 'var(--bronze-sheen)',
              zIndex: 12
            }}
          >
            Loading Passive Tree…
          </div>
        )}

        {/* Legend */}
        <div className="tree-legend">
          <span className="legend-swatch">
            <span className="legend-dot" style={{ background: '#e5c176' }} /> Allocated
          </span>
          <span className="legend-swatch">
            <span className="legend-dot" style={{ background: '#f0b84e' }} /> Weapon Set I
          </span>
          <span className="legend-swatch">
            <span className="legend-dot" style={{ background: '#4ecbf0' }} /> Weapon Set II
          </span>
          <span className="legend-swatch">
            <span className="legend-dot" style={{ background: '#d64545' }} /> STR
          </span>
          <span className="legend-swatch">
            <span className="legend-dot" style={{ background: '#52c468' }} /> DEX
          </span>
          <span className="legend-swatch">
            <span className="legend-dot" style={{ background: '#4e93f0' }} /> INT
          </span>
        </div>

        {/* Hover / Click Node Inspector (sibling of wrapRef — fully isolated from canvas mouse/wheel) */}
        {inspectedNode && (
          <div className="tree-inspector">
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
              <div>
                <div className="font-display" style={{ fontSize: '0.96em', color: 'var(--bronze-sheen)' }}>
                  {inspectedNode.name}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 3 }}>
                  <span className="pill" style={{ textTransform: 'capitalize' }}>
                    {inspectedNode.kind}
                  </span>
                  {inspectedNode.order !== undefined && (
                    <span className="pill pill-accent num">Order #{inspectedNode.order}</span>
                  )}
                  {inspectedNode.weaponSet === 1 && <span className="wset-badge set-1">Weapon Set I</span>}
                  {inspectedNode.weaponSet === 2 && <span className="wset-badge set-2">Weapon Set II</span>}
                  {inspectedNode.attributeChoice && (
                    <span
                      className="pill"
                      style={{
                        color: ATTR_HEX[inspectedNode.attributeChoice],
                        borderColor: ATTR_HEX[inspectedNode.attributeChoice]
                      }}
                    >
                      +5 {inspectedNode.attributeChoice.toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
              {pinnedNode && !hoveredNode && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setPinnedNode(null)}
                >
                  ✕
                </button>
              )}
            </div>

            {inspectedNode.jewelItem && (
              <div style={{ fontSize: '0.82em', color: '#52d6ce' }}>
                ◆ Socketed Jewel: <strong>{inspectedNode.jewelItem}</strong>
              </div>
            )}

            {inspectedNode.stats.length > 0 ? (
              <div className="selectable" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {inspectedNode.stats.map((s, i) => (
                  <div key={i} style={{ fontSize: '0.84em', color: '#9bb1ff', lineHeight: 1.32 }}>
                    {s}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: '0.8em', color: 'var(--ink-muted)' }}>
                {inspectedNode.attributeChoice
                  ? `Selectable attribute node (+5 ${inspectedNode.attributeChoice.toUpperCase()})`
                  : 'Travel node'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
