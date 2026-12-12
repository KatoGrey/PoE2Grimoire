import { screen } from 'electron'
import type { BubblePayload, CompanionState, InlayHint, Poe2GearItem } from '@shared/poe2-types'
import type { Settings } from '@shared/types'
import type { GameDataStore } from '../gamedata/store'
import { resolveSlotCandidates } from '../poe2/clipboard-parser'
import { Market, currencyType, marketKey, uniqueTypes, type Category } from './market'
import {
  buildHints,
  nearestTitle,
  readableTitle,
  gearTip,
  inside,
  tooltipBounds,
  tooltipStack,
  type Box,
  type Point,
  type TextLine
} from './hover'
import { HoverReader } from './reader'

interface InlayPort {
  game: () => Box | undefined
  available: () => boolean
  inspectHeld: () => boolean
  cloud: () => boolean
  hwnd: () => bigint
  keys: import('./snapshot').SnapshotPort['keys']
  avoid: () => Box[]
  current: () => BubblePayload | null
  build: () => { state: CompanionState; gear: Poe2GearItem[] }
  show: (cursor: Point, bounds: Box, hint: InlayHint, type?: Category, stack?: number) => void
  hide: () => void
  changed: () => void
}

type Target = { name: string; icon?: string; type?: Category; itemClass?: string }
type Advice = { hints: Map<string, InlayHint>; gear: Poe2GearItem[] }

function slotTarget(base: Target | undefined, gear: Poe2GearItem[]) {
  if (!base?.itemClass || base.type) return
  const slots = resolveSlotCandidates(base.itemClass)
  return gear.find((g) => slots.includes(g.slot) && g.name)
}

export class Inlays {
  readonly market = new Market()
  readonly status = { reader: 'Off', market: 'Off', league: '', leagues: [] as string[] }
  private prices = new Map<string, Target>()
  private bases = new Map<string, Target>()
  private indexed?: unknown
  private reader?: HoverReader
  private revision = 0
  private advice?: Advice
  private buildAdvice(): Advice {
    // The same captured frame can contain hundreds of labels.
    if (!this.advice) {
      const { state, gear } = this.port.build()
      this.advice = { hints: buildHints(state, gear, this.port.cloud()), gear }
      queueMicrotask(() => {
        this.advice = undefined
      })
    }
    return this.advice
  }

  private classify(key: string) {
    const base = this.bases.get(key)
    if (this.options?.prices) {
      const price = this.prices.get(key)
      if (price?.type?.startsWith('Unique')) return 'unique'
      if (base?.type || price) return 'other'
    }
    if (!this.options?.guide) return
    const { hints, gear } = this.buildAdvice()
    if (base?.itemClass && !base.type && (hints.has(key) || slotTarget(base, gear))) return 'base'
    if (hints.has(key)) return 'other'
  }

  private known(text: string) {
    this.index()
    return !!this.classify(marketKey(text))
  }
  clear() {
    this.reader?.clear()
  }
  private options?: Settings['inlay']
  constructor(
    private file: string,
    private data: GameDataStore,
    private port: InlayPort
  ) {}

  configure(options: Settings['inlay'], league: string) {
    const marketChanged =
      this.status.league !== league ||
      options.prices !== this.options?.prices ||
      options.hover !== this.options?.hover
    this.options = options
    this.status.league = league
    if (marketChanged) {
      this.prices.clear()
      const revision = ++this.revision
      this.status.market = options.prices ? 'Loading rates' : 'Off'
      if (options.prices) void this.loadMarket(league, revision)
    }
    this.reader?.stop()
    this.reader = undefined
    this.status.reader = 'Off'
    if (!options.hover || (!options.prices && !options.guide)) return
    this.reader = new HoverReader(
      this.file,
      this.port.inspectHeld,
      () => {
        if (!this.port.available()) return
        const cursor = screen.getCursorScreenPoint()
        const area = this.port.game()
        if (!area || !inside(cursor, area) || this.port.avoid().some((b) => inside(cursor, b))) return
        return cursor
      },
      () => this.port.hide(),
      (cursor, lines) => this.recognize(cursor, lines),
      (msg) => {
        this.status.reader = msg
        this.port.changed()
      },
      {
        game: () => (this.port.available() ? this.port.game() : undefined),
        keys: this.port.keys,
        cloud: this.port.cloud,
        hwnd: this.port.hwnd,
        delay: options.delay,
        avoid: () => this.port.avoid(),
        known: (text) => this.known(text),
        toDip: (r) => screen.screenToDipRect(null, r),
        toPhysical: (r) => screen.dipToScreenRect(null, r)
      }
    )
    this.reader.start()
  }

