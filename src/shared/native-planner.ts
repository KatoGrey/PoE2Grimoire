/** A preview and its normalized native .build JSON. Counts include all level bands. */
export interface NativePlan {
  name: string
  author?: string
  className?: string
  ascendancy?: string
  code: string
  gggBuildId?: string
  passives: number
  skills: number
  supports: number
  slots: number
  warnings: string[]
}
export interface PlannerPreview extends NativePlan {
  directory: string
  variant?: number
  variants: Array<{ index: number; name: string }>
  stages: Array<{ name: string; minLevel?: number; maxLevel?: number; skills: number }>
}
