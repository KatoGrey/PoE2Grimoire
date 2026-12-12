import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Box, Point, TextLine } from './hover'
import {
  labelAt,
  parseLines,
  sameBox,
  snapshotHits,
  tooltipLines,
  type SnapshotHit,
  type SnapshotPort
} from './snapshot'

const ready = 'Ready · Shift+F8'
const snapshotLifetime = 45000
type Panel = 'skills' | 'passives'
type Keys = ReturnType<SnapshotPort['keys']>
type Pending = { point?: Point; viewport: boolean; at: number }

// A manual key edge is the only path to a native request. Pointer polling only
// consults previously recognized text rectangles. There is no capture queue.
export class HoverReader {
  private child?: ChildProcessWithoutNullStreams
  private interval?: NodeJS.Timeout
  private held = false
  private keys: Keys = { skills: false, cancel: false }
  private pending?: Pending
  private anchor?: Point
  private altTap?: { game: Box; stream: bigint }
  private game?: Box
  private stream = 0n
  private panel?: Panel
  private hits: SnapshotHit[] = []
  private active?: SnapshotHit
  private expires = 0

  constructor(
    private path: string,
    private inspectHeld: () => boolean,
    private cursor: () => Point | undefined,
    private hide: () => void,
    private accept: (p: Point, lines: TextLine[]) => void,
    private status: (text: string) => void,
    private port?: SnapshotPort
  ) {}

  start() {
    if (this.interval) return
    this.status(ready)
    this.held = this.inspectHeld()
    if (this.port) this.keys = { ...this.port.keys() }
    this.interval = setInterval(() => this.poll(), 20)
  }

  private streamHandle() {
    if (!this.port?.cloud?.()) return 0n
    const hwnd = this.port.hwnd?.()
    return hwnd && hwnd > 0n ? hwnd : undefined
  }

  private poll() {
    const held = this.inspectHeld()
    const tooltip = held && !this.held
    this.held = held
    const keys = this.port?.keys()
    const panel = keys?.modified
      ? undefined
      : keys?.skills && !this.keys.skills
        ? 'skills'
        : keys?.passives && !this.keys.passives
          ? 'passives'
          : undefined
    const altDown = keys?.inspect && !this.keys.inspect
    if (keys) this.keys = { ...keys }

    if (!panel && !tooltip && !altDown && !this.altTap && !this.game && !this.pending && !this.anchor) return
    const game = this.port?.game()
    const stream = this.streamHandle()
    if (
      keys?.cancel ||
      (this.port && !game) ||
      stream === undefined ||
      (this.game && (!sameBox(this.game, game) || this.stream !== stream))
    ) {
      if (this.game || this.pending || this.anchor || this.altTap) this.clear()
      return
    }
    // An Alt chord (especially Alt+Tab) must not fire a read on its first key.
    // Require the same approved window from key-down until an unmodified release.
    if (
      keys?.inspectBlocked ||
      keys?.skills ||
      keys?.passives ||
      tooltip ||
      (this.altTap && (stream !== this.altTap.stream || !sameBox(this.altTap.game, game)))
    ) {
      this.altTap = undefined
    } else if (altDown && game) {
      this.altTap = { game: { ...game }, stream }
    }
    const local = this.altTap && !keys?.inspect
    if (local) this.altTap = undefined
    const pressed = panel || tooltip || local
    if (panel && panel === this.panel) {
      this.clear()
      return
    }
    const now = Date.now()
    if (this.pending && now - this.pending.at > 6000) {
      this.clear()
      this.status('Reader timed out')
      return
    }
    if (this.expires && now >= this.expires) this.clear()

    const p = pressed || this.anchor || this.hits.length ? this.cursor() : undefined
    if (this.anchor && (!p || Math.hypot(this.anchor.x - p.x, this.anchor.y - p.y) > 7)) {
      this.hide()
      this.anchor = undefined
    }

    if (pressed && (panel || p)) {
      const viewport = !!(this.port && (panel || tooltip))
      let command = 'read'
      if (viewport && game && this.port) {
        const bounds = this.port.toPhysical(game)
        const args = [bounds.x, bounds.y, bounds.width, bounds.height].map(Math.round)
        if (!args.every(Number.isSafeInteger) || args[2] < 1 || args[3] < 1) return
        const delay = panel ? Math.max(0, Math.min(1400, Math.round(this.port.delay ?? 180))) : 0
        command = ['viewport', ...args, delay].join(' ')
      }
      // A new manual request supersedes an older one. Terminating the helper
      // also cancels any outstanding panel-open delay before capture.
      if (this.pending) this.release()
      if (this.anchor || this.active) this.hide()
      this.active = undefined
      this.anchor = !panel && p ? { ...p } : undefined
      if (viewport) {
        this.hits = []
        this.expires = 0
        this.status('Reading labels…')
      }
      if (panel) this.panel = panel
      this.game = game && { ...game }
      this.stream = stream
      if (stream) command = 'stream ' + stream + ' ' + command
      this.pending = { at: now, point: this.anchor, viewport }
      this.helper().stdin.write(command + '\n')
      return
    }
    if (!this.anchor && !this.pending) {
      if (!this.expires) this.game = undefined
      else this.hover(p)
    }
  }

