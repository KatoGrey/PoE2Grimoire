// Polls cheap user32 queries to detect whether Path of Exile 2 is running, whether PoE 2,
// Exiled Exchange 2, or PoE2Grimoire is foreground, and where PoE 2's window sits on screen.

import { EventEmitter } from 'node:events'
import type { GameStatus } from '@shared/types'
import { StreamTarget } from './game-target'
import { EE2_EXES, GAME_EXES, type Rect, type Win32 } from './win32'

export interface WatchStatus extends GameStatus {
  /** One of PoE2Grimoire's own windows is foreground (owned by the main process PID). */
  ownForeground: boolean
  /** Exiled Exchange 2 is foreground (kept target-active during Ctrl+D focus handoffs). */
  ee2Foreground: boolean
  /** Path of Exile 2 window in physical pixels; absent when not running or minimized. */
  gameRect?: Rect
}

export interface GameWatcherOptions {
  ownPid: number
  intervalMs?: number
  geForceNow?: boolean
  geForceNowBrowser?: boolean
}

const DEFAULT_INTERVAL_MS = 250

const GAME_EXE_SET = new Set(GAME_EXES.map((e) => e.toLowerCase()))
const EE2_EXE_SET = new Set(EE2_EXES.map((e) => e.toLowerCase()))

export function imageBasename(path: string | null): string {
  if (!path) return ''
  return path.slice(Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/')) + 1).toLowerCase()
}

export function isGameImage(path: string | null): boolean {
  const base = imageBasename(path)
  return base !== '' && GAME_EXE_SET.has(base)
}

export function isEe2Image(path: string | null): boolean {
  const base = imageBasename(path)
  return base !== '' && EE2_EXE_SET.has(base)
}

function roundRect(r: Rect): Rect {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height)
  }
}

