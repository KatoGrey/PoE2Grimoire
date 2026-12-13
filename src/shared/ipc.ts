// Typed IPC invoke and push channel contracts between Electron main, preload, and renderers.

import type {
  BubblePayload,
  CompanionMode,
  CompanionState,
  Ee2Status,
  GearSlotKey,

  PassiveTreeViewModel,
  Poe2BuildSheet,
  VariantDiff
} from './poe2-types'
import type {
  AppState,
  BuildSubTab,
  Character,
  CodexMode,
  LookupResult,
  Pin,
  Poe2Accent,
  Settings,
  Tab,
  WebState
} from './types'

export type AddResult = { ok: true; key: string; pending?: boolean } | { ok: false; error: string }

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** A toast action button invoking a typed main-process handler. */
export interface ToastAction {
  label: string
  invoke: keyof Invokes
  args?: unknown[]
}

export interface Toast {
  id: string
  text: string
  tone?: 'info' | 'good' | 'bad'
  action?: ToastAction
  actions?: ToastAction[]
  ttlMs?: number
}

/** Main -> renderer one-shot commands. */
export type BuildFocus = {kind:'gear';slot:GearSlotKey}|{kind:'gem';id:string}|{kind:'node';name:string}
export type UiCommand =
  | { type: 'show' }
  | { type: 'hide'; gen: number }
  | { type: 'palette' }
  | { type: 'tab'; tab: Tab }
  | { type: 'buildSubTab'; subTab: BuildSubTab; key?: string; variant?: number; focus?:BuildFocus }
  | { type: 'settings'; tab?: 'inlay' | 'appearance' | 'ee2' | 'companions' | 'data' }
  | {type:'exchange';from:string;quantity:number}
  | { type:'craft'; id:string }
  | { type:'inspectTrade'; id:string }

/** Renderer -> main request/response IPC handlers. */
export interface Invokes {
  'ui:fullscreen': (on:boolean)=>void
  'economy:exchange': (request:import('./economy').ExchangeRequest)=>import('./economy').ExchangeResponse
  'economy:explore': (request:import('./economy').EconomyRequest)=>import('./economy').EconomyResponse
  'trade:open': (url:string)=>void
  'checks:clear': ()=>void
  'checks:paste': (text:string,league:string)=>{ok:true;id:string}|{ok:false;error:string}
  'checks:exchange':(id:string)=>void
  'inlay:practice': (scene: 'gloves' | 'weapon' | 'partial') => import('./poe2-types').InlayHint
  'inlay:sample': (mode: 'viewport'|'1080'|'1440')=>{result:'ready'|'partial'|'failed'|'unavailable'; elapsed:number}
  'checks:craft': (id:string)=>void
  'checks:open': (id:string)=>void
  'checks:hold': (id:string,held:boolean)=>void
  'planner:local':()=>string[]
  'planner:preview': (source:{key:string;variant?:number;pageUrl?:string}|{code:string}|{file:true}|{filename:string})=>import('./native-planner').PlannerPreview|null
  'cloud:bind': (enabled:boolean)=>boolean
  'planner:import': (code:string)=>{key:string;warnings:string[];mappedPassives:number}
  'planner:cloud': (code:string)=>string|null
  'library:marker': (key:string,variant:number,id:number|null,ascendancy?:boolean,visit?:number)=>void
  'planner:save': (code:string)=>string
  'planner:copy': (code:string)=>void
  'planner:folder': ()=>void
  'library:points': (key:string,bonus:number)=>void
  'journey:pick': ()=>string|null
  'journey:reset': ()=>void
  'journey:logDrop': (name: string, count?: number, unitPriceEx?: number) => import('./session-loot').SessionLootDrop[]
  'journey:removeDrop': (id: string) => import('./session-loot').SessionLootDrop[]
  'journey:clearDrops': () => import('./session-loot').SessionLootDrop[]
  'pob2:import': (codeOrXml: string, name?: string) => { key: string; title: string; warnings: string[]; stats: { passives: number; skills: number; items: number } }
  'pob2:listLocal': () => Array<{ name: string; path: string; modifiedAt: number }>
  'pob2:importFile': (filePath?: string) => { key: string; title: string; warnings: string[]; stats: { passives: number; skills: number; items: number } } | null
  'share:exportBuild': (key: string) => AddResult
  'share:importBuild': () => AddResult
  'state:get': () => AppState
  'ui:tab': (tab: Tab) => void
  'ui:buildSubTab': (subTab: BuildSubTab) => void
  /** true: the player is typing in the panel (takes keyboard); false: done typing. */
  'ui:keyboard': (want: boolean) => void
  'ui:pause': () => void
  'ui:toggle': () => void
  /** Renderer finished exit transition: hide window and return focus to Path of Exile 2. */
  'ui:hidden': (gen?: number) => void
  'ui:mode': (mode: CodexMode) => void
  /** Window-mode or resize-handle bounds changes in DIPs. */
  'ui:bounds': (b: Partial<Rect>) => void
  'ui:minimize': () => void
  /** Interactive Passive Tree view: widen docked overlay temporarily (true) or restore (false). */
  'ui:wide': (on: boolean) => void
  'ui:getBounds': () => Rect
  'ui:hover': (hovered: boolean) => void

  'hunt:set': (patch: import('./hunt').HuntPatch) => void
  'settings:patch': (patch: Partial<Settings>) => Settings
  'layout:apply': (preset: Settings['layoutPreset']) => Settings

