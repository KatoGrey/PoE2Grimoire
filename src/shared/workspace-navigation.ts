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

export function craftSelection(id: string, active: BubblePayload | undefined | null, history: readonly BubblePayload[]) {
  const check = active?.id === id ? active : history.find(p => p.id === id)
  return check && check.source !== 'hover' && (check.kind === 'equipment' || check.copied?.kind === 'equipment')
    ? check : undefined
}
