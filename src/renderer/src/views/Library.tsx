import { useEffect, useMemo, useRef, useState } from 'react'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import type { AppState, LibraryEntry } from '@shared/types'
import {
  POE2_CLASSES,
  ascendancyBgUrl,
  countEntryChecklist,
  formatRelativeTime,
  poe2
} from '@r/lib/bridge'

import {PlannerButton} from '@r/components/Planner'
import { Pob2ImportButton } from '@r/components/Pob2ImportModal'
interface LibraryProps {
  state: AppState
}

export function Library({ state }: LibraryProps) {
  const { character, library, following, ee2 } = state
  const [urlInput, setUrlInput] = useState('')
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [renamingKey, setRenamingKey] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const [refreshingKey, setRefreshingKey] = useState<string | null>(null)
  const [sheets, setSheets] = useState<{ id: string; items: Record<string, Poe2BuildSheet | null> }>()
  const [levelDraft, setLevelDraft] = useState(String(character.level))
  const skipLevelBlurRef = useRef(false)

  useEffect(() => {
    setLevelDraft(String(character.level))
  }, [character.level])

  const librarySig = useMemo(
    () => library.map((e) => `${e.key}:${e.variant}:${e.capturedAt}`).join('|'),
    [library]
  )

  const requestId = JSON.stringify([librarySig, state.gameData.updatedAt, character.level])
  // Never mix a previous level's gear and the newly selected skill step while loading.
  useEffect(() => {
    let alive = true
    const withBuilds = library.filter((e) => e.hasBuild)
    if (withBuilds.length === 0) return
    void Promise.all(
      withBuilds.map(async (e) => {
        const sheet = await poe2.invoke('build:get', e.key, e.variant).catch(() => null)
        return [e.key, sheet] as const
      })
    ).then((pairs) => {
      if (!alive) return
      const next: Record<string, Poe2BuildSheet | null> = {}
      for (const [k, s] of pairs) next[k] = s
      setSheets({ id: requestId, items: next })
    })
    return () => {
      alive = false
    }
  }, [requestId])

  const selectedClassObj = useMemo(
    () => POE2_CLASSES.find((c) => c.className === character.className),
    [character.className]
  )

  const followedEntry = useMemo(
    () => (following ? library.find((e) => e.key === following.key) : undefined),
    [following, library]
  )

  const patchChar = (patch: Partial<typeof character>): void => {
    void poe2.invoke('character:patch', patch)
  }

  const stepLevel = (delta: number): void => {
    const next = Math.max(1, Math.min(100, (character.level || 1) + delta))
    setLevelDraft(String(next))
    patchChar({ level: next })
  }

  const commitLevel = (): void => {
    const trimmed = levelDraft.trim()
    if (!trimmed) {
      setLevelDraft(String(character.level))
      return
    }
    const n = Number(trimmed)
    if (!Number.isFinite(n)) {
      setLevelDraft(String(character.level))
      return
    }
    const clamped = Math.max(1, Math.min(100, Math.round(n)))
    setLevelDraft(String(clamped))
    if (clamped !== character.level) patchChar({ level: clamped })
  }

  const handleAddUrl = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    const trimmed = urlInput.trim()
    if (!trimmed || adding) return
    setAdding(true)
    setAddError(null)
    try {
      const res = await poe2.invoke('library:addUrl', trimmed)
      if (!res.ok) {
        setAddError(res.error || 'Could not add that URL.')
      } else {
        setUrlInput('')
      }
    } catch (err) {
      setAddError((err as Error).message || 'Could not add that URL.')
    } finally {
      setAdding(false)
    }
  }

  const startRename = (entry: LibraryEntry): void => {
    setRenamingKey(entry.key)
    setRenameText(entry.customName ?? entry.title)
  }

  const commitRename = (key: string): void => {
    const next = renameText.trim()
    setRenamingKey(null)
    void poe2.invoke('library:rename', key, next)
  }

  const handleRefresh = async (key: string): Promise<void> => {
    setRefreshingKey(key)
    await poe2.invoke('library:refresh', key).catch(() => undefined)
    setRefreshingKey(null)
  }

  const leagueDisplay = character.league || ee2.config?.leagueId || ''
  const spiritTotal = character.spirit.total
  const spiritRes = character.spirit.reserved

  return (
    <div className="codex-scroll">
      <div className="library-view">
        {/* Quick My Character Bar */}
        <section className="char-bar" aria-label="My Character">
          <div className="char-bar-top">
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span className="poe-card-title">My Exile</span>
              {leagueDisplay && (
                <span
                  className="pill pill-accent"
                  title={ee2.detected ? 'Auto-synced with Exiled Exchange 2' : 'Active League'}
                >
                  {leagueDisplay}
                  {ee2.detected && ' · EE2'}
                </span>
              )}
            </div>

            {followedEntry && (
              <button
                type="button"
                className="pill pill-good"
                style={{ cursor: 'pointer' }}
                onClick={() => void poe2.invoke('library:open', followedEntry.key, { tab: 'build' })}
                title="Currently followed build for live G/P Companions & Ctrl+D Sidecar"
              >
                ★ Following: {followedEntry.customName ?? followedEntry.title}
              </button>
            )}
          </div>

          <div className="char-bar-fields">
            <input
              type="text"
              className="field-input"
              placeholder="Character name…"
              value={character.name}
              onChange={(e) => patchChar({ name: e.target.value })}
              aria-label="Character Name"
            />

            <select
              className="field-select"
              value={character.className}
              onChange={(e) => patchChar({ className: e.target.value, ascendancy: '' })}
              aria-label="Character Class"
            >
              <option value="">Class…</option>
              {POE2_CLASSES.map((c) => (
                <option key={c.className} value={c.className}>
                  {c.className}
                </option>
              ))}
            </select>

            <select
              className="field-select"
              value={character.ascendancy ?? ''}
              onChange={(e) => patchChar({ ascendancy: e.target.value })}
              aria-label="Character Ascendancy"
              disabled={!selectedClassObj}
            >
              <option value="">Ascendancy…</option>
              {(selectedClassObj?.ascendancies ?? []).map((asc) => (
                <option key={asc} value={asc}>
                  {asc}
                </option>
              ))}
            </select>

            <div className="level-stepper" title="Character Level — automatically selects your active Skills Companion step">
              <button type="button" onClick={() => stepLevel(-1)} aria-label="Decrease Level">
                −
              </button>
              <input
                type="text"
                inputMode="numeric"
                value={levelDraft}
                onChange={(e) => setLevelDraft(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                onBlur={() => {
                  if (skipLevelBlurRef.current) {
                    skipLevelBlurRef.current = false
                    return
                  }
                  commitLevel()
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitLevel()
                    skipLevelBlurRef.current = true
                    e.currentTarget.blur()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    e.nativeEvent.stopPropagation()
                    skipLevelBlurRef.current = true
                    setLevelDraft(String(character.level))
                    e.currentTarget.blur()
                  }
                }}
                aria-label="Character Level"
              />
              <button type="button" onClick={() => stepLevel(1)} aria-label="Increase Level">
                +
              </button>
            </div>
          </div>

          <div className="char-bar-pills">
            <span className="stat-chip res-fire">
              <span className="stat-chip-label">F</span>
              <span>{character.resistances.fire}%</span>
            </span>
            <span className="stat-chip res-cold">
              <span className="stat-chip-label">C</span>
              <span>{character.resistances.cold}%</span>
            </span>
            <span className="stat-chip res-lightning">
              <span className="stat-chip-label">L</span>
              <span>{character.resistances.lightning}%</span>
            </span>
            <span className="stat-chip res-chaos">
              <span className="stat-chip-label">Ch</span>
              <span>{character.resistances.chaos}%</span>
            </span>
            <span className="stat-chip spirit">
              <span className="stat-chip-label">SP</span>
              <span>
                {spiritRes}/{character.spirit.manual ? '' : '~'}{spiritTotal}
              </span>
            </span>
            <span className="pill" style={{ marginLeft: 'auto' }}>
              Lv {character.level} drives <span className="kbd">G</span> Skills Companion
            </span>
          </div>
        </section>

        {/* Paste Maxroll PoE 2 URL Bar */}
        <form className="add-url-row" onSubmit={(e) => void handleAddUrl(e)}>
          <input
            type="text"
            className="field-input"
            placeholder="Maxroll guide URL or planner ID"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value)
              if (addError) setAddError(null)
            }}
          />
          <button type="submit" className="btn btn-primary" disabled={adding || !urlInput.trim()}>
            {adding ? 'Adding…' : 'Add'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void poe2.invoke('ui:tab', 'browse')}
          >
            Browse Maxroll
          </button>
          <PlannerButton label="Build code / file" level={character.level}/>
          <Pob2ImportButton />
          <button
            type="button"
            className="btn btn-sm"
            title="Import a friend's .poe2grimoire.json shared build bundle"
            onClick={() => void poe2.invoke('share:importBuild')}
          >
            Import Friend Share
          </button>
        </form>

        {addError && (
          <div className="dup-warning-banner" role="alert">
            {addError}
          </div>
        )}

        <div className="gilded-rule subtle" />

        {/* Saved Builds Library */}
        {library.length === 0 ? (
          <div className="empty-state">
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
              <polygon
                points="18,2 33,18 18,34 3,18"
                stroke="#c7a568"
                strokeWidth="1.5"
                fill="rgba(199,165,104,0.1)"
              />
              <polygon
                points="18,8 27,18 18,28 9,18"
                stroke="#8c7248"
                strokeWidth="1"
                fill="rgba(199,165,104,0.16)"
              />
              <circle cx="18" cy="18" r="3" fill="#f0cf8e" />
            </svg>
            <div className="font-display" style={{ fontSize: '1.05em', color: 'var(--bronze-sheen)' }}>
              Your Wraeclast Grimoire is Empty
            </div>
            <div style={{ fontSize: '0.88em', color: 'var(--ink-dim)', maxWidth: 380 }}>
              Open any Maxroll Path of Exile 2 build guide or planner to capture gear priorities, linked Support Gem
              steps, interactive Passive Tree routes, and live <span className="kbd">G</span> / <span className="kbd">Ctrl+D</span>{' '}
              companions.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void poe2.invoke('ui:tab', 'browse')}
            >
              Browse Maxroll PoE 2 Guides
            </button>
          </div>
        ) : (
          <div className="build-cards">
            {library.map((entry) => {
              const isFollowed = following?.key === entry.key
              const displayName = entry.customName?.trim() || entry.title
              const bgUrl = ascendancyBgUrl(entry.ascendancy, entry.heroImage)
              const sheet = sheets?.id === requestId ? sheets.items[entry.key] : null
              const prog = countEntryChecklist(entry, sheet, character.level)
              const gearPct = prog.gearTotal > 0 ? Math.min(100, Math.round((prog.gearChecked / prog.gearTotal) * 100)) : 0
              const gemPct = prog.gemsTotal > 0 ? Math.min(100, Math.round((prog.gemsChecked / prog.gemsTotal) * 100)) : 0
              const activeVariantName =
                entry.variants.find((v) => v.index === entry.variant)?.name ?? entry.variants[0]?.name

              return (
                <article key={entry.key} className={`build-card ${isFollowed ? 'following' : ''}`}>
                  {bgUrl && (
                    <div
                      className="build-card-bg"
                      style={{ backgroundImage: `url("${bgUrl}")` }}
                      aria-hidden="true"
                    />
                  )}

                  <div className="build-card-content">
                    <div className="build-card-head">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        {renamingKey === entry.key ? (
                          <form
                            style={{ display: 'flex', gap: 5 }}
                            onSubmit={(e) => {
                              e.preventDefault()
                              commitRename(entry.key)
                            }}
                          >
                            <input
                              type="text"
                              className="field-input"
                              style={{ flex: 1, padding: '3px 7px' }}
                              value={renameText}
                              autoFocus
                              onChange={(e) => setRenameText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setRenamingKey(null)
                              }}
                            />
                            <button type="submit" className="btn btn-sm btn-primary">
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setRenamingKey(null)}
                            >
                              Cancel
                            </button>
                          </form>
                        ) : (
                          <div
                            className="build-card-title"
                            onClick={() => void poe2.invoke('library:open', entry.key)}
                          >
                            {displayName}
                          </div>
                        )}

                        <div className="build-card-meta">
                          {(entry.ascendancy || entry.className) && (
                            <span className="pill pill-accent">
                              ◆ {[entry.className, entry.ascendancy].filter(Boolean).join(' · ')}
                            </span>
                          )}
                          {entry.variants.length > 0 && (
                            <span className="pill num">
                              {entry.variants.length} Variant{entry.variants.length === 1 ? '' : 's'}
                              {activeVariantName ? ` · ${activeVariantName}` : ''}
                            </span>
                          )}
                          {entry.patch && <span className="pill">Patch {entry.patch}</span>}
                          {entry.capturedAt > 0 && (
                            <span>Updated {formatRelativeTime(entry.capturedAt)}</span>
                          )}
                        </div>
                      </div>

                      {isFollowed && <span className="pill pill-good">★ Followed</span>}
                    </div>

                    {entry.hasBuild && (
                      <div className="progress-row">
                        <div className="progress-item">
                          <div className="progress-label">
                            <span style={{ overflowWrap: 'anywhere' }}>
                              Gear acquired{prog.gearStage && ' · ' + prog.gearStage}
                            </span>
                            <span>
                              {prog.gearTotal > 0 ? prog.gearChecked + '/' + prog.gearTotal : '—'}
                            </span>
                          </div>
                          <div className="progress-track">
                            <div className="progress-fill" style={{ width: `${gearPct}%` }} />
                          </div>
                        </div>
                        <div className="progress-item">
                          <div className="progress-label">
                            <span style={{ overflowWrap: 'anywhere' }}>
                              Gems acquired{prog.gemStep && ' · ' + prog.gemStep}
                            </span>
                            <span>
                              {prog.gemsTotal > 0 ? prog.gemsChecked + '/' + prog.gemsTotal : '—'}
                            </span>
                          </div>
                          <div className="progress-track">
                            <div className="progress-fill gem" style={{ width: `${gemPct}%` }} />
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="build-card-actions">
                      {entry.hasBuild&&<PlannerButton buildKey={entry.key} variant={entry.variant} level={character.level}/>}
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() =>
                          void poe2.invoke('library:open', entry.key, {
                            tab: entry.hasBuild ? 'build' : 'guide'
                          })
                        }
                      >
                        Open
                      </button>

                      {entry.hasBuild && (
                        <button
                          type="button"
                          className={`btn btn-sm ${isFollowed ? 'btn-primary' : ''}`}
                          onClick={() => void poe2.invoke('library:follow', entry.key, entry.variant)}
                          title="Use this build for live Skills (G), Passives (P), and Ctrl+D Verdicts"
                        >
                          {isFollowed ? '★ Following' : '☆ Follow'}
                        </button>
                      )}

                      {entry.url && <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => void poe2.invoke('library:open', entry.key, { tab: 'guide' })}
                      >
                        Guide
                      </button>}

                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Export this build, notes, and checklist as a privacy-safe .poe2grimoire.json file for a friend"
                        onClick={() => void poe2.invoke('share:exportBuild', entry.key)}
                      >
                        Share
                      </button>

                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => startRename(entry)}
                      >
                        Rename
                      </button>

                      {!entry.key.startsWith('native:')&&!entry.key.startsWith('pob2:')&&<button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={refreshingKey === entry.key}
                        onClick={() => void handleRefresh(entry.key)}
                      >
                        {refreshingKey === entry.key ? 'Refreshing…' : 'Refresh'}
                      </button>}

                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        style={{ marginLeft: 'auto' }}
                        onClick={() => void poe2.invoke('library:remove', entry.key)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