  'library:addUrl': (url: string) => AddResult
  'library:addCurrent': (which: 'guide' | 'browse') => AddResult
  'library:open': (key: string, opts?: { tab?: Tab; subTab?: BuildSubTab }) => void
  'library:openSection': (key: string, match: string) => void
  'library:remove': (key: string) => void
  'library:undoRemove': () => void
  'library:rename': (key: string, name: string) => void
  'library:reorder': (keys: string[]) => void
  'library:variant': (key: string, variantIndex: number) => void
  'library:skillStep': (key: string, stepIndex: number|null,variant?:number) => void
  'library:follow': (key: string, variantIndex: number) => void
  'library:toggleGear': (key: string, variantIndex: number, slot: GearSlotKey, checked: boolean, target?: string) => void
  'library:toggleQuest': (key: string, questId: string, checked: boolean) => void
  'library:notes': (key: string, text: string) => void
  'library:refresh': (key: string) => AddResult
  'library:export': (records?: import('./portable-data').PortableRecords) => AddResult
  'library:import': () => import('./portable-data').PreviewResult
  'library:restore': (token: string, choices: import('./portable-data').RestoreChoices) => import('./portable-data').RestoreResult
  'library:cancelRestore': (token: string) => void

  /** Toggle checked state for a build gem from SkillsView or the live Skills Companion. */
  toggleGemChecked: (key: string, gemKey: string, checked: boolean) => void
  /** Equip a copied item directly from the Ctrl+D Sidecar Bubble or Plan view into My Gear. */
  equipCopiedItem: (slot: GearSlotKey, checkId: string) => Character
  /** Re-read Exiled Exchange 2 config.json and recompute hotkey conflicts. */
  syncEe2Config: () => Ee2Status
  /** Dismiss the active Ctrl+D / Ctrl+C sidecar bubble. */
  dismissBubble: () => void
  /** Open the main overlay panel on a specific Build sub-tab (e.g. Gear, Skills, Tree, Plan). */
  openBuildSection: (key: string, subTab: BuildSubTab, variant?: number,focus?:BuildFocus) => void

  'build:get': (key: string, variantIndex?: number) => Poe2BuildSheet | null
  'build:tree': (key: string, variantIndex?: number, stepIndex?: number,mode?:'main'|'atlas') => PassiveTreeViewModel | null
  'build:diff': (key: string, fromVariant: number, toVariant: number) => VariantDiff | null

  'character:patch': (patch: Partial<Character>) => Character
  'character:unequip': (slot: GearSlotKey) => Character

  'companion:toggle': (mode?: CompanionMode) => void
  'companion:close': () => void
  'companion:setStep': (stepIndex: number) => void
  'companion:setMode': (mode: CompanionMode) => void
  'companion:size': (width: number, height: number) => void
  'inlay:toggle': (feature: 'hover' | 'prices') => void

  'bubble:size': (width: number, height: number) => void

  'pins:set': (pins: Pin[]) => void
  'pins:add': (pin: Pin) => void
  'hud:lock': (locked: boolean) => void
  'hud:toggle': () => void
  /** Report HUD content height in CSS px; returns available vertical room on screen in CSS px. */
  'hud:height': (h: number) => number

  'web:slot': (which: 'guide' | 'browse', rect: Rect | null) => void
  'web:navigate': (which: 'guide' | 'browse', url: string) => void
  'web:nav': (which: 'guide' | 'browse', action: 'back' | 'forward' | 'reload' | 'stop') => void
  'web:section': (which: 'guide' | 'browse', id: string) => void
  'web:state': (which: 'guide' | 'browse') => WebState

  lookup: (q: string) => LookupResult[]
  'reference:get': () => import('./reference-types').ReferenceCatalog
  'gamedata:refresh': () => AddResult
  'app:copy': (text: string) => void
  'app:openExternal': (url: string) => void
  'updater:check': () => import('./updater').UpdateState
  'updater:download': () => import('./updater').UpdateState
  'updater:cancel': () => void
  'updater:install': () => { ok: true } | { ok: false; error: string }
  'updater:dismiss': (version: string) => void

  'app:quit': () => void
}

export type InvokeName = keyof Invokes

export interface HudUpdatePayload {
  pins: Pin[]
  hudOn: boolean
  hud: Settings['hud']
  accent: Poe2Accent
  activeKey?: string
  builds?: import('./hud-pins').HudBuildSheet[]
  sheet?: Poe2BuildSheet | null
  sessionLoot?: import('./session-loot').SessionLootDrop[]
}

/** Push channels main -> renderers. */
export interface Pushes {
  state: AppState
  web: WebState
  toast: Toast
  command: UiCommand
  /** Available HUD vertical room in CSS px. */
  hudRoom: number
  'hud:update': HudUpdatePayload
  'companion:update': CompanionState
  'companion:inspect': import('./link-focus').LinkFocus
  'companion:room': number
  'bubble:update': BubblePayload | null
}

export type RendererPage = 'codex' | 'hud' | 'companion' | 'bubble'

export interface Poe2Bridge {
  invoke<K extends InvokeName>(
    name: K,
    ...args: Parameters<Invokes[K]>
  ): Promise<ReturnType<Invokes[K]>>
  on<K extends keyof Pushes>(channel: K, cb: (payload: Pushes[K]) => void): () => void
  /** Which renderer bundle owns this window. */
  readonly page: RendererPage
}
