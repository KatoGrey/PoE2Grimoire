import { canUnload, PageIdle } from './idle'
import { EventEmitter } from 'node:events'
import { BrowserWindow, Menu, WebContentsView, shell, type Session } from 'electron'
import type { Poe2GameDataKind } from '@shared/poe2-types'
import type { GuideDoc, TocItem, WebState } from '@shared/types'
import { parseMaxrollPoe2Url, type ParsedMaxrollUrl } from '@shared/maxroll-url'
import { tabForDigit } from '@shared/tabs'
import { BASE_GAME_VERSION } from '../gamedata/store'
import { guideFromLoaderData, guideFromPlannerResponse, guideFromRemixData } from '../maxroll/capture'
import {
  AD_SLOT_CSS,
  BASE_CSS,
  COMPACT_CSS,
  MSG_PREFIX,
  READ_LOADER_DATA,
  READ_TEXT,
  READ_TOC,
  WATCH_SCRIPT,
  scrollToSection,
  scrollToY
} from './page-scripts'

export interface SleepingPage {
  state: WebState
  entries: Electron.NavigationEntry[]
  index: number
  scroll?: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

const ALLOWED_HOSTS = [
  /(^|\.)maxroll\.gg$/i,
  /(^|\.)maxroll\.net$/i,
  /(^|\.)discord\.com$/i,
  /(^|\.)discordapp\.com$/i
]

/** Allow only HTTPS navigation to Maxroll (and Discord OAuth) inside the embedded browser panes. */
export function isAllowedPoe2Url(raw: string): boolean {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:') return false
    return ALLOWED_HOSTS.some((re) => re.test(u.hostname))
  } catch {
    return false
  }
}

