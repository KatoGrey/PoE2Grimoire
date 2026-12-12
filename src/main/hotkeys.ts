// Global hotkeys (Electron globalShortcut) with validation, Exiled Exchange 2 deconfliction,
// and player-readable diagnostics. Keys are only held while Path of Exile 2 or PoE2Grimoire is
// active when `hotkeysOnlyInGame` is enabled, and EE2-bound keys are NEVER registered.

import type { Ee2ConfigSummary, HotkeyConflict } from '@shared/poe2-types'
import type { Hotkeys } from '@shared/types'
import { findHotkeyConflicts, normalizeHotkey } from './ee2/config-reader'

/** Minimal Electron globalShortcut interface (injected so tests never register real keys). */
export interface GlobalShortcutLike {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

export type HotkeyAction = keyof Hotkeys

export type AcceleratorCheck =
  | { ok: true; accelerator: string; warning?: string }
  | { ok: false; error: string }

export interface HotkeyApplyResult {
  errors: string[]
  conflicts: HotkeyConflict[]
}

const ACTIONS: readonly HotkeyAction[] = ['toggleCodex', 'toggleHud', 'openSearch', 'togglePeek','workspace']
/** Actions that may be left blank (disabled). */
const OPTIONAL = new Set<HotkeyAction>(['openSearch', 'togglePeek','workspace'])

const ACTION_LABELS: Record<HotkeyAction, string> = {
  workspace: 'Fullscreen companion',
  toggleCodex: 'Show/hide Grimoire',
  toggleHud: 'Show/hide HUD pins',
  openSearch: 'Global search',
  togglePeek: 'Peek mode'
}

const MODIFIERS: Record<string, string> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  commandorcontrol: 'Ctrl',
  cmdorctrl: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  altgr: 'AltGr',
  shift: 'Shift',
  super: 'Super',
  meta: 'Super',
  win: 'Super',
  windows: 'Super',
  cmd: 'Super',
  command: 'Super'
}
const MODIFIER_ORDER = ['Ctrl', 'Alt', 'AltGr', 'Shift', 'Super']

const NAMED_KEYS: Record<string, string> = {
  plus: 'Plus',
  space: 'Space',
  tab: 'Tab',
  capslock: 'Capslock',
  numlock: 'Numlock',
  scrolllock: 'Scrolllock',
  backspace: 'Backspace',
  delete: 'Delete',
  insert: 'Insert',
  return: 'Enter',
  enter: 'Enter',
  up: 'Up',
  down: 'Down',
  left: 'Left',
  right: 'Right',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  escape: 'Escape',
  esc: 'Escape',
  volumeup: 'VolumeUp',
  volumedown: 'VolumeDown',
  volumemute: 'VolumeMute',
  medianexttrack: 'MediaNextTrack',
  mediaprevioustrack: 'MediaPreviousTrack',
  mediastop: 'MediaStop',
  mediaplaypause: 'MediaPlayPause',
  printscreen: 'PrintScreen',
  numdec: 'numdec',
  numadd: 'numadd',
  numsub: 'numsub',
  nummult: 'nummult',
  numdiv: 'numdiv'
}
const PUNCTUATION = new Set(')!@#$%^&*(:;=<,_->.?/~`{][|\\}"\''.split(''))

function isTypingKey(key: string): boolean {
  return key.length === 1 || key === 'Plus' || key === 'Space' || key === 'Enter' || key === 'Backspace'
}

function canonicalKey(token: string): string | null {
  if (token.length === 1) {
    if (/[a-z0-9]/i.test(token)) return token.toUpperCase()
    return PUNCTUATION.has(token) ? token : null
  }
  const lower = token.toLowerCase()
  const fn = /^f([1-9]|1[0-9]|2[0-4])$/.exec(lower)
  if (fn) return `F${fn[1]}`
  const num = /^num(?:pad)?([0-9])$/.exec(lower)
  if (num) return `num${num[1]}`
  return NAMED_KEYS[lower] ?? null
}

