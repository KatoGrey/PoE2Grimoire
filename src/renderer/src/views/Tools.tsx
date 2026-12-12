import { useCallback, useEffect, useRef, useState } from 'react'
import type { AppState } from '@shared/types'
import type { ReferenceCatalog } from '@shared/reference-types'
import { poe2 } from '@r/lib/bridge'
import { toggleHudPin } from '@r/lib/toggle-pin'
import { priceLeague, useCurrentSheet } from './Home'
import { Sigil } from '@r/components/Sigil'
import { CraftStudio } from './tools/CraftStudio'
import { AnointCalc } from './tools/AnointCalc'
import { RegexBuilder } from './tools/RegexBuilder'
import { TrialsGuide } from './tools/TrialsGuide'
import { RunesTable } from './tools/RunesTable'
import '../styles/tools.css'

type ToolSection = 'craft' | 'anoints' | 'regex' | 'trials' | 'runes'

const TOOL_SECTIONS: ReadonlyArray<{ id: ToolSection; label: string }> = [
  { id: 'craft', label: 'Craft Studio' },
  { id: 'anoints', label: 'Anoints' },
  { id: 'regex', label: 'Regex' },
  { id: 'trials', label: 'Trials' },
  { id: 'runes', label: 'Runes' }
]

const EMPTY_CATALOG: ReferenceCatalog = {
  source: 'fallback',
  emotions: [],
  anoints: [],
  runes: [],
  essences: [],
  omens: []
}

export function Tools({ state, checkId }: { state: AppState; checkId?: string }) {
  const [section, setSection] = useState<ToolSection>('craft')
  const [catalog, setCatalog] = useState<ReferenceCatalog | null>(null)
  const [status, setStatus] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const { entry, doc: sheet } = useCurrentSheet(state)
  const league = priceLeague(state)

  useEffect(() => {
    let live = true
    void poe2
      .invoke('reference:get')
      .then((res) => {
        if (live) setCatalog(res)
      })
      .catch(() => {
        if (live) setCatalog(EMPTY_CATALOG)
      })
    return () => {
      live = false
    }
  }, [state.gameData.updatedAt, state.gameData.kinds.data, state.gameData.kinds.tree])

  useEffect(() => () => clearTimeout(statusTimerRef.current), [])

  const notify = useCallback((message: string): void => {
    clearTimeout(statusTimerRef.current)
    setStatus(message)
    statusTimerRef.current = setTimeout(() => setStatus(''), 3000)
  }, [])

  const copy = useCallback(
    (text: string): void => {
      void poe2.invoke('app:copy', text).then(
        () => notify('Copied to clipboard'),
        () => notify('Could not copy to clipboard')
      )
    },
    [notify]
  )

  const isPinned = useCallback(
    (id: string): boolean => state.pins.some((p) => p.id === id),
    [state.pins]
  )

  const pinText = useCallback(
    (id: string, title: string, body: string): void => {
      const already = state.pins.some((p) => p.id === id)
      void toggleHudPin(state, { id, kind: 'text', title, body: body.slice(0, 600) }).then(
        () => notify(already ? 'Removed from F7 HUD' : `Pinned "${title}" to F7 HUD`),
        () => notify('Could not update HUD pin')
      )
    },
    [state, notify]
  )

  const handleRefreshData = async (): Promise<void> => {
    setRefreshing(true)
    try {
      const res = await poe2.invoke('gamedata:refresh')
      if (res.ok) {
        const next = await poe2.invoke('reference:get')
        setCatalog(next)
        notify('Refreshed PoE 2 reference catalog')
      } else {
        notify(res.error || 'Could not refresh game data')
      }
    } finally {
      setRefreshing(false)
    }
  }

  const activeCatalog = catalog ?? EMPTY_CATALOG
  const buildLabel = entry?.customName?.trim() || sheet?.title || entry?.title

  return (
    <div className="tools-view">
      <header className="tl-head">
        <Sigil name="tools" />
        <div className="tl-head-meta">
          <h2>Wraeclast Toolbox</h2>
          <span className="tl-head-sub">
            {[buildLabel, league].filter(Boolean).join(' · ') || 'Path of Exile 2 Reference & Craft Studio'}
          </span>
        </div>

        <div className="tl-head-right">
          {catalog && (
            <span className={`pill ${catalog.source === 'gamedata' ? 'pill-good' : 'pill-warn'}`}>
              {catalog.source === 'gamedata'
                ? `${catalog.anoints.length} Anoints · ${catalog.runes.length} Socketables`
                : 'Core Reference'}
            </span>
          )}
          {catalog && (!catalog.anoints.length || !catalog.runes.length || catalog.source === 'fallback') && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={refreshing}
              onClick={() => void handleRefreshData()}
            >
              {refreshing ? 'Syncing…' : 'Sync Full Data'}
            </button>
          )}
        </div>
      </header>

      <nav className="tl-subnav" role="tablist" aria-label="PoE 2 Toolbox Sections">
        {TOOL_SECTIONS.map((item) => {
          const count =
            item.id === 'anoints' && catalog
              ? catalog.anoints.length
              : item.id === 'runes' && catalog
                ? catalog.runes.length
                : undefined
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={section === item.id}
              className="tl-pill-btn"
              onClick={() => {
                setSection(item.id)
                scrollRef.current?.scrollTo(0, 0)
              }}
            >
              <span>{item.label}</span>
              {count !== undefined && <span className="tl-pill-count">{count}</span>}
            </button>
          )
        })}
      </nav>

      <div className="tl-scroll" ref={scrollRef}>
        {!catalog ? (
          <div className="tl-panel">
            <div className="tl-panel-body tl-muted">Loading PoE 2 reference catalog…</div>
          </div>
        ) : (
          <>
            {section === 'craft' && (
              <CraftStudio
                checkId={checkId}
                state={state}
                sheet={sheet}
                catalog={activeCatalog}
                league={league}
                notify={notify}
              />
            )}
            {section === 'anoints' && (
              <AnointCalc
                state={state}
                sheet={sheet}
                catalog={activeCatalog}
                league={league}
                copy={copy}
                pinText={pinText}
                isPinned={isPinned}
              />
            )}
            {section === 'regex' && (
              <RegexBuilder
                state={state}
                sheet={sheet}
                copy={copy}
                pinText={pinText}
                isPinned={isPinned}
              />
            )}
            {section === 'trials' && (
              <TrialsGuide sheet={sheet} pinText={pinText} isPinned={isPinned} />
            )}
            {section === 'runes' && (
              <RunesTable state={state} catalog={activeCatalog} league={league} copy={copy} />
            )}
          </>
        )}
      </div>

      <div className="tl-status" role="status">
        {status}
      </div>
    </div>
  )
}
