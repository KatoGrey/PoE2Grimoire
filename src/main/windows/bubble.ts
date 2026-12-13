/**
 * Exiled Exchange 2 Sidecar & Clipboard Verdict Bubble: appears cleanly beside the cursor on
 * Ctrl+D (EE2 price check) or Ctrl+C (PoE 2 item/gem/waystone copy) without overlapping EE2's
 * center-facing price-check popup or stealing focus/audio from Path of Exile 2 (noactivate64.dll).
 */
import { BrowserWindow, screen, type Point, type Rectangle } from 'electron'
import type { ClipboardSource } from '@shared/poe2-types'
import { inlayPosition, intersection, type Box } from '../live/hover'
import { deliverClicksWithoutActivating, type NoActivateHook } from '../no-activate'
import { isShots } from '../paths'
import { isQuitting, loadRenderer, lockNavigation, preloadPath } from './codex'

export type BubbleSide = 'left' | 'right'

const DEFAULT_CTRL_C_GAP = 24
const DEFAULT_EE2_GAP = 34
/** Approximate width of Exiled Exchange 2's center-facing price-check popup (DIPs). */
const EE2_POPUP_WIDTH = 460

/**
 * Pure placement calculator for the Build Verdict / Gem Advisor / Waystone bubble.
 * - On right half (inventory): PoE 2 tooltips and EE2 open to the LEFT of cursor toward center,
 *   so we prefer placing to the RIGHT of cursor.
 * - On left half (stash): tooltips and EE2 open to the RIGHT of cursor toward center, so we
 *   prefer placing to the LEFT of cursor.
 * - When `source === 'ee2-ctrl-d'`: uses wider clearance (`gap = 34`) and if the preferred side
 *   is cramped near the screen edge, jumps past EE2's ~460px center-facing popup to the opposite
 *   safe zone instead of landing on top of EE2!
 * - Always clamps strictly inside `area`.
 */
export function bubblePlacement(
  cursor: Point,
  area: Rectangle,
  size: { width: number; height: number },
  source: ClipboardSource = 'ctrl-c',
  gap?: number
): { x: number; y: number; side: BubbleSide } {
  const g = gap ?? (source === 'ee2-ctrl-d' ? DEFAULT_EE2_GAP : DEFAULT_CTRL_C_GAP)
  const cursorOnRight = cursor.x >= area.x + area.width / 2
  const preferredSide: BubbleSide = cursorOnRight ? 'right' : 'left'

  let x = preferredSide === 'right' ? cursor.x + g : cursor.x - g - size.width
  let y = cursor.y - 16

  const areaRight = area.x + area.width
  const areaBottom = area.y + area.height

  if (source === 'ee2-ctrl-d') {
    if (preferredSide === 'right' && x + size.width > areaRight) {
      // Cramped near right edge: EE2 opens to the left of cursor (~460px); jump cleanly past it.
      x = cursor.x - EE2_POPUP_WIDTH - g - size.width
    } else if (preferredSide === 'left' && x < area.x) {
      // Cramped near left edge: EE2 opens to the right of cursor (~460px); jump cleanly past it.
      x = cursor.x + EE2_POPUP_WIDTH + g
    }
  } else {
    if (preferredSide === 'right' && x + size.width > areaRight) {
      x = cursor.x - g - size.width
    } else if (preferredSide === 'left' && x < area.x) {
      x = cursor.x + g
    }
  }

  const maxX = area.x + Math.max(0, area.width - size.width)
  const maxY = area.y + Math.max(0, area.height - size.height)
  const clampedX = Math.round(Math.max(area.x, Math.min(x, maxX)))
  const clampedY = Math.round(Math.max(area.y, Math.min(y, maxY)))
  const side: BubbleSide = clampedX + size.width / 2 >= cursor.x ? 'right' : 'left'

  return { x: clampedX, y: Math.min(clampedY, areaBottom - Math.min(size.height, area.height)), side }
}

