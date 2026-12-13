import type { Tab } from './types'
import type { BubblePayload } from './poe2-types'

interface Destination {
  label: string
  tabs: readonly Tab[]
  mode: 'Playing' | 'Planning' | 'Trading'
}

// Tab IDs remain stable for the web panes, native menu, sessions and command palette.
export const destinations: readonly Destination[] = [
  { label: 'Home', tabs: ['home', 'journey'], mode: 'Playing' },
  { label: 'Build', tabs: ['build', 'guide'], mode: 'Planning' },
  { label: 'Economy', tabs: ['market', 'trade', 'stash'], mode: 'Trading' },
  { label: 'Tools', tabs: ['tools'], mode: 'Planning' },
  { label: 'Library', tabs: ['library', 'browse'], mode: 'Planning' }
]

export function workspaceAt(tab: Tab) {
  return destinations.find(section => section.tabs.includes(tab)) ?? destinations[0]
}

// A gear save can refresh the live bubble. Navigation must retain the comparison
// recorded at copy time, including its original baseline and personal goals.
export function checkSelection(id: string, active: BubblePayload | undefined | null, history: readonly BubblePayload[]) {
  const check = history.find(p => p.id === id) ?? (active?.id === id ? active : undefined)
  return check?.source === 'hover' ? undefined : check
}

export function craftSelection(id: string, active: BubblePayload | undefined | null, history: readonly BubblePayload[]) {
  const check = checkSelection(id, active, history)
  return check && (check.kind === 'equipment' || check.copied?.kind === 'equipment')
    ? check : undefined
}