/** Canonical Electron accelerator ("shift+control+f6" -> "Ctrl+Shift+F6"), or null if invalid. */
export function normalizeAccelerator(raw: string): string | null {
  const parts = raw.split('+').map((p) => p.trim())
  if (parts.length === 0 || parts.some((p) => p === '')) return null
  const keyToken = parts[parts.length - 1]
  const mods = new Set<string>()
  for (const token of parts.slice(0, -1)) {
    const mod = MODIFIERS[token.toLowerCase()]
    if (!mod || mods.has(mod)) return null
    mods.add(mod)
  }
  const key = canonicalKey(keyToken)
  if (!key) return null
  return [...MODIFIER_ORDER.filter((m) => mods.has(m)), key].join('+')
}

function display(acc: string): string {
  return acc
    .split('+')
    .map((p) => (p === 'Super' || p === 'Meta' ? 'Win' : p))
    .join('+')
}

const OVERLAY_CONFLICTS: Record<string, string> = {
  'Alt+Z': 'Alt+Z also opens the NVIDIA overlay — both will react to it.',
  'Shift+Tab': 'Shift+Tab also opens the Steam overlay — both will react to it.',
  'Shift+`': 'Shift+` is used by some game overlays — both may react to it.',
  'Super+G': 'Win+G also opens the Xbox Game Bar — both will react to it.'
}

export function validateAccelerator(raw: string, label = 'This hotkey'): AcceleratorCheck {
  const text = (raw ?? '').trim()
  if (!text) return { ok: false, error: `${label} has no key — pick one in Settings.` }
  const acc = normalizeAccelerator(text)
  if (!acc) {
    const tokens = text
      .split('+')
      .map((p) => p.trim())
      .filter(Boolean)
    if (tokens.length > 0 && tokens.every((t) => MODIFIERS[t.toLowerCase()])) {
      return { ok: false, error: `${text} needs a key with it, like ${text}+F6 — pick one in Settings.` }
    }
    return {
      ok: false,
      error: `"${text}" isn't a key combination PoE2Grimoire understands — pick another key in Settings.`
    }
  }
  const parts = acc.split('+')
  const key = parts[parts.length - 1]
  const mods = parts.slice(0, -1)
  const typingSafe =
    mods.some((m) => m !== 'Shift') || (mods.length > 0 && !/^[A-Z0-9]$/.test(key) && key !== 'Space')
  if (isTypingKey(key) && !typingSafe) {
    return { ok: false, error: `${display(acc)} would block typing in PoE 2 chat — add Ctrl or Alt.` }
  }
  const warning = OVERLAY_CONFLICTS[acc]
  return warning ? { ok: true, accelerator: acc, warning } : { ok: true, accelerator: acc }
}

/**
 * Exiled Exchange 2 default hotkeys that PoE2Grimoire must NEVER register, even when
 * EE2's config.json is absent, portable, or omits unmodified defaults.
 */
export const EE2_RESERVED_HOTKEYS: Readonly<Record<string, string>> = {
  'Ctrl+D': 'Exiled Exchange 2 default price check',
  'Alt+D': 'Exiled Exchange 2 default locked price check',
  'Shift+Space': 'Exiled Exchange 2 default overlay',
  F5: 'Exiled Exchange 2 default hideout shortcut',
  F9: 'Exiled Exchange 2 default shortcut'
}

/**
 * Merge dynamic conflicts from Exiled Exchange 2's config.json with the 5 always-reserved
 * EE2 default hotkeys (`Ctrl+D`, `Alt+D`, `Shift+Space`, `F5`, `F9`).
 */
export function findAllEe2Conflicts(
  hotkeys: Hotkeys | Record<string, string>,
  ee2Config?: Ee2ConfigSummary | null
): HotkeyConflict[] {
  const record: Record<string, string> = { ...hotkeys }
  const configConflicts = findHotkeyConflicts(record, ee2Config ?? null)
  const byAction = new Map<string, HotkeyConflict>()
  for (const conflict of configConflicts) {
    byAction.set(conflict.grimoireAction, conflict)
  }

  const merged: HotkeyConflict[] = []
  for (const [grimoireAction, rawHotkey] of Object.entries(record)) {
    const fromConfig = byAction.get(grimoireAction)
    if (fromConfig) {
      merged.push(fromConfig)
      continue
    }
    const normalized = normalizeHotkey(rawHotkey)
    if (!normalized) continue
    const reservedLabel = EE2_RESERVED_HOTKEYS[normalized]
    if (reservedLabel) {
      merged.push({
        grimoireAction,
        hotkey: normalized,
        ee2Label: reservedLabel
      })
    }
  }
  return merged
}

