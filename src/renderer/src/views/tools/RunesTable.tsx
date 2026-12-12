import { useMemo, useState } from 'react'
import type { AppState } from '@shared/types'
import type { ReferenceCatalog, RuneCatalogEntry } from '@shared/reference-types'
import { Art } from '@r/components/Art'
import { useRates } from '@r/lib/quotes'

export interface RunesTableProps {
  state: AppState
  catalog: ReferenceCatalog
  league: string
  copy: (text: string) => void
}

type SlotTab = 'All' | 'Armour' | 'Martial Weapon' | 'Wand or Staff' | 'Other'
type KindFilter = 'All' | RuneCatalogEntry['kind']
type SortBy = 'name' | 'price' | 'level'

function matchesPrimarySlotTab(slot: string, tab: 'Armour' | 'Martial Weapon' | 'Wand or Staff'): boolean {
  const s = slot.toLowerCase()
  if (s === 'all') return true
  if (tab === 'Armour') {
    return /\b(?:armour|body\s+armour|helmets?|gloves?|boots?|shields?|bucklers?|targes?|non-parrying\s+shields?)\b/.test(
      s
    )
  }
  if (tab === 'Martial Weapon') {
    return /\b(?:martial|bows?|crossbows?|maces?|spears?|quarterstaff|quarterstaves?|warstaff|warstaves?|swords?|axes?|daggers?|claws?|flails?|talismans?)\b/.test(
      s
    )
  }
  return /\b(?:wands?|staves?|sceptres?|focus|foci|caster)\b|(?<!quarter)(?<!war)\bstaff\b/.test(s)
}

function matchesSlotTab(slot: string, tab: SlotTab): boolean {
  if (tab === 'All') return true
  if (tab === 'Other') {
    if (slot.toLowerCase() === 'all') return false
    return (
      !matchesPrimarySlotTab(slot, 'Armour') &&
      !matchesPrimarySlotTab(slot, 'Martial Weapon') &&
      !matchesPrimarySlotTab(slot, 'Wand or Staff')
    )
  }
  return matchesPrimarySlotTab(slot, tab)
}

function fmtPrice(value: number, unit: string): string {
  const rounded = value >= 100 ? Math.round(value) : Number(value.toPrecision(3))
  return `${rounded} ${unit || 'ex'}`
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

  const { priceByName, unit } = useMemo(() => {
    const map = new Map<string, number>()
    let u = runeRates.data?.unit || coreRates.data?.unit || idolRates.data?.unit || 'ex'
    for (const snap of [runeRates.data, coreRates.data, idolRates.data]) {
      if (!snap) continue
      if (snap.unit) u = snap.unit
      for (const row of snap.rows) {
        if (row.price > 0) map.set(row.name.toLowerCase(), row.price)
      }
    }
    return { priceByName: map, unit: u }
  }, [runeRates.data, coreRates.data, idolRates.data])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows: Array<{ rune: RuneCatalogEntry; effects: RuneCatalogEntry['effects']; price?: number }> = []

    for (const rune of catalog.runes) {
      if (kindFilter !== 'All' && rune.kind !== kindFilter) continue
      const matchingEffects = rune.effects.filter((eff) => matchesSlotTab(eff.slot, slotTab))
      if (matchingEffects.length === 0) continue

      if (q) {
        const hay = [
          rune.name,
          rune.kind,
          ...matchingEffects.flatMap((e) => [e.slot, ...e.stats, ...(e.bondedStats ?? [])])
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) continue
      }

      rows.push({
        rune,
        effects: matchingEffects,
        price: priceByName.get(rune.name.toLowerCase())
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
  }, [catalog.runes, slotTab, kindFilter, query, sortBy, priceByName])

  return (
    <div className="tl-container">
      <section className="tl-panel">
        <div className="tl-panel-head">
          <span className="tl-panel-title">Runes, Soul Cores &amp; Idols Reference</span>
          <span className="tl-muted">
            {filtered.length} of {catalog.runes.length} socketables
          </span>
        </div>

        <div className="tl-panel-body">
          <div className="tl-row" style={{ gap: 6 }}>
            {(['All', 'Armour', 'Martial Weapon', 'Wand or Staff', 'Other'] as const).map((slot) => (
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
              aria-label="Search runes and soul cores"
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
              <option value="Rune">Runes</option>
              <option value="SoulCore">Soul Cores</option>
              <option value="Talisman">Idols / Talismans</option>
            </select>
            <select
              className="field-select"
              aria-label="Sort socketables"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortBy)}
            >
              <option value="level">Sort: Drop Level</option>
              <option value="price">Sort: Live Price</option>
              <option value="name">Sort: Name</option>
            </select>
          </div>
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="tl-panel">
          <div className="tl-panel-body tl-muted">No Runes or Soul Cores match those filters.</div>
        </div>
      ) : (
        <div className="tl-runes-list">
          {filtered.slice(0, limit).map(({ rune, effects, price }) => (
            <article key={rune.id} className="tl-rune-row">
              <Art icon={rune.icon} name={rune.name} size={32} gear />
              <div style={{ minWidth: 0 }}>
                <div className="tl-row" style={{ gap: 6 }}>
                  <strong style={{ color: 'var(--bronze-sheen)', fontSize: '0.95rem' }}>{rune.name}</strong>
                  <span className={`pill ${rune.kind === 'SoulCore' ? 'pill-spirit' : rune.kind === 'Talisman' ? 'pill-anoint' : ''}`}>
                    {rune.kindLabel ?? (rune.kind === 'SoulCore' ? 'Soul Core' : rune.kind === 'Talisman' ? 'Idol' : 'Rune')}
                  </span>
                  {rune.dropLevel !== undefined && <span className="tl-muted">Lvl {rune.dropLevel}</span>}
                </div>
                <div className="tl-rune-effects">
                  {effects.map((eff) => (
                    <div key={eff.slot}>
                      <div className="tl-rune-slot-line">
                        <span className="tl-rune-slot-tag">{eff.slot}</span>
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
                  <span className="tl-cost-pill" title={`Live ${league} poe.ninja price`}>
                    {fmtPrice(price, unit)}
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
