import { useCallback, useEffect, useRef, useState } from 'react'
import { TAB_LABELS, TAB_ORDER, TOOL_ORDER, tabForDigit } from '@shared/tabs'
import { destinations, workspaceAt } from '@shared/workspace-navigation'
import { PEEK_KEY_LABELS } from '@shared/peek'
import { focusBuild } from '@r/lib/build-focus'
import { openMarket } from '@r/lib/market-intent'
import { Economy } from '@r/views/Economy'
import { Journey } from '@r/views/Journey'
import { Trade } from '@r/views/Trade'
import {FirstRun} from '@r/views/FirstRun'
import { Home } from '@r/views/Home'
import { Stash } from '@r/views/Stash'
import { Tools } from '@r/views/Tools'
import { Sigil } from '@r/components/Sigil'
import './styles/workspace.css'
import './styles/expedition.css'
import type { Tab } from '@shared/types'
import { Toasts } from '@r/components/Toasts'
import { InlayControls } from '@r/components/InlayControls'
import { UpdateBanner } from '@r/components/UpdateBanner'
import { isEditableTarget, poe2, useAppState } from '@r/lib/bridge'
import { Build } from '@r/views/Build'
import { Library } from '@r/views/Library'
import { Palette } from '@r/views/Palette'
import { Settings, type SettingsTab } from '@r/views/Settings'
import { WebPane } from '@r/views/WebPane'

function WraeclastCrest() {
  return (
    <svg className="codex-crest" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <polygon
        points="14,1.5 26.5,14 14,26.5 1.5,14"
        stroke="var(--accent-bright)"
        strokeWidth="1.4"
        fill="rgba(199,165,104,0.1)"
      />
      <polygon
        points="14,5.5 22.5,14 14,22.5 5.5,14"
        stroke="var(--bronze-warm)"
        strokeWidth="1"
        fill="rgba(13,13,18,0.85)"
      />
      <path
        d="M14 7.5V20.5M9.5 14H18.5"
        stroke="var(--accent-bright)"
        strokeWidth="1.2"
        strokeOpacity="0.85"
      />
      <circle cx="14" cy="14" r="2.4" fill="var(--accent-bright)" />
    </svg>
  )
}

