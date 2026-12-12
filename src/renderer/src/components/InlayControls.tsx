import type { AppState } from '@shared/types'
import { poe2 } from '@r/lib/bridge'

export function InlayControls({ state, openSettings }: { state: AppState; openSettings?: () => void }) {
  const { settings, ee2 } = state
  const league = state.inlayStatus?.league || settings.inlay.league || ee2.config?.leagueId || 'Standard'
  return (
    <div className="inlay-strip">
      <button
        type="button"
        aria-pressed={settings.inlay.hover}
        title="Shift+F8 reads the game once. Hover visible names for hints. Configure Smart hover in Settings."
        onClick={() => void poe2.invoke('inlay:toggle', 'hover')}
      >
        <svg viewBox="0 0 24 16" width="18" height="15" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M1 8Q12 -6 23 8Q12 22 1 8Z" />
          <circle cx="12" cy="8" r="3" />
        </svg>{' '}
        {settings.inlay.smartHover ? 'Hover' : 'Inspect'}{' '}
        <b>
          {settings.inlay.hover
            ? state.inlayStatus?.reader.startsWith('Hover ·')
              ? state.inlayStatus.reader.slice(8)
              : 'Shift+F8'
            : 'Off'}
        </b>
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

      {openSettings ? (
        <button
          type="button"
          className="market-select"
          onClick={openSettings}
          title={state.inlayStatus?.market || 'Hover settings'}
        >
          {settings.inlay.prices ? league : 'Configure'} ▾
        </button>
      ) : (
        settings.inlay.prices && (
          <span className="comp-market" title={league}>
            {league}
          </span>
        )
      )}
    </div>
  )
}
