import type { LibraryEntry } from './types'

type Selection = Pick<LibraryEntry, 'variant' | 'skillStep' | 'skillStepsByVariant'>

/** The legacy field only belongs to the selected variant. Step zero is a manual choice. */
export function manualSkillStep(entry: Selection | undefined, variant: number): number | undefined {
  if (!entry || !Number.isSafeInteger(variant) || variant < 0) return
  const step = entry.skillStepsByVariant?.[variant] ?? (variant === entry.variant ? entry.skillStep : undefined)
  return step !== undefined && Number.isSafeInteger(step) && step >= 0 ? step : undefined
}

/** Fall back to level matching if a guide refresh removed the selected step. */
export function validManualStep(entry: Selection | undefined, variant: number, total: number): number | undefined {
  const step = manualSkillStep(entry, variant)
  return step !== undefined && Number.isSafeInteger(total) && step < total ? step : undefined
}
