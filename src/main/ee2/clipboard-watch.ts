// Passive Windows clipboard sequence-number watcher with Exiled Exchange 2 Ctrl+D synergy.
// Zero Electron or koffi imports; all OS access goes through the injected ClipboardPort.

import { EventEmitter } from 'node:events'
import type { ClipboardSource, ParsedClipboardEntry } from '@shared/poe2-types'
import { parsePoe2Clipboard } from '../poe2/clipboard-parser'
import { normalizeHotkey } from './config-reader'

/* ------------------------------------------------------------------ */
/* Types & Constants                                                   */
/* ------------------------------------------------------------------ */

export interface ClipboardPort {
  sequenceNumber(): number
  readText(): string
  keyDown(vk: number): boolean
  cursorPos(): { x: number; y: number }
  isTargetActive(): boolean
}

export interface ClipboardEntryEvent {
  entry: ParsedClipboardEntry
  source: ClipboardSource
  cursor: { x: number; y: number }
  at: number
  sequenceNumber: number
}

export interface ClipboardWatcherOptions {
  pollMs?: number
  priceCheckHotkeys?: string[]
  now?: () => number
  priceCheckWindowMs?: number
  dedupWindowMs?: number
}

const DEFAULT_POLL_MS = 60
const DEFAULT_PRICE_CHECK_HOTKEYS = ['Ctrl+D', 'Alt+D']
const DEFAULT_PRICE_CHECK_WINDOW_MS = 600
const DEFAULT_DEDUP_WINDOW_MS = 500
const MIN_EE2_RESTORE_WINDOW_MS = 1000

const TOKEN_TO_VK: Record<string, number> = {
  Ctrl: 0x11,
  Alt: 0x12,
  Shift: 0x10,
  Meta: 0x5b,
  Backspace: 0x08,
  Tab: 0x09,
  Enter: 0x0d,
  CapsLock: 0x14,
  Escape: 0x1b,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  Left: 0x25,
  Up: 0x26,
  Right: 0x27,
  Down: 0x28,
  Insert: 0x2d,
  Delete: 0x2e,
  NumpadMultiply: 0x6a,
  NumpadAdd: 0x6b,
  NumpadSubtract: 0x6d,
  NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f,
  Semicolon: 0xba,
  Equal: 0xbb,
  Plus: 0xbb,
  Comma: 0xbc,
  Minus: 0xbd,
  Period: 0xbe,
  Slash: 0xbf,
  Backquote: 0xc0,
  BracketLeft: 0xdb,
  Backslash: 0xdc,
  BracketRight: 0xdd,
  Quote: 0xde
}

/* ------------------------------------------------------------------ */
/* Hotkey -> Windows Virtual-Key Mapping                               */
/* ------------------------------------------------------------------ */

function tokenToVk(token: string): number | null {
  const mapped = TOKEN_TO_VK[token]
  if (mapped !== undefined) return mapped

  if (/^[A-Z]$/.test(token)) {
    return token.charCodeAt(0)
  }

  if (/^[0-9]$/.test(token)) {
    return token.charCodeAt(0)
  }

  const fnMatch = /^F(\d{1,2})$/.exec(token)
  if (fnMatch) {
    const num = Number.parseInt(fnMatch[1], 10)
    if (num >= 1 && num <= 24) {
      return 0x70 + (num - 1)
    }
  }

  const numpadMatch = /^Numpad(\d)$/.exec(token)
  if (numpadMatch) {
    return 0x60 + Number.parseInt(numpadMatch[1], 10)
  }

  return null
}

/** Convert a hotkey chord string (e.g. 'Ctrl+D', 'Alt+D', 'F6', 'G') into Windows VK codes. */
export function hotkeyToVks(hotkey: string): number[] {
  const normalized = normalizeHotkey(hotkey)
  if (!normalized) return []

  const tokens = normalized.split('+')
  const vks: number[] = []

  for (const token of tokens) {
    const vk = tokenToVk(token)
    if (vk === null) return []
    if (!vks.includes(vk)) {
      vks.push(vk)
    }
  }

  return vks
}

/* ------------------------------------------------------------------ */
/* Passive Clipboard Watcher                                           */
/* ------------------------------------------------------------------ */

interface ClipboardWatcherEventMap {
  entry: [event: ClipboardEntryEvent]
}

export class ClipboardWatcher extends EventEmitter<ClipboardWatcherEventMap> {
  private readonly port: ClipboardPort
  private readonly pollMs: number
  private readonly now: () => number
  private readonly priceCheckWindowMs: number
  private readonly dedupWindowMs: number
  private readonly restoreWindowMs: number

  private priceCheckChords: number[][] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private wasActive = false
  private lastSeq: number | null = null
  private lastPriceCheckAt: number | null = null
  private priceCheckChordWasDown = false
  private lastClipboardText: string | null = null
  private ee2RestoreText: string | null = null
  private ee2RestoreSetAt: number | null = null
  private ee2RestoreExpiresAt: number | null = null
  private lastEmittedText: string | null = null
  private lastEmittedAt: number | null = null

  constructor(port: ClipboardPort, opts?: ClipboardWatcherOptions) {
    super()
    this.port = port
    this.pollMs = Math.max(1, opts?.pollMs ?? DEFAULT_POLL_MS)
    this.now = opts?.now ?? (() => Date.now())
    this.priceCheckWindowMs = opts?.priceCheckWindowMs ?? DEFAULT_PRICE_CHECK_WINDOW_MS
    this.dedupWindowMs = opts?.dedupWindowMs ?? DEFAULT_DEDUP_WINDOW_MS
    this.restoreWindowMs = Math.max(this.dedupWindowMs, MIN_EE2_RESTORE_WINDOW_MS)
    this.setPriceCheckHotkeys(opts?.priceCheckHotkeys ?? DEFAULT_PRICE_CHECK_HOTKEYS)
  }

