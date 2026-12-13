// Shared application state, settings, library, character, and UI contracts for PoE2Grimoire.
// Keep this file free of Node/Electron runtime imports so main, preload, and renderers can share it.

import type {
  BubblePayload,
  CompanionState,
  Ee2Status,
  GearSlotKey,
  ParsedEquipment,
  Poe2Attribute,
  Poe2BuildVariantRef,
  Poe2GameDataKind,
  Poe2PlannerProfile,
  Poe2Rarity
} from './poe2-types'

/* ------------------------------------------------------------------ */
/* Theme, Navigation & Window Primitives                               */
/* ------------------------------------------------------------------ */

export type Poe2Accent = 'exalted' | 'vaal' | 'spirit' | 'storm' | 'chaos' | 'ritual'

export const POE2_ACCENTS: readonly Poe2Accent[] = [
  'exalted',
  'vaal',
  'spirit',
  'storm',
  'chaos',
  'ritual'
]

export type Tab = 'library' | 'build' | 'guide' | 'browse' | 'home' | 'market' | 'journey' | 'trade' | 'stash' | 'tools'

export type BuildSubTab = 'gear' | 'skills' | 'tree' | 'plan' | 'notes'

export type DockSide = 'right' | 'left'

export type CodexMode = 'overlay' | 'window'

/** Screen presets offered in Settings (physical pixels). */
export type LayoutPresetId =
  | '1080p'
  | 'uw1080'
  | '1440p'
  | 'uw1440'
  | 'uw1600'
  | '4k'
  | 'suw1440'
  | '5k2k'

export type HudAnchor = 'left' | 'top-left' | 'bottom-left' | 'top' | 'right' | 'custom'

/** Key (or mouse side button) that makes the panel usable while Peek mode is on. */
export type PeekKey = 'ctrl' | 'alt' | 'shift' | 'mouse4' | 'mouse5'

/* ------------------------------------------------------------------ */
/* Captured Guides & Library                                           */
/* ------------------------------------------------------------------ */

export interface TocItem {
  id: string
  title: string
}

/** Everything persisted on disk for one captured Maxroll PoE 2 guide or planner. */
export interface GuideDoc {
  nativeCode?: string
  /** 'guide:<slug>' for build guides, 'planner:<id>' for bare planner links. */
  key: string
  url: string
  slug?: string
  title: string
  className?: string
  ascendancy?: string
  heroImage?: string
  updated?: string
  author?: string
  tags: string[]
  patch?: string
  toc: TocItem[]
  plannerId?: string
  /** 0-based index into profile.data.profiles for the guide's default variant. */
  defaultVariant?: number
  profile?: Poe2PlannerProfile
  guideSections?: Array<{ id: string; title: string; text: string }>
  capturedAt: number
  source: 'page' | 'import'
}

export interface LibraryEntry {
  key: string
  title: string
  /** User-chosen display name overriding `title` in the UI. */
  customName?: string
  className?: string
  ascendancy?: string
  heroImage?: string
  updated?: string
  patch?: string
  tags: string[]
  url: string
  hasBuild: boolean
  variants: Poe2BuildVariantRef[]
  /** 0-based active variant index into the planner profile. */
  variant: number
  /** Manual step for the selected variant, also read from older libraries. */
  skillStep?: number
  /** Manual step by original planner profile index. Missing entries follow character level. */
  skillStepsByVariant?: Record<number, number>
  passiveBonus?:number
  /** Saved last allocated passive, keyed by planner variant. */
  passiveMarkers?:Record<number,import('./passive-route').PassiveMarker>
  ascendancyMarkers?:Record<number,import('./passive-route').PassiveMarker>
  /** Acquired targets by profile, slot and item fingerprint. Older keys omit the fingerprint. */
  checkedGear: Record<string, boolean>
  /** Checked gem checklist entries (`${variant}:${gemId}` or `${step}:${group}:${gemId}` -> true). */
  checkedGems: Record<string, boolean>
  /** Completed permanent campaign quest rewards (`${questId}` -> true). */
  checkedQuests?: Record<string, boolean>
  /** Player's personal notes for this build. */
  notes: string
  scrollY?: number
  addedAt: number
  capturedAt: number
}

/* ------------------------------------------------------------------ */
/* Player's Character & Equipped Gear                                  */
/* ------------------------------------------------------------------ */

export interface Character {
  /** Totals transcribed from the character sheet. Missing fields are unknown. */
  playerStats?: import('./my-exile').Vitals
  statsAt?: number
  name: string
  className: string
  ascendancy?: string
  level: number
  league?: string
  spirit: {
    /** Player-entered full capacity, including equipment. */
    manual?: boolean
    total: number
    reserved: number
  }
  resistances: {
    fire: number
    cold: number
    lightning: number
    chaos: number
  }
  attributes: {
    str: number
    dex: number
    int: number
  }
  equipped: Partial<Record<GearSlotKey, ParsedEquipment>>
  /** Build library key currently followed for live Companion & Sidecar verdicts. */
  followingKey?: string
  /** Variant index of the followed build. */
  followingVariant?: number
  updatedAt?: number
}

