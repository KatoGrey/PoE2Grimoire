import type { CompanionSettings, Hotkeys, Settings } from './types'
import type { Ee2ConfigSummary } from './poe2-types'

export type HotkeyAction = keyof Hotkeys

export type AcceleratorCheck =
  | { ok: true; accelerator: string; warning?: string }
  | { ok: false; error: string }

export const ACTIONS: readonly HotkeyAction[] = [
  'toggleCodex',
  'toggleHud',
  'openSearch',
  'togglePeek',
  'workspace'
]
/** Actions that may be left blank (disabled). */
export const OPTIONAL = new Set<HotkeyAction>(['openSearch', 'togglePeek', 'workspace'])

export const ACTION_LABELS: Record<HotkeyAction, string> = {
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
  spacebar: 'Space',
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
  arrowup: 'Up',
  arrowleft: 'Left',
  arrowright: 'Right',
  arrowdown: 'Down',
  pgup: 'PageUp',
  pgdn: 'PageDown',
  back: 'Backspace',
  ins: 'Insert',
  del: 'Delete',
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
  numdiv: 'numdiv',
  numpadadd: 'numadd',
  numpadsubtract: 'numsub',
  numpadmultiply: 'nummult',
  numpaddivide: 'numdiv',
  numpaddecimal: 'numdec',
  minus: '-',
  equal: '=',
  comma: ',',
  period: '.',
  slash: '/',
  backslash: '\\',
  bracketleft: '[',
  bracketright: ']',
  backquote: '`',
  tilde: '`',
  quote: "'",
  semicolon: ';'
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
  return Object.hasOwn(NAMED_KEYS, lower) ? NAMED_KEYS[lower] : null
}

/** Canonical Electron accelerator ("shift+control+f6" -> "Ctrl+Shift+F6"), or null if invalid. */
export function normalizeAccelerator(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const parts = raw.split('+').map((p) => p.trim())
  if (parts.length === 0 || parts.some((p) => p === '')) return null
  const keyToken = parts[parts.length - 1]
  const mods = new Set<string>()
  for (const token of parts.slice(0, -1)) {
    const mod = Object.hasOwn(MODIFIERS, token.toLowerCase()) ? MODIFIERS[token.toLowerCase()] : undefined
    if (!mod || mods.has(mod)) return null
    mods.add(mod)
  }
  if (mods.has('AltGr') && (mods.has('Ctrl') || mods.has('Alt'))) return null
  const key = canonicalKey(keyToken)
  if (!key) return null
  return [...MODIFIER_ORDER.filter((m) => mods.has(m)), key].join('+')
}

export function display(acc: string): string {
  return acc
    .split('+')
    .map((p) => (p === 'Super' || p === 'Meta' ? 'Win' : p))
    .join('+')
}

const FIXED = new Map([
  ['Escape', 'dismissing panels'],
  ['Ctrl+C', 'copying items'],
  ['Ctrl+Alt+C', 'copying advanced item details'],
  ['Shift+F8', 'tooltip inspection']
])

const OVERLAY_CONFLICTS: Record<string, string> = {
  'Alt+Z': 'Alt+Z also opens the NVIDIA overlay — both will react to it.',
  'Shift+Tab': 'Shift+Tab also opens the Steam overlay — both will react to it.',
  'Shift+`': 'Shift+` is used by some game overlays — both may react to it.',
  'Super+G': 'Win+G also opens the Xbox Game Bar — both will react to it.'
}

