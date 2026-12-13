import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppState, Tab, BuildSubTab, Pin } from '@shared/types'
import { buildPin, samePin } from '@shared/hud-pins'
import { gearChecked, hasGearTarget } from '@shared/gear-progress'
import { routePin } from '@shared/route-card'
import { RouteCard } from '@r/components/RouteCard'
import { toggleHudPin } from '@r/lib/toggle-pin'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import { useRates } from '@r/lib/quotes'
import { useListingTime } from '@r/components/ListingAppraisal'
import { PlannerButton } from '@r/components/Planner'
import { MyExile } from '@r/components/MyExile'
import { Progression } from '@r/components/Progression'
import { StageTimeline, type TimelineHandle } from '@r/components/StageTimeline'
import { stageTimeline } from '@shared/stage-timeline'
import { buildExaltedRatesMap } from '@shared/session-loot'
import { boardValue, inspectionQuote } from '@r/lib/inspection'
import { checkDetails, currentMarketData } from '@shared/trade'
import { observed } from '@shared/economy'
import { formatElapsed } from '@shared/journey'
import { useZoneTip } from '@r/lib/rewards'
import { Art, GemDetail, useInspect } from '@r/components/Art'
import { Sigil } from '@r/components/Sigil'
import { poe2, isGemChecked, toggleStepGemCheckedSynced, countSupportOccurrencesInStep } from '@r/lib/bridge'

export function useCurrentSheet(state: AppState) {
  const key = state.companion.guideKey ?? state.following?.key ?? state.activeKey
  const entry = state.library.find((e) => e.key === key)
  const variant = state.following?.key === key ? state.following?.variant : entry?.variant
  const id = JSON.stringify([key, variant, entry?.capturedAt, state.gameData.updatedAt, state.character.level])
  const [current, setCurrent] = useState<{ id: string; doc: Poe2BuildSheet | null }>()
  useEffect(() => {
    let live = true
    setCurrent(undefined)
    if (key)
      void poe2
        .invoke('build:get', key, variant)
        .then((s) => {
          if (live) setCurrent({ id, doc: s })
        })
        .catch(() => {
          if (live) setCurrent(undefined)
        })
    return () => {
      live = false
    }
  }, [key, variant, entry?.capturedAt, state.gameData.updatedAt, state.character.level])
  return {
    key,
    entry,
    variant: variant ?? 0,
    doc: current?.id === id && current.doc?.key === key ? current.doc : null
  }
}
export function priceLeague(state: AppState) {
  return (
    state.settings.inlay.league ||
    state.inlayStatus?.league ||
    state.ee2.config?.leagueId ||
    state.character.league ||
    'Standard'
  )
}

export function showStreamPrices({ settings, game }: AppState) {
  // A local game can still be the current target while stream detection is enabled.
  return !!settings.geForceNow && (!!game.cloud || !game.running)
}

export function StreamPriceHelp({ state }: { state: AppState }) {
  const { cloud } = state.game
  const { hover, prices, altInspect } = state.settings.inlay
  if (cloud === 'candidate') return <p>If your GeForce NOW session is PoE 2, link it in Settings → Hover.</p>
  if (!cloud)
    return <p>Focus PoE 2 in the GeForce NOW Windows app. If prompted, link the session in Settings → Hover.</p>
  if (!hover || !prices) {
    const missing = [!hover && 'Inspect tooltip', !prices && 'Built-in prices'].filter(Boolean)
    return <p>Turn on {missing.join(' and ')} in Settings → Hover for GeForce NOW price checks.</p>
  }
  return (
    <>
      <p>
        Hover an item in GeForce NOW. With its English tooltip visible, press <kbd>Shift+F8</kbd>
        {altInspect && (
          <>
            {' '}
            or tap <kbd>Left Alt</kbd>
          </>
        )}
        .
      </p>
      <small>
        Get estimates for supported currency and uniques. Check rare gear and specific rolls on the trade site.
      </small>
    </>
  )
}

