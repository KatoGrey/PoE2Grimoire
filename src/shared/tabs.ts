import type { Tab } from './types'

/** Top tabs in Ctrl+1..4 order. */
export const TAB_ORDER: readonly Tab[] = ['library', 'build', 'guide', 'browse']

export const TAB_LABELS: Record<Tab, string> = {
  library: 'Library',
  build: 'Build',
  guide: 'Guide',
  browse: 'Maxroll'
}

/** Map a Ctrl+digit key ('1'..'4') to its tab, or undefined if out of range. */
export function tabForDigit(key: string): Tab | undefined {
  if (!/^[1-9]$/.test(key)) return undefined
  return TAB_ORDER[Number(key) - 1]
}
