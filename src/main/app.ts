import { execFile } from 'node:child_process'
import { diagnostic } from '../shared/inspection'
import { parseLines } from './live/snapshot'
import { checkSelection, craftSelection } from '../shared/workspace-navigation'
import { readVitals } from '../shared/my-exile'
import {
  app,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  screen,
  session,
  shell,
  type Rectangle
} from 'electron'
import { existsSync, watch, type FSWatcher } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { Inlays } from './live/inlays'
import { buildPassiveRouteProgress } from './live/ocr-intelligence'
import { Market, type Category } from './live/market'
import { ExchangeHistory, listedPrice } from './live/exchange-history'
import { copiedStack, priceName, priceTarget } from '@shared/price'
import { plannerLink } from '@shared/progression'
import {passiveRoute, sanitizeMarkers, type PassiveMarker} from '@shared/passive-route'
import {upcomingRefunds} from '@shared/route-card'
import {focusCandidate} from '@shared/link-focus'
import {listPlans,readPlan} from './build/planner-shelf'
import {importNativePlan} from './build/native-import'
import {
  getDefaultPob2BuildDirs,
  isAllowedPob2FilePath,
  listLocalPob2Builds,
  MAX_POB2_XML_BYTES,
  parsePob2Xml
} from './build/pob2-import'
import {
  clearSessionLoot, sanitizeSessionLoot, scopedSessionLoot, tagLegacyLoot, type SessionLootDrop,
  SESSION_LOOT_LIMIT, SESSION_LOOT_STORE_LIMIT
} from '@shared/session-loot'
import {
  createFriendShareBundle,
  MAX_SHARE_BUNDLE_BYTES,
  parseFriendShareBundle,
  serializeFriendShareBundle,
  shareBundleSlug
} from '@shared/share-bundle'
import { makeNativePlan, parseNativePlan,saveNativePlan } from './build/native-planner'
import { readFile, stat, writeFile } from 'node:fs/promises'
import type { ParsedClipboardEntry,PriceInfo } from '@shared/poe2-types'
import { JourneyTracker } from './live/journey'
import { manualCopies } from './ee2/manual-copies'
import { checkHistory, officialTrade } from '@shared/workspace'
import type {
  AddResult,
  HudUpdatePayload,
  Invokes,
  InvokeName,
  Pushes,
  Toast,
  UiCommand
} from '@shared/ipc'
import { LAYOUT_PRESETS, fitLayout } from '@shared/layout'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import {validManualStep} from '@shared/skill-selection'
import {pinnedBuildSheets,upsertPin} from '@shared/hud-pins'
import { practiceHint } from './live/field-samples'
import { huntPriorities } from '@shared/hunt'
import {canEquip} from '@shared/gear-comparison'
import {leftPlaySession,shouldShowHud} from '@shared/overlay-control'
import { PEEK_VK, peekWindowState } from '@shared/peek'
import type {
  BubblePayload,
  CompanionMode,
  CompanionState,
  Ee2Status,
  GearSlotKey,
  ItemCheckSource,
  ParsedEquipment,
  ParsedSkillGem,
  ParsedSupportGem,
  ParsedUncutGem,
  PassiveTreeViewModel,
  Poe2BuildSheet,
  Poe2GameDataKind,
  VariantDiff
} from '@shared/poe2-types'
import {
  DEFAULT_CHARACTER,
  DEFAULT_SETTINGS,
  type AppState,
  type BuildSubTab,
  type Character,
  type CodexMode,
  type DisplayInfo,
  type GameStatus,
  type GuideDoc,
  type LibraryEntry,
  type LookupResult,
  type Pin,
  type Settings,
  type Tab,
  type WebState
} from '@shared/types'
import { diffVariants } from './build/diff'
import { buildPassiveTreeView } from './build/passive-tree'
import { buildPoe2Sheet, detectDuplicateSupports, selectSkillStepForLevel } from './build/sheet'
import { ClipboardWatcher, type ClipboardEntryEvent } from './ee2/clipboard-watch'
import { defaultEe2ConfigPath, readEe2Config } from './ee2/config-reader'
import { GameWatcher, type WatchStatus } from './game-watch'
import { GAME_DATA_KINDS, GameDataStore } from './gamedata/store'
import { buildReferenceCatalog } from './gamedata/reference-data'
import type { ReferenceCatalog } from '@shared/reference-types'
import { HotkeyManager, findAllEe2Conflicts, assertShortcutEdit } from './hotkeys'
import { Library, sanitizeImportedDoc, visibleVariants, type RemovedLibraryItem } from './library'
import { portableCharacter, portableSettings, restorePins } from './backup'
import { copyRecords, type PortableRecords, type PreviewResult, type RestoreChoices, type RestorePreview, type RestoreResult } from '@shared/portable-data'
import { PanelCompanionWatcher,resolveSingleVk } from './live/panel-companion'
import { attachPlannerToGuide } from './maxroll/capture'
import { Importer } from './maxroll/importer'
import { dataPath, ensureDir, isShots, isTest } from './paths'
import { adviseForGem } from './poe2/gem-advisor'
import { evaluateItemVerdict } from './poe2/item-verdict'
import { parseManualCheck } from './poe2/manual-check'
import { checkWaystoneDanger } from './poe2/waystone-check'
import { cycleHoverInlay, normalizeSettings, patchHunt, patchSettings } from './settings'
import { JsonStore } from './store'
import { createTray, type TrayHandle } from './tray'
import { AppUpdater } from './updater'
import { DEFAULT_UPDATE_REPO, parseSemver, type UpdateState } from '@shared/updater'
import { installBlocker } from './web/blocker'
import { WebPane } from './web/pane'
import { createWin32, type Win32 } from './win32'
import { deliveries, HotCache, IdleWindow } from './live/resources'
import { BubbleWindow } from './windows/bubble'
import { CodexWindow, gameDisplay, isOwnRendererUrl, targetDisplay } from './windows/codex'
import { CompanionWindow } from './windows/companion'
import { HudWindow } from './windows/hud'

type Which = 'guide' | 'browse'
type KeyboardOwner = 'ui' | 'pane' | 'menu'

const MAXROLL_POE2_HOME = 'https://maxroll.gg/poe2/build-guides'
declare const __UPDATE_REPO__: string | undefined
const UPDATE_REPO = typeof __UPDATE_REPO__ === 'string' && __UPDATE_REPO__ ? __UPDATE_REPO__ : DEFAULT_UPDATE_REPO
const PEEK_POLL_MS = 40
const BASE_CAMPAIGN_SPIRIT = 100
const MAX_PINS = 12

const snapRes = (v: number): number => {
  const r = Math.round(v / 8) * 8
  return Math.abs(r - v) <= 1 ? r : Math.round(v)
}

function normalizeCharacter(raw: unknown): Character {
  const c = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Partial<Character>
  const spirit = c.spirit && typeof c.spirit === 'object' ? c.spirit : DEFAULT_CHARACTER.spirit
  const res = c.resistances && typeof c.resistances === 'object' ? c.resistances : DEFAULT_CHARACTER.resistances
  const attr = c.attributes && typeof c.attributes === 'object' ? c.attributes : DEFAULT_CHARACTER.attributes
  const equipped = c.equipped && typeof c.equipped === 'object' && !Array.isArray(c.equipped) ? c.equipped : {}

  const out: Character = {
    name: typeof c.name === 'string' ? c.name.slice(0, 40) : '',
    className: typeof c.className === 'string' ? c.className.slice(0, 40) : '',
    level: typeof c.level === 'number' && Number.isFinite(c.level) ? Math.max(1, Math.min(100, Math.round(c.level))) : 1,
    spirit: {
      ...(spirit.manual === true && Number.isFinite(spirit.total) && spirit.total >= 0 ? { manual: true } : {}),
      total: typeof spirit.total === 'number' && Number.isFinite(spirit.total) ? Math.max(0, Math.round(spirit.total)) : BASE_CAMPAIGN_SPIRIT,
      reserved: typeof spirit.reserved === 'number' && Number.isFinite(spirit.reserved) ? Math.max(0, Math.round(spirit.reserved)) : 0
    },
    resistances: {
      fire: typeof res.fire === 'number' && Number.isFinite(res.fire) ? Math.round(res.fire) : 0,
      cold: typeof res.cold === 'number' && Number.isFinite(res.cold) ? Math.round(res.cold) : 0,
      lightning: typeof res.lightning === 'number' && Number.isFinite(res.lightning) ? Math.round(res.lightning) : 0,
      chaos: typeof res.chaos === 'number' && Number.isFinite(res.chaos) ? Math.round(res.chaos) : 0
    },
    attributes: {
      str: typeof attr.str === 'number' && Number.isFinite(attr.str) ? Math.max(0, Math.round(attr.str)) : 0,
      dex: typeof attr.dex === 'number' && Number.isFinite(attr.dex) ? Math.max(0, Math.round(attr.dex)) : 0,
      int: typeof attr.int === 'number' && Number.isFinite(attr.int) ? Math.max(0, Math.round(attr.int)) : 0
    },
    equipped: { ...equipped }
  }
  if (typeof c.ascendancy === 'string' && c.ascendancy.trim()) out.ascendancy = c.ascendancy.trim()
  if (typeof c.league === 'string' && c.league.trim()) out.league = c.league.trim()
  if (typeof c.followingKey === 'string' && c.followingKey.trim()) out.followingKey = c.followingKey.trim()
  if (typeof c.followingVariant === 'number' && Number.isFinite(c.followingVariant)) {
    out.followingVariant = Math.max(0, Math.trunc(c.followingVariant))
  }
  if (typeof c.updatedAt === 'number' && Number.isFinite(c.updatedAt)) out.updatedAt = c.updatedAt
  const stats = readVitals(c.playerStats)
  if (Object.keys(stats).length) {
    out.playerStats = stats
    if (typeof c.statsAt === 'number' && Number.isFinite(c.statsAt) && c.statsAt > 0) out.statsAt = c.statsAt
  }
  return out
}

/** Recompute Character resistance, attribute, and Spirit totals from equipped items. */
export function recomputeCharacterFromEquipped(char: Character): Character {
  let fire = 0
  let cold = 0
  let lightning = 0
  let chaos = 0
  let str = 0
  let dex = 0
  let int = 0
  let gearSpirit = 0

  for (const [slot, item] of Object.entries(char.equipped)) {
    if (!item) continue
    // Weapon Set II is inactive while Weapon Set I is active; avoid double-counting both weapon sets.
    if (slot === 'Weapon2' || slot === 'Offhand2') continue
    if (item.resistances) {
      fire += item.resistances.fire ?? 0
      cold += item.resistances.cold ?? 0
      lightning += item.resistances.lightning ?? 0
      chaos += item.resistances.chaos ?? 0
    }
    if (item.attributes) {
      str += item.attributes.str ?? 0
      dex += item.attributes.dex ?? 0
      int += item.attributes.int ?? 0
    }
    if (typeof item.spirit === 'number' && Number.isFinite(item.spirit)) {
      gearSpirit += item.spirit
    }
  }

  return {
    ...char,
    spirit: char.spirit.manual ? char.spirit : {
      total: BASE_CAMPAIGN_SPIRIT + gearSpirit,
      reserved: char.spirit.reserved
    },
    resistances: { fire, cold, lightning, chaos },
    attributes: { str, dex, int },
    updatedAt: Date.now()
  }
}

export interface PassiveCompanionProgress {
  offset: number
  passiveNextSteps: NonNullable<CompanionState['passiveNextSteps']>
  nextNotable?: CompanionState['nextNotable']
  nextKeystone?: CompanionState['nextKeystone']
}

/**
 * Compute the next up-to-`windowSize` playable passive steps plus next Notable/Keystone for
 * the Live Passive Companion. Clamps `offset` at `orderedPlayable.length` so completed trees
 * return empty steps instead of wrapping back to Step 1.
 */
export function computePassiveCompanionSteps(
  tree: PassiveTreeViewModel,
  characterLevel: number,
  windowSize = 10,
  marker?:PassiveMarker,
  progress=passiveRoute(tree,Number.isFinite(characterLevel)?Math.trunc(characterLevel):1,0,marker)
): PassiveCompanionProgress {
  const orderedPlayable=progress.points.map(node=>({node,order:node.order}))
  const offset=orderedPlayable.length-progress.upcoming.length
  const slice = orderedPlayable.slice(offset, offset + Math.max(0, windowSize))
  const passiveNextSteps = slice.map(({ node, order }) => ({
    id: node.id,
    visit: node.visit,
    name: node.name,
    kind: node.kind,
    stats: node.stats,
    ...(node.icon ? {icon:node.icon}:{}),
    order,
    ...(node.attributeChoice ? { attributeChoice: node.attributeChoice } : {}),
    ...(node.weaponSet ? { weaponSet: node.weaponSet } : {})
  }))

  let nextNotable: CompanionState['nextNotable']
  let nextKeystone: CompanionState['nextKeystone']
  for (let i = offset; i < orderedPlayable.length; i++) {
    const { node } = orderedPlayable[i]
    if (!nextNotable && node.kind === 'notable') {
      nextNotable = {
        id: node.id,
        name: node.name,
        stepsAway: i - offset + 1,
        stats: node.stats
      }
    }
    if (!nextKeystone && node.kind === 'keystone') {
      nextKeystone = {
        id: node.id,
        name: node.name,
        stepsAway: i - offset + 1,
        stats: node.stats
      }
    }
    if (nextNotable && nextKeystone) break
  }

  return {
    offset,
    passiveNextSteps,
    ...(nextNotable ? { nextNotable } : {}),
    ...(nextKeystone ? { nextKeystone } : {})
  }
}

export function normalizeMaxrollUrlInput(raw: string): string {
  const trimmed = raw.trim()
  if (/^(?:www\.)?maxroll\.gg\//i.test(trimmed)) {
    return `https://${trimmed}`
  }
  return trimmed
}

/**
 * Reconcile `character.followingKey` / `followingVariant` against the current library entries.
 * Keeps valid build-bearing follows intact, re-follows the active or first build-bearing entry
 * if the current follow is missing/stale, or clears following state when no build-bearing entries remain.
 */
export function reconcileFollowing(
  char: Character,
  entries: readonly LibraryEntry[],
  activeKey?: string
): { changed: boolean; followingKey?: string; followingVariant?: number } {
  if (char.followingKey) {
    const existing = entries.find((e) => e.key === char.followingKey)
    if (existing && existing.hasBuild) {
      return {
        changed: false,
        followingKey: char.followingKey,
        followingVariant: char.followingVariant
      }
    }
  }

  const activeEntry = activeKey ? entries.find((e) => e.key === activeKey) : undefined
  const fallback =
    activeEntry && activeEntry.hasBuild ? activeEntry : entries.find((e) => e.hasBuild)
  if (fallback) {
    return {
      changed: true,
      followingKey: fallback.key,
      followingVariant: fallback.variant
    }
  }

  return {
    changed: char.followingKey !== undefined || char.followingVariant !== undefined
  }
}

function defaultCompanionState(): CompanionState {
  return {
    visible: false,
    mode: 'skills',
    stepIndex: 0,
    totalSteps: 0,
    checkedGems: {},
    duplicateSupports: {}
  }
}

interface UiPersistedState {
  tab: Tab
  buildSubTab: BuildSubTab
  activeKey?: string
  hudOn: boolean
}

/** Main-process orchestrator for PoE2Grimoire; `index.ts` only handles lifecycle & single-instance lock. */
// Keep the complete journal in the dock and only send it to the copied-item
// window when its comparable offers need it. Hover never consumes that list.
function panelState(snapshot: AppState): AppState {
  return { ...snapshot, bubble: undefined, recentChecks: [], displays: [] }
}

function itemState(snapshot: AppState, panel: AppState): AppState {
  return { ...panel, bubble: snapshot.bubble,
    recentChecks: snapshot.bubble?.source !== 'hover' ? snapshot.recentChecks : [] }
}

export class PoE2GrimoireApp {
  private settingsStore = new JsonStore<Settings>(dataPath('settings.json'), DEFAULT_SETTINGS)
  private pinsStore = new JsonStore<Pin[]>(dataPath('pins.json'), [])
  private uiStore = new JsonStore<UiPersistedState>(dataPath('ui.json'), {
    tab: 'home',
    buildSubTab: 'gear',
    hudOn: true
  })
  private characterStore = new JsonStore<Character>(dataPath('character.json'), DEFAULT_CHARACTER)
  private sessionLootStore = new JsonStore<SessionLootDrop[]>(dataPath('session-loot.json'), [])

  readonly library = new Library()
  readonly gamedata = new GameDataStore(ensureDir('gamedata'))

  private codex!: CodexWindow
  private readonly hudWindow = new IdleWindow(() => this.createHud())
  private readonly drawerWindow = new IdleWindow(() => this.createCompanion())
  private readonly itemWindow = new IdleWindow(() => this.createBubble())
  private get hud() { return this.hudWindow.current }
  private get companion() { return this.drawerWindow.current }
  private get bubble() { return this.itemWindow.current }
  private dockWasOpen = false
  private inlays?: Inlays
  private readonly offlineMarket = new Market()
  private readonly exchange = new ExchangeHistory()
  private get plannerDirectory(){
    return isTest()||isShots() ? dataPath('BuildPlanner'):join(app.getPath('documents'),'My Games','Path of Exile 2','BuildPlanner')
  }
  private pob2Directories(): string[] {
    if (isTest() || isShots()) return [dataPath('PoB2Builds')]
    return getDefaultPob2BuildDirs({ documentsDir: app.getPath('documents') })
  }
  private readonly journey = new JourneyTracker(()=>this.pushState())
  private updater?: AppUpdater
  private lastNotifiedUpdateVersion?: string
  private lastUpdateStatus?: UpdateState['status']
  private lastUpdateError?: string
  private refreshGameDataPromise: Promise<AddResult> | null = null
  private recentChecks: BubblePayload[] = []
  private priceKeys:string[] = []

