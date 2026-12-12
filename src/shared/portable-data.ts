import { readMarketPreferences } from './economy'
import { readComparison } from './comparables'
import { parseGoals } from './price-goals'
import { loadTargets, officialSearch } from './trade'

export type PortableRecords = Record<string, string>
export interface RestoreChoices {
  builds: boolean
  pins: boolean
  character: boolean
  appearance: boolean
  records: boolean
}
export interface RestorePreview {
  token: string
  exportedAt?: string
  titles: string[]
  duplicates: number
  skipped: number
  pins: number
  character?: { name: string; level: number; items: number }
  appearance: boolean
  records: number
}
export type PreviewResult = { ok: true; preview: RestorePreview } | { ok: false; error: string }
export type RestoreResult = { ok: true; message: string; records?: PortableRecords } | { ok: false; error: string }

const reward = /^journey:v1:(?:unlinked|build:.+)$/
const leagueRecord = /^grimoire\.(?:stash\.1|market\.v1|goals\.v1)\..+$/
const comparison = /^grimoire\.comparison\.v1\.[a-f0-9]{1,16}$/
const targets = 'grimoire.trade.targets.v1'
export const isPortableKey = (key: string) => key.length <= 512 && (
  key === targets || reward.test(key) || leagueRecord.test(key) || comparison.test(key)
)
const list = (raw: unknown): unknown[] => Array.isArray(raw) ? raw : []
const words = (raw: unknown) => [...new Set(list(raw).filter(
  (v): v is string => typeof v === 'string' && v.length > 0 && v.length <= 512
))]
const object = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object' && !Array.isArray(v)
const value = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0

function validate(key: string, raw: string) {
  const data: unknown = JSON.parse(raw)
  if (key === targets) return Array.isArray(data) ? loadTargets(raw) : undefined
  if (reward.test(key)) return Array.isArray(data) ? words(data) : undefined
  if (!object(data)) return
  if (comparison.test(key)) {
    const league = typeof data.url === 'string' ? officialSearch(data.url)?.league : undefined
    return readComparison(raw, league ?? '')
  }
  if (key.startsWith('grimoire.market.')) return readMarketPreferences(raw)
  if (key.startsWith('grimoire.goals.')) return parseGoals(raw)
  if (key.startsWith('grimoire.stash.') && Array.isArray(data.items)) {
    return {
      items: list(data.items).filter(object)
        .filter(i => typeof i.name === 'string' && value(i.count) && i.count > 0)
        .map(({ name, count }) => ({ name, count })),
      snapshots: list(data.snapshots).filter(object)
        .filter(s => value(s.at) && value(s.total) && typeof s.unit === 'string' && value(s.lines) && value(s.missing))
        .map(({ at, total, unit, lines, missing }) => ({ at, total, unit, lines, missing })),
      searches: words(data.searches)
    }
  }
}

/** Only the player's own ledgers and progress. Never copy unrelated browser data. */
export function copyRecords(source: unknown): PortableRecords {
  const result: PortableRecords = {}
  if (!object(source)) return result
  for (const [key, raw] of Object.entries(source)) {
    if (!isPortableKey(key) || typeof raw !== 'string') continue
    try {
      const parsed = validate(key, raw)
      if (parsed) result[key] = JSON.stringify(parsed)
    } catch { /* Skip a single damaged entry. */ }
  }
  return result
}

export function mergeRecords(records: PortableRecords, store: Pick<Storage, 'getItem' | 'setItem'>) {
  const counts = { added: 0, kept: 0, failed: 0 }
  for (const [key, raw] of Object.entries(copyRecords(records))) {
    try {
      const current = store.getItem(key)
      if (current === null) {
        store.setItem(key, raw)
      } else if (reward.test(key)) {
        const ids = words(JSON.parse(current))
        const next = [...new Set([...ids, ...words(JSON.parse(raw))])]
        if (next.length === ids.length) { counts.kept++; continue }
        store.setItem(key, JSON.stringify(next))
      } else {
        counts.kept++
        continue
      }
      counts.added++
    } catch { counts.failed++ }
  }
  return counts
}
