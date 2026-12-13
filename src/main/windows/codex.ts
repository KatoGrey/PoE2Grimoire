import { BrowserWindow, screen, type Display, type Rectangle } from 'electron'
import { join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { RendererPage } from '@shared/ipc'
import { panelRect, widePanelRect } from '@shared/layout'
import { fullBounds } from '@shared/workspace'
import type { CodexMode, Settings } from '@shared/types'
import { deliverClicksWithoutActivating, type NoActivateHook } from '../no-activate'
import { isShots, mainDir } from '../paths'
import { iconPath } from '../tray'

/** Set once the app is genuinely quitting; until then, closing a window simply hides it. */
let quitting = false
export function markQuitting(): void {
  quitting = true
}
export const isQuitting = (): boolean => quitting

export interface CodexCallbacks {
  onCloseRequested(): void
  onFocusChange(focused: boolean): void
  onMovedOrResized(bounds: Rectangle): void
  onClosed(): void
}

export const preloadPath = (): string => join(mainDir, '../preload/index.cjs')

export function rendererUrl(
  page: RendererPage,
  query: Record<string, string> = {}
): { url?: string; file?: string; query: Record<string, string> } {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) {
    const qs = new URLSearchParams(query).toString()
    return { url: `${dev}/${page}.html${qs ? `?${qs}` : ''}`, query }
  }
  return { file: join(mainDir, `../renderer/${page}.html`), query }
}