export const DEFAULT_CHARACTER: Character = {
  name: '',
  className: '',
  level: 1,
  spirit: { total: 100, reserved: 0 },
  resistances: { fire: 0, cold: 0, lightning: 0, chaos: 0 },
  attributes: { str: 0, dex: 0, int: 0 },
  equipped: {}
}

/* ------------------------------------------------------------------ */
/* HUD Pins                                                            */
/* ------------------------------------------------------------------ */

export type Pin =
  | { id: string; kind: 'play' }
  | { id: string; kind: 'route' }
  | { id:string; kind:'market'; league:string; category:import('./economy').EconomyCategory; watch:string[] }
  | { id: string; kind: 'journey' }
  | { id: string; kind: 'skills'; guideKey: string; variant: number; stepIndex?: number }
  | { id: string; kind: 'gear'; guideKey: string; variant: number }
  | { id: string; kind: 'quests'; guideKey: string; variant: number }
  | { id: string; kind: 'text'; title: string; body: string; guideKey?: string }
  | { id: string; kind: 'mynotes'; guideKey: string }

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export interface Hotkeys {
  workspace: string
  /** Show/hide the main Codex overlay panel (default F6). */
  toggleCodex: string
  /** Show/hide the HUD pins window (default F7). */
  toggleHud: string
  /** Open the panel directly into global search (default Shift+F6). */
  openSearch: string
  /** Toggle Peek click-through mode (default Ctrl+F7). */
  togglePeek: string
}

export interface CompanionSettings {
  /** Enable passive key-edge companion drawer for in-game Skills (G) and Passives (P). */
  enabled: boolean
  /** Key that toggles PoE 2's in-game Skills panel (default G). */
  skillsKey: string
  /** Key that toggles PoE 2's in-game Passive Tree panel (default P). */
  passivesKey: string
  /** Dismiss companion automatically when Esc is pressed in PoE 2. */
  autoCloseOnEsc: boolean
  /** Gate G/P detection while chat input is likely open (Enter toggle). */
  chatSafe: boolean
  /** Default side of the PoE 2 window to anchor the companion drawer. */
  side: 'right' | 'left'
  /** Optional custom dragged position (DIPs). */
  x?: number
  y?: number
  /** Scale of the companion drawer (0.8-1.4). */
  scale: number
}

export interface Ee2Settings {
  /** Enable Exiled Exchange 2 config sync & sidecar cooperation. */
  enabled: boolean
  /** Passively watch clipboard sequence numbers while PoE 2 is foreground. */
  watchClipboard: boolean
  /** Show Build Verdict sidecar bubbles for copied gear items. */
  showItemVerdicts: boolean
  /** Show Skill/Support/Uncut Gem advisor bubbles. */
  showGemAdvisor: boolean
  /** Show Waystone danger checker bubbles. */
  showWaystoneDanger: boolean
  /** Auto-hide delay for sidecar bubbles in milliseconds. */
  bubbleDurationMs: number
  /** Optional override path to Exiled Exchange 2's config.json. */
  customConfigPath?: string
}

export interface Settings {
  /** Local gear minimums for each guide, variant and equipment slot. */
  hunt?: import('./hunt').HuntGoal[]
  journey: {enabled:boolean; path:string}
  geForceNow?: boolean
  geForceNowBrowser?: boolean
  inlay: { sides?:import('./inspection').SideMap; streamDelay?:number; smartHover?:boolean; altInspect?:boolean; autoHover?:boolean; dwellMs?:number; hover: boolean; prices: boolean; guide: boolean; adaptive: boolean; delay: number; league: string }
  hotkeys: Hotkeys
  /** Only hold global hotkeys while Path of Exile 2 or PoE2Grimoire is foreground. */
  hotkeysOnlyInGame: boolean
  /** Overlay clicks and scroll leave Path of Exile 2 in front (keeps game audio). */
  keepGameFocus: boolean
  mode: CodexMode
  dock: DockSide
  /** Overlay panel width in DIPs. */
  panelWidth: number
  /** Panel background opacity 0.6-1. */
  panelOpacity: number
  /** UI zoom 0.8-1.4. */
  uiScale: number
  /** Window-mode bounds in DIPs. */
  windowBounds?: { x: number; y: number; width: number; height: number }
  /** Hide the overlay panel when switching away from Path of Exile 2. */
  autoHide: boolean
  hud: {
    enabled: boolean
    opacity: number
    x?: number
    y?: number
    width: number
    scale: number
    anchor: HudAnchor
    locked: boolean
  }
  companion: CompanionSettings
  ee2: Ee2Settings
  /** Monitor target: 'auto' follows Path of Exile 2, else Electron display id. */
  display: string
  layoutPreset: LayoutPresetId | 'auto' | 'custom'
  panelGapTop: number
  panelGapBottom: number
  fadeWhilePlaying: number
  peek: boolean
  peekKey: PeekKey
  peekOpacity: number
  accent: Poe2Accent

