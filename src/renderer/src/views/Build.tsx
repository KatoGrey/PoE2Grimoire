import { useEffect, useMemo, useRef, useState } from 'react'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import type { AppState, BuildSubTab } from '@shared/types'
import { buildPin, samePin } from '@shared/hud-pins'
import { toggleHudPin } from '@r/lib/toggle-pin'
import { ascendancyBgUrl, poe2 } from '@r/lib/bridge'
import { Paperdoll } from './build/Paperdoll'
import { PassiveTreeView } from './build/PassiveTreeView'
import { PlanView } from './build/PlanView'
import { SkillsView } from './build/SkillsView'

import {PlannerButton} from '@r/components/Planner'
import {Progression} from '@r/components/Progression'
interface BuildProps {
  state: AppState
}

const SUB_TABS: Array<{ id: BuildSubTab; label: string }> = [
  { id: 'gear', label: 'Gear' },
  { id: 'skills', label: 'Skills' },
  { id: 'tree', label: 'Passive Tree' },
  { id: 'plan', label: 'Plan' },
  { id: 'notes', label: 'Notes' }
]

function RefreshGameData({ legacy }: { legacy: boolean }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  async function refresh() {
    setBusy(true)
    setFailed(false)
    try {
      const result = await poe2.invoke('gamedata:refresh')
      const { gameData } = await poe2.invoke('state:get')
      setFailed(!result.ok || !gameData.kinds.data || !gameData.kinds.tree || !!gameData.outdated)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="build-tree-refresh" role="status">
      <span>{failed ? 'Couldn’t refresh game data. Check your connection and retry.'
        : legacy ? 'Older Maxroll data can hide skill icons and Knight passives.'
        : 'Refresh from Maxroll to load skill icons and the passive tree.'}</span>
      <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void refresh()}>
        {busy ? 'Refreshing…' : 'Refresh game data'}
      </button>
    </div>
  )
}