  private readonly panes = new Map<Which, WebPane>()
  private readonly sleepingPages = new Map<Which, import('./web/pane').SleepingPage>()
  private readonly plannerCache = new HotCache<unknown>(16)
  private readonly sheetCache = new HotCache<Poe2BuildSheet>(12)
  private readonly treeCache = new HotCache<PassiveTreeViewModel>(4)
  private referenceCache: { version: number; catalog: ReferenceCatalog } | null = null

  private win32: Win32 | null = null
  private watcher: GameWatcher | null = null
  private hotkeys: HotkeyManager | null = null
  private clipboardWatcher: ClipboardWatcher | null = null
  private panelWatcher: PanelCompanionWatcher | null = null
  private ee2FsWatcher: FSWatcher | null = null
  private ee2WatchTimer: NodeJS.Timeout | null = null
  private tray: TrayHandle | null = null

  private game: WatchStatus = { running: false, foreground: false, ownForeground: false, ee2Foreground: false }
  private codexFocused = false
  private hotkeyErrors: string[] = []
  private ee2Status: Ee2Status = { detected: false, config: null, conflicts: [] }
  private gameDataUpdatedAt?: number
  private gameDataSource?: 'page' | 'import' | 'cache'

  private companionVisible = false
  private companionMode: CompanionMode = 'skills'

  private activeBubble: BubblePayload | null = null
  private equippedCheckId?:string
  private lastBubbleGem: { entry: ParsedSkillGem | ParsedSupportGem | ParsedUncutGem; source: BubblePayload['source'] } | null = null
  private bubbleTimer: NodeJS.Timeout | null = null

  private pendingAdds = new Set<string>()
  private pendingLoad: { key: string; at: number; timer: NodeJS.Timeout } | null = null
  private lastRemoved: {
    removed: RemovedLibraryItem
    pins: Pin[]
    wasActive: boolean
    follow?: { key: string; variant?: number }
  } | null = null
  private guideSyncedKey: string | undefined

  private hideTimer: NodeJS.Timeout | null = null
  private hiding = false
  private hideGen = 0
  private pendingFocusReturn = false

  private stateQueued = false
  private afterState: Array<() => void> = []
  private sessionLocked = false
  private hovered = false


  private keyboardOwner: KeyboardOwner | null = null
  private fadeTimer: NodeJS.Timeout | null = null
  private peekTimer: NodeJS.Timeout | null = null
  private peekKeyHeld = false
  private peekActive = false
  private peekShown = { on: false, held: false }
  private overlaysPaused = false

  get settings(): Settings {
    return this.settingsStore.value
  }

  private get keyboardHeld(): boolean {
    return this.keyboardOwner !== null
  }

  private createHud(): HudWindow {
    const hud = new HudWindow(this.settings, (b, byPlayer) => {
      if (byPlayer) {
        this.settingsStore.update((s) => ({
          ...s,
          hud: { ...s.hud, x: b.x, y: b.y, anchor: 'custom' }
        }))
        this.pushState()
      }
    })
    hud.win.webContents.on('did-finish-load', () => {
      if (this.hud === hud) this.pushState()
    })
    hud.place(this.settings, this.game.gameRect)
    return hud
  }

  private createCompanion(): CompanionWindow {
    const companion = new CompanionWindow(this.settings, (pos) => {
      this.settingsStore.update((s) => ({
        ...s,
        companion: { ...s.companion, x: pos.x, y: pos.y }
      }))
      this.pushState()
    })
    companion.win.webContents.on('did-finish-load', () => {
      if (this.companion === companion) this.pushState()
    })
    if (isShots()) companion.configure(this.settings, this.game.gameRect)
    return companion
  }

  private createBubble(): BubbleWindow {
    const bubble = new BubbleWindow()
    bubble.setSides(this.settings.inlay.sides)
    bubble.win.webContents.on('did-finish-load', () => {
      if (this.bubble !== bubble) return
      bubble.send('p:bubble:update', this.activeBubble)
      this.pushState()
    })
    return bubble
  }

  async start(): Promise<void> {
    this.settingsStore.set(normalizeSettings(this.settingsStore.value))
    this.characterStore.set(normalizeCharacter(this.characterStore.value))

    if (!this.uiStore.value.buildSubTab) {
      this.uiStore.update((u) => ({ ...u, buildSubTab: 'gear' }))
    }

    // Load cached PoE 2 game data before rendering builds.
    this.gamedata.load()
    this.library.migrateGearChecks((key, variant) => this.sheet(key, variant))
    const loadedStatus = this.gamedata.status()
    if (Object.values(loadedStatus).some(Boolean)) {
      this.gameDataSource = 'cache'
      this.gameDataUpdatedAt = Math.max(Date.now(), (this.gameDataUpdatedAt ?? 0) + 1)
    }

    this.registerIpc()

    this.codex = new CodexWindow(this.settings, {
      onCloseRequested: () => (this.codex.currentMode === 'overlay' ? this.hideCodex(true) : this.finishHide()),
      onFocusChange: (f) => {
        this.codexFocused = f
        if (!f && this.keyboardHeld) this.releaseKeyboard(false)
        this.updateHotkeys()
        this.updateHud()
        this.updateFade()
        this.pushState()
      },
      onMovedOrResized: (b) => {
        if (this.codex.currentMode === 'window') {
          this.settingsStore.update((s) => ({ ...s, windowBounds: b }))
        }
      },
      onClosed: () => undefined
    })
    this.codex.win.webContents.on('did-finish-load', () => {
      this.codex.win.webContents.setZoomFactor(this.settings.uiScale)
      this.pushState()
    })
    this.applyPassive()

    this.codex.applyMode(this.settings)
    if (isShots()) {
      this.hudWindow.open()
      this.drawerWindow.open()
      this.itemWindow.open()
    }

    // Initial Exiled Exchange 2 config sync (league, hotkeys, map rules).
    this.syncEe2Config()
    this.sessionLootStore.set(tagLegacyLoot(
      sanitizeSessionLoot(this.sessionLootStore.value), this.itemLeague(), this.characterStore.value.name
    ))

    this.updater = new AppUpdater({
      currentVersion: app.getVersion(),
      repo: UPDATE_REPO,
      updatesDir: dataPath('updates'),
      isPackaged: app.isPackaged,
      appExePath: app.getPath('exe'),
      onQuit: () => app.quit(),
      onStateChange: (updateState) => this.onUpdateStateChange(updateState)
    })

    if (!isTest() && !isShots()) {
      this.startWatchers()
      if (this.settings.journey.enabled&&!this.settings.geForceNow) this.journey.start(this.settings.journey.path)
      this.watchEe2ConfigFile()
      this.tray = createTray({
        toggle: () => this.toggleCodex(),
        setMode: (m) => this.setMode(m),
        pause: (on) => this.setOverlaysPaused(on),
        disablePeek: () => this.setPeek(false),
        toggleCompanion: () => {
          this.setOverlaysPaused(false)
          this.toggleCompanion('skills')
        },
        settings: (tab) => {
          this.setOverlaysPaused(false)
          this.showCodex(true)
          this.command(tab ? { type: 'settings', tab } : { type: 'settings' })
        },
        checkUpdates: () => {
          this.setOverlaysPaused(false)
          this.showCodex(true)
          this.command({ type: 'settings', tab: 'data' })
          void this.updater?.checkForUpdates({ manual: true })
        },
        installUpdate: () => {
          void this.runUpdateInstall()
        },
        quit: () => app.quit()
      })
      this.syncTray()
      this.updater.startAutoCheck(this.settings.updates.autoCheck)
      if (this.gamedata.needsRefresh()) {
        void this.refreshGameData({ silent: true })
      }
      screen.on('display-metrics-changed', () => this.redock())
      screen.on('display-added', () => this.redock())
      screen.on('display-removed', () => this.redock())
    }

    this.applyLoginItem()

    if (!this.settings.setupDone && this.settings.layoutPreset === 'auto' && !isShots()) {
      this.applyLayout('auto')
    }

    if (!isShots() && !isTest() && this.library.list().length === 0) {
      this.showCodex(true)
    }
  }

  /* ---------------------------------------------------------------- */
  /* Win32 Watchers, Hotkeys, Clipboard & Panel Companion              */
  /* ---------------------------------------------------------------- */

  private startWatchers(): void {
    this.hotkeys = new HotkeyManager(globalShortcut, {
      workspace: () => {
        if (this.overlaysPaused) return
        if(this.codex.fullscreen && this.codex.isVisible() && !this.hiding) this.hideCodex(true)
        else { this.setTab('home'); this.setFullscreen(true) }
      },
      toggleCodex: () => this.toggleCodex(),
      toggleHud: () => { if (!this.overlaysPaused) this.toggleHud() },
      openSearch: () => {
        if (this.overlaysPaused) return
        this.showCodex(true)
        this.takeKeyboard('ui')
        this.command({ type: 'palette' })
      },
      togglePeek: () => { if (!this.overlaysPaused) this.setPeek(!this.settings.peek) }
    })

    try {
      this.win32 = createWin32()
    } catch (err) {
      console.warn('[app] win32 unavailable:', err)
      this.updateHotkeys()
      return
    }

    this.watcher = new GameWatcher(this.win32, {
      ownPid: process.pid,
      geForceNow: this.settings.geForceNow,
      geForceNowBrowser: this.settings.geForceNowBrowser
    })
    this.watcher.on('change', (st: WatchStatus) => this.onGameChange(st))
    this.watcher.start()

    this.panelWatcher = new PanelCompanionWatcher(
      {
        keyDown: (vk) => this.win32?.keyDown(vk) ?? false,
        isGameForeground: () => this.watcher?.isGameForeground()??false,
        shouldKeepOpen: () => this.game.foreground || this.game.ee2Foreground
      },
      {
        enabled: this.settings.companion.enabled,
        skillsKey: this.settings.companion.skillsKey,
        passivesKey: this.settings.companion.passivesKey,
        autoCloseOnEsc: this.settings.companion.autoCloseOnEsc,
        chatSafe: this.settings.companion.chatSafe
      }
    )
    this.panelWatcher.on('toggle', (mode) => this.toggleCompanion(mode, true))
    this.panelWatcher.on('close', () => this.closeCompanion())
    this.panelWatcher.start()

    this.inlays = new Inlays(this.readerFile(),this.gamedata,{
      game: () => this.gameArea(),
      hwnd:()=>this.watcher?.streamHandle()??0n,
      cloud:()=>this.game.cloud==='bound'||this.game.cloud==='detected',
      cloudBrowser:()=>Boolean(this.settings.geForceNowBrowser && this.watcher?.isBrowserStream()),
      stream:()=>this.watcher?.streamTarget() ?? { hwnd: 0n, browser: false },
      inspectHeld: () =>
        !!this.win32?.keyDown(0x10) &&
        !!this.win32?.keyDown(0x77) &&
        !this.win32.keyDown(0x01) &&
        !this.win32.keyDown(0x11) &&
        !this.win32.keyDown(0x1b),
      busy: () => [0x01, 0x02, 0x04, 0x10, 0x11, 0x12, 0x1b, 0x5b, 0x5c].some((vk) => !!this.win32?.keyDown(vk)),
      keys:()=>{
        const held=(vk:number|null)=>!!vk&&!!this.win32?.keyDown(vk)
        const {inlay,companion}=this.settings
        const modified=[16,17,18,91,92].some(held)
        const panels=!!inlay.smartHover && companion.enabled
        const skills=panels && held(resolveSingleVk(companion.skillsKey))
        const passives=panels && held(resolveSingleVk(companion.passivesKey))
        return {
          skills,passives,
          cancel:held(27)||held(13)||(held(9)&&!skills&&!passives)||held(1)||held(2),
          modified, inspectBlocked:[17,16,91,92,0x73,0x20,0x79,0x5a,0x44].some(held),
          inspect:!!inlay.altInspect && held(0xa4)
        }
      },
      available: () =>
        !this.overlaysPaused &&
        !!this.watcher?.isGameForeground() &&
        !this.panelWatcher?.chatOpen &&
        (!this.activeBubble || this.activeBubble.source === 'hover'),
      avoid: () => this.reservedWindows(true),
      current: () => this.activeBubble,
      build: () => {
        const state = this.buildCompanionState()
        const ctx = this.currentBuildContext()
        const canCopy = this.settings.ee2.watchClipboard && this.settings.ee2.showItemVerdicts
        if (!ctx) return { state, gear: [], canCopy, equipped: this.characterStore.value.equipped }
        const { entry, sheet } = ctx
        const char = this.characterStore.value
        const tree = this.passiveTree(entry.key, sheet.variantIndex)
        const passiveProgress = tree
          ? buildPassiveRouteProgress(
              tree,
              char.level,
              entry.passiveBonus,
              entry.passiveMarkers?.[sheet.variantIndex],
              entry.ascendancyMarkers?.[sheet.variantIndex]
            )
          : undefined
        const anointPassiveName = sheet.gear.find((g) => g.slot === 'Amulet')?.anoint?.passiveName
        return {
          state,
          gear: sheet.gear,
          canCopy,
          equipped: char.equipped,
          goals: slot => huntPriorities(this.settings, entry.key, sheet.variantIndex, slot, sheet.plannerId),
          sheet,
          tree,
          markerOrder: state.passivePosition?.order ?? 0,
          passiveProgress,
          anointPassiveName,
          characterLevel: char.level,
          stepIndex: validManualStep(entry,sheet.variantIndex,sheet.skillSteps.length),
          checkedGems: entry.checkedGems,
          ee2Rules: this.ee2Status.config?.mapStats
        }
      },
      show: (cursor,title,hint,type,stack) => {
        if (this.overlaysPaused) return
        const at=Date.now()
        const side=this.itemWindow.open().showAt(cursor,'ctrl-c',{title,game:this.gameArea(),avoid:this.reservedWindows()})
        this.presentBubble({id:'hover-'+at,at,source:'hover',side,kind:'inlay',hint})
        if(type) this.requestPrice(type,hint.name,stack)
      },
      missed:(point,message,suggestion)=>{
        if(this.overlaysPaused || this.activeBubble || !this.watcher?.isGameForeground())return
        const at=Date.now()
        const side=this.itemWindow.open().showAt(point,'ctrl-c',{game:this.gameArea(),avoid:this.reservedWindows(),title:{x:point.x-65,y:point.y-20,width:130,height:40}})
        const id='read-miss-'+at
        this.presentBubble({id,at,side,source:'hover',kind:'inlay',hint:{name:message,caption:'Smart Hover',tone:'warn',detail:suggestion}})
        this.bubbleTimer=setTimeout(()=>{if(this.activeBubble?.id===id)this.dismissBubble()},3000)
      },
      hide: () => { if(this.activeBubble?.source==='hover') this.dismissBubble() },
      changed: () => this.pushState()
    })
    this.configureInlays()
    this.syncClipboardWatcher()
    this.updateHotkeys()
  }

  private gameArea(): Rectangle | undefined {
    return this.game.gameRect ? screen.screenToDipRect(null,this.game.gameRect) : undefined
  }

  private reservedWindows(includeBubble=false):Rectangle[] {
    const windows=[this.codex.win]
    if (this.companion) windows.push(this.companion.win)
    if (this.hud) windows.push(this.hud.win)
    if (includeBubble && this.bubble) windows.push(this.bubble.win)
    return windows.filter(w=>!w.isDestroyed() && w.isVisible()).map(w=>w.getBounds())
  }

  private readerFile(): string {
    return join(app.isPackaged ? process.resourcesPath : join(app.getAppPath(),'resources'),'live','TooltipReader.exe')
  }

  private configureInlays(): void {
    this.prepareLiveWindows()
    this.bubble?.setSides(this.settings.inlay.sides)
    const league=this.settings.inlay.league || this.ee2Status.config?.leagueId || this.characterStore.value.league || 'Standard'
    const options=this.settings.inlay
    this.inlays?.configure(this.overlaysPaused?{...options,hover:false,prices:false}:options,league)
  }

  private requestPrice(type:Category,name:string,stack?:number):void {
    if(!this.inlays || !this.activeBubble || !this.settings.inlay.prices) return
    const {league}=this.inlays.status
    const id=this.activeBubble.id
    this.activeBubble={...this.activeBubble,price:{league,status:'loading',stack}}
    this.recentChecks=checkHistory(this.recentChecks,this.activeBubble)
    this.bubble?.send('p:bubble:update',this.activeBubble)
    void this.inlays.market.quote(league,type,name,stack).then(price=>{
      if(this.recentChecks.some(item=>item.id===id)){
        this.recentChecks=this.recentChecks.map(item=>item.id===id?{...item,price}:item)
        this.pushState()
      }
      if(this.activeBubble?.id!==id || !this.settings.inlay.prices || this.inlays?.status.league!==league) return
      this.activeBubble={...this.activeBubble,price}
      this.bubble?.send('p:bubble:update',this.activeBubble)
    })
  }

  private syncClipboardWatcher(): void {
    const want =
      !this.overlaysPaused &&
      Boolean(this.win32) &&
      this.settings.ee2.watchClipboard &&
      !isTest() &&
      !isShots()

    if (!want) {
      this.clipboardWatcher?.stop()
      this.clipboardWatcher = null
      return
    }

    const priceCheckHotkeys =
      !this.settings.ee2.enabled ? [] : this.ee2Status.config && this.ee2Status.config.priceCheckHotkeys.length > 0
        ? this.ee2Status.config.priceCheckHotkeys
        : ['Ctrl+D', 'Alt+D']

    this.priceKeys=priceCheckHotkeys
    if (this.clipboardWatcher) {
      this.clipboardWatcher.setPriceCheckHotkeys(priceCheckHotkeys)
      return
    }

    const win32 = this.win32!
    const cw = new ClipboardWatcher(
      manualCopies({
        sequenceNumber: () => win32.clipboardSequenceNumber(),
        readText: () => win32.readClipboardText(),
        keyDown: (vk) => win32.keyDown(vk),
        cursorPos: () => screen.getCursorScreenPoint(),
        isTargetActive: () => this.watcher?.isClipboardTargetActive() ?? false
      },()=>this.priceKeys),
      { priceCheckHotkeys, pollMs:20 }
    )
    cw.on('entry', (ev) => this.onClipboardEntry(ev))
    cw.start()
    this.clipboardWatcher = cw
  }

