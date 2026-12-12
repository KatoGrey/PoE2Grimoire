import type { PassiveTreeViewModel, PassiveNodeView as Node } from '@shared/poe2-types'
import type { passiveRoute } from '@shared/passive-route'

export type Camera = { x: number; y: number; z: number }
export type Route = ReturnType<typeof passiveRoute>
export function fit(nodes: Node[], w: number, h: number, margin = 260): Camera {
  if (!nodes.length) return { x: 0, y: 0, z: 0.045 }
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity
  for (const p of nodes) {
    x0 = Math.min(x0, p.x)
    x1 = Math.max(x1, p.x)
    y0 = Math.min(y0, p.y)
    y1 = Math.max(y1, p.y)
  }
  return {
    x: (x1 + x0) / 2,
    y: (y1 + y0) / 2,
    z: Math.max(0.001, Math.min(0.64, w / (x1 - x0 + margin * 2), h / (y1 - y0 + margin * 2)))
  }
}
const sizes = {
  small: 24,
  ascendancy: 31,
  notable: 39,
  mastery: 36,
  keystone: 55,
  jewel: 40,
  classStart: 66,
  ascendancyStart: 64
}
export const radius = (n: Node, z: number) => Math.max(n.taken ? 3 : 1.35, sizes[n.kind] * z)
export function locate(nodes: Node[], cam: Camera, dx: number, dy: number) {
  const x = cam.x + dx / cam.z,
    y = cam.y + dy / cam.z
  let best: Node | undefined,
    d = Infinity
  for (const p of nodes) {
    const delta = Math.hypot(p.x - x, p.y - y) * cam.z
    if (delta < d && delta < Math.max(6, radius(p, cam.z) + 3)) {
      best = p
      d = delta
    }
  }
  return best
}
function context(canvas: HTMLCanvasElement) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = window.devicePixelRatio || 1
  if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr)
  if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr)
  const c = canvas.getContext('2d')!
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, w, h)
  c.lineCap = 'round'
  return { c, w, h }
}
const sheets = new Map<string, HTMLImageElement>()
function tile(c: CanvasRenderingContext2D, n: Node, x: number, y: number, r: number, refresh: () => void) {
  const match = n.icon?.match(
    /^(https:\/\/assets-ng\.maxroll\.gg\/poe2planner\/game\/items\/[\w.-]+\.webp\?tiles=\d+)#tile=(\d+)$/
  )
  if (!match) return
  const [, url, i] = match
  let img = sheets.get(url)
  if (!img) {
    img = new Image()
    sheets.set(url, img)
    img.referrerPolicy = 'no-referrer'
    img.src = url
  }
  if (!img.complete) {
    img.onload = refresh
    return
  }
  if (!img.naturalWidth) return
  const side = img.naturalWidth / 16
  c.save()
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.clip()
  c.drawImage(img, (+i % 16) * side, Math.floor(+i / 16) * side, side, side, x - r, y - r, 2 * r, 2 * r)
  c.restore()
}
function ring(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, t: number) {
  c.strokeStyle = color
  c.lineWidth = t
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.stroke()
}
const attr = { str: '#ff7772', dex: '#66d59c', int: '#86bbff' }
const gold = '#ffcf72',
  cyan = '#74efd8'
