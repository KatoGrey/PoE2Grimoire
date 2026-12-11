/**
 * Peek mode: the open overlay stays on screen see-through and lets clicks fall through to
 * Path of Exile 2 until the player holds the peek key. Pure helpers shared by main and renderer.
 */

import type { PeekKey } from './types'

export type { PeekKey }

export const PEEK_KEYS: PeekKey[] = ['ctrl', 'alt', 'shift', 'mouse4', 'mouse5']

/** Windows virtual-key codes for GetAsyncKeyState. */
export const PEEK_VK: Record<PeekKey, number> = {
  ctrl: 0x11,
  alt: 0x12,
  shift: 0x10,
  mouse4: 0x05,
  mouse5: 0x06
}

export const PEEK_KEY_LABELS: Record<PeekKey, string> = {
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  mouse4: 'Mouse 4',
  mouse5: 'Mouse 5'
}

export const PEEK_OPACITY_MIN = 0.25
export const PEEK_OPACITY_MAX = 0.9

export interface PeekInput {
  /** The panel window is visible on screen. */
  visible: boolean
  /** Overlay mode (peek does nothing in standalone window mode). */
  overlay: boolean
  /** Peek mode is enabled. */
  peek: boolean
  /** The peek hold key is currently pressed. */
  keyHeld: boolean
  /** The panel holds keyboard focus while the player is typing. */
  keyboardHeld: boolean
  /** Settings.peekOpacity. */
  peekOpacity: number
}

export interface PeekWindowState {
  /** Peek is active on the overlay window (hold key is polled while true). */
  active: boolean
  /** Mouse clicks pass through to Path of Exile 2 underneath. */
  ignoreMouse: boolean
  /** Opacity peek enforces, or null when normal opacity rules apply. */
  opacity: number | null
}

/** Determine overlay click-through and opacity state for a given moment. */
export function peekWindowState(i: PeekInput): PeekWindowState {
  if (!i.visible || !i.overlay || !i.peek) {
    return { active: false, ignoreMouse: false, opacity: null }
  }
  if (i.keyHeld || i.keyboardHeld) {
    return { active: true, ignoreMouse: false, opacity: 1 }
  }
  const o = Number.isFinite(i.peekOpacity)
    ? Math.min(PEEK_OPACITY_MAX, Math.max(PEEK_OPACITY_MIN, i.peekOpacity))
    : 0.55
  return { active: true, ignoreMouse: true, opacity: o }
}