  private prepareLiveWindows(): void {
    if (isShots()) return
    const playing = this.game.running && !this.overlaysPaused
    const { ee2, inlay, companion, hud } = this.settings
    this.itemWindow.prepare(playing && (inlay.hover || ee2.watchClipboard))
    this.drawerWindow.prepare(playing && companion.enabled)
    this.hudWindow.prepare(playing && hud.enabled && this.pinsStore.value.length > 0)
  }

  private onGameChange(st: WatchStatus): void {
    const prev = this.game
    this.game = st
    if (prev.running !== st.running) this.prepareLiveWindows()
    if(!st.foreground && (!st.ee2Foreground || this.activeBubble?.source==='hover') && this.activeBubble && !st.ownForeground) this.dismissBubble()

    if (st.foreground && !prev.foreground) {
      this.codex.bumpTop()
      this.hud?.bumpTop()
      this.companion?.bumpTop()
      this.bubble?.bumpTop()
      if (this.companionVisible) {
        this.panelWatcher?.updateConfig({ pinned: false })
      }
    }

    const movedDisplay =
      st.gameRect &&
      (!prev.gameRect ||
        st.gameRect.x !== prev.gameRect.x ||
        st.gameRect.y !== prev.gameRect.y ||
        st.gameRect.width !== prev.gameRect.width ||
        st.gameRect.height !== prev.gameRect.height)
    if (movedDisplay) {
      if(this.activeBubble) this.dismissBubble()
      this.codex.redock(this.settings, st.gameRect)
      this.hud?.place(this.settings, st.gameRect)
      this.companion?.place(this.settings, st.gameRect)
    }

    if (
      (this.codex.fullscreen || this.settings.autoHide) &&
      this.codex.currentMode === 'overlay' &&
      this.codex.isVisible() &&
      leftPlaySession(prev, st)
    ) {
      this.hideCodex(false)
    }

    this.updateHotkeys()
    this.updateHud()
    this.updateFade()
    if (prev.running !== st.running) this.applyPassive()
    this.pushState()
  }

  private updateHotkeys(): void {
    if (!this.hotkeys || isTest() || isShots()) {
      const conflicts = findAllEe2Conflicts(this.settings.hotkeys, this.ee2Status.config)
      this.ee2Status = { ...this.ee2Status, conflicts }
      return
    }
    const active =
      !this.watcher ||
      !this.settings.hotkeysOnlyInGame ||
      this.game.foreground ||
      this.game.ownForeground ||
      this.codexFocused
    const res = this.hotkeys.apply(this.settings.hotkeys, active, this.ee2Status.config, this.overlaysPaused)
    const errChanged = res.errors.join('\n') !== this.hotkeyErrors.join('\n')
    const conflictChanged = JSON.stringify(res.conflicts) !== JSON.stringify(this.ee2Status.conflicts)
    this.hotkeyErrors = res.errors
    this.ee2Status = { ...this.ee2Status, conflicts: res.conflicts }
    if (errChanged || conflictChanged) this.pushState()
  }

  /* ---------------------------------------------------------------- */
  /* Exiled Exchange 2 Config Sync & Clipboard Dispatch                */
  /* ---------------------------------------------------------------- */

  syncEe2Config(): Ee2Status {
    const previousLeague=this.ee2Status.config?.leagueId
    const cfg = this.settings.ee2.enabled ? readEe2Config(this.settings.ee2.customConfigPath) : null
    const conflicts = findAllEe2Conflicts(this.settings.hotkeys, cfg)
    this.ee2Status = {
      ...this.ee2Status,
      detected: cfg !== null,
      config: cfg,
      conflicts
    }

    if(previousLeague!==cfg?.leagueId && !this.settings.inlay.league) this.configureInlays()
    if (cfg?.leagueId && !this.characterStore.value.league) {
      this.characterStore.update((c) => ({ ...c, league: cfg.leagueId }))
    }

    if (this.clipboardWatcher) this.syncClipboardWatcher()

    this.updateHotkeys()
    this.pushState()
    return this.ee2Status
  }

  private watchEe2ConfigFile(): void {
    this.stopEe2FsWatch()
    if (!this.settings.ee2.enabled || isTest() || isShots()) return
    const targetPath =
      this.settings.ee2.customConfigPath?.trim() || defaultEe2ConfigPath()
    const watchDir = dirname(targetPath)
    if (!existsSync(watchDir)) return
    try {
      this.ee2FsWatcher = watch(watchDir, (_eventType, filename) => {
        if (filename && !String(filename).toLowerCase().endsWith('.json')) return
        if (this.ee2WatchTimer) clearTimeout(this.ee2WatchTimer)
        this.ee2WatchTimer = setTimeout(() => {
          this.ee2WatchTimer = null
          this.syncEe2Config()
        }, 500)
      })
      this.ee2FsWatcher.on('error', () => this.stopEe2FsWatch())
    } catch {
      /* directory inaccessible */
    }
  }

  private stopEe2FsWatch(): void {
    if (this.ee2WatchTimer) {
      clearTimeout(this.ee2WatchTimer)
      this.ee2WatchTimer = null
    }
    if (this.ee2FsWatcher) {
      try {
        this.ee2FsWatcher.close()
      } catch {
        /* ignore */
      }
      this.ee2FsWatcher = null
    }
  }

  private itemLeague(): string {
    return this.settings.inlay.league || this.ee2Status.config?.leagueId || this.characterStore.value.league || 'Standard'
  }

  private activeLoot(): SessionLootDrop[] {
    return scopedSessionLoot(this.sessionLootStore.value, this.itemLeague(), this.characterStore.value.name)
  }

  private clearActiveLoot(): void {
    this.sessionLootStore.update(rows =>
      clearSessionLoot(rows, this.itemLeague(), this.characterStore.value.name)
    )
  }

  private inspectPrice(id:string,item:ParsedClipboardEntry):void {
    const league=this.itemLeague()
    const market=this.inlays?.market??this.offlineMarket
    const update=(patch:Partial<PriceInfo>)=>{
      const merge=(p:BubblePayload):BubblePayload=>({...p,price:{status:'loading',league,...p.price,...patch}})
      this.recentChecks=this.recentChecks.map(p=>p.id===id?merge(p):p)
      if(this.activeBubble?.id===id && this.settings.inlay.prices && (!this.inlays || this.inlays.status.league===league)){
        this.activeBubble=merge(this.activeBubble)
        this.bubble?.send('p:bubble:update',this.activeBubble)
      }
      this.pushState()
    }
    update({stack:copiedStack(item),asking:listedPrice(item.raw)})
    void market.inspect(league,item).then(update).catch(()=>update({status:'unavailable',reason:'Market request failed.'}))
    void this.exchange.forItem(league,item,this.gamedata.lookup()).then(exchange=>{
      if(exchange)update({exchange})
    }).catch(()=>{})
  }

  private onClipboardEntry(ev: ClipboardEntryEvent): void {
    if (this.overlaysPaused) return
    this.ee2Status = { ...this.ee2Status, lastClipboardAt: ev.at, lastSource: ev.source }
    if (this.activeBubble?.source === 'hover') this.dismissBubble()
    const id = 'b-' + ev.at + '-' + ev.sequenceNumber
    const payload = this.itemCheck(ev.entry, { id, at: ev.at, source: ev.source })
    if (!payload) return
    const layout = this.settings.inlay.adaptive ? { game: this.gameArea(), avoid: this.reservedWindows() } : undefined
    const side = this.itemWindow.open().showAt(ev.cursor, ev.source, layout)
    this.lastBubbleGem = payload.kind === 'gem' ? { entry: payload.entry, source: ev.source } : null
    this.presentBubble({ ...payload, side })
    if (this.settings.inlay.prices) this.inspectPrice(id, ev.entry)
  }

  // Copy and paste use identical build context and advice. Only a watched copy
  // can change the active bubble, its placement, or the EE2 clipboard status.
  private itemCheck(
    item: ParsedClipboardEntry,
    meta: { id: string; at: number; source: ItemCheckSource }
  ): BubblePayload | undefined {
    const base = { ...meta, copied: item, side: 'right' as const }
    const ctx = this.currentBuildContext()
    const char = this.characterStore.value
    const options = this.settings.ee2
    const lookup = this.gamedata.lookup()
    if (item.kind === 'equipment' && options.showItemVerdicts) {
      const verdict = evaluateItemVerdict(item, ctx?.sheet, {
        character: char, equipped: char.equipped,
        goals: ctx?.sheet.key ? slot => huntPriorities(this.settings, ctx.sheet.key, ctx.sheet.variantIndex, slot, ctx.sheet.plannerId) : undefined
      })
      return { ...base, kind: 'equipment', icon: lookup.itemBase(item.baseType)?.icon, verdict }
    }
    if (ctx && item.kind === 'waystone' && options.showWaystoneDanger) {
      const verdict = checkWaystoneDanger(item, ctx.sheet, this.ee2Status.config?.mapStats)
      return { ...base, kind: 'waystone', verdict }
    }
    if (ctx && options.showGemAdvisor &&
        (item.kind === 'skill_gem' || item.kind === 'support_gem' || item.kind === 'uncut_gem')) {
      const { entry, sheet } = ctx
      const advice = adviseForGem(item, sheet, {
        characterLevel: char.level,
        stepIndex: validManualStep(entry, sheet.variantIndex, sheet.skillSteps.length),
        variantIndex: sheet.variantIndex,
        checkedGems: entry.checkedGems,
        lookup
      })
      return { ...base, kind: 'gem', icon: lookup.gemByName(item.name)?.icon, entry: item, advice }
    }
    if (!this.settings.inlay.prices && meta.source !== 'paste') return
    return {
      ...base,
      kind: 'inlay',
      hint: {
        name: item.name,
        icon: lookup.itemBase('baseType' in item ? item.baseType : item.name).icon,
        caption: 'itemClass' in item ? item.itemClass : item.kind.replace('_', ' '),
        detail: 'baseType' in item && item.baseType !== item.name ? item.baseType : undefined
      }
    }
  }

  private pasteItem(text: string, league: string): ReturnType<Invokes['checks:paste']> {
    if (league !== this.itemLeague()) return { ok: false, error: 'League changed. Check the league and try again.' }
    const parsed = parseManualCheck(text, league)
    if (!parsed.ok) return parsed
    const { item, asking, stack } = parsed
    const id = 'manual-' + crypto.randomUUID()
    const check = this.itemCheck(item, { id, at: Date.now(), source: 'paste' })
    if (!check) return { ok: false, error: 'Unable to check this item.' }
    // Refresh the same paste with a new id. A late response to the prior check
    // cannot replace the current price or reintroduce a cleared journal entry.
    const rest = this.recentChecks.filter(
      (row) => row.source !== 'paste' || row.price?.league !== league || row.copied?.raw !== item.raw
    )
    if (!this.settings.inlay.prices) {
      check.price = { league, stack, asking, status: 'missing', reason: 'Built-in prices are off.' }
    }
    this.recentChecks = checkHistory(rest, check)
    if (this.settings.inlay.prices) this.inspectPrice(id, item)
    else this.pushState()
    return { ok: true, id }
  }

  private presentBubble(payload: BubblePayload): void {
    if (this.companionVisible && this.companionMode==='skills') {
      const focus=focusCandidate(payload)
      if(focus)this.companion?.send('p:companion:inspect',focus)
    }
    this.recentChecks=checkHistory(this.recentChecks,payload)
    this.activeBubble = payload
    if (this.bubbleTimer) clearTimeout(this.bubbleTimer)
    this.bubbleTimer = payload.source==='hover' ? null : setTimeout(() => this.dismissBubble(), this.settings.ee2.bubbleDurationMs)
    this.bubble?.send('p:bubble:update', payload)
    this.pushState()
  }

  dismissBubble(): void {
    if (this.bubbleTimer) {
      clearTimeout(this.bubbleTimer)
      this.bubbleTimer = null
    }
    this.activeBubble = null
    this.lastBubbleGem = null
    this.bubble?.hide()
    this.bubble?.send('p:bubble:update', null)
    this.itemWindow.rest()
    this.pushState()
  }

  /* ---------------------------------------------------------------- */
  /* Live Skills (G) & Passives (P) Companion                          */
  /* ---------------------------------------------------------------- */

  private buildCompanionState(): CompanionState {
    const base = defaultCompanionState()
    base.visible = this.companionVisible
    base.mode = this.companionMode

    const ctx = this.currentBuildContext()
    if (!ctx) return base

    const { entry, doc, sheet } = ctx
    const char = this.characterStore.value
    const steps = sheet.skillSteps
    const totalSteps = steps.length

    const manual=validManualStep(entry,sheet.variantIndex,sheet.skillSteps.length)
    let stepIndex = 0
    if (totalSteps > 0) {
      if (manual !== undefined && manual<totalSteps) {
        stepIndex = Math.max(0, Math.min(totalSteps - 1, manual))
      } else {
        stepIndex = selectSkillStepForLevel(steps, char.level)
      }
    }

    const skillStep = totalSteps > 0 ? steps[stepIndex] : undefined
    const dupMap = skillStep
      ? detectDuplicateSupports(skillStep.groups, { ascendancy: sheet.ascendancy })
      : new Map<string, string[]>()

    const state: CompanionState = {
      visible: this.companionVisible,
      mode: this.companionMode,
      guideKey: entry.key,
      buildTitle: entry.customName?.trim() || sheet.title,
      variantName: sheet.variantName,
      characterLevel: char.level,
      stepIndex,
      totalSteps,
      ...(skillStep ? { skillStep } : {}),
      checkedGems: { ...entry.checkedGems },
      duplicateSupports: Object.fromEntries(dupMap.entries())
    }

    const tree = this.passiveTree(entry.key, sheet.variantIndex)
    if (tree && tree.allocationOrder.length > 0) {
      const marker=entry.passiveMarkers?.[sheet.variantIndex]
      const route=passiveRoute(tree,char.level,entry.passiveBonus,marker)
      const progress=computePassiveCompanionSteps(tree,char.level,10,marker,route)
      if(route.current){
        const {id,name,order,icon}=route.current
        state.passivePosition={id,name,order,icon,total:route.total,confirmed:route.confirmed,visit:route.current.visit}
      }
      state.passiveRefunds=upcomingRefunds(tree,route)
      state.passiveNextSteps = progress.passiveNextSteps
      if (progress.nextNotable) state.nextNotable = progress.nextNotable
      if (progress.nextKeystone) state.nextKeystone = progress.nextKeystone
    }

    void doc
    return state
  }

  private pushCompanionUpdate(): void {
    // The companion already consumes the state snapshot, including its most recent
    // selected stage. Batch simultaneous updates with the normal state queue.
    if (this.companionVisible) this.pushState()
  }

  toggleCompanion(mode?: CompanionMode, fromGameKey = false): void {
    if (this.overlaysPaused) return
    const targetMode = mode ?? this.companionMode
    if (this.companionVisible && (!mode || mode === this.companionMode)) {
      this.closeCompanion()
      return
    }
    this.companionMode = targetMode
    this.companionVisible = true
    this.panelWatcher?.updateConfig({ pinned: !fromGameKey && !this.game.foreground })
    this.panelWatcher?.setOpenMode(targetMode)
    this.drawerWindow.open().show(this.settings, this.game.gameRect)
    this.pushCompanionUpdate()
    this.pushState()
  }

  closeCompanion(): void {
    this.inlays?.clear()
    this.companionVisible = false
    this.panelWatcher?.updateConfig({ pinned: false })
    this.panelWatcher?.setOpenMode(null)
    this.companion?.hide()
    this.drawerWindow.rest()
    this.pushState()
  }

  /* ---------------------------------------------------------------- */
  /* Followed / Active Build Resolution & Caching                      */
  /* ---------------------------------------------------------------- */

  private openVariant(key: string): number {
    const entry = this.library.entry(key)
    const doc = this.library.doc(key) ?? this.library.seenDoc(key)
    return entry?.variant ?? doc?.defaultVariant ?? 0
  }

  private resolveFollowing(): { key: string; variant: number } | undefined {
    const char = this.characterStore.value
    if (char.followingKey) {
      const entry = this.library.entry(char.followingKey)
      // A refreshed guide and its replacement profile arrive separately.
      // Keep its identity while the live advice waits for the new profile.
      if (entry && !entry.hasBuild && this.library.doc(entry.key)?.plannerId) {
        return { key: entry.key, variant: entry.variant }
      }
      if (entry && entry.hasBuild) {
        const variant =
          char.followingVariant !== undefined &&
          (entry.variants.length === 0 || entry.variants.some((v) => v.index === char.followingVariant))
            ? char.followingVariant
            : entry.variant
        return { key: entry.key, variant }
      }
    }
    return undefined
  }

  private currentBuildContext(): { entry: LibraryEntry; doc: GuideDoc; sheet: Poe2BuildSheet } | null {
    const followed = this.resolveFollowing()
    const activeKey = this.uiStore.value.activeKey
    const candidates: Array<{ key: string; variant: number }> = []
    if (followed && !this.library.entry(followed.key)?.hasBuild) return null
    if (followed) candidates.push(followed)
    if (activeKey && activeKey !== followed?.key) {
      candidates.push({ key: activeKey, variant: this.openVariant(activeKey) })
    }
    if (candidates.length === 0) {
      const first = this.library.list().find((e) => e.hasBuild) ?? this.library.list()[0]
      if (first) candidates.push({ key: first.key, variant: first.variant })
    }

    for (const c of candidates) {
      const entry = this.library.entry(c.key)
      const doc = this.library.doc(c.key)
      const sheet = entry && doc ? this.sheet(c.key, c.variant) : null
      if (entry && doc && sheet) return { entry, doc, sheet }
    }
    return null
  }