export function App() {
  const state = useAppState()
  const [craft, setCraft] = useState<{id: string; launch: number}>()
  useEffect(() => { if (state?.tab !== 'tools') setCraft(undefined) }, [state?.tab])
  const [showSetup,setShowSetup]=useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsNav, setSettingsNav] = useState<{ tab: SettingsTab; seq: number }>({
    tab: 'inlay',
    seq: 0
  })
  const openSettings = useCallback((tab: SettingsTab = 'inlay'): void => {
    setPaletteOpen(false)
    setSettingsNav((prev) => ({ tab, seq: prev.seq + 1 }))
    setSettingsOpen(true)
  }, [])
  const [exiting, setExiting] = useState(false)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const keyboardHeldRef = useRef(false)
  const reduceMotionRef = useRef(false)

  // Keep DOM theme attributes & CSS variables synced with Settings
  useEffect(() => {
    if (!state) return
    const { accent, panelOpacity, reduceMotion } = state.settings
    reduceMotionRef.current = reduceMotion
    const root = document.documentElement
    root.setAttribute('data-accent', accent)
    root.setAttribute('data-reduce-motion', reduceMotion ? 'true' : 'false')
    root.style.setProperty('--panel-opacity', String(panelOpacity))
    root.style.setProperty('--font-scale', '1')
  }, [state?.settings.accent, state?.settings.panelOpacity, state?.settings.reduceMotion])

  // Handle main -> renderer one-shot UiCommands
  useEffect(() => {
    const off = poe2.on('command', (cmd) => {
      if (cmd.type === 'show') {
        if (hideTimerRef.current) {
          clearTimeout(hideTimerRef.current)
          hideTimerRef.current = null
        }
        setExiting(false)
      } else if (cmd.type === 'hide') {
        setPaletteOpen(false)
        setSettingsOpen(false)
        keyboardHeldRef.current = false
        setExiting(true)
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
        const delay = reduceMotionRef.current ? 10 : 185
        hideTimerRef.current = setTimeout(() => {
          hideTimerRef.current = null
          void poe2.invoke('ui:hidden', cmd.gen)
          setExiting(false)
        }, delay)
      } else if (cmd.type === 'palette') {
        setSettingsOpen(false)
        setPaletteOpen(true)
      } else if (cmd.type === 'settings') {
        openSettings(cmd.tab ?? 'inlay')
      } else if(cmd.type==='exchange'){
        setPaletteOpen(false)
        setSettingsOpen(false)
        openMarket({mode:'exchange',seed:{from:cmd.from,quantity:cmd.quantity}})
      } else if (cmd.type === 'craft') {
        setCraft(previous => ({id:cmd.id, launch:(previous?.launch ?? 0)+1}))
        setPaletteOpen(false)
        setSettingsOpen(false)
      } else if (cmd.type === 'inspectTrade') {
        setPaletteOpen(false)
        setSettingsOpen(false)
      } else if (cmd.type === 'tab') {
        setPaletteOpen(false)
        setSettingsOpen(false)
        void poe2.invoke('ui:tab', cmd.tab)
      } else if (cmd.type === 'buildSubTab') {
        focusBuild(cmd.key,cmd.variant,cmd.focus)
        setPaletteOpen(false)
        setSettingsOpen(false)
        void poe2.invoke('ui:tab', 'build')
        void poe2.invoke('ui:buildSubTab', cmd.subTab)
      }
    })
    return () => {
      off()
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    }
  }, [openSettings])

  // Single owner of ui:keyboard so PoE 2 keeps keyboard/audio unless typing in a text field or Palette
  const setKeyboard = useCallback((want: boolean): void => {
    if (keyboardHeldRef.current === want) return
    keyboardHeldRef.current = want
    void poe2.invoke('ui:keyboard', want)
  }, [])

  // Keep local ref synced with authoritative main-process keyboardHeld state
  useEffect(() => {
    if (!state) return
    keyboardHeldRef.current = state.keyboardHeld === 'ui'
  }, [state?.keyboardHeld])

  // Drive Palette's keyboard ownership cleanly through App
  useEffect(() => {
    if (paletteOpen) {
      setKeyboard(true)
    } else if (!isEditableTarget(document.activeElement)) {
      setKeyboard(false)
    }
  }, [paletteOpen, setKeyboard])

  useEffect(() => {
    const onFocusIn = (e: FocusEvent): void => {
      if (isEditableTarget(e.target)) setKeyboard(true)
    }
    const onFocusOut = (): void => {
      queueMicrotask(() => {
        if (!isEditableTarget(document.activeElement) && !paletteOpen) {
          setKeyboard(false)
        }
      })
    }
    const onMouseDown = (e: MouseEvent): void => {
      if (isEditableTarget(e.target)) setKeyboard(true)
      else if (keyboardHeldRef.current && !paletteOpen) setKeyboard(false)
    }
    const onWindowBlur = (): void => {
      // Main releases keyboard ownership on window blur; mirror immediately to prevent lockout.
      keyboardHeldRef.current = false
    }

    window.addEventListener('focusin', onFocusIn)
    window.addEventListener('focusout', onFocusOut)
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('blur', onWindowBlur)
    return () => {
      window.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [paletteOpen, setKeyboard])

  // Global keyboard shortcuts inside the panel (Ctrl+1..4, Ctrl+K, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSettingsOpen(false)
        setPaletteOpen((v) => !v)
        return
      }
      if (ctrl && !e.altKey) {
        const targetTab = tabForDigit(e.key)
        if (targetTab) {
          e.preventDefault()
          setPaletteOpen(false)
          setSettingsOpen(false)
          void poe2.invoke('ui:tab', targetTab)
          return
        }
      }
      if (e.key === 'Escape') {
        if (paletteOpen) {
          e.preventDefault()
          setPaletteOpen(false)
        } else if (settingsOpen) {
          e.preventDefault()
          setSettingsOpen(false)
        } else if (isEditableTarget(document.activeElement)) {
          ;(document.activeElement as HTMLElement).blur()
        } else if (state?.fullscreen || state?.settings.mode === 'overlay') {
          e.preventDefault()
          void poe2.invoke('ui:toggle')
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [paletteOpen, settingsOpen, state?.settings.mode, state?.fullscreen])

  // Docked overlay width resize dragging
  const startEdgeResize = (e: React.MouseEvent): void => {
    if (!state || state.fullscreen || state.settings.mode !== 'overlay' || state.wide) return
    e.preventDefault()
    const startX = e.screenX
    const startW = state.settings.panelWidth
    const dock = state.settings.dock
    let lastClamped = startW
    let resized = false

    const onMove = (mv: MouseEvent): void => {
      const dx = mv.screenX - startX
      const nextWidth = dock === 'right' ? startW - dx : startW + dx
      const clamped = Math.max(420, Math.min(1100, Math.round(nextWidth)))
      if (clamped !== lastClamped) {
        lastClamped = clamped
        resized = true
        void poe2.invoke('ui:bounds', { width: clamped })
      }
    }
    const onUp = (): void => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      if (resized) {
        void poe2.invoke('settings:patch', { panelWidth: lastClamped })
      }
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  if (!state) {
    return (
      <div className="codex-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="font-display" style={{ color: 'var(--bronze-gilt)', letterSpacing: '0.1em' }}>
          Opening Wraeclast Grimoire…
        </div>
      </div>
    )
  }

  const { settings, tab, companion, hudOn, pins, game, ee2, hotkeyErrors, wide } = state
  const active=state.library.find(e=>e.key===state.activeKey)
  const localGuide=!!active?.key.startsWith('native:')&&!active.url
  const isOverlay = state.fullscreen || settings.mode === 'overlay'
  const modalOpen = paletteOpen || settingsOpen
  const workspace = workspaceAt(tab)
  const viewLabels: Partial<Record<Tab,string>> = {home:'My Exile',build:'Build sheet',library:'My builds'}
  const titleFor = (id:Tab) => {
    const n = [...TAB_ORDER,...TOOL_ORDER].indexOf(id) + 1
    return TAB_LABELS[id] + (n > 0 && n <= 9 ? ' (Ctrl+' + n + ')' : '')
  }
  const hasSettingsAlert = ee2.conflicts.length > 0 || hotkeyErrors.length > 0
  const hasUpdateBadge =
    state.update?.status === 'available' || state.update?.status === 'ready'

  const shellClasses = [
    'codex-shell',
    state.fullscreen ? 'gr-full' : '',
    isOverlay ? `dock-${settings.dock}` : 'mode-window',
    exiting ? 'exiting' : ''
  ]
    .filter(Boolean)
    .join(' ')

  const finishSetup = () => {
    setShowSetup(false)
    if(!settings.setupDone)void poe2.invoke('settings:patch',{setupDone:true})
  }
  const switchTab = (next: Tab): void => {
    setShowSetup(false)
    setPaletteOpen(false)
    setSettingsOpen(false)
    void poe2.invoke('ui:tab', next)
  }

  return (
    <div
      className={shellClasses}
      onMouseEnter={() => void poe2.invoke('ui:hover', true)}
      onMouseLeave={() => void poe2.invoke('ui:hover', false)}
    >
      {/* Bottom bronze corner filigree */}
      <span className="codex-corner-bl" aria-hidden="true" />
      <span className="codex-corner-br" aria-hidden="true" />

      {/* Resize edge when docked in overlay mode */}
      {isOverlay && !state.fullscreen && !wide && (
        <div
          className={`codex-resize-edge ${settings.dock === 'right' ? 'edge-left' : 'edge-right'}`}
          onMouseDown={startEdgeResize}
          title="Drag to resize overlay width"
        />
      )}

      {/* Top Chrome Header */}
      <header className="codex-header">
        <div className="codex-brand">
          <WraeclastCrest />
          <div className="codex-title-wrap">
            <span className="codex-title">PoE2Grimoire</span>
            <span className="codex-subtitle">{workspace.mode} · {state.fullscreen?'Fullscreen':'Overlay'}</span>
          </div>
        </div>

        <div className="codex-actions">
          <button className="chrome-btn gr-pause" type="button" onClick={()=>void poe2.invoke('ui:pause')}
            aria-label="Pause all overlays" title={'Pause overlays and item checks · Resume with '+(settings.hotkeys.toggleCodex?settings.hotkeys.toggleCodex+' or ':'')+'the tray'}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden>
              <path d="M3.5 2.5H6.5V13.5H3.5zM9.5 2.5H12.5V13.5H9.5z" />
            </svg>
          </button>
          <button className="chrome-btn expand-gr" type="button" onClick={()=>void poe2.invoke('ui:fullscreen',!state.fullscreen)}
            title={state.fullscreen?'Return to previous layout':'Fullscreen companion ('+settings.hotkeys.workspace+')'}>
            <Sigil name={state.fullscreen?'collapse':'expand'}/><span>{state.fullscreen?'Restore':'Fullscreen'}</span>
          </button>
          <button
            type="button"
            className={`chrome-btn ${companion.visible ? 'active' : ''}`}
            onClick={() => void poe2.invoke('companion:toggle', 'skills')}
            title={'Toggle Skills Companion ('+settings.companion.skillsKey+')'}
          >
            <span>Skills</span>
            <span className="kbd">{settings.companion.skillsKey}</span>
          </button>

          <button
            type="button"
            className={`chrome-btn ${hudOn && pins.length > 0 ? 'active' : ''}`}
            onClick={() => void poe2.invoke('hud:toggle')}
            title={`Toggle HUD Pins (${settings.hotkeys.toggleHud})`}
          >
            <span>HUD</span>
            <span className="kbd">{settings.hotkeys.toggleHud}</span>
          </button>

          <button
            type="button"
            className={`chrome-btn ${paletteOpen ? 'active' : ''}`}
            onClick={() => {
              setSettingsOpen(false)
              setPaletteOpen((v) => !v)
            }}
            title="Quick Search (Ctrl+K)"
          >
            <span>⌕</span>
            <span className="kbd">^K</span>
          </button>

          <button
            type="button"
            className={`chrome-btn icon-only ${settingsOpen ? 'active' : ''}`}
            onClick={() => {
              if (settingsOpen) {
                setSettingsOpen(false)
              } else {
                openSettings('inlay')
              }
            }}
            title={
              hasSettingsAlert
                ? 'Settings (Hotkey warning!)'
                : hasUpdateBadge && state.update?.release
                  ? state.update.status === 'ready'
                    ? `Settings (Update v${state.update.release.version} ready to install)`
                    : `Settings (Update v${state.update.release.version} available)`
                  : 'Settings'
            }
            style={{ position: 'relative' }}
          >
            ⚙
            {(hasSettingsAlert || hasUpdateBadge) && (
              <span
                style={{
                  position: 'absolute',
                  top: 3,
                  right: 3,
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: hasSettingsAlert ? 'var(--verdict-bad)' : 'var(--bronze-sheen)'
                }}
              />
            )}
          </button>

          <button
            type="button"
            className="chrome-btn icon-only"
            onClick={() => void poe2.invoke('ui:mode', isOverlay ? 'window' : 'overlay')}
            title={isOverlay ? 'Switch to Movable Window Mode' : 'Dock as In-Game Overlay'}
          >
            {isOverlay ? '❐' : '▣'}
          </button>

          <button
            type="button"
            className="chrome-btn icon-only"
            onClick={() => void poe2.invoke(isOverlay ? 'ui:toggle' : 'ui:minimize')}
            title={isOverlay ? `Hide Overlay (Esc / ${settings.hotkeys.toggleCodex})` : 'Minimize Window'}
          >
            {isOverlay ? '✕' : '—'}
          </button>
        </div>
      </header>

      <div className="gilded-rule" />

      {/* Primary Top Navigation Bar */}
      <div className="codex-nav-bar">
        <nav className="codex-tabs expedition-nav" aria-label="Main navigation">
          {destinations.map(section => {
            const active = section === workspace
            const target = section.tabs[0]
            return <button type="button" key={target} className={'codex-tab'+(active?' active':'')}
              aria-current={active?'true':undefined} title={section.label + ' · ' + section.tabs.map(titleFor).join(' / ')}
              onClick={() => switchTab(target)}>
              <Sigil name={target}/><span>{section.label}</span>
            </button>
          })}
          {workspace.tabs.length > 1 && <div className="expedition-pages" role="group" aria-label={workspace.label+' sections'}>
            {workspace.tabs.map(id => <button type="button" key={id} aria-current={id===tab?'page':undefined}
              title={titleFor(id)} onClick={() => switchTab(id)}>
              {viewLabels[id] || TAB_LABELS[id]}
            </button>)}
          </div>}
        </nav>

        <div className="codex-status-strip">

          <span
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            title={
              game.running
                ? game.foreground
                  ? 'Path of Exile 2 is active in foreground'
                  : 'Path of Exile 2 is running'
                : 'Path of Exile 2 not detected'
            }
          >
            <span className={`status-dot ${game.running ? 'live' : ''}`} />
            <span>{game.cloud==='bound'||game.cloud==='detected'?'GeForce NOW':game.running?'PoE 2':'Standby'}</span>
          </span>
        </div>
      </div>

      {state.peek?.on && <div className="gr-peek-strip">
        <span>Peek · {state.peek.held?'Interactive':'Click-through'}</span>
        <span>Hold <b>{PEEK_KEY_LABELS[settings.peekKey]}</b> to use · {settings.hotkeys.togglePeek?settings.hotkeys.togglePeek+' exits':'Exit via tray'}</span>
      </div>}
      <InlayControls state={state} openSettings={() => openSettings('inlay')} />

      {/* Active View Body */}
      <main className="codex-body">
        <UpdateBanner state={state} onOpenUpdates={() => openSettings('data')} />
        {tab==='home' && (showSetup||(!settings.setupDone && !state.library.length)
          ?<FirstRun state={state} go={switchTab} finish={finishSetup} configure={()=>openSettings('inlay')}/>
          :<Home state={state} go={switchTab}/>)}
        {tab==='trade' && <Trade state={state}/>}
        {tab==='journey' && <Journey state={state}/>}
        {tab==='market' && <Economy state={state}/>}
        {tab==='stash' && <Stash state={state}/>}
        {tab==='tools' && <Tools key={craft?.launch} state={state} checkId={craft?.id}/>}
        {tab === 'library' && <Library state={state} />}
        {tab === 'build' && <Build state={state} />}
        {tab === 'guide' && (localGuide ? <div className="codex-scroll">
          <section className="poe-card" style={{padding:18,display:'grid',gap:12}}>
            <div className="poe-card-title">{active?.customName||active?.title}</div>
            <p>This file has no Maxroll guide link. View its instructions in the build sheet.</p>
            <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
              {(['skills','tree','gear','notes'] as const).map((part,i)=><button type="button" className="btn" key={part} onClick={()=>void poe2.invoke('openBuildSection',active!.key,part)}>{['Skills','Passive tree','Gear','Notes'][i]}</button>)}
            </div>
          </section>
        </div> : <WebPane which="guide" state={state} occluded={modalOpen} />)}
        {tab === 'browse' && <WebPane which="browse" state={state} occluded={modalOpen} />}

        {/* Modals & Notifications */}
        {paletteOpen && <Palette state={state} onSetup={()=>{setShowSetup(true);void poe2.invoke('ui:tab','home')}} onSettings={()=>openSettings('inlay')} onClose={() => setPaletteOpen(false)} />}
        {settingsOpen && (
          <Settings
            state={state}
            initialTab={settingsNav.tab}
            initialTabSeq={settingsNav.seq}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        <Toasts />
      </main>
    </div>
  )
}
