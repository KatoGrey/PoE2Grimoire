import { useMemo, useState } from 'react'
import type { AppState } from '@shared/types'
import type { ReferenceCatalog, RuneCatalogEntry } from '@shared/reference-types'
import { RUNE_SLOTS, runeFitsSlot, runeLimitLabel, type SlotTab } from '@shared/reference-filter'
import { craftPrice, formatCraftPrice } from '@shared/craft-prices'
import { Art } from '@r/components/Art'
import { useCraftPrices } from '@r/lib/craft-prices'
import { useRates } from '@r/lib/quotes'

export interface RunesTableProps {
  state: AppState
  catalog: ReferenceCatalog
  league: string
  copy: (text: string) => void
}

type KindFilter = 'All' | RuneCatalogEntry['kind']
type SortBy = 'name' | 'price' | 'level'

const kindLabel: Record<RuneCatalogEntry['kind'], string> = {
  Rune: 'Rune',
  SoulCore: 'Soul Core',
  Idol: 'Idol',
  AbyssalEye: 'Abyssal Eye',
  CongealedMist: 'Congealed Mist',
  Talisman: 'Talisman',
  Other: 'Other'
}

export function RunesTable({ state, catalog, league, copy }: RunesTableProps) {
  const [slotTab, setSlotTab] = useState<SlotTab>('All')
  const [kindFilter, setKindFilter] = useState<KindFilter>('All')
  const [sortBy, setSortBy] = useState<SortBy>('level')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(80)

  const pricesEnabled = state.settings.inlay.prices
  const runeRates = useRates(league, pricesEnabled, 'Runes')
  const coreRates = useRates(league, pricesEnabled, 'SoulCores')
  const idolRates = useRates(league, pricesEnabled, 'Idols')

  const { mergedRates, unit, status, source } = useCraftPrices(league, pricesEnabled, runeRates, coreRates, idolRates)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows: Array<{ rune: RuneCatalogEntry; effects: RuneCatalogEntry['effects']; price?: number }> = []

    for (const rune of catalog.runes) {
      if (kindFilter !== 'All' && rune.kind !== kindFilter) continue
      const matchingEffects = rune.effects.filter((eff) => runeFitsSlot(eff.slot, slotTab))
      if (matchingEffects.length === 0) continue

      if (q) {
        const hay = [
          rune.name,
          kindLabel[rune.kind],
          rune.kindLabel,
          rune.limit && runeLimitLabel(rune.limit),
          ...matchingEffects.flatMap((e) => [e.slot, ...e.stats, ...(e.bondedStats?.length ? ['Bonded', ...e.bondedStats] : [])])
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) continue
      }

      rows.push({
        rune,
        effects: matchingEffects,
        price: craftPrice(mergedRates, rune.name)
      })
    }

    rows.sort((a, b) => {
      if (sortBy === 'price') {
        const pa = a.price ?? -1
        const pb = b.price ?? -1
        if (pa !== pb) return pb - pa
      } else if (sortBy === 'level') {
        const la = a.rune.dropLevel ?? 0
        const lb = b.rune.dropLevel ?? 0
        if (la !== lb) return la - lb
      }
      return a.rune.name.localeCompare(b.rune.name)
    })

    return rows
  }, [catalog.runes, slotTab, kindFilter, query, sortBy, mergedRates])

  return (
    <div className="tl-container">
      <section className="tl-panel">
        <div className="tl-panel-head">
          <span className="tl-panel-title">Socketable effects</span>
          <span className="tl-muted">
            {filtered.length} of {catalog.runes.length} socketables
          </span>
        </div>

        <div className="tl-panel-body">
          {catalog.source === 'fallback' && (
            <span className="tl-muted">Offline sample · Base effects only. Sync Full Data for the complete list and bonded effects.</span>
          )}
          <div className="tl-row" style={{ gap: 6 }}>
            {RUNE_SLOTS.map((slot) => (
              <button
                key={slot}
                type="button"
                className="tl-chip-toggle"
                aria-pressed={slotTab === slot}
                onClick={() => {
                  setSlotTab(slot)
                  setLimit(80)
                }}
              >
                {slot}
              </button>
            ))}
          </div>

          <div className="tl-row">
            <input
              type="search"
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
              aria-label="Search socketable items and effects"
              placeholder="Search name, stat (fire resistance, spirit, attack speed, bonded)…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(80)
              }}
            />
            <select
              className="field-select"
              aria-label="Filter socketable kind"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as KindFilter)}
            >
              <option value="All">All Types</option>
              {[...new Set(catalog.runes.map((r) => r.kind))].map((kind) => (
                <option key={kind} value={kind}>{kindLabel[kind]}</option>
              ))}
            </select>
            <select
              className="field-select"
              aria-label="Sort socketables"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
            >
              <option value="level">Sort: Drop Level</option>
              <option value="price">Sort: Price</option>
              <option value="name">Sort: Name</option>
            </select>
          </div>
          <div className="tl-muted" title={source}>{league} · {status}</div>
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="tl-panel">
          <div className="tl-panel-body tl-muted">
            {catalog.runes.length ? 'No socketables match those filters.' : 'Use Sync Full Data to load socketable effects.'}
          </div>
        </div>
      ) : (
        <div className="tl-runes-list">
          {filtered.slice(0, limit).map(({ rune, effects, price }) => (
            <article key={rune.id} className="tl-rune-row">
              <Art icon={rune.icon} name={rune.name} size={32} gear />
              <div style={{ minWidth: 0 }}>
                <div className="tl-row" style={{ gap: 6 }}>
                  <strong style={{ color: 'var(--bronze-sheen)', fontSize: '0.95rem' }}>{rune.name}</strong>
                  <span className={`pill ${rune.kind === 'SoulCore' ? 'pill-spirit' : rune.kind === 'Idol' ? 'pill-anoint' : ''}`}>
                    {rune.kindLabel || kindLabel[rune.kind]}
                  </span>
                  {rune.dropLevel !== undefined && <span className="tl-muted">Drop level {rune.dropLevel}</span>}
                  {rune.limit && <span className="pill pill-warn">{runeLimitLabel(rune.limit)}</span>}
                </div>
                <div className="tl-rune-effects">
                  {effects.map((eff) => (
                    <div key={eff.slot}>
                      <div className="tl-rune-slot-line">
                        <span className="tl-rune-slot-tag">{eff.slot === 'All' ? 'All equipment' : eff.slot}</span>
                        <span>{eff.stats.join(' · ')}</span>
                      </div>
                      {eff.bondedStats && eff.bondedStats.length > 0 && (
                        <div className="tl-bonded-line">Bonded: {eff.bondedStats.join(' · ')}</div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
              <div className="tl-row tl-rune-price" style={{ gap: 6, justifyContent: 'flex-end' }}>
                {price !== undefined && (
                  <span className="tl-cost-pill" title={source}>
                    ~{formatCraftPrice(price, unit)}
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => copy(rune.name)}
                  title="Copy item name for trade/stash search"
                >
                  Copy
                </button>
              </div>
            </article>
          ))}

          {filtered.length > limit && (
            <button type="button" className="btn" onClick={() => setLimit((n) => n + 80)}>
              Show more socketables ({filtered.length - limit} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  )
}
