import { BrowserWindow, screen, type Rectangle } from 'electron'
import { fitHudHeight, hudPosition } from '@shared/layout'
import type { Settings } from '@shared/types'
import { deliverClicksWithoutActivating, type NoActivateHook } from '../no-activate'
import { isShots } from '../paths'
import { isQuitting, loadRenderer, lockNavigation, preloadPath, targetDisplay } from './codex'

/**
 * Apply click-through state to an Electron BrowserWindow without ever passing an explicit
 * `undefined` options object (which can fail Electron native gin argument conversion).
 */
export function applyHudIgnoreMouseEvents(
  win: Pick<BrowserWindow, 'setIgnoreMouseEvents'>,
  ignore: boolean
): void {
  if (ignore) {
    win.setIgnoreMouseEvents(true, { forward: false })
  } else {
    win.setIgnoreMouseEvents(false)
  }
}

/**
 * Glance HUD window: pins drawn over Path of Exile 2. Click-through while locked; holding the
 * peek key (or unlocking in Settings) makes it draggable/clickable without stealing game focus.
 */
export class HudWindow {
  readonly win: BrowserWindow
  private cssHeight = 120
  private maxHeight = 0
  private sentRoom = 0
  private placing = false
  private last: { settings: Settings; gameRect?: Rectangle } | null = null
  private locked = true
  private interactive = false
  private noActivate: NoActivateHook | null = null
  private dragAt = 0
  private static readonly DRAG_GRACE_MS = 1500
  zoomBase = 1
  private scale = 1

  constructor(
    settings: Settings,
    private readonly onMoved: (b: Rectangle, byPlayer: boolean) => void
  ) {
    this.win = new BrowserWindow({
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      roundedCorners: false,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      fullscreenable: false,
      title: 'PoE2Grimoire HUD',
      width: settings.hud.width,
      height: 120,
      webPreferences: {
        preload: preloadPath(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false,
        offscreen: isShots() ? { useSharedTexture: false } : false
      }
    })
    this.win.setMenu(null)
    if (!isShots()) {
      this.noActivate = deliverClicksWithoutActivating(this.win.getNativeWindowHandle(), {
        always: true,
        passive: () => true
      })
    }
    lockNavigation(this.win)
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.setLocked(settings.hud.locked)
    this.win.on('will-move', () => this.willMove())
    this.win.on('moved', () => this.moved())
    this.scale = settings.hud.scale
    this.win.webContents.on('did-finish-load', () => {
      this.win.webContents.setZoomFactor(this.zoomBase * this.scale)
    })
    this.win.on('close', (e) => {
      if (!isQuitting()) {
        e.preventDefault()
        this.hide()
      }
    })
    loadRenderer(this.win, 'hud')
  }

  unhook(): void {
    this.noActivate?.restore()
    this.noActivate = null
  }

  setLocked(locked: boolean): void {
    this.locked = locked
    this.applyMouse()
  }

  setInteractive(on: boolean): void {
    if (this.interactive === on || this.win.isDestroyed()) return
    this.interactive = on
    this.applyMouse()
  }

  get isInteractive(): boolean {
    return this.interactive
  }

  get isLocked(): boolean {
    return this.locked
  }

  get visible(): boolean {
    return !this.win.isDestroyed() && this.win.isVisible()
  }

  private applyMouse(): void {
    if (this.win.isDestroyed()) return
    const ignore = this.locked && !this.interactive
    applyHudIgnoreMouseEvents(this.win, ignore)
  }

  private get windowHeight(): number {
    return Math.max(40, Math.min(2400, Math.round(this.cssHeight * this.zoomBase * this.scale)))
  }

  private moved(): void {
    if (this.placing) return
    const b = this.win.getBounds()
    const byPlayer = this.dragging()
    this.dragAt = 0
    if (this.last && byPlayer) {
      const s = this.last.settings
      this.last = {
        ...this.last,
        settings: { ...s, hud: { ...s.hud, x: b.x, y: b.y, anchor: 'custom' } }
      }
      this.place(this.last.settings, this.last.gameRect)
    }
    this.onMoved(b, byPlayer)
  }

  private willMove(): void {
    if (this.mayDrag || this.dragging()) this.dragAt = Date.now()
  }

  private get mayDrag(): boolean {
    return !this.locked || this.interactive
  }

  private dragging(): boolean {
    return this.mayDrag || (this.dragAt > 0 && Date.now() - this.dragAt < HudWindow.DRAG_GRACE_MS)
  }

  place(settings: Settings, gameRectPx?: Rectangle): void {
    if (this.win.isDestroyed()) return
    this.last = { settings, gameRect: gameRectPx }
    const area = targetDisplay(settings, gameRectPx).workArea
    const scale = settings.hud.scale
    this.scale = scale
    if (!this.win.webContents.isLoading()) {
      this.win.webContents.setZoomFactor(this.zoomBase * scale)
    }
    const width = Math.round(settings.hud.width * scale * this.zoomBase)
    const want = this.windowHeight
    let { x, y } = hudPosition(
      area,
      settings.hud.anchor,
      { width, height: Math.min(want, area.height) },
      { x: settings.hud.x, y: settings.hud.y }
    )
    const displays = screen.getAllDisplays()
    const onScreen = displays.some((d) => {
      const a = d.workArea
      return x >= a.x - width / 2 && x <= a.x + a.width - width / 2 && y >= a.y && y <= a.y + a.height - 40
    })
    if (!onScreen) {
      ;({ x, y } = hudPosition(area, 'left', { width, height: Math.min(want, area.height) }))
    }
    const mid = x + width / 2
    const home =
      displays.find(
        (d) =>
          mid >= d.workArea.x &&
          mid < d.workArea.x + d.workArea.width &&
          y >= d.workArea.y &&
          y < d.workArea.y + d.workArea.height
      )?.workArea ?? area
    const fit = fitHudHeight(home, y, want)
    this.maxHeight = fit.max
    const b = { x: Math.round(x), y: fit.y, width, height: fit.height }
    this.placing = true
    try {
      this.win.setBounds(b)
      this.win.setBounds(b)
    } finally {
      this.placing = false
    }
    this.publishRoom()
  }

  private publishRoom(): void {
    const room = this.room
    if (room === this.sentRoom) return
    this.sentRoom = room
    this.send('p:hudRoom', room)
  }

  setContentHeight(cssHeight: number): number {
    const h = Math.max(20, Math.round(cssHeight))
    if (h !== this.cssHeight && !this.win.isDestroyed()) {
      this.cssHeight = h
      if (this.last) this.place(this.last.settings, this.last.gameRect)
      else this.win.setBounds({ ...this.win.getBounds(), height: this.windowHeight })
    }
    return this.room
  }

  get room(): number {
    const max = this.maxHeight || 2400
    return Math.floor(max / (this.zoomBase * this.scale))
  }

  show(): void {
    if (this.win.isDestroyed() || this.win.isVisible()) return
    this.win.showInactive()
    this.bumpTop()
  }

  bumpTop(): void {
    if (this.win.isDestroyed() || !this.win.isVisible()) return
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.moveTop()
  }

  hide(): void {
    this.setInteractive(false)
    if (!this.win.isDestroyed() && this.win.isVisible()) this.win.hide()
  }

  send(channel: string, payload: unknown): void {
    if (!this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.send(channel, payload)
    }
  }
}
