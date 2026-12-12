import { useMemo, useState } from 'react'
import type { AppState } from '@shared/types'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import {
  matchesOwnedEmotions,
  type AnointCatalogEntry,
  type EmotionCatalogEntry,
  type ReferenceCatalog
} from '@shared/reference-types'
import { Art } from '@r/components/Art'
import { Sigil } from '@r/components/Sigil'
import { useRates } from '@r/lib/quotes'

export interface AnointCalcProps {
  state: AppState
  sheet: Poe2BuildSheet | null
  catalog: ReferenceCatalog
  league: string
  copy: (text: string) => void
  pinText: (id: string, title: string, body: string) => void
  isPinned: (id: string) => boolean
}

const normEmotionKey = (raw: string): string =>
  raw
    .toLowerCase()
    .replace(/\b(diluted|concentrated|potent|distilled|liquid)\b/g, '')
    .replace(/[^a-z0-9]/g, '')

function lookupEmotionPrice(
  priceMap: Map<string, number>,
  normMap: Map<string, number>,
  emotion: EmotionCatalogEntry
): number | undefined {
  return priceMap.get(emotion.name.toLowerCase()) ?? normMap.get(normEmotionKey(emotion.name))
}

function fmtCost(val: number, unit: string): string {
  const rounded = val >= 100 ? Math.round(val) : Number(val.toPrecision(3))
  return `${rounded} ${unit || 'ex'}`
}

