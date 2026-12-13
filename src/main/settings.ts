import { normalizeSides } from '../shared/inspection'
import { normalizeHunt, setSlotGoals, type HuntPatch } from '@shared/hunt'
import {
  DEFAULT_SETTINGS,
  POE2_ACCENTS,
  type HudAnchor,
  type Poe2Accent,
  type Settings
} from '@shared/types'
import { HUD_ANCHORS, LAYOUT_PRESETS } from '@shared/layout'
import { PEEK_KEYS, PEEK_OPACITY_MAX, PEEK_OPACITY_MIN } from '@shared/peek'
import { parseSemver } from '@shared/updater'

const ANCHORS: HudAnchor[] = [...HUD_ANCHORS, 'custom']
const PRESETS: string[] = ['auto', 'custom', ...LAYOUT_PRESETS.map((p) => p.id)]

const clamp = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d

const finiteOpt = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined

const nonEmptyStr = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined

function normalizeWindowBounds(
  raw: unknown
): Settings['windowBounds'] {
  if (!raw || typeof raw !== 'object') return undefined
  const b = raw as Record<string, unknown>
  const x = finiteOpt(b.x)
  const y = finiteOpt(b.y)
  const width = finiteOpt(b.width)
  const height = finiteOpt(b.height)
  if (x === undefined || y === undefined || width === undefined || height === undefined) {
    return undefined
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.max(360, Math.round(width)),
    height: Math.max(300, Math.round(height))
  }
}

/** Merge a stored or patched settings object onto PoE2Grimoire defaults and clamp every bound. */
export function normalizeSettings(raw: unknown): Settings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>
  const d = DEFAULT_SETTINGS
  const rawHotkeys = (s.hotkeys && typeof s.hotkeys === 'object' ? s.hotkeys : {}) as Partial<Settings['hotkeys']>
  const rawHud = (s.hud && typeof s.hud === 'object' ? s.hud : {}) as Partial<Settings['hud']>
  const rawComp = (s.companion && typeof s.companion === 'object' ? s.companion : {}) as Partial<Settings['companion']>
  const rawEe2 = (s.ee2 && typeof s.ee2 === 'object' ? s.ee2 : {}) as Partial<Settings['ee2']>
  const rawUpdates = (s.updates && typeof s.updates === 'object' ? s.updates : {}) as Partial<Settings['updates']>
  const inlay = s.inlay

  const hudX = finiteOpt(rawHud.x)
  const hudY = finiteOpt(rawHud.y)
  const compX = finiteOpt(rawComp.x)
  const compY = finiteOpt(rawComp.y)
  const customConfigPath = nonEmptyStr(rawEe2.customConfigPath)
  const parsedDismissed =
    typeof rawUpdates.dismissedVersion === 'string' ? parseSemver(rawUpdates.dismissedVersion) : null
  const dismissedVersion = parsedDismissed ? parsedDismissed.join('.') : undefined
  const windowBounds = normalizeWindowBounds(s.windowBounds)

  const out: Settings = {
    journey:{ enabled:s.journey?.enabled===true,path:nonEmptyStr(s.journey?.path)??'' },
    geForceNow:s.geForceNow===true,
    geForceNowBrowser:s.geForceNowBrowser===true,
    inlay: {
      sides: normalizeSides(inlay?.sides),
      streamDelay: Math.round(clamp(inlay?.streamDelay,0,1000,0)),
      smartHover:inlay?.smartHover===true,
      altInspect:inlay?.altInspect===true,
      autoHover:inlay?.autoHover===true,
      dwellMs: Math.round(clamp(inlay?.dwellMs, 150, 800, d.inlay.dwellMs ?? 260)),
      hover: inlay?.hover === true,
      prices: inlay?.prices !== false,
      guide: inlay?.guide !== false,
      adaptive: inlay?.adaptive !== false,
      delay: Math.round(clamp(inlay?.delay, 250, 1400, d.inlay.delay)),
      league: nonEmptyStr(inlay?.league)?.slice(0,80) ?? ''
    },
    hotkeys: {
      workspace: typeof rawHotkeys.workspace==='string'? rawHotkeys.workspace : d.hotkeys.workspace,
      toggleCodex: typeof rawHotkeys.toggleCodex === 'string' ? rawHotkeys.toggleCodex : d.hotkeys.toggleCodex,
      toggleHud: typeof rawHotkeys.toggleHud === 'string' ? rawHotkeys.toggleHud : d.hotkeys.toggleHud,
      openSearch: typeof rawHotkeys.openSearch === 'string' ? rawHotkeys.openSearch : d.hotkeys.openSearch,
      togglePeek: typeof rawHotkeys.togglePeek === 'string' ? rawHotkeys.togglePeek : d.hotkeys.togglePeek
    },
    hotkeysOnlyInGame: s.hotkeysOnlyInGame !== false,
    keepGameFocus: s.keepGameFocus !== false,
    mode: s.mode === 'window' ? 'window' : 'overlay',
    dock: s.dock === 'left' ? 'left' : 'right',
    panelWidth: Math.round(clamp(s.panelWidth, 420, 1100, d.panelWidth)),
    panelOpacity: Math.round(clamp(s.panelOpacity, 0.6, 1, d.panelOpacity) * 100) / 100,
    uiScale: Math.round(clamp(s.uiScale, 0.8, 1.4, d.uiScale) * 100) / 100,
    autoHide: s.autoHide !== false,
    hud: {
      enabled: rawHud.enabled !== false,
      opacity: Math.round(clamp(rawHud.opacity, 0.35, 1, d.hud.opacity) * 100) / 100,
      width: Math.round(clamp(rawHud.width, 240, 640, d.hud.width)),
      scale: Math.round(clamp(rawHud.scale, 0.7, 1.6, d.hud.scale) * 100) / 100,
      anchor: ANCHORS.includes(rawHud.anchor as HudAnchor) ? (rawHud.anchor as HudAnchor) : d.hud.anchor,
      locked: rawHud.locked !== false,
      ...(hudX !== undefined ? { x: Math.round(hudX) } : {}),
      ...(hudY !== undefined ? { y: Math.round(hudY) } : {})
    },
    companion: {
      enabled: rawComp.enabled !== false,
      skillsKey: nonEmptyStr(rawComp.skillsKey) ?? d.companion.skillsKey,
      passivesKey: nonEmptyStr(rawComp.passivesKey) ?? d.companion.passivesKey,
      autoCloseOnEsc: rawComp.autoCloseOnEsc !== false,
      chatSafe: rawComp.chatSafe !== false,
      side: rawComp.side === 'left' ? 'left' : 'right',
      scale: Math.round(clamp(rawComp.scale, 0.8, 1.4, d.companion.scale) * 100) / 100,
      ...(compX !== undefined ? { x: Math.round(compX) } : {}),
      ...(compY !== undefined ? { y: Math.round(compY) } : {})
    },
    ee2: {
      enabled: rawEe2.enabled !== false,
      watchClipboard: rawEe2.watchClipboard !== false,
      showItemVerdicts: rawEe2.showItemVerdicts !== false,
      showGemAdvisor: rawEe2.showGemAdvisor !== false,
      showWaystoneDanger: rawEe2.showWaystoneDanger !== false,
      bubbleDurationMs: Math.round(clamp(rawEe2.bubbleDurationMs, 3000, 60000, d.ee2.bubbleDurationMs)),
      ...(customConfigPath !== undefined ? { customConfigPath } : {})
    },
    display: nonEmptyStr(s.display) ?? 'auto',
    layoutPreset: PRESETS.includes(s.layoutPreset as string)
      ? (s.layoutPreset as Settings['layoutPreset'])
      : 'auto',
    panelGapTop: Math.round(clamp(s.panelGapTop, 0, 0.4, d.panelGapTop) * 1000) / 1000,
    panelGapBottom: Math.round(clamp(s.panelGapBottom, 0, 0.3, d.panelGapBottom) * 1000) / 1000,
    fadeWhilePlaying: Math.round(clamp(s.fadeWhilePlaying, 0.25, 1, d.fadeWhilePlaying) * 100) / 100,
    peek: s.peek === true,
    peekKey: PEEK_KEYS.includes(s.peekKey as Settings['peekKey']) ? (s.peekKey as Settings['peekKey']) : d.peekKey,
    peekOpacity: Math.round(clamp(s.peekOpacity, PEEK_OPACITY_MIN, PEEK_OPACITY_MAX, d.peekOpacity) * 100) / 100,
    accent: POE2_ACCENTS.includes(s.accent as Poe2Accent) ? (s.accent as Poe2Accent) : d.accent,

    setupDone: s.setupDone === true,
    importer: s.importer === true,
    blockAds: s.blockAds !== false,
    startWithWindows: s.startWithWindows === true,
    colorAid: s.colorAid === true,
    reduceMotion: s.reduceMotion === true,
    updates: {
      autoCheck: rawUpdates.autoCheck !== false,
      ...(dismissedVersion ? { dismissedVersion } : {})
    }
  }

  const hunt = normalizeHunt(s.hunt)
  if (hunt.length) out.hunt = hunt
  if (windowBounds) out.windowBounds = windowBounds
  return out
}

