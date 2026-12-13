import { useEffect, useState } from 'react'
import { setSlotGoals, type HuntPatch } from '@shared/hunt'
import { PLANNER_CLASSES } from '@shared/classes'
import type { InvokeName, Invokes, Poe2Bridge, Pushes } from '@shared/ipc'
import type { Poe2Attribute, Poe2BuildSheet, Poe2Rarity } from '@shared/poe2-types'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type AppState, type Poe2Accent } from '@shared/types'
import {
  planGroupGemToggleOps,
  planSheetGemToggleOps,
  planStepGemToggleOps,
  type GemCheckRef
} from './ui-helpers'
import type { SkillStep } from '@shared/poe2-types'
import { createGameDataLookup } from '../../../main/gamedata/lookup'
import { buildReferenceCatalog } from '../../../main/gamedata/reference-data'

export {
  collectGemCheckRefsInSheet,
  countEntryChecklist,
  countSupportOccurrencesInStep,
  detectStepDuplicateSupports,
  formatSignedDelta,
  gemCheckCandidates,
  getSheetGemCheckStatus,
  isEditableTarget,
  isGemChecked,
  isGemlingAscendancy,
  planGroupGemToggleOps,
  planSheetGemToggleOps,
  planStepGemToggleOps,
  resolveOverlayBuildMeta,
  selectSkillStepIndexForLevel,
  type GemCheckRef,
  type GemToggleOp,
  type SheetGemCheckStatus
} from './ui-helpers'

declare global {
  interface Window {
    poe2?: Poe2Bridge
  }
}

export interface Poe2ClassOption {
  className: string
  ascendancies: readonly string[]
}

export const POE2_CLASSES: readonly Poe2ClassOption[] = PLANNER_CLASSES.map(([, className, ids]) => ({
  className,
  ascendancies: Object.values(ids)
}))

export const POE2_ACCENT_META: Record<
  Poe2Accent,
  { label: string; primary: string; bright: string; subtitle: string }
> = {
  exalted: { label: 'Exalted Gold', primary: '#c7a568', bright: '#f0cf8e', subtitle: 'Gilded antique brass' },
  vaal: { label: 'Vaal Crimson', primary: '#c42832', bright: '#f2545c', subtitle: 'Corrupted bloodstone' },
  spirit: { label: 'Spirit Teal', primary: '#1ba29b', bright: '#52d6ce', subtitle: 'Azmeri spirit flame' },
  storm: { label: 'Storm Sapphire', primary: '#3b82d6', bright: '#7cb4ff', subtitle: 'Tempest lightning' },
  chaos: { label: 'Chaos Amethyst', primary: '#8b52d6', bright: '#be8cff', subtitle: 'Breach & chaos rift' },
  ritual: { label: 'Ritual Viridian', primary: '#3ea860', bright: '#72db93', subtitle: 'Delirium & altar jade' }
}

const ASCENDANCY_BG_BASE = 'https://assets-ng.maxroll.gg/images/poe2/ascendancy-bkg/'

