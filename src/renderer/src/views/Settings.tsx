import { useEffect, useRef, useState } from 'react'
import { HUD_ANCHORS, LAYOUT_PRESETS, describeScreen } from '@shared/layout'
import { PEEK_KEYS, PEEK_KEY_LABELS, PEEK_OPACITY_MAX, PEEK_OPACITY_MIN } from '@shared/peek'
import type { Poe2GameDataKind } from '@shared/poe2-types'
import { POE2_ACCENTS, type AppState, type Settings as SettingsModel } from '@shared/types'
import { POE2_ACCENT_META, poe2 } from '@r/lib/bridge'

interface SettingsProps {
  state: AppState
  onClose: () => void
}

type SettingsTab = 'inlay' | 'appearance' | 'ee2' | 'companions' | 'data'

const GAMEDATA_LABELS: Record<Poe2GameDataKind, string> = {
  data: 'Core Data',
  tree: 'Passive Tree',
  endgame: 'Atlas Tree',
  gemAcquisition: 'Uncut Tiers',
  tradeStats: 'Trade Stats',
  uniques: 'Uniques'
}

function Toggle({
  checked,
  onChange,
  label
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="poe-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="poe-switch-thumb" />
    </button>
  )
}

export function Settings({ state, onClose }: SettingsProps) {
  const { settings, ee2, displays, gameData, hotkeyErrors, appVersion } = state
  const [tab, setTab] = useState<SettingsTab>('inlay')
  const { inlay }=settings
  const [bindError,setBindError]=useState(false)
  const stream=state.game.cloud
  const updateInlay=(change: Partial<typeof inlay>)=>patch({inlay:{...inlay,...change}})
  const [syncingEe2, setSyncingEe2] = useState(false)
  const [refreshingData, setRefreshingData] = useState(false)
  const [customPathDraft, setCustomPathDraft] = useState(settings.ee2.customConfigPath ?? '')
  const [skillsKeyDraft, setSkillsKeyDraft] = useState(settings.companion.skillsKey)
  const [passivesKeyDraft, setPassivesKeyDraft] = useState(settings.companion.passivesKey)
  const [hotkeysDraft, setHotkeysDraft] = useState(settings.hotkeys)
  const skipBlurFieldRef = useRef<string | null>(null)

  useEffect(() => {
    setCustomPathDraft(settings.ee2.customConfigPath ?? '')
  }, [settings.ee2.customConfigPath])

  useEffect(() => {
    setSkillsKeyDraft(settings.companion.skillsKey)
  }, [settings.companion.skillsKey])

  useEffect(() => {
    setPassivesKeyDraft(settings.companion.passivesKey)
  }, [settings.companion.passivesKey])

  useEffect(() => {
    setHotkeysDraft(settings.hotkeys)
  }, [
    settings.hotkeys.toggleCodex,
    settings.hotkeys.toggleHud,
    settings.hotkeys.openSearch,
    settings.hotkeys.workspace,
    settings.hotkeys.togglePeek
  ])

  const patch = (p: Partial<SettingsModel>): void => {
    void poe2.invoke('settings:patch', p)
  }

  const commitSkillsKey = (): void => {
    const next = skillsKeyDraft.trim().toUpperCase() || 'G'
    setSkillsKeyDraft(next)
    if (next !== settings.companion.skillsKey) {
      patch({ companion: { ...settings.companion, skillsKey: next } })
    }
  }

  const commitPassivesKey = (): void => {
    const next = passivesKeyDraft.trim().toUpperCase() || 'P'
    setPassivesKeyDraft(next)
    if (next !== settings.companion.passivesKey) {
      patch({ companion: { ...settings.companion, passivesKey: next } })
    }
  }

  const commitHotkey = (field: keyof SettingsModel['hotkeys']): void => {
    const next = hotkeysDraft[field].trim()
    setHotkeysDraft((cur) => ({ ...cur, [field]: next }))
    if (next !== settings.hotkeys[field]) {
      patch({ hotkeys: { ...settings.hotkeys, [field]: next } })
    }
  }

  const handleSyncEe2 = async (): Promise<void> => {
    setSyncingEe2(true)
    await poe2.invoke('syncEe2Config').catch(() => undefined)
    setSyncingEe2(false)
  }

  const handleRefreshData = async (): Promise<void> => {
    setRefreshingData(true)
    await poe2.invoke('gamedata:refresh').catch(() => undefined)
    setRefreshingData(false)
  }

  const ee2Hotkeys = ee2.config
    ? Array.from(
        new Set(
          [
            ee2.config.overlayKey ? `Overlay: ${ee2.config.overlayKey}` : '',
            ...ee2.config.priceCheckHotkeys.map((k) => `Price Check: ${k}`),
            ...ee2.config.hotkeys
          ].filter(Boolean)
        )
      )
    : []

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="PoE2Grimoire Settings"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="settings-modal">
        <header className="settings-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 style={{ fontSize: '1em', color: 'var(--bronze-sheen)' }}>Settings</h2>
            {ee2.conflicts.length > 0 && (
              <span className="pill pill-bad">⚠ {ee2.conflicts.length} Hotkey Conflict</span>
            )}
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Done <span className="kbd">Esc</span>
          </button>
        </header>

        <nav className="settings-tabs" role="tablist">
          <button type="button" className={`settings-tab ${tab==='inlay'?'active':''}`} onClick={()=>setTab('inlay')}>Hover</button>
          <button
            type="button"
            className={`settings-tab ${tab === 'appearance' ? 'active' : ''}`}
            onClick={() => setTab('appearance')}
          >
            Layout
          </button>
          <button
            type="button"
            className={`settings-tab ${tab === 'ee2' ? 'active' : ''}`}
            onClick={() => setTab('ee2')}
          >
            Exiled Exchange 2 {ee2.conflicts.length > 0 ? '⚠' : ''}
          </button>
          <button
            type="button"
            className={`settings-tab ${tab === 'companions' ? 'active' : ''}`}
            onClick={() => setTab('companions')}
          >
            Keys &amp; HUD
          </button>
          <button
            type="button"
            className={`settings-tab ${tab === 'data' ? 'active' : ''}`}
            onClick={() => setTab('data')}
          >
            Data
          </button>
        </nav>

        <div className="settings-body">
          {tab==='inlay' && <>
            <section className="settings-section">
              <div className="setting-row">
                <div className="settings-section-title">Smart Hover · OCR Tooltip Reader</div>
                <Toggle label="Smart Hover" checked={inlay.hover} onChange={hover=>updateInlay({hover})}/>
              </div>
              <div className="setting-hint">Reads visible English tooltips locally in memory for currency, uniques, Uncut Gems, Waystones, rare gear priority stats, and Passive Tree nodes. Press Shift+F8 anytime for a manual full-viewport scan.</div>
              <div className="setting-row">
                <span className="pill">{state.inlayStatus?.reader ?? 'Off'}</span>
                <span className="setting-hint">{state.game.rect ? Math.round(state.game.rect.width)+' × '+Math.round(state.game.rect.height)+' UI pixels' : 'Waiting for PoE 2'}</span>
              </div>
              <div className="setting-row">
                <div className="setting-row-copy"><span className="setting-label">Hands-free Auto Hover</span>
                <span className="setting-hint">Automatically read tooltips when your cursor rests on an item, gem, Waystone, or passive node. Hides immediately when you move away and pauses while clicking or holding modifiers.</span></div>
                <Toggle label="Hands-free Auto Hover" checked={!!inlay.autoHover} onChange={autoHover=>updateInlay({autoHover,...(autoHover?{hover:true}:{})})}/>
              </div>
              {inlay.autoHover && <label className="setting-row"><span className="setting-label">Dwell delay · {inlay.dwellMs ?? 260} ms</span><input type="range" min="150" max="600" step="10" value={Math.min(600, Math.max(150, inlay.dwellMs ?? 260))} onChange={e=>updateInlay({dwellMs:Number(e.target.value)})}/></label>}
              <div className="setting-row">
                <div className="setting-row-copy"><span className="setting-label">Smart hover · {settings.companion.skillsKey} / {settings.companion.passivesKey}</span>
                <span className="setting-hint">Scan once when you open Skills or Passives with its key. Hover names to see linked supports or upcoming notables. Esc clears the scan.{!settings.companion.enabled?' Enable the panel companion first.':!inlay.hover?' Inspection is paused.':''}</span></div>
                <Toggle label="Smart hover" checked={!!inlay.smartHover} onChange={smartHover=>updateInlay({smartHover,...(smartHover?{hover:true}:{})})}/>
              </div>
              {inlay.smartHover && <label className="setting-row"><span className="setting-label">Panel delay · {inlay.delay} ms</span><input type="range" min="250" max="1400" step="10" value={inlay.delay} onChange={e=>updateInlay({delay:Number(e.target.value)})}/></label>}
              <div className="setting-row">
                <div className="setting-row-copy"><span className="setting-label">Quick inspect · Left Alt</span>
                <span className="setting-hint">Tap Left Alt over an item for one nearby tooltip read. Holding it never repeats. The game still receives the key.</span></div>
                <Toggle label="Quick inspect" checked={!!inlay.altInspect} onChange={altInspect=>updateInlay({altInspect,...(altInspect?{hover:true}:{})})}/>
              </div>
              <div className="setting-row">
                <div className="setting-row-copy"><span className="setting-label">Build hints</span>
                  <span className="setting-hint">Linked supports, socket order, Uncut Gem cuts, Waystone danger, passive tracking, and gear priorities.</span></div>
                <Toggle label="Build hints" checked={inlay.guide} onChange={guide=>updateInlay({guide})}/>
              </div>
              <div className="setting-row">
                <div className="setting-row-copy"><span className="setting-label">Adaptive placement</span>
                  <span className="setting-hint">Fit the companion and copied item cards around the game, its panels and EE2. Drag the companion to override.</span></div>
                <Toggle label="Adaptive placement" checked={inlay.adaptive} onChange={adaptive=>updateInlay({adaptive})}/>
              </div>
            </section>
            <section className="settings-section">
              <div className="setting-row"><div className="settings-section-title">GeForce NOW · Windows</div>
                <Toggle label="GeForce NOW" checked={!!settings.geForceNow} onChange={geForceNow=>{setBindError(false);patch({geForceNow})}}/>
              </div>
              <div className="setting-hint">Track the GeForce NOW streaming window for Smart Hover, OCR build intelligence, and prices. Change level manually and use Planner → GeForce NOW to export. Local game logs pause in this mode.</div>
              <div className="setting-row">
                <div className="setting-row-copy">
                  <span className="setting-label">GeForce NOW in Browser (Chrome / Edge / Brave / Opera / Firefox)</span>
                  <span className="setting-hint">Opt in to link a play.geforcenow.com browser tab. Requires clicking Link this PoE 2 session for that exact window — switching tabs revokes capture immediately.</span>
                </div>
                <Toggle label="GeForce NOW in Browser" checked={!!settings.geForceNowBrowser} onChange={geForceNowBrowser=>{setBindError(false);patch({geForceNowBrowser,...(geForceNowBrowser?{geForceNow:true}:{})})}}/>
              </div>
              {settings.geForceNow&&<>
                <div className="setting-row">
                  <span className="pill">{stream==='candidate'?'Confirm this stream':stream==='bound'?'Session linked':stream==='detected'?'PoE 2 detected':'Waiting for stream'}</span>
                  {(stream==='candidate'||stream==='bound')&&<button type="button" className="btn btn-sm" onClick={()=>void poe2.invoke('cloud:bind',stream==='candidate').then(ok=>setBindError(!ok))}>{stream==='candidate'?'Link this PoE 2 session':'Unlink session'}</button>}
                </div>
                {stream==='candidate'&&<div className="setting-hint">Confirm only if the window you just focused is your active PoE 2 GeForce NOW session. Unlink before switching games.</div>}
                {(!stream||bindError)&&<div className="setting-hint">Focus the PoE 2 stream in the GeForce NOW Windows app{settings.geForceNowBrowser?' or your play.geforcenow.com browser tab':''}, then return here within a minute.</div>}
              </>}
            </section>
            <section className="settings-section">
              <div className="setting-row"><div className="settings-section-title">Built-in prices</div>
                <Toggle label="Built-in prices" checked={inlay.prices} onChange={prices=>updateInlay({prices})}/>
              </div>
              <div className="setting-hint">poe.ninja estimates for currency and listed uniques. Ctrl+C shows stack totals. For rare gear and specific rolls, use your EE2 price check.</div>
              <select className="field-select" aria-label="Price league" value={inlay.league} onChange={e=>updateInlay({league:e.target.value})}>
                <option value="">Follow {ee2.config?.leagueId?'EE2':'character'} · {ee2.config?.leagueId ?? state.character.league ?? 'Standard'}</option>
                {[...new Set([...(state.inlayStatus?.leagues ?? []),inlay.league,'Standard','Hardcore'])].filter(Boolean).map(l=><option key={l} value={l}>{l}</option>)}
              </select>
              <span className="setting-hint">{state.inlayStatus?.market}</span>
            </section>
          </>}
          {/* ---------------- Appearance & Layout ---------------- */}
          {tab === 'appearance' && (
            <>
              <section className="settings-section">
                <div className="settings-section-title">Wraeclast Accent Theme</div>
                <div className="setting-hint">
                  Recolors overlay chrome &amp; active indicators only — PoE 2 rarity, gem, and socket colors stay locked.
                </div>
                <div className="accent-grid">
                  {POE2_ACCENTS.map((accent) => {
                    const meta = POE2_ACCENT_META[accent]
                    return (
                      <button
                        key={accent}
                        type="button"
                        className={`accent-swatch ${settings.accent === accent ? 'active' : ''}`}
                        onClick={() => patch({ accent })}
                      >
                        <span
                          className="accent-orb"
                          style={{
                            background: `linear-gradient(135deg, ${meta.bright}, ${meta.primary})`
                          }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.84em', color: 'var(--ink-bright)' }}>
                            {meta.label}
                          </div>
                          <div style={{ fontSize: '0.72em', color: 'var(--ink-muted)' }}>{meta.subtitle}</div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-title">Scale, Opacity &amp; Docking</div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Font &amp; UI Scale</span>
                    <span className="setting-hint num">{Math.round(settings.uiScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    className="poe-range"
                    style={{ width: 170 }}
                    min={0.8}
                    max={1.4}
                    step={0.05}
                    value={settings.uiScale}
                    onChange={(e) => patch({ uiScale: Number(e.target.value) })}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Panel Opacity</span>
                    <span className="setting-hint num">{Math.round(settings.panelOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    className="poe-range"
                    style={{ width: 170 }}
                    min={0.6}
                    max={1}
                    step={0.02}
                    value={settings.panelOpacity}
                    onChange={(e) => patch({ panelOpacity: Number(e.target.value) })}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Docked Panel Width</span>
                    <span className="setting-hint num">{settings.panelWidth} px</span>
                  </div>
                  <input
                    type="range"
                    className="poe-range"
                    style={{ width: 170 }}
                    min={420}
                    max={1100}
                    step={10}
                    value={settings.panelWidth}
                    onChange={(e) => patch({ panelWidth: Number(e.target.value) })}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Fade While Playing</span>
                    <span className="setting-hint num">
                      {settings.fadeWhilePlaying >= 1
                        ? 'Off (100%)'
                        : `${Math.round(settings.fadeWhilePlaying * 100)}% when cursor is in PoE 2`}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="poe-range"
                    style={{ width: 170 }}
                    min={0.25}
                    max={1}
                    step={0.05}
                    value={settings.fadeWhilePlaying}
                    onChange={(e) => patch({ fadeWhilePlaying: Number(e.target.value) })}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Dock Side</span>
                    <span className="setting-hint">Which edge of PoE 2 the overlay panel anchors to</span>
                  </div>
                  <div className="segmented">
                    <button
                      type="button"
                      className={settings.dock === 'left' ? 'active' : ''}
                      onClick={() => patch({ dock: 'left' })}
                    >
                      Left
                    </button>
                    <button
                      type="button"
                      className={settings.dock === 'right' ? 'active' : ''}
                      onClick={() => patch({ dock: 'right' })}
                    >
                      Right
                    </button>
                  </div>
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Window Mode</span>
                    <span className="setting-hint">Docked always-on-top overlay vs movable side-monitor window</span>
                  </div>
                  <div className="segmented">
                    <button
                      type="button"
                      className={settings.mode === 'overlay' ? 'active' : ''}
                      onClick={() => void poe2.invoke('ui:mode', 'overlay')}
                    >
                      Overlay
                    </button>
                    <button
                      type="button"
                      className={settings.mode === 'window' ? 'active' : ''}
                      onClick={() => void poe2.invoke('ui:mode', 'window')}
                    >
                      Window
                    </button>
                  </div>
                </div>

                {displays.length > 0 && (
                  <div className="setting-row">
                    <div className="setting-row-copy">
                      <span className="setting-label">Target Display</span>
                      <span className="setting-hint">Follow Path of Exile 2 automatically or pin to a monitor</span>
                    </div>
                    <select
                      className="field-select"
                      value={settings.display}
                      onChange={(e) => patch({ display: e.target.value })}
                    >
                      <option value="auto">Auto (Follow PoE 2)</option>
                      {displays.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.label} — {describeScreen(d.width, d.height, d.scale)}
                          {d.hasGame ? ' (PoE 2)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Screen Preset</span>
                    <span className="setting-hint">One-click width &amp; scale fit for standard or ultrawide displays</span>
                  </div>
                  <select
                    className="field-select"
                    value={settings.layoutPreset}
                    onChange={(e) =>
                      void poe2.invoke('layout:apply', e.target.value as SettingsModel['layoutPreset'])
                    }
                  >
                    <option value="auto">Auto-fit Display</option>
                    {LAYOUT_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} ({p.width}×{p.height})
                      </option>
                    ))}
                    {settings.layoutPreset === 'custom' && <option value="custom">Custom</option>}
                  </select>
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Reduce Motion</span>
                    <span className="setting-hint">Disable panel slide/fade animations</span>
                  </div>
                  <Toggle
                    checked={settings.reduceMotion}
                    onChange={(v) => patch({ reduceMotion: v })}
                    label="Reduce Motion"
                  />
                </div>
              </section>
            </>
          )}

          {/* ---------------- Exiled Exchange 2 Integration ---------------- */}
          {tab === 'ee2' && (
            <>
              <section className="settings-section">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div className="settings-section-title">Exiled Exchange 2 Bridge</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`pill ${ee2.detected ? 'pill-good' : ''}`}>
                      {ee2.detected ? '● Detected' : '○ Not Found'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      disabled={syncingEe2}
                      onClick={() => void handleSyncEe2()}
                    >
                      {syncingEe2 ? 'Syncing…' : 'Re-sync EE2 Config'}
                    </button>
                  </div>
                </div>

                {ee2.config && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.84em' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {ee2.config.leagueId && (
                        <span className="pill pill-accent">League: {ee2.config.leagueId}</span>
                      )}
                      <span className="pill num">{ee2.config.mapStats.length} Map Danger Rules</span>
                      <span className="pill">
                        Restore Clipboard: {ee2.config.restoreClipboard ? 'On' : 'Off'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.82em', color: 'var(--ink-muted)', wordBreak: 'break-all' }}>
                      Config: {ee2.config.configPath}
                    </div>
                  </div>
                )}

                {ee2Hotkeys.length > 0 && (
                  <div>
                    <div style={{ fontSize: '0.78em', color: 'var(--ink-dim)', marginBottom: 4 }}>
                      Detected EE2 Hotkeys (never intercepted by PoE2Grimoire)
                    </div>
                    <div className="ee2-hotkey-chips">
                      {ee2Hotkeys.map((hk) => (
                        <span key={hk} className="pill">
                          {hk}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {ee2.conflicts.length > 0 && (
                  <div className="ee2-conflict-box" role="alert">
                    <strong style={{ color: '#ff8a8a', fontSize: '0.88em' }}>
                      ⚠ Hotkey Conflicts Detected with Exiled Exchange 2
                    </strong>
                    {ee2.conflicts.map((c, idx) => (
                      <div key={idx} style={{ fontSize: '0.82em', color: '#ffd0d0' }}>
                        <span className="kbd">{c.hotkey}</span> is used by both{' '}
                        <strong>{c.grimoireAction}</strong> and EE2 (<strong>{c.ee2Label}</strong>). Change it under
                        Companions &amp; Keys to avoid collisions.
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="settings-section">
                <div className="settings-section-title">Sidecar Bubbles (Ctrl+D / Ctrl+C)</div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Enable EE2 Bridge &amp; Cooperation</span>
                    <span className="setting-hint">Read EE2 config.json for league, map mods, and hotkey safety</span>
                  </div>
                  <Toggle
                    checked={settings.ee2.enabled}
                    onChange={(v) => patch({ ee2: { ...settings.ee2, enabled: v } })}
                    label="Enable EE2 Bridge"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Passive Clipboard Watcher</span>
                    <span className="setting-hint">React to PoE 2 Ctrl+C and EE2 Ctrl+D item copies automatically</span>
                  </div>
                  <Toggle
                    checked={settings.ee2.watchClipboard}
                    onChange={(v) => patch({ ee2: { ...settings.ee2, watchClipboard: v } })}
                    label="Watch Clipboard"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Gear Build Verdicts</span>
                    <span className="setting-hint">Score copied gear against active build priorities &amp; resist caps</span>
                  </div>
                  <Toggle
                    checked={settings.ee2.showItemVerdicts}
                    onChange={(v) => patch({ ee2: { ...settings.ee2, showItemVerdicts: v } })}
                    label="Show Item Verdicts"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Skill, Support &amp; Uncut Gem Advisor</span>
                    <span className="setting-hint">Show linked supports &amp; &ldquo;Cut This Next&rdquo; recommendations</span>
                  </div>
                  <Toggle
                    checked={settings.ee2.showGemAdvisor}
                    onChange={(v) => patch({ ee2: { ...settings.ee2, showGemAdvisor: v } })}
                    label="Show Gem Advisor"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Waystone Danger Checker</span>
                    <span className="setting-hint">Flag build-breaking Waystone mods + EE2 danger rules</span>
                  </div>
                  <Toggle
                    checked={settings.ee2.showWaystoneDanger}
                    onChange={(v) => patch({ ee2: { ...settings.ee2, showWaystoneDanger: v } })}
                    label="Show Waystone Danger"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Sidecar Auto-Hide Delay</span>
                    <span className="setting-hint num">{Math.round(settings.ee2.bubbleDurationMs / 1000)}s</span>
                  </div>
                  <input
                    type="range"
                    className="poe-range"
                    style={{ width: 170 }}
                    min={3000}
                    max={30000}
                    step={1000}
                    value={settings.ee2.bubbleDurationMs}
                    onChange={(e) =>
                      patch({ ee2: { ...settings.ee2, bubbleDurationMs: Number(e.target.value) } })
                    }
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy" style={{ flex: 1 }}>
                    <span className="setting-label">Custom EE2 config.json Path (optional)</span>
                    <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                      <input
                        type="text"
                        className="field-input"
                        style={{ flex: 1, fontSize: '0.84em' }}
                        placeholder="%APPDATA%\exiled-exchange-2\apt-data\config.json"
                        value={customPathDraft}
                        onChange={(e) => setCustomPathDraft(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() =>
                          patch({
                            ee2: {
                              ...settings.ee2,
                              customConfigPath: customPathDraft.trim() || undefined
                            }
                          })
                        }
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* ---------------- In-Game Companions, HUD & Hotkeys ---------------- */}
          {tab === 'companions' && (
            <>
              <section className="settings-section">
                <div className="settings-section-title">In-Game Panel Companions (G / P)</div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Auto-Pop Skills &amp; Passives Companions</span>
                    <span className="setting-hint">Passive key-edge watcher — zero game injection, chat-safe</span>
                  </div>
                  <Toggle
                    checked={settings.companion.enabled}
                    onChange={(v) => patch({ companion: { ...settings.companion, enabled: v } })}
                    label="Enable Companions"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">In-Game Skills Key</span>
                    <span className="setting-hint">Default PoE 2 key: G</span>
                  </div>
                  <input
                    type="text"
                    className="field-input"
                    style={{ width: 76, textAlign: 'center', textTransform: 'uppercase' }}
                    maxLength={8}
                    value={skillsKeyDraft}
                    onChange={(e) => setSkillsKeyDraft(e.target.value.toUpperCase())}
                    onBlur={() => {
                      if (skipBlurFieldRef.current === 'skillsKey') {
                        skipBlurFieldRef.current = null
                        return
                      }
                      commitSkillsKey()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitSkillsKey()
                        skipBlurFieldRef.current = 'skillsKey'
                        e.currentTarget.blur()
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        e.stopPropagation()
                        e.nativeEvent.stopPropagation()
                        skipBlurFieldRef.current = 'skillsKey'
                        setSkillsKeyDraft(settings.companion.skillsKey)
                        e.currentTarget.blur()
                      }
                    }}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">In-Game Passive Tree Key</span>
                    <span className="setting-hint">Default PoE 2 key: P</span>
                  </div>
                  <input
                    type="text"
                    className="field-input"
                    style={{ width: 76, textAlign: 'center', textTransform: 'uppercase' }}
                    maxLength={8}
                    value={passivesKeyDraft}
                    onChange={(e) => setPassivesKeyDraft(e.target.value.toUpperCase())}
                    onBlur={() => {
                      if (skipBlurFieldRef.current === 'passivesKey') {
                        skipBlurFieldRef.current = null
                        return
                      }
                      commitPassivesKey()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitPassivesKey()
                        skipBlurFieldRef.current = 'passivesKey'
                        e.currentTarget.blur()
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        e.stopPropagation()
                        e.nativeEvent.stopPropagation()
                        skipBlurFieldRef.current = 'passivesKey'
                        setPassivesKeyDraft(settings.companion.passivesKey)
                        e.currentTarget.blur()
                      }
                    }}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Auto-Close on Esc</span>
                    <span className="setting-hint">Dismiss companion automatically when pressing Esc in PoE 2</span>
                  </div>
                  <Toggle
                    checked={settings.companion.autoCloseOnEsc}
                    onChange={(v) => patch({ companion: { ...settings.companion, autoCloseOnEsc: v } })}
                    label="Auto-Close on Esc"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Chat-Safe Mode</span>
                    <span className="setting-hint">Ignore G / P while PoE 2 chat box is toggled open with Enter</span>
                  </div>
                  <Toggle
                    checked={settings.companion.chatSafe}
                    onChange={(v) => patch({ companion: { ...settings.companion, chatSafe: v } })}
                    label="Chat-Safe Mode"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Companion Anchor Side</span>
                  </div>
                  <div className="segmented">
                    <button
                      type="button"
                      className={settings.companion.side === 'left' ? 'active' : ''}
                      onClick={() => patch({ companion: { ...settings.companion, side: 'left' } })}
                    >
                      Left
                    </button>
                    <button
                      type="button"
                      className={settings.companion.side === 'right' ? 'active' : ''}
                      onClick={() => patch({ companion: { ...settings.companion, side: 'right' } })}
                    >
                      Right
                    </button>
                  </div>
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-title">Peek Click-Through &amp; Overlay Behavior</div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Peek Mode</span>
                    <span className="setting-hint">Keep panel visible &amp; click-through until you hold the Peek key</span>
                  </div>
                  <Toggle
                    checked={settings.peek}
                    onChange={(v) => patch({ peek: v })}
                    label="Peek Mode"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Peek Hold Key</span>
                  </div>
                  <select
                    className="field-select"
                    value={settings.peekKey}
                    onChange={(e) => patch({ peekKey: e.target.value as SettingsModel['peekKey'] })}
                  >
                    {PEEK_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {PEEK_KEY_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Peek Idle Opacity</span>
                    <span className="setting-hint num">{Math.round(settings.peekOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    className="poe-range"
                    style={{ width: 170 }}
                    min={PEEK_OPACITY_MIN}
                    max={PEEK_OPACITY_MAX}
                    step={0.05}
                    value={settings.peekOpacity}
                    onChange={(e) => patch({ peekOpacity: Number(e.target.value) })}
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Keep PoE 2 Focus &amp; Audio</span>
                    <span className="setting-hint">Clicks inside overlay use MA_NOACTIVATE until typing in a field</span>
                  </div>
                  <Toggle
                    checked={settings.keepGameFocus}
                    onChange={(v) => patch({ keepGameFocus: v })}
                    label="Keep Game Focus"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Auto-Hide When Alt-Tabbing</span>
                  </div>
                  <Toggle
                    checked={settings.autoHide}
                    onChange={(v) => patch({ autoHide: v })}
                    label="Auto-Hide Overlay"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">HUD Pins Anchor</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <select
                      className="field-select"
                      value={settings.hud.anchor}
                      onChange={(e) =>
                        patch({ hud: { ...settings.hud, anchor: e.target.value as SettingsModel['hud']['anchor'] } })
                      }
                    >
                      {HUD_ANCHORS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                      {settings.hud.anchor === 'custom' && <option value="custom">custom</option>}
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void poe2.invoke('hud:lock', !settings.hud.locked)}
                    >
                      {settings.hud.locked ? 'Unlock HUD' : 'Lock HUD'}
                    </button>
                  </div>
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-title">Global Overlay Hotkeys</div>
                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Only Hold Hotkeys While PoE 2 Is Active</span>
                    <span className="setting-hint">Releases F6/F7 automatically when alt-tabbed to other apps</span>
                  </div>
                  <Toggle
                    checked={settings.hotkeysOnlyInGame}
                    onChange={(v) => patch({ hotkeysOnlyInGame: v })}
                    label="Only Hold Hotkeys In Game"
                  />
                </div>
                {(
                  [
                    ['toggleCodex', 'Toggle Codex Panel'],
                    ['toggleHud', 'Toggle HUD Pins'],
                    ['workspace', 'Fullscreen companion'],
                    ['openSearch', 'Open Quick Search'],
                    ['togglePeek', 'Toggle Peek Mode']
                  ] as const
                ).map(([field, label]) => (
                  <div key={field} className="setting-row">
                    <span className="setting-label">{label}</span>
                    <input
                      type="text"
                      className="field-input"
                      style={{ width: 120, textAlign: 'center' }}
                      value={hotkeysDraft[field]}
                      onChange={(e) =>
                        setHotkeysDraft((cur) => ({ ...cur, [field]: e.target.value }))
                      }
                      onBlur={() => {
                        const key = `hotkey:${field}`
                        if (skipBlurFieldRef.current === key) {
                          skipBlurFieldRef.current = null
                          return
                        }
                        commitHotkey(field)
                      }}
                      onKeyDown={(e) => {
                        const key = `hotkey:${field}`
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          commitHotkey(field)
                          skipBlurFieldRef.current = key
                          e.currentTarget.blur()
                        } else if (e.key === 'Escape') {
                          e.preventDefault()
                          e.stopPropagation()
                          e.nativeEvent.stopPropagation()
                          skipBlurFieldRef.current = key
                          setHotkeysDraft((cur) => ({ ...cur, [field]: settings.hotkeys[field] }))
                          e.currentTarget.blur()
                        }
                      }}
                    />
                  </div>
                ))}

                {hotkeyErrors.length > 0 && (
                  <div className="ee2-conflict-box">
                    {hotkeyErrors.map((err, i) => (
                      <div key={i} style={{ fontSize: '0.82em', color: '#ffb8b8' }}>
                        ⚠ {err}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* ---------------- Data & Backup ---------------- */}
          {tab === 'data' && (
            <>
              <section className="settings-section">
                <div className="settings-section-title">Maxroll Ingestion &amp; Privacy</div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Direct Maxroll Importer (Opt-In)</span>
                    <span className="setting-hint">
                      Off by default. By default PoE2Grimoire passively reads build data from Maxroll pages you open in the
                      built-in browser. Enable only if you want direct URL/API fetching.
                    </span>
                  </div>
                  <Toggle
                    checked={settings.importer}
                    onChange={(v) => patch({ importer: v })}
                    label="Direct Maxroll Importer"
                  />
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Block Ads &amp; Trackers in Built-In Maxroll Pane</span>
                  </div>
                  <Toggle
                    checked={settings.blockAds}
                    onChange={(v) => patch({ blockAds: v })}
                    label="Block Ads"
                  />
                </div>
              </section>

              <section className="settings-section">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div className="settings-section-title">PoE 2 Game Data Cache</div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={refreshingData}
                    onClick={() => void handleRefreshData()}
                  >
                    {refreshingData ? 'Refreshing…' : 'Refresh Game Data'}
                  </button>
                </div>

                <div className="ee2-hotkey-chips">
                  {(Object.keys(GAMEDATA_LABELS) as Poe2GameDataKind[]).map((k) => {
                    const ready = Boolean(gameData.kinds[k])
                    return (
                      <span key={k} className={`pill ${ready ? 'pill-good' : ''}`}>
                        {ready ? '✓' : '○'} {GAMEDATA_LABELS[k]}
                      </span>
                    )
                  })}
                </div>
              </section>

              <section className="settings-section">
                <div className="settings-section-title">Backup &amp; System</div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void poe2.invoke('library:export')}
                  >
                    Export Backup (.json)
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void poe2.invoke('library:import')}
                  >
                    Import Backup (.json)
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void poe2.invoke('app:checkUpdates')}
                  >
                    Check for Updates
                  </button>
                </div>

                <div className="setting-row">
                  <div className="setting-row-copy">
                    <span className="setting-label">Start with Windows</span>
                    <span className="setting-hint">Launch minimized to the system tray on login</span>
                  </div>
                  <Toggle
                    checked={settings.startWithWindows}
                    onChange={(v) => patch({ startWithWindows: v })}
                    label="Start with Windows"
                  />
                </div>

                <div style={{ fontSize: '0.78em', color: 'var(--ink-muted)', display: 'flex', justifyContent: 'space-between' }}>
                  <span>PoE2Grimoire v{appVersion}</span>
                  <span>Zero game injection · 100% ToS-safe</span>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
