import type { Tab } from '@shared/types'

const marks: Record<Tab | 'expand' | 'collapse' | 'tree' | 'pin' | 'socket', string> = {
  home: 'M12 2 3 10v11h6v-7h6v7h6V10z M9 9h6',
  library: 'M2 5Q7 3 12 6Q17 3 22 5V20Q17 18 12 21Q7 18 2 20Z M12 6V21 M5 9h4M15 9h4 M5 12h3M16 12h3',
  build: 'M12 2 21 6 19 16 12 22 5 16 3 6Z M12 6 16 11 12 16 8 11Z',
  guide: 'M6 3h14v15H8a2 2 0 0 0 0 4h12 M6 3v16M10 7h6M10 11h4',
  browse: 'M4 16 10 5l4 6 2-3 6 9H3 M2 20h20 M13 17l-3-5-3 5',
  market: 'M3 21h18 M5 17v-5 M11 17V9 M17 17V6 M3 9l6-4 5 1 7-4',
  trade: 'M2 7h19l-4-4 M22 17H3l4 4 M12 10l2 2-2 2-2-2z',
  journey: 'M4 5l6-2 5 2 6-2v16l-6 2-5-2-6 2z M10 3v16M15 5v16 M5 14l5-4 5 3 5-5',
  stash: 'M2 10V7q1-4 5-4h10q4 0 5 4v3z M3 10v10h18V10 M9 10v4h6v-4M6 3v7M18 3v7',
  tools: 'M3 10h13l5-2v3q-1 3-5 3H8l-5-2Z M9 14l-2 6h10l-2-6 M5 20h14 M11 3l2 2-2 2-2-2Z',
  expand: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  collapse: 'M9 3v6H3M15 3v6h6M21 15h-6v6M3 15h6v6',
  tree: 'M12 22v-9M12 16l-7-6M12 16l7-6M12 3l3 4-3 4-3-4zM2 7l3-2 2 3-2 3zM17 8l2-3 3 2-3 4z',
  pin: 'M9 3h10l-1 3-2 1v6l2 3H6l2-3V7L6 6V3ZM12 16v6',
  socket: 'M3 8l5-5h8l5 5-9 13zM3 8h18M8 8l4 13 4-13-4-5z'
}
export function Sigil({ name }: { name: keyof typeof marks }) {
  return (
    <svg
      aria-hidden="true"
      className="gr-mark"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={marks[name]} />
    </svg>
  )
}
