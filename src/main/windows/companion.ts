/**
 * Live Skills (G) & Passive Tree (P) Companion window: docks cleanly beside Path of Exile 2's
 * in-game panels on the game display using noactivate64.dll so clicking gem checkboxes, step
 * switchers, or mode tabs never steals focus or audio from PoE 2.
 */
import { BrowserWindow, screen, type Rectangle } from 'electron'
import { intersection } from '../live/hover'
import type { Settings } from '@shared/types'
import { deliverClicksWithoutActivating, type NoActivateHook } from '../no-activate'
import { isShots } from '../paths'
import { isQuitting, loadRenderer, lockNavigation, preloadPath, targetDisplay } from './codex'

export interface CompanionPlacementOptions {
  side: 'right' | 'left'
  x?: number
  y?: number
  margin?: number
}

/** Pure docked bounds calculator for CompanionWindow inside a display work area (DIPs). */
export function companionBounds(
  area: Rectangle,
  size: { width: number; height: number },
  opts: CompanionPlacementOptions
): Rectangle {
  const margin = opts.margin ?? 24
  const width = Math.min(Math.round(size.width), area.width)
  const height = Math.min(Math.round(size.height), area.height)
  const maxX = area.x + Math.max(0, area.width - width)
  const maxY = area.y + Math.max(0, area.height - height)

  let x: number
  let y: number

  if (opts.x !== undefined && opts.y !== undefined && Number.isFinite(opts.x) && Number.isFinite(opts.y)) {
    x = opts.x
    y = opts.y
  } else {
    x = opts.side === 'left' ? area.x + margin : area.x + area.width - width - margin
    const verticalOffset = Math.max(margin, Math.round((area.height - height) * 0.35))
    y = area.y + verticalOffset
  }

  return {
    x: Math.round(Math.max(area.x, Math.min(x, maxX))),
    y: Math.round(Math.max(area.y, Math.min(y, maxY))),
    width,
    height
  }
}

export function companionRoom(height: number, scale: number): number {
  return Math.min(760, Math.max(1, Math.floor(height / (Number.isFinite(scale) && scale>0 ? scale : 1))))
}

export class CompanionWindow {
  private room=760
  readonly win: BrowserWindow
  private css = { width: 370, height: 540 }
  private scale = 1
  private placing = false
  private noActivate: NoActivateHook | null = null
  private last: { settings: Settings; gameRect?: Rectangle } | null = null

  constructor(
    settings: Settings,
    private readonly onMoved: (pos: { x: number; y: number }) => void
  ) {
    this.scale = settings.companion.scale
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
      title: 'PoE2Grimoire Companion',
      width: this.css.width,
      height: this.css.height,
      webPreferences: {
        preload: preloadPath(),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: !isShots(),
        offscreen: isShots() ? { useSharedTexture: false } : false
      }
    })
    this.win.setMenu(null)
    lockNavigation(this.win)
    if (!isShots()) {
      this.noActivate = deliverClicksWithoutActivating(this.win.getNativeWindowHandle(), {
        always: true,
        passive: () => true
      })
    }
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.webContents.on('did-finish-load', () => {
      this.win.webContents.setZoomFactor(this.scale)
    })
    this.win.on('moved', () => {
      if (this.placing || this.win.isDestroyed()) return
      const b = this.win.getBounds()
      this.onMoved({ x: b.x, y: b.y })
    })
    this.win.on('close', (e) => {
      if (!isQuitting()) {
        e.preventDefault()
        this.hide()
      }
    })
    loadRenderer(this.win, 'companion')
  }

  private get scaledSize(): { width: number; height: number } {
    return {
      width: Math.round(this.css.width * this.scale),
      height: Math.round(this.css.height * this.scale)
    }
  }

  configure(settings: Settings, gameRectPx?: Rectangle): void {
    this.scale = settings.companion.scale
    this.last = { settings, gameRect: gameRectPx }
    if (!this.win.isDestroyed() && !this.win.webContents.isLoading()) {
      this.win.webContents.setZoomFactor(this.scale)
    }
    this.place(settings, gameRectPx)
  }

  place(settings: Settings, gameRectPx?: Rectangle): void {
    if (this.win.isDestroyed()) return
    this.last = { settings, gameRect: gameRectPx }
    const display = targetDisplay(settings, gameRectPx).workArea
    const game = settings.inlay.adaptive && gameRectPx && intersection(screen.screenToDipRect(null,gameRectPx),display)
    const area = game && game.width >= this.scaledSize.width && game.height >= 300 ? game : display
    const room = companionRoom(area.height,this.scale)
    if(room!==this.room) {
      this.room=room
      this.send('p:companion:room',room)
    }
    const rect = companionBounds(area, this.scaledSize, {
      side: settings.companion.side,
      x: settings.companion.x,
      y: settings.companion.y
    })
    // Leave the native right-side skills pane visible. Manual dragging wins.
    if (area === game && settings.companion.x === undefined && settings.companion.side === 'right') {
      const panel = Math.round(Math.min(area.width * .45, area.height * .48))
      rect.x = Math.max(area.x, rect.x - panel)
    }
    this.placing = true
    try {
      this.win.setBounds(rect)
      this.win.setBounds(rect)
    } finally {
      this.placing = false
    }
  }

  setContentSize(width: number, height: number): void {
    // A first placement can predate the renderer listener.
    this.send('p:companion:room',this.room)
    const w = Math.max(260, Math.min(560, Math.round(width)))
    const h = Math.max(120, Math.min(960, Math.round(height)))
    if (w === this.css.width && h === this.css.height) return
    this.css = { width: w, height: h }
    if (this.last && !this.win.isDestroyed()) {
      this.place(this.last.settings, this.last.gameRect)
    }
  }

  show(settings: Settings, gameRectPx?: Rectangle): void {
    if (this.win.isDestroyed()) return
    this.configure(settings, gameRectPx)
    if (!this.win.isVisible()) this.win.showInactive()
    this.bumpTop()
  }

  bumpTop(): void {
    if (this.win.isDestroyed() || !this.win.isVisible()) return
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.moveTop()
  }

  hide(): void {
    if (!this.win.isDestroyed() && this.win.isVisible()) this.win.hide()
  }

  get visible(): boolean {
    return !this.win.isDestroyed() && this.win.isVisible()
  }

  unhook(): void {
    this.noActivate?.restore()
    this.noActivate = null
  }

  send(channel: string, payload: unknown): void {
    if (!this.win.isDestroyed() && !this.win.webContents.isDestroyed()) {
      this.win.webContents.send(channel, payload)
    }
  }
}