export function AnointCalc({ state, sheet, catalog, league, copy, pinText, isPinned }: AnointCalcProps) {
  const [mode, setMode] = useState<'forward' | 'reverse'>('forward')
  const [query, setQuery] = useState('')
  const [onlyAnointOnly, setOnlyAnointOnly] = useState(false)
  const [onlyInBuild, setOnlyInBuild] = useState(false)
  const [ownedCounts, setOwnedCounts] = useState<Record<string, number>>({})
  const [limit, setLimit] = useState(60)

  const { data: emoRates } = useRates(league, state.settings.inlay.prices, 'Delirium')

  const { exactPrices, normPrices, unit } = useMemo(() => {
    const exact = new Map<string, number>()
    const norm = new Map<string, number>()
    for (const row of emoRates?.rows ?? []) {
      if (row.price > 0) {
        exact.set(row.name.toLowerCase(), row.price)
        norm.set(normEmotionKey(row.name), row.price)
      }
    }
    return { exactPrices: exact, normPrices: norm, unit: emoRates?.unit || 'ex' }
  }, [emoRates])

  const { amuletTarget, buildNotables } = useMemo(() => {
    const target = sheet?.gear.find((g) => g.slot === 'Amulet')?.anoint?.passiveName?.trim().toLowerCase() ?? ''
    const notables = new Set((sheet?.passivesSummary.notables ?? []).map((n) => n.trim().toLowerCase()))
    return { amuletTarget: target, buildNotables: notables }
  }, [sheet])

  const totalOwnedCount = useMemo(
    () => Object.values(ownedCounts).reduce((sum, n) => sum + (n > 0 ? n : 0), 0),
    [ownedCounts]
  )

  const cycleOwned = (id: string): void => {
    setOwnedCounts((prev) => {
      const next = ((prev[id] ?? 0) + 1) % 4
      if (next === 0) {
        const copyMap = { ...prev }
        delete copyMap[id]
        return copyMap
      }
      return { ...prev, [id]: next }
    })
  }

  const enriched = useMemo(() => {
    return catalog.anoints.map((entry) => {
      let totalCost: number | undefined
      let allPriced = true
      let sum = 0
      for (const emo of entry.emotions) {
        const p = lookupEmotionPrice(exactPrices, normPrices, emo)
        if (p === undefined) {
          allPriced = false
        } else {
          sum += p
        }
      }
      if (allPriced && entry.emotions.length > 0) totalCost = sum
      const nameLower = entry.passiveName.toLowerCase()
      const isAmuletTarget = Boolean(amuletTarget && nameLower === amuletTarget)
      const inBuild = isAmuletTarget || buildNotables.has(nameLower)
      return { entry, totalCost, isAmuletTarget, inBuild }
    })
  }, [catalog.anoints, exactPrices, normPrices, amuletTarget, buildNotables])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = enriched.filter(({ entry, inBuild }) => {
      if (onlyAnointOnly && !entry.anointOnly) return false
      if (onlyInBuild && !inBuild) return false
      if (mode === 'reverse') {
        if (!matchesOwnedEmotions(entry, ownedCounts)) return false
      }
      if (q) {
        const hay = `${entry.passiveName} ${entry.stats.join(' ')} ${entry.emotions.map((e) => e.name).join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    list.sort((a, b) => {
      if (a.isAmuletTarget !== b.isAmuletTarget) return a.isAmuletTarget ? -1 : 1
      if (a.inBuild !== b.inBuild) return a.inBuild ? -1 : 1
      if (a.totalCost !== undefined && b.totalCost !== undefined && mode === 'reverse') {
        return b.totalCost - a.totalCost
      }
      return a.entry.passiveName.localeCompare(b.entry.passiveName)
    })
    return list
  }, [enriched, query, onlyAnointOnly, onlyInBuild, mode, ownedCounts])

  const pinAnoint = (entry: AnointCatalogEntry): void => {
    const id = `anoint-${entry.passiveKey}`
    const recipe = entry.emotions.map((e) => e.name).join(' + ')
    const body = `${recipe}\n${entry.stats.join('\n')}`.slice(0, 600)
    pinText(id, `Anoint: ${entry.passiveName}`, body)
  }

  return (
    <div className="tl-container">
      <section className="tl-panel">
        <div className="tl-panel-head">
          <span className="tl-panel-title">Liquid Emotion Anoint Calculator</span>
          <div className="tl-row">
            <button
              type="button"
              className={`btn btn-sm ${mode === 'forward' ? 'btn-primary' : ''}`}
              onClick={() => setMode('forward')}
            >
              Forward Search
            </button>
            <button
              type="button"
              className={`btn btn-sm ${mode === 'reverse' ? 'btn-primary' : ''}`}
              onClick={() => setMode('reverse')}
            >
              Emotions I Own ({totalOwnedCount})
            </button>
          </div>
        </div>

        <div className="tl-panel-body">
          <div className="tl-row">
            <input
              type="search"
              className="field-input"
              style={{ flex: 1, minWidth: 180 }}
              aria-label="Search anoints"
              placeholder="Search notable name, stat (e.g. lightning, movement speed, spirit), or emotion…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setLimit(60)
              }}
            />
            <button
              type="button"
              className={`tl-chip-toggle ${onlyAnointOnly ? 'active' : ''}`}
              aria-pressed={onlyAnointOnly}
              onClick={() => setOnlyAnointOnly((v) => !v)}
            >
              Anoint-Only
            </button>
            {sheet && (
              <button
                type="button"
                className="tl-chip-toggle"
                aria-pressed={onlyInBuild}
                onClick={() => setOnlyInBuild((v) => !v)}
              >
                In Build
              </button>
            )}
          </div>

          {mode === 'reverse' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="tl-row-between">
                <span className="tl-muted">
                  Click each Liquid Emotion to set owned count (cycles ×1 → ×2 → ×3 → 0) for exact duplicate-emotion matching:
                </span>
                {totalOwnedCount > 0 && (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOwnedCounts({})}>
                    Reset
                  </button>
                )}
              </div>
              <div className="tl-emotion-tray">
                {catalog.emotions.map((emo) => {
                  const qty = ownedCounts[emo.id] ?? 0
                  const price = lookupEmotionPrice(exactPrices, normPrices, emo)
                  return (
                    <button
                      key={emo.id}
                      type="button"
                      className="tl-emotion-chip"
                      aria-pressed={qty > 0}
                      title="Click to cycle owned quantity (0 → ×1 → ×2 → ×3)"
                      onClick={() => cycleOwned(emo.id)}
                    >
                      <Art icon={emo.icon} name={emo.name} size={20} gear />
                      <span>{emo.name}</span>
                      {qty > 0 && <span className="pill pill-accent">×{qty}</span>}
                      {price !== undefined && <span className="tl-pill-count">{fmtCost(price, unit)}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <div className="tl-row-between tl-muted">
            <span>
              Showing {Math.min(limit, filtered.length)} of {filtered.length} recipes ({catalog.anoints.length} indexed)
            </span>
            <span>{emoRates?.rows.length ? `Live ${league} poe.ninja prices` : `${league} prices unavailable`}</span>
          </div>
        </div>
      </section>

      {mode === 'reverse' && totalOwnedCount === 0 ? (
        <div className="tl-panel">
          <div className="tl-panel-body tl-muted">
            Click one or more Liquid Emotions above to discover every Notable passive you can instill onto your Amulet.
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="tl-panel">
          <div className="tl-panel-body tl-muted">No matching anoint recipes found. Try widening your search or filters.</div>
        </div>
      ) : (
        <div className="tl-anoint-list">
          {filtered.slice(0, limit).map(({ entry, totalCost, isAmuletTarget, inBuild }) => {
            const pinId = `anoint-${entry.passiveKey}`
            const pinned = isPinned(pinId)
            const recipeText = entry.emotions.map((e) => e.name).join(' + ')
            return (
              <article key={entry.passiveKey} className={`tl-anoint-card ${isAmuletTarget ? 'is-target' : ''}`}>
                <div className="tl-anoint-head">
                  <Art icon={entry.icon} name={entry.passiveName} size={30} />
                  <span className="tl-anoint-name">{entry.passiveName}</span>
                  {isAmuletTarget && <span className="pill pill-accent">★ Amulet Target</span>}
                  {inBuild && !isAmuletTarget && <span className="pill pill-good">In Build</span>}
                  {entry.anointOnly && <span className="pill pill-anoint">Anoint-Only</span>}
                  <div className="tl-row" style={{ marginLeft: 'auto', gap: 6 }}>
                    {totalCost !== undefined && (
                      <span className="tl-cost-pill" title="Sum of 3 Liquid Emotions">
                        ~{fmtCost(totalCost, unit)}
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => copy(`${entry.passiveName}: ${recipeText}`)}
                      title="Copy recipe to clipboard"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${pinned ? 'btn-primary' : ''}`}
                      onClick={() => pinAnoint(entry)}
                      title={pinned ? 'Unpin from F7 HUD' : 'Pin recipe to F7 HUD'}
                    >
                      <Sigil name="pin" />
                      {pinned ? 'Pinned' : 'Pin HUD'}
                    </button>
                  </div>
                </div>

                {entry.stats.length > 0 && (
                  <div className="tl-anoint-stats">
                    {entry.stats.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                )}

                <div className="tl-recipe-row">
                  {entry.emotions.map((emo, idx) => (
                    <span key={`${emo.id}-${idx}`} className="tl-recipe-oil">
                      <Art icon={emo.icon} name={emo.name} size={18} gear />
                      <span>{emo.name}</span>
                    </span>
                  ))}
                </div>
              </article>
            )
          })}

          {filtered.length > limit && (
            <button type="button" className="btn" onClick={() => setLimit((n) => n + 80)}>
              Show more recipes ({filtered.length - limit} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  )
}
