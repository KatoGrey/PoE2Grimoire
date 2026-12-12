import type { BubblePayload } from './poe2-types'
import type { Rect } from './ipc'

export function fullBounds(display: Rect, game?: Rect): Rect {
  if (!game) return { ...display }
  const x = Math.max(display.x, game.x),
    y = Math.max(display.y, game.y)
  const width = Math.min(display.x + display.width, game.x + game.width) - x
  const height = Math.min(display.y + display.height, game.y + game.height) - y
  return width >= 620 && height >= 440 ? { x, y, width, height } : { ...display }
}

export function checkHistory(history: BubblePayload[], payload: BubblePayload): BubblePayload[] {
  if (payload.source === 'hover') return history
  if (history.some((h) => h.id === payload.id)) return history.map((h) => (h.id === payload.id ? payload : h))
  return [payload, ...history].slice(0, 40)
}

export function officialTrade(raw: string): boolean {
  try {
    const u = new URL(raw)
    return (
      u.origin === 'https://www.pathofexile.com' &&
      !u.username &&
      !u.password &&
      !u.hash &&
      !u.search &&
      /^\/trade2\/search\/poe2\/[\p{L}\p{N} _.'()-]{1,100}(?:\/[A-Za-z0-9_-]{1,80})?\/?$/u.test(
        decodeURIComponent(u.pathname)
      ) &&
      !/%2f|%5c/i.test(u.pathname)
    )
  } catch {
    return false
  }
}

export interface Holding {
  name: string
  count: number
}
export function watchQuotes<T extends { id: string }>(
  pin: { league: string; category: string; watch: string[] },
  data?: { league: string; type: string; rows: T[] }
): T[] {
  if (!data || data.league !== pin.league || data.type !== pin.category) return []
  const rows = new Map(data.rows.map((r) => [r.id, r]))
  return pin.watch.flatMap((id) => rows.get(id) ?? []).slice(0, 6)
}
export function inventoryValue(inventory: Holding[], prices: { name: string; value: number }[]) {
  const rates = new Map(prices.map((p) => [p.name.toLowerCase(), p.value]))
  let total = 0,
    missing = 0
  for (const h of inventory) {
    const rate = rates.get(h.name.toLowerCase())
    if (!rate || !Number.isFinite(rate) || rate < 0) missing++
    else total += h.count * rate
  }
  return { total, missing }
}

export function searchTerms(items: string[]): string {
  const terms = Array.from(new Set(items.map((s) => s.trim().replace(/["\r\n]/g, '')).filter(Boolean)))
  const query = terms.map((s) => s.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')).join('|')
  return query && query.length <= 48 ? '"' + query + '"' : ''
}
