import { useEffect, useRef, useState } from 'react'
import type { AppState, WebState } from '@shared/types'
import { poe2 } from '@r/lib/bridge'
import {PlannerButton} from '@r/components/Planner'
import {levelSection} from '@shared/progression'

interface WebPaneProps {
  which: 'guide' | 'browse'
  state: AppState
  /** Detach the native Electron WebContentsView while a modal (Palette/Settings) covers it. */
  occluded?: boolean
}

const EMPTY_WEB: WebState = {
  which: 'browse',
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  pageKind: 'other',
  captured: false,
  toc: []
}

const QUICK_LINKS: Array<{ label: string; url: string }> = [
  { label: 'Build Guides', url: 'https://maxroll.gg/poe2/build-guides' },
  { label: 'Planner', url: 'https://maxroll.gg/poe2/planner' },
  { label: 'Tier Lists', url: 'https://maxroll.gg/poe2/tierlists' },
  { label: 'Resources', url: 'https://maxroll.gg/poe2/resources' }
]

export function WebPane({ which, state, occluded = false }: WebPaneProps) {
  const [web, setWeb] = useState<WebState>({ ...EMPTY_WEB, which })
  const [adding, setAdding] = useState(false)
  const [planner,setPlanner]=useState(false)
  const section=levelSection(web.toc,state.character.level)
  const slotRef = useRef<HTMLDivElement | null>(null)
  const zoom = state.settings.uiScale || 1

  // Subscribe to WebState pushes & pull initial state
  useEffect(() => {
    let alive = true
    const off = poe2.on('web', (ws) => {
      if (alive && ws.which === which) setWeb(ws)
    })
    void poe2
      .invoke('web:state', which)
      .then((ws) => {
        if (alive && ws) setWeb(ws)
      })
      .catch(() => undefined)
    return () => {
      alive = false
      off()
    }
  }, [which])

  // Report measured viewport rectangle (converted from zoomed CSS px -> window DIPs)
  // so Electron attaches the native WebContentsView pixel-perfectly at all UI scales.
  useEffect(() => {
    const el = slotRef.current
    if (!el || occluded || planner || !state.codexVisible) {
      void poe2.invoke('web:slot', which, null)
      return
    }

    let rafId = 0
    const syncRect = (): void => {
      cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        if (!slotRef.current) return
        const r = slotRef.current.getBoundingClientRect()
        if (r.width < 10 || r.height < 10) {
          void poe2.invoke('web:slot', which, null)
          return
        }
        void poe2.invoke('web:slot', which, {
          x: Math.round((r.left + 1) * zoom),
          y: Math.round((r.top + 1) * zoom),
          width: Math.max(1, Math.round((r.width - 2) * zoom)),
          height: Math.max(1, Math.round((r.height - 2) * zoom))
        })
      })
    }

    syncRect()
    const ro = new ResizeObserver(syncRect)
    ro.observe(el)
    window.addEventListener('resize', syncRect)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      window.removeEventListener('resize', syncRect)
      void poe2.invoke('web:slot', which, null)
    }
  }, [which, occluded, planner, state.codexVisible,web.pageKey,web.toc.length, zoom, state.wide])

  const inLibrary = Boolean(web.pageKey && state.library.some((e) => e.key === web.pageKey))
  const canAdd = web.pageKind === 'guide' || web.pageKind === 'planner'

  const handleAddCurrent = async (): Promise<void> => {
    if (!canAdd || adding) return
    setAdding(true)
    await poe2.invoke('library:addCurrent', which).catch(() => undefined)
    setAdding(false)
  }

  return (
    <div className="webpane-shell">
      <div className="webpane-toolbar">
        <button
          type="button"
          className="btn btn-sm btn-icon"
          disabled={!web.canGoBack}
          onClick={() => void poe2.invoke('web:nav', which, 'back')}
          title="Back"
        >
          ◀
        </button>
        <button
          type="button"
          className="btn btn-sm btn-icon"
          disabled={!web.canGoForward}
          onClick={() => void poe2.invoke('web:nav', which, 'forward')}
          title="Forward"
        >
          ▶
        </button>
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={() => void poe2.invoke('web:nav', which, web.loading ? 'stop' : 'reload')}
          title={web.loading ? 'Stop loading' : 'Reload page'}
        >
          {web.loading ? '✕' : '↻'}
        </button>

        <div className="webpane-url" title={web.url || 'maxroll.gg/poe2'}>
          {web.loading ? 'Loading ' : ''}
          {web.url ? web.url.replace(/^https?:\/\//, '') : 'maxroll.gg/poe2/build-guides'}
        </div>

        {canAdd && (
          <button
            type="button"
            className={`btn btn-sm ${inLibrary ? '' : 'btn-primary'}`}
            disabled={adding}
            onClick={() => {
              if (inLibrary && web.pageKey) {
                void poe2.invoke('library:open', web.pageKey, { tab: 'build' })
              } else {
                void handleAddCurrent()
              }
            }}
          >
            {inLibrary ? 'In Grimoire ✓' : adding ? 'Capturing…' : '+ Add to Grimoire'}
          </button>
        )}

        {canAdd&&web.pageKey&&<PlannerButton label="PoE 2 Planner" buildKey={web.pageKey} pageUrl={web.url} level={state.character.level} onOpen={setPlanner}/>}
        {web.url && (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => void poe2.invoke('app:openExternal', web.url)}
            title="Open in default browser"
          >
            ↗
          </button>
        )}
      </div>

      {/* Quick Browse Chips or Guide TOC Section Jump Chips */}
      {web.toc.length > 0 ? (
        <div className="webpane-toc" aria-label="Guide Sections">
          {section&&<button className="toc-chip active" onClick={()=>void poe2.invoke('web:section',which,section.id)}>Lv {state.character.level} · {section.title} ›</button>}
          {web.toc.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`toc-chip ${web.activeSection === item.id ? 'active' : ''}`}
              onClick={() => void poe2.invoke('web:section', which, item.id)}
            >
              {item.title}
            </button>
          ))}
        </div>
      ) : which === 'browse' ? (
        <div className="webpane-toc" aria-label="Maxroll PoE 2 Quick Navigation">
          {QUICK_LINKS.map((link) => (
            <button
              key={link.url}
              type="button"
              className={`toc-chip ${web.url.startsWith(link.url) ? 'active' : ''}`}
              onClick={() => void poe2.invoke('web:navigate', 'browse', link.url)}
            >
              {link.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Measured Native WebContentsView Slot */}
      <div ref={slotRef} className="webpane-slot">
        <span>
          {occluded
            ? 'Maxroll pane paused while modal is open…'
            : web.loading
              ? 'Loading Maxroll Path of Exile 2…'
              : 'Connecting to Maxroll PoE 2…'}
        </span>
      </div>
    </div>
  )
}
