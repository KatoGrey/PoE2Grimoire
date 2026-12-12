import { feedback } from '../../shared/inspection'
import { screen } from 'electron'
import type {
  BubblePayload,
  CompanionState,
  Ee2MapStat,
  InlayHint,
  PassiveTreeViewModel,
  Poe2BuildSheet,
  Poe2GearItem
} from '@shared/poe2-types'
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
import {
  buildOcrUncutGemHint,
  collectTooltipBodyLines,
  evaluateOcrGearMods,
  matchOcrPassiveNode,
  parseOcrUncutGem,
  parseOcrWaystone,
  type PassiveRouteProgress
} from './ocr-intelligence'
import { HoverReader } from './reader'

export interface InlayBuildContext {
  state: CompanionState
  gear: Poe2GearItem[]
  sheet?: Poe2BuildSheet
  tree?: PassiveTreeViewModel | null
  markerOrder?: number
  passiveProgress?: PassiveRouteProgress
  anointPassiveName?: string
  characterLevel?: number
  stepIndex?: number
  checkedGems?: Record<string, boolean>
  ee2Rules?: Ee2MapStat[]
}

interface InlayPort {
  game: () => Box | undefined
  available: () => boolean
  inspectHeld: () => boolean
  busy?: () => boolean
  cloud: () => boolean
  cloudBrowser?: () => boolean
  hwnd: () => bigint
  stream?: () => { hwnd: bigint; browser: boolean }
  keys: import('./snapshot').SnapshotPort['keys']
  avoid: () => Box[]
  current: () => BubblePayload | null
  build: () => InlayBuildContext
  show: (cursor: Point, bounds: Box, hint: InlayHint, type?: Category, stack?: number) => void
  missed?: (point:Point, title:string, suggestion:string)=>void
  hide: () => void
  changed: () => void
}

type Target = { name: string; icon?: string; type?: Category; itemClass?: string }
type Advice = {
  hints: Map<string, InlayHint>
  ctx: InlayBuildContext
  gemKeys: Set<string>
  treeKeys: Set<string>
}

function slotTarget(base: Target | undefined, gear: Poe2GearItem[]) {
  if (!base?.itemClass || base.type) return
  const slots = resolveSlotCandidates(base.itemClass)
  return gear.find((g) => slots.includes(g.slot) && g.name)
}

