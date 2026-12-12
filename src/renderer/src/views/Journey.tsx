import { useEffect, useState } from 'react'
import { campaignRewards, formatElapsed, rewardsForZone, type JourneySnapshot } from '@shared/journey'
import type { AppState } from '@shared/types'
import { poe2 } from '@r/lib/bridge'
import { rewardKey } from '@r/lib/rewards'
import '../styles/journey.css'

function Clock({ since }: { since?: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!since) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [since])
  return <>{since ? formatElapsed(now - since) : '—'}</>
}

const statusText = {
  loading: 'Looking for Client.txt',
  off: 'Session tracking off',
  missing: 'Client.txt not found',
  error: 'Can’t read Client.txt',
  watching: 'Watching Client.txt'
}

function StreamLevel({ level }: { level: number }) {
  const [draft, setDraft] = useState(String(level))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const next = Number(draft)
  const valid = Number.isInteger(next) && next >= 1 && next <= 100 && next !== level
  return (
    <form
      className="jr-actions"
      onSubmit={async (event) => {
        event.preventDefault()
        if (saving || !valid) return
        setSaving(true)
        setError(false)
        try {
          await poe2.invoke('character:patch', { level: next })
        } catch {
          setError(true)
        } finally {
          setSaving(false)
        }
      }}
    >
      <label>
        Character level{' '}
        <input
          className="field-input"
          style={{ width: '5em' }}
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          value={draft}
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <button type="submit" className="btn btn-sm btn-primary" disabled={saving || !valid}>
        {saving ? 'Saving…' : 'Update level'}
      </button>
      {error && <p role="alert">Couldn’t save your level. Try again.</p>}
    </form>
  )
}

function Session({ state }: { state: AppState }) {
  const [error, setError] = useState(false)
  const { enabled, path } = state.settings.journey
  const run = state.journey
  const status = enabled ? (run?.status ?? 'loading') : 'off'
  const live = status === 'watching' && run
  const pinned = state.pins.some((pin) => pin.kind === 'journey')
  async function togglePin() {
    if (pinned) {
      await poe2.invoke(
        'pins:set',
        state.pins.filter((pin) => pin.kind !== 'journey')
      )
    } else {
      await poe2.invoke('pins:add', { id: 'live-journey', kind: 'journey' })
      if (!state.hudOn) await poe2.invoke('hud:toggle')
      if (!state.settings.hud.enabled)
        await poe2.invoke('settings:patch', { hud: { ...state.settings.hud, enabled: true } })
    }
  }
  const update = (enabled: boolean, file = path) => {
    setError(false)
    void poe2.invoke('settings:patch', { journey: { enabled, path: file } }).catch(() => setError(true))
  }
  async function choose() {
    try {
      const file = await poe2.invoke('journey:pick')
      if (file) update(true, file)
    } catch {
      setError(true)
    }
  }
  if (state.settings.geForceNow) {
    return (
      <section className="jr-panel jr-session">
        <div className="jr-line">
          <span className="jr-tag" role="status">
            GeForce NOW · Local tracking paused
          </span>
          {pinned && (
            <button className="btn btn-sm" onClick={() => void togglePin()}>
              Unpin from HUD
            </button>
          )}
        </div>
        <h2>Campaign progress</h2>
        <p className="jr-note">
          Update your saved character level for build guidance and check off each reward as you earn it.
        </p>
        <StreamLevel key={state.character.level} level={state.character.level} />
        <p className="jr-note">
          The stream doesn’t share its game log, so zone times and deaths are unavailable. To track a local
          game, turn off GeForce NOW in Settings → Hover.
        </p>
      </section>
    )
  }
  return (
    <section className="jr-panel jr-session">
      <div className="jr-line">
        <span className={'jr-tag ' + status} role="status">
          {statusText[status]}
        </span>
        <button className={'btn btn-sm ' + (enabled ? '' : 'btn-primary')} onClick={() => update(!enabled)}>
          {enabled ? 'Stop tracking' : 'Enable tracking'}
        </button>
      </div>
      <h2>{live && run.zone ? run.zone : live ? 'Waiting for a zone' : 'Session tracker'}</h2>
      {live ? (
        <>
          <div className="jr-line jr-note">
            <span>
              {run.enteredAt ? (
                <>
                  In zone · <Clock since={run.enteredAt} />
                </>
              ) : run.zone ? (
                'Last recorded zone'
              ) : (
                'Enter a zone to begin'
              )}
            </span>
            {run.areaLevel != null && <span>Area level {run.areaLevel}</span>}
          </div>
          <dl className="jr-stats">
            <div>
              <dt>Run time</dt>
              <dd>
                <Clock since={run.startedAt} />
              </dd>
            </div>
            <div>
              <dt>Level</dt>
              <dd>{run.level ?? '—'}</dd>
            </div>
            <div>
              <dt>Visits</dt>
              <dd>{run.visits}</dd>
            </div>
            <div>
              <dt>Deaths</dt>
              <dd>{run.deaths}</dd>
            </div>
          </dl>
          <div className="jr-actions">
            <button
              className="btn btn-sm"
              title="Clear run stats and start the timer. Keep reward checks."
              onClick={() => void poe2.invoke('journey:reset')}
            >
              {run.startedAt ? 'New run' : 'Start timer'}
            </button>
            {run.level && run.level !== state.character.level && (
              <button
                className="btn btn-sm"
                title="Apply this level to your saved character and guide steps"
                onClick={() => void poe2.invoke('character:patch', { level: run.level })}
              >
                Use level {run.level} for build
              </button>
            )}
          </div>
          <p className="jr-note">
            Wall time includes breaks. Level and death notices can include party members.
          </p>
        </>
      ) : (
        <p className="jr-note">
          {status === 'missing' || status === 'error'
            ? 'Choose Client.txt in the game’s logs folder. Grimoire will keep trying.'
            : 'Follow zone changes, level announcements and deaths from the English game log. Only new events count toward a run.'}
        </p>
      )}
      <div className="jr-actions">
        {(live || pinned) && (
          <button className="btn btn-sm" aria-pressed={pinned} onClick={() => void togglePin()}>
            {pinned ? 'Unpin from HUD' : 'Pin to HUD'}
          </button>
        )}
        <button className="btn btn-sm" onClick={choose} title={path || 'Path of Exile 2 / logs / Client.txt'}>
          {enabled ? 'Choose Client.txt' : 'Choose log & enable'}
        </button>
        {path ? (
          <button className="btn btn-sm btn-ghost" onClick={() => update(enabled, '')}>
            Use auto-detect
          </button>
        ) : (
          <span className="jr-note">Auto-detect</span>
        )}
      </div>
      {error && <p role="alert">Couldn’t change log settings. Try again.</p>}
      <p className="jr-note">Read-only on this PC. Chat and character names are discarded.</p>
    </section>
  )
}

