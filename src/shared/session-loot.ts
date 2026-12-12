// Pure Session Loot & Exalted/hr Farming Tracker calculations.
// Zero Node or Electron runtime imports so main, Journey, Bubble, and HUD can share it directly.

import { indexFor } from './deal-math'
import type { EconomyResponse } from './economy'
import type { AppState } from './types'

export const SESSION_LOOT_LIMIT = 500
export const SESSION_LOOT_STORE_LIMIT = 20_000

export interface SessionLootDrop {
  id: string
  name: string
  count: number
  unitPriceEx?: number
  at: number
  zone?: string
  league?: string
  character?: string
}

export interface SessionLootTopDrop {
  name: string
  count: number
  unitPriceEx: number
  totalExalted: number
}

export interface SessionLootSummary {
  totalExalted: number
  totalDivine?: number
  exaltedPerHour?: number
  divinePerHour?: number
  exaltedPerZone?: number
  dropCount: number
  unpricedCount: number
  topDrops: SessionLootTopDrop[]
}

const MIN_PACE_ELAPSED_MS = 60_000
const MS_PER_HOUR = 3_600_000

const EXALTED_ALIASES = new Set(['exalted orb', 'exalted', 'ex'])
const DIVINE_ALIASES = new Set(['divine orb', 'divine', 'div'])

function finitePositive(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined
}

function finiteNonNeg(v: unknown): number | undefined {
  return typeof v === 'number' && v >= 0 && v <= Number.MAX_SAFE_INTEGER ? v : undefined
}

export function lootLeague(state: Pick<AppState, 'settings' | 'ee2' | 'character'>): string {
  return state.settings.inlay.league || state.ee2.config?.leagueId || state.character.league || 'Standard'
}

/** Pre-release entries had no scope. Bind them once, including the unnamed character. */
export function tagLegacyLoot(drops: readonly SessionLootDrop[], league: string, characterName: string) {
  return drops.map((drop) => ({
    ...drop,
    league: drop.league ?? league.trim(),
    character: drop.character ?? characterName.trim()
  }))
}

function inScope(drop: SessionLootDrop, league: string, characterName: string) {
  return drop.league === league.trim() && drop.character === characterName.trim()
}

export function scopedSessionLoot(drops: readonly SessionLootDrop[], league: string, characterName: string) {
  return drops.filter((drop) => inScope(drop, league, characterName))
}

