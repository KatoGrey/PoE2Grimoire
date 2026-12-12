import { useEffect, useReducer } from 'react'
import type { SkillStep } from '@shared/poe2-types'

// Device preferences stay out of shared builds. Keep the drawer usable if the store is blocked or full.
const temporary = new Map<string, string | null>()
function read(key: string) {
  if (temporary.has(key)) return temporary.get(key)
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    temporary.delete(key)
  } catch {
    temporary.set(key, value)
  }
}

function selectionKey(guide: string, variant: number, step: SkillStep) {
  return 'poe2:selected-skill:' + JSON.stringify([guide, variant, step.index])
}

export function loadLinkSelection(guide: string, variant: number, step: SkillStep): 'all' | number {
  const id = read(selectionKey(guide, variant, step))
  const index = step.groups.findIndex(g => g.enabled !== false && g.id === id)
  return index === -1 ? 'all' : index
}

export function saveLinkSelection(guide: string, variant: number, step: SkillStep, selection: 'all' | number) {
  const group = selection === 'all' ? undefined : step.groups[selection]
  write(selectionKey(guide, variant, step), group?.id ?? null)
}

const socketPrefix = 'poe2:skill-sockets:'
function socketKeys(guide: string, variant: number, step: SkillStep) {
  // Group IDs include the stage. Sockets travel with the skill across stages.
  const seen = new Map<string, number>()
  return step.groups.map(({ active }) => {
    const copy = seen.get(active.id) ?? 0
    seen.set(active.id, copy + 1)
    return socketPrefix + JSON.stringify([guide, variant, active.id, copy])
  })
}

export function readSocketLimits(guide: string, variant: number, step: SkillStep) {
  return socketKeys(guide, variant, step).map(key => {
    const value = read(key)
    return value && /^[0-5]$/.test(value) ? Number(value) : undefined
  })
}

export function saveSocketLimit(guide: string, variant: number, step: SkillStep, index: number, limit?: number) {
  if (!step.groups[index] || (limit !== undefined && (!Number.isInteger(limit) || limit < 0 || limit > 5))) return
  write(socketKeys(guide, variant, step)[index], limit === undefined ? null : String(limit))
}

export function useSocketLimits(guide: string | undefined, variant: number, step: SkillStep | undefined) {
  const [, refresh] = useReducer(n => n + 1, 0)
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith(socketPrefix)) refresh()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const limits = guide && step ? readSocketLimits(guide, variant, step) : []
  const setLimit = (index: number, limit?: number) => {
    if (!guide || !step) return
    saveSocketLimit(guide, variant, step, index, limit)
    refresh()
  }
  return { limits, setLimit }
}
