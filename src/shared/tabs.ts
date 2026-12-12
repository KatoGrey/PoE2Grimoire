import type { Tab } from './types'

/** Top tabs in Ctrl+1..4 order. */
export const TAB_ORDER: readonly Tab[] = ['library', 'build', 'guide', 'browse']

export const TAB_LABELS: Record<Tab, string> = {
  home:'Home', market:'Market', trade:'Trade', journey:'Journey',stash:'Stash', tools:'Tools',
  library: 'Library',
  build: 'Build',
  guide: 'Guide',
  browse: 'Maxroll'
}

/** Map a Ctrl+digit key ('1'..'9') to its tab, or undefined if out of range. */
export function tabForDigit(key: string): Tab | undefined {
  if (!/^[1-9]$/.test(key)) return undefined
  return [...TAB_ORDER,...TOOL_ORDER][Number(key) - 1]
}

export const TOOL_ORDER: readonly Tab[] = ['home','market','trade','journey','stash','tools']
