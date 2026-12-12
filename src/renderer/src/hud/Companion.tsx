import { SkillDrawer } from './SkillDrawer'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CompanionMode, CompanionState } from '@shared/poe2-types'
import { poe2, resolveOverlayBuildMeta, useAppState } from '@r/lib/bridge'

import { PassiveDrawer } from './PassiveDrawer'
import { InlayControls } from '@r/components/InlayControls'

export function Companion() {
  const appState = useAppState()
  const [companion, setCompanion] = useState<CompanionState | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const [room,setRoom]=useState(760)
  useEffect(()=>poe2.on('companion:room',setRoom),[])
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 })

  // Subscribe to live companion pushes from main
  useEffect(() => {
    const off = poe2.on('companion:update', (next) => {
      setCompanion(next)
    })
    return off
  }, [])

  // Keep companion synced with AppState snapshots as well as initial load
  useEffect(() => {
    if (appState?.companion) {
      setCompanion(appState.companion)
    }
  }, [appState?.companion])

  // Sync Wraeclast accent theme & reduced-motion preference on documentElement
  useEffect(() => {
    if (!appState) return
    const root = document.documentElement
    root.setAttribute('data-accent', appState.settings.accent)
    root.setAttribute('data-reduce-motion', appState.settings.reduceMotion ? 'true' : 'false')
  }, [appState?.settings.accent, appState?.settings.reduceMotion])

  // Measure frame and report exact content size to CompanionWindow
  useEffect(() => {
    const el = frameRef.current
    if (!el) return

    const report = (): void => {
      const rect = el.getBoundingClientRect()
      const w = Math.ceil(rect.width)
      const h = Math.ceil(Math.max(rect.height, el.offsetHeight))
      if (w <= 0 || h <= 0) return
      if (lastSizeRef.current.w === w && lastSizeRef.current.h === h) return
      lastSizeRef.current = { w, h }
      void poe2.invoke('companion:size', w, h)
    }

    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [companion?.mode, companion?.stepIndex, companion?.guideKey])

  const buildMeta = useMemo(
    () =>
      resolveOverlayBuildMeta(
        appState?.library ?? [],
        appState?.following,
        companion?.guideKey,
        companion?.variantName,
        appState?.character.ascendancy
      ),
    [
      appState?.library,
      appState?.following,
      appState?.character.ascendancy,
      companion?.guideKey,
      companion?.variantName
    ]
  )

  const mode: CompanionMode = companion?.mode ?? 'skills'
  const charLevel = companion?.characterLevel ?? appState?.character.level ?? 1
  const guideKey = companion?.guideKey


  return (
    <div ref={frameRef} className="companion-frame" style={{maxHeight:room}} data-short={room<560}>
      <span className="overlay-corner-bl" aria-hidden="true" />
      <span className="overlay-corner-br" aria-hidden="true" />

      {/* Gilded Draggable Header */}
      <header className="comp-header">
        <div className="comp-title-block">
          <div className="comp-title" title={companion?.buildTitle ?? 'PoE2Grimoire Companion'}>
            {companion?.buildTitle || 'No Followed Build'}
          </div>
          <div className="comp-subrow">
            {companion?.variantName && <span className="comp-variant-badge">{companion.variantName}</span>}
            <span className="comp-level-tag num">Lv {charLevel}</span>
          </div>
        </div>

        <div className="comp-header-controls">
          <div className="comp-mode-pills" role="tablist" aria-label="Companion Mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'skills'}
              className={`comp-mode-pill ${mode === 'skills' ? 'active' : ''}`}
              onClick={() => void poe2.invoke('companion:setMode', 'skills')}
              title="Skills & Support Gems (G)"
            >
              Skills
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'passives'}
              className={`comp-mode-pill ${mode === 'passives' ? 'active' : ''}`}
              onClick={() => void poe2.invoke('companion:setMode', 'passives')}
              title="Next Passive Nodes (P)"
            >
              Passives
            </button>
          </div>

          <button
            type="button"
            className="overlay-close-btn"
            onClick={() => void poe2.invoke('companion:close')}
            title="Close Companion (Esc)"
            aria-label="Close Companion"
          >
            ×
          </button>
        </div>
      </header>
      {appState && <InlayControls state={appState} />}

      <div className="gilded-rule" />

      {!guideKey ? (
        <div className="comp-empty">
          <div className="font-display comp-empty-title">No Active Build Followed</div>
          <div className="comp-empty-desc">
            Open PoE2Grimoire (<span className="kbd">F6</span>), capture a Maxroll PoE 2 guide, and follow a
            build variant to populate your live Skills &amp; Passives companion.
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void poe2.invoke('openBuildSection', '', 'skills')}
          >
            Open Grimoire
          </button>
        </div>
      ) : mode === 'skills' && companion ? (
        <SkillDrawer
          key={JSON.stringify([guideKey, buildMeta.variantIndex, buildMeta.entry?.capturedAt, companion.stepIndex, companion.visible])}
          guideKey={guideKey}
          companion={companion}
          meta={buildMeta}
          state={appState}
        />
      ) : (
        companion && (
          <PassiveDrawer
            companion={companion}
            entry={buildMeta.entry}
            variant={buildMeta.variantIndex}
            updatedAt={appState?.gameData.updatedAt}
          />
        )
      )}
    </div>
  )
}
