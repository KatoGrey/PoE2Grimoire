import { useMemo, useState } from 'react'
import type { AppState } from '@shared/types'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import type { AnointCatalogEntry, EmotionCatalogEntry, ReferenceCatalog } from '@shared/reference-types'
import { amuletTargetKey, matchingRecipe } from '@shared/reference-filter'
import { anointCost, craftPrice, formatCraftPrice } from '@shared/craft-prices'
import { Art } from '@r/components/Art'
import { Sigil } from '@r/components/Sigil'
import { useRates } from '@r/lib/quotes'
import { useCraftPrices } from '@r/lib/craft-prices'

export interface AnointCalcProps {
  state: AppState
  sheet: Poe2BuildSheet | null
  catalog: ReferenceCatalog
  league: string
  copy: (text: string) => void
  pinText: (id: string, title: string, body: string) => void
  isPinned: (id: string) => boolean
}

const recipeText = (entry: AnointCatalogEntry) => entry.emotions.map((e) => e.name).join(' → ')

export function AnointCalc({ state, sheet, catalog, league, copy, pinText, isPinned }: AnointCalcProps) {
  const [mode, setMode] = useState<'forward' | 'reverse' | 'exact'>('forward')
  const [query, setQuery] = useState('')
  const [onlyAnointOnly, setOnlyAnointOnly] = useState(false)
  const [onlyInBuild, setOnlyInBuild] = useState(false)
  const [ownedIds, setOwnedIds] = useState<string[]>([])
  const [orderedIds, setOrderedIds] = useState<string[]>([])
  const exact = mode === 'exact'
  const selection = exact ? orderedIds : ownedIds
  const setSelection = exact ? setOrderedIds : setOwnedIds
  const [limit, setLimit] = useState(60)

  const emoRates = useRates(league, state.settings.inlay.prices, 'Delirium')
  const { mergedRates, unit, status, source } = useCraftPrices(league, state.settings.inlay.prices, emoRates)

  const { amuletTarget, buildNotables } = useMemo(() => {
    const target = sheet?.gear.find((g) => g.slot === 'Amulet')?.anoint
    const notables = new Set((sheet?.passivesSummary.notables ?? []).map((n) => n.trim().toLowerCase()))
    const seen = new Set<string>()
    for (const entry of catalog.anoints) {
      const name = entry.passiveName.toLowerCase()
      if (seen.has(name)) notables.delete(name)
      seen.add(name)
    }
    return { amuletTarget: amuletTargetKey(catalog.anoints, target), buildNotables: notables }
  }, [sheet, catalog.anoints])

  const addEmotion = ({ id }: EmotionCatalogEntry): void => {
    setSelection((prev) => {
      if ((exact ? prev.length : prev.filter((x) => x === id).length) >= 3) return prev
      return [...prev, id]
    })
  }

  const enriched = useMemo(() => {
    return catalog.anoints.map((entry) => {
      const totalCost = anointCost(mergedRates, entry.emotions)
      const nameLower = entry.passiveName.toLowerCase()
      const isAmuletTarget = entry.passiveKey === amuletTarget
      const inBuild = isAmuletTarget || buildNotables.has(nameLower)
      return { entry, totalCost, isAmuletTarget, inBuild }
    })
  }, [catalog.anoints, mergedRates, amuletTarget, buildNotables])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = enriched.filter(({ entry, inBuild }) => {
      if (mode === 'exact') return matchingRecipe(entry, selection, mode)
      if (onlyAnointOnly && !entry.anointOnly) return false
      if (sheet && onlyInBuild && !inBuild) return false
      if (mode === 'reverse' && !matchingRecipe(entry, selection, mode)) return false
      if (q) {
        const hay = `${entry.passiveName} ${entry.stats.join(' ')} ${entry.emotions.map((e) => e.name).join(' ')}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    list.sort((a, b) => {
      if (a.isAmuletTarget !== b.isAmuletTarget) return a.isAmuletTarget ? -1 : 1
      if (a.inBuild !== b.inBuild) return a.inBuild ? -1 : 1
      if (mode === 'reverse' && a.totalCost !== b.totalCost) {
        return (b.totalCost ?? 0) - (a.totalCost ?? 0)
      }
      return a.entry.passiveName.localeCompare(b.entry.passiveName)
    })
    return list
  }, [enriched, query, onlyAnointOnly, onlyInBuild, mode, selection, sheet])

  const pinAnoint = (entry: AnointCatalogEntry): void => {
    const id = `anoint-${entry.passiveKey}`
    const recipe = recipeText(entry)
    const body = `${recipe}\n${entry.stats.join('\n')}`.slice(0, 600)
    pinText(id, `Anoint: ${entry.passiveName}`, body)
  }

  if (!catalog.anoints.length) {
    return (
      <section className="tl-panel">
        <div className="tl-panel-head"><span className="tl-panel-title">Liquid Emotion Anoints</span></div>
        <div className="tl-panel-body tl-muted">
          No verified recipes are cached. Use Sync Full Data to load matching passive and Liquid Emotion data.
        </div>
      </section>
    )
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
              aria-pressed={mode === 'forward'}
              onClick={() => setMode('forward')}
            >
              Find a notable
            </button>
            <button
              type="button"
              className={`btn btn-sm ${mode === 'reverse' ? 'btn-primary' : ''}`}
              aria-pressed={mode === 'reverse'}
              onClick={() => setMode('reverse')}
            >
              My emotions ({ownedIds.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${exact ? 'btn-primary' : ''}`}
              aria-pressed={exact}
              onClick={() => setMode('exact')}
            >
              Exact order
            </button>
          </div>
        </div>

        <div className="tl-panel-body">
          <div className="tl-row" style={exact ? { display: 'none' } : undefined}>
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

          {mode !== 'forward' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="tl-row-between">
                <span className="tl-muted">
                  {exact
                    ? 'Pick three emotions in order. Select a filled slot to remove it.'
                    : 'Add each copy you own, up to three per type. Each result is a separate craft.'}
                </span>
                {selection.length > 0 && (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelection([])}>
                    Clear all
                  </button>
                )}
              </div>
              {exact && (
                <div className="tl-recipe-row" aria-label="Chosen emotion order">
                  {[0, 1, 2].map((i) => {
                    const chosen = catalog.emotions.find((e) => e.id === orderedIds[i])
                    return (
                      <button
                        key={i}
                        type="button"
                        className="tl-recipe-oil"
                        disabled={!orderedIds[i]}
                        onClick={() => setOrderedIds((prev) => prev.filter((_, index) => index !== i))}
                        aria-label={chosen ? 'Remove ' + chosen.name + ' from slot ' + (i + 1) : 'Empty slot ' + (i + 1)}
                      >
                        <b>{i + 1}</b> {chosen ? chosen.name + ' ×' : 'Empty'}
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="tl-emotion-tray">
                {catalog.emotions.map((emo) => {
                  const count = selection.filter((id) => id === emo.id).length
                  const price = craftPrice(mergedRates, emo.name)
                  return (
                    <div key={emo.id} style={{ display: 'inline-flex', maxWidth: '100%', gap: 2 }}>
                      <button
                        type="button"
                        className="tl-emotion-chip"
                        aria-pressed={count > 0}
                        aria-label={'Add ' + emo.name + ' · ' + count + ' selected'}
                        disabled={exact ? orderedIds.length === 3 : count === 3}
                        onClick={() => addEmotion(emo)}
                      >
                        <Art icon={emo.icon} name={emo.name} size={20} gear />
                        <span>{emo.name}</span>
                        {price !== undefined && <span className="tl-pill-count" title={source}>~{formatCraftPrice(price, unit)}</span>}
                        <b>{count ? '×' + count : '+'}</b>
                      </button>
                      {!exact && count > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={'Remove one ' + emo.name}
                          onClick={() => setOwnedIds((prev) => prev.filter((_, i) => i !== prev.lastIndexOf(emo.id)))}
                        >
                          −
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div className="tl-row-between tl-muted">
            <span>
              Showing {Math.min(limit, filtered.length)} of {filtered.length} recipes ({catalog.anoints.length} indexed)
            </span>
            <span title={source}>{league} · {status}</span>
          </div>
        </div>
      </section>

      {mode !== 'forward' && selection.length < 3 ? (
        <div className="tl-panel">
          <div className="tl-panel-body tl-muted">
            Add {3 - selection.length} more {selection.length === 2 ? 'emotion' : 'emotions'} to check recipes.
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="tl-panel">
          <div className="tl-panel-body tl-muted">
            {exact ? 'No cached recipe uses this exact order.' : 'No matching recipes. Try another selection or clear the filters.'}
          </div>
        </div>
      ) : (
        <div className="tl-anoint-list">
          {filtered.slice(0, limit).map(({ entry, totalCost, isAmuletTarget, inBuild }) => {
            const pinId = `anoint-${entry.passiveKey}`
            const pinned = isPinned(pinId)
            const orderedRecipe = recipeText(entry)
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
                      <span className="tl-cost-pill" title={source + ' · Sum of 3 Liquid Emotions'}>
                        ~{formatCraftPrice(totalCost, unit)}
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => copy(`${entry.passiveName} · ${orderedRecipe}`)}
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
                      <b>{idx + 1}</b>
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
