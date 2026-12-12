// Chat-safe passive key-edge watcher for PoE 2's Skills (G) and Passives (P) panels.
// Zero Electron or koffi imports; all OS key/foreground queries go through PanelKeyPort.

import { EventEmitter } from 'node:events'
import type { CompanionMode } from '@shared/poe2-types'
import { panelKey } from '@shared/shortcuts'
import { hotkeyToVks } from '../ee2/clipboard-watch'

/* ------------------------------------------------------------------ */
/* Types & Virtual-Key Constants                                       */
/* ------------------------------------------------------------------ */

export interface PanelKeyPort {
  keyDown(vk: number): boolean
  isGameForeground(): boolean
  /** Optional keep-open predicate (e.g. PoE 2 OR Exiled Exchange 2 foreground). Defaults to `isGameForeground`. */
  shouldKeepOpen?(): boolean
}

export interface PanelCompanionConfig {
  enabled: boolean
  skillsKey: string
  passivesKey: string
  pollMs?: number
  autoCloseOnEsc?: boolean
  chatSafe?: boolean
  pinned?: boolean
}

const VK_RETURN = 0x0d
const VK_SHIFT = 0x10
const VK_CONTROL = 0x11
const VK_MENU = 0x12
const VK_ESCAPE = 0x1b
const VK_LWIN = 0x5b
const VK_RWIN = 0x5c

const MODIFIER_VKS = new Set<number>([VK_SHIFT, VK_CONTROL, VK_MENU, VK_LWIN, VK_RWIN])
const RESERVED_VKS = new Set<number>([...MODIFIER_VKS, VK_RETURN, VK_ESCAPE])
// Match the hover reader’s sample interval so a short Enter tap can suppress G/P scans.
const DEFAULT_POLL_MS = 20

export function resolveSingleVk(keyName: string): number | null {
  const key = panelKey(keyName)
  if (!key) return null
  const vks = hotkeyToVks(key)
  if (vks.length !== 1) return null
  return RESERVED_VKS.has(vks[0]) ? null : vks[0]
}

/* ------------------------------------------------------------------ */
/* Chat-Safe Panel Companion Watcher                                   */
/* ------------------------------------------------------------------ */

interface PanelCompanionEventMap {
  toggle: [mode: CompanionMode]
  close: []
}

interface ResolvedConfig {
  enabled: boolean
  skillsKey: string
  passivesKey: string
  pollMs: number
  autoCloseOnEsc: boolean
  chatSafe: boolean
  pinned: boolean
}

export class PanelCompanionWatcher extends EventEmitter<PanelCompanionEventMap> {
  private readonly port: PanelKeyPort
  private config: ResolvedConfig
  private skillsVk: number | null
  private passivesVk: number | null
  private openMode: CompanionMode | null = null
  private _chatOpen = false
  private resuming = false
  private readonly prevDown = new Map<number, boolean>()
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(port: PanelKeyPort, config: PanelCompanionConfig) {
    super()
    this.port = port
    this.config = {
      enabled: config.enabled,
      skillsKey: config.skillsKey,
      passivesKey: config.passivesKey,
      pollMs: Math.max(1, config.pollMs ?? DEFAULT_POLL_MS),
      autoCloseOnEsc: config.autoCloseOnEsc ?? true,
      chatSafe: config.chatSafe ?? true,
      pinned: config.pinned ?? false
    }
    this.skillsVk = resolveSingleVk(this.config.skillsKey)
    this.passivesVk = resolveSingleVk(this.config.passivesKey)
  }

  /** Whether PoE 2's in-game chat box is currently tracked as open. */
  get chatOpen(): boolean {
    return this._chatOpen && this.port.isGameForeground()
  }

