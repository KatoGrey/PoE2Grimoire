// Screen presets and layout math (pure; used by the main process, first-run setup, and Settings).
import type { HudAnchor, LayoutPresetId } from './types'

export interface LayoutPreset {
  id: LayoutPresetId
  label: string
  /** Physical pixels. */
  width: number
  height: number
}

export const LAYOUT_PRESETS: LayoutPreset[] = [
  { id: '1080p', label: '1080p', width: 1920, height: 1080 },
  { id: 'uw1080', label: 'Ultrawide 1080p', width: 2560, height: 1080 },
  { id: '1440p', label: '1440p', width: 2560, height: 1440 },
  { id: 'uw1440', label: 'Ultrawide 1440p', width: 3440, height: 1440 },
  { id: 'uw1600', label: 'Ultrawide 1600p', width: 3840, height: 1600 },
  { id: '4k', label: '4K', width: 3840, height: 2160 },
  { id: 'suw1440', label: 'Super ultrawide', width: 5120, height: 1440 },
  { id: '5k2k', label: '5K2K ultrawide', width: 5120, height: 2160 }
]

/** HUD anchors offered in Settings (plus 'custom' once the player drags it). */
export const HUD_ANCHORS: Exclude<HudAnchor, 'custom'>[] = [
  'left',
  'top-left',
  'bottom-left',
  'top',
  'right'
]

export interface FittedLayout {
  /** Overlay panel width in DIPs. */
  panelWidth: number
  /** Text/UI zoom. */
  uiScale: number
  /** HUD zoom. */
  hudScale: number
}

const round = (v: number, step: number): number => Math.round(v / step) * step

/**
 * Compute a comfortable layout for a screen of `width` x `height` physical pixels at Windows `scale`.
 * Text scales up on tall displays (4K at 100%), and the panel takes a smaller share of ultrawides
 * so Path of Exile 2 keeps its centre viewport uncluttered.
 */
export function fitLayout(width: number, height: number, scale: number): FittedLayout {
  const s = scale > 0 ? scale : 1
  const dipW = width / s
  const dipH = height / s
  const uiScale = Math.min(1.4, Math.max(0.9, round(Math.min(dipH, dipW * 0.75) / 1440, 0.05)))
  const aspect = width / height
  const cssWidth = aspect >= 2.2 ? 600 : aspect >= 1.7 ? 540 : 500
  const maxShare = aspect >= 2.2 ? 0.24 : 0.32
  const panelWidth = Math.round(Math.max(420, Math.min(cssWidth * uiScale, dipW * maxShare)))
  return {
    panelWidth,
    uiScale: Number(uiScale.toFixed(2)),
    hudScale: Number(uiScale.toFixed(2))
  }
}

/** The preset closest to a physical resolution (by aspect first, then height). */
export function closestPreset(width: number, height: number): LayoutPreset {
  const aspect = width / height
  let best = LAYOUT_PRESETS[0]
  let bestScore = Infinity
  for (const p of LAYOUT_PRESETS) {
    const score = Math.abs(p.width / p.height - aspect) * 4 + Math.abs(p.height - height) / 1080
    if (score < bestScore) {
      bestScore = score
      best = p
    }
  }
  return best
}

export interface Area {
  x: number
  y: number
  width: number
  height: number
}

/** Overlay panel rectangle inside a work area (DIPs). Gaps are fractions of the work-area height. */
export function panelRect(
  area: Area,
  opts: { width: number; dock: 'left' | 'right'; gapTop: number; gapBottom: number }
): Area {
  const width = Math.round(Math.min(opts.width, area.width * 0.6))
  const top = Math.round(area.height * Math.max(0, Math.min(0.4, opts.gapTop)))
  const bottom = Math.round(area.height * Math.max(0, Math.min(0.3, opts.gapBottom)))
  const height = Math.max(360, area.height - top - bottom)
  const x = opts.dock === 'left' ? area.x : area.x + area.width - width
  return { x, y: area.y + Math.min(top, area.height - height), width, height }
}

/** Wide panel mode (interactive Passive Tree): at most this many DIPs wide... */
export const WIDE_PANEL_MAX = 1700
/** ...and at most this share of the game display's width, keeping the far side visible. */
export const WIDE_PANEL_SHARE = 0.72

/**
 * Temporarily widened overlay panel (e.g. for the interactive Passive Tree): same top, height, and
 * docked edge as `panelRect`, growing away from the docked edge. Never narrower than `panelRect`.
 */
export function widePanelRect(
  area: Area,
  opts: { width: number; dock: 'left' | 'right'; gapTop: number; gapBottom: number }
): Area {
  const base = panelRect(area, opts)
  const width = Math.round(Math.max(base.width, Math.min(WIDE_PANEL_MAX, area.width * WIDE_PANEL_SHARE)))
  const x = opts.dock === 'left' ? area.x : area.x + area.width - width
  return { ...base, x, width }
}

/** The HUD's margin from the work area's edges (DIPs). */
export const hudMargin = (area: Area): number => Math.round(Math.min(32, area.width * 0.012))

/** HUD top-left corner for an anchor (DIPs). `size` is the HUD window size. */
export function hudPosition(
  area: Area,
  anchor: HudAnchor,
  size: { width: number; height: number },
  custom?: { x?: number; y?: number }
): { x: number; y: number } {
  const m = hudMargin(area)
  const cx = Math.round(area.x + (area.width - size.width) / 2)
  switch (anchor) {
    case 'top-left':
      return { x: area.x + m, y: area.y + Math.round(area.height * 0.08) }
    case 'bottom-left':
      return {
        x: area.x + m,
        y: Math.round(area.y + area.height * 0.62 - Math.min(size.height, area.height * 0.3))
      }
    case 'top':
      return { x: cx, y: area.y + m }
    case 'right':
      return {
        x: area.x + area.width - size.width - m,
        y: Math.round(area.y + area.height * 0.3)
      }
    case 'custom':
      if (custom?.x !== undefined && custom?.y !== undefined) return { x: custom.x, y: custom.y }
      return { x: area.x + m, y: Math.round(area.y + area.height * 0.26) }
    case 'left':
    default:
      return { x: area.x + m, y: Math.round(area.y + area.height * 0.26) }
  }
}

/**
 * Fit the HUD window's height and vertical position within the work area (DIPs).
 * Returns clamped `{ y, height, max }` so tall pin lists scroll cleanly on-screen.
 */
export function fitHudHeight(
  area: Area,
  y: number,
  height: number
): { y: number; height: number; max: number } {
  const m = hudMargin(area)
  const top = area.y + m
  const bottom = area.y + area.height - m
  const max = Math.max(
    40,
    Math.round(Math.max(bottom - Math.max(y, top), Math.min(area.height * 0.6, bottom - top)))
  )
  const h = Math.min(Math.round(height), max)
  return { y: Math.max(top, Math.min(Math.round(y), bottom - h)), height: h, max }
}

export function describeScreen(width: number, height: number, scale: number): string {
  return `${width}×${height}${scale !== 1 ? ` at ${Math.round(scale * 100)}%` : ''}`
}