export function ascendancyBgUrl(ascendancy?: string, heroImage?: string): string | undefined {
  if (heroImage && /^https?:\/\//i.test(heroImage)) return heroImage
  if (!ascendancy || !ascendancy.trim()) return undefined
  const slug = ascendancy
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug ? `${ASCENDANCY_BG_BASE}${slug}.webp` : undefined
}

const FALLBACK_STATE: AppState = {
  fullscreen:false,
  recentChecks:[],
  sessionLoot:[],
  settings: DEFAULT_SETTINGS,
  library: [],
  tab: 'library',
  buildSubTab: 'gear',
  game: { running: false, foreground: false },
  codexVisible: true,
  codexFocused: true,
  pins: [],
  hudOn: true,
  gameData: { ready: false, kinds: {} },
  hotkeyErrors: [],
  ee2: { detected: false, config: null, conflicts: [] },
  companion: {
    visible: false,
    mode: 'skills',
    stepIndex: 0,
    totalSteps: 0,
    checkedGems: {},
    duplicateSupports: {}
  },
  displays: [],
  appVersion: '0.1.0',
  character: DEFAULT_CHARACTER
}

function createFallbackBridge(): Poe2Bridge {
  let state: AppState = { ...FALLBACK_STATE }
  const listeners = new Map<keyof Pushes, Set<(payload: unknown) => void>>()

  const emit = <K extends keyof Pushes>(channel: K, payload: Pushes[K]): void => {
    const set = listeners.get(channel)
    if (!set) return
    for (const cb of set) cb(payload)
  }

  return {
    page: 'codex',
    async invoke<K extends InvokeName>(
      name: K,
      ...args: Parameters<Invokes[K]>
    ): Promise<ReturnType<Invokes[K]>> {
      if (name === 'state:get') return state as ReturnType<Invokes[K]>
      if (name === 'ui:tab') {
        state = { ...state, tab: args[0] as AppState['tab'] }
        emit('state', state)
      } else if (name === 'ui:buildSubTab') {
        state = { ...state, buildSubTab: args[0] as AppState['buildSubTab'] }
        emit('state', state)
      } else if (name === 'hunt:set') {
        const patch = args[0] as HuntPatch
        const hunt = setSlotGoals(state.settings, patch, patch.goals)
        state = { ...state, settings: { ...state.settings, hunt } }
        emit('state', state)
      } else if (name === 'settings:patch') {
        const patch = args[0] as Partial<AppState['settings']>
        state = {
          ...state,
          settings: {
            ...state.settings,
            ...patch,
            hotkeys: { ...state.settings.hotkeys, ...(patch.hotkeys ?? {}) },
            hud: { ...state.settings.hud, ...(patch.hud ?? {}) },
            companion: { ...state.settings.companion, ...(patch.companion ?? {}) },
            ee2: { ...state.settings.ee2, ...(patch.ee2 ?? {}) }
          }
        }
        emit('state', state)
        return state.settings as ReturnType<Invokes[K]>
      } else if (name === 'character:patch') {
        const patch = args[0] as Partial<AppState['character']>
        state = { ...state, character: { ...state.character, ...patch } }
        emit('state', state)
        return state.character as ReturnType<Invokes[K]>
      } else if (name === 'pob2:listLocal') {
        return [] as unknown as ReturnType<Invokes[K]>
      } else if (name === 'journey:logDrop') {
        const dropName = String(args[0] ?? '').trim()
        const count = typeof args[1] === 'number' && args[1] > 0 ? args[1] : 1
        const unitPriceEx = typeof args[2] === 'number' && args[2] >= 0 ? args[2] : undefined
        if (dropName) {
          const drop = {
            id: `drop-${Date.now()}`,
            name: dropName,
            count,
            at: Date.now(),
            ...(unitPriceEx !== undefined ? { unitPriceEx } : {})
          }
          state = { ...state, sessionLoot: [...(state.sessionLoot ?? []), drop] }
          emit('state', state)
        }
        return (state.sessionLoot ?? []) as unknown as ReturnType<Invokes[K]>
      } else if (name === 'journey:removeDrop') {
        const id = String(args[0] ?? '')
        state = { ...state, sessionLoot: (state.sessionLoot ?? []).filter((d) => d.id !== id) }
        emit('state', state)
        return (state.sessionLoot ?? []) as unknown as ReturnType<Invokes[K]>
      } else if (name === 'journey:clearDrops') {
        state = { ...state, sessionLoot: [] }
        emit('state', state)
        return [] as unknown as ReturnType<Invokes[K]>
      } else if (name === 'lookup') {
        return [] as unknown as ReturnType<Invokes[K]>
      } else if (name === 'reference:get') {
        return buildReferenceCatalog(undefined, undefined, createGameDataLookup({})) as ReturnType<Invokes[K]>
      } else if (name === 'build:get' || name === 'build:tree' || name === 'build:diff') {
        return null as ReturnType<Invokes[K]>
      } else if (name === 'syncEe2Config') {
        return state.ee2 as ReturnType<Invokes[K]>
      } else if (name === 'web:state') {
        return {
          which: (args[0] as 'guide' | 'browse') ?? 'browse',
          url: '',
          title: '',
          loading: false,
          canGoBack: false,
          canGoForward: false,
          pageKind: 'other',
          captured: false,
          toc: []
        } as ReturnType<Invokes[K]>
      }
      return undefined as ReturnType<Invokes[K]>
    },
    on<K extends keyof Pushes>(channel: K, cb: (payload: Pushes[K]) => void): () => void {
      let set = listeners.get(channel)
      if (!set) {
        set = new Set()
        listeners.set(channel, set)
      }
      const wrapped = cb as (payload: unknown) => void
      set.add(wrapped)
      return () => {
        set?.delete(wrapped)
      }
    }
  }
}

let cachedFallback: Poe2Bridge | null = null

export function getBridge(): Poe2Bridge {
  if (typeof window !== 'undefined' && window.poe2) return window.poe2
  if (!cachedFallback) cachedFallback = createFallbackBridge()
  return cachedFallback
}

export const poe2: Poe2Bridge = {
  get page() {
    return getBridge().page
  },
  invoke(name, ...args) {
    return getBridge().invoke(name, ...args)
  },
  on(channel, cb) {
    return getBridge().on(channel, cb)
  }
}

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null)

  useEffect(() => {
    let alive = true
    const off = poe2.on('state', (next) => {
      if (alive) setState(next)
    })
    void poe2
      .invoke('state:get')
      .then((initial) => {
        if (alive && initial) setState(initial)
      })
      .catch(() => undefined)
    return () => {
      alive = false
      off()
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.colorAid = state?.settings.colorAid ? 'true':'false'
  }, [state?.settings.colorAid])
  return state
}