function sameRect(a?: Rect, b?: Rect): boolean {
  if (!a || !b) return a === b
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function sameStatus(a: WatchStatus, b: WatchStatus): boolean {
  return (
    a.running === b.running &&
    a.cloud === b.cloud &&
    a.foreground === b.foreground &&
    a.ownForeground === b.ownForeground &&
    a.ee2Foreground === b.ee2Foreground &&
    sameRect(a.gameRect, b.gameRect)
  )
}

export class GameWatcher extends EventEmitter {
  private readonly win32: Win32
  private readonly ownPid: number
  private stream?: StreamTarget
  private geForceNowBrowser = false
  private readonly intervalMs: number
  private timer: ReturnType<typeof setInterval> | null = null
  private current: WatchStatus = {
    running: false,
    foreground: false,
    ownForeground: false,
    ee2Foreground: false
  }
  /** Fallback PoE 2 HWND recognized by executable image when FindWindowW misses it. */
  private imageHwnd = 0n
  private imagePid = 0
  // Resolve the game on the 250 ms poll. The 20 ms loops still verify the
  // current foreground handle and PID every time, including during alt-tab.
  private localWindow = 0n
  private localPid = 0
  /** Cached classification for the last foreground HWND/PID pair. */
  private lastFg = { hwnd: 0n, pid: 0, isGame: false, isEe2: false }

  constructor(win32: Win32, opts: GameWatcherOptions) {
    super()
    this.win32 = win32
    this.ownPid = opts.ownPid
    this.geForceNowBrowser = Boolean(opts.geForceNowBrowser)
    if (opts.geForceNow) this.stream = new StreamTarget(win32, { allowBrowser: this.geForceNowBrowser })
    this.intervalMs = opts.intervalMs ?? DEFAULT_INTERVAL_MS
  }

  start(): void {
    if (this.timer) return
    this.poll()
    this.timer = setInterval(() => this.poll(), this.intervalMs)
    this.timer.unref?.()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.stream?.clear()
  }

  status(): WatchStatus {
    return {
      ...this.current,
      ...(this.current.gameRect ? { gameRect: { ...this.current.gameRect } } : {})
    }
  }

  setGeForceNow(enabled: boolean, allowBrowser = this.geForceNowBrowser): void {
    const changed = enabled !== !!this.stream || allowBrowser !== this.geForceNowBrowser
    this.geForceNowBrowser = allowBrowser
    if (!changed) return
    if (!enabled) {
      this.stream = undefined
    } else if (!this.stream) {
      this.stream = new StreamTarget(this.win32, { allowBrowser })
    } else {
      this.stream.setAllowBrowser(allowBrowser)
    }
    this.poll()
  }

  setGeForceNowBrowser(allowBrowser: boolean): void {
    if (allowBrowser === this.geForceNowBrowser) return
    this.geForceNowBrowser = allowBrowser
    this.stream?.setAllowBrowser(allowBrowser)
    this.poll()
  }

  bindGeForceNow(): boolean {
    let bound = false
    try {
      bound = this.stream?.bind(this.ownPid) ?? false
    } catch {
      this.stream?.clear()
    }
    this.poll()
    return bound && this.current.cloud === 'bound'
  }

  unbindGeForceNow(): void {
    this.stream?.clear()
    this.poll()
  }

  private get streaming(): boolean {
    return this.current.cloud === 'detected' || this.current.cloud === 'bound'
  }

  /** Single verified Win32 check returning both foreground stream handle and browser flag. */
  streamTarget(): { hwnd: bigint; browser: boolean } {
    if (!this.streaming || !this.current.foreground) return { hwnd: 0n, browser: false }
    try {
      const active = this.stream?.confirmed(true)
      if (!active || !sameRect(active.rect, this.current.gameRect)) return { hwnd: 0n, browser: false }
      return { hwnd: active.hwnd, browser: Boolean(this.geForceNowBrowser && active.browser) }
    } catch {
      this.stream?.clear()
      return { hwnd: 0n, browser: false }
    }
  }

  /** Pass only the verified window to the reader, even if focus changes between calls. */
  streamHandle(): bigint {
    return this.streamTarget().hwnd
  }

  /** True only when the confirmed active foreground stream is a linked browser GeForce NOW window. */
  isBrowserStream(): boolean {
    return this.streamTarget().browser
  }

  /** Hotkeys and screen reads must not authorize a stale foreground or stream rectangle. */
  isGameForeground(): boolean {
    if (!this.current.foreground) return false
    if (this.streaming) return this.streamHandle() !== 0n
    try {
      const fg = this.win32.foregroundWindow()
      return fg !== 0n && fg === this.localWindow && this.localPid !== 0 &&
        this.win32.windowPid(fg) === this.localPid && !this.win32.isIconic(fg)
    } catch {
      return false
    }
  }

  /**
   * Synchronous foreground check for ClipboardWatcher: returns true when either Path of Exile 2
   * or Exiled Exchange 2 currently owns the foreground window, preventing missed Ctrl+D handoffs.
   */
  isClipboardTargetActive(): boolean {
    // GeForce NOW does not sync the remote game clipboard to this computer.
    if (this.streaming) return false
    try {
      const fg = this.win32.foregroundWindow()
      if (fg === 0n) return false
      const pid = this.win32.windowPid(fg)
      if (!pid || pid === this.ownPid) return false
      if (fg === this.localWindow) return pid === this.localPid
      const cls = this.classifyForeground(fg, pid)
      return cls.isGame || cls.isEe2
    } catch {
      return false
    }
  }

  /** Single polling step (also callable right after an intentional focus transition). */
  poll(): void {
    let next: WatchStatus
    try {
      next = this.read()
    } catch {
      this.stream?.clear()
      next = { running: false, foreground: false, ownForeground: false, ee2Foreground: false }
    }
    if (sameStatus(next, this.current)) return
    this.current = next
    this.emit('change', this.status())
  }

  /** Hand keyboard focus back to Path of Exile 2. False when not running, minimized, or denied. */
  focusGame(): boolean {
    try {
      const hwnd = this.streaming ? (this.stream?.confirmed(false)?.hwnd ?? 0n) : this.gameWindow()
      if (hwnd === 0n || this.win32.isIconic(hwnd)) return false
      return this.win32.setForeground(hwnd)
    } catch {
      return false
    }
  }

  private gameWindow(): bigint {
    const byClass = this.win32.findGameWindow()
    if (byClass !== 0n) return byClass
    if (this.imageHwnd !== 0n && this.win32.windowPid(this.imageHwnd) === this.imagePid) {
      return this.imageHwnd
    }
    this.imageHwnd = 0n
    this.imagePid = 0
    return 0n
  }

  private classifyForeground(hwnd: bigint, pid: number): { isGame: boolean; isEe2: boolean } {
    if (hwnd !== this.lastFg.hwnd || pid !== this.lastFg.pid) {
      const img = this.win32.processImage(pid)
      this.lastFg = {
        hwnd,
        pid,
        isGame: isGameImage(img),
        isEe2: isEe2Image(img)
      }
    }
    return { isGame: this.lastFg.isGame, isEe2: this.lastFg.isEe2 }
  }

  private read(): WatchStatus {
    const w = this.win32
    const fg = w.foregroundWindow()
    const fgPid = fg === 0n ? 0 : w.windowPid(fg)
    let gameHwnd = this.gameWindow()

    let fgIsGame = false
    let fgIsEe2 = false

    if (fg !== 0n) {
      if (gameHwnd !== 0n && fg === gameHwnd) {
        fgIsGame = true
      } else if (fgPid !== 0 && fgPid !== this.ownPid) {
        const cls = this.classifyForeground(fg, fgPid)
        fgIsGame = cls.isGame
        fgIsEe2 = cls.isEe2
        if (fgIsGame && gameHwnd === 0n) {
          this.imageHwnd = fg
          this.imagePid = fgPid
          gameHwnd = fg
        }
      }
    }

    this.localWindow = gameHwnd
    this.localPid = gameHwnd === 0n ? 0 : fg === gameHwnd ? fgPid : w.windowPid(gameHwnd)
    if (fgIsGame) this.stream?.clear()
    const stream = fgIsGame ? undefined : this.stream?.observe(fg, fgPid)
    if (stream && stream.kind !== 'candidate') {
      return {
        running: true,
        foreground: fg === stream.hwnd && !!stream.rect,
        ownForeground: fgPid === this.ownPid,
        ee2Foreground: false,
        cloud: stream.kind,
        ...(stream.rect ? { gameRect: stream.rect } : {})
      }
    }

    const running = gameHwnd !== 0n
    const status: WatchStatus = {
      running,
      foreground: fgIsGame,
      ownForeground: fgPid !== 0 && fgPid === this.ownPid,
      ee2Foreground: fgIsEe2,
      ...(stream ? { cloud: stream.kind } : {})
    }
    if (running && !w.isIconic(gameHwnd)) {
      const rect = w.windowRect(gameHwnd)
      if (rect && rect.width > 0 && rect.height > 0) {
        status.gameRect = roundRect(rect)
      }
    }
    return status
  }
}
