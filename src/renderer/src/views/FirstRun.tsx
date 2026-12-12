import { useState } from 'react'
import { poe2 } from '@r/lib/bridge'
import { openMarket } from '@r/lib/market-intent'
import { PlannerButton } from '@r/components/Planner'
import { Sigil } from '@r/components/Sigil'
import type { AddResult } from '@shared/ipc'
import type { AppState, Tab } from '@shared/types'
import '../styles/first-run.css'

// A pending browser capture can still time out. Keep setup available until a build arrives.
export const importComplete = (result: AddResult) => result.ok && !result.pending

type Host = 'local' | 'desktop' | 'browser'
interface Props {
  state: AppState
  go: (tab: Tab) => void
  finish: () => void
  configure: () => void
}
export function FirstRun({ state, go, finish, configure }: Props) {
  const { settings, ee2, game, character, displays, library } = state
  const { hotkeys, companion, inlay } = settings
  const [error, setError] = useState('')
  const [working, pending] = useState(false)
  const [url, setUrl] = useState('')
  const [adding, setAdding] = useState(false)
  const [buildError, setBuildError] = useState('')
  const add = async () => {
    if (adding || !url.trim()) return
    setAdding(true)
    setBuildError('')
    try {
      const res = await poe2.invoke('library:addUrl', url.trim())
      if (!res.ok) setBuildError(res.error || 'Could not load this guide. Open it in Maxroll and try again.')
      else if (importComplete(res)) finish()
    } catch {
      setBuildError('Unable to open this link. Try the Maxroll browser.')
    } finally {
      setAdding(false)
    }
  }
  const active: Host = !settings.geForceNow ? 'local' : settings.geForceNowBrowser ? 'browser' : 'desktop'
  const stream = active !== 'local'
  const linked = game.cloud === 'bound'
  const candidate = game.cloud === 'candidate'
  const status = stream
    ? candidate
      ? 'Confirm your PoE 2 stream'
      : linked
        ? 'Stream linked'
        : game.cloud === 'detected'
          ? 'PoE 2 stream detected'
          : 'Waiting for GeForce NOW'
    : game.running
      ? 'Path of Exile 2 detected'
      : 'Waiting for Path of Exile 2'
  const display =
    displays.find((d) => d.id === settings.display) ??
    displays.find((d) => d.hasGame) ??
    displays.find((d) => d.primary) ??
    displays[0]
  const league = inlay.league || ee2.config?.leagueId || character.league || 'Standard'
  const task = async (work: () => Promise<unknown>) => {
    if (working) return
    setError('')
    pending(true)
    try {
      await work()
    } catch {
      setError('Could not update the overlay. Try reconnecting the game window.')
    } finally {
      pending(false)
    }
  }
  const change = (which: Host) =>
    task(() =>
      poe2.invoke('settings:patch', { geForceNow: which !== 'local', geForceNowBrowser: which === 'browser' })
    )
  const link = () =>
    task(async () => {
      const ok = await poe2.invoke('cloud:bind', !linked)
      if (!ok && !linked) setError('Focus the stream first, then return here to link it.')
    })
  const inspect = hotkeys.openSearch || 'Ctrl+K'
  const shortcuts = [
    [hotkeys.toggleCodex, 'Open or resume the panel'],
    [hotkeys.workspace, 'Fullscreen companion'],
    [inspect, 'Search guides and commands'],
    ...(companion.enabled
      ? [
          [companion.skillsKey, 'Show linked supports'],
          [companion.passivesKey, 'Find the next passive']
        ]
      : []),
    ...(inlay.hover ? [['Shift+F8', 'Inspect the visible tooltip']] : []),
    ...(!stream && settings.ee2.watchClipboard ? [['Ctrl+C', 'Check a copied item']] : [])
  ].filter(([keys]) => keys)
  return (
    <div className="gr-scroll gr-start">
      <div className="gr-limit">
        <section className="gr-panorama">
          <div className="gr-kicker">
            <i /> Path of Exile 2 <em /> {library.length ? 'Connection check' : 'Getting started'}
          </div>
          <h1>{library.length ? 'Your companion setup' : 'Choose your build'}</h1>
          <p>
            Follow a Maxroll guide or bring in a PoE 2 build. Switch leveling steps, see linked supports and
            track your path through the passive tree.
          </p>
          <div className="gr-hero-actions">
            <button className="start-main" onClick={() => go('browse')}>
              <Sigil name="browse" />
              Browse Maxroll
            </button>
            <PlannerButton level={character.level} label="Import a build" />
            {library.length > 0 && <button onClick={() => go('library')}>Library · {library.length}</button>}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void add()
            }}
          >
            <input
              type="text"
              spellCheck={false}
              value={url}
              placeholder="Maxroll link or ID"
              aria-label="Maxroll guide link or planner ID"
              onChange={(e) => setUrl(e.target.value)}
            />
            <button disabled={adding || !url.trim()}>{adding ? 'Opening…' : 'Open link'}</button>
          </form>
          {buildError && <p role="alert">{buildError}</p>}
        </section>
        <div className="start-layout">
          <div>
            <section className="gr-window">
              <header>
                <Sigil name="home" />
                <h2>Where you play</h2>
              </header>
              <div className="start-panel">
                <div className="start-host" role="group" aria-label="Game window type">
                  {(['local', 'desktop', 'browser'] as const).map((which, i) => (
                    <button
                      disabled={working}
                      key={which}
                      onClick={() => void change(which)}
                      aria-pressed={active === which}
                    >
                      {['Local PC', 'GFN app', 'GFN browser'][i]}
                    </button>
                  ))}
                </div>
                <b data-ready={stream ? linked || game.cloud === 'detected' : game.running}>{status}</b>
                <p>
                  {stream
                    ? candidate
                      ? 'Link only if the window you just focused is your Path of Exile 2 session.'
                      : 'Set your level manually. Use Shift+F8 on the streaming PC to read the visible tooltip. Local log tracking and clipboard checks pause during cloud play.'
                    : 'Run PoE 2 in windowed or borderless mode. You can browse and plan before starting the game.'}
                </p>
                {stream && active === 'browser' && (
                  <p>
                    Open play.geforcenow.com in its own browser window. Switching tabs may require linking
                    again.
                  </p>
                )}
                {stream && (candidate || linked) && (
                  <button className="start-btn" disabled={working} onClick={() => void link()}>
                    {linked ? 'Unlink session' : 'Link this session'}
                  </button>
                )}
                <button className="start-inline" type="button" onClick={configure}>Test text recognition &amp; placement ›</button>
                {display && (
                  <div className="start-display">
                    <div>
                      {display.width} × {display.height} · {Math.round(settings.uiScale * 100)}% UI
                      <small>{display.label}</small>
                    </div>
                    <button
                      className="start-btn"
                      disabled={working}
                      onClick={() => void task(() => poe2.invoke('layout:apply', 'auto'))}
                    >
                      Auto fit
                    </button>
                  </div>
                )}
                {error && <p role="alert">{error}</p>}
              </div>
            </section>
            <section className="gr-window">
              <header>
                <Sigil name="market" />
                <h2>Item checks</h2>
              </header>
              <div className="start-panel">
                <div className="start-display">
                  <div>
                    <b>{league}</b>
                    <small>{inlay.prices ? 'Price estimates on' : 'Price estimates off'}</small>
                  </div>
                  <button className="start-btn" onClick={() => go('market')}>
                    Set league
                  </button>
                </div>
                <p>
                  {stream
                    ? inlay.hover
                      ? 'Hover an item in the stream and press Shift+F8. Check any recognized rolls against the tooltip.'
                      : 'Enable Smart Hover in Settings to inspect streamed items with Shift+F8.'
                    : ee2.detected
                      ? 'Exiled Exchange 2 detected. Use its price shortcut to check an item alongside Grimoire.'
                      : 'Exiled Exchange 2 is optional. Hover an item in the game and press Ctrl+C to see the build comparison.'}
                </p>
                {!stream && !settings.ee2.watchClipboard && (
                  <p role="alert">Clipboard item checks are off. Enable them in Settings.</p>
                )}
                {!stream && ee2.lastClipboardAt && (
                  <small>Last item copy · {new Date(ee2.lastClipboardAt).toLocaleTimeString()}</small>
                )}
                <button
                  className="start-inline"
                  onClick={() =>
                    openMarket({
                      mode: 'exchange',
                      seed: { from: 'Divine Orb', to: 'Exalted Orb', quantity: 1 }
                    })
                  }
                >
                  Try a Divine Orb price check ›
                </button>
              </div>
            </section>
          </div>
          <section className="gr-window">
            <header>
              <Sigil name="socket" />
              <h2>In-game controls</h2>
            </header>
            <div className="start-panel">
              {shortcuts.map(([key, label]) => (
                <div key={label} className="start-binding">
                  <kbd>{key}</kbd>
                  <span>{label}</span>
                </div>
              ))}
              <p>
                Use the pause button or tray menu to hide every overlay. Resume with{' '}
                {hotkeys.toggleCodex || 'the tray'}.
              </p>
              {state.hotkeyErrors.length > 0 && <p role="alert">{state.hotkeyErrors[0]}</p>}
              <button className="start-inline" onClick={configure}>
                Configure shortcuts and hover ›
              </button>
            </div>
          </section>
        </div>
        <footer>
          <span>Reopen with {inspect} · Search “setup”</span>
          <button className="start-btn" onClick={finish}>
            {library.length ? 'Return home' : 'Continue without a build'}
          </button>
        </footer>
      </div>
    </div>
  )
}
