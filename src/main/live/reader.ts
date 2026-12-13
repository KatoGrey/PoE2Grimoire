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
const autoReady = 'Auto hover · Ready'
const snapshotLifetime = 45000
const anchorMoveHidePx = 8
const dwellSettlePx = 6
const dwellRetriggerPx = 14
type Panel = 'skills' | 'passives'
type Keys = ReturnType<SnapshotPort['keys']>
type Pending = { point?: Point; viewport: boolean; dwell?: boolean; discarded?: boolean; at: number }

export interface AutoHoverConfig {
  enabled: boolean
  dwellMs: number
  busy?: boolean | (() => boolean)
}

// Supports both v0.5.0 manual/panel snapshot paths (Shift+F8, Alt tap, G/P) and
// hands-free dwell mode without re-scanning the same cursor spot in a loop.
export class HoverReader {
  private child?: ChildProcessWithoutNullStreams
  private idleTimer?: NodeJS.Timeout
  private interval?: NodeJS.Timeout
  private held = false
  private keys: Keys = { skills: false, cancel: false }
  private pending?: Pending
  private anchor?: Point
  private settlePoint?: Point
  private settleAt = 0
  private lastDwellAnchor?: Point
  private altTap?: { game: Box; stream: bigint; browser: boolean }
  private game?: Box
  private stream = 0n
  private streamBrowser = false
  private panel?: Panel
  private hits: SnapshotHit[] = []
  private active?: SnapshotHit
  private expires = 0
  private helperFailed = false

  constructor(
    private path: string,
    private inspectHeld: () => boolean,
    private cursor: () => Point | undefined,
    private hide: () => void,
    private accept: (p: Point, lines: TextLine[]) => void,
    private status: (text: string) => void,
    private port?: SnapshotPort,
    private autoHover?: () => AutoHoverConfig
  ) {}

  private readyStatus() {
    return this.autoHover?.().enabled ? autoReady : ready
  }

  private isAutoBusy(auto?: AutoHoverConfig) {
    if (!auto) return false
    return typeof auto.busy === 'function' ? auto.busy() : Boolean(auto.busy)
  }

  start() {
    if (this.interval) return
    this.helperFailed = false
    this.status(this.readyStatus())
    this.held = this.inspectHeld()
    if (this.port) this.keys = { ...this.port.keys() }
    this.interval = setInterval(() => this.poll(), 20)
  }

  private streamInfo(): { hwnd: bigint; browser: boolean } | undefined {
    if (!this.port?.cloud?.()) return { hwnd: 0n, browser: false }
    if (this.port.stream) {
      const info = this.port.stream()
      return info.hwnd > 0n ? info : undefined
    }
    const hwnd = this.port.hwnd?.()
    if (!hwnd || hwnd <= 0n) return undefined
    return { hwnd, browser: !!this.port.cloudBrowser?.() }
  }

  private formatCommand(command: string, stream: bigint, browser: boolean) {
    if (!stream) return command
    return (browser ? 'stream-browser ' : 'stream ') + stream + ' ' + command
  }

  private resetSettle() {
    this.settlePoint = undefined
    this.settleAt = 0
  }