/** Commit only the requested slot against the latest main-process settings. */
export function patchHunt(current: Settings, patch: HuntPatch): Settings {
  const hunt = setSlotGoals(current, patch, patch?.goals)
  const next = { ...current }
  if (hunt.length) next.hunt = hunt
  else delete next.hunt
  return next
}

/** Deep-merge a partial settings patch from the renderer onto current settings and normalize. */
export function patchSettings(current: Settings, patch: Partial<Settings>): Settings {
  const companionMerged: Partial<Settings['companion']> = {
    ...current.companion,
    ...(patch.companion ?? {})
  }
  const nextSide = patch.companion?.side
  if ((nextSide === 'left' || nextSide === 'right') && nextSide !== current.companion.side) {
    // Clearing dragged x/y on a side toggle ensures companionBounds snaps to the new side
    // even when typed callers spread `...current.companion`, unless explicit new coords were passed.
    const explicitNewCoords =
      (patch.companion?.x !== undefined && patch.companion.x !== current.companion.x) ||
      (patch.companion?.y !== undefined && patch.companion.y !== current.companion.y)
    if (!explicitNewCoords) {
      delete companionMerged.x
      delete companionMerged.y
    }
  }

  return normalizeSettings({
    ...current,
    ...patch,
    hotkeys: { ...current.hotkeys, ...(patch.hotkeys ?? {}) },
    journey: { ...current.journey, ...(patch.journey ?? {}) },
    hud: { ...current.hud, ...(patch.hud ?? {}) },
    companion: companionMerged,
    inlay: { ...current.inlay, ...(patch.inlay ?? {}) },
    ee2: { ...current.ee2, ...(patch.ee2 ?? {}) },
    updates: { ...current.updates, ...(patch.updates ?? {}) }
  })
}

/** The in-game shortcut alternates between Off and manual inspection.
 * Dwell reading requires an explicit choice in Settings. */
export function cycleHoverInlay(inlay: Settings['inlay']): Settings['inlay'] {
  return { ...inlay, hover: !inlay.hover || !!inlay.autoHover, autoHover: false }
}
