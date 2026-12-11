// Pure reader and hotkey conflict detector for Exiled Exchange 2's config.json.
// Zero Electron or koffi imports; uses only Node fs/os/path + shared contracts.

import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Ee2ConfigSummary, Ee2MapStat, HotkeyConflict } from '@shared/poe2-types'

/* ------------------------------------------------------------------ */
/* Hotkey Normalization                                                */
/* ------------------------------------------------------------------ */

type CanonicalModifier = 'Ctrl' | 'Alt' | 'Shift' | 'Meta'

const MODIFIER_ORDER: readonly CanonicalModifier[] = ['Ctrl', 'Alt', 'Shift', 'Meta']

const MODIFIER_ALIASES: Record<string, CanonicalModifier> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  cmdorctrl: 'Ctrl',
  commandorcontrol: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
  win: 'Meta',
  super: 'Meta',
  cmd: 'Meta',
  command: 'Meta'
}

const KEY_ALIASES: Record<string, string> = {
  space: 'Space',
  spacebar: 'Space',
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  backspace: 'Backspace',
  back: 'Backspace',
  del: 'Delete',
  delete: 'Delete',
  ins: 'Insert',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pgup: 'PageUp',
  pagedown: 'PageDown',
  pgdn: 'PageDown',
  up: 'Up',
  arrowup: 'Up',
  down: 'Down',
  arrowdown: 'Down',
  left: 'Left',
  arrowleft: 'Left',
  right: 'Right',
  arrowright: 'Right',
  capslock: 'CapsLock',
  plus: 'Plus',
  minus: 'Minus',
  '-': 'Minus',
  equal: 'Equal',
  '=': 'Equal',
  backquote: 'Backquote',
  tilde: 'Backquote',
  '`': 'Backquote',
  '~': 'Backquote',
  comma: 'Comma',
  ',': 'Comma',
  period: 'Period',
  '.': 'Period',
  slash: 'Slash',
  '/': 'Slash',
  backslash: 'Backslash',
  '\\': 'Backslash',
  semicolon: 'Semicolon',
  ';': 'Semicolon',
  quote: 'Quote',
  "'": 'Quote',
  bracketleft: 'BracketLeft',
  '[': 'BracketLeft',
  bracketright: 'BracketRight',
  ']': 'BracketRight',
  numpadadd: 'NumpadAdd',
  numpadsubtract: 'NumpadSubtract',
  numpadmultiply: 'NumpadMultiply',
  numpaddivide: 'NumpadDivide',
  numpaddecimal: 'NumpadDecimal'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isModifierToken(raw: string): boolean {
  return MODIFIER_ALIASES[raw.trim().toLowerCase()] !== undefined
}

function normalizeNonModifierToken(token: string): string {
  const lower = token.toLowerCase()
  const alias = KEY_ALIASES[lower]
  if (alias) return alias

  if (/^[a-z]$/.test(lower)) {
    return lower.toUpperCase()
  }

  if (/^[0-9]$/.test(lower)) {
    return lower
  }

  const fnMatch = /^f(\d{1,2})$/.exec(lower)
  if (fnMatch) {
    const num = Number.parseInt(fnMatch[1], 10)
    if (num >= 1 && num <= 24) {
      return `F${num}`
    }
  }

  const numpadMatch = /^(?:num|numpad)(\d)$/.exec(lower)
  if (numpadMatch) {
    return `Numpad${numpadMatch[1]}`
  }

  return token[0].toUpperCase() + token.slice(1).toLowerCase()
}

/** Canonicalize a hotkey string into consistent casing, modifier order, and `+` spacing. */
export function normalizeHotkey(raw: string): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed === '+') return 'Plus'

  const prepared = trimmed.replace(/\+\s*\+$/, '+Plus')
  const parts = prepared
    .split('+')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)

  if (parts.length === 0) return ''

  const modifiers = new Set<CanonicalModifier>()
  const keys: string[] = []

  for (const part of parts) {
    const mod = MODIFIER_ALIASES[part.toLowerCase()]
    if (mod) {
      modifiers.add(mod)
      continue
    }
    const key = normalizeNonModifierToken(part)
    if (!keys.includes(key)) {
      keys.push(key)
    }
  }

  const ordered: string[] = []
  for (const mod of MODIFIER_ORDER) {
    if (modifiers.has(mod)) ordered.push(mod)
  }
  ordered.push(...keys)

  return ordered.join('+')
}

/* ------------------------------------------------------------------ */
/* Config Path & Schema Parsing                                        */
/* ------------------------------------------------------------------ */

/** Default Windows path to Exiled Exchange 2's config.json. */
export function defaultEe2ConfigPath(appDataDir?: string): string {
  const explicit = appDataDir?.trim()
  const envAppData = process.env.APPDATA?.trim()
  const baseDir =
    explicit && explicit.length > 0
      ? explicit
      : envAppData && envAppData.length > 0
        ? envAppData
        : join(homedir(), 'AppData', 'Roaming')

  return join(baseDir, 'exiled-exchange-2', 'apt-data', 'config.json')
}

function pushUnique(target: string[], value: string): void {
  if (value && !target.includes(value)) {
    target.push(value)
  }
}

function mapDecisionCode(rawDecision: unknown): Ee2MapStat['decision'] {
  if (typeof rawDecision !== 'string' || rawDecision.length === 0) return 'seen'
  const first = rawDecision[0].toLowerCase()
  if (first === 'd') return 'danger'
  if (first === 'w') return 'warning'
  if (first === 'g') return 'desirable'
  return 'seen'
}