export class Inlays {
  readonly market = new Market()
  private matched = false
  private cachedLabel = false
  readonly status: NonNullable<import('../../shared/types').AppState['inlayStatus']> = { reader: 'Off', market: 'Off', league: '', leagues: [] as string[] }
  private prices = new Map<string, Target>()
  private bases = new Map<string, Target>()
  private indexed?: unknown
  private reader?: HoverReader
  private revision = 0
  private advice?: Advice
  private buildAdvice(): Advice {
    // The same captured frame can contain hundreds of labels.
    if (!this.advice) {
      const ctx = this.port.build()
      const { state, gear } = ctx
      const gemKeys = new Set<string>()
      for (const group of state.skillStep?.groups ?? []) {
        if (group.enabled === false) continue
        gemKeys.add(marketKey(group.active.name))
        for (const sup of group.supports) gemKeys.add(marketKey(sup.name))
      }
      const treeKeys = new Set<string>()
      for (const node of ctx.tree?.nodes ?? []) {
        if (node.taken && (node.kind === 'notable' || node.kind === 'keystone')) {
          const k = marketKey(node.name)
          if (k.length >= 4) treeKeys.add(k)
        }
      }
      if (ctx.anointPassiveName) {
        const ak = marketKey(ctx.anointPassiveName)
        if (ak.length >= 4) treeKeys.add(ak)
      }
      this.advice = { hints: buildHints(state, gear, this.port.cloud()), ctx, gemKeys, treeKeys }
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
    const { hints, ctx, treeKeys } = this.buildAdvice()
    if (base?.itemClass && !base.type && (hints.has(key) || slotTarget(base, ctx.gear))) return 'base'
    if (hints.has(key) || treeKeys.has(key)) return 'other'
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
    this.status.lastRead = undefined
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
        cloudBrowser: this.port.cloudBrowser,
        hwnd: this.port.hwnd,
        stream: this.port.stream,
        delay: options.delay,
        streamDelay: options.streamDelay,
        onRead: (point, scan)=>{
          const message=feedback(scan.lines,scan.nearby,scan.hits,this.matched)
          this.status.lastRead={message,elapsed:scan.elapsed,stream:scan.stream,matched:this.matched,at:Date.now()}
          if (!this.matched && !scan.hits && this.port.available()) {
            this.port.missed?.(point,message,!scan.lines?'Keep the English tooltip visible. Increase text size or check OCR in Settings.':
              scan.stream?'Try a larger stream window or check the name in Market.':'Try Ctrl+C on the item or check the name in Market.')
          }
          this.port.changed()
        },
        avoid: () => this.port.avoid(),
        known: (text) => this.known(text),
        onCachedHit: (cursor, line) => this.recognize(cursor, [line], true),
        toDip: (r) => screen.screenToDipRect(null, r),
        toPhysical: (r) => screen.dipToScreenRect(null, r)
      },
      () => ({
        enabled: this.options?.autoHover === true,
        dwellMs: this.options?.dwellMs ?? 260,
        busy: () => this.port.busy?.() ?? false
      })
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

  private presentHint(
    cursor: Point,
    area: Box,
    lines: TextLine[],
    title: TextLine,
    hint: InlayHint,
    type?: Category,
    stack?: number
  ) {
    this.matched = true
    const readQuality = this.cachedLabel ? 'Cached label · Re-scan for rolls' :
      lines.length > 1 ? 'OCR · Verify visible rolls' : 'OCR · Name only'
    hint = {...hint,readQuality}
    const current = this.port.current()
    if (
      current?.kind === 'inlay' &&
      current.source === 'hover' &&
      current.hint.name === hint.name &&
      current.hint.caption === hint.caption &&
      current.hint.detail === hint.detail &&
      current.hint.readQuality === hint.readQuality &&
      current.hint.tone === hint.tone &&
      (current.price?.status !== 'quoted' || current.price.stack === stack)
    )
      return
    this.port.show(cursor, tooltipBounds(title, area, lines), hint, type, stack)
  }

  private recognize(cursor: Point, raw: TextLine[], cached = false) {
    this.matched = false
    this.cachedLabel = cached
    const area = this.port.game()
    if (!area || !this.options) return
    this.index()
    const avoid = this.port.avoid()
    const lines = raw
      .map((l) => ({
        ...screen.screenToDipRect(null, { x: l.x, y: l.y, width: l.width, height: l.height }),
        text: l.text
      }))
      .filter(
        (l) => l.height >= 6 && !avoid.some((b) => inside({ x: l.x + l.width / 2, y: l.y + l.height / 2 }, b))
      )

    const advice = this.options.guide ? this.buildAdvice() : undefined
    const match = nearestTitle(
      cursor,
      lines.filter((l) => readableTitle(area, l)),
      (key) => this.classify(key)
    )
    const matchDist = match ? Math.sqrt(match.distance) : Infinity

    // 1. Specialized OCR intelligence: Uncut Gems & Waystones (only when at least as close as nearestTitle!)
    if (!cached && advice?.ctx.sheet) {
      const uncut = parseOcrUncutGem(lines, cursor)
      const waystone = parseOcrWaystone(lines, cursor, advice.ctx.sheet, advice.ctx.ee2Rules)

      if (uncut && uncut.distance <= matchDist && (!waystone || uncut.distance <= waystone.distance)) {
        const hint = buildOcrUncutGemHint(uncut, advice.ctx.sheet, {
          characterLevel: advice.ctx.characterLevel,
          stepIndex: advice.ctx.stepIndex,
          variantIndex: advice.ctx.sheet.variantIndex,
          checkedGems: advice.ctx.checkedGems,
          lookup: this.data.lookup()
        })
        this.presentHint(cursor, area, lines, uncut.title, hint)
        return
      }

      if (waystone && waystone.distance <= matchDist) {
        this.presentHint(cursor, area, lines, waystone.title, waystone.hint)
        return
      }
    }

    const passive = advice?.ctx.tree
      ? matchOcrPassiveNode(
          lines,
          cursor,
          advice.ctx.tree,
          advice.ctx.markerOrder ?? 0,
          advice.ctx.anointPassiveName,
          { progress: advice.ctx.passiveProgress, cachedLabelOnly: cached }
        )
      : null

    if (!match) {
      if (passive) {
        this.presentHint(cursor, area, lines, passive.title, passive.hint)
        return
      }
      this.port.hide()
      return
    }

    const { key, line: title } = match
    const base = this.bases.get(key)
    const price = this.prices.get(key)
    const type = this.options.prices ? (price?.type ?? base?.type) : undefined

    // Upgrade passive notable/keystone matches only when passive is at least as close as nearestTitle
    // and nearestTitle is not a currency, unique, equipment base, or skill/support gem.
    if (passive && passive.distance <= matchDist && !type && !base?.itemClass && !advice?.gemKeys.has(key)) {
      this.presentHint(cursor, area, lines, passive.title, passive.hint)
      return
    }

    let hint = advice?.hints.get(key)
    if (!cached && advice?.ctx.tree && hint?.caption.startsWith('Passive tree ·')) {
      hint = undefined
    }
    let matchedTarget: Poe2GearItem | undefined

    if (!hint && type) {
      hint = {
        name: price?.name ?? base!.name,
        caption: type.startsWith('Unique') ? 'Unique · market range' : 'Currency · per item',
        icon: base?.icon ?? price?.icon
      }
    } else if (!hint && base?.itemClass && advice) {
      matchedTarget = slotTarget(base, advice.ctx.gear)
      if (matchedTarget) {
        const priorities = [...matchedTarget.priority.required, ...matchedTarget.priority.optional]
          .slice(0, 3)
          .map((x) => x.label)
          .join(' · ')
        hint = {
          name: base.name,
          icon: base.icon,
          caption: matchedTarget.slotLabel + ' · Aim for ' + matchedTarget.name,
          detail: matchedTarget.notes || priorities || gearTip(this.port.cloud())
        }
      }
    } else if (hint && base?.itemClass && !type && advice) {
      matchedTarget =
        advice.ctx.gear.find(
          (g) => marketKey(g.name) === key || (g.baseType && marketKey(g.baseType) === key)
        ) ?? slotTarget(base, advice.ctx.gear)
    }

    // 2. Rare/Magic Equipment OCR mod priority matching
    if (hint && base?.itemClass && !type && matchedTarget) {
      const bodyTexts = collectTooltipBodyLines(title, lines).map((l) => l.text)
      const evalRes = evaluateOcrGearMods(base.name, matchedTarget, bodyTexts)
      if (evalRes) {
        const detail = matchedTarget.notes ? `${matchedTarget.notes} · ${evalRes.summary}` : evalRes.summary
        hint = {
          ...hint,
          detail,
          ...(evalRes.tone ? { tone: evalRes.tone } : {})
        }
      }
    }

    if (!hint) {
      if (passive) {
        this.presentHint(cursor, area, lines, passive.title, passive.hint)
        return
      }
      this.port.hide()
      return
    }

    const stack = type && !type.startsWith('Unique') ? (match.stack ?? tooltipStack(title, lines)) : undefined
    this.presentHint(cursor, area, lines, title, hint, type, stack)
  }
}
