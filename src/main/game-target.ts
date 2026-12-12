import type { Rect, Win32 } from './win32'

const CANDIDATE_MS = 60_000
const nativeClient = /^(?:.*[\\/])?GeForceNOW(?:Streamer)?\.exe$/i
const brand = /^(?:nvidia )?geforce ?now(?: streaming)?$/i
const game = /^path of exile 2(?: \((?:steam|epic games|grinding gear games)\))?$/i

/** Match entire captions so another title, a chat, or a store page cannot qualify by substring. */
function captionKind(title: string) {
  if (brand.test(title)) return 'generic'
  if (game.test(title)) return 'poe2'
  const parts = title.split(/ (?:on|sur|auf|en|su|via|[-|–—]) /i)
  if (parts.length !== 2) return null
  const [a, b] = parts
  return (game.test(a) && brand.test(b)) || (brand.test(a) && game.test(b)) ? 'poe2' : null
}

interface Session {
  hwnd: bigint
  pid: number
  title: string
  kind: 'candidate' | 'bound' | 'detected'
  seenAt: number
  rect?: Rect
}

/**
 * Follow only a foreground native GeForce NOW window, then the same HWND while
 * the player interacts with Grimoire. Raw titles never leave the watcher.
 */
export class StreamTarget {
  private session?: Session

  constructor(private readonly windows: Win32) {}

  clear(): void {
    this.session = undefined
  }

  /** Discovery is limited to polling. With no foreground arguments, only revalidate the known window. */
  observe(fg = 0n, pid = 0): Session | undefined {
    const w = this.windows
    const prior = this.session
    const native = pid !== 0 && nativeClient.test(w.processImage(pid) ?? '')
    const hwnd = native ? fg : prior?.hwnd
    const owner = native ? pid : prior?.pid
    if (!hwnd || !owner) return
    // A replaced or closed HWND cannot inherit a binding.
    this.session = undefined
    if (w.windowPid(hwnd) !== owner || (!native && !nativeClient.test(w.processImage(owner) ?? ''))) return
    const title = (w.windowTitle?.(hwnd) ?? '')
      .replace(/[™®]/g, '')
      .trim()
      .replace(/\s+/g, ' ')
    const kind = captionKind(title)
    if (!kind) return
    const same = prior && prior.hwnd === hwnd && prior.pid === owner && prior.title === title
    if (!native && !same) return
    const minimized = w.isIconic(hwnd)
    const rect = minimized ? undefined : (w.clientRect?.(hwnd) ?? undefined)
    if (minimized ? !same : !rect || rect.width < 480 || rect.height < 270) return
    const approved = same && prior.kind === 'bound'
    const state = kind === 'poe2' ? 'detected' : approved ? 'bound' : 'candidate'
    const now = Date.now()
    const seenAt = native && rect ? now : (prior?.seenAt ?? 0)
    if (state === 'candidate' && now - seenAt > CANDIDATE_MS) return
    this.session = { hwnd, pid: owner, title, kind: state, seenAt, rect }
    return this.session
  }

  /** A click can approve only the original, recently presented candidate. */
  bind(ownPid: number): boolean {
    const prior = this.session
    if (prior?.kind !== 'candidate') return false
    const fg = this.windows.foregroundWindow()
    const pid = this.windows.windowPid(fg)
    if (fg !== prior.hwnd && pid !== ownPid) return false
    const active = this.observe()
    if (active?.kind !== 'candidate') return false
    active.kind = 'bound'
    return true
  }

  /** Validate again on action, even when only milliseconds have passed since a poll. */
  confirmed(foreground: boolean): Session | undefined {
    const prior = this.session
    if (!prior || prior.kind === 'candidate') return
    const fg = this.windows.foregroundWindow()
    if (foreground && fg !== prior.hwnd) return
    const active = this.observe()
    if (!active?.rect) return
    if (foreground && this.windows.foregroundWindow() !== active.hwnd) return
    return active
  }
}