export class HotkeyManager {
  private readonly registered = new Map<HotkeyAction, string>()
  private readonly failed = new Map<HotkeyAction, { acc: string; threw: boolean }>()

  constructor(
    private readonly gs: GlobalShortcutLike,
    private readonly handlers: Record<HotkeyAction, () => void>
  ) {}

  /**
   * Reconcile Electron globalShortcut registrations with `hotkeys`, active focus state, and any
   * detected Exiled Exchange 2 config. Reserved EE2 defaults and custom EE2 keys are NEVER registered.
   */
  apply(hotkeys: Hotkeys, active: boolean, ee2Config?: Ee2ConfigSummary | null): HotkeyApplyResult {
    const errors: string[] = []
    const conflicts = findAllEe2Conflicts(
      {
        toggleCodex: hotkeys.toggleCodex,
        workspace: hotkeys.workspace,
        toggleHud: hotkeys.toggleHud,
        openSearch: hotkeys.openSearch,
        togglePeek: hotkeys.togglePeek
      },
      ee2Config ?? null
    )
    const conflictedActions = new Set<string>(conflicts.map((c) => c.grimoireAction))

    const desired = new Map<HotkeyAction, string>()
    const owner = new Map<string, HotkeyAction>()

    for (const conflict of conflicts) {
      const label = ACTION_LABELS[conflict.grimoireAction as HotkeyAction] ?? conflict.grimoireAction
      errors.push(
        `${display(conflict.hotkey)} (${label}) conflicts with ${conflict.ee2Label} — skipped so Exiled Exchange 2 keeps it. Pick another key in Settings.`
      )
    }

    for (const action of ACTIONS) {
      if (conflictedActions.has(action)) continue
      if (OPTIONAL.has(action) && !(hotkeys[action] ?? '').trim()) continue

      const check = validateAccelerator(hotkeys[action], ACTION_LABELS[action])
      if (!check.ok) {
        errors.push(check.error)
        continue
      }
      const first = owner.get(check.accelerator)
      if (first) {
        errors.push(
          `${display(check.accelerator)} is set for both ${ACTION_LABELS[first]} and ${ACTION_LABELS[action]} — pick a different key for one.`
        )
        continue
      }
      owner.set(check.accelerator, action)
      desired.set(action, check.accelerator)
      if (check.warning) errors.push(check.warning)
    }

    // Release removed or inactive shortcuts first so swaps succeed atomically.
    for (const [action, acc] of [...this.registered]) {
      if (active && desired.get(action) === acc) continue
      this.safeUnregister(acc)
      this.registered.delete(action)
    }
    for (const [action, f] of [...this.failed]) {
      if (desired.get(action) !== f.acc) this.failed.delete(action)
    }

    if (active) {
      for (const [action, acc] of desired) {
        if (this.registered.has(action)) continue
        let ok = false
        let threw = false
        try {
          ok = this.gs.register(acc, () => this.handlers[action]())
        } catch {
          threw = true
        }
        if (ok) {
          this.registered.set(action, acc)
          this.failed.delete(action)
        } else {
          this.failed.set(action, { acc, threw })
        }
      }
    }

    for (const action of ACTIONS) {
      const f = this.failed.get(action)
      if (!f) continue
      errors.push(
        f.threw
          ? `${display(f.acc)} couldn't be set up as a hotkey — pick another key in Settings.`
          : `${display(f.acc)} is already used by another app — pick another key in Settings.`
      )
    }

    return { errors, conflicts }
  }

  dispose(): void {
    for (const acc of this.registered.values()) this.safeUnregister(acc)
    this.registered.clear()
    this.failed.clear()
  }

  private safeUnregister(acc: string): void {
    try {
      this.gs.unregister(acc)
    } catch {
      // Already unregistered; nothing left to clean up.
    }
  }
}
