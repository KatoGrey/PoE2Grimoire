import { useEffect, useState, useSyncExternalStore } from 'react'
import { markerChange, markerSource, readMarkerUndo, sameMarker } from '@shared/passive-navigation'
import type { PassiveMarker, passiveRoute } from '@shared/passive-route'
import type { RouteStep } from '@shared/route-card'
import type { LibraryEntry } from '@shared/types'
import { poe2 } from './bridge'

const storageKey = 'grimoire.passive.undo.v1.'
const memory = new Map<string, string | null>()

function read(key: string) {
  if (memory.has(key)) return memory.get(key) ?? null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  try {
    if (value) localStorage.setItem(key, value)
    else localStorage.removeItem(key)
    memory.delete(key)
  } catch {
    memory.set(key, value)
  }
  window.dispatchEvent(new Event(storageKey))
}

function subscribe(listener: () => void) {
  const sync = (e: StorageEvent) => {
    if (e.key === null) memory.clear()
    else if (e.key.startsWith(storageKey)) memory.delete(e.key)
    else return
    listener()
  }
  window.addEventListener('storage', sync)
  window.addEventListener(storageKey, listener)
  return () => {
    window.removeEventListener('storage', sync)
    window.removeEventListener(storageKey, listener)
  }
}

type Route = ReturnType<typeof passiveRoute>
export function usePassiveMarker(entry: LibraryEntry | undefined, variant: number, route?: Route, trial = false) {
  const scope = entry && markerSource(entry, variant, trial)
  const key = storageKey + JSON.stringify([entry?.key, variant, trial])
  const stored = useSyncExternalStore(subscribe, () => read(key), () => null)
  const getMarker = (e: LibraryEntry) => (trial ? e.ascendancyMarkers : e.passiveMarkers)?.[variant] ?? null
  const current = entry ? getMarker(entry) : null
  const undo = route && scope ? readMarkerUndo(stored, scope, current) : undefined
  const [pending, setPending] = useState(false)
  const [feedback, say] = useState('')
  const [requested, setRequested] = useState<{ checkpoint: string; point: RouteStep }>()
  const checkpoint = JSON.stringify([scope, current, route?.step, route?.next?.order])
  useEffect(() => {
    setRequested(undefined)
    say('')
  }, [checkpoint])

  const save = async (target: PassiveMarker | null, restore = false) => {
    if (!entry || !route || pending || sameMarker(current, target)) return
    setPending(true)
    setRequested(undefined)
    say('')
    try {
      const id = typeof target === 'number' ? target : target?.id ?? null
      const visit = typeof target === 'number' ? undefined : target?.visit
      await poe2.invoke('library:marker', entry.key, variant, id, trial, visit)
      // The IPC handler may reject an obsolete checkpoint without throwing.
      const saved = (await poe2.invoke('state:get')).library.find(e => e.key === entry.key)
      if (!saved || markerSource(saved, variant, trial) !== scope || !sameMarker(getMarker(saved), target)) {
        say('The route changed. Check your marker and try again.')
        return
      }
      const back = route.confirmed ? current : null
      write(key, restore || sameMarker(back, target) ? null : JSON.stringify({ scope, at: target, back }))
    } catch {
      say('Could not verify the marker. Check your progress and try again.')
    } finally {
      setPending(false)
    }
  }

  const request = (point: RouteStep) => {
    if (!route || pending) return
    const change = markerChange(route, point)
    if (!change) return
    if (change.review) setRequested({ checkpoint, point })
    else void save(change.target)
  }
  const review = requested?.checkpoint === checkpoint && route && markerChange(route, requested.point)
  return {
    disabled: pending || !route || !entry,
    feedback,
    review: review && review.review ? { ...review, point: requested.point, route: route! } : undefined,
    cancel: () => setRequested(undefined),
    confirm: () => { if (review && review.review) void save(review.target) },
    request,
    undo: undo && (undo.back === null || route?.pointFor(undo.back)) ? () => void save(undo.back, true) : undefined,
    clear: () => void save(null)
  }
}