  /** Logically cancel an active hover / in-flight non-viewport read without killing TooltipReader.exe or wiping lastDwellAnchor. */
  private cancelInteraction() {
    this.resetSettle()
    this.altTap = undefined
    if (this.pending && !this.pending.viewport) this.pending.discarded = true
    if (this.anchor || this.active) this.hide()
    this.anchor = undefined
    this.active = undefined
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
    const auto = this.autoHover?.()
    const dwellActive = Boolean(auto?.enabled && !this.helperFailed)

    if (
      !dwellActive &&
      !panel &&
      !tooltip &&
      !altDown &&
      !this.altTap &&
      !this.game &&
      !this.pending &&
      !this.anchor
    )
      return
    const game = this.port?.game()
    const streamTarget = this.streamInfo()
    const stream = streamTarget?.hwnd
    const browserStream = streamTarget?.browser ?? false

    // Window lost focus, moved/resized, or stream authorization changed: hard reset.
    if (
      (this.port && !game) ||
      stream === undefined ||
      (this.game && (!sameBox(this.game, game) || this.stream !== stream || this.streamBrowser !== browserStream))
    ) {
      this.resetSettle()
      this.lastDwellAnchor = undefined
      if (this.game || this.pending || this.anchor || this.altTap) this.clear()
      return
    }

    // Cancel key/click (Esc, Enter, Tab, LMB, RMB):
    // For active viewport snapshots or delayed viewport reads, full clear() kills any pending delay.
    // For lightweight non-viewport dwell/local reads, logically discard in-flight OCR so we never
    // kill and respawn TooltipReader.exe on routine mouse clicks, and preserve lastDwellAnchor.
    if (keys?.cancel) {
      if (this.panel || this.hits.length || this.expires || this.pending?.viewport) {
        this.clear()
      } else {
        this.cancelInteraction()
      }
      return
    }

    // If a dwell read is in flight and user holds a modifier/click (e.g. Ctrl/Alt/drag),
    // discard it logically without killing TooltipReader.exe or wiping lastDwellAnchor.
    if (this.pending?.dwell && this.isAutoBusy(auto)) {
      this.cancelInteraction()
      return
    }

    // An Alt chord (especially Alt+Tab) must not fire a read on its first key.
    // Require the same approved window from key-down until an unmodified release.
    if (
      keys?.inspectBlocked ||
      keys?.skills ||
      keys?.passives ||
      tooltip ||
      (this.altTap &&
        (stream !== this.altTap.stream ||
          browserStream !== this.altTap.browser ||
          !sameBox(this.altTap.game, game)))
    ) {
      this.altTap = undefined
    } else if (altDown && game) {
      this.altTap = { game: { ...game }, stream, browser: browserStream }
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
      this.helperFailed = true
      this.clear(true)
      this.status('Reader timed out')
      return
    }
    if (this.expires && now >= this.expires) this.clear()

    const p = pressed || this.anchor || this.hits.length || dwellActive ? this.cursor() : undefined
    if (this.anchor && (!p || Math.hypot(this.anchor.x - p.x, this.anchor.y - p.y) > anchorMoveHidePx)) {
      this.hide()
      this.anchor = undefined
      if (this.pending && !this.pending.viewport) this.pending.discarded = true
    }

    if (pressed && (panel || p)) {
      // Explicit user action clears any prior latched failure so the user can retry.
      this.helperFailed = false
      const viewport = !!(this.port && (panel || tooltip))
      let command = 'read'
      if (viewport && game && this.port) {
        const bounds = this.port.toPhysical(game)
        const args = [bounds.x, bounds.y, bounds.width, bounds.height].map(Math.round)
        if (!args.every(Number.isSafeInteger) || args[2] < 1 || args[3] < 1) return
        const delay = panel ? Math.max(0, Math.min(1400, Math.round(this.port.delay ?? 180))) :
          stream ? Math.max(0,Math.min(1000,Math.round(this.port.streamDelay ?? 0))) : 0
        command = ['viewport', ...args, delay].join(' ')
      }
      // A new manual request supersedes an older one. Terminating the helper
      // also cancels any outstanding panel-open delay before capture.
      if (this.pending) this.release()
      if (this.anchor || this.active) this.hide()
      this.resetSettle()
      this.active = undefined
      this.anchor = !panel && p ? { ...p } : undefined
      if (!panel && p) this.lastDwellAnchor = { ...p }
      if (viewport) {
        this.hits = []
        this.expires = 0
        this.status('Reading labels…')
      }
      if (panel) this.panel = panel
      this.game = game && { ...game }
      this.stream = stream
      this.streamBrowser = browserStream
      command = this.formatCommand(command, stream, browserStream)
      this.pending = { at: now, point: this.anchor, viewport }
      this.helper().stdin.write(command + '\n')
      return
    }

    if (!this.anchor && !this.pending) {
      if (this.expires) this.hover(p)
      else this.game = undefined
    }

    // Hands-free dwell mode: trigger one single cursor-local read once pointer settles.
    if (dwellActive && !this.pending && !this.active) {
      if (!p || this.isAutoBusy(auto)) {
        this.resetSettle()
        return
      }
      if (
        this.lastDwellAnchor &&
        Math.hypot(p.x - this.lastDwellAnchor.x, p.y - this.lastDwellAnchor.y) > dwellRetriggerPx
      ) {
        this.lastDwellAnchor = undefined
      }
      if (
        !this.settlePoint ||
        Math.hypot(p.x - this.settlePoint.x, p.y - this.settlePoint.y) > dwellSettlePx
      ) {
        this.settlePoint = { ...p }
        this.settleAt = now
        return
      }
      const dwellMs = Math.max(150, Math.min(800, Math.round(auto!.dwellMs)))
      if (now - this.settleAt < dwellMs) return
      if (
        this.lastDwellAnchor &&
        Math.hypot(p.x - this.lastDwellAnchor.x, p.y - this.lastDwellAnchor.y) <= dwellRetriggerPx
      )
        return
      this.anchor = { ...p }
      this.lastDwellAnchor = { ...p }
      this.resetSettle()
      this.game = game && { ...game }
      this.stream = stream
      this.streamBrowser = browserStream
      const command = this.formatCommand('read', stream, browserStream)
      this.pending = { at: now, point: this.anchor, viewport: false, dwell: true }
      this.helper().stdin.write(command + '\n')
    } else if (!auto?.enabled) {
      this.resetSettle()
      this.lastDwellAnchor = undefined
    } else if (this.active) {
      this.resetSettle()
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
    else if (this.port.onCachedHit) this.port.onCachedHit(p, hit.physical)
    else this.accept(p, [hit.physical])
  }

  private receive(raw: string) {
    const request = this.pending
    this.pending = undefined
    if (this.child) {
      this.cancelIdleRelease()
      this.idleTimer = setTimeout(() => {
        this.idleTimer = undefined
        if (!this.pending) this.release()
      }, 90_000)
      this.idleTimer.unref?.()
    }
    if (!request || request.discarded) return
    if (request.dwell && this.isAutoBusy(this.autoHover?.())) {
      this.anchor = undefined
      return
    }
    const currentStream = this.streamInfo()
    if (
      this.port &&
      (!this.game ||
        !sameBox(this.game, this.port.game()) ||
        !currentStream ||
        this.stream !== currentStream.hwnd ||
        this.streamBrowser !== currentStream.browser)
    ) {
      this.clear()
      return
    }
    if (this.port?.keys().cancel) {
      if (request.viewport || this.panel || this.hits.length || this.expires) this.clear()
      else this.cancelInteraction()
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
    if (latest && point && this.anchor === point && Math.hypot(latest.x - point.x, latest.y - point.y) <= anchorMoveHidePx) {
      const nearby = request.viewport && this.port && this.game ? tooltipLines(this.port, this.game, point, lines) : lines
      this.accept(point, nearby)
      if (!request.dwell) this.port?.onRead?.(point, {
        lines: lines.length, nearby: nearby.length, hits: request.viewport ? this.hits.length : 0,
        elapsed: Math.max(0,Date.now()-request.at), stream: this.stream !== 0n
      })
    } else {
      this.anchor = undefined
      this.hover(latest)
    }
  }

  private cancelIdleRelease() {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = undefined
  }

  private helper() {
    this.cancelIdleRelease()
    if (this.child) return this.child
    const child = spawn(this.path, [], { windowsHide: true })
    this.child = child
    const fail = () => {
      if (this.child !== child) return
      this.helperFailed = true
      this.release()
      this.clear(true)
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
    this.cancelIdleRelease()
    const child = this.child
    this.child = undefined
    child?.kill()
  }

  clear(keepStatus = false) {
    this.altTap = undefined
    if (this.pending) this.release()
    this.pending = undefined
    this.anchor = undefined
    this.resetSettle()
    this.lastDwellAnchor = undefined
    this.active = undefined
    this.hits = []
    this.panel = undefined
    this.game = undefined
    this.stream = 0n
    this.streamBrowser = false
    this.expires = 0
    this.hide()
    if (this.interval) {
      // The separate panel watcher can close a panel just before we poll the
      // closing key. Sample its current state so it cannot open a new scan.
      if (this.port) this.keys = { ...this.port.keys() }
      this.held = this.inspectHeld()
      if (!keepStatus && !this.helperFailed) this.status(this.readyStatus())
    }
  }

  stop() {
    clearInterval(this.interval)
    this.interval = undefined
    this.clear()
    this.release()
  }
}
