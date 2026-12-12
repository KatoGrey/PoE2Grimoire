// Pure Session Loot & Exalted/hr Farming Tracker calculations.
// Zero Node or Electron runtime imports so main, Journey, Bubble, and HUD can share it directly.

import { unitName, type EconomyResponse } from './economy'

export interface SessionLootDrop {
  id: string
  name: string
  count: number
  unitPriceEx?: number
  at: number
  zone?: string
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
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined
}

function round2(v: number): number {
  return Math.round(v * 100) / 100
}

function buildLookup(rates: Record<string, number>): {
  exact: Map<string, number>
  divineRate?: number
} {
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

  return { exact, divineRate }
}

/**
 * Resolve a single drop's unit value in Exalted Orbs using live rates,
 * treating `Exalted Orb = 1` and falling back to recorded `unitPriceEx`.
 */
export function resolveDropUnitEx(
  drop: Pick<SessionLootDrop, 'name' | 'unitPriceEx'>,
  rates: Record<string, number>
): number {
  const lower = drop.name.trim().toLowerCase()
  if (EXALTED_ALIASES.has(lower)) return 1
  const { exact, divineRate } = buildLookup(rates)
  if (DIVINE_ALIASES.has(lower) && divineRate !== undefined) return divineRate
  const live = exact.get(lower)
  if (live !== undefined) return live
  return finiteNonNeg(drop.unitPriceEx) ?? 0
}

/**
 * Build a name -> Exalted Orb price map from a poe.ninja `EconomyResponse`.
 */
export function buildExaltedRatesMap(economy?: EconomyResponse | null): Record<string, number> {
  const map: Record<string, number> = { 'Exalted Orb': 1 }
  if (!economy) return map

  const unit = economy.unit.trim().toLowerCase()
  const exPerUnit =
    unit === 'exalted'
      ? 1
      : finitePositive(economy.rates.exalted)

  if (!exPerUnit) return map

  for (const row of economy.rows) {
    const price = finitePositive(row.price)
    if (price === undefined || !row.name.trim()) continue
    map[row.name.trim()] = price * exPerUnit
  }

  for (const [id, rate] of Object.entries(economy.rates)) {
    const r = finitePositive(rate)
    if (r === undefined) continue
    const display = unitName(id)
    if (!(display in map)) {
      map[display] = (1 / r) * exPerUnit
    }
  }

  map['Exalted Orb'] = 1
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
  const { exact, divineRate } = buildLookup(rates)
  const grouped = new Map<string, SessionLootTopDrop>()

  let totalExalted = 0
  let dropCount = 0

  for (const drop of drops) {
    const count = finitePositive(drop.count)
    if (count === undefined) continue
    const name = drop.name.trim()
    if (!name) continue

    const lower = name.toLowerCase()
    let unitEx: number
    if (EXALTED_ALIASES.has(lower)) {
      unitEx = 1
    } else if (DIVINE_ALIASES.has(lower) && divineRate !== undefined) {
      unitEx = divineRate
    } else {
      const live = exact.get(lower)
      unitEx = live !== undefined ? live : (finiteNonNeg(drop.unitPriceEx) ?? 0)
    }

    const valueEx = unitEx * count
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

  const elapsedMs =
    typeof startedAt === 'number' && Number.isFinite(startedAt) && Number.isFinite(now)
      ? Math.max(0, now - startedAt)
      : 0

  let exaltedPerHour: number | undefined
  let divinePerHour: number | undefined
  if (elapsedMs >= MIN_PACE_ELAPSED_MS) {
    const hours = elapsedMs / MS_PER_HOUR
    exaltedPerHour = round2(totalExalted / hours)
    if (divineRate !== undefined) {
      divinePerHour = round2(exaltedPerHour / divineRate)
    }
  }

  const validVisits = typeof visits === 'number' && Number.isFinite(visits) && visits > 0 ? visits : 0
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
  const total = `+${formatExAmount(summary.totalExalted)} ex`
  if (summary.exaltedPerHour !== undefined) {
    return `${total} · ${formatExAmount(summary.exaltedPerHour)} ex/hr`
  }
  return total
}

export function sanitizeSessionLoot(raw: unknown): SessionLootDrop[] {
  if (!Array.isArray(raw)) return []
  const out: SessionLootDrop[] = []
  for (const item of raw.slice(-500)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const rec = item as Partial<SessionLootDrop>
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 80) : ''
    const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim().slice(0, 120) : ''
    const count = finitePositive(rec.count)
    const at = typeof rec.at === 'number' && Number.isFinite(rec.at) ? rec.at : Date.now()
    if (!id || !name || count === undefined) continue
    const unitPriceEx = finiteNonNeg(rec.unitPriceEx)
    const zone = typeof rec.zone === 'string' && rec.zone.trim() ? rec.zone.trim().slice(0, 80) : undefined
    out.push({
      id,
      name,
      count,
      at,
      ...(unitPriceEx !== undefined ? { unitPriceEx } : {}),
      ...(zone ? { zone } : {})
    })
  }
  return out
}