/* ------------------------------------------------------------------ */
/* Formatting, Progress & Gem Checklist Helpers                        */
/* ------------------------------------------------------------------ */

export function romanTier(tier?: 1 | 2 | 3): string {
  if (tier === 1) return 'I'
  if (tier === 2) return 'II'
  if (tier === 3) return 'III'
  return ''
}

export function getMonogram(name: string): string {
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

export function attrColor(attr?: Poe2Attribute): string {
  switch (attr) {
    case 'str':
      return 'var(--attr-str)'
    case 'dex':
      return 'var(--attr-dex)'
    case 'int':
      return 'var(--attr-int)'
    default:
      return 'var(--attr-none)'
  }
}

export function attrLabel(attr?: Poe2Attribute): string {
  switch (attr) {
    case 'str':
      return 'STR'
    case 'dex':
      return 'DEX'
    case 'int':
      return 'INT'
    default:
      return ''
  }
}

export function rarityColor(rarity?: Poe2Rarity): string {
  switch (rarity) {
    case 'normal':
      return 'var(--rarity-normal)'
    case 'magic':
      return 'var(--rarity-magic)'
    case 'rare':
      return 'var(--rarity-rare)'
    case 'unique':
      return 'var(--rarity-unique)'
    case 'gem':
      return 'var(--rarity-gem)'
    case 'currency':
      return 'var(--rarity-currency)'
    case 'quest':
      return 'var(--rarity-quest)'
    default:
      return 'var(--rarity-normal)'
  }
}

export function formatRelativeTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return ''
  const diff = Math.max(0, Date.now() - ts)
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 30) return `${days}d ago`
  return new Date(ts).toLocaleDateString()
}

export function toggleGroupGemCheckedSynced(
  guideKey: string,
  checkedGems: Record<string, boolean> | undefined,
  sheet: Poe2BuildSheet,
  ref: GemCheckRef,
  nextChecked: boolean,
  perGroup = false
): void {
  const ops = planGroupGemToggleOps(checkedGems, sheet, ref, nextChecked, perGroup)
  for (const op of ops) {
    void poe2.invoke('toggleGemChecked', guideKey, op.key, op.checked)
  }
}

export function toggleSheetGemCheckedSynced(
  guideKey: string,
  checkedGems: Record<string, boolean> | undefined,
  sheet: Poe2BuildSheet,
  gemId: string,
  nextChecked: boolean
): void {
  const ops = planSheetGemToggleOps(checkedGems, sheet, gemId, nextChecked)
  for (const op of ops) {
    void poe2.invoke('toggleGemChecked', guideKey, op.key, op.checked)
  }
}

export function toggleStepGemCheckedSynced(
  guideKey: string,
  checkedGems: Record<string, boolean> | undefined,
  step: SkillStep | undefined,
  ref: GemCheckRef,
  nextChecked: boolean,
  perGroup = false
): void {
  const ops = planStepGemToggleOps(checkedGems, step, ref, nextChecked, perGroup)
  for (const op of ops) {
    void poe2.invoke('toggleGemChecked', guideKey, op.key, op.checked)
  }
}