export const GAMEDATA_RE =
  /assets-ng\.maxroll\.gg\/poe2planner\/game\/(data\.min|tree\d+|endgame\d*|gemAcquisition\.min|trade_stats|uniques)\.json(?:[?#]|$)/i

export const PLANNER_RE = /planners\.maxroll\.gg\/profiles\/(?:load\/)?poe2\/([a-z0-9]+)/i

export const REMIX_DATA_RE = /maxroll\.gg\/poe2\/build-guides\/[^?#]+\?[^#]*_data=/i

/** Map a Maxroll PoE 2 game-data asset URL to its normalized Poe2GameDataKind, or null if unrelated. */
export function matchGameDataKind(url: string): Poe2GameDataKind | null {
  const m = GAMEDATA_RE.exec(url)
  if (!m) return null
  const stem = m[1].toLowerCase()
  if (stem === 'data.min') return 'data'
  // Preview builds can load pre-release tree404 even with the released game
  // dictionary. Do not let that response replace the shared character tree.
  if (stem.startsWith('tree')) return Number(stem.slice(4)) >= BASE_GAME_VERSION ? 'tree' : null
  if (stem.startsWith('endgame')) return 'endgame'
  if (stem === 'gemacquisition.min') return 'gemAcquisition'
  if (stem === 'trade_stats') return 'tradeStats'
  if (stem === 'uniques') return 'uniques'
  return null
}

function keyOfParsed(parsed: ParsedMaxrollUrl | null): string | undefined {
  if (!parsed || parsed.kind === 'other') return undefined
  return parsed.kind === 'guide' ? `guide:${parsed.slug}` : `planner:${parsed.id}`
}

/**
 * Embedded Maxroll Path of Exile 2 browser pane (Guide or Maxroll browse tab): sandboxed
 * WebContentsView on the shared `persist:maxroll-poe2` session, plus a passive CDP network tap
 * that captures PoE 2 game data, planner profiles, and guide Remix responses.
 */
export class WebPane extends EventEmitter {
  readonly view: WebContentsView
  private host: BrowserWindow | null = null
  private lastPointerDown = 0
  private compact: boolean
  private readonly adFree: () => boolean
  private toc: TocItem[] = []
  private activeSection: string | undefined
  private readonly capturedKeys = new Set<string>()
  private pendingScroll: number | null = null
  private tapReady = false
  private lastDocSig = ''
  private pendingSection: string | null = null
  private lastPath = ''
  private interacted = false
  private edited = false
  private attachment = 0
  private readonly idle = new PageIdle(() => this.unload())

  constructor(
    readonly which: 'guide' | 'browse',
    ses: Session,
    opts: { compact: boolean; adFree?: () => boolean }
  ) {
    super()
    this.compact = opts.compact
    this.adFree = opts.adFree ?? (() => false)
    this.view = new WebContentsView({
      webPreferences: {
        session: ses,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: true,
        spellcheck: false
      }
    })
    this.wc = this.view.webContents
    this.view.setBackgroundColor('#070709')
    this.view.setVisible(false)
    this.wire()
    this.idle.hidden()
  }

  // The view drops its webContents on close. Delayed page callbacks still need isDestroyed().
  readonly wc: Electron.WebContents

  private wire(): void {
    const wc = this.wc
    wc.setWindowOpenHandler(({ url }) => {
      if (isAllowedPoe2Url(url)) void wc.loadURL(url)
      else if (/^https?:/i.test(url)) this.emit('external', url)
      return { action: 'deny' }
    })
    wc.on('will-navigate', (e, url) => {
      if (!isAllowedPoe2Url(url)) {
        e.preventDefault()
        if (/^https?:/i.test(url)) this.emit('external', url)
      }
    })
    wc.on('will-redirect', (e, url) => {
      if (!isAllowedPoe2Url(url)) e.preventDefault()
    })
    wc.on('dom-ready', () => {
      void wc.insertCSS(BASE_CSS)
      if (this.compact) void wc.insertCSS(COMPACT_CSS, { cssOrigin: 'user' })
      if (this.adFree()) void wc.insertCSS(AD_SLOT_CSS, { cssOrigin: 'user' })
      void wc.executeJavaScript(WATCH_SCRIPT, true).catch(() => undefined)
    })
    wc.on('did-start-loading', () => this.emitState())
    wc.on('did-stop-loading', () => this.emitState())
    wc.on('page-title-updated', () => this.emitState())
    wc.on('input-event', (_e, input) => {
      if (input.type === 'mouseDown') {
        this.lastPointerDown = Date.now()
        this.interacted = true
      }
    })
    wc.on('did-navigate', (_e, url) => {
      this.edited = false
      this.interacted = false
      this.attachment++
      this.emit('navigated')
      this.lastPath = url.split(/[?#]/)[0]
      this.toc = []
      this.activeSection = undefined
      this.emitState()
    })
    wc.on('did-navigate-in-page', (_e, url) => {
      const path = url.split(/[?#]/)[0]
      if (path !== this.lastPath) {
        this.lastPath = path
        this.toc = []
        this.activeSection = undefined
      }
      this.emitState()
      setTimeout(() => void this.afterRender(), 900)
    })
    wc.on('did-finish-load', () => void this.afterRender())
    wc.on('console-message', (ev) => {
      const msg = (ev as unknown as { message?: string }).message ?? ''
      if (msg.startsWith(MSG_PREFIX)) this.onPageMessage(msg.slice(MSG_PREFIX.length))
    })
    wc.on('context-menu', (_e, params) => this.contextMenu(params))
    wc.on('before-input-event', (e, input) => {
      if (input.type !== 'keyDown') return
      this.interacted = true
      const ctrl = input.control || input.meta
      const k = input.key
      if (k === 'Escape' && !ctrl && !input.alt && !input.shift) {
        this.emit('shortcut', 'escape')
      } else if (ctrl && !input.alt && k.toLowerCase() === 'k') {
        e.preventDefault()
        this.emit('shortcut', 'palette')
      } else if (ctrl && !input.alt && tabForDigit(k)) {
        e.preventDefault()
        this.emit('shortcut', `tab:${tabForDigit(k)}`)
      }
    })
    wc.on('render-process-gone', () => this.emitState())
    this.attachTap()
  }

  /** Passive CDP network tap: reads bodies of Maxroll responses the page already requested. */
  private attachTap(): void {
    const dbg = this.wc.debugger
    try {
      dbg.attach('1.3')
    } catch (err) {
      console.warn('[pane] debugger attach failed', err)
      return
    }

    const watched = new Map<
      string,
      {
        url: string
        kind: 'gamedata' | 'planner' | 'remix'
        dataKind?: Poe2GameDataKind
        plannerId?: string
      }
    >()

    dbg.on('message', (_e, method, params) => {
      if (method === 'Network.responseReceived') {
        const url: string = params.response?.url ?? ''
        const status: number = params.response?.status ?? 0
        if (status < 200 || status >= 300) return

        const dataKind = matchGameDataKind(url)
        if (dataKind) {
          watched.set(params.requestId, { url, kind: 'gamedata', dataKind })
          return
        }
        const plannerMatch = PLANNER_RE.exec(url)
        if (plannerMatch) {
          watched.set(params.requestId, { url, kind: 'planner', plannerId: plannerMatch[1] })
          return
        }
        if (REMIX_DATA_RE.test(url)) {
          watched.set(params.requestId, { url, kind: 'remix' })
        }
      } else if (method === 'Network.loadingFinished') {
        const hit = watched.get(params.requestId)
        if (!hit) return
        watched.delete(params.requestId)
        dbg
          .sendCommand('Network.getResponseBody', { requestId: params.requestId })
          .then((res: { body: string; base64Encoded: boolean }) => {
            const text = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body
            this.onTapped(hit, text)
          })
          .catch(() => undefined)
      } else if (method === 'Network.loadingFailed') {
        watched.delete(params.requestId)
      }
    })

    dbg.on('detach', () => {
      this.tapReady = false
    })

    dbg
      .sendCommand('Network.enable', {
        // Maxroll's 26 MB game dictionary can occupy over 50 MB as decoded text.
        maxTotalBufferSize: 128 * 1024 * 1024,
        maxResourceBufferSize: 80 * 1024 * 1024
      })
      .then(() => {
        this.tapReady = true
      })
      .catch((err) => console.warn('[pane] Network.enable failed', err))
  }

  private onTapped(
    hit: { url: string; kind: 'gamedata' | 'planner' | 'remix'; dataKind?: Poe2GameDataKind; plannerId?: string },
    text: string
  ): void {
    if (hit.kind === 'gamedata' && hit.dataKind) {
      this.emit('gamedata', hit.dataKind, text)
      return
    }

    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      return
    }

    const now = Date.now()
    const pageUrl = this.wc.isDestroyed() ? '' : this.wc.getURL()

    if (hit.kind === 'planner' && hit.plannerId) {
      this.emit('planner', hit.plannerId, json)
      const doc = guideFromPlannerResponse(json, plannerPageUrl(hit.plannerId, pageUrl), now)
      if (doc) this.offerDoc(doc)
      return
    }

    if (hit.kind === 'remix') {
      const remixPage = hit.url.split(/[?#]/)[0]
      this.emit('remix', remixPage, json)
      const doc = guideFromRemixData(json, remixPage, now)
      if (doc) this.offerDoc(doc)
    }
  }

  private async afterRender(): Promise<void> {
    const wc = this.wc
    if (wc.isDestroyed()) return
    try {
      await wc.executeJavaScript(WATCH_SCRIPT, true)
      const tocJson: string = await wc.executeJavaScript(READ_TOC, true)
      this.toc = JSON.parse(tocJson) as TocItem[]
      if (this.pendingSection && this.toc.length) {
        const hit = this.matchSection(this.pendingSection)
        if (hit) {
          this.pendingSection = null
          setTimeout(() => this.scrollTo(hit), 250)
        }
      }
      const url = wc.getURL()
      const parsed = parseMaxrollPoe2Url(url)
      if (parsed && (parsed.kind === 'guide' || parsed.kind === 'planner')) {
        const raw: string = await wc.executeJavaScript(READ_LOADER_DATA, true)
        const loader: unknown = JSON.parse(raw)
        if (loader && parsed.kind === 'guide') {
          const doc = guideFromLoaderData(loader, url, Date.now())
          if (doc && doc.slug === parsed.slug) this.offerDoc(doc)
        } else if (loader && parsed.kind === 'planner') {
          const doc = guideFromPlannerResponse(loader, url, Date.now())
          if (doc && doc.plannerId === parsed.id) this.offerDoc(doc)
        }
      }
      if (this.pendingScroll !== null) {
        const y = this.pendingScroll
        this.pendingScroll = null
        void wc.executeJavaScript(scrollToY(y), true).catch(() => undefined)
      }
    } catch {
      /* page not ready or navigated away */
    }
    this.emitState()
  }

  private offerDoc(doc: GuideDoc): void {
    const parsed = parseMaxrollPoe2Url(this.wc.isDestroyed() ? '' : this.wc.getURL())
    const pageKey = keyOfParsed(parsed)
    if (parsed && parsed.kind === 'guide' && pageKey !== doc.key && doc.key.startsWith('planner:')) {
      // Embedded planner on a guide page: the 'planner' event already delivers it for merging into the guide.
      return
    }
    if (!doc.toc.length && this.toc.length) doc = { ...doc, toc: this.toc }
    const sig = `${doc.key}|${doc.url}|${doc.updated ?? ''}|${doc.profile?.date ?? ''}|${doc.profile ? 1 : 0}|${doc.toc.length}`
    this.capturedKeys.add(doc.key)
    if (sig === this.lastDocSig) return
    this.lastDocSig = sig
    this.emit('guide', doc)
    this.emitState()
  }

  private onPageMessage(msg: string): void {
    if (msg.startsWith('section:')) {
      this.activeSection = msg.slice(8) || undefined
      this.emitState()
    } else if (msg.startsWith('scroll:')) {
      this.emit('scroll', Number(msg.slice(7)) || 0)
    } else if (msg === 'edited') {
      this.edited = true
    } else if (msg === 'keyboard:off') {
      this.emit('keyboard', false)
    } else if (msg === 'keyboard:on' && Date.now() - this.lastPointerDown < 1500) {
      this.emit('keyboard', true)
    }
  }

  private contextMenu(params: Electron.ContextMenuParams): void {
    const sel = params.selectionText?.trim()
    const items: Electron.MenuItemConstructorOptions[] = []
    if (sel) {
      items.push(
        { label: 'Pin to HUD', click: () => this.emit('pin-text', sel) },
        { type: 'separator' },
        { role: 'copy' }
      )
    }
    if (params.linkURL && isAllowedPoe2Url(params.linkURL)) {
      items.push({ label: 'Open link here', click: () => void this.wc.loadURL(params.linkURL) })
    }
    if (params.linkURL && /^https?:/i.test(params.linkURL)) {
      items.push({ label: 'Open link in browser', click: () => void shell.openExternal(params.linkURL) })
    }
    if (params.isEditable) items.push({ role: 'cut' }, { role: 'copy' }, { role: 'paste' })
    if (!items.length) {
      items.push(
        { label: 'Back', enabled: this.wc.navigationHistory.canGoBack(), click: () => this.wc.navigationHistory.goBack() },
        { label: 'Reload', click: () => this.wc.reload() }
      )
    }
    this.emit('menu', true)
    const host = this.host && !this.host.isDestroyed() ? this.host : undefined
    Menu.buildFromTemplate(items).popup({ window: host, callback: () => this.emit('menu', false) })
  }

  state(): WebState {
    const wc = this.wc
    const url = wc.isDestroyed() ? '' : wc.getURL()
    const parsed = url ? parseMaxrollPoe2Url(url) : null
    const pageKey = keyOfParsed(parsed)
    return {
      which: this.which,
      url,
      title: wc.isDestroyed() ? '' : wc.getTitle(),
      loading: !wc.isDestroyed() && wc.isLoading(),
      canGoBack: !wc.isDestroyed() && wc.navigationHistory.canGoBack(),
      canGoForward: !wc.isDestroyed() && wc.navigationHistory.canGoForward(),
      pageKind: parsed?.kind === 'guide' ? 'guide' : parsed?.kind === 'planner' ? 'planner' : 'other',
      pageKey,
      captured: Boolean(pageKey && this.capturedKeys.has(pageKey)),
      toc: this.toc,
      activeSection: this.activeSection
    }
  }

  private emitState(): void {
    this.emit('state', this.state())
  }

  attach(win: BrowserWindow, rect: Rect): void {
    if (this.host !== win) {
      this.attachment++
      this.detach()
      win.contentView.addChildView(this.view)
      this.host = win
    }
    this.idle.visible()
    this.view.setBounds(roundRect(rect))
    this.view.setVisible(true)
  }

  detach(): void {
    if (this.host && !this.host.isDestroyed()) {
      try {
        this.host.contentView.removeChildView(this.view)
      } catch {
        /* already removed */
      }
    }
    this.host = null
    if (!this.wc.isDestroyed()) this.view.setVisible(false)
    this.idle.hidden()
  }

  private unload(): boolean {
    const wc = this.wc
    if (this.host || wc.isDestroyed()) return true
    const state = this.state()
    if (!canUnload({ url: state.url, interacted: this.interacted, active: !!this.host,
      edited: this.edited, playing: wc.isCurrentlyAudible(), loading: state.loading })) {
      return !state.loading && !wc.isCurrentlyAudible()
    }
    // A hidden page can miss a scroll event. Ask for its position once and
    // abort if it changed, was reattached or received input in the meantime.
    const attachment = this.attachment
    void wc.executeJavaScript('window.__poe2gWatch && !window.__poe2gEdited ? window.scrollY : null')
      .then((scroll: unknown) => {
        if (typeof scroll !== 'number' || !Number.isFinite(scroll) || this.host || this.edited ||
          attachment !== this.attachment || wc.isDestroyed() || wc.isLoading() ||
          wc.isCurrentlyAudible() || wc.getURL() !== state.url) return
        const entries = wc.navigationHistory.getAllEntries()
        const index = wc.navigationHistory.getActiveIndex()
        if (!entries[index] || entries[index].url !== state.url || !entries.every(e => isAllowedPoe2Url(e.url))) return
        const page: SleepingPage = { state, entries, index, scroll }
        this.emit('sleep', page)
      }).catch(() => undefined)
    return true
  }

  restore(page: SleepingPage) {
    const { state, entries, index } = page
    if (state.captured && state.pageKey) this.capturedKeys.add(state.pageKey)
    this.pendingScroll = page.scroll ?? null
    const wc = this.wc
    // Restore directly into a fresh WebContents. No navigation or page state is written to disk.
    void wc.navigationHistory.restore({ entries, index }).catch(() => {
      if (!wc.isDestroyed() && !wc.getURL()) this.load(state.url, { scrollY: page.scroll })
    })
  }

  isAttached(): boolean {
    return this.host !== null
  }

  setBounds(rect: Rect): void {
    if (this.host) this.view.setBounds(roundRect(rect))
  }

  load(url: string, opts: { scrollY?: number } = {}): void {
    if (!isAllowedPoe2Url(url)) return
    if (!this.host) this.idle.hidden()
    this.pendingScroll = opts.scrollY ?? null
    void this.wc.loadURL(url).catch(() => undefined)
  }

  setCompact(on: boolean): void {
    this.compact = on
    if (!this.wc.isDestroyed()) this.wc.reload()
  }

  private matchSection(match: string): string | undefined {
    const m = match.toLowerCase()
    const words = m.split(/[^a-z0-9]+/).filter((w) => w.length > 2)
    const exact = this.toc.find((t) => t.id.toLowerCase() === m)
    if (exact) return exact.id
    const byId = this.toc.find((t) => t.id.toLowerCase().includes(m) || m.includes(t.id.toLowerCase()))
    if (byId) return byId.id
    const byWords = this.toc.find((t) =>
      words.some((w) => t.title.toLowerCase().includes(w) || t.id.toLowerCase().includes(w))
    )
    return byWords?.id
  }

  scrollToMatch(match: string): void {
    const hit = !this.wc.isLoading() && this.toc.length ? this.matchSection(match) : undefined
    if (hit) this.scrollTo(hit)
    else {
      this.pendingSection = match
      setTimeout(() => {
        if (this.pendingSection === match) this.pendingSection = null
      }, 20000)
    }
  }

  scrollTo(section: string): void {
    void this.wc.executeJavaScript(scrollToSection(section), true).catch(() => undefined)
  }

  async pageText(): Promise<string | null> {
    if (this.wc.isDestroyed() || !this.wc.getURL()) return null
    try {
      return (await this.wc.executeJavaScript(READ_TEXT, true)) as string
    } catch {
      return null
    }
  }

  nav(action: 'back' | 'forward' | 'reload' | 'stop'): void {
    const h = this.wc.navigationHistory
    if (action === 'back' && h.canGoBack()) h.goBack()
    else if (action === 'forward' && h.canGoForward()) h.goForward()
    else if (action === 'reload') this.wc.reload()
    else if (action === 'stop') this.wc.stop()
  }

  get tapping(): boolean {
    return this.tapReady
  }

  destroy(): void {
    this.detach()
    this.idle.visible()
    this.removeAllListeners()
    try {
      if (this.wc.debugger.isAttached()) this.wc.debugger.detach()
    } catch {
      /* ignore */
    }
    this.wc.close()
  }
}

function roundRect(r: Rect): Rect {
  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.max(1, Math.round(r.width)),
    height: Math.max(1, Math.round(r.height))
  }
}

function plannerPageUrl(id: string, pageUrl: string): string {
  if (id && pageUrl.includes(`/poe2/planner/${id}`)) return pageUrl
  return `https://maxroll.gg/poe2/planner/${id}`
}
