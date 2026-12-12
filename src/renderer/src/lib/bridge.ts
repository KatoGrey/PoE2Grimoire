import { useEffect, useState } from 'react'
import type { InvokeName, Invokes, Poe2Bridge, Pushes } from '@shared/ipc'
import type {
  Poe2Attribute,
  Poe2BuildSheet,
  Poe2Rarity,
  SkillGroup,
  SkillStep
} from '@shared/poe2-types'
import {
  DEFAULT_CHARACTER,
  DEFAULT_SETTINGS,
  type AppState,
  type LibraryEntry,
  type Poe2Accent
} from '@shared/types'

declare global {
  interface Window {
    poe2?: Poe2Bridge
  }
}

export interface Poe2ClassOption {
  className: string
  ascendancies: readonly string[]
}

export const POE2_CLASSES: readonly Poe2ClassOption[] = [
  { className: 'Sorceress', ascendancies: ['Stormweaver', 'Chronomancer', 'Disciple of Varashta'] },
  { className: 'Witch', ascendancies: ['Infernalist', 'Blood Mage', 'Lich', 'Abyssal Lich'] },
  { className: 'Ranger', ascendancies: ['Deadeye', 'Pathfinder'] },
  { className: 'Monk', ascendancies: ['Invoker', 'Acolyte of Chayula'] },
  { className: 'Warrior', ascendancies: ['Titan', 'Warbringer', 'Smith of Kitava'] },
  { className: 'Mercenary', ascendancies: ['Witchhunter', 'Gemling Legionnaire', 'Tactician'] },
  { className: 'Huntress', ascendancies: ['Amazon', 'Ritualist'] },
  { className: 'Druid', ascendancies: ['Shaman', 'Oracle'] }
]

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
      } else if (name === 'lookup') {
        return [] as unknown as ReturnType<Invokes[K]>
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

export function isGemlingAscendancy(ascendancy?: string): boolean {
  if (!ascendancy) return false
  return ascendancy.toLowerCase().replace(/[^a-z0-9]+/g, '') === 'gemlinglegionnaire'
}

export interface GemCheckRef {
  variantIndex: number
  stepIndex?: number
  groupIndex?: number
  groupId?: string
  gemId: string
}

/** Matches the exact candidate chain used by `gem-advisor.ts`. */
export function gemCheckCandidates(ref: GemCheckRef): string[] {
  const keys: string[] = []
  if (ref.stepIndex !== undefined && ref.groupIndex !== undefined) {
    keys.push(`${ref.variantIndex}:${ref.stepIndex}:${ref.groupIndex}:${ref.gemId}`)
    keys.push(`${ref.stepIndex}:${ref.groupIndex}:${ref.gemId}`)
  }
  if (ref.groupId) {
    keys.push(`${ref.groupId}:${ref.gemId}`)
  }
  keys.push(`${ref.variantIndex}:${ref.gemId}`)
  keys.push(ref.gemId)
  return keys
}

export function isGemChecked(
  checkedGems: Record<string, boolean> | undefined,
  ref: GemCheckRef
): boolean {
  if (!checkedGems) return false
  for (const key of gemCheckCandidates(ref)) {
    if (Object.prototype.hasOwnProperty.call(checkedGems, key)) {
      return checkedGems[key] === true
    }
  }
  return false
}

export function toggleGemCheckedSynced(
  guideKey: string,
  checkedGems: Record<string, boolean> | undefined,
  ref: GemCheckRef,
  nextChecked: boolean,
  perGroup = false
): void {
  const canonicalKey =
    perGroup && ref.stepIndex !== undefined && ref.groupIndex !== undefined
      ? `${ref.variantIndex}:${ref.stepIndex}:${ref.groupIndex}:${ref.gemId}`
      : `${ref.variantIndex}:${ref.gemId}`

  if (nextChecked) {
    void poe2.invoke('toggleGemChecked', guideKey, canonicalKey, true)
    return
  }

  // Uncheck any matching candidate keys so PlanView, SkillsView, and Companion stay in sync.
  const candidates = gemCheckCandidates(ref)
  const matched = candidates.filter((k) => checkedGems?.[k] === true)
  if (matched.length === 0) {
    void poe2.invoke('toggleGemChecked', guideKey, canonicalKey, false)
  } else {
    for (const k of matched) {
      void poe2.invoke('toggleGemChecked', guideKey, k, false)
    }
  }
}

export function detectStepDuplicateSupports(
  groups: SkillGroup[],
  ascendancy?: string
): Record<string, { name: string; skills: string[] }> {
  const maxAllowed = isGemlingAscendancy(ascendancy) ? 2 : 1
  const usage = new Map<string, { name: string; skills: string[] }>()

  for (const group of groups) {
    if (group.enabled === false) continue
    const activeName = group.active.name.trim() || group.active.id.trim()
    if (!activeName) continue
    const seenInGroup = new Set<string>()
    for (const sup of group.supports) {
      const id = sup.id.trim().toLowerCase()
      if (!id || seenInGroup.has(id)) continue
      seenInGroup.add(id)
      let rec = usage.get(id)
      if (!rec) {
        rec = { name: sup.name, skills: [] }
        usage.set(id, rec)
      }
      if (!rec.skills.includes(activeName)) rec.skills.push(activeName)
    }
  }

  const out: Record<string, { name: string; skills: string[] }> = {}
  for (const [id, rec] of usage.entries()) {
    if (rec.skills.length > maxAllowed) out[id] = rec
  }
  return out
}

export function selectSkillStepIndexForLevel(steps: SkillStep[], level: number): number {
  if (steps.length === 0) return 0
  let bestIndex = -1
  let bestMin = -Infinity
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    let min = s.minLevel
    if (min === undefined) {
      const m = /\b(?:level|lvl|lv)\.?\s*(\d+)/i.exec(s.name)
      if (m) min = Number(m[1])
      else {
        const lower = s.name.toLowerCase()
        if (/\b(?:aspirational|min[\s-]?max|pinnacle|uber)\b/.test(lower)) min = 90
        else if (/\b(?:endgame|red\s*maps?|t15)\b/.test(lower)) min = 80
        else if (/\b(?:yellow\s*maps?|mid\s*maps?)\b/.test(lower)) min = 72
        else if (/\b(?:maps?|atlas)\b/.test(lower)) min = 65
        else if (/\b(?:act\s*3|ziggurat)\b/.test(lower)) min = 32
        else if (/\b(?:act\s*2|vastiri)\b/.test(lower)) min = 16
        else if (/\b(?:act\s*1|clearfell|campaign|leveling|starter)\b/.test(lower)) min = 1
      }
    }
    if (min !== undefined && min <= level && min >= bestMin) {
      bestMin = min
      bestIndex = i
    }
  }
  return bestIndex >= 0 ? bestIndex : 0
}

