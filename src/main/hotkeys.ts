// Global hotkeys (Electron globalShortcut) with validation, Exiled Exchange 2 deconfliction,
// and player-readable diagnostics. Keys are only held while Path of Exile 2 or PoE2Grimoire is
// active when `hotkeysOnlyInGame` is enabled, and EE2-bound keys are NEVER registered.

import type { Ee2ConfigSummary, HotkeyConflict } from '@shared/poe2-types'
import type { Hotkeys, Settings } from '@shared/types'
import {
  ACTIONS,
  ACTION_LABELS,
  OPTIONAL,
  display,
  validateAccelerator,
  normalizeAccelerator,
  ee2Shortcuts,
  keyIdentity,
  shortcutBindings,
  shortcutFields,
  shortcutIssues,
  type HotkeyAction
} from '@shared/shortcuts'
export {
  normalizeAccelerator,
  validateAccelerator,
  EE2_RESERVED_HOTKEYS,
  type AcceleratorCheck,
  type HotkeyAction
} from '@shared/shortcuts'

/** Minimal Electron globalShortcut interface (injected so tests never register real keys). */
export interface GlobalShortcutLike {
  register(accelerator: string, callback: () => void): boolean
  unregister(accelerator: string): void
}

export interface HotkeyApplyResult {
  errors: string[]
  conflicts: HotkeyConflict[]
}

/**
 * Merge dynamic conflicts from Exiled Exchange 2's config.json with the 5 always-reserved
 * EE2 default hotkeys (`Ctrl+D`, `Alt+D`, `Shift+Space`, `F5`, `F9`).
 */
export function findAllEe2Conflicts(
  hotkeys: Hotkeys | Record<string, string>,
  ee2Config?: Ee2ConfigSummary | null
): HotkeyConflict[] {
  const reserved = ee2Shortcuts(ee2Config)
  const merged: HotkeyConflict[] = []
  for (const [grimoireAction, rawHotkey] of Object.entries(hotkeys)) {
    const hotkey = normalizeAccelerator(rawHotkey)
    if (!hotkey) continue
    const ee2Label = reserved.get(keyIdentity(hotkey))
    if (ee2Label) merged.push({ grimoireAction, hotkey, ee2Label })
  }
  return merged
}

export class HotkeyManager {
  private readonly registered = new Map<string, HotkeyAction>()
  private readonly pending = new Set<string>()
  private readonly failed = new Map<HotkeyAction, { acc: string; threw: boolean }>()

  constructor(
    private readonly gs: GlobalShortcutLike,
    private readonly handlers: Record<HotkeyAction, () => void>
  ) {}

  /**
   * Reconcile Electron globalShortcut registrations with `hotkeys`, active focus state, and any
   * detected Exiled Exchange 2 config. Reserved EE2 defaults and custom EE2 keys are NEVER registered.
   */
  apply(
    hotkeys: Hotkeys,
    active: boolean,
    ee2Config?: Ee2ConfigSummary | null,
    paused = false
  ): HotkeyApplyResult {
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
      // Release disabled shortcuts to the game, keeping just the key that resumes Grimoire.
      if (paused && action !== 'toggleCodex') continue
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

    // Reassign callbacks by accelerator so a swap never drops either binding.
    for (const acc of this.registered.keys()) {
      if (active && owner.has(acc)) continue
      this.safeUnregister(acc)
      this.registered.delete(acc)
    }
    for (const [action, f] of this.failed) {
      if (desired.get(action) !== f.acc) this.failed.delete(action)
    }

    if (active) {
      for (const [action, acc] of desired) {
        if (!this.registered.has(acc) && !this.pending.delete(acc)) {
          const failure = this.register(acc)
          if (failure) {
            this.failed.set(action, { acc, threw: failure === 'invalid' })
            continue
          }
        }
        this.registered.set(acc, action)
        this.failed.delete(action)
      }
    }
    this.releasePending()

    for (const action of ACTIONS) {
      const f = this.failed.get(action)
      if (f) errors.push(registrationError(f.acc, f.threw))
    }
    return { errors, conflicts }
  }

  /** Reserve edited accelerators before settings are persisted. The same-turn
   * apply claims them. Roll back if the write fails or the app is inactive. */
  prepareEdit(accelerators: string[]): void {
    for (const acc of accelerators) {
      if (this.registered.has(acc) || this.pending.has(acc)) continue
      const failure = this.register(acc)
      if (failure) {
        this.releasePending()
        throw new Error(registrationError(acc, failure === 'invalid'))
      }
      this.pending.add(acc)
    }
    if (this.pending.size) queueMicrotask(() => this.releasePending())
  }

  private register(acc: string): 'invalid' | 'busy' | undefined {
    try {
      const ok = this.gs.register(acc, () => {
        const action = this.registered.get(acc)
        if (action) this.handlers[action]()
      })
      if (!ok) return 'busy'
    } catch {
      return 'invalid'
    }
  }

  private releasePending() {
    for (const acc of this.pending) this.safeUnregister(acc)
    this.pending.clear()
  }

  dispose(): void {
    this.releasePending()
    for (const acc of this.registered.keys()) this.safeUnregister(acc)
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

function registrationError(acc: string, threw: boolean) {
  return (
    display(acc) +
    (threw
      ? ' could not be registered. Choose a different key.'
      : ' is already used by another app. Choose a different key.')
  )
}

/** Only reject newly edited fields. Old preferences can be corrected gradually. */
export function assertShortcutEdit(
  before: Settings,
  next: Settings,
  config?: Ee2ConfigSummary | null,
  manager?: HotkeyManager | null
) {
  const previous = shortcutBindings(before)
  const values = shortcutBindings(next)
  const changed = shortcutFields.filter((field) => previous[field] !== values[field])
  if (!changed.length) return
  const issues = shortcutIssues(values, config)
  for (const field of changed) {
    if (issues[field]) throw new Error(issues[field])
  }
  const accelerators = ACTIONS.filter((action) => changed.includes(action))
    .map((action) => normalizeAccelerator(values[action]))
    .filter((v): v is string => !!v)
  if (accelerators.length) manager?.prepareEdit(accelerators)
}