export class BubbleWindow {
  readonly win: BrowserWindow
  private css = { width: 340, height: 180 }
  private sides: import('../../shared/inspection').SideMap = {}
  setSides(sides: import('../../shared/inspection').SideMap = {}) { this.sides = sides }
  private anchor: Point | null = null
  private source: ClipboardSource = 'ctrl-c'
  private scale = 1
  private layout?: { game?: Box; title?: Box; avoid: Box[] }
  private noActivate: NoActivateHook | null = null

  constructor() {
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
      title: 'PoE2Grimoire Sidecar',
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
    this.win.setAlwaysOnTop(true, 'screen-saver')
    if (!isShots()) {
      this.noActivate = deliverClicksWithoutActivating(this.win.getNativeWindowHandle(), {
        always: true,
        passive: () => true
      })
    }
    this.win.webContents.on('did-finish-load', () => {
      this.win.webContents.setZoomFactor(this.scale)
    })
    this.win.on('close', (e) => {
      if (!isQuitting()) {
        e.preventDefault()
        this.hide()
      }
    })
    loadRenderer(this.win, 'bubble')
  }

  setScale(scale: number): void {
    this.scale = scale
    if (!this.win.isDestroyed() && !this.win.webContents.isLoading()) {
      this.win.webContents.setZoomFactor(scale)
    }
  }

  private get scaledSize(): { width: number; height: number } {
    return {
      width: Math.round(this.css.width * this.scale),
      height: Math.round(this.css.height * this.scale)
    }
  }

  /** Show cleanly offset from cursor (DIP) respecting EE2 sidecar geometry. Returns final side. */
  showAt(cursor: Point, source: ClipboardSource = 'ctrl-c', layout?: { game?: Box; title?: Box; avoid: Box[] }): BubbleSide {
    this.anchor = cursor
    this.source = source
    this.layout = layout
    const monitor = screen.getDisplayNearestPoint(cursor)
    const display = monitor.workArea
    const visible = layout?.game && intersection(display, layout.game)
    const area = visible && visible.width >= 300 && visible.height >= 200 ? visible : display
    if (layout) this.setScale(Math.min(1.2,Math.max(.8,area.height / 1080),area.width/this.css.width,area.height/this.css.height))
    else this.setScale(1)
    const size = this.scaledSize
    let p = bubblePlacement(cursor, area, size, source)
    if (layout) {
      const right = cursor.x >= area.x + area.width / 2
      const clearance = source === 'ee2-ctrl-d' ? Math.max(460,area.height*.38) : area.height*.31
      const reserved = layout.title ?? {
        x: right ? cursor.x-clearance : cursor.x, width:clearance,
        y: Math.max(area.y,cursor.y-area.height*.22),height:area.height*.5
      }
      const b = inlayPosition(cursor,area,size,reserved,layout.avoid,this.sides[String(monitor.id)])
      p = {x:b.x,y:b.y,side:b.x+b.width/2 >= cursor.x?'right':'left'}
    }
    if (!this.win.isDestroyed()) {
      this.win.setIgnoreMouseEvents(Boolean(layout?.title))
      const b = { x: p.x, y: p.y, ...size }
      this.win.setBounds(b)
      if (!this.win.isVisible()) this.win.showInactive()
      this.win.setAlwaysOnTop(true, 'screen-saver')
      this.win.moveTop()
    }
    return p.side
  }

  setContentSize(width: number, height: number): void {
    const w = Math.max(200, Math.min(460, Math.round(width)))
    const h = Math.max(60, Math.min(560, Math.round(height)))
    if (w === this.css.width && h === this.css.height) return
    this.css = { width: w, height: h }
    if (this.anchor && this.visible) {
      this.showAt(this.anchor, this.source, this.layout)
    }
  }

  bumpTop(): void {
    if (!this.win.isDestroyed() && this.win.isVisible()) {
      this.win.setAlwaysOnTop(true, 'screen-saver')
      this.win.moveTop()
    }
  }

  hide(): void {
    this.anchor = null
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