export function Home({ state, go }: { state: AppState; go: (tab: Tab) => void }) {
  const { companion: c, character } = state
  const j = state.settings.geForceNow ? undefined : state.journey
  const stream = showStreamPrices(state)
  const { key, entry, variant, doc } = useCurrentSheet(state)
  const [focusRequest,focusProgression]=useState<{kind:'stage'|'level'}>()
  const timeline = useRef<TimelineHandle>(null)
  const plan = useMemo(
    () => doc && entry && doc.variantIndex === variant
      ? stageTimeline(doc.skillSteps, character.level, entry, variant)
      : undefined,
    [doc, character.level, entry, variant]
  )
  const step = c.skillStep
  const groups = (step?.groups ?? []).map((g, i) => ({ g, i })).filter(({ g }) => g.enabled !== false)
  const league = priceLeague(state)
  const prices = state.settings.inlay.prices
  const { data, error } = useRates(league, prices)
  const recent = state.recentChecks.slice(0, 3)
  const quoteTime = useListingTime(prices ? [data?.fetched, ...recent.map((item) => item.price?.fetched)] : [])
  const rates = prices && data?.league === league ? data : undefined
  const available = rates?.status === 'fresh' || rates?.status === 'cached'
  const expired = rates?.status === 'stale' || (available && !currentMarketData(rates, league, quoteTime))
  const { inspect, clear, tooltip } = useInspect()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!j?.startedAt) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [j?.startedAt])
  const open = (sub: BuildSubTab) =>
    key ? void poe2.invoke('openBuildSection',key,sub,variant) : go('library')
  const pin = (kind: 'journey' | 'skills' | 'gear' | 'route') => {
    const card: Pin | undefined =
      kind === 'route' ? routePin : kind === 'journey' ? { id: 'live-journey', kind } : entry && buildPin(kind, entry.key, variant)
    if (!card) return null
    const active = state.pins.some((p) => samePin(p, card))
    return (
      <button
        className={'gr-pin' + (active ? ' pinned' : '')}
        title={active ? 'Remove HUD pin' : 'Pin to HUD'}
        aria-pressed={active}
        onClick={() => void toggleHudPin(state, card)}
      >
        <Sigil name="pin" />
        {active ? 'Pinned' : 'Pin'}
      </button>
    )
  }
  const gemRef = (i: number, gemId: string) => ({
    variantIndex: variant,
    stepIndex: step?.index,
    groupIndex: i,
    groupId: step?.groups[i].id,
    gemId
  })
  const sockets = groups.flatMap(({ g, i }) =>
    g.supports.map((s) => isGemChecked(c.checkedGems, gemRef(i, s.id)))
  )
  const done = sockets.filter(Boolean).length
  const targets =
    doc?.gear.filter((g) => hasGearTarget(g) && !gearChecked(entry, variant, g)) ?? []
  const hasRoute = c.passivePosition || c.passiveNextSteps?.length
  const priorities = [
    'Divine Orb',
    'Chaos Orb',
    'Orb of Annulment',
    'Vaal Orb',
    'Orb of Alchemy',
    'Exalted Orb'
  ]
  const playPin = { kind:'play', id:'live-play' } as const
  const playing = state.pins.some(p => samePin(p, playPin))
  const conversions = buildExaltedRatesMap(rates,league,quoteTime)
  const topRates = available && !expired
    ? rates.rows
        .filter((r) => priorities.includes(r.name) && observed(r) && boardValue(r,rates.unit,conversions))
        .sort((a, b) => priorities.indexOf(a.name) - priorities.indexOf(b.name))
        .slice(0, 4)
    : []
  const reward = useZoneTip(j?.status === 'watching' && j.enteredAt ? j.zone : undefined, state.following?.key)
  return (
    <div className="gr-scroll gr-home">
      <div className="gr-limit">
        <section className="gr-panorama">
          <div className="gr-kicker">
            <i /> {entry?.className || character.className || 'Exile'}{' '}
            {entry?.ascendancy && ' / ' + entry.ascendancy} <em /> Level {character.level}
          </div>
          <h1 title={entry?.customName || c.buildTitle || entry?.title}>{entry?.customName || c.buildTitle || entry?.title || 'Your journey through Wraeclast'}</h1>
          <div className="gr-sub">{[c.variantName, step?.name, league].filter(Boolean).join('    ·    ')}</div>
          <div className="gr-hero-actions">
            {key || playing ? (
              <button className="gr-primary" aria-pressed={playing} onClick={() => void toggleHudPin(state,playPin)}
                title="Keep the next action and passive visible while playing">
                <Sigil name="pin"/>{playing ? 'Unpin play HUD' : 'Pin play HUD'}
              </button>
            ) : <button className="gr-primary" onClick={() => go('library')}><Sigil name="build"/>Add a build</button>}
            <button onClick={() => (key ? open('tree') : go('browse'))}>
              <Sigil name="tree" />
              {key ? 'Passive tree' : 'Browse Maxroll'}
            </button>
            <button onClick={() => go('trade')}><Sigil name="trade"/>Trade</button>
            {(key || state.settings.geForceNow) && (
              <PlannerButton
                buildKey={key}
                variant={variant}
                level={character.level}
                label={state.settings.geForceNow ? 'Planner · GeForce NOW' : undefined}
              />
            )}
          </div>
        </section>
        <MyExile key={JSON.stringify([character.name,character.league,key,variant])} state={state} now={now}
          rates={rates} targets={targets} reward={reward} variant={variant} next={plan?.next}
          act={to=>{
            if (to === 'stage' && timeline.current) timeline.current.previewNext()
            else if(to==='level' || to==='stage') {
              if(doc && entry) focusProgression({kind:to})
              else go('journey')
            } else if(to==='journey') go('journey')
            else open(to)
          }}/>
        {doc && entry && (
          <Progression focusRequest={focusRequest}
            state={state.settings.geForceNow ? { ...state, journey: undefined } : state}
            sheet={doc}
            entry={entry}
          />
        )}
        {plan && (
          <StageTimeline
            key={JSON.stringify([character.name, character.league, key, variant, entry?.capturedAt, plan.current])}
            ref={timeline}
            plan={plan}
            open={open}
          />
        )}
        <div className="gr-dash">
          <div className="gr-col">
            <section className="gr-window">
              <header>
                <Sigil name="socket" />
                <h2>Skills &amp; supports</h2>
                {key && pin('skills')}
              </header>
              {step && groups.length > 0 ? (
                <>
                  <div className="gr-step ex-stage">
                    <b>{step.name}</b>
                    <span>{done} / {sockets.length} links checked</span>
                    {plan && <button aria-label="Preview stage changes" onClick={() => timeline.current?.previewNext()}>Preview ›</button>}
                  </div>
                  <div className="gr-meter">
                    <span style={{ width: (100 * done) / Math.max(1, sockets.length) + '%' }} />
                  </div>
                  {groups.map(({ g, i }) => (
                    <div className="gr-chain" key={g.id + i}>
                      <button
                        className="gr-active"
                        onClick={() => open('skills')}
                        onMouseEnter={(e) => inspect(e.currentTarget, <GemDetail gem={g.active} />)}
                        onMouseLeave={clear}
                      >
                        <Art icon={g.active.icon} name={g.active.name} size={37} />
                        <span>{g.active.name}</span>
                      </button>
                      <div className="gr-links">
                        {g.supports.map((s, k) => {
                          const ref = gemRef(i, s.id)
                          const checked = isGemChecked(c.checkedGems, ref)
                          return (
                            <button
                              key={s.id + k}
                              aria-pressed={checked}
                              onClick={() =>
                                key &&
                                toggleStepGemCheckedSynced(
                                  key,
                                  c.checkedGems,
                                  step,
                                  ref,
                                  !checked,
                                  countSupportOccurrencesInStep(step, s.id) > 1
                                )
                              }
                              onMouseEnter={(e) =>
                                inspect(e.currentTarget, <GemDetail gem={s} label={'Socket ' + (k + 1)} />)
                              }
                              onMouseLeave={clear}
                            >
                              <Art icon={s.icon} name={s.name} size={23} />
                              <span>{s.name}</span>
                              <i>{checked ? '✓' : k + 1}</i>
                            </button>
                          )
                        })}
                        {!g.supports.length && <small>No linked supports</small>}
                      </div>
                    </div>
                  ))}
                  <footer>Click a support to check it off. Hover for gem details.</footer>
                </>
              ) : (
                <div className="gr-empty">
                  Follow a build with linked skills to see its support gems.
                  <button onClick={() => go('library')}>Open library ›</button>
                </div>
              )}
            </section>
          </div>
          <div className="gr-col">
            <section className="gr-window gr-session">
              <header>
                <Sigil name="journey" />
                <h2>Journey</h2>
                {!state.settings.geForceNow && state.settings.journey.enabled && pin('journey')}
              </header>
              <div className="gr-pad">
                <h3>
                  {state.settings.geForceNow
                    ? 'GeForce NOW'
                    : j?.status === 'watching'
                      ? j.zone
                        ? (j.enteredAt ? '' : 'Last recorded · ') + j.zone
                        : 'Waiting for an area'
                      : j?.status === 'missing'
                        ? 'Client.txt not found'
                        : j?.status === 'error'
                          ? 'Could not read Client.txt'
                          : 'Campaign & session'}
                </h3>
                {j?.status === 'watching' ? (
                  <>
                    <div className="gr-numbers">
                      <span>
                        {j.startedAt ? formatElapsed(now - j.startedAt) : '—'}
                        <small>Time</small>
                      </span>
                      <span>
                        {j.visits}
                        <small>{j.visits === 1 ? 'Visit' : 'Visits'}</small>
                      </span>
                      <span>
                        {j.deaths}
                        <small>{j.deaths === 1 ? 'Death' : 'Deaths'}</small>
                      </span>
                    </div>
                    {reward && (
                      <p>
                        {reward.tip} <strong>{reward.reward}</strong>
                      </p>
                    )}
                  </>
                ) : state.settings.geForceNow ? (
                  <p>Local tracking is paused. Set your level and mark campaign rewards as you play.</p>
                ) : (
                  <p>Track area times, campaign rewards and deaths from your local game log.</p>
                )}
                <button className="gr-text" onClick={() => go('journey')}>
                  {state.settings.geForceNow
                    ? 'Level & rewards'
                    : j?.status === 'watching'
                      ? 'View journey'
                      : 'Open tracker'}{' '}
                  ›
                </button>
              </div>
            </section>
            {!!hasRoute && (
              <section className="gr-window">
                <header>
                  <Sigil name="tree" />
                  <h2>Passive route</h2>
                  {pin('route')}
                </header>
                <RouteCard companion={c} variant={variant} interactive entry={entry} updatedAt={state.gameData.updatedAt}/>
              </section>
            )}
            <section className="gr-window">
              <header>
                <Sigil name="build" />
                <h2>Gear targets</h2>
                {key && pin('gear')}
              </header>
              {targets.slice(0, 4).map((g) => (
                <button className="gr-item" key={g.slot} onClick={() => open('gear')}>
                  <Art icon={g.icon} name={g.name || g.slotLabel} size={34} gear />
                  <span>
                    {g.name || g.priority.required[0]?.label || g.priority.optional[0]?.label}
                    <small>{g.slotLabel}</small>
                  </span>
                  <i>›</i>
                </button>
              ))}
              {!targets.length && (
                <div className="gr-empty">
                  {doc ? 'No unchecked targets in this step.' : 'Load a build to see gear priorities.'}
                </div>
              )}
              <footer>
                <button className="gr-text" onClick={() => open('plan')}>
                  Shopping list ›
                </button>
              </footer>
            </section>
          </div>
          <div className="gr-col">
            <section className="gr-window">
              <header>
                <Sigil name="market" />
                <h2>Currency</h2>
                <button className="gr-text" onClick={() => go('market')}>
                  Market ›
                </button>
              </header>
              <div className="gr-pad">
                <strong>{league}</strong>
                {topRates.length ? (
                  topRates.map((r) => (
                    <div className="gr-quote" key={r.id}>
                      <span>
                        {r.icon && <Art icon={r.icon} name={r.name} gear size={24} />} {r.name}
                      </span>
                      <b>
                        {boardValue(r,rates?.unit??'',conversions)}
                      </b>
                    </div>
                  ))
                ) : (
                  <p>
                    {!prices
                      ? 'Price cards are off.'
                      : expired
                        ? 'Rates expired. Open Market to check for an update.'
                        : error || rates?.status === 'unavailable'
                          ? 'Market unavailable.'
                          : rates
                            ? 'No currency rates in this league.'
                            : 'Checking currency rates…'}
                  </p>
                )}
                <button className="gr-text" onClick={() => go('market')}>
                  {topRates.length ? 'Convert currency' : expired ? 'Open Market' : 'Choose market league'} ›
                </button>
              </div>
              <footer>
                poe.ninja{' '}
                {expired
                  ? '· Stale data'
                  : rates?.fetched
                    ? '· ' + new Date(rates.fetched).toLocaleTimeString()
                    : ''}
              </footer>
            </section>
            <section className="gr-window">
              <header>
                <Sigil name="trade" />
                <h2>{stream ? 'Stream prices' : 'Item checks'}</h2>
                <button className="gr-text" onClick={() => go('trade')}>
                  Trade ›
                </button>
              </header>
              {stream ? (
                <div className="gr-pad gr-shortcuts">
                  <StreamPriceHelp state={state} />
                  <div>
                    <button className="gr-text" onClick={() => go('market')}>
                      Search market ›
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {recent.map((item) => {
                    const d = checkDetails(item)
                    const q = prices ? inspectionQuote(item.price, league, quoteTime, d.name) : null
                    const previousLeague = item.price?.league && item.price.league !== league
                    return (
                      <button
                        className="gr-item"
                        key={item.id}
                        onClick={() => void poe2.invoke('checks:open', item.id)}
                      >
                        <Art
                          name={d.name}
                          icon={item.icon ?? (item.kind === 'inlay' ? item.hint.icon : undefined)}
                          size={31}
                        />
                        <span>
                          {d.name}
                          <small>
                            {d.badge}
                            {previousLeague
                              ? ' · ' + item.price?.league
                              : prices && item.price?.status === 'quoted' && !q
                                ? ' · Earlier check'
                                : ''}
                            {q &&
                              ' · ' +
                                Number(q.totalLow.toPrecision(4)) +
                                (q.totalLow === q.totalHigh ? '' : ' – ' + Number(q.totalHigh.toPrecision(4))) +
                                ' ' +
                                q.unit}
                          </small>
                        </span>
                        <i>›</i>
                      </button>
                    )
                  })}
                  <div className="gr-pad gr-shortcuts">
                    <div>
                      Compare item <kbd>Ctrl+C</kbd>
                    </div>
                    {state.settings.ee2.enabled && (
                      <div>
                        Exiled Exchange 2{' '}
                        <kbd>
                          {state.ee2.config?.priceCheckHotkeys.find((k) => k === 'Ctrl+D') ??
                            state.ee2.config?.priceCheckHotkeys[0] ??
                            'Ctrl+D'}
                        </kbd>
                      </div>
                    )}
                    <div>
                      Inspect tooltip <kbd>{state.settings.inlay.hover ? 'Shift+F8' : 'Off'}</kbd>
                    </div>
                    <button className="gr-text" onClick={() => go('stash')}>
                      Stash value & searches ›
                    </button>
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
        {tooltip}
      </div>
    </div>
  )
}
