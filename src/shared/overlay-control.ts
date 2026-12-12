type Focus = { foreground: boolean; ownForeground: boolean; ee2Foreground?: boolean }
const inSession = (f: Focus) => f.foreground || f.ownForeground || !!f.ee2Foreground
export function leftPlaySession(previous: Focus, current: Focus): boolean {
  return inSession(previous) && !inSession(current)
}
export function shouldShowHud(s: {
  paused: boolean
  enabled: boolean
  on: boolean
  hasPins: boolean
  locked: boolean
  overlayOpen: boolean
  playing: boolean
}) {
  return !s.paused && s.enabled && s.on && s.hasPins && (!s.locked || (!s.overlayOpen && s.playing))
}