/** Parse an already-decoded Exiled Exchange 2 config.json object into a normalized summary. */
export function parseEe2ConfigJson(
  raw: unknown,
  configPath: string,
  now?: number
): Ee2ConfigSummary | null {
  if (!isRecord(raw)) return null

  const priceCheckHotkeys: string[] = []
  const hotkeys: string[] = []
  const mapStats: Ee2MapStat[] = []

  const leagueId =
    typeof raw.leagueId === 'string' && raw.leagueId.trim().length > 0
      ? raw.leagueId.trim()
      : undefined
  const windowTitle =
    typeof raw.windowTitle === 'string' && raw.windowTitle.trim().length > 0
      ? raw.windowTitle.trim()
      : undefined

  let overlayKey: string | undefined
  if (typeof raw.overlayKey === 'string') {
    const normalizedOverlay = normalizeHotkey(raw.overlayKey)
    if (normalizedOverlay) {
      overlayKey = normalizedOverlay
      pushUnique(hotkeys, normalizedOverlay)
    }
  }

  const restoreClipboard = raw.restoreClipboard === true

  if (Array.isArray(raw.widgets)) {
    for (const widget of raw.widgets) {
      if (!isRecord(widget)) continue

      const wmType = typeof widget.wmType === 'string' ? widget.wmType : ''

      if (wmType === 'price-check') {
        const rawHotkey = typeof widget.hotkey === 'string' ? widget.hotkey.trim() : ''
        const rawHold = typeof widget.hotkeyHold === 'string' ? widget.hotkeyHold.trim() : ''
        const rawLocked = typeof widget.hotkeyLocked === 'string' ? widget.hotkeyLocked.trim() : ''

        if (rawHotkey) {
          const combined =
            rawHold && isModifierToken(rawHold)
              ? normalizeHotkey(`${rawHold}+${rawHotkey}`)
              : normalizeHotkey(rawHotkey)
          pushUnique(priceCheckHotkeys, combined)
          pushUnique(hotkeys, combined)
        }

        if (rawLocked) {
          const locked = normalizeHotkey(rawLocked)
          pushUnique(priceCheckHotkeys, locked)
          pushUnique(hotkeys, locked)
        }
      } else {
        if (typeof widget.hotkey === 'string') {
          pushUnique(hotkeys, normalizeHotkey(widget.hotkey))
        }
        if (typeof widget.hotkeyLocked === 'string') {
          pushUnique(hotkeys, normalizeHotkey(widget.hotkeyLocked))
        }
      }

      if (isRecord(widget.maps) && Array.isArray(widget.maps.selectedStats)) {
        for (const stat of widget.maps.selectedStats) {
          if (!isRecord(stat)) continue
          const matcher = typeof stat.matcher === 'string' ? stat.matcher.trim() : ''
          if (!matcher) continue

          const entry: Ee2MapStat = {
            matcher,
            decision: mapDecisionCode(stat.decision)
          }
          if (typeof stat.decision === 'string') {
            entry.raw = stat.decision
          }
          mapStats.push(entry)
        }
      }
    }
  }

  if (Array.isArray(raw.commands)) {
    for (const cmd of raw.commands) {
      if (!isRecord(cmd)) continue
      if (typeof cmd.hotkey === 'string') {
        pushUnique(hotkeys, normalizeHotkey(cmd.hotkey))
      }
    }
  }

  const summary: Ee2ConfigSummary = {
    configPath,
    priceCheckHotkeys,
    hotkeys,
    restoreClipboard,
    mapStats,
    loadedAt: now ?? Date.now()
  }

  if (leagueId !== undefined) summary.leagueId = leagueId
  if (windowTitle !== undefined) summary.windowTitle = windowTitle
  if (overlayKey !== undefined) summary.overlayKey = overlayKey

  return summary
}

/** Safely read and parse Exiled Exchange 2's config.json from disk; returns null if missing or corrupt. */
export function readEe2Config(configPath?: string): Ee2ConfigSummary | null {
  const targetPath = configPath && configPath.trim().length > 0 ? configPath : defaultEe2ConfigPath()
  if (!existsSync(targetPath)) return null

  try {
    const rawText = readFileSync(targetPath, 'utf8').replace(/^\uFEFF/, '')
    const parsed: unknown = JSON.parse(rawText)
    return parseEe2ConfigJson(parsed, targetPath)
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ */
/* Hotkey Deconfliction                                                */
/* ------------------------------------------------------------------ */

/** Detect normalized hotkey collisions between PoE2Grimoire bindings and Exiled Exchange 2. */
export function findHotkeyConflicts(
  grimoireHotkeys: Record<string, string>,
  ee2: Ee2ConfigSummary | null
): HotkeyConflict[] {
  if (!ee2) return []

  const ee2Labels = new Map<string, string>()

  for (const hk of ee2.hotkeys) {
    const norm = normalizeHotkey(hk)
    if (norm) ee2Labels.set(norm, 'Exiled Exchange 2 hotkey')
  }
  for (const hk of ee2.priceCheckHotkeys) {
    const norm = normalizeHotkey(hk)
    if (norm) ee2Labels.set(norm, 'Exiled Exchange 2 price check')
  }
  if (ee2.overlayKey) {
    const norm = normalizeHotkey(ee2.overlayKey)
    if (norm) ee2Labels.set(norm, 'Exiled Exchange 2 overlay')
  }

  const conflicts: HotkeyConflict[] = []
  for (const [grimoireAction, rawHotkey] of Object.entries(grimoireHotkeys)) {
    const normalized = normalizeHotkey(rawHotkey)
    if (!normalized) continue
    const ee2Label = ee2Labels.get(normalized)
    if (ee2Label) {
      conflicts.push({
        grimoireAction,
        hotkey: normalized,
        ee2Label
      })
    }
  }

  return conflicts
}