  private hover(p?: Point) {
    if (!this.port || !this.game) return
    const hit = p && labelAt(this.hits, p, this.game)
    if (this.active === hit) return
    if (this.active) this.hide()
    this.active = hit
    if (!hit || !p) return
    if (this.port.onLabel) this.port.onLabel(p, hit.label)
    else this.accept(p, [hit.physical])
  }

  private receive(raw: string) {
    const request = this.pending
    this.pending = undefined
    if (!request) return
    if (
      this.port &&
      (!this.game ||
        !sameBox(this.game, this.port.game()) ||
        this.stream !== this.streamHandle() ||
        this.port.keys().cancel)
    ) {
      this.clear()
      return
    }
    const lines = parseLines(raw)
    const latest = this.cursor()
    if (request.viewport && this.port && this.game) {
      this.hits = snapshotHits(this.port, this.game, lines)
      this.expires = Date.now() + snapshotLifetime
      this.status('Hover · ' + this.hits.length + (this.hits.length === 1 ? ' label' : ' labels'))
    }
    const point = request.point
    if (latest && point && this.anchor === point && Math.hypot(latest.x - point.x, latest.y - point.y) <= 7) {
      this.accept(
        point,
        request.viewport && this.port && this.game ? tooltipLines(this.port, this.game, point, lines) : lines
      )
    } else {
      this.anchor = undefined
      this.hover(latest)
    }
  }

  private helper() {
    if (this.child) return this.child
    const child = spawn(this.path, [], { windowsHide: true })
    this.child = child
    const fail = () => {
      if (this.child !== child) return
      this.release()
      this.clear()
      this.status('Reader unavailable · check English OCR')
    }
    child.on('error', fail)
    child.on('exit', fail)
    child.stdin.on('error', fail)
    child.stderr.resume()
    createInterface({ input: child.stdout }).on('line', (raw) => {
      if (this.child === child) this.receive(raw)
    })
    return child
  }

  private release() {
    const child = this.child
    this.child = undefined
    child?.kill()
  }

  clear() {
    this.altTap = undefined
    if (this.pending) this.release()
    this.pending = undefined
    this.anchor = undefined
    this.active = undefined
    this.hits = []
    this.panel = undefined
    this.game = undefined
    this.stream = 0n
    this.expires = 0
    this.hide()
    if (this.interval) {
      // The separate panel watcher can close a panel just before we poll the
      // closing key. Sample its current state so it cannot open a new scan.
      if (this.port) this.keys = { ...this.port.keys() }
      this.held = this.inspectHeld()
      this.status(ready)
    }
  }

  stop() {
    clearInterval(this.interval)
    this.interval = undefined
    this.clear()
    this.release()
  }
}