  setupDone: boolean
  /** Opt-in direct fetching from Maxroll's planner API (off by default). */
  importer: boolean
  /** Block ad and tracker frames inside the built-in Maxroll WebPane. */
  blockAds: boolean
  startWithWindows: boolean
  colorAid?: boolean
  reduceMotion: boolean
  updates: import('./updater').UpdateSettings
}

export const DEFAULT_SETTINGS: Settings = {
  journey: {enabled:false,path:''},
  geForceNowBrowser: false,
  inlay: { hover: true, autoHover: false, dwellMs: 260, prices: true, guide: true, adaptive: true, delay: 480, league: '' },
  hotkeys: {
    workspace: 'Ctrl+F6',
    toggleCodex: 'F6',
    toggleHud: 'F7',
    openSearch: 'Shift+F6',
    togglePeek: 'Ctrl+F7'
  },
  hotkeysOnlyInGame: true,
  keepGameFocus: true,
  mode: 'overlay',
  dock: 'right',
  panelWidth: 600,
  panelOpacity: 0.94,
  uiScale: 1,
  autoHide: true,
  hud: {
    enabled: true,
    opacity: 0.9,
    width: 340,
    scale: 1,
    anchor: 'left',
    locked: true
  },
  companion: {
    enabled: true,
    skillsKey: 'G',
    passivesKey: 'P',
    autoCloseOnEsc: true,
    chatSafe: true,
    side: 'right',
    scale: 1
  },
  ee2: {
    enabled: true,
    watchClipboard: true,
    showItemVerdicts: true,
    showGemAdvisor: true,
    showWaystoneDanger: true,
    bubbleDurationMs: 12000
  },
  display: 'auto',
  layoutPreset: 'auto',
  panelGapTop: 0,
  panelGapBottom: 0,
  fadeWhilePlaying: 1,
  peek: false,
  peekKey: 'ctrl',
  peekOpacity: 0.55,
  accent: 'exalted',

  setupDone: false,
  importer: false,
  blockAds: true,
  startWithWindows: false,
  reduceMotion: false,
  updates: { autoCheck: true }
}

/* ------------------------------------------------------------------ */
/* Runtime State Pushed to Renderers                                   */
/* ------------------------------------------------------------------ */

export interface DisplayInfo {
  id: string
  label: string
  /** Physical resolution in pixels. */
  width: number
  height: number
  /** Windows display scale factor (e.g. 1.5 = 150%). */
  scale: number
  primary: boolean
  /** Path of Exile 2 is currently on this display. */
  hasGame: boolean
}

export interface GameStatus {
  cloud?:'candidate'|'detected'|'bound'
  running: boolean
  foreground: boolean
  /** PoE 2 window rectangle in DIPs when running. */
  rect?: { x: number; y: number; width: number; height: number }
}

export interface WebState {
  which: 'guide' | 'browse'
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  pageKind: 'guide' | 'planner' | 'other'
  pageKey?: string
  captured: boolean
  toc: TocItem[]
  activeSection?: string
}

export interface AppState {
  fullscreen: boolean
  journey?: import('./journey').JourneySnapshot
  sessionLoot?: import('./session-loot').SessionLootDrop[]
  recentChecks: BubblePayload[]
  settings: Settings
  library: LibraryEntry[]
  activeKey?: string
  tab: Tab
  buildSubTab: BuildSubTab
  game: GameStatus
  codexVisible: boolean
  codexFocused: boolean
  /** Overlay cannot take focus right now so Path of Exile 2 keeps focus/audio. */
  passiveFocus?: boolean
  /** Which surface temporarily owns keyboard input while typing. */
  keyboardHeld?: 'ui' | 'pane' | 'menu'
  /** Active Peek click-through state. */
  peek?: { on: boolean; held: boolean }
  pins: Pin[]
  hudOn: boolean
  gameData: {
    ready: boolean
    kinds: Partial<Record<Poe2GameDataKind, boolean>>
    outdated?: boolean
    updatedAt?: number
    source?: 'page' | 'import' | 'cache'
  }
  hotkeyErrors: string[]
  ee2: Ee2Status
  inlayStatus?: { reader: string; lastRead?:{message:string; elapsed:number; stream:boolean; matched:boolean; at:number}; league: string; leagues: string[]; market: string }
  companion: CompanionState
  bubble?: BubblePayload
  displays: DisplayInfo[]
  appVersion: string
  update?: import('./updater').UpdateState

  character: Character
  /** Resolved followed build + variant driving live Companion & Sidecar verdicts. */
  following?: { key: string; variant: number }
  /** Temporarily widened docked overlay (e.g. interactive Passive Tree view). */
  wide?: boolean
}

/* ------------------------------------------------------------------ */
/* Global Search (Ctrl+K)                                              */
/* ------------------------------------------------------------------ */

export interface LookupResult {
  kind:
    | 'build'
    | 'skill'
    | 'support'
    | 'unique'
    | 'notable'
    | 'keystone'
    | 'rune'
    | 'anoint'
    | 'item'
  id: string
  name: string
  rarity?: Poe2Rarity
  attribute?: Poe2Attribute
  icon?: string
  subtitle?: string
  slot?:import('./poe2-types').GearSlotKey
  description?: string
  guideKey?: string
}