/** True only for PoE2Grimoire's own renderer pages (Vite dev server or bundled renderer HTML). */
export function isOwnRendererUrl(url: string): boolean {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) return url.startsWith(dev.replace(/\/$/, '') + '/')
  if (!url.startsWith('file:')) return false
  try {
    const p = resolve(fileURLToPath(url.split(/[?#]/)[0])).toLowerCase()
    const root = resolve(join(mainDir, '../renderer')).toLowerCase()
    const rootPrefix = root.endsWith(sep) ? root : root + sep
    return p.startsWith(rootPrefix)
  } catch {
    return false
  }
}

/** Lock our own renderer windows so dropped links, files, or popups can never hijack them. */
export function lockNavigation(win: BrowserWindow): void {
  const wc = win.webContents
  wc.on('will-navigate', (e, url) => {
    if (!isOwnRendererUrl(url)) e.preventDefault()
  })
  wc.on('will-redirect', (e, url) => {
    if (!isOwnRendererUrl(url)) e.preventDefault()
  })
  wc.setWindowOpenHandler(() => ({ action: 'deny' }))
  wc.on('will-attach-webview', (e) => e.preventDefault())
}

export function loadRenderer(
  win: BrowserWindow,
  page: RendererPage,
  query: Record<string, string> = {}
): void {
  const target = rendererUrl(page, query)
  if (target.url) void win.loadURL(target.url)
  else void win.loadFile(target.file!, { query })
}

/** Display holding Path of Exile 2 (or primary display when PoE 2 is not running). */
export function gameDisplay(gameRectPx?: Rectangle): Display {
  if (gameRectPx && gameRectPx.width > 0) {
    const dip = screen.screenToDipRect(null, gameRectPx)
    return screen.getDisplayMatching(dip)
  }
  return screen.getPrimaryDisplay()
}

/** Display the overlay should dock onto: chosen display in Settings, else PoE 2's display. */
export function targetDisplay(settings: Settings, gameRectPx?: Rectangle): Display {
  if (settings.display !== 'auto') {
    const chosen = screen.getAllDisplays().find((d) => String(d.id) === settings.display)
    if (chosen) return chosen
  }
  return gameDisplay(gameRectPx)
}

/**
 * Main Codex window: frameless transparent Wraeclast shell that works either as a docked
 * always-on-top overlay over Path of Exile 2 or as a standalone movable window on a side monitor.
 */
export class CodexWindow {
  readonly win: BrowserWindow
  private mode: CodexMode
  private wide = false
  private expanded = false
  private passive = false
  private clickThrough = false
  private noActivate: NoActivateHook | null = null

  constructor(settings: Settings, private readonly cb: CodexCallbacks) {
    this.mode = settings.mode
    const shots = isShots()
    const icon = iconPath('icon.ico') ?? iconPath('icon.png')
    this.win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      roundedCorners: false,
      resizable: false,
      maximizable: false,
      minimizable: true,
      fullscreenable: false,
      skipTaskbar: settings.mode === 'overlay',
      title: 'PoE2Grimoire',
      ...(icon ? { icon } : {}),
      width: settings.panelWidth,
      height: 900,
      webPreferences: {
        preload: preloadPath(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: !isShots(),
        offscreen: shots ? { useSharedTexture: false } : false
      }
    })
    this.win.setMenu(null)
    lockNavigation(this.win)
    if (!shots) {
      this.noActivate = deliverClicksWithoutActivating(this.win.getNativeWindowHandle(), {
        always: false,
        passive: () => this.passive
      })
    }
    this.win.on('focus', () => this.cb.onFocusChange(true))
    this.win.on('blur', () => this.cb.onFocusChange(false))
    this.win.on('moved', () => this.cb.onMovedOrResized(this.win.getBounds()))
    this.win.on('resized', () => this.cb.onMovedOrResized(this.win.getBounds()))
    this.win.on('close', (e) => {
      if (!quitting) {
        e.preventDefault()
        this.cb.onCloseRequested()
      }
    })
    this.win.on('closed', () => this.cb.onClosed())
    this.win.webContents.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return
      const k = input.key.toLowerCase()
      if ((input.control || input.meta) && (k === 'r' || (input.shift && k === 'i')) && !process.env.ELECTRON_RENDERER_URL) {
        e.preventDefault()
      }
    })
    loadRenderer(this.win, 'codex')
  }

  get currentMode(): CodexMode {
    return this.mode
  }

  get fullscreen():boolean { return this.expanded }

  setFullscreen(on:boolean, settings:Settings, gameRectPx?:Rectangle):void {
    this.expanded=on
    this.wide=false
    this.applyMode(settings,gameRectPx)
  }

  get isWide(): boolean {
    return this.wide
  }

  get canBePassive(): boolean {
    return Boolean(this.noActivate)
  }

  get isPassive(): boolean {
    return this.passive
  }

  isVisible(): boolean {
    return !this.win.isDestroyed() && this.win.isVisible()
  }

  overlayBounds(settings: Settings, gameRectPx?: Rectangle): Rectangle {
    const display = targetDisplay(settings, gameRectPx)
    if(this.expanded) {
      const game = gameRectPx && settings.display==='auto' ? screen.screenToDipRect(null,gameRectPx) : undefined
      return fullBounds(display.bounds,game)
    }
    const area = display.workArea
    const opts = {
      width: settings.panelWidth,
      dock: settings.dock,
      gapTop: settings.panelGapTop,
      gapBottom: settings.panelGapBottom
    }
    return this.wide ? widePanelRect(area, opts) : panelRect(area, opts)
  }

  /** Temporarily widen the docked overlay (e.g. for interactive Passive Tree canvas). */
  setWide(on: boolean, settings: Settings, gameRectPx?: Rectangle): boolean {
    if (this.mode !== 'overlay' || this.expanded) on = false
    if (this.wide === on) return false
    this.wide = on
    if (!isShots() && !this.win.isDestroyed()) {
      this.setBoundsTwice(this.overlayBounds(settings, gameRectPx))
    }
    return true
  }

  windowBounds(settings: Settings): Rectangle {
    const b = settings.windowBounds
    if (b) {
      const d = screen.getDisplayMatching(b)
      const a = d.workArea
      const width = Math.min(b.width, a.width)
      const height = Math.min(b.height, a.height)
      const x = Math.min(Math.max(b.x, a.x), a.x + a.width - width)
      const y = Math.min(Math.max(b.y, a.y), a.y + a.height - height)
      return { x, y, width, height }
    }
    const others = screen.getAllDisplays().filter((d) => d.id !== screen.getPrimaryDisplay().id)
    const side = others.sort((a, b) => b.workArea.height - a.workArea.height)[0]
    const a = (side ?? screen.getPrimaryDisplay()).workArea
    const width = Math.min(900, a.width)
    const height = Math.min(Math.round(a.height * 0.9), 1500)
    return {
      x: Math.round(a.x + (a.width - width) / 2),
      y: Math.round(a.y + (a.height - height) / 2),
      width,
      height
    }
  }

  applyMode(settings: Settings, gameRectPx?: Rectangle): void {
    this.mode = this.expanded ? 'overlay' : settings.mode
    if (this.mode !== 'overlay') this.wide = false
    if (this.mode === 'overlay') {
      this.win.setSkipTaskbar(true)
      this.win.setAlwaysOnTop(true, 'screen-saver')
      this.setBoundsTwice(this.overlayBounds(settings, gameRectPx))
    } else {
      this.win.setAlwaysOnTop(false)
      this.win.setSkipTaskbar(false)
      this.setBoundsTwice(this.windowBounds(settings))
    }
  }

  redock(settings: Settings, gameRectPx?: Rectangle): void {
    if (this.mode === 'overlay') this.setBoundsTwice(this.overlayBounds(settings, gameRectPx))
  }

  setPassive(on: boolean): void {
    if (!this.noActivate) on = false
    if (this.win.isDestroyed() || this.passive === on) return
    this.passive = on
    this.win.setFocusable(!on)
    if (this.mode === 'overlay') this.win.setSkipTaskbar(true)
  }

  unhook(): void {
    this.setPassive(false)
    this.noActivate?.restore()
    this.noActivate = null
  }

  show(focus: boolean): void {
    if (this.mode === 'overlay') {
      this.win.setAlwaysOnTop(true, 'screen-saver')
      this.win.moveTop()
    }
    if (focus && !this.passive) {
      this.win.show()
      this.win.focus()
      this.win.webContents.focus()
    } else {
      this.win.showInactive()
    }
  }

  hide(): void {
    this.win.hide()
  }

  bumpTop(): void {
    if (this.mode === 'overlay' && !this.win.isDestroyed() && this.win.isVisible()) {
      this.win.setAlwaysOnTop(true, 'screen-saver')
      this.win.moveTop()
    }
  }

  setOpacity(o: number): void {
    if (!this.win.isDestroyed() && Math.abs(this.win.getOpacity() - o) > 0.01) {
      this.win.setOpacity(o)
    }
  }

  setClickThrough(on: boolean): void {
    if (this.win.isDestroyed() || this.clickThrough === on) return
    this.clickThrough = on
    this.win.setIgnoreMouseEvents(on)
  }

  setBounds(b: Partial<Rectangle>): void {
    const cur = this.win.getBounds()
    this.win.setBounds({ ...cur, ...b })
  }

  private setBoundsTwice(b: Rectangle): void {
    this.win.setBounds(b)
    this.win.setBounds(b)
  }

  send(channel: string, payload: unknown): void {
    if (!this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.send(channel, payload)
    }
  }
}