export function clearSessionLoot(drops: readonly SessionLootDrop[], league: string, characterName: string) {
  return drops.filter((drop) => !inScope(drop, league, characterName))
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

/** Normalize the price list once for a full log. An unknown price stays distinct from an explicit zero. */
export function sessionLootPrices(rates: Record<string, number>) {
  const exact = new Map<string, number>()
  let divineRate: number | undefined

  for (const [k, rawVal] of Object.entries(rates)) {
    const val = finitePositive(rawVal)
    if (val === undefined) continue
    const lower = k.trim().toLowerCase()
    if (!lower) continue
    exact.set(lower, val)
    if (DIVINE_ALIASES.has(lower)) {
      divineRate = val
    }
  }

  function unitEx(drop: Pick<SessionLootDrop, 'name' | 'unitPriceEx'>) {
    const lower = drop.name.trim().toLowerCase()
    if (EXALTED_ALIASES.has(lower)) return 1
    if (DIVINE_ALIASES.has(lower) && divineRate !== undefined) return divineRate
    return exact.get(lower) ?? finiteNonNeg(drop.unitPriceEx)
  }
  return { unitEx, divineRate }
}

/**
 * Resolve a single drop's unit value in Exalted Orbs using live rates,
 * treating `Exalted Orb = 1` and falling back to recorded `unitPriceEx`.
 */
export function resolveDropUnitEx(
  drop: Pick<SessionLootDrop, 'name' | 'unitPriceEx'>,
  rates: Record<string, number>
): number {
  return sessionLootPrices(rates).unitEx(drop) ?? 0
}

/**
 * Build a name -> Exalted Orb price map from a poe.ninja `EconomyResponse`.
 */
export function buildExaltedRatesMap(
  economy?: EconomyResponse | null,
  league = economy?.league ?? '',
  now = Date.now()
): Record<string, number> {
  const map: Record<string, number> = { 'Exalted Orb': 1 }
  // The market index uses one primary unit for every row, including Exalted.
  // It excludes stale boards and ambiguous, untraded or variant prices.
  const index = indexFor(economy ?? undefined, league, now)
  const perEx = finitePositive(index.get('Exalted Orb'))
  if (!perEx) return map
  for (const [name, amount] of index) {
    const value = finitePositive(amount / perEx)
    if (value && value <= Number.MAX_SAFE_INTEGER) map[name] = value
  }
  return map
}

/**
 * Summarize a farming session's loot drops, re-valuing drops live against `rates`.
 * Guards `exaltedPerHour` / `divinePerHour` until elapsed >= 60s to prevent infinity spikes.
 */
export function summarizeSessionLoot(
  drops: readonly SessionLootDrop[],
  startedAt: number | undefined,
  now: number,
  visits: number,
  rates: Record<string, number>
): SessionLootSummary {
  const prices = sessionLootPrices(rates)
  const { divineRate } = prices
  const grouped = new Map<string, SessionLootTopDrop>()

  let totalExalted = 0
  let dropCount = 0
  let unpricedCount = 0
  let firstDrop = Infinity

  for (const drop of drops) {
    const count = finitePositive(drop.count)
    if (count === undefined) continue
    const name = drop.name.trim()
    if (!name) continue

    const lower = name.toLowerCase()
    const price = prices.unitEx(drop)
    if (price === undefined) unpricedCount += count
    const unitEx = price ?? 0
    const valueEx = unitEx * count
    if (Number.isFinite(drop.at)) firstDrop = Math.min(firstDrop, drop.at)
    totalExalted += valueEx
    dropCount += count

    const prev = grouped.get(lower)
    if (prev) {
      prev.count += count
      prev.totalExalted += valueEx
      if (unitEx > 0) prev.unitPriceEx = unitEx
    } else {
      grouped.set(lower, {
        name,
        count,
        unitPriceEx: unitEx,
        totalExalted: valueEx
      })
    }
  }

  const totalDivine = divineRate !== undefined ? round2(totalExalted / divineRate) : undefined

  // Persisted drops can predate a restarted Client.txt tracker. Count all of
  // their wall time, and suppress per-zone pace when visits cover only a part.
  const elapsedMs =
    typeof startedAt === 'number' && Number.isFinite(startedAt) && Number.isFinite(now)
      ? Math.max(0, now - Math.min(startedAt, firstDrop))
      : 0

  let exaltedPerHour: number | undefined
  let divinePerHour: number | undefined
  if (elapsedMs >= MIN_PACE_ELAPSED_MS) {
    const hours = elapsedMs / MS_PER_HOUR
    exaltedPerHour = round2(totalExalted / hours)
    if (divineRate !== undefined) {
      divinePerHour = round2(totalExalted / hours / divineRate)
    }
  }

  const validVisits = Number.isSafeInteger(visits) && startedAt !== undefined && startedAt <= firstDrop ? visits : 0
  const exaltedPerZone = validVisits > 0 ? round2(totalExalted / validVisits) : undefined

  const topDrops = Array.from(grouped.values())
    .map((d) => ({ ...d, totalExalted: round2(d.totalExalted), unitPriceEx: round2(d.unitPriceEx) }))
    .sort((a, b) => b.totalExalted - a.totalExalted || b.count - a.count || a.name.localeCompare(b.name))

  return {
    totalExalted: round2(totalExalted),
    ...(totalDivine !== undefined ? { totalDivine } : {}),
    ...(exaltedPerHour !== undefined ? { exaltedPerHour } : {}),
    ...(divinePerHour !== undefined ? { divinePerHour } : {}),
    ...(exaltedPerZone !== undefined ? { exaltedPerZone } : {}),
    dropCount,
    unpricedCount,
    topDrops
  }
}

export function formatExAmount(val: number): string {
  if (!Number.isFinite(val)) return '0'
  if (Math.abs(val) >= 100) return Math.round(val).toLocaleString()
  if (Math.abs(val) >= 10) return Number(val.toFixed(1)).toString()
  return Number(val.toFixed(2)).toString()
}

/** Compact 1-line HUD pace string (e.g. `+45 ex · 90 ex/hr` or `+12 ex`). */
export function formatLootPace(summary: SessionLootSummary): string {
  const { unpricedCount, dropCount, exaltedPerHour } = summary
  const pending = unpricedCount ? `${unpricedCount} unpriced` : ''
  if (pending && unpricedCount === dropCount) return pending
  const total = `+${formatExAmount(summary.totalExalted)} ex`
  const pace = exaltedPerHour === undefined ? '' : `${formatExAmount(exaltedPerHour)} ex/hr`
  return [total, pace, pending].filter(Boolean).join(' · ')
}

export function sanitizeSessionLoot(raw: unknown): SessionLootDrop[] {
  if (!Array.isArray(raw)) return []
  const out: SessionLootDrop[] = []
  const counts = new Map<string, number>()
  for (const item of raw.slice(-SESSION_LOOT_STORE_LIMIT).reverse()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Partial<SessionLootDrop>
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 80) : ''
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim().slice(0, 120) : ''
    const count = finitePositive(rec.count)
    const at = finitePositive(rec.at)
    if (!id || !name || !count || !Number.isSafeInteger(count) || count > 100_000 || !at || !Number.isSafeInteger(at)) continue
    const unitPriceEx = finiteNonNeg(rec.unitPriceEx)
    const zone = typeof rec.zone === 'string' && rec.zone.trim() ? rec.zone.trim().slice(0, 80) : undefined
    const league = typeof rec.league === 'string' ? rec.league.trim() || undefined : undefined
    const character = typeof rec.character === 'string' ? rec.character.trim().slice(0, 40) : undefined
    const key = JSON.stringify([league, character])
    const entries = counts.get(key) ?? 0
    if (entries >= SESSION_LOOT_LIMIT) continue
    counts.set(key, entries + 1)
    out.push({
      id,
      name,
      count,
      at,
      ...(league ? { league } : {}),
      ...(character === undefined ? {} : { character }),
      ...(unitPriceEx !== undefined ? { unitPriceEx } : {}),
      ...(zone ? { zone } : {})
    })
  }
  return out.reverse()
}