  /** Update watcher configuration immediately (rebinds keys, enable/disable, pin, poll rate). */
  updateConfig(patch: Partial<PanelCompanionConfig>): void {
    const prevPollMs = this.config.pollMs

    if (patch.enabled !== undefined) this.config.enabled = patch.enabled
    if (patch.skillsKey !== undefined) {
      this.config.skillsKey = patch.skillsKey
      const nextVk = resolveSingleVk(patch.skillsKey)
      if (nextVk !== this.skillsVk) {
        if (this.skillsVk !== null) this.prevDown.delete(this.skillsVk)
        if (nextVk !== null) this.prevDown.delete(nextVk)
        this.skillsVk = nextVk
      }
    }
    if (patch.passivesKey !== undefined) {
      this.config.passivesKey = patch.passivesKey
      const nextVk = resolveSingleVk(patch.passivesKey)
      if (nextVk !== this.passivesVk) {
        if (this.passivesVk !== null) this.prevDown.delete(this.passivesVk)
        if (nextVk !== null) this.prevDown.delete(nextVk)
        this.passivesVk = nextVk
      }
    }
    if (patch.pollMs !== undefined) this.config.pollMs = Math.max(1, patch.pollMs)
    if (patch.autoCloseOnEsc !== undefined) this.config.autoCloseOnEsc = patch.autoCloseOnEsc
    if (patch.chatSafe !== undefined) {
      this.config.chatSafe = patch.chatSafe
      if (!patch.chatSafe) this._chatOpen = false
    }
    if (patch.pinned !== undefined) this.config.pinned = patch.pinned

    if (!this.config.enabled) {
      if (this.skillsVk !== null) this.prevDown.delete(this.skillsVk)
      if (this.passivesVk !== null) this.prevDown.delete(this.passivesVk)
    }

    if (this.timer && this.config.pollMs !== prevPollMs) {
      clearInterval(this.timer)
      this.timer = setInterval(() => this.tick(), this.config.pollMs)
    }
  }

  /** Sync open companion mode when toggled or closed externally via UI clicks. */
  setOpenMode(mode: CompanionMode | null): void {
    this.openMode = mode
  }

  /** Start polling on the configured interval (idempotent). */
  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.tick(), this.config.pollMs)
  }

  /** Stop polling and reset transient edge/chat state. */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this._chatOpen = false
    this.resuming = false
    this.prevDown.clear()
  }

  /** Single deterministic key-edge detection step. */
  tick(): void {
    // The OCR shortcuts still need the chat guard when panel companions are off.
    if (!this.config.enabled && !this.config.chatSafe) return

    if (!this.port.isGameForeground()) {
      // Alt+Tab does not close the in-game chat. Keep the guard until Enter/Esc.
      this.resuming = true
      this.prevDown.clear()
      const keepOpen = this.port.shouldKeepOpen ? this.port.shouldKeepOpen() : false
      if (this.config.enabled && !keepOpen && this.openMode !== null && !this.config.pinned) {
        this.openMode = null
        this.emit('close')
      }
      return
    }

    const altDown = this.port.keyDown(VK_MENU)
    const ctrlDown = this.port.keyDown(VK_CONTROL)
    const winDown = this.port.keyDown(VK_LWIN) || this.port.keyDown(VK_RWIN)
    const modifierHeld = altDown || ctrlDown || this.port.keyDown(VK_SHIFT) || winDown

    // Always sample edges for all tracked keys so held keys never fire spuriously
    // when modifiers are released or chat closes.
    const enterPressed = this.pollEdge(VK_RETURN)
    const escPressed = this.pollEdge(VK_ESCAPE)
    const skillsPressed = this.config.enabled && this.skillsVk !== null ? this.pollEdge(this.skillsVk) : false
    const passivesPressed =
      this.config.enabled && this.passivesVk !== null && this.passivesVk !== this.skillsVk
        ? this.pollEdge(this.passivesVk)
        : false

    if (this.resuming) {
      // Treat keys already held on focus return as baseline, not fresh edges.
      this.resuming = false
      return
    }

    if (escPressed && !ctrlDown && !altDown && !winDown) {
      if (this._chatOpen) {
        this._chatOpen = false
        return
      }
      if (this.config.enabled && this.openMode !== null && this.config.autoCloseOnEsc) {
        this.openMode = null
        this.emit('close')
        return
      }
    }

    if (enterPressed && this.config.chatSafe && !altDown) {
      this._chatOpen = !this._chatOpen
      return
    }

    if (this._chatOpen || modifierHeld) {
      return
    }

    if (skillsPressed) {
      this.openMode = this.openMode === 'skills' ? null : 'skills'
      this.emit('toggle', 'skills')
    } else if (passivesPressed) {
      this.openMode = this.openMode === 'passives' ? null : 'passives'
      this.emit('toggle', 'passives')
    }
  }

  private pollEdge(vk: number): boolean {
    const down = this.port.keyDown(vk)
    const wasDown = this.prevDown.get(vk) ?? false
    this.prevDown.set(vk, down)
    return down && !wasDown
  }
}
