import type { GearSlotKey, ItemVerdict } from './poe2-types'

export interface GearChange {
  label: string
  before?: number
  after: number
  delta?: number
  unit?: '%'
}

export interface GearPriority {
  label: string
  required: boolean
  min?: number
  before?: number
  after?: number
  met: boolean
  wasMet?: boolean
}

export interface GearComparisonData {
  goals?: import('./field-read').GoalCheck[]
  scored: boolean
  basis?: 'priorities' | 'unique' | 'example'
  example?: { matched: number; total: number }
  equippedName?: string
  equippedScore?: number
  rows: GearChange[]
  priorities: GearPriority[]
}

export interface GearVerdict extends ItemVerdict {
  comparison: GearComparisonData
  /** One copied item per check, even for four weapon slots. */
  alternatives?: Omit<GearVerdict, 'item' | 'alternatives'>[]
}

/** Legacy history entries may predate comparison data. */
export function verdictForSlot(verdict: ItemVerdict, slot?: GearSlotKey): ItemVerdict & Partial<GearVerdict> {
  const current: ItemVerdict & Partial<GearVerdict> = verdict
  const other = slot && current.alternatives?.find(option => option.slot === slot)
  return other ? { ...other, item: verdict.item } : current
}

/** Display can fall back to the default comparison. Saving must check the exact slot. */
export function canEquip(verdict: ItemVerdict, slot: GearSlotKey): boolean {
  if (verdict.item.unidentified || !verdict.item.slotCandidates.includes(slot)) return false
  const selected = verdictForSlot(verdict, slot)
  return selected.slot === slot && selected.canEquip === true
}
