import { parseMaxrollPoe2Url } from '@shared/maxroll-url'

interface PageUse {
  url: string
  edited: boolean
  active: boolean
  loading: boolean
  playing: boolean
  interacted: boolean
}

export function canUnload(page: PageUse) {
  if (page.active || page.edited || page.loading || page.playing) return false
  const target = parseMaxrollPoe2Url(page.url)
  if (!target || !page.url.toLowerCase().startsWith('https://')) return false
  if (target.kind === 'planner') return !page.interacted
  if (target.kind === 'guide') return true
  // Restrict automatic reclamation to known read-only browsing surfaces.
  return /^\/poe2(?:\/(?:build-guides|tierlists|resources|news)(?:\/[^/]+)?)?\/?$/i.test(new URL(page.url).pathname)
}

/** Short tab changes and popups should never cause a reload. */
export class PageIdle {
  private timer?: NodeJS.Timeout
  constructor(private readonly suspend: () => boolean, private readonly delay = 90_000) {}

  hidden() {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (!this.suspend()) this.hidden()
    }, this.delay)
    this.timer.unref?.()
  }

  visible() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
  }
}