export function validateAccelerator(raw: string, label = 'This hotkey'): AcceleratorCheck {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) return { ok: false, error: `${label} has no key — pick one in Settings.` }
  const acc = normalizeAccelerator(text)
  if (!acc) {
    const tokens = text
      .split('+')
      .map((p) => p.trim())
      .filter(Boolean)
    if (tokens.length > 0 && tokens.every((t) => Object.hasOwn(MODIFIERS, t.toLowerCase()))) {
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
  // Mirror the shortcuts handled by the Grimoire window, including Meta and
  // numpad digits, so registering a global accelerator cannot swallow them.
  const navigation = (mods.includes('Ctrl') || mods.includes('Super')) && !mods.includes('Alt')
  let fixed = FIXED.get(keyIdentity(acc)) ?? EE2_RESERVED_HOTKEYS[acc]
  if (navigation && /^(?:num)?[1-9]$/.test(key) && !mods.includes('Shift')) fixed = 'Grimoire tab navigation'
  if (navigation && key === 'K') fixed = 'Quick Search'
  if (
    (!mods.length || mods.every((m) => m === 'Shift' || m === 'Ctrl')) &&
    /^(Tab|Left|Right|Up|Down|PageUp|PageDown|Home|End|Enter|Insert|Delete|Backspace)$/.test(key)
  )
    fixed = 'navigation and editing'
  if (navigation && /^[AVXYZ]$/.test(key)) fixed = 'text editing'
  if (!mods.some((m) => m !== 'Shift') && /^num(?:[0-9]|dec|add|sub|mult|div)$/.test(key))
    fixed = 'number entry'
  if (fixed) return { ok: false, error: display(acc) + ' is reserved for ' + fixed + '.' }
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

export type PanelField = 'skillsKey' | 'passivesKey'
export type ShortcutBindings = Hotkeys & Pick<CompanionSettings, PanelField>
export type ShortcutField = keyof ShortcutBindings

export const shortcutLabels: Record<ShortcutField, string> = {
  skillsKey: 'Skills panel',
  passivesKey: 'Passive tree panel',
  ...ACTION_LABELS
}
export const shortcutFields: ShortcutField[] = ['skillsKey', 'passivesKey', ...ACTIONS]
export function shortcutBindings(settings: Settings): ShortcutBindings {
  const { skillsKey, passivesKey } = settings.companion
  return { skillsKey, passivesKey, ...settings.hotkeys }
}

// Panel shortcuts are observed as one Windows key. Canonical names must also
// be understood by the clipboard watcher's existing hotkeyToVks decoder.
const panelNames = new Map([
  ['Capslock', 'CapsLock'],
  ['numadd', 'NumpadAdd'],
  ['numsub', 'NumpadSubtract'],
  ['nummult', 'NumpadMultiply'],
  ['numdec', 'NumpadDecimal'],
  ['numdiv', 'NumpadDivide'],
  ['Plus', '='],
  ['~', '`']
])
export function panelKey(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '+') return '='
  if (!trimmed || trimmed.includes('+')) return null
  const key = canonicalKey(trimmed)
  if (!key) return null
  if (panelNames.has(key)) return panelNames.get(key)!
  if (/^num\d$/.test(key)) return 'Numpad' + key.slice(-1)
  if (
    /^(?:[A-Z0-9]|F\d+|Backspace|Tab|Space|PageUp|PageDown|End|Home|Left|Up|Right|Down|Insert|Delete)$/.test(
      key
    )
  )
    return key
  return key.length === 1 && ";=,-./\\[]'`".includes(key) ? key : null
}

function isPanel(field: ShortcutField): field is PanelField {
  return field === 'skillsKey' || field === 'passivesKey'
}
export function keyIdentity(key: string) {
  return key
    .replace(/^AltGr\+/, 'Ctrl+Alt+')
    .replace(/(^|\+)Plus$/, '$1=')
    .replace(/~$/, '`')
}

/** Keep the editor and runtime in sync when EE2 changes its shortcuts. */
export function ee2Shortcuts(config?: Ee2ConfigSummary | null) {
  const reserved = new Map(Object.entries(EE2_RESERVED_HOTKEYS))
  function add(raw: string, label: string) {
    const key = normalizeAccelerator(raw)
    if (key) reserved.set(keyIdentity(key), label)
  }
  for (const key of config?.hotkeys ?? []) add(key, 'Exiled Exchange 2 hotkey')
  for (const key of config?.priceCheckHotkeys ?? []) add(key, 'Exiled Exchange 2 price check')
  if (config?.overlayKey) add(config.overlayKey, 'Exiled Exchange 2 overlay')
  return reserved
}

export function shortcutIssues(values: ShortcutBindings, config?: Ee2ConfigSummary | null) {
  const issues: Partial<Record<ShortcutField, string>> = {}
  const owners = new Map<string, ShortcutField>()
  const ee2 = ee2Shortcuts(config)
  for (const field of shortcutFields) {
    const raw = values[field]
    let key: string
    if (isPanel(field)) {
      const panel = panelKey(raw)
      if (!panel) {
        issues[field] = 'Choose one key, such as G or F8. Enter, Esc and modifiers are unavailable.'
        continue
      }
      key = normalizeAccelerator(panel) ?? panel
    } else {
      if (OPTIONAL.has(field) && !raw.trim()) continue
      const normalized = normalizeAccelerator(raw)
      if (normalized && ee2.has(keyIdentity(normalized))) {
        issues[field] = display(normalized) + ' is used by Exiled Exchange 2.'
        continue
      }
      const result = validateAccelerator(raw, shortcutLabels[field])
      if (!result.ok) {
        issues[field] = result.error
        continue
      }
      key = result.accelerator
    }
    const identity = keyIdentity(key)
    if (ee2.has(identity)) {
      issues[field] = display(key) + ' is used by Exiled Exchange 2.'
      continue
    }
    const other = owners.get(identity)
    if (other) {
      issues[field] = display(key) + ' is already assigned to ' + shortcutLabels[other] + '.'
      issues[other] = display(key) + ' is also assigned to ' + shortcutLabels[field] + '.'
    } else owners.set(identity, field)
  }
  return issues
}

/** Send both sides of a key swap together. Do not rewrite legacy bindings or
 * replace the companion settings object when only global shortcuts changed. */
export function shortcutPatch(settings: Settings, values: ShortcutBindings): Partial<Settings> {
  const current = shortcutBindings(settings)
  const patch: Partial<Settings> = {}
  for (const field of shortcutFields) {
    if (current[field] === values[field]) continue
    const raw = values[field].trim()
    if (isPanel(field)) {
      patch.companion ??= { ...settings.companion }
      patch.companion[field] = panelKey(raw) ?? raw
    } else {
      patch.hotkeys ??= { ...settings.hotkeys }
      patch.hotkeys[field] = normalizeAccelerator(raw) ?? raw
    }
  }
  return patch
}
