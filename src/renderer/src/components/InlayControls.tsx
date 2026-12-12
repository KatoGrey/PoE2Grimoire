import { useEffect, useState } from 'react'
import type { AppState } from '@shared/types'
import { poe2 } from '@r/lib/bridge'

export function InlayControls({ state, openSettings }: { state: AppState; openSettings?: () => void }) {
  const { settings, ee2 } = state
  const league = settings.inlay.league || ee2.config?.leagueId || state.character?.league || state.inlayStatus?.league || 'Standard'
  const scan = state.inlayStatus?.lastRead
  const [recent, setRecent] = useState(false)
  useEffect(()=>{
    if(!scan || Date.now()-scan.at>4200) {setRecent(false);return}
    setRecent(true)
    const timer = setTimeout(()=>setRecent(false),4200)
    return ()=>clearTimeout(timer)
  },[scan?.at])
  const reader = state.inlayStatus?.reader ?? 'Off'
  const status = !settings.inlay.hover ? '' : reader.includes('Reading') ? 'Scanning…'
    : reader.includes('unavailable') || reader.includes('timed out') ? 'OCR unavailable' :
      !settings.inlay.prices && !settings.inlay.guide ? 'Hints & prices off' : recent && scan ? scan.message : ''
  const hoverOn = settings.inlay.hover
  const autoOn = hoverOn && Boolean(settings.inlay.autoHover)
  const hoverModeLabel = !hoverOn ? 'Off' : autoOn ? 'Auto' : 'Shift+F8'
  const hoverTooltip = autoOn
    ? 'Automatic reading is enabled. Click to switch to manual Shift+F8.'
    : hoverOn ? 'Shift+F8 reads a visible tooltip once. Click to turn off.' : 'Enable manual inspection with Shift+F8.'
  return (
    <div className="inlay-strip">
      <button
        type="button"
        className={autoOn ? 'hover-auto' : undefined}
        aria-pressed={hoverOn}
        title={hoverTooltip}
        onClick={() => void poe2.invoke('inlay:toggle', 'hover')}
      >
        <svg viewBox="0 0 24 16" width="18" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M1 8Q12 -6 23 8Q12 22 1 8Z" />
          <circle cx="12" cy="8" r="3" />
        </svg>{' '}
        Smart Hover <b>{hoverModeLabel}</b>
      </button>
      <button
        type="button"
        aria-pressed={settings.inlay.prices}
        title="Show poe.ninja league estimates for currency and listed uniques"
        onClick={() => void poe2.invoke('inlay:toggle', 'prices')}
      >
        <svg viewBox="0 0 18 18" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4">
          <circle cx="9" cy="9" r="7.3" />
          <path d="M9 4L12.5 9L9 14L5.5 9Z" />
        </svg>{' '}
        Prices <b>{settings.inlay.prices ? 'On' : 'Off'}</b>
      </button>

      {status && <span className="ex-read-status" role="status" title={status}>{status}</span>}
      {openSettings && !status ? (
        <button
          type="button"
          className="market-select"
          onClick={openSettings}
          title={state.inlayStatus?.market || 'Hover settings'}
        >
          {settings.inlay.prices ? league : 'Configure'} ▾
        </button>
      ) : (
        !status && settings.inlay.prices && (
          <span className="comp-market" title={league}>
            {league}
          </span>
        )
      )}
    </div>
  )
}