function Visits({ run }: { run: JourneySnapshot }) {
  return (
    <details className="jr-panel jr-visits" open>
      <summary>
        Recent visits <span className="jr-note">Time · Deaths</span>
      </summary>
      {run.enteredAt && (
        <div className="jr-visit active">
          <span>{run.zone}</span>
          <Clock since={run.enteredAt} />
          <span>{run.zoneDeaths}</span>
        </div>
      )}
      {run.recent.map((visit, i) => (
        <div className="jr-visit" key={i}>
          <span>{visit.zone}</span>
          <span>{formatElapsed(visit.durationMs)}</span>
          <span>{visit.deaths}</span>
        </div>
      ))}
    </details>
  )
}

function loadChecks(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? campaignRewards.filter((r) => value.includes(r.id)).map((r) => r.id) : []
  } catch {
    return []
  }
}

function Rewards({ storageKey, scope, zone }: { storageKey: string; scope: string; zone?: string }) {
  const [checked, setChecked] = useState(() => loadChecks(storageKey))
  const [act, setAct] = useState(0)
  const [hide, setHide] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const local = rewardsForZone(zone)
  const visible = campaignRewards.filter((r) => (!act || r.act === act) && (!hide || !checked.includes(r.id)))
  const here = local.filter((r) => visible.includes(r))
  const rows = [...here, ...visible.filter((r) => !local.includes(r))]
  function toggle(id: string) {
    const next = checked.includes(id) ? checked.filter((x) => x !== id) : [...checked, id]
    setChecked(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }
  return (
    <section className="jr-panel jr-rewards">
      <div className="jr-line">
        <h3>Campaign rewards</h3>
        <strong>
          {checked.length} / {campaignRewards.length}
        </strong>
      </div>
      <progress value={checked.length} max={campaignRewards.length} aria-label="Campaign rewards collected" />
      <div className="jr-note">Manual checklist · {scope}</div>
      {unsaved && <p role="alert">Checks will only last until you leave this page.</p>}
      <div className="jr-line jr-filters">
        <div className="jr-actions">
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              aria-pressed={n === act}
              aria-label={n ? 'Act ' + n : 'All acts'}
              onClick={() => setAct(n)}
              className={'btn btn-sm ' + (n === act ? 'btn-primary' : '')}
            >
              {n || 'All'}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            className="poe-check"
            checked={hide}
            onChange={(e) => setHide(e.target.checked)}
          />
          Hide claimed
        </label>
      </div>
      {local.length > 0 && !here.length && (
        <button
          className="btn btn-sm"
          onClick={() => {
            setAct(0)
            setHide(false)
          }}
        >
          Show rewards for {zone}
        </button>
      )}
      {!rows.length && <p className="jr-note">All rewards in this view are checked.</p>}
      <div className="jr-grid">
        {rows.map((r) => (
          <label key={r.id} className={'jr-reward' + (here.includes(r) ? ' here' : '')}>
            <input
              className="poe-check"
              type="checkbox"
              checked={checked.includes(r.id)}
              onChange={() => toggle(r.id)}
            />
            <div>
              <div className="jr-line">
                <strong>
                  {here.includes(r) ? 'Here · ' : ''}
                  {r.zone}
                </strong>
                <small>Act {r.act}</small>
              </div>
              <div className="jr-prize">{r.reward}</div>
              <div className="jr-note">{r.tip}</div>
            </div>
          </label>
        ))}
      </div>
      <p className="jr-note">Selected 1.0 rewards from PoE2DB and PoE2 Forge. Confirm choices in game.</p>
    </section>
  )
}

export function Journey({ state }: { state: AppState }) {
  const entry = state.library.find((e) => e.key === state.following?.key)
  const key = rewardKey(entry?.key)
  const run = state.settings.journey.enabled && !state.settings.geForceNow ? state.journey : undefined
  return (
    <div className="journey">
      <div className="jr-layout">
        <Session state={state} />
        <Rewards
          key={key}
          storageKey={key}
          scope={entry?.customName || entry?.title || 'Local progress'}
          zone={run?.status === 'watching' && run.enteredAt ? run.zone : undefined}
        />
        {run && run.visits > 0 && <Visits run={run} />}
      </div>
    </div>
  )
}