const setColor = (s?: 1 | 2) => (s === 1 ? '#ff9670' : s === 2 ? '#8bd4ff' : undefined)
export function drawMap(
  canvas: HTMLCanvasElement,
  mini: HTMLCanvasElement | null,
  cam: Camera,
  tree: PassiveTreeViewModel,
  route: Route,
  nodes: Node[],
  focus: number | undefined,
  matches: Set<number>,
  refresh: () => void
) {
  const { c, w, h } = context(canvas)
  const { z } = cam
  const px = (x: number) => w / 2 + (x - cam.x) * z,
    py = (y: number) => h / 2 + (y - cam.y) * z
  const include = new Set(nodes.map((n) => n.id))
  const path = new Map<string, Path2D>()
  for (const e of tree.edges) {
    if (!include.has(e.from) || !include.has(e.to)) continue
    const a = route.byId.get(e.from)!,
      b = route.byId.get(e.to)!
    const x = px(a.x),
      y = py(a.y),
      u = px(b.x),
      v = py(b.y)
    if (Math.max(x, u) < -120 || Math.max(y, v) < -120 || Math.min(x, u) > w + 120 || Math.min(y, v) > h + 120)
      continue
    const progress = route.done.has(a.id) && route.done.has(b.id)
    const future = e.taken || (route.pointById.has(a.id) && route.pointById.has(b.id))
    const color = progress ? (setColor(e.weaponSet) ?? gold) : future ? '#609fac' : '#4b4645'
    const p = path.get(color) ?? new Path2D()
    path.set(color, p)
    if (e.curved) {
      const cx = px(e.groupX!),
        cy = py(e.groupY!),
        r = z * e.radius!,
        a = e.startAngle!
      p.moveTo(cx + r * Math.cos(a), cy + r * Math.sin(a))
      p.arc(cx, cy, r, a, e.endAngle!)
    } else {
      p.moveTo(x, y)
      p.lineTo(u, v)
    }
  }
  for (const color of ['#4b4645', '#609fac', gold, '#ff9670', '#8bd4ff']) {
    const p = path.get(color)
    if (!p) continue
    const on = color !== '#4b4645'
    const t = Math.max(on ? 1.9 : 0.65, (on ? 10 : 7) * z)
    c.strokeStyle = on ? color + '44' : '#18171b'
    c.lineWidth = t + (on ? 4 : 2)
    c.stroke(p)
    c.strokeStyle = color
    c.lineWidth = t
    c.stroke(p)
    if (z > 0.18) {
      c.strokeStyle = on ? '#ffffde80' : '#8c78644d'
      c.lineWidth = t * 0.32
      c.stroke(p)
    }
  }
  const labels: { x: number; y: number; r: number; title: string; color: string; priority: number }[] = []
  for (const n of nodes) {
    const { id } = n
    const x = px(n.x),
      y = py(n.y)
    if (x < -60 || x > w + 60 || y < -60 || y > h + 60) continue
    const r = radius(n, z),
      now = route.current?.id === id,
      next = route.next?.id === id
    const planned = route.pointById.has(id),
      on = route.done.has(id)
    const match = matches.has(id),
      selected = focus === id
    const special = ['keystone', 'notable', 'jewel', 'classStart', 'ascendancyStart'].includes(n.kind)
    const color = on ? (setColor(n.weaponSet) ?? gold) : planned ? '#7cbacc' : special ? '#9b8159' : '#685d50'
    if (now || next || selected || match || ((on || special) && r > 7)) {
      const halo = c.createRadialGradient(x, y, r * 0.7, x, y, r * 2 + 7)
      halo.addColorStop(0, now ? gold : next ? cyan : match ? '#9adeff' : color + (on ? '99' : '3a'))
      halo.addColorStop(1, 'transparent')
      c.fillStyle = halo
      c.fillRect(x - r * 2 - 7, y - r * 2 - 7, r * 4 + 14, r * 4 + 14)
    }
    c.fillStyle = r < 4 ? color : '#100f11'
    c.beginPath()
    c.arc(x, y, r, 0, Math.PI * 2)
    c.fill()
    if (r >= 4) {
      c.globalAlpha = planned || selected || match ? 1 : special ? 0.78 : 0.5
      tile(c, n, x, y, r - 1, refresh)
      c.globalAlpha = 1
      ring(c, x, y, r, color, Math.min(3, Math.max(1, r * 0.13)))
      if (r > 8) {
        c.beginPath()
        c.arc(x, y, r + 0.4, 3.45, 5.6)
        c.strokeStyle = planned ? '#ffefbc' : '#baa17d'
        c.lineWidth = 1.15
        c.stroke()
        if (special) ring(c, x, y, r + 3, color, 1)
        if (n.attributeChoice) ring(c, x, y, r - 2, attr[n.attributeChoice], 1.8)
      }
    }
    if (selected || match || now || next)
      ring(c, x, y, r + 5, selected ? '#fff' : match ? '#97c8ff' : next ? cyan : gold, 2)
    if (now || next || selected || match || (special && z > 0.23)) {
      const title = now ? (route.confirmed ? 'MY MARK' : 'HERE') : next ? 'NEXT' : n.name
      labels.push({
        x,
        y,
        r,
        title,
        color: next ? cyan : now ? gold : planned ? '#fae0aa' : '#d3bf9c',
        priority: now ? 5 : next ? 4 : selected ? 3 : match ? 2 : planned ? 1 : 0
      })
    }
  }
  const boxes: { x: number; y: number; w: number }[] = []
  for (const a of labels.sort((u, v) => v.priority - u.priority)) {
    const tag = a.priority >= 4
    c.font = (tag ? 'bold 11px' : '600 13px') + ' "Alegreya Sans", sans-serif'
    const width = Math.ceil(c.measureText(a.title).width) + 14
    const x = Math.round(a.x - width / 2),
      y = Math.round(a.priority === 4 ? a.y + a.r + 10 : a.y - a.r - 29)
    if (
      x < 1 ||
      x + width > w ||
      y < 0 ||
      y + 19 > h ||
      boxes.some((b) => Math.abs(y - b.y) < 22 && x < b.x + b.w + 4 && x + width > b.x - 4)
    )
      continue
    boxes.push({ x, y, w: width })
    c.fillStyle = tag ? a.color : '#09090def'
    c.fillRect(x, y, width, 19)
    c.fillStyle = tag ? '#131017' : a.color
    c.textAlign = 'center'
    c.fillText(a.title, x + width / 2, y + 13)
  }
  if (!mini) return cam
  const m = context(mini)
  const view = fit(nodes, m.w, m.h, 480)
  const mx = (x: number) => m.w / 2 + (x - view.x) * view.z,
    my = (y: number) => m.h / 2 + (y - view.y) * view.z
  for (const n of nodes) {
    const on = route.done.has(n.id),
      r = on || n.taken ? 1.8 : 0.8
    m.c.fillStyle = on ? gold : n.taken ? '#67c8d9' : '#615852'
    m.c.fillRect(mx(n.x) - r / 2, my(n.y) - r / 2, r, r)
  }
  const rw = (w / z) * view.z,
    rh = (h / z) * view.z
  m.c.strokeStyle = cyan
  m.c.fillStyle = '#76efce1a'
  m.c.lineWidth = 1
  m.c.fillRect(mx(cam.x) - rw / 2, my(cam.y) - rh / 2, rw, rh)
  m.c.strokeRect(mx(cam.x) - rw / 2, my(cam.y) - rh / 2, rw, rh)
  if (route.current && include.has(route.current.id))
    ring(m.c, mx(route.current.x), my(route.current.y), 2.6, gold, 1.5)
  return view
}
