import type { Rect, Win32 } from './win32'

const CANDIDATE_MS = 60_000
const nativeClient = /^(?:.*[\\/])?GeForceNOW(?:Streamer)?\.exe$/i
const browserClient = /^(?:.*[\\/])?(?:chrome|msedge|brave|opera|firefox)\.exe$/i
const browserSuffix =
  /(?: and \d+ more pages?)?(?: [-|–—] (?:Personal|Work|Profile \d+|InPrivate|Guest))? [-|–—] (?:Google Chrome(?: (?:Beta|Dev|Canary))?|Microsoft Edge(?: (?:Beta|Dev|Canary))?|Brave|Opera(?: GX)?|Mozilla Firefox|Firefox)$/i
const brand = /^(?:nvidia )?geforce ?now(?: streaming)?$/i
const brandMention = /geforce ?now/i
const game = /^path of exile 2(?: \((?:steam|epic games|grinding gear games)\))?$/i

/** Strip a trailing browser window suffix (e.g. " - Google Chrome", " — Brave"). */
function stripBrowserSuffix(title: string): string {
  return title.replace(browserSuffix, '').trim()
}

/** Match entire captions so another title, a chat, or a store page cannot qualify by substring. */
function captionKind(title: string) {
  if (brand.test(title)) return 'generic'
  if (game.test(title)) return 'poe2'
  const parts = title.split(/ (?:on|sur|auf|en|su|via|[-|–—]) /i)
  if (parts.length !== 2) return null
  const [a, b] = parts
  return (game.test(a) && brand.test(b)) || (brand.test(a) && game.test(b)) ? 'poe2' : null
}

export interface StreamTargetOptions {
  allowBrowser?: boolean
}

interface Session {
  hwnd: bigint
  pid: number
  title: string
  kind: 'candidate' | 'bound' | 'detected'
  browser: boolean
  seenAt: number
  rect?: Rect
}

/**
 * Follow a foreground native GeForce NOW window (or an explicitly opted-in and
 * per-HWND-confirmed browser GeForce NOW tab), then the same HWND while the
 * player interacts with Grimoire. Raw titles never leave the watcher.
 */
export class StreamTarget {
  private session?: Session
  private allowBrowser: boolean

  constructor(private readonly windows: Win32, opts?: StreamTargetOptions) {
    this.allowBrowser = Boolean(opts?.allowBrowser)
  }

  setAllowBrowser(allow: boolean): void {
    this.allowBrowser = allow
    if (!allow && this.session?.browser) {
      this.session = undefined
    }
  }

  clear(): void {
    this.session = undefined
  }

  /** Validate a single candidate/prior HWND without mutating `this.session`. */
  private inspectWindow(
    hwnd: bigint,
    owner: number,
    browser: boolean,
    prior: Session | undefined,
    fromForeground: boolean
  ): Session | undefined {
    if (!hwnd || !owner) return
    if (browser && !this.allowBrowser) return
    const w = this.windows
    if (w.windowPid(hwnd) !== owner) return
    if (!fromForeground) {
      const ownerImg = w.processImage(owner) ?? ''
      if (browser ? !browserClient.test(ownerImg) : !nativeClient.test(ownerImg)) return
    }
    const title = (w.windowTitle?.(hwnd) ?? '')
      .replace(/[™®\u200b]/g, '')
      .trim()
      .replace(/\s+/g, ' ')
    const checkTitle = browser ? stripBrowserSuffix(title) : title
    if (browser && !brandMention.test(checkTitle)) return
    const kind = captionKind(checkTitle)
    if (!kind) return
    const same =
      prior && prior.hwnd === hwnd && prior.pid === owner && prior.title === title && prior.browser === browser
    if (!fromForeground && !same) return
    const minimized = w.isIconic(hwnd)
    const rect = minimized ? undefined : (w.clientRect?.(hwnd) ?? undefined)
    if (minimized ? !same : !rect || rect.width < 480 || rect.height < 270) return
    const approved = same && prior.kind === 'bound'
    // Browser tabs always require explicit per-HWND confirmation before becoming active.
    const state = browser
      ? approved
        ? 'bound'
        : 'candidate'
      : kind === 'poe2'
        ? 'detected'
        : approved
          ? 'bound'
          : 'candidate'
    const now = Date.now()
    const seenAt = fromForeground && rect ? now : (prior?.seenAt ?? 0)
    if (state === 'candidate' && now - seenAt > CANDIDATE_MS) return
    return { hwnd, pid: owner, title, kind: state, browser, seenAt, rect }
  }

  /** Discovery is limited to polling. With no foreground arguments, only revalidate the known window. */
  observe(fg = 0n, pid = 0): Session | undefined {
    const w = this.windows
    const prior = this.session
    this.session = undefined

    if (fg !== 0n && pid !== 0) {
      const fgImage = w.processImage(pid) ?? ''
      const isNative = nativeClient.test(fgImage)
      const isBrowser = !isNative && this.allowBrowser && browserClient.test(fgImage)
      if (isNative || isBrowser) {
        const next = this.inspectWindow(fg, pid, isBrowser, prior, true)
        if (next) {
          this.session = next
          return next
        }
        // If the foreground window WAS our tracked HWND (e.g., same-window tab switch or title
        // change to another game), revoke immediately instead of retaining the stale session.
        if (prior && fg === prior.hwnd) return
      }
    }

    // Revalidate the prior window (e.g., while Grimoire or an unrelated browser window is focused).
    if (!prior) return
    const revalidated = this.inspectWindow(prior.hwnd, prior.pid, prior.browser, prior, false)
    if (revalidated) this.session = revalidated
    return revalidated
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