  /** Replace the EE2 price-check chord list used to tag 'ee2-ctrl-d' vs 'ctrl-c'. */
  setPriceCheckHotkeys(hotkeys: string[]): void {
    const compiled: number[][] = []
    for (const hk of hotkeys) {
      const vks = hotkeyToVks(hk)
      if (vks.length > 0) {
        compiled.push(vks)
      }
    }
    this.priceCheckChords = compiled
    this.lastPriceCheckAt = null
    this.priceCheckChordWasDown = false
  }

  /** Start polling on the configured interval (idempotent). */
  start(): void {
    if (this.timer) return
    if (this.port.isTargetActive()) {
      this.wasActive = true
      this.lastSeq = this.port.sequenceNumber()
      this.snapshotBaselineClipboard()
    }
    this.timer = setInterval(() => this.tick(), this.pollMs)
  }

  /** Stop polling and clear active baseline state. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.wasActive = false
    this.lastSeq = null
    this.lastPriceCheckAt = null
    this.priceCheckChordWasDown = false
    this.lastClipboardText = null
    this.clearRestoreGuard()
  }

  /** Single deterministic poll step (invoked by timer or directly in unit tests). */
  tick(): void {
    if (!this.port.isTargetActive()) {
      this.wasActive = false
      this.lastPriceCheckAt = null
      this.priceCheckChordWasDown = false
      this.clearRestoreGuard()
      return
    }

    const at = this.now()

    const chordDown = this.isPriceCheckChordDown()
    if (chordDown && !this.priceCheckChordWasDown) {
      this.lastPriceCheckAt = at
    }
    this.priceCheckChordWasDown = chordDown

    const seq = this.port.sequenceNumber()

    if (!this.wasActive || this.lastSeq === null) {
      this.wasActive = true
      this.lastSeq = seq
      this.snapshotBaselineClipboard()
      return
    }

    if (seq === this.lastSeq) {
      return
    }

    let rawText: string
    try {
      rawText = this.port.readText()
    } catch {
      // Transient Windows OpenClipboard contention; keep lastSeq unchanged so next tick retries.
      return
    }

    this.lastSeq = seq

    if (typeof rawText !== 'string' || rawText.trim().length === 0) {
      return
    }

    const withinEe2Window =
      this.lastPriceCheckAt !== null &&
      at - this.lastPriceCheckAt >= 0 &&
      at - this.lastPriceCheckAt <= this.priceCheckWindowMs

    if (
      !withinEe2Window &&
      this.ee2RestoreText !== null &&
      rawText === this.ee2RestoreText &&
      this.ee2RestoreSetAt !== null &&
      this.ee2RestoreExpiresAt !== null &&
      at >= this.ee2RestoreSetAt &&
      at <= this.ee2RestoreExpiresAt
    ) {
      this.lastClipboardText = rawText
      this.clearRestoreGuard()
      return
    }

    const prevClipboardText = this.lastClipboardText
    this.lastClipboardText = rawText

    if (
      this.lastEmittedText === rawText &&
      this.lastEmittedAt !== null &&
      at - this.lastEmittedAt >= 0 &&
      at - this.lastEmittedAt < this.dedupWindowMs
    ) {
      if (withinEe2Window) {
        this.lastPriceCheckAt = null
        if (prevClipboardText !== null && prevClipboardText !== rawText) {
          this.ee2RestoreText = prevClipboardText
          this.ee2RestoreSetAt = at
          this.ee2RestoreExpiresAt = at + this.restoreWindowMs
        }
      }
      return
    }

    const entry = parsePoe2Clipboard(rawText)
    if (!entry) {
      this.clearRestoreGuard()
      return
    }

    const source: ClipboardSource = withinEe2Window ? 'ee2-ctrl-d' : 'ctrl-c'
    if (withinEe2Window) {
      this.lastPriceCheckAt = null
      if (prevClipboardText !== null && prevClipboardText !== rawText) {
        this.ee2RestoreText = prevClipboardText
        this.ee2RestoreSetAt = at
        this.ee2RestoreExpiresAt = at + this.restoreWindowMs
      } else {
        this.clearRestoreGuard()
      }
    } else {
      this.clearRestoreGuard()
    }

    this.lastEmittedText = rawText
    this.lastEmittedAt = at

    const event: ClipboardEntryEvent = {
      entry,
      source,
      cursor: this.port.cursorPos(),
      at,
      sequenceNumber: seq
    }
    this.emit('entry', event)
  }

  private clearRestoreGuard(): void {
    this.ee2RestoreText = null
    this.ee2RestoreSetAt = null
    this.ee2RestoreExpiresAt = null
  }

  private snapshotBaselineClipboard(): void {
    try {
      const baseline = this.port.readText()
      this.lastClipboardText =
        typeof baseline === 'string' && baseline.trim().length > 0 ? baseline : null
    } catch {
      this.lastClipboardText = null
    }
    this.clearRestoreGuard()
  }

  private isPriceCheckChordDown(): boolean {
    for (const chord of this.priceCheckChords) {
      if (chord.every((vk) => this.port.keyDown(vk))) {
        return true
      }
    }
    return false
  }
}