  private sheet(key: string, variantIndex?: number): Poe2BuildSheet | null {
    const doc = this.library.doc(key) ?? this.library.seenDoc(key)
    if (!doc) return null
    const v = variantIndex ?? this.openVariant(key)
    const cacheKey = `${key}|${v}|${this.characterStore.value.level}|${doc.capturedAt}|${this.gameDataUpdatedAt ?? 0}`
    const hit = this.sheetCache.get(cacheKey)
    if (hit) return hit
    try {
      const built = buildPoe2Sheet(doc, v, this.gamedata.lookup(),this.characterStore.value.level)
      this.sheetCache.set(cacheKey, built)
      return built
    } catch (err) {
      console.warn('[app] buildPoe2Sheet failed:', err)
      return null
    }
  }

  private passiveTree(key: string, variantIndex?: number, stepIndex?: number,mode:import('@shared/poe2-types').PassiveTreeMode='main'): PassiveTreeViewModel | null {
    const doc = this.library.doc(key) ?? this.library.seenDoc(key)
    if (!doc) return null
    const v = variantIndex ?? this.openVariant(key)
    const cacheKey = `${key}|${v}|${mode}|${this.characterStore.value.level}|${stepIndex ?? 'end'}|${doc.capturedAt}|${this.gameDataUpdatedAt ?? 0}`
    const hit = this.treeCache.get(cacheKey)
    if (hit) return hit
    try {
      const view = buildPassiveTreeView(doc, v, this.gamedata.get('tree'), stepIndex,this.characterStore.value.level,this.gamedata.lookup(),mode)
      this.treeCache.set(cacheKey, view)
      return view
    } catch (err) {
      console.warn('[app] buildPassiveTreeView failed:', err)
      return null
    }
  }

  /* ---------------------------------------------------------------- */
  /* Fade While Playing & Peek Mode                                    */
  /* ---------------------------------------------------------------- */

  private updateFade(): void {
    if (!this.codex || this.codex.win.isDestroyed()) return
    if (this.syncPeek()) {
      if (this.fadeTimer) clearInterval(this.fadeTimer)
      this.fadeTimer = null
      this.hovered = false
      return
    }
    const f = this.settings.fadeWhilePlaying
    const possible =
      f < 1 &&
      this.codex.currentMode === 'overlay' &&
      this.codex.isVisible() &&
      !this.hiding &&
      this.game.foreground &&
      !this.codexFocused
    if (!possible) {
      if (this.fadeTimer) clearInterval(this.fadeTimer)
      this.fadeTimer = null
      this.hovered = false
      this.codex.setOpacity(1)
      return
    }
    const tick = (): void => {
      if (this.codex.win.isDestroyed() || this.peekActive) return
      const p = screen.getCursorScreenPoint()
      const b = this.codex.win.getBounds()
      this.hovered = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
      this.codex.setOpacity(this.hovered ? 1 : this.settings.fadeWhilePlaying)
    }
    tick()
    if (!this.fadeTimer) this.fadeTimer = setInterval(tick, 150)
  }

  private syncPeek(): boolean {
    if (!this.codex || this.codex.win.isDestroyed()) return false
    const look = peekWindowState({
      visible: this.codex.isVisible(),
      overlay: this.codex.currentMode === 'overlay',
      peek: !this.codex.fullscreen && this.settings.peek && Boolean(this.win32) && !isShots(),
      keyHeld: this.peekKeyHeld,
      keyboardHeld: this.keyboardHeld || (this.codexFocused && !this.codex.isPassive),
      peekOpacity: this.settings.peekOpacity
    })
    if (look.active) {
      if (!this.peekTimer) this.peekTimer = setInterval(() => this.pollPeek(), PEEK_POLL_MS)
    } else {
      this.stopPeekPoll()
    }
    this.codex.setClickThrough(look.ignoreMouse)
    if (look.opacity !== null) this.codex.setOpacity(look.opacity)
    else if (this.peekActive) this.codex.setOpacity(1)
    this.peekActive = look.active
    const held = look.active && !look.ignoreMouse
    if (look.active !== this.peekShown.on || held !== this.peekShown.held) {
      this.peekShown = { on: look.active, held }
      this.pushState()
    }
    return look.active
  }

  private pollPeek(): void {
    let held = false
    try {
      held = Boolean(this.win32?.keyDown(PEEK_VK[this.settings.peekKey]))
    } catch {
      held = false
    }
    if (held === this.peekKeyHeld) return
    this.peekKeyHeld = held
    this.updateFade()
  }

  private stopPeekPoll(): void {
    if (this.peekTimer) clearInterval(this.peekTimer)
    this.peekTimer = null
    this.peekKeyHeld = false
  }

  private syncTray(): void {
    this.tray?.update(this.overlaysPaused, this.settings.peek, this.updater?.getPublicState())
  }

  private onUpdateStateChange(updateState: UpdateState): void {
    const prevStatus = this.lastUpdateStatus
    const prevError = this.lastUpdateError
    this.lastUpdateStatus = updateState.status
    this.lastUpdateError = updateState.error

    this.syncTray()
    this.pushState()
    if (
      updateState.status === 'available' &&
      updateState.release &&
      updateState.release.version !== this.lastNotifiedUpdateVersion &&
      updateState.release.version !== this.settings.updates.dismissedVersion
    ) {
      this.lastNotifiedUpdateVersion = updateState.release.version
      if (this.codex?.isVisible()) {
        this.toast({
          id: 'app-update-available',
          text: `PoE2Grimoire v${updateState.release.version} is available.`,
          tone: 'info',
          ttlMs: 8000
        })
      }
    } else if (
      updateState.status === 'error' &&
      updateState.error &&
      (prevStatus === 'downloading' || updateState.error !== prevError) &&
      this.codex?.isVisible()
    ) {
      this.toast({
        id: 'app-update-error',
        text: updateState.error,
        tone: 'bad',
        ttlMs: 8000
      })
    }
  }

