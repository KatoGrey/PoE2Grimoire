/** Only small, typed facts leave the reader. No captured lines go into history. */
export interface VisibleStat {
  label: string
  value: number
  unit?: '%'
  delta?: number
}
export interface GoalCheck {
  label: string
  min: number
  unit?: '%'
  value?: number
  met: boolean
}
export interface FieldRead {
  status: 'hidden' | 'label' | 'values'
  rows: VisibleStat[]
  incomplete: boolean
  goals: GoalCheck[]
  guide: string[]
  basis?: 'example' | 'priority'
  compared?: string
  cloud: boolean
  canCopy?: boolean
  cached?: boolean
  alternate?: string
}