  stop() {
    this.revision++
    this.reader?.stop()
  }

  private async loadMarket(league: string, revision: number) {
    this.status.leagues = await this.market.leagues()
    if (this.revision !== revision) return
    const types: Category[] = this.options?.hover ? ['Currency', ...uniqueTypes] : ['Currency']
    for (const type of types) {
      if (this.revision !== revision) break
      const rows = await this.market.load(league, type)
      if (this.revision !== revision) break
      if (rows)
        for (const [key, row] of rows)
          this.prices.set(key, {
            name: row.name,
            type,
            icon: this.data.lookup().itemBase(row.baseType ?? row.name).icon
          })
      if (type === 'Currency') {
        this.status.market = rows?.size
          ? rows.size + ' currency rates'
          : rows
            ? 'No currency rates in this league'
            : 'Market unavailable'
        this.port.changed()
      }
      if (!rows) break
      if (types.length > 1) await new Promise((resolve) => setTimeout(resolve, 800))
    }
  }

  private index() {
    const raw = this.data.get('data') as
      | { items?: Record<string, { name?: string; item_class?: string }> }
      | undefined
    if (this.indexed === raw) return
    this.indexed = raw
    this.bases.clear()
    const lookup = this.data.lookup()
    for (const [id, entry] of Object.entries(raw?.items ?? {})) {
      if (!entry || typeof entry.name !== 'string' || typeof entry.item_class !== 'string') continue
      const itemClass = entry.item_class
      const currency = /currency|soulcore/i.test(itemClass)
      if (!currency && !resolveSlotCandidates(itemClass).length) continue
      const key = marketKey(entry.name)
      if (key.length < 4 || this.bases.has(key)) continue
      this.bases.set(key, {
        name: entry.name,
        icon: lookup.itemBase(id).icon,
        itemClass,
        type: currency ? currencyType(entry.name) : undefined
      })
    }
  }

  private recognize(cursor: Point, raw: TextLine[]) {
    const area = this.port.game()
    if (!area || !this.options) return
    this.index()
    const avoid = this.port.avoid()
    const current = this.port.current()
    const lines = raw
      .map((l) => ({
        ...screen.screenToDipRect(null, { x: l.x, y: l.y, width: l.width, height: l.height }),
        text: l.text
      }))
      .filter(
        (l) => l.height >= 6 && !avoid.some((b) => inside({ x: l.x + l.width / 2, y: l.y + l.height / 2 }, b))
      )
    const match = nearestTitle(
      cursor,
      lines.filter((l) => readableTitle(area, l)),
      (key) => this.classify(key)
    )
    if (!match) {
      this.port.hide()
      return
    }
    const { key, line: title } = match
    const base = this.bases.get(key)
    const price = this.prices.get(key)
    const type = this.options.prices ? (price?.type ?? base?.type) : undefined
    const advice = this.options.guide ? this.buildAdvice() : undefined
    let hint = advice?.hints.get(key)
    if (!hint && type) {
      hint = {
        name: price?.name ?? base!.name,
        caption: type.startsWith('Unique') ? 'Unique · market range' : 'Currency · per item',
        icon: base?.icon ?? price?.icon
      }
    } else if (!hint && base?.itemClass && advice) {
      const target = slotTarget(base, advice.gear)
      if (target) {
        const priorities = [...target.priority.required, ...target.priority.optional]
          .slice(0, 3)
          .map((x) => x.label)
          .join(' · ')
        hint = {
          name: base.name,
          icon: base.icon,
          caption: target.slotLabel + ' · Aim for ' + target.name,
          detail: target.notes || priorities || gearTip(this.port.cloud())
        }
      }
    }
    if (!hint) {
      this.port.hide()
      return
    }
    const stack = type && !type.startsWith('Unique') ? (match.stack ?? tooltipStack(title, lines)) : undefined
    if (
      current?.kind === 'inlay' &&
      current.source === 'hover' &&
      current.hint.name === hint.name &&
      (current.price?.status !== 'quoted' || current.price.stack === stack)
    )
      return
    this.port.show(cursor, tooltipBounds(title, area, lines), hint, type, stack)
  }
}
