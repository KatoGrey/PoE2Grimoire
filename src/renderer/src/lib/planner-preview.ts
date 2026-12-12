import type { PlannerPreview } from '@shared/native-planner'
import { plannerLink } from '@shared/progression'

export function plannerPasteSource(code: string): { code: string } | { url: string } {
  // A native build can contain Maxroll URLs in free-form notes. Even incomplete
  // JSON should be validated locally instead of navigating to those links.
  if (code.trimStart().startsWith('{')) return { code }
  const url = plannerLink(code)
  return url ? { url } : { code }
}

export function plannerStageAt(stages: PlannerPreview['stages'], level: number) {
  const stage = stages.findLast((s) => s.minLevel !== undefined && s.minLevel <= level)
  return stage && (stage.maxLevel === undefined || level <= stage.maxLevel) ? stage : undefined
}