export function Build({ state }: BuildProps) {
  const { library, activeKey, buildSubTab, following, character, settings, gameData } = state

  const entry = useMemo(() => {
    if (activeKey) {
      const hit = library.find((e) => e.key === activeKey)
      if (hit) return hit
    }
    if (following) {
      const hit = library.find((e) => e.key === following.key)
      if (hit) return hit
    }
    return library.find((e) => e.hasBuild) ?? library[0]
  }, [activeKey, following, library])

  const requestKey = JSON.stringify([entry?.key,entry?.variant,entry?.capturedAt,gameData.updatedAt,character.level])
  const [loaded,setLoaded] = useState<{id:string;sheet:Poe2BuildSheet|null}>()
  const loading = !!entry && loaded?.id !== requestKey
  const sheet = loaded?.id === requestKey ? loaded.sheet : null
  const [pinMenuOpen, setPinMenuOpen] = useState(false)
  const [notesDraft, setNotesDraft] = useState('')
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingNotesRef = useRef<{ key: string; text: string } | null>(null)
  const pinWrapRef = useRef<HTMLDivElement | null>(null)

  const flushPendingNotes = (): void => {
    if (notesTimer.current) {
      clearTimeout(notesTimer.current)
      notesTimer.current = null
    }
    const pending = pendingNotesRef.current
    if (pending) {
      pendingNotesRef.current = null
      void poe2.invoke('library:notes', pending.key, pending.text)
    }
  }

  // Fetch normalized Poe2BuildSheet whenever active build, variant, or game data changes
  useEffect(() => {
    if (!entry) return
    let alive = true
    void poe2.invoke('build:get', entry.key, entry.variant)
      .then((res) => { if (alive) setLoaded({id:requestKey,sheet:res}) })
      .catch(() => { if (alive) setLoaded({id:requestKey,sheet:null}) })
    return () => { alive = false }
  }, [requestKey])

  // Sync personal notes input when switching builds and flush pending saves on switch or unmount
  useEffect(() => {
    setNotesDraft(entry?.notes ?? '')
    return () => {
      flushPendingNotes()
    }
  }, [entry?.key])

  // Flush pending note edits immediately when switching away from the Notes sub-tab
  useEffect(() => {
    if (buildSubTab !== 'notes') flushPendingNotes()
  }, [buildSubTab])

  // Widen overlay cleanly on Passive Tree sub-tab while visible, restore when hiding or leaving
  useEffect(() => {
    const wantWide = buildSubTab === 'tree' && settings.mode === 'overlay' && state.codexVisible
    if (!wantWide) return
    void poe2.invoke('ui:wide', true)
    return () => {
      void poe2.invoke('ui:wide', false)
    }
  }, [buildSubTab, settings.mode, state.codexVisible])

  // Close Pin dropdown on outside click
  useEffect(() => {
    if (!pinMenuOpen) return
    const onDown = (e: MouseEvent): void => {
      if (pinWrapRef.current && !pinWrapRef.current.contains(e.target as Node)) {
        setPinMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [pinMenuOpen])

  if (!entry) {
    return (
      <div className="codex-scroll">
        <div className="empty-state">
          <div className="font-display" style={{ color: 'var(--bronze-sheen)' }}>
            No Build Selected
          </div>
          <div style={{ fontSize: '0.88em', color: 'var(--ink-dim)' }}>
            Save a Maxroll Path of Exile 2 build guide or planner in your Library first.
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void poe2.invoke('ui:tab', 'library')}
          >
            Go to Library
          </button>
        </div>
      </div>
    )
  }

  const isFollowed = following?.key === entry.key && following?.variant === entry.variant
  const displayName = entry.customName?.trim() || sheet?.title || entry.title
  const ascendancy = sheet?.ascendancy ?? entry.ascendancy
  const className = sheet?.className ?? entry.className
  const bgUrl = ascendancyBgUrl(ascendancy, entry.heroImage)
  const variants = sheet?.variants?.length ? sheet.variants : entry.variants

  const pinAction = (kind: 'skills' | 'gear' | 'quests' | 'mynotes', glyph: string, label: string) => {
    const card = buildPin(kind, entry.key, entry.variant)
    const active = state.pins.some((p) => samePin(p, card))
    return (
      <button
        type="button"
        className="pin-menu-item"
        role="menuitemcheckbox"
        aria-checked={active}
        onClick={() => {
          setPinMenuOpen(false)
          void toggleHudPin(state, card)
        }}
      >
        {glyph} {active ? 'Unpin' : 'Pin'} {label}
      </button>
    )
  }

  const handleNotesChange = (text: string): void => {
    const targetKey = entry.key
    setNotesDraft(text)
    pendingNotesRef.current = { key: targetKey, text }
    if (notesTimer.current) clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(() => {
      notesTimer.current = null
      const pending = pendingNotesRef.current
      if (pending && pending.key === targetKey) {
        pendingNotesRef.current = null
        void poe2.invoke('library:notes', pending.key, pending.text)
      }
    }, 350)
  }

  const guideNoteEntries: Array<[string, string]> = sheet
    ? (
        [
          ['Summary', sheet.notes.summary],
          ['Leveling', sheet.notes.leveling],
          ['Gear & Crafting', sheet.notes.gear],
          ['Skills & Supports', sheet.notes.skills],
          ['Passive Tree', sheet.notes.passives],
          ['Endgame', sheet.notes.endgame]
        ] as Array<[string, string | undefined]>
      ).filter((pair): pair is [string, string] => Boolean(pair[1] && pair[1].trim()))
    : []

  return (
    <div className="build-shell">
      {/* Hero Header with Ascendancy Backdrop */}
      <header className="build-hero">
        {bgUrl && (
          <div
            className="build-hero-bg"
            style={{ backgroundImage: `url("${bgUrl}")` }}
            aria-hidden="true"
          />
        )}

        <div className="build-hero-inner">
          <div className="build-hero-top">
            <div style={{ minWidth: 0 }}>
              <div className="build-hero-title">{displayName}</div>
              <div className="build-hero-sub">
                {(className || ascendancy) && (
                  <span className="pill pill-accent">
                    ◆ {[className, ascendancy].filter(Boolean).join(' · ')}
                  </span>
                )}
                {sheet?.author && <span>by {sheet.author}</span>}
                {(sheet?.patch || entry.patch) && <span>Patch {sheet?.patch ?? entry.patch}</span>}
                {sheet?.level && <span className="num">Target Lv {sheet.level}</span>}
              </div>
            </div>

            <div className="build-hero-controls">
              {entry.hasBuild&&<PlannerButton buildKey={entry.key} variant={entry.variant} level={character.level}/>}
              <button
                type="button"
                className={`btn btn-sm ${isFollowed ? 'btn-primary' : ''}`}
                onClick={() => void poe2.invoke('library:follow', entry.key, entry.variant)}
                title="Follow this build & variant for live G/P Companions and Ctrl+D Verdicts"
              >
                {isFollowed ? '★ Following' : '☆ Follow Build'}
              </button>

              <div className="pin-menu-wrap" ref={pinWrapRef}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setPinMenuOpen((v) => !v)}
                  aria-expanded={pinMenuOpen}
                >
                  Pin to HUD ▾
                </button>
                {pinMenuOpen && (
                  <div className="pin-menu" role="menu">
                    {pinAction('skills', '✦', 'Active Skills')}
                    {pinAction('gear', '◈', 'Missing Gear')}
                    {pinAction('quests', '⚑', 'Campaign Quests')}
                    {pinAction('mynotes', '✎', 'My Build Notes')}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Variant Pill Switcher */}
          {variants.length > 0 && (
            <div className="variant-pills" role="tablist" aria-label="Build Variants">
              {variants.map((v) => (
                <button
                  key={v.index}
                  type="button"
                  className={`variant-pill ${v.index === entry.variant ? 'active' : ''}`}
                  onClick={() => void poe2.invoke('library:variant', entry.key, v.index)}
                >
                  {v.name}
                  {v.level ? ` · Lv ${v.level}` : ''}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {sheet&&<Progression state={state} sheet={sheet} entry={entry}/>}
      {sheet && (gameData.outdated || (!gameData.kinds.data && sheet.skillSteps.length > 0) ||
        (!gameData.kinds.tree && entry.patch === '1001' && buildSubTab !== 'tree')) &&
        <RefreshGameData legacy={!!gameData.outdated}/>}
      {/* Sub-Tabs */}
      <nav className="build-subtabs" role="tablist" aria-label="Build Sections">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={buildSubTab === t.id}
            className={`build-subtab ${buildSubTab === t.id ? 'active' : ''}`}
            onClick={() => void poe2.invoke('ui:buildSubTab', t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Sub-Tab Body */}
      {loading && !sheet ? (
        <div className="codex-scroll" style={{ display: 'grid', placeItems: 'center', color: 'var(--ink-dim)' }}>
          Loading build sheet…
        </div>
      ) : !sheet ? (
        <div className="codex-scroll">
          <div className="empty-state">
            <div className="font-display" style={{ color: 'var(--bronze-sheen)' }}>
              Planner Profile Not Captured Yet
            </div>
            <div style={{ fontSize: '0.88em', color: 'var(--ink-dim)', maxWidth: 400 }}>
              Open the <strong>Guide</strong> tab and scroll to the embedded Maxroll planner so PoE2Grimoire can
              passively capture its gear, skills, and passive tree.
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void poe2.invoke('ui:tab', 'guide')}
            >
              Open Guide Tab
            </button>
          </div>
        </div>
      ) : buildSubTab === 'tree' ? (
        <PassiveTreeView key={requestKey} following={isFollowed} level={character.level} entry={entry} sheet={sheet} gameDataUpdatedAt={gameData.updatedAt} />
      ) : (
        <div className="codex-scroll">
          {buildSubTab === 'gear' && <Paperdoll entry={entry} sheet={sheet} character={character} settings={settings} following={isFollowed} />}
          {buildSubTab === 'skills' && <SkillsView entry={entry} sheet={sheet} character={character} />}
          {buildSubTab === 'plan' && <PlanView entry={entry} sheet={sheet} character={character} />}
          {buildSubTab === 'notes' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <section className="plan-section">
                <div className="plan-section-head">
                  <span className="poe-card-title">My Personal Notes</span>
                  <span style={{ fontSize: '0.74em', color: 'var(--ink-muted)' }}>Auto-saved per build</span>
                </div>
                <div className="plan-section-body">
                  <textarea
                    className="field-textarea"
                    rows={6}
                    placeholder="Track crafting goals, breakpoint targets, or atlas notes for this build…"
                    value={notesDraft}
                    onChange={(e) => handleNotesChange(e.target.value)}
                    onBlur={flushPendingNotes}
                  />
                </div>
              </section>

              {sheet.lootfilterLinks.length > 0 && (
                <section className="plan-section">
                  <div className="plan-section-head">
                    <span className="poe-card-title">Recommended Loot Filters</span>
                  </div>
                  <div className="plan-section-body">
                    <div className="shop-list">
                      {sheet.lootfilterLinks.map((lf, idx) => (
                        <div key={idx} className="shop-row">
                          <span style={{ color: 'var(--ink-bright)' }}>{lf.name}</span>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => void poe2.invoke('app:openExternal', lf.url)}
                          >
                            Open Link ↗
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {guideNoteEntries.length > 0 && (
                <section className="plan-section">
                  <div className="plan-section-head">
                    <span className="poe-card-title">Maxroll Planner Notes</span>
                  </div>
                  <div className="plan-section-body">
                    {guideNoteEntries.map(([heading, text]) => (
                      <div key={heading} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <div style={{ fontSize: '0.82em', color: 'var(--bronze-gilt)', fontWeight: 600 }}>
                          {heading}
                        </div>
                        <div
                          className="selectable"
                          style={{ fontSize: '0.88em', color: 'var(--ink)', whiteSpace: 'pre-wrap', lineHeight: 1.48 }}
                        >
                          {text}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {sheet.warnings.length > 0 && (
                <section className="plan-section">
                  <div className="plan-section-head">
                    <span className="poe-card-title">Build Warnings</span>
                  </div>
                  <div className="plan-section-body">
                    {sheet.warnings.map((w, i) => (
                      <div key={i} style={{ fontSize: '0.84em', color: 'var(--verdict-warn)' }}>
                        ⚠ {w}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
