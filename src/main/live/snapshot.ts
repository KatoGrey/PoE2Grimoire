import { inside, intersection, stackLabel, readableTitle, type Box, type Point, type TextLine } from './hover'

export interface SnapshotPort {
  /** Foreground game bounds in DIPs. Undefined while unavailable. */
  game: () => Box | undefined
  /** Only true for a confirmed active or explicitly bound stream. */
  cloud?: () => boolean
  /** Only true when the confirmed stream is an explicitly linked browser GeForce NOW window. */
  cloudBrowser?: () => boolean
  hwnd?: () => bigint
  /** Combined single-call stream handle + browser flag to avoid redundant Win32 FFI checks. */
  stream?: () => { hwnd: bigint; browser: boolean }
  keys: () => {
    skills: boolean
    passives?: boolean
    cancel: boolean
    inspect?: boolean
    /** Sample raw key states even when another modifier suppresses the action. */
    modified?: boolean
    inspectBlocked?: boolean
  }
  toPhysical: (dip: Box) => Box
  toDip: (physical: Box) => Box
  known: (text: string) => boolean
  avoid?: () => Box[]
  /** Both arguments use DIPs. Legacy accept() receives physical OCR rectangles. */
  onLabel?: (cursor: Point, line: TextLine) => void
  /** Receives the cached physical OCR rectangle so callers know it is a cached single-line hover. */
  onCachedHit?: (cursor: Point, line: TextLine) => void
  /** Time for a manually opened game panel to appear, in milliseconds. */
  delay?: number
  streamDelay?: number
  onRead?: (point:Point, info:{lines:number;nearby:number;hits:number;elapsed:number;stream:boolean})=>void
}

export interface SnapshotHit {
  physical: TextLine
  label: TextLine
}

export function sameBox(a: Box, b?: Box): boolean {
  return !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

export function parseLines(raw: string): TextLine[] {
  try {
    const lines: unknown = JSON.parse(raw)
    if (Array.isArray(lines))
      return lines.filter(
        (l) =>
          l &&
          typeof l.text === 'string' &&
          l.text.length >= 3 &&
          l.text.length <= 90 &&
          [l.x, l.y, l.width, l.height].every(Number.isSafeInteger) &&
          l.width > 0 &&
          l.height > 0
      )
  } catch {
    /* Ignore malformed or truncated helper output. */
  }
  return []
}

function overlaps(a: Box, b: Box) {
  const overlap = intersection(a, b)
  return overlap.width > 0 && overlap.height > 0
}

function displayLine(port: SnapshotPort, game: Box, line: TextLine): TextLine {
  const { x, y, width, height } = line
  return { ...intersection(game, port.toDip({ x, y, width, height })), text: line.text }
}

/** Keep only the recognized names and their locations. Discard other OCR text. */
export function snapshotHits(port: SnapshotPort, game: Box, lines: TextLine[]): SnapshotHit[] {
  const avoid = port.avoid?.() ?? []
  const hits: SnapshotHit[] = []
  for (const line of lines) {
    const label = displayLine(port, game, line)
    if (!readableTitle(game, label) || avoid.some((box) => overlaps(label, box))) continue
    const name = label.text.trim()
    // Loot labels may include a stack prefix. Never search prose for a partial name.
    const stripped = stackLabel(name)?.name
    const text = stripped ?? name
    if (port.known(text)) hits.push({ physical: line, label: { ...label, text } })
  }
  return hits
}

/** Prefer direct hits. Only allow a small, height-relative margin around the text. */
export function labelAt(hits: SnapshotHit[], cursor: Point, game: Box): SnapshotHit | undefined {
  if (!inside(cursor, game)) return
  let closest: SnapshotHit | undefined
  let distance = Infinity
  for (const hit of hits) {
    const line = hit.label
    const dx = Math.max(line.x - cursor.x, 0, cursor.x - line.x - line.width)
    const dy = Math.max(line.y - cursor.y, 0, cursor.y - line.y - line.height)
    const gap = dx * dx + dy * dy
    if (gap > Math.min(8, line.height * 0.33) ** 2) continue
    if (gap < distance) {
      distance = gap
      closest = hit
    } else if (gap === distance && closest?.label.text !== line.text) closest = undefined
  }
  return closest
}

/** Shift+F8 should still send only the old cursor-local neighborhood to tooltip matching. */
export function tooltipLines(port: SnapshotPort, game: Box, point: Point, lines: TextLine[]) {
  const reach = game.height * 0.61
  const up = game.height * 0.78
  const bounds = { x: point.x - reach, y: point.y - up, width: reach * 2, height: up + reach / 2 }
  const avoid = port.avoid?.() ?? []
  return lines.filter((line) => {
    const label = displayLine(port, game, line)
    return overlaps(label, bounds) && !avoid.some((box) => overlaps(label, box))
  })
}