  private async runUpdateInstall(): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!this.updater) return { ok: false, error: 'Updater unavailable.' }
    try {
      // Flush all user data stores before handing off to the installer.
      this.settingsStore.flush()
      this.characterStore.flush()
      this.sessionLootStore.flush()
      this.pinsStore.flush()
      this.uiStore.flush()
      this.library.flush()
      const res = await this.updater.installAndRestart()
      if (!res.ok) {
        this.toast({ id: 'app-update-install', text: res.error, tone: 'bad', ttlMs: 8000 })
      }
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start the installer.'
      this.toast({ id: 'app-update-install', text: msg, tone: 'bad', ttlMs: 8000 })
      return { ok: false, error: msg }
    }
  }

  private setPeek(on: boolean): void {
    this.settingsStore.update((s) => ({ ...s, peek: on }))
    this.syncTray()
    this.updateFade()
    this.pushState()
  }

  /* ---------------------------------------------------------------- */
  /* Passive Focus & Codex Window Visibility                           */
  /* ---------------------------------------------------------------- */

  private passiveWanted(): boolean {
    return (
      !this.codex.fullscreen &&
      this.codex.currentMode === 'overlay' &&
      this.settings.keepGameFocus &&
      this.codex.canBePassive &&
      this.game.running &&
      !isShots()
    )
  }

  private applyPassive(refocusGame = false): void {
    if (!this.passiveWanted()) this.keyboardOwner = null
    const wasPassive = this.codex.isPassive
    this.codex.setPassive(this.passiveWanted() && !this.keyboardHeld)
    if (refocusGame && !wasPassive && this.codex.isPassive && this.codex.isVisible()) {
      this.watcher?.focusGame()
    }
    this.syncPeek()
  }

  takeKeyboard(owner: KeyboardOwner = 'ui', wc?: Electron.WebContents): void {
    if (this.codex.win.isDestroyed() || !this.codex.isVisible()) return
    if (this.passiveWanted()) {
      this.keyboardOwner = owner
      this.codex.setPassive(false)
    }
    this.syncPeek()
    this.codex.win.focus()
    ;(wc ?? this.codex.win.webContents).focus()
    this.pushState()
  }

  releaseKeyboard(returnToGame: boolean, owner?: KeyboardOwner): void {
    if (!this.keyboardHeld || (owner && owner !== this.keyboardOwner)) return
    this.keyboardOwner = null
    const had = this.codexFocused
    this.applyPassive()
    if (returnToGame && had && this.game.running && this.codex.isVisible()) {
      this.watcher?.focusGame()
    }
    this.pushState()
  }

  private setFullscreen(on:boolean):void {
    if(on){
      this.closeCompanion()
      if(this.activeBubble) this.dismissBubble()
    }
    this.codex.setFullscreen(on,this.settings,this.game.gameRect)
    this.applyPassive(!on)
    this.showCodex(true)
    this.updateFade()
  }

  /** Pause lasts until the player resumes. Keep G/P chat guard state across the pause. */
  private setOverlaysPaused(on:boolean):void {
    if(this.overlaysPaused===on)return
    this.overlaysPaused=on
    this.prepareLiveWindows()
    this.updateHotkeys()
    this.syncTray()
    if(on){
      this.dismissBubble()
      this.closeCompanion()
      const gen=++this.hideGen
      this.pendingFocusReturn=this.codexFocused && this.game.ownForeground
      this.hiding=true
      this.command({type:'hide',gen})
      this.finishHide(gen)
    }
    this.syncClipboardWatcher()
    this.configureInlays()
    this.updateHud()
    this.pushState()
  }

  toggleCodex(): void {
    if (this.overlaysPaused) {
      this.setOverlaysPaused(false)
      this.showCodex(true)
      return
    }
    if (this.codex.currentMode === 'window') {
      if (this.codex.isVisible() && this.codexFocused && !this.hiding) {
        if (this.game.running) this.watcher?.focusGame()
        else this.codex.win.minimize()
      } else {
        this.showCodex(true)
      }
      return
    }
    if (this.codex.isVisible() && !this.hiding) this.hideCodex(true)
    else this.showCodex(true)
  }

  showCodex(focus: boolean): void {
    if (this.overlaysPaused || !this.codex || this.codex.win.isDestroyed()) return
    const wasHiding = this.hiding
    if (this.hiding) {
      this.hiding = false
      this.hideGen++
      if (this.hideTimer) clearTimeout(this.hideTimer)
      this.hideTimer = null
    }
    const wasVisible = this.codex.isVisible()
    if (this.codex.currentMode === 'overlay') this.codex.redock(this.settings, this.game.gameRect)
    this.codex.setOpacity(1)
    this.codex.show(focus)
    this.updateFade()
    if (!wasVisible || wasHiding) this.command({ type: 'show' })
    this.updateHud()
    this.pushState()
  }

  hideCodex(returnFocus: boolean): void {
    if (!this.codex || this.codex.win.isDestroyed() || !this.codex.isVisible() || this.hiding) return
    this.hiding = true
    this.pendingFocusReturn = returnFocus
    const gen = ++this.hideGen
    this.command({ type: 'hide', gen })
    this.hideTimer = setTimeout(() => this.finishHide(gen), 320)
  }

  private finishHide(gen?: number): void {
    if (gen !== undefined && (gen !== this.hideGen || !this.hiding)) return
    const returnFocus = gen === undefined ? this.game.running : this.pendingFocusReturn
    this.hiding = false
    if (this.hideTimer) {
      clearTimeout(this.hideTimer)
      this.hideTimer = null
    }
    if (!this.codex || this.codex.win.isDestroyed()) return
    for (const p of this.panes.values()) p.detach()
    this.codex.hide()
    if(this.codex.fullscreen) this.codex.setFullscreen(false,this.settings,this.game.gameRect)
    this.keyboardOwner = null
    this.applyPassive()
    this.updateFade()
    if (returnFocus && this.game.running) this.watcher?.focusGame()
    this.updateHud()
    this.pushState()
  }

  private setMode(mode: CodexMode): void {
    this.setOverlaysPaused(false)
    this.settingsStore.update((s) => ({ ...s, mode }))
    this.codex.setFullscreen(false,this.settings,this.game.gameRect)
    this.applyPassive(true)
    if (!this.codex.isVisible()) this.showCodex(true)
    this.updateFade()
    this.pushState()
  }

  private redock(): void {
    this.codex.applyMode(this.settings, this.game.gameRect)
    this.hud?.place(this.settings, this.game.gameRect)
    this.companion?.place(this.settings, this.game.gameRect)
  }

  applyLayout(preset: Settings['layoutPreset']): Settings {
    const d = targetDisplay(this.settings, this.game.gameRect)
    const scale = d.scaleFactor || 1
    const p = LAYOUT_PRESETS.find((x) => x.id === preset)
    const px = screen.dipToScreenRect(null, d.bounds)
    const w = p ? p.width : snapRes(px.width)
    const h = p ? p.height : snapRes(px.height)
    const fit = fitLayout(w, h, scale)
    const next = patchSettings(this.settings, {
      panelWidth: fit.panelWidth,
      uiScale: fit.uiScale,
      hud: { ...this.settings.hud, scale: fit.hudScale },
      layoutPreset: preset
    })
    this.settingsStore.set(next)
    if (!this.codex.win.webContents.isLoading()) {
      this.codex.win.webContents.setZoomFactor(next.uiScale)
    }
    this.codex.redock(next, this.game.gameRect)
    this.hud?.place(next, this.game.gameRect)
    this.companion?.configure(next, this.game.gameRect)
    this.pushState()
    return next
  }

  /* ---------------------------------------------------------------- */
  /* HUD Pins Window                                                   */
  /* ---------------------------------------------------------------- */

  private toggleHud(): void {
    this.uiStore.update((u) => ({ ...u, hudOn: !u.hudOn }))
    this.updateHud()
    this.pushState()
  }

  private updateHud(): void {
    if (isShots()) return
    const s = this.settings
    const pins = this.pinsStore.value
    this.hudWindow.prepare(this.game.running && !this.overlaysPaused && s.hud.enabled && pins.length > 0)

    const overlayOpen =
      !this.codex.win.isDestroyed() &&
      this.codex.currentMode === 'overlay' &&
      this.codex.isVisible() &&
      !this.hiding
    const want = shouldShowHud({
      paused:this.overlaysPaused,enabled:s.hud.enabled,on:this.uiStore.value.hudOn,
      hasPins:pins.length>0,locked:s.hud.locked,overlayOpen,
      playing:this.game.foreground || (this.game.running && this.game.ownForeground)
    })
    if (want) this.hudWindow.open().show()
    else {
      this.hud?.hide()
      this.hudWindow.rest()
    }
  }

  private addPin(pin: Pin): void {
    this.pinsStore.update((pins) => upsertPin(pins,pin).slice(-MAX_PINS))
    this.updateHud()
    this.pushState()
  }

  private pushHudUpdate(): void {
    if (!this.hud || this.hud.win.isDestroyed()) return
    const payload: HudUpdatePayload = {
      pins: this.pinsStore.value,
      hudOn: this.uiStore.value.hudOn,
      hud: this.settings.hud,
      accent: this.settings.accent,
      activeKey: this.uiStore.value.activeKey,
      builds: pinnedBuildSheets(this.pinsStore.value, (key,variant)=>
        this.library.entry(key)?.hasBuild ? this.sheet(key,variant) : null
      ),
      sessionLoot: this.activeLoot()
    }
    this.hud?.send('p:hud:update', payload)
  }

  /* ---------------------------------------------------------------- */
  /* Embedded Maxroll PoE 2 Web Panes                                  */
  /* ---------------------------------------------------------------- */

  private pane(which: Which): WebPane {
    let p = this.panes.get(which)
    if (p) return p
    const ses = session.fromPartition('persist:maxroll-poe2')
    if (!this.sessionLocked) {
      ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'clipboard-sanitized-write'))
      ses.setPermissionCheckHandler((_wc, perm) => perm === 'clipboard-sanitized-write')
      installBlocker(ses, () => this.settings.blockAds)
      this.sessionLocked = true
    }
    p = new WebPane(which, ses, { compact: which === 'guide', adFree: () => this.settings.blockAds })
    p.on('state', (st: WebState) => this.push('web', st))
    p.on('gamedata', (kind: Poe2GameDataKind, json: unknown) => {
      if (!this.gamedata.ingest(kind, json)) return
      this.gameDataUpdatedAt = Math.max(Date.now(), (this.gameDataUpdatedAt ?? 0) + 1)
      this.gameDataSource = 'page'
      this.sheetCache.clear()
      this.treeCache.clear()
      this.referenceCache = null
      this.pushCompanionUpdate()
      this.pushState()
    })
    p.on('planner', (id: string, json: unknown) => {
      this.plannerCache.set(id, json)
      const matching = this.library.docsByPlannerId(id)
      let changed = false
      for (const existing of matching) {
        const merged = attachPlannerToGuide(existing, json, Date.now())
        if (merged !== existing) {
          this.library.capture(merged)
          changed = true
        }
      }
      if (changed) {
        this.sheetCache.clear()
        this.treeCache.clear()
        this.pushCompanionUpdate()
        this.pushState()
      }
    })
    p.on('guide', (doc: GuideDoc) => this.onCapturedGuide(doc, which))
    p.on('scroll', (y: number) => {
      const key = p!.state().pageKey
      if (which === 'guide' && key && this.library.has(key)) {
        this.library.patch(key, { scrollY: y })
      }
    })
    p.on('pin-text', (text: string) => {
      this.addPin({
        id: `t${Date.now()}`,
        kind: 'text',
        title: p!.state().title.split('|')[0].trim() || 'Note',
        body: text.slice(0, 600),
        guideKey: p!.state().pageKey
      })
    })
    p.on('keyboard', (want: boolean) =>
      want ? this.takeKeyboard('pane', p!.wc) : this.releaseKeyboard(true, 'pane')
    )
    p.on('navigated', () => this.releaseKeyboard(true, 'pane'))
    p.on('menu', (open: boolean) => {
      if (open) {
        if (!this.keyboardHeld) this.takeKeyboard('menu', p!.wc)
        return
      }
      setTimeout(() => this.releaseKeyboard(true, 'menu'), 150)
    })
    p.on('shortcut', (name: string) => this.onPaneShortcut(name))
    p.on('external', (url: string) => {
      let host = url
      try {
        host = new URL(url).hostname
      } catch {
        /* keep url */
      }
      this.toast({
        id: 'external',
        text: `That link leaves Maxroll (${host}).`,
        action: { label: 'Open in browser', invoke: 'app:openExternal', args: [url] },
        ttlMs: 6000
      })
    })
    p.on('sleep', (snapshot: import('./web/pane').SleepingPage) => {
      if (!p || this.panes.get(which) !== p || p.isAttached()) return
      this.sleepingPages.set(which, snapshot)
      this.panes.delete(which)
      p.destroy()
    })
    this.panes.set(which, p)
    const sleeping = this.sleepingPages.get(which)
    if (sleeping) {
      this.sleepingPages.delete(which)
      p.restore(sleeping)
    } else if (which === 'browse') p.load(MAXROLL_POE2_HOME)
    return p
  }

  private onCapturedGuide(rawDoc: GuideDoc, which: Which): void {
    let doc = rawDoc
    if (doc.plannerId && !doc.profile && this.plannerCache.has(doc.plannerId)) {
      doc = attachPlannerToGuide(doc, this.plannerCache.get(doc.plannerId), Date.now())
    }

    const wanted = this.pendingAdds.has(doc.key) || (this.pendingLoad?.key === doc.key && which === 'guide')
    if (wanted) {
      this.pendingAdds.delete(doc.key)
      if (this.pendingLoad?.key === doc.key) {
        clearTimeout(this.pendingLoad.timer)
        this.pendingLoad = null
      }
      this.library.add(doc)
      this.sheetCache.clear()
      this.treeCache.clear()
      this.uiStore.update((u) => ({ ...u, activeKey: doc.key, tab: doc.profile ? 'build' : 'guide' }))
      this.toast({ id: `add-${doc.key}`, text: `Added ${doc.title} to your Grimoire`, tone: 'good' })
      this.pushCompanionUpdate()
      this.pushState()
      return
    }

    const res = this.library.capture(doc)
    if (res.updated) {
      this.sheetCache.clear()
      this.treeCache.clear()
      this.pushCompanionUpdate()
      this.pushState()
    }
  }

  private onPaneShortcut(name: string): void {
    if (name === 'escape') {
      if (this.codex.currentMode === 'overlay') this.hideCodex(true)
      return
    }
    this.codex.win.webContents.focus()
    if (name === 'palette') this.command({ type: 'palette' })
    else if (name.startsWith('tab:')) this.setTab(name.slice(4) as Tab)
  }

  private startPendingLoad(key: string): void {
    if (this.pendingLoad) clearTimeout(this.pendingLoad.timer)
    const timer = setTimeout(() => {
      if (this.pendingLoad?.key !== key) return
      this.pendingLoad = null
      this.pendingAdds.delete(key)
      this.toast({
        id: 'add-fail',
        text: "Couldn't capture a PoE 2 build from that page. Open it in the Maxroll tab and try again.",
        tone: 'bad',
        ttlMs: 6000
      })
      this.pushState()
    }, 25000)
    this.pendingLoad = { key, at: Date.now(), timer }
  }

  /* ---------------------------------------------------------------- */
  /* Navigation, Library & Global Lookup                               */
  /* ---------------------------------------------------------------- */

  private setTab(tab: Tab): void {
    if (this.uiStore.value.tab === tab) return
    this.uiStore.update((u) => ({ ...u, tab }))
    if (tab === 'guide') {
      const key = this.uiStore.value.activeKey
      const entry = key ? this.library.entry(key) : undefined
      if (entry?.url && this.guideSyncedKey !== entry.key) {
        this.guideSyncedKey = entry.key
        this.pane('guide').load(entry.url, { scrollY: entry.scrollY })
      }
    }
    this.pushState()
  }

  private openGuide(key: string, tab?: Tab, subTab?: BuildSubTab): void {
    const entry = this.library.entry(key)
    if (!entry) return
    const nextTab: Tab = tab ?? (entry.hasBuild ? 'build' : 'guide')
    this.uiStore.update((u) => ({
      ...u,
      activeKey: key,
      tab: nextTab,
      ...(subTab ? { buildSubTab: subTab } : {})
    }))
    if (nextTab === 'guide' && entry.url && this.guideSyncedKey !== key) {
      this.guideSyncedKey = key
      this.pane('guide').load(entry.url, { scrollY: entry.scrollY })
    }
    this.pushState()
  }

  private async addUrl(rawUrl: string): Promise<AddResult> {
    const trimmed = plannerLink(rawUrl)??normalizeMaxrollUrlInput(rawUrl)
    const parsed = parseMaxrollPoe2Url(trimmed)
    if (!parsed || parsed.kind === 'other') {
      return {
        ok: false,
        error: 'Paste a Maxroll Path of Exile 2 build guide or planner link (maxroll.gg/poe2/...).'
      }
    }
    const key = parsed.kind === 'guide' ? `guide:${parsed.slug}` : `planner:${parsed.id}`
    if (this.library.has(key)) {
      if(parsed.kind==='planner'&&parsed.variant!==undefined){
        const selected=this.library.entry(key)?.variants[parsed.variant]
        if(selected)this.library.setVariant(key,selected.index)
      }
      this.openGuide(key)
      return { ok: true, key }
    }

    const seen = this.library.seenDoc(key)
    if (seen) {
      const added=this.library.add(seen)
      if(parsed.kind==='planner'&&parsed.variant!==undefined&&added.variants[parsed.variant])this.library.setVariant(key,added.variants[parsed.variant].index)
      this.openGuide(key, seen.profile ? 'build' : 'guide')
      this.toast({ id: `add-${key}`, text: `Added ${seen.title} to your Grimoire`, tone: 'good' })
      return { ok: true, key }
    }

    if (this.settings.importer) {
      try {
        const doc = await new Importer(fetch).importUrl(trimmed)
        this.library.add(doc)
        this.sheetCache.clear()
        this.treeCache.clear()
        this.openGuide(doc.key, doc.profile ? 'build' : 'guide')
        this.toast({ id: `add-${doc.key}`, text: `Imported ${doc.title}`, tone: 'good' })
        return { ok: true, key: doc.key }
      } catch (err) {
        return { ok: false, error: (err as Error).message }
      }
    }

    this.pendingAdds.add(key)
    this.startPendingLoad(key)
    this.guideSyncedKey = key
    this.uiStore.update((u) => ({ ...u, tab: 'guide', activeKey: key }))
    this.pane('guide').load(trimmed)
    this.pushState()
    return { ok: true, key, pending: true }
  }

  private refreshGameData(opts?: { silent?: boolean }): Promise<AddResult> {
    if (this.refreshGameDataPromise) return this.refreshGameDataPromise
    const silent = opts?.silent === true
    const wasLegacy = this.gamedata.hasLegacyGameData()

    const run = async (): Promise<AddResult> => {
      try {
        const fetched = await new Importer(fetch).fetchGameData()
        let count = 0
        for (const kind of GAME_DATA_KINDS) {
          if (fetched[kind] !== undefined && this.gamedata.ingest(kind, fetched[kind], { force: true })) {
            count++
          }
        }
        this.gameDataUpdatedAt = Math.max(Date.now(), (this.gameDataUpdatedAt ?? 0) + 1)
        this.gameDataSource = 'import'
        this.sheetCache.clear()
        this.treeCache.clear()
        this.referenceCache = null
        this.pushCompanionUpdate()
        this.pushState()
        if (!silent) {
          this.toast({
            id: 'gamedata',
            text: `Updated PoE 2 game data (${count} files).`,
            tone: 'good'
          })
        } else if (wasLegacy && count > 0 && this.codex?.isVisible()) {
          this.toast({
            id: 'gamedata',
            text: 'Updated PoE 2 game data and skill icons.',
            tone: 'good'
          })
        }
        return { ok: true, key: fetched.version }
      } catch (err) {
        const msg = (err as Error).message || "Couldn't refresh PoE 2 game data."
        if (!silent) {
          this.toast({ id: 'gamedata', text: msg, tone: 'bad' })
        }
        return { ok: false, error: msg }
      } finally {
        this.refreshGameDataPromise = null
      }
    }

    this.refreshGameDataPromise = run()
    return this.refreshGameDataPromise
  }

  private getReferenceCatalog(): ReferenceCatalog {
    const version = this.gameDataUpdatedAt ?? 0
    if (this.referenceCache && this.referenceCache.version === version) {
      return this.referenceCache.catalog
    }
    const catalog = buildReferenceCatalog(
      this.gamedata.get('data'),
      this.gamedata.get('tree'),
      this.gamedata.lookup()
    )
    this.referenceCache = { version, catalog }
    return catalog
  }

  private lookup(query: string): LookupResult[] {
    const q = query.trim().toLowerCase()
    const results: LookupResult[] = []
    const seen = new Set<string>()
    const add = (r: LookupResult): void => {
      const k = `${r.kind}:${r.id.toLowerCase()}`
      if (seen.has(k)) return
      seen.add(k)
      results.push(r)
    }

    // 1. Saved builds
    for (const entry of this.library.list()) {
      const name = entry.customName?.trim() || entry.title
      const tags = Array.isArray(entry.tags) ? entry.tags : []
      const hay = `${name} ${entry.className ?? ''} ${entry.ascendancy ?? ''} ${tags.join(' ')}`.toLowerCase()
      if (!q || hay.includes(q)) {
        add({
          kind: 'build',
          id: entry.key,
          name,
          subtitle: [entry.ascendancy ?? entry.className, entry.patch].filter(Boolean).join(' · '),
          guideKey: entry.key
        })
      }
    }

    // 2. Active / followed build sheet items, gems, runes, anoints, notables, keystones
    const ctx = this.currentBuildContext()
    if (ctx && q) {
      const { entry, sheet } = ctx
      const activeStep = validManualStep(entry,sheet.variantIndex,sheet.skillSteps.length) ?? selectSkillStepForLevel(sheet.skillSteps, this.characterStore.value.level)
      const steps = sheet.skillSteps.slice()
      if (activeStep>0 && steps[activeStep]) steps.unshift(...steps.splice(activeStep,1))
      for (const step of steps) {
        for (const group of step.groups) {
          if (group.active.name.toLowerCase().includes(q)) {
            add({
              kind: 'skill',
              id: group.active.id,
              name: group.active.name,
              attribute: group.active.attribute,
              icon: group.active.icon,
              subtitle: `${step.name} · ${sheet.title}`,
              guideKey: entry.key
            })
          }
          for (const sup of group.supports) {
            if (sup.name.toLowerCase().includes(q)) {
              add({
                kind: 'support',
                id: sup.id,
                name: sup.name,
                attribute: sup.attribute,
                icon: sup.icon,
                subtitle: `Linked to ${group.active.name}`,
                guideKey: entry.key
              })
            }
          }
        }
      }

      for (const item of sheet.gear) {
        if (item.name.toLowerCase().includes(q) || (item.baseType ?? '').toLowerCase().includes(q)) {
          add({
            kind: item.rarity === 'unique' ? 'unique' : 'item',
            id: `${item.slot}:${item.name}`,
            slot:item.slot,
            name: item.name,
            rarity: item.rarity,
            icon: item.icon,
            subtitle: `${item.slotLabel}${item.baseType ? ` · ${item.baseType}` : ''}`,
            guideKey: entry.key
          })
        }
        for (const rune of item.runes) {
          if (rune.name.toLowerCase().includes(q)) {
            add({
              kind: 'rune',
              id: rune.id,
              name: rune.name,
              slot:item.slot,
              icon: rune.icon,
              subtitle: rune.effect ?? `Socketed in ${item.slotLabel}`,
              guideKey: entry.key
            })
          }
        }
        if (item.anoint && item.anoint.passiveName.toLowerCase().includes(q)) {
          add({
            kind: 'anoint',
            id: String(item.anoint.passiveId || item.anoint.passiveName),
            name: item.anoint.passiveName,
            slot:item.slot,
            subtitle: item.anoint.emotions.join(' + ') || 'Amulet Anoint',
            guideKey: entry.key
          })
        }
      }

      for (const ks of sheet.passivesSummary.keystones) {
        if (ks.toLowerCase().includes(q)) {
          add({ kind: 'keystone', id: ks, name: ks, subtitle: `Keystone · ${sheet.title}`, guideKey: entry.key })
        }
      }
      for (const nt of sheet.passivesSummary.notables) {
        if (nt.toLowerCase().includes(q)) {
          add({ kind: 'notable', id: nt, name: nt, subtitle: `Notable · ${sheet.title}`, guideKey: entry.key })
        }
      }
    }

    // 3. Cached PoE 2 game data (uniques & passive notables/keystones)
    if (q && results.length < 16) {
      const uniques = this.gamedata.get('uniques')
      if (uniques && typeof uniques === 'object') {
        const list = Array.isArray(uniques)
          ? uniques
          : Object.values(uniques as Record<string, unknown>)
        for (const raw of list) {
          if (results.length >= 16) break
          if (!raw || typeof raw !== 'object') continue
          const obj = raw as Record<string, unknown>
          const name = typeof obj.name === 'string' ? obj.name : ''
          if (!name || !name.toLowerCase().includes(q)) continue
          add({
            kind: 'unique',
            id: typeof obj.id === 'string' ? obj.id : name,
            name,
            rarity: 'unique',
            subtitle: typeof obj.base === 'string' ? obj.base : 'Unique Item'
          })
        }
      }
    }

    return results.slice(0, 16)
  }

  /* ---------------------------------------------------------------- */
  /* State Snapshot, Displays & IPC Plumbing                           */
  /* ---------------------------------------------------------------- */

  private displays(): DisplayInfo[] {
    const gameId = this.game.gameRect ? gameDisplay(this.game.gameRect).id : undefined
    const primary = screen.getPrimaryDisplay().id
    return screen.getAllDisplays().map((d, i) => {
      const px = screen.dipToScreenRect(null, d.bounds)
      return {
        id: String(d.id),
        label: d.label || `Display ${i + 1}`,
        width: snapRes(px.width),
        height: snapRes(px.height),
        scale: d.scaleFactor,
        primary: d.id === primary,
        hasGame: d.id === gameId
      }
    })
  }

  state(): AppState {
    const ui = this.uiStore.value
    const kinds = this.gamedata.status()
    const ready = Object.values(kinds).some(Boolean)
    const gameRectDip =
      this.game.gameRect && this.game.gameRect.width > 0
        ? screen.screenToDipRect(null, this.game.gameRect)
        : undefined
    const gameStatus: GameStatus = {
      running: this.game.running,
      foreground: this.game.foreground,
      cloud:this.game.cloud,
      ...(gameRectDip ? { rect: gameRectDip } : {})
    }

    return {
      settings: this.settings,
      library: this.library.list(),
      fullscreen: this.codex?.fullscreen ?? false,
      recentChecks: this.recentChecks,
      journey: this.settings.geForceNow?undefined:this.journey.snapshot(),
      sessionLoot: this.activeLoot(),
      activeKey: ui.activeKey,
      tab: ui.tab,
      buildSubTab: ui.buildSubTab,
      game: gameStatus,
      codexVisible: this.codex?.isVisible() ?? false,
      codexFocused: this.codexFocused,
      passiveFocus: this.codex?.isPassive ?? false,
      keyboardHeld: this.keyboardOwner ?? undefined,
      peek: this.peekShown,
      pins: this.pinsStore.value,
      hudOn: ui.hudOn,
      gameData: {
        ready,
        kinds,
        outdated: this.gamedata.hasLegacyGameData(),
        ...(this.gameDataUpdatedAt ? { updatedAt: this.gameDataUpdatedAt } : {}),
        ...(this.gameDataSource ? { source: this.gameDataSource } : {})
      },
      hotkeyErrors: this.hotkeyErrors,
      ee2: this.ee2Status,
      inlayStatus: this.inlays?.status,
      companion: this.buildCompanionState(),
      ...(this.activeBubble ? { bubble: this.activeBubble } : {}),
      displays: this.displays(),
      appVersion: app.getVersion(),
      ...(this.updater ? { update: this.updater.getPublicState() } : {}),

      character: this.characterStore.value,
      following: this.resolveFollowing(),
      wide: this.codex?.isWide ?? false
    }
  }

  pushState(then?: () => void): void {
    if (then) this.afterState.push(then)
    if (this.stateQueued) return
    this.stateQueued = true
    queueMicrotask(() => {
      this.stateQueued = false
      this.settleWide()
      this.settleFollowing()
      const shots = isShots()
      const codex = shots || this.codex.isVisible()
      const targets = deliveries({
        codex, hud: shots || !!this.hud?.visible,
        companion: shots || this.companionVisible,
        bubble: shots || !!this.activeBubble
      }, this.dockWasOpen, this.afterState.length > 0)
      this.dockWasOpen = codex
      if (!targets) return
      const snapshot = this.state()
      if (targets.codex) this.codex.send('p:state', snapshot)
      if (targets.hud || targets.companion || targets.bubble) {
        const panel = panelState(snapshot)
        if (targets.companion) this.companion?.send('p:state', panel)
        if (targets.hud) {
          this.hud?.send('p:state', panel)
          this.pushHudUpdate()
        }
        if (targets.bubble) this.bubble?.send('p:state', itemState(snapshot, panel))
      }
      for (const fn of this.afterState.splice(0)) fn()
    })
  }

  private settleWide(): void {
    if (!this.codex || this.codex.win.isDestroyed() || !this.codex.isWide) return
    const shown = isShots() || this.codex.isVisible()
    if (!shown || this.uiStore.value.tab !== 'build' || this.codex.currentMode !== 'overlay') {
      this.codex.setWide(false, this.settings, this.game.gameRect)
    }
  }

  private setWide(on: boolean): void {
    if (
      on &&
      (this.uiStore.value.tab !== 'build' || (!isShots() && (!this.codex.isVisible() || this.hiding)))
    ) {
      return
    }
    if (this.codex.setWide(on, this.settings, this.game.gameRect)) this.pushState()
  }

  private settleFollowing(): void {
    if (this.resolveFollowing()) return
    const next = reconcileFollowing(
      this.characterStore.value,
      this.library.list(),
      this.uiStore.value.activeKey
    )
    if (!next.changed) return
    this.characterStore.update((cur) => {
      const updated: Character = { ...cur }
      if (next.followingKey !== undefined) {
        updated.followingKey = next.followingKey
        updated.followingVariant = next.followingVariant
      } else {
        delete updated.followingKey
        delete updated.followingVariant
      }
      return updated
    })
  }

  private refreshActiveEquipmentBubble(char: Character): void {
    if (this.activeBubble?.kind !== 'equipment') return
    const ctx = this.currentBuildContext()
    const verdict = evaluateItemVerdict(this.activeBubble.verdict.item, ctx?.sheet, {
      recorded: this.activeBubble.verdict,
      character: char,
      equipped: char.equipped
    })
    this.activeBubble = { ...this.activeBubble, verdict }
    this.bubble?.send('p:bubble:update', this.activeBubble)
  }

  private push<K extends keyof Pushes>(channel: K, payload: Pushes[K]): void {
    this.codex?.send('p:' + channel, payload)
  }

  private command(cmd: UiCommand): void {
    this.push('command', cmd)
  }

  toast(t: Toast): void {
    this.push('toast', t)
  }

  private isAuthorizedSender(sender: Electron.WebContents, name: InvokeName): boolean {
    if (this.codex && !this.codex.win.isDestroyed() && sender === this.codex.win.webContents) {
      return true
    }
    if (this.hud && !this.hud.win.isDestroyed() && sender === this.hud.win.webContents) {
      return (
        name === 'state:get' ||
        name === 'hud:lock' ||
        name === 'build:tree' ||
        (name === 'library:marker' && !this.settings.hud.locked) ||
        name === 'economy:explore' ||
        name === 'hud:toggle' ||
        name === 'hud:height' ||
        name === 'pins:set' ||
        name === 'pins:add' ||
        name === 'openBuildSection' ||
        name === 'ui:toggle'
      )
    }
    if (this.companion && !this.companion.win.isDestroyed() && sender === this.companion.win.webContents) {
      return (
        name === 'state:get' ||
        name === 'companion:toggle' ||
        name === 'companion:close' ||
        name === 'build:get' ||
        name === 'app:copy' ||
        name === 'companion:setStep' ||
        name === 'companion:setMode' ||
        name === 'companion:size' ||
        name === 'inlay:toggle' ||
        name === 'toggleGemChecked' ||
        name === 'openBuildSection' ||
        name === 'build:tree' ||
        name === 'library:marker' ||
        name === 'library:skillStep'
      )
    }
    if (this.bubble && !this.bubble.win.isDestroyed() && sender === this.bubble.win.webContents) {
      return (
        name === 'state:get' ||
        name === 'bubble:size' ||
        name === 'economy:explore' ||
        name === 'checks:exchange' ||
        name === 'checks:open' ||
        name === 'checks:craft' ||
        name === 'checks:hold' ||
        name === 'dismissBubble' ||
        name === 'equipCopiedItem' ||
        name === 'toggleGemChecked' ||
        name === 'openBuildSection' ||
        name === 'journey:logDrop'
      )
    }
    return false
  }

  private handle<K extends InvokeName>(
    name: K,
    fn: (...args: Parameters<Invokes[K]>) => ReturnType<Invokes[K]> | Promise<ReturnType<Invokes[K]>>
  ): void {
    ipcMain.handle('g:' + name, (e, ...args) => {
      if (!this.isAuthorizedSender(e.sender, name) || !isOwnRendererUrl(e.senderFrame?.url ?? '')) {
        throw new Error('forbidden')
      }
      if (name === 'state:get' && e.sender !== this.codex.win.webContents) {
        if (e.sender === this.hud?.win.webContents) {
          this.pushHudUpdate()
          this.hud.send('p:hudRoom', this.hud.room)
        }
        const snapshot = this.state()
        const panel = panelState(snapshot)
        return e.sender === this.bubble?.win.webContents ? itemState(snapshot, panel) : panel
      }
      return fn(...(args as Parameters<Invokes[K]>))
    })
  }

  private registerIpc(): void {
    this.handle('state:get', () => this.state())
    this.handle('ui:tab', (tab) => this.setTab(tab))
    this.handle('ui:fullscreen', (on)=>this.setFullscreen(Boolean(on)))
    this.handle('economy:exchange', request=>this.exchange.compare(request,this.gamedata.lookup()))
    this.handle('economy:explore', async request=>{
      const result=await (this.inlays?.market ?? this.offlineMarket).explore(request)
      const lookup=this.gamedata.lookup()
      return {...result,rows:result.rows.map(row=>({...row,icon:lookup.itemBase(row.base || row.name).icon}))}
    })
    this.handle('trade:open', async url=>{
      if(!officialTrade(url)) throw new Error('Invalid trade search')
      await shell.openExternal(url)
      if(this.codex.fullscreen) this.hideCodex(false)
    })
    this.handle('checks:clear',()=>{ this.recentChecks=[]; this.pushState() })
    this.handle('checks:paste', (text, league) => this.pasteItem(text, league))
    this.handle('checks:exchange',id=>{
      const check=this.activeBubble
      if(this.overlaysPaused||!check||check.id!==id||check.copied?.kind!=='currency'||check.source==='hover')return
      if (!priceTarget(check.copied)) return
      const from = priceName(check.copied), quantity = copiedStack(check.copied) ?? 1
      this.dismissBubble()
      this.setTab('market')
      this.showCodex(true)
      this.pushState(()=>this.command({type:'exchange',from,quantity}))
    })
    this.handle('checks:craft',id=>{
      const check = craftSelection(id, this.activeBubble, this.recentChecks)
      if (!check || this.overlaysPaused) return
      this.recentChecks = [check,...this.recentChecks.filter(p=>p.id!==id)].slice(0,40)
      this.dismissBubble()
      this.setTab('tools')
      this.showCodex(true)
      this.pushState(()=>this.command({type:'craft',id}))
    })
    this.handle('checks:open',id=>{
      const check = checkSelection(id, this.activeBubble, this.recentChecks)
      if (!check) return
      this.recentChecks=[check,...this.recentChecks.filter(p=>p.id!==id)].slice(0,40)
      this.dismissBubble()
      this.setTab('trade')
      this.showCodex(true)
      this.pushState(()=>this.command({type:'inspectTrade',id}))
    })
    this.handle('checks:hold',(id,held)=>{
      if(this.activeBubble?.id!==id||this.activeBubble.source==='hover')return
      if(this.bubbleTimer)clearTimeout(this.bubbleTimer)
      this.bubbleTimer=held?null:setTimeout(()=>this.dismissBubble(),this.settings.ee2.bubbleDurationMs)
    })
    this.handle('cloud:bind',enable=>{
      if(!this.watcher||!this.settings.geForceNow)return false
      if(enable===true)return this.watcher.bindGeForceNow()
      this.watcher.unbindGeForceNow()
      return true
    })
    this.handle('planner:import',async code=>{
      const plan=parseNativePlan(code)
      if(plan.passives&&!this.gamedata.get('tree'))await this.refreshGameData()
      const {doc,warnings,mappedPassives}=this.library.addNative(importNativePlan(code,this.gamedata.get('tree')))
      this.sheetCache.clear()
      this.treeCache.clear()
      this.openGuide(doc.key,'build',mappedPassives?'tree':plan.skills?'skills':'gear')
      this.toast({id:'native',text:warnings[0]||('Saved '+doc.title+' in Library'),tone:warnings.length?'bad':'good'})
      return {key:doc.key,warnings,mappedPassives}
    })
    this.handle('planner:cloud',async code=>{
      const plan=parseNativePlan(code)
      const file=await saveNativePlan(isTest()||isShots()?this.plannerDirectory:app.getPath('downloads'),plan)
      if(!isTest()&&!isShots()){
        if(this.codex.fullscreen)this.hideCodex(false)
        shell.showItemInFolder(file)
        await shell.openExternal('https://pathofexile2.com/my-account/builds/upload')
      }
      return file
    })
    this.handle('planner:local',()=>listPlans(this.plannerDirectory))
    this.handle('planner:preview',async source=>{
      const directory=this.plannerDirectory
      if('key' in source) {
        const key=source.key
        if(!/^(?:guide|planner|native|pob2):[a-z0-9_-]+$/i.test(key))throw new Error('Invalid build reference.')
        const doc=this.library.doc(key)
        if(!doc?.profile) return null
        const url=source.pageUrl?parseMaxrollPoe2Url(source.pageUrl):null
        const visible=url?.kind==='planner' && url.id===doc.plannerId ? url.variant : undefined
        const selected=visible===undefined?undefined:doc.profile.data.profiles.map((p,i)=>p.hidden?-1:i).filter(i=>i>=0)[visible]
        const requested=source.variant??selected??this.library.entry(key)?.variant??doc.defaultVariant??0
        const sheet=this.sheet(key,requested)
        if(!sheet) throw new Error('Reopen this guide on Maxroll to capture its planner.')
        const plan=makeNativePlan(doc,sheet,this.gamedata.get('tree'),this.gamedata.lookup())
        return {...plan,directory,variant:sheet.variantIndex,variants:sheet.variants,
          stages:sheet.skillSteps.map(step=>({name:step.name,minLevel:step.minLevel,maxLevel:step.maxLevel,skills:step.groups.filter(g=>g.enabled!==false).length}))}
      }
      let code:string
      if('file' in source) {
        const choice=await dialog.showOpenDialog(this.codex.win,{title:'Open a PoE 2 build',defaultPath:directory,properties:['openFile'],filters:[{name:'Build Planner',extensions:['build']}]})
        if(choice.canceled||!choice.filePaths[0])return null
        const file=choice.filePaths[0]
        if(!/\.build$/i.test(file)||(await stat(file)).size>2097152)throw new Error('Choose a .build file under 2 MiB.')
        code=await readFile(file,'utf8')
      }else if('filename' in source)code=await readPlan(directory,source.filename)
      else code=source.code
      return {...parseNativePlan(code),directory,variants:[],stages:[]}
    })
    this.handle('planner:copy',code=>clipboard.writeText(parseNativePlan(code).code))
    this.handle('planner:save',code=>saveNativePlan(this.plannerDirectory,parseNativePlan(code)))
    this.handle('planner:folder',async()=>{
      if(!existsSync(this.plannerDirectory))throw new Error('Save your first plan to create this folder.')
      const error=await shell.openPath(this.plannerDirectory)
      if(error)throw new Error(error)
      if(this.codex.fullscreen)this.hideCodex(false)
    })
    this.handle('journey:pick',async()=>{
      const result=await dialog.showOpenDialog(this.codex.win,{title:'Choose the Path of Exile 2 Client.txt log',properties:['openFile'],filters:[{name:'Game log',extensions:['txt']}]})
      return result.canceled ? null : result.filePaths[0] ?? null
    })
    this.handle('journey:reset', () => {
      this.journey.reset()
      this.clearActiveLoot()
      this.pushState()
    })
    this.handle('journey:logDrop', (name, count = 1, unitPriceEx) => {
      const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : ''
      if (!cleanName) throw new Error('Choose an item first.')
      if (!Number.isInteger(count) || count < 1 || count > 100_000) {
        throw new Error('Use a whole number between 1 and 100,000.')
      }
      if (unitPriceEx != null && (!Number.isFinite(unitPriceEx) || unitPriceEx < 0 || unitPriceEx > Number.MAX_SAFE_INTEGER / count)) {
        throw new Error('Check the price and stack size.')
      }
      if (this.activeLoot().length >= SESSION_LOOT_LIMIT || this.sessionLootStore.value.length >= SESSION_LOOT_STORE_LIMIT) {
        throw new Error('Loot log full. Remove a drop or clear a session first.')
      }
      const snap = this.journey.snapshot()
      const drop: SessionLootDrop = {
        id: 'drop-' + crypto.randomUUID(), name: cleanName, count, at: Date.now(),
        league: this.itemLeague().trim(), character: this.characterStore.value.name.trim(),
        ...(unitPriceEx != null ? { unitPriceEx } : {}),
        ...(snap.status === 'watching' && snap.enteredAt && snap.zone ? { zone: snap.zone } : {})
      }
      this.sessionLootStore.update(list => [...list, drop])
      this.pushState()
      return this.activeLoot()
    })
    this.handle('journey:removeDrop', (id) => {
      const drop = this.activeLoot().find(d => d.id === id)
      if (drop) this.sessionLootStore.update(list => list.filter(d => d !== drop))
      this.pushState()
      return this.activeLoot()
    })
    this.handle('journey:clearDrops', () => {
      this.clearActiveLoot()
      this.pushState()
      return []
    })
    this.handle('pob2:listLocal', () => listLocalPob2Builds(this.pob2Directories()))
    this.handle('pob2:import', (codeOrXml, name) => this.importPob2(codeOrXml, name))
    this.handle('pob2:importFile', async (filePath) => {
      let chosenPath: string
      if (filePath !== undefined) {
        if (!isAllowedPob2FilePath(filePath, this.pob2Directories())) {
          throw new Error('Choose a .xml build inside your Path of Building (PoE2) Builds folder.')
        }
        chosenPath = filePath
      } else {
        const dirs = this.pob2Directories()
        const defaultPath = dirs.find((d) => existsSync(d))
        const choice = await dialog.showOpenDialog(this.codex.win, {
          title: 'Import Path of Building (PoE2) build',
          ...(defaultPath ? { defaultPath } : {}),
          properties: ['openFile'],
          filters: [{ name: 'Path of Building XML', extensions: ['xml'] }]
        })
        if (choice.canceled || !choice.filePaths[0]) return null
        chosenPath = choice.filePaths[0]
        if (!/\.xml$/i.test(chosenPath) || (await stat(chosenPath)).size > MAX_POB2_XML_BYTES) {
          throw new Error('Choose a PoB2 .xml build file under 2 MiB.')
        }
      }
      const rawXml = await readFile(chosenPath, 'utf8')
      const fallbackName = basename(chosenPath).replace(/\.xml$/i, '')
      return this.importPob2(rawXml, fallbackName)
    })
    this.handle('share:exportBuild', (key) => this.exportShareBundle(key))
    this.handle('share:importBuild', () => this.importShareBundle())
    this.handle('ui:buildSubTab', (buildSubTab) => {
      this.uiStore.update((u) => ({ ...u, buildSubTab }))
      this.pushState()
    })
    this.handle('ui:keyboard', (want) =>
      want ? this.takeKeyboard('ui') : this.releaseKeyboard(true, 'ui')
    )
    this.handle('ui:pause', () => this.setOverlaysPaused(true))
    this.handle('ui:toggle', () => this.toggleCodex())
    this.handle('ui:hidden', (gen) => this.finishHide(gen))
    this.handle('ui:mode', (mode) => this.setMode(mode))
    this.handle('ui:wide', (on) => this.setWide(Boolean(on)))
    this.handle('ui:bounds', (b) => {
      if (this.codex.fullscreen || (this.codex.currentMode === 'overlay' && this.codex.isWide)) return
      if (this.codex.currentMode === 'overlay' && b.width) {
        this.settingsStore.set(
          patchSettings(this.settings, { panelWidth: Math.round(b.width), layoutPreset: 'custom' })
        )
        this.codex.redock(this.settings, this.game.gameRect)
      } else if (this.codex.currentMode === 'window') {
        this.codex.setBounds(b)
        this.settingsStore.update((st) => ({ ...st, windowBounds: this.codex.win.getBounds() }))
      }
    })
    this.handle('ui:getBounds', () => this.codex.win.getBounds())
    this.handle('ui:minimize', () => this.codex.win.minimize())
    this.handle('ui:hover', (hovered) => {
      this.hovered = Boolean(hovered)
    })

    this.handle('inlay:practice', scene => {
      const name = scene === 'weapon' ? 'Greatsword' : 'Torn Gloves'
      return practiceHint(scene, !!this.settings.geForceNow, this.gamedata.lookup().itemBase(name).icon)
    })
    let sampling = false
    this.handle('inlay:sample', async mode=>{
      const started=Date.now()
      if(sampling) return {result:'unavailable' as const,elapsed:0}
      const arg=mode==='1080'?'--sample-1080':mode==='1440'?'--sample-1440':'--self-test-viewport'
      sampling=true
      try {
        const sample=await new Promise<string>((resolve,reject)=>{
          execFile(this.readerFile(),[arg],{windowsHide:true,timeout:8000,encoding:'utf8'},(err,stdout)=>err?reject(err):resolve(stdout))
        })
        return {result:diagnostic(parseLines(sample).map(l=>l.text)),elapsed:Date.now()-started}
      } catch {
        return {result:'unavailable' as const,elapsed:Date.now()-started}
      } finally { sampling=false }
    })
    this.handle('inlay:toggle', (feature) => {
      if (feature !== 'hover' && feature !== 'prices') return
      this.settingsStore.update((s) => ({
        ...s,
        inlay: feature === 'hover' ? cycleHoverInlay(s.inlay) : { ...s.inlay, prices: !s.inlay.prices }
      }))
      if (this.activeBubble) this.dismissBubble()
      this.configureInlays()
      this.pushState()
    })

    this.handle('hunt:set', patch => {
      this.settingsStore.set(patchHunt(this.settings, patch))
      this.inlays?.clear()
      if (this.activeBubble?.source === 'hover') this.dismissBubble()
      this.pushState()
    })

    this.handle('settings:patch', (patch) => {
      const before = this.settings
      const next = patchSettings(before, patch)
      assertShortcutEdit(before, next, this.ee2Status.config, this.hotkeys)
      this.settingsStore.set(next)
      if (patch.inlay || patch.ee2 || patch.companion || patch.hud) this.prepareLiveWindows()

      if(patch.geForceNow!==undefined || patch.geForceNowBrowser!==undefined){
        this.inlays?.clear()
        this.watcher?.setGeForceNow(!!next.geForceNow, !!next.geForceNowBrowser)
      }
      if(patch.journey||patch.geForceNow!==undefined){
        if(next.journey.enabled&&!next.geForceNow) this.journey.start(next.journey.path)
        else this.journey.stop()
      }
      if (patch.uiScale !== undefined && !this.codex.win.webContents.isLoading()) {
        this.codex.win.webContents.setZoomFactor(next.uiScale)
      }
      const layoutChanged =
        patch.dock !== undefined ||
        patch.panelWidth !== undefined ||
        patch.display !== undefined ||
        patch.panelGapTop !== undefined ||
        patch.panelGapBottom !== undefined
      if (patch.panelWidth !== undefined || patch.uiScale !== undefined) {
        this.settingsStore.set({ ...this.settings, layoutPreset: 'custom' })
      }
      if (patch.mode && patch.mode !== before.mode) {
        this.codex.applyMode(next, this.game.gameRect)
      } else if (layoutChanged) {
        this.codex.redock(next, this.game.gameRect)
      }
      if (patch.mode !== undefined || patch.keepGameFocus !== undefined) {
        this.applyPassive(true)
      }
      if (patch.hud || patch.display !== undefined) {
        this.hud?.setLocked(next.hud.locked)
        this.hud?.place(next, this.game.gameRect)
      }
      if (patch.inlay) {
        if(this.activeBubble) this.dismissBubble()
        this.configureInlays()
      }
      if (patch.companion || patch.inlay || patch.display !== undefined) {
        this.companion?.configure(next, this.game.gameRect)
        this.panelWatcher?.updateConfig({
          enabled: next.companion.enabled,
          skillsKey: next.companion.skillsKey,
          passivesKey: next.companion.passivesKey,
          autoCloseOnEsc: next.companion.autoCloseOnEsc,
          chatSafe: next.companion.chatSafe
        })
        if (!next.companion.enabled && this.companionVisible) this.closeCompanion()
      }
      if (patch.ee2) {
        if (
          patch.ee2.enabled !== undefined ||
          patch.ee2.customConfigPath !== undefined
        ) {
          this.syncEe2Config()
          this.watchEe2ConfigFile()
        }
        this.syncClipboardWatcher()
      }
      if (
        patch.fadeWhilePlaying !== undefined ||
        patch.mode !== undefined ||
        patch.peek !== undefined ||
        patch.peekKey !== undefined ||
        patch.peekOpacity !== undefined
      ) {
        this.updateFade()
      }
      if (patch.peek !== undefined) this.syncTray()
      if (patch.updates?.autoCheck !== undefined && !isTest() && !isShots()) {
        this.updater?.setAutoCheck(next.updates.autoCheck)
      }
      if (patch.hotkeys || patch.hotkeysOnlyInGame !== undefined) {
        this.updateHotkeys()
      }
      if (patch.startWithWindows !== undefined) {
        this.applyLoginItem()
      }
      this.updateHud()
      this.pushState()
      return this.settings
    })

    this.handle('layout:apply', (preset) => this.applyLayout(preset))

    this.handle('library:addUrl', (url) => this.addUrl(url))
    this.handle('library:addCurrent', (which) => {
      const st = this.pane(which).state()
      if (!st.pageKey) return { ok: false, error: 'Open a Maxroll PoE 2 build guide or planner first.' }
      if (this.library.has(st.pageKey)) return { ok: true, key: st.pageKey }
      const doc = this.library.seenDoc(st.pageKey)
      if (!doc) {
        this.pendingAdds.add(st.pageKey)
        return { ok: true, key: st.pageKey, pending: true }
      }
      this.library.add(doc)
      this.uiStore.update((u) => ({ ...u, activeKey: doc.key }))
      this.toast({ id: `add-${doc.key}`, text: `Added ${doc.title} to your Grimoire`, tone: 'good' })
      this.pushCompanionUpdate()
      this.pushState()
      return { ok: true, key: doc.key }
    })
    this.handle('library:open', (key, opts) => this.openGuide(key, opts?.tab, opts?.subTab))
    this.handle('library:openSection', (key, match) => {
      this.openGuide(key, 'guide')
      this.pane('guide').scrollToMatch(match)
    })
    this.handle('library:remove', (key) => {
      const removed = this.library.remove(key)
      if (!removed) return
      const droppedPins = this.pinsStore.value.filter(
        (p) => 'guideKey' in p && p.guideKey === key && p.kind !== 'text'
      )
      const { followingKey, followingVariant } = this.characterStore.value
      this.lastRemoved = {
        removed, pins: droppedPins, wasActive: this.uiStore.value.activeKey === key,
        follow: followingKey === key ? { key, variant: followingVariant } : undefined
      }
      if (this.lastRemoved.wasActive) {
        this.uiStore.update((u) => ({ ...u, activeKey: undefined }))
      }
      this.pinsStore.update((pins) =>
        pins.filter((p) => !('guideKey' in p) || p.guideKey !== key || p.kind === 'text')
      )
      this.toast({
        id: 'removed',
        text: `Removed ${removed.entry.customName ?? removed.entry.title}`,
        action: { label: 'Undo', invoke: 'library:undoRemove' },
        ttlMs: 7000
      })
      this.settleFollowing()
      this.updateHud()
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('library:undoRemove', () => {
      if (!this.lastRemoved) return
      const { removed, wasActive, follow } = this.lastRemoved
      this.library.restore(removed)
      if (wasActive && !this.uiStore.value.activeKey) {
        this.uiStore.update(u => ({ ...u, activeKey: removed.entry.key }))
      }
      if (follow) {
        this.characterStore.update(c => ({
          ...c, followingKey: follow.key, followingVariant: follow.variant
        }))
      }
      if (this.lastRemoved.pins.length > 0) {
        const restorePins = this.lastRemoved.pins
        this.pinsStore.update((cur) => [...cur, ...restorePins].slice(-MAX_PINS))
      }
      this.lastRemoved = null
      this.updateHud()
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('library:rename', (key, name) => {
      this.library.patch(key, { customName: name })
      this.pushState()
    })
    this.handle('library:reorder', (keys) => {
      this.library.reorder(keys)
      this.pushState()
    })
    this.handle('library:variant', (key, variantIndex) => {
      this.library.setVariant(key, variantIndex)
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('library:marker',(key,variant,id,ascendancy=false,visit)=>{
      const entry=this.library.entry(key)
      if(!entry||!Number.isInteger(variant)||!entry.variants.some(v=>v.index===variant))return
      const field=ascendancy?'ascendancyMarkers':'passiveMarkers'
      const passiveMarkers={...entry[field]}
      if(id===null)delete passiveMarkers[variant]
      else {
        const tree=this.passiveTree(key,variant)
        const marker=visit===undefined ? id : {id,visit}
        if(!tree || !Number.isSafeInteger(id) || !passiveRoute(tree,1,0,marker,undefined,ascendancy?'ascendancy':'main').confirmed)return
        passiveMarkers[variant]=marker
      }
      this.library.patch(key,{[field]:passiveMarkers})
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('library:points',(key,bonus)=>{
      if(!this.library.has(key)||!Number.isInteger(bonus))return
      this.library.patch(key,{passiveBonus:Math.max(-99,Math.min(80,bonus))})
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('library:skillStep', (key, stepIndex,variant) => {
      // Manual HUD pins keep their step even when the guide returns to level matching.
      this.library.setSkillStep(key, stepIndex,variant)
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('library:follow', (key, variantIndex) => {
      const entry = this.library.entry(key)
      if (!entry || !entry.hasBuild) return
      if (this.lastRemoved) delete this.lastRemoved.follow
      this.characterStore.update((c) => ({
        ...c,
        followingKey: key,
        followingVariant: Math.max(0, Math.trunc(variantIndex))
      }))
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('library:toggleGear', (key, variantIndex, slot, checked, target) => {
      this.library.toggleGear(key, variantIndex, slot, checked, target)
      this.pushState()
    })
    this.handle('library:toggleQuest', (key, questId, checked) => {
      this.library.toggleQuest(key, questId, checked)
      this.pushState()
    })
    this.handle('library:notes', (key, text) => {
      this.library.patch(key, { notes: text.slice(0, 4000) })
      this.pushState()
    })
    this.handle('library:refresh', async (key) => {
      if(key.startsWith('native:'))return {ok:false,error:'To update a local plan, choose its .build file again.'}
      if(key.startsWith('pob2:'))return {ok:false,error:'Re-import the PoB2 share code or XML file to update this build.'}
      const entry = this.library.entry(key)
      if (!entry) return { ok: false, error: 'That build is no longer in your Grimoire.' }
      if (this.settings.importer) {
        try {
          const doc = await new Importer(fetch).importUrl(entry.url)
          this.library.add(doc)
          this.sheetCache.clear()
          this.treeCache.clear()
          this.pushCompanionUpdate()
          this.pushState()
          return { ok: true, key }
        } catch (err) {
          return { ok: false, error: (err as Error).message }
        }
      }
      this.pane('guide').load(entry.url)
      this.guideSyncedKey = key
      this.uiStore.update((u) => ({ ...u, tab: 'guide', activeKey: key }))
      this.pushState()
      return { ok: true, key, pending: true }
    })
    this.handle('library:export', records => this.exportLibrary(records))
    this.handle('library:import', () => this.importLibrary())
    this.handle('library:restore', (token, choices) => this.restoreLibrary(token, choices))
    this.handle('library:cancelRestore', token => {
      if (this.pendingRestore?.preview.token === token) this.pendingRestore = undefined
    })

    this.handle('toggleGemChecked', (key, gemKey, checked) => {
      this.library.toggleGemChecked(key, gemKey, checked)
      this.pushCompanionUpdate()
      // Refresh active gem advisor bubble immediately when checking off gems.
      if (this.activeBubble?.kind === 'gem' && this.lastBubbleGem) {
        const ctx = this.currentBuildContext()
        if (ctx && ctx.entry.key === key) {
          const advice = adviseForGem(this.lastBubbleGem.entry, ctx.sheet, {
            characterLevel: this.characterStore.value.level,
            stepIndex: validManualStep(ctx.entry,ctx.sheet.variantIndex,ctx.sheet.skillSteps.length),
            variantIndex: ctx.sheet.variantIndex,
            checkedGems: ctx.entry.checkedGems,
            lookup: this.gamedata.lookup()
          })
          this.activeBubble = { ...this.activeBubble, advice }
          this.bubble?.send('p:bubble:update', this.activeBubble)
        }
      }
      this.pushState()
    })

    this.handle('equipCopiedItem', (slot, checkId) => {
      const active=this.activeBubble
      if(active?.kind!=='equipment'||checkId!==active.id||this.equippedCheckId===checkId)
        throw new Error('Copy the item again before changing My Gear.')
      const item=active.verdict.item
      const character=this.characterStore.value
      const current=evaluateItemVerdict(item,this.currentBuildContext()?.sheet,{character,equipped:character.equipped})
      if(!canEquip(current,slot))throw new Error('This slot is unavailable.')
      const next = this.characterStore.update((c) => {
        const equipped: Partial<Record<GearSlotKey, ParsedEquipment>> = { ...c.equipped, [slot]: item }
        return recomputeCharacterFromEquipped({ ...c, equipped })
      })
      this.equippedCheckId=checkId
      this.refreshActiveEquipmentBubble(next)
      this.toast({ id: `equip-${slot}`, text: `Equipped ${item.name || item.baseType} to ${slot}`, tone: 'good', ttlMs: 4000 })
      this.pushState()
      return next
    })

    this.handle('syncEe2Config', () => this.syncEe2Config())
    this.handle('dismissBubble', () => this.dismissBubble())

    this.handle('openBuildSection', (key, subTab, variant, focus) => {
      if (this.library.has(key)) {
        if (variant !== undefined) this.library.setVariant(key, variant)
        this.openGuide(key, 'build', subTab)
      } else {
        this.uiStore.update((u) => ({ ...u, tab: 'build', buildSubTab: subTab }))
      }
      this.showCodex(true)
      const cmd: UiCommand = {
        type: 'buildSubTab',
        subTab,
        key,
        focus,
        ...(variant !== undefined ? { variant } : {})
      }
      this.pushState(() => this.command(cmd))
    })

    this.handle('build:get', (key, variantIndex) => this.sheet(key, variantIndex))
    this.handle('build:tree', (key, variantIndex, stepIndex, mode) =>
      this.passiveTree(key, variantIndex, stepIndex,mode==='atlas'?'atlas':'main')
    )
    this.handle('build:diff', (key, fromVariant, toVariant) => {
      const fromSheet = this.sheet(key, fromVariant)
      const toSheet = this.sheet(key, toVariant)
      if (!fromSheet || !toSheet) return null
      try {
        return diffVariants(fromSheet, toSheet)
      } catch (err) {
        console.warn('[app] diffVariants failed:', err)
        return null
      }
    })

    this.handle('character:patch', (patch) => {
      if (this.lastRemoved && ('followingKey' in patch || 'followingVariant' in patch)) {
        delete this.lastRemoved.follow
      }
      const next = this.characterStore.update((cur) => {
        const merged = normalizeCharacter({
          ...cur,
          ...patch,
          spirit: { ...cur.spirit, ...(patch.spirit ?? {}) },
          resistances: { ...cur.resistances, ...(patch.resistances ?? {}) },
          attributes: { ...cur.attributes, ...(patch.attributes ?? {}) },
          equipped: patch.equipped ? { ...cur.equipped, ...patch.equipped } : cur.equipped,
          updatedAt: Date.now()
        })
        if (patch.playerStats && merged.playerStats) merged.statsAt = Date.now()
        else if ((cur.name && cur.name !== merged.name) || (cur.league && cur.league !== merged.league)) {
          delete merged.playerStats
          delete merged.statsAt
        }
        if (patch.spirit?.manual === false) {
          merged.spirit = recomputeCharacterFromEquipped(merged).spirit
        }
        return merged
      })
      if (patch.league !== undefined && !this.settings.inlay.league && !this.ee2Status.config?.leagueId) {
        this.configureInlays()
      }
      this.pushCompanionUpdate()
      this.pushState()
      return next
    })

    this.handle('character:unequip', (slot) => {
      const next = this.characterStore.update((c) => {
        const equipped = { ...c.equipped }
        delete equipped[slot]
        return recomputeCharacterFromEquipped({ ...c, equipped })
      })
      this.refreshActiveEquipmentBubble(next)
      this.pushState()
      return next
    })

    this.handle('companion:toggle', (mode) => this.toggleCompanion(mode))
    this.handle('companion:close', () => this.closeCompanion())
    this.handle('companion:setStep', (stepIndex) => {
      const ctx = this.currentBuildContext()
      if (!ctx) return
      const idx = Math.max(0, Math.trunc(stepIndex))
      this.library.setSkillStep(ctx.entry.key, idx,ctx.sheet.variantIndex)
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('companion:setMode', (mode) => {
      this.companionMode = mode
      if (this.companionVisible) this.panelWatcher?.setOpenMode(mode)
      this.pushCompanionUpdate()
      this.pushState()
    })
    this.handle('companion:size', (width, height) => this.companion?.setContentSize(width, height))

    this.handle('bubble:size', (width, height) => this.bubble?.setContentSize(width, height))

    this.handle('pins:set', (pins) => {
      this.pinsStore.set(Array.isArray(pins) ? pins.slice(-MAX_PINS) : [])
      this.updateHud()
      this.pushState()
    })
    this.handle('pins:add', (pin) => this.addPin(pin))
    this.handle('hud:lock', (locked) => {
      this.settingsStore.update((s) => ({ ...s, hud: { ...s.hud, locked: Boolean(locked) } }))
      this.hud?.setLocked(Boolean(locked))
      this.updateHud()
      this.pushState()
    })
    this.handle('hud:toggle', () => this.toggleHud())
    this.handle('hud:height', (h) => this.hud?.setContentHeight(h) ?? 0)

    this.handle('web:slot', (which, rect) => {
      if (!rect || (!isShots() && !this.codex.isVisible())) {
        this.panes.get(which)?.detach()
        return
      }
      const p = this.pane(which)
      for (const [w, other] of this.panes) {
        if (w !== which) other.detach()
      }
      p.attach(this.codex.win, rect)
    })
    this.handle('web:navigate', (which, url) => this.pane(which).load(url))
    this.handle('web:nav', (which, action) => this.pane(which).nav(action))
    this.handle('web:section', (which, id) => this.pane(which).scrollTo(id))
    this.handle('web:state', (which) => this.sleepingPages.get(which)?.state ?? this.pane(which).state())

    this.handle('lookup', (q) => this.lookup(q))
    this.handle('reference:get', () => this.getReferenceCatalog())
    this.handle('gamedata:refresh', () => this.refreshGameData())
    this.handle('app:copy', async (text) => {
      await clipboard.writeText(String(text).slice(0, 200000))
    })
    this.handle('app:openExternal', (url) => {
      if (/^https:\/\//i.test(url)) void shell.openExternal(url)
    })
    this.handle('updater:check', async () => {
      if (!this.updater) {
        return {
          status: 'idle',
          currentVersion: app.getVersion(),
          repo: UPDATE_REPO,
          releasesUrl: `https://github.com/${UPDATE_REPO}/releases`
        }
      }
      await this.updater.checkForUpdates({ manual: true })
      return this.updater.getPublicState()
    })
    this.handle('updater:download', async () => {
      if (!this.updater) {
        return {
          status: 'error',
          currentVersion: app.getVersion(),
          repo: UPDATE_REPO,
          releasesUrl: `https://github.com/${UPDATE_REPO}/releases`,
          error: 'Updater unavailable.'
        }
      }
      await this.updater.downloadUpdate()
      return this.updater.getPublicState()
    })
    this.handle('updater:cancel', () => {
      this.updater?.cancelDownload()
    })
    this.handle('updater:install', () => this.runUpdateInstall())
    this.handle('updater:dismiss', (version) => {
      const parsed = typeof version === 'string' ? parseSemver(version) : null
      if (!parsed) return
      const clean = parsed.join('.')
      this.settingsStore.update((s) =>
        patchSettings(s, { updates: { ...s.updates, dismissedVersion: clean } })
      )
      this.pushState()
    })
    this.handle('app:quit', () => app.quit())
  }

  /* ---------------------------------------------------------------- */
  /* PoB2 Import & Friend Share Bundles                                */
  /* ---------------------------------------------------------------- */

  private async importPob2(
    codeOrXml: string,
    name?: string
  ): Promise<{ key: string; title: string; warnings: string[]; stats: { passives: number; skills: number; items: number } }> {
    if (!this.gamedata.get('tree') || !this.gamedata.get('data')) {
      await this.refreshGameData().catch(() => undefined)
    }
    const { doc, warnings, stats } = parsePob2Xml(codeOrXml, {
      titleFallback: name,
      lookup: this.gamedata.lookup(),
      treeData: this.gamedata.get('tree')
    })
    this.library.add(doc)
    this.sheetCache.clear()
    this.treeCache.clear()
    this.openGuide(doc.key, 'build', stats.passives > 0 ? 'tree' : stats.skills > 0 ? 'skills' : 'gear')
    this.toast({
      id: `pob2-${doc.key}`,
      text: `Imported ${doc.title} (${stats.passives} passives · ${stats.skills} skills · ${stats.items} items)`,
      tone: warnings.length ? 'info' : 'good'
    })
    this.pushCompanionUpdate()
    this.pushState()
    return { key: doc.key, title: doc.title, warnings, stats }
  }

  private async exportShareBundle(key: string): Promise<AddResult> {
    const entry = this.library.entry(key)
    const doc = this.library.doc(key)
    if (!entry || !doc) {
      return { ok: false, error: 'That build is no longer in your Grimoire.' }
    }
    const { response } = await dialog.showMessageBox(this.codex.win, {
      type: 'question',
      title: 'Share one build',
      message: 'What should your friend receive?',
      detail: 'Build only includes the original plan, its authored notes and the selected variant. You can also include your display name for this build, personal notes and checked progress. Neither choice includes My Gear or your Windows settings.',
      buttons: ['Build only', 'Include notes and progress', 'Cancel'],
      defaultId: 0,
      cancelId: 2
    })
    if (response === 2) return { ok: false, error: '' }
    const includeProgress = response === 1
    const slug = shareBundleSlug((includeProgress && entry.customName) || entry.title)
    const res = await dialog.showSaveDialog(this.codex.win, {
      title: 'Export Friend Share Bundle',
      defaultPath: `${slug}.poe2grimoire.json`,
      filters: [{ name: 'PoE2Grimoire Share Bundle', extensions: ['poe2grimoire.json', 'json'] }]
    })
    if (res.canceled || !res.filePath) return { ok: false, error: '' }

    try {
      const bundle = createFriendShareBundle({
        doc,
        entry,
        accent: this.settings.accent,
        includeProgress,
        appVersion: app.getVersion()
      })
      await writeFile(res.filePath, serializeFriendShareBundle(bundle), 'utf8')
      this.toast({
        id: `share-export-${key}`,
        text: `Exported share bundle for ${entry.customName || entry.title}.`,
        tone: 'good'
      })
      return { ok: true, key: res.filePath }
    } catch (err) {
      const msg = err instanceof Error && !('code' in err) ? err.message : 'Could not save the share file at this location.'
      this.toast({ id: 'share-export', text: msg, tone: 'bad' })
      return { ok: false, error: msg }
    }
  }

  private async importShareBundle(): Promise<AddResult> {
    const res = await dialog.showOpenDialog(this.codex.win, {
      title: 'Import Friend Share Bundle',
      properties: ['openFile'],
      filters: [{ name: 'PoE2Grimoire Share Bundle', extensions: ['json', 'poe2grimoire'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, error: '' }

    try {
      const chosen = res.filePaths[0]
      if ((await stat(chosen)).size > MAX_SHARE_BUNDLE_BYTES) {
        throw new Error('Share bundle exceeds the 4 MiB safety limit.')
      }
      const raw = await readFile(chosen, 'utf8')
      const bundle = parseFriendShareBundle(raw)

      let doc = bundle.doc
      if (doc.nativeCode && !doc.profile) {
        if (!this.gamedata.get('tree')) await this.refreshGameData().catch(() => undefined)
        doc = importNativePlan(doc.nativeCode, this.gamedata.get('tree')).doc
      }

      const fileKey = (k: string) => k.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase()
      const existing = this.library.list().find(e => fileKey(e.key) === fileKey(doc.key))
      if (existing) {
        const msg = 'Already in your Library. Your local plan, notes and progress are unchanged.'
        this.toast({ id: 'share-preserved', text: msg, tone: 'info' })
        this.openGuide(existing.key, existing.hasBuild ? 'build' : 'guide')
        return { ok: false, error: msg }
      }
      this.library.add(doc)
      const p = bundle.progress
      this.library.patch(doc.key, {
        ...(p.customName !== undefined ? { customName: p.customName } : {}),
        notes: p.notes,
        variant: p.variant,
        ...(p.passiveBonus !== undefined ? { passiveBonus: p.passiveBonus } : {}),
        ...(p.passiveMarkers ? { passiveMarkers: sanitizeMarkers(p.passiveMarkers) } : {}),
        ...(p.ascendancyMarkers ? { ascendancyMarkers: sanitizeMarkers(p.ascendancyMarkers) } : {}),
        ...(p.skillStepsByVariant ? { skillStepsByVariant: p.skillStepsByVariant } : {}),
        ...(p.skillStep !== undefined ? { skillStep: p.skillStep } : {})
      })

      this.library.restoreGearChecks(doc.key, p.checkedGear)
      for (const [gk, val] of Object.entries(p.checkedGems)) {
        if (val) this.library.toggleGemChecked(doc.key, gk, true)
      }
      if (p.checkedQuests) {
        for (const [qk, val] of Object.entries(p.checkedQuests)) {
          if (val) this.library.toggleQuest(doc.key, qk, true)
        }
      }

      this.sheetCache.clear()
      this.treeCache.clear()
      this.library.migrateGearChecks((key, variant) => this.sheet(key, variant))
      this.openGuide(doc.key, doc.profile ? 'build' : 'guide')
      this.toast({
        id: `share-import-${doc.key}`,
        text: `Imported ${p.customName || doc.title} from friend share bundle.`,
        tone: 'good',
        ...(bundle.accent && bundle.accent !== this.settings.accent
          ? {
              action: {
                label: 'Apply theme',
                invoke: 'settings:patch',
                args: [{ accent: bundle.accent }]
              },
              ttlMs: 7000
            }
          : {})
      })
      this.pushCompanionUpdate()
      this.pushState()
      return { ok: true, key: doc.key }
    } catch (err) {
      const msg = err instanceof Error && !('code' in err) ? err.message : 'Could not read that friend share file.'
      this.toast({ id: 'share-import', text: msg, tone: 'bad' })
      return { ok: false, error: msg }
    }
  }

  /* ---------------------------------------------------------------- */
  /* Backup Export / Import & Shutdown                                 */
  /* ---------------------------------------------------------------- */

  private async exportLibrary(records?: PortableRecords): Promise<AddResult> {
    const res = await dialog.showSaveDialog(this.codex.win, {
      title: 'Back up your PoE2Grimoire',
      defaultPath: `PoE2Grimoire-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'PoE2Grimoire backup', extensions: ['json'] }]
    })
    if (res.canceled || !res.filePath) return { ok: false, error: '' }
    const library = this.library.list()
    const docs = library.map((e) => this.library.doc(e.key)).filter((d): d is GuideDoc => Boolean(d))
    const backup = {
      app: 'PoE2Grimoire',
      version: 2,
      records: copyRecords(records),
      exportedAt: new Date().toISOString(),
      library,
      docs,
      pins: this.pinsStore.value,
      character: this.characterStore.value,
      settings: portableSettings(this.settings)
    }
    try {
      if (docs.length !== library.length) {
        return { ok: false, error: 'Some guide files are missing. Refresh the affected builds and try again.' }
      }
      const serialized = JSON.stringify(backup)
      if (Buffer.byteLength(serialized) > 128 * 1024 * 1024) {
        return { ok: false, error: 'This library exceeds the 128 MB backup limit.' }
      }
      await writeFile(res.filePath, serialized, 'utf8')
      this.toast({ id: 'backup', text: `Backed up ${library.length} PoE 2 builds.`, tone: 'good' })
      return { ok: true, key: res.filePath }
    } catch {
      const msg = 'Couldn’t save the backup. Check the destination and try again.'
      this.toast({ id: 'backup', text: msg, tone: 'bad' })
      return { ok: false, error: msg }
    }
  }

  private pendingRestore?: {
    preview: RestorePreview
    docs: GuideDoc[]
    entries: Map<string, Partial<LibraryEntry>>
    pins: unknown
    character: unknown
    settings: Partial<Settings>
    records: PortableRecords
  }

  private async importLibrary(): Promise<PreviewResult> {
    this.pendingRestore = undefined
    const res = await dialog.showOpenDialog(this.codex.win, {
      title: 'Preview a PoE2Grimoire backup',
      properties: ['openFile'],
      filters: [{ name: 'PoE2Grimoire backup', extensions: ['json'] }]
    })
    if (res.canceled || !res.filePaths[0]) return { ok: false, error: '' }
    try {
      const path = res.filePaths[0]
      if ((await stat(path)).size > 128 * 1024 * 1024) {
        throw new Error('This backup is too large to preview safely (128 MB limit).')
      }
      const data = JSON.parse(await readFile(path, 'utf8'))
      if (!data || data.app !== 'PoE2Grimoire' || !Array.isArray(data.library) || !Array.isArray(data.docs)) {
        throw new Error("That file isn’t a PoE2Grimoire backup.")
      }
      if (data.version != null && ![1, 2].includes(data.version)) {
        throw new Error('This backup uses a different format. Check for an app update.')
      }
      if (!this.gamedata.get('tree') && data.docs.some((d: GuideDoc) => typeof d?.nativeCode === 'string')) {
        await this.refreshGameData()
      }
      const entries = new Map<string, Partial<LibraryEntry>>()
      for (const e of data.library) if (typeof e?.key === 'string') entries.set(e.key, e)
      const docs: GuideDoc[] = []
      const guides = this.library.list().map(({ key, variants }) => ({ key, variants }))
      const seen = new Set(guides.map(g => g.key))
      const fileKey = (key: string) => key.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase()
      const occupied = new Set(guides.map(g => fileKey(g.key)))
      let duplicates = 0
      for (const raw of data.docs as GuideDoc[]) {
        try {
          const doc = typeof raw?.nativeCode === 'string'
            ? importNativePlan(raw.nativeCode, this.gamedata.get('tree')).doc
            : sanitizeImportedDoc(raw)
          if (!doc || doc.key.length > 220) continue
          if (seen.has(doc.key)) { duplicates++; continue }
          if (occupied.has(fileKey(doc.key))) continue
          if (doc.profile && !Array.isArray(doc.profile.data?.profiles)) continue
          const variants = visibleVariants(doc)
          seen.add(doc.key)
          occupied.add(fileKey(doc.key))
          docs.push(doc)
          guides.push({ key: doc.key, variants })
        } catch { /* Count a malformed plan as skipped and inspect the remaining guides. */ }
      }
      const character = portableCharacter(data.character, guides)
      const settings = portableSettings(data.settings)
      const pins = restorePins(data.pins, guides, this.pinsStore.value, MAX_PINS)
      const records = copyRecords(data.records)
      const preview: RestorePreview = {
        token: crypto.randomUUID(),
        exportedAt: typeof data.exportedAt === 'string' && Number.isFinite(Date.parse(data.exportedAt))
          ? new Date(data.exportedAt).toISOString() : undefined,
        titles: docs.map(doc => doc.title), duplicates,
        skipped: data.docs.length - docs.length - duplicates,
        pins: Math.max(0, pins.length - this.pinsStore.value.length),
        records: Object.keys(records).length,
        character: character && {
          name: character.name || character.className, level: character.level,
          items: Object.keys(character.equipped).length
        },
        appearance: Object.keys(settings).length > 0
      }
      this.pendingRestore = { preview, docs, entries, pins: data.pins, character: data.character, settings, records }
      return { ok: true, preview }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof SyntaxError ? 'This backup contains invalid JSON.'
          : err instanceof Error && !('code' in err) ? err.message : 'Couldn’t read that backup.'
      }
    }
  }

  private restoreLibrary(token: string, choices: RestoreChoices): RestoreResult {
    const pending = this.pendingRestore
    if (!pending || pending.preview.token !== token) {
      return { ok: false, error: 'The preview has expired. Choose your backup again.' }
    }
    this.pendingRestore = undefined
    try {
      const { preview, docs, entries, settings, records } = pending
      const report: string[] = []
      const failures: string[] = []
      let added = 0
      // Adding prepends each guide. Keep the original order within the restored group.
      for (const doc of choices.builds ? [...docs].reverse() : []) {
        if (this.library.has(doc.key)) continue
        this.library.add(doc)
        const meta = entries.get(doc.key)
        if (meta) {
          this.library.patch(doc.key, {
            ...(typeof meta.customName === 'string' ? { customName: meta.customName } : {}),
            ...(typeof meta.notes === 'string' ? { notes: meta.notes.slice(0, 4000) } : {}),
            ...(typeof meta.variant === 'number' && Number.isFinite(meta.variant)
              ? { variant: Math.max(0, Math.trunc(meta.variant)) }
              : {}),
            ...(meta.ascendancyMarkers?{ascendancyMarkers:sanitizeMarkers(meta.ascendancyMarkers)}:{}),
            ...(meta.passiveMarkers?{passiveMarkers:sanitizeMarkers(meta.passiveMarkers)}:{}),
            ...(typeof meta.passiveBonus === 'number' && Number.isInteger(meta.passiveBonus)?{passiveBonus:Math.max(-99,Math.min(80,meta.passiveBonus))}:{}),
            ...(meta.skillStepsByVariant ? {skillStepsByVariant:meta.skillStepsByVariant}:{}),
            ...(typeof meta.skillStep === 'number' && Number.isFinite(meta.skillStep)
              ? { skillStep: Math.max(0, Math.trunc(meta.skillStep)) }
              : {})
          })
          if (meta.checkedGear && typeof meta.checkedGear === 'object') {
            this.library.restoreGearChecks(doc.key, meta.checkedGear)
          }
          if (meta.checkedGems && typeof meta.checkedGems === 'object') {
            for (const [gk, val] of Object.entries(meta.checkedGems)) {
              if (val) this.library.toggleGemChecked(doc.key, gk, true)
            }
          }
          if (meta.checkedQuests && typeof meta.checkedQuests === 'object') {
            for (const [qk, val] of Object.entries(meta.checkedQuests)) {
              if (val) this.library.toggleQuest(doc.key, qk, true)
            }
          }
        }
        added++
      }
      if (choices.builds) report.push(`${added} new builds`)
      if (preview.duplicates) report.push(`${preview.duplicates} existing kept`)
      if (preview.skipped) failures.push(`${preview.skipped} unreadable builds skipped`)
      if (choices.character) {
        const saved = portableCharacter(pending.character, this.library.list())
        if (saved) {
          if (this.lastRemoved) delete this.lastRemoved.follow
          this.characterStore.set(normalizeCharacter(saved))
          this.configureInlays()
          if (this.activeBubble) this.dismissBubble()
          report.push('character and My Gear')
        } else failures.push('character unavailable')
      }
      if (added || choices.character) this.library.migrateGearChecks((key, variant) => this.sheet(key, variant))
      if (choices.pins) {
        const current = this.pinsStore.value
        const next = restorePins(pending.pins, this.library.list(), current, MAX_PINS)
        const count = next.length - current.length
        if (count > 0) this.pinsStore.set(next)
        report.push(`${Math.max(count, 0)} new pins`)
        if (count < preview.pins) failures.push('some pins need a matching build or free HUD space')
      }
      if (choices.appearance && preview.appearance) {
        const next = patchSettings(this.settings, settings)
        this.settingsStore.set({ ...next, layoutPreset: 'custom' })
        this.codex.win.webContents.setZoomFactor(next.uiScale)
        this.codex.redock(next, this.game.gameRect)
        this.updateFade()
        report.push('appearance')
      }
      this.updateHud()
      this.pushCompanionUpdate()
      this.pushState()
      if (choices.records) report.push('local progress selected')
      const message = [report.join(' · '), failures.join(' · ')].filter(Boolean).join('. ')
      return { ok: true, message: message || 'No changes.', records: choices.records ? records : undefined }
    } catch {
      this.pushState()
      return { ok: false, error: 'Restore stopped. Review your Library before trying again.' }
    }
  }

  private applyLoginItem(): void {
    if (isTest() || isShots() || !app.isPackaged) return
    app.setLoginItemSettings({ openAtLogin: this.settings.startWithWindows, args: ['--hidden'] })
  }

  shutdown(): void {
    this.updater?.dispose()
    this.journey.stop()
    this.inlays?.stop()
    this.watcher?.stop()
    this.clipboardWatcher?.stop()
    this.panelWatcher?.stop()
    this.stopEe2FsWatch()
    if (this.fadeTimer) clearInterval(this.fadeTimer)
    if (this.bubbleTimer) clearTimeout(this.bubbleTimer)
    if (this.hideTimer) clearTimeout(this.hideTimer)
    if (this.pendingLoad) clearTimeout(this.pendingLoad.timer)

    this.stopPeekPoll()
    this.hotkeys?.dispose()

    this.settingsStore.flush()
    this.characterStore.flush()
    this.sessionLootStore.flush()
    this.pinsStore.flush()
    this.uiStore.flush()
    this.library.flush()

    this.tray?.destroy()
    for (const p of this.panes.values()) p.destroy()
    if (this.codex && !this.codex.win.isDestroyed()) this.codex.unhook()
    this.hudWindow.stop()
    this.drawerWindow.stop()
    this.itemWindow.stop()
  }
}