export function countEntryChecklist(entry: LibraryEntry, sheet?: Poe2BuildSheet | null): {
  gearChecked: number
  gearTotal: number
  gemsChecked: number
  gemsTotal: number
} {
  const variant = entry.variant
  const gearPrefix = `${variant}:`
  const gearCheckedKeys = Object.entries(entry.checkedGear ?? {}).filter(
    ([k, v]) => v === true && k.startsWith(gearPrefix)
  )

  if (sheet && sheet.key === entry.key && sheet.variantIndex === variant) {
    const gearTotal = sheet.gear.length
    const gearChecked = sheet.gear.filter((g) => entry.checkedGear?.[`${variant}:${g.slot}`] === true).length
    const uniqueGems = new Map<string, boolean>()
    const step = sheet.skillSteps[Math.min(entry.skillStep ?? sheet.skillSteps.length - 1, Math.max(0, sheet.skillSteps.length - 1))]
    if (step) {
      step.groups.forEach((group, groupIndex) => {
        uniqueGems.set(
          group.active.id,
          isGemChecked(entry.checkedGems, {
            variantIndex: variant,
            stepIndex: step.index,
            groupIndex,
            groupId: group.id,
            gemId: group.active.id
          })
        )
        group.supports.forEach((sup) => {
          const prev = uniqueGems.get(sup.id) ?? false
          uniqueGems.set(
            sup.id,
            prev ||
              isGemChecked(entry.checkedGems, {
                variantIndex: variant,
                stepIndex: step.index,
                groupIndex,
                groupId: group.id,
                gemId: sup.id
              })
          )
        })
      })
    }
    const gemsTotal = uniqueGems.size
    const gemsChecked = Array.from(uniqueGems.values()).filter(Boolean).length
    return { gearChecked, gearTotal, gemsChecked, gemsTotal }
  }

  // Lightweight estimate from persisted LibraryEntry before opening the sheet.
  const gearChecked = gearCheckedKeys.length
  const gemsChecked = Object.values(entry.checkedGems ?? {}).filter(Boolean).length
  return {
    gearChecked,
    gearTotal: entry.hasBuild ? Math.max(gearChecked, 13) : 0,
    gemsChecked,
    gemsTotal: entry.hasBuild ? Math.max(gemsChecked, 18) : 0
  }
}

export function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return el.isContentEditable
}
