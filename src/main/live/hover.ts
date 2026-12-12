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

export function buildHints(state: CompanionState, gear: Poe2GearItem[]): Map<string, InlayHint> {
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
      detail: item.notes || stats.join(' · ') || 'Copy the item with Ctrl+C to compare its modifiers.'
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
export function inlayPosition(cursor: Point, area: Box, size: Size, tooltip: Box, avoid: Box[] = []): Box {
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
    return (inside(cursor, b) ? 1e9 : 0) + overlap * 30 + Math.hypot(b.x + width / 2 - cursor.x, b.y - y)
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
