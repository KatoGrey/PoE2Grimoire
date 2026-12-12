import type { CompanionState, InlayHint, Poe2GearItem } from '@shared/poe2-types'
import { marketKey } from './market'

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
export type Box = Point & Size
export type TextLine = Box & { text: string }

export function tooltipStack(title: TextLine, lines: TextLine[]): number | undefined {
  const center = title.x + title.width / 2
  for (const line of lines) {
    if (line.y <= title.y || line.y > title.y + title.height * 6) continue
    if (Math.abs(line.x + line.width / 2 - center) > title.height * 7) continue
    const match = /^\s*stack\s*size\s*:?\s*(\d{1,5})\s*\/\s*(\d{1,5})\s*$/i.exec(line.text)
    if (match && Number(match[1]) > 0 && Number(match[1]) <= Number(match[2])) return Number(match[1])
  }
}

export function chooseTitle(lines: string[], known: { has(key: string): boolean }): string | undefined {
  for (const line of lines) {
    const key = marketKey(line)
    if (key.length >= 3 && known.has(key)) return key
  }
}

/** A cached hit must be usable by the same matcher when the cursor returns. */
export function readableTitle(area: Box, line: Box) {
  return line.width >= 6 && line.height >= 6 && line.width <= area.height * 0.65
}

/** Parse a whole stack label such as “12x Divine Orb”. Do not match fragments of prose. */
export function stackLabel(text: string) {
  const match = /^([1-9]\d{0,4}|[1-9]\d?,\d{3})\s*[x×]\s+(.+)$/i.exec(text.trim())
  if (match) return { stack: Number(match[1].replace(',', '')), name: match[2] }
}

type Kind = 'base' | 'unique' | 'other'
type Title = { line: TextLine; key: string; kind: Kind; distance: number; stack?: number }

export function nearestTitle(cursor: Point, lines: TextLine[], classify: (key: string) => Kind | undefined) {
  const titles: Title[] = []
  for (const line of lines) {
    const prefix = stackLabel(line.text)
    const key = marketKey(prefix?.name ?? line.text)
    if (key.length < 3) continue
    const kind = classify(key)
    if (!kind) continue
    const dx = Math.max(line.x - cursor.x, 0, cursor.x - line.x - line.width)
    const dy = Math.max(line.y - cursor.y, 0, cursor.y - line.y - line.height)
    titles.push({ line, key, kind, distance: dx * dx + dy * dy, stack: prefix?.stack })
  }
  titles.sort((a, b) => a.distance - b.distance)
  const [first, second] = titles
  if (!first || (second && second.distance === first.distance && second.key !== first.key)) return
  if (first.kind !== 'base') return first

  // Unique items show a two-line header. A unique elsewhere in the viewport
  // must never outrank a closer currency, skill or unrelated piece of gear.
  const base = first.line
  const center = base.x + base.width / 2
  const header = titles.find(({ kind, line }) => {
    if (kind !== 'unique') return false
    const gap = base.y - (line.y + line.height)
    const h = Math.max(line.height, base.height)
    return gap >= -0.15 * h && gap <= h && Math.abs(line.x + line.width / 2 - center) <= h
  })
  return header ?? first
}

export function gearTip(cloud: boolean) {
  return cloud ? 'Open Market to compare prices.' : 'Copy the item with Ctrl+C to compare its modifiers.'
}

export function buildHints(
  state: CompanionState,
  gear: Poe2GearItem[],
  cloud = false
): Map<string, InlayHint> {
  const hints = new Map<string, InlayHint>()
  const step = state.skillStep
  for (const group of step?.groups ?? []) {
    if (group.enabled === false) continue
    const gem = group.active
    hints.set(marketKey(gem.name), {
      name: gem.name,
      caption: step!.name + ' · Support order',
      icon: gem.icon,
      detail: group.note ?? (group.supports.length ? undefined : gem.description),
      links: group.supports.map((s, i) => ({ name: s.name, icon: s.icon, socket: i + 1 }))
    })
    group.supports.forEach((support, i) => {
      const key = marketKey(support.name)
      const link = hints.get(key) ?? {
        name: support.name,
        caption: step!.name + ' · Used by',
        icon: support.icon,
        links: []
      }
      link.links?.push({ name: gem.name, icon: gem.icon, socket: i + 1 })
      hints.set(key, link)
    })
  }
  for (const item of gear) {
    const key = marketKey(item.name)
    if (!key || hints.has(key)) continue
    const stats = [...item.priority.required, ...item.priority.optional].slice(0, 3).map((x) => x.label)
    hints.set(key, {
      name: item.name,
      caption: item.slotLabel + ' · Build target',
      icon: item.icon,
      detail: item.notes || stats.join(' · ') || gearTip(cloud)
    })
  }
  for (const node of state.passiveNextSteps ?? []) {
    const k = marketKey(node.name)
    if (!hints.has(k) && ['notable', 'keystone'].includes(node.kind))
      hints.set(k, {
        name: node.name,
        icon: node.icon,
        caption: 'Passive tree · Step ' + node.order,
        detail: node.stats.slice(0, 3).join(' · ') || 'On your upcoming path'
      })
  }
  return hints
}

export function intersection(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  }
}

export function inside(p: Point, r: Box): boolean {
  return p.x >= r.x && p.y >= r.y && p.x < r.x + r.width && p.y < r.y + r.height
}

// Pick the nearest available edge of the detected tooltip. The player's cursor has priority.
export function inlayPosition(cursor: Point, area: Box, size: Size, tooltip: Box, avoid: Box[] = [], preferred: 'left'|'right'|'auto' = 'auto'): Box {
  const width = Math.min(area.width, size.width),
    height = Math.min(area.height, size.height)
  const gap = Math.max(8, Math.round(area.height * 0.008))
  const y = tooltip.y,
    x = tooltip.x + (tooltip.width - width) / 2
  const candidates = [
    { x: tooltip.x + tooltip.width + gap, y },
    { x: tooltip.x - width - gap, y },
    { x, y: y - height - gap },
    { x, y: y + tooltip.height + gap },
    { x: cursor.x - width - 32, y: cursor.y + 28 },
    { x: cursor.x + 32, y: cursor.y + 28 },
    { x: area.x + gap, y },
    { x: area.x + area.width - width - gap, y }
  ]
  const fit = ({ x, y }: Point) => ({
    width,
    height,
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - width, x))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - height, y)))
  })
  const score = (b: Box) => {
    const overlap = [tooltip, ...avoid].reduce((sum, r) => {
      const a = intersection(b, r)
      return sum + a.width * a.height
    }, 0)
    // Prefer a monitor's saved side only for unobstructed candidates.
    const onSide = preferred === 'left' ? b.x + b.width <= tooltip.x
      : preferred === 'right' ? b.x >= tooltip.x + tooltip.width : false
    const preference = onSide && !overlap && !inside(cursor,b) ? area.width + area.height : 0
    return (inside(cursor, b) ? 1e9 : 0) + overlap * 30 - preference + Math.hypot(b.x + width / 2 - cursor.x, b.y - y)
  }
  return candidates.map(fit).sort((a, b) => score(a) - score(b))[0]
}

export function tooltipBounds(title: TextLine, area: Box, lines: TextLine[]): Box {
  const w = Math.max(
    title.width + 30,
    Math.min(area.height * 0.43, Math.max(title.height * 16, area.height * 0.26))
  )
  const cx = title.x + title.width / 2,
    top = title.y - title.height * 0.65
  const body = lines.filter(
    (l) => l.y > title.y && l.y < top + area.height * 0.57 && Math.abs(l.x + l.width / 2 - cx) < w * 0.38
  )
  const bottom = Math.max(top + 110, ...body.map((l) => l.y + l.height * 2))
  return intersection({ x: cx - w / 2, y: top, width: w, height: bottom - top }, area)
}
