import {manualSkillStep} from '@shared/skill-selection'
import {gearChecked} from '@shared/gear-progress'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Art } from '@r/components/Art'
import { PlayCard } from './PlayCard'
import { boardValue } from '@r/lib/inspection'
import { RouteCard } from '@r/components/RouteCard'
import { resolveOverlayBuildMeta } from '@r/lib/bridge'
import { useRates } from '@r/lib/quotes'
import { useGoals } from '@r/lib/goals'
import { describeGoal, goalFor, threshold } from '@shared/price-goals'
import { watchQuotes } from '@shared/workspace'
import { categories } from '@shared/economy'
import { recent } from '@shared/deal-math'
import type { HudUpdatePayload } from '@shared/ipc'
import { formatElapsed, type JourneySnapshot } from '@shared/journey'
import {
  buildExaltedRatesMap,
  formatLootPace,
  lootLeague,
  summarizeSessionLoot,
  type SessionLootDrop
} from '@shared/session-loot'
import {useZoneTip} from '@r/lib/rewards'
import { distinctPins, samePin, type HudBuildSheet } from '@shared/hud-pins'
import type { LibraryEntry, Pin } from '@shared/types'
import {
  isGemChecked,
  poe2,
  rarityColor,
  selectSkillStepIndexForLevel,
  useAppState
} from '@r/lib/bridge'

export function Hud() {
  const appState = useAppState()
  const [hudUpdate, setHudUpdate] = useState<HudUpdatePayload | null>(null)
  const [room, setRoom] = useState<number>(0)
  const innerRef = useRef<HTMLDivElement | null>(null)
  const lastHeightRef = useRef<number>(0)

  // Subscribe to hud:update and hudRoom pushes from main
  useEffect(() => {
    const offUpdate = poe2.on('hud:update', (payload) => {
      setHudUpdate(payload)
    })
    const offRoom = poe2.on('hudRoom', (nextRoom) => {
      if (Number.isFinite(nextRoom) && nextRoom > 0) setRoom(nextRoom)
    })
    return () => {
      offUpdate()
      offRoom()
    }
  }, [])

  const savedPins = hudUpdate?.pins ?? appState?.pins ?? []
  const pins = distinctPins(savedPins)
  const hudOn = hudUpdate?.hudOn ?? appState?.hudOn ?? true
  const hud = hudUpdate?.hud ?? appState?.settings.hud
  const accent = hudUpdate?.accent ?? appState?.settings.accent ?? 'exalted'
  const builds = hudUpdate?.builds ?? []
  const reduceMotion = appState?.settings.reduceMotion ?? false
  const library = appState?.library ?? []
  const charLevel = appState?.character.level ?? 1

  // Sync Wraeclast accent theme, HUD opacity, and reduced-motion preference
  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-accent', accent)
    root.setAttribute('data-reduce-motion', reduceMotion ? 'true' : 'false')
    if (hud) {
      root.style.setProperty('--hud-opacity', String(hud.opacity))
    }
  }, [accent, reduceMotion, hud?.opacity])

  // Measure natural content height via ResizeObserver and report via hud:height
  useEffect(() => {
    const el = innerRef.current
    if (!el) {
      lastHeightRef.current = 0
      return
    }

    const report = (): void => {
      const rect = el.getBoundingClientRect()
      const h = Math.ceil(Math.max(rect.height, el.scrollHeight))
      if (h <= 0 || h === lastHeightRef.current) return
      lastHeightRef.current = h
      void poe2
        .invoke('hud:height', h)
        .then((nextRoom) => {
          if (typeof nextRoom === 'number' && Number.isFinite(nextRoom) && nextRoom > 0) {
            setRoom(nextRoom)
          }
        })
        .catch(() => undefined)
    }

    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => {
      ro.disconnect()
      lastHeightRef.current = 0
    }
  }, [pins.length, hudOn, hud?.enabled, hud?.locked, hud?.width, hud?.scale])

  const entryMap = useMemo(() => {
    const map = new Map<string, LibraryEntry>()
    for (const e of library) map.set(e.key, e)
    return map
  }, [library])

  if (!hudOn || !hud?.enabled || pins.length === 0) {
    return null
  }

  const unlocked = !hud.locked

  const removePin = (pin: Pin): void => {
    void poe2.invoke('pins:set', savedPins.filter((p) => !samePin(p, pin)))
  }

  const stackStyle: React.CSSProperties = {
    ...(room > 0 ? { maxHeight: `${room}px` } : {}),
    width: '100%'
  }

  return (
    <div
      className={`hud-stack ${unlocked ? 'unlocked' : ''}`}
      style={stackStyle}
      data-hud-width={hud.width}
      data-hud-scale={hud.scale}
    >
      <div ref={innerRef} className="hud-stack-inner">
        {unlocked && (
          <div className="hud-drag-bar">
            <span className="hud-drag-label">⠿ Drag HUD to reposition</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void poe2.invoke('hud:lock', true)}
            >
              Lock
            </button>
          </div>
        )}

        {pins.map((pin) => {
          const remove = () => removePin(pin)
          const unpin = unlocked ? remove : undefined
          if (pin.kind === 'play') return appState ? <PlayCard key={pin.id} state={appState} unpin={unpin}/> : null
          if (pin.kind === 'route') {
            const c=appState?.companion
            const {entry,variantIndex}=resolveOverlayBuildMeta(library,appState?.following,c?.guideKey,c?.variantName)
            return <section className="hud-card" key={pin.id}>
              <header className="hud-card-head">
                <span className="hud-card-title">{c?.variantName || c?.buildTitle || 'Passive route'}</span>
                <span className="hud-card-right">Lv {charLevel}
                  {unpin && <button className="hud-unpin-btn" aria-label="Unpin route" onClick={unpin}>×</button>}
                </span>
              </header>
              {c && <RouteCard companion={c} entry={entry} variant={variantIndex} interactive={unlocked} compact updatedAt={appState?.gameData.updatedAt} />}
            </section>
          }
          if (pin.kind === 'market') return <MarketPin key={pin.id + pin.league} pin={pin} unpin={unpin} />
          if (pin.kind === 'journey') {
            // One snapshot keeps the character's drops, league and run in sync.
            return (
              <JourneyPin
                key={pin.id}
                build={appState?.following?.key}
                journey={appState?.settings.journey.enabled && !appState.settings.geForceNow ? appState.journey : undefined}
                sessionLoot={appState?.sessionLoot}
                league={appState ? lootLeague(appState) : 'Standard'}
                unpin={unpin}
              />
            )
          }
          return (
            <HudPinCard
              key={pin.id}
              pin={pin}
              entry={pin.guideKey ? entryMap.get(pin.guideKey) : undefined}
              builds={builds}
              loading={!appState || !hudUpdate}
              charLevel={charLevel}
              unlocked={unlocked}
              onUnpin={remove}
            />
          )
        })}
      </div>
    </div>
  )
}

function MarketPin({pin,unpin}:{pin:Extract<Pin,{kind:'market'}>; unpin?:()=>void}){
  const {data,error}=useRates(pin.league,true,pin.category)
  const {goals}=useGoals(pin.league)
  const rows=watchQuotes(pin,data)
  const conversions=buildExaltedRatesMap(data,pin.league)
  return <section className="hud-card">
    <header className="hud-card-head"><span className="hud-card-title">★ {categories[pin.category]}</span>
    <span className="hud-card-right">{data?.status==='stale'?'Stale':'poe.ninja'}
    {unpin&&<button className="hud-unpin-btn" onClick={unpin}>×</button>}</span></header>
    <div className="hud-card-body">
      {rows.map(r=>{
        const goal=goalFor(goals,pin.category,r.id)
        const hit=goal&&threshold(data,r,goal,pin.league)==='hit'
        return <div key={r.id} style={{display:'flex',gap:7,alignItems:'center',marginBottom:4}}>
          {r.icon&&<Art name={r.name} icon={r.icon} gear size={24}/>}
          <span>{[r.name,r.variant,r.corrupted?'Corrupted':''].filter(Boolean).join(' · ')}
            {goal&&<div style={{color:hit?'#a3dbc4':'var(--ink-dim)'}}>{hit?'✓ Hit · ':''}{describeGoal(goal)}</div>}
          </span>
          <b style={{marginLeft:'auto',textAlign:'right',color:hit?'#a3dbc4':'var(--bronze-sheen)'}}>
            {boardValue(r,data?.unit??'',conversions) ?? '—'}
            {r.change!=null&&<small style={{display:'block',color:r.change<0?'#de9d91':'#a3dbc4'}}>{r.change>0?'+':''}{Number(r.change.toPrecision(3))}%</small>}
          </b>
        </div>
      })}
      {!rows.length&&<div>{data||error?'No estimates available':'Checking prices…'}</div>}
      <div className="hud-muted">{pin.league} · Hourly estimates</div>
    </div>
  </section>
}

export function JourneyPin({
  journey,
  sessionLoot,
  league,
  unpin,
  build
}: {
  journey?: JourneySnapshot
  sessionLoot?: SessionLootDrop[]
  league: string
  unpin?: () => void
  build?: string
}) {
  const hasLoot = Boolean(sessionLoot && sessionLoot.length > 0)
  const [now, setNow] = useState(Date.now)
  const { data: economy } = useRates(league, hasLoot, 'Currency')
  const current = recent(economy, league) ? economy : undefined
  const rates = useMemo(() => buildExaltedRatesMap(current, league), [current, league])

  useEffect(() => {
    if (!journey?.enteredAt && !hasLoot) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), journey?.enteredAt ? 1000 : 5000)
    return () => clearInterval(timer)
  }, [journey?.enteredAt, hasLoot])

  const lootPace = useMemo(() => {
    if (!sessionLoot || sessionLoot.length === 0) return null
    const startedAt = journey?.startedAt ?? sessionLoot[0].at
    const summary = summarizeSessionLoot(sessionLoot, startedAt, now, journey?.visits ?? 0, rates)
    return formatLootPace(summary)
  }, [sessionLoot, journey?.startedAt, journey?.visits, now, rates])

  const reward=useZoneTip(journey?.status==='watching'&&journey.enteredAt?journey.zone:undefined,build)
  return <section className="hud-card">
    <header className="hud-card-head"><span className="hud-card-title">{journey?.status==='watching'&&journey.zone?(journey.enteredAt?'':'Last recorded · ')+journey.zone:'Journey'}</span>
    <span className="hud-card-right">{journey?.enteredAt ? formatElapsed(now-journey.enteredAt) : journey?.status}
    {unpin && <button className="hud-unpin-btn" onClick={unpin} title="Unpin journey">×</button>}</span></header>
    <div className="hud-card-body">
      {journey?.status === 'watching' && (
        <div className="hud-muted">{journey.areaLevel ? 'Area '+journey.areaLevel+' · ':''}{journey.visits} {journey.visits===1?'visit':'visits'} · {journey.deaths} {journey.deaths===1?'death':'deaths'}</div>
      )}
      {lootPace ? <>
        <div className="hud-loot-pace num">{lootPace}</div>
        <div className="hud-muted">{league}{!current && sessionLoot?.some(d => d.unitPriceEx !== undefined) && ' · Saved prices'}</div>
      </> : journey?.status !== 'watching' && 'Log drops in Journey to see your pace.'}
      {reward && <div className="hud-note-body">{reward.tip} <b>{reward.reward}</b></div>}
    </div>
  </section>
}

interface HudPinCardProps {
  pin: Exclude<Pin, { kind: 'journey' | 'market' | 'route' | 'play' }>
  entry?: LibraryEntry
  builds: HudBuildSheet[]
  loading?: boolean
  charLevel: number
  unlocked: boolean
  onUnpin: () => void
}

export function HudPinCard({ pin, entry, builds, loading, charLevel, unlocked, onUnpin }: HudPinCardProps) {
  const sheet =
    'variant' in pin
      ? builds.find((s) => s.key === pin.guideKey && s.variantIndex === pin.variant)
      : undefined
  const guide = entry?.customName?.trim() || sheet?.title || entry?.title
  if (pin.kind !== 'text' && (!entry || ('variant' in pin && !sheet))) {
    const label =
      pin.kind === 'skills'
        ? 'Skills'
        : pin.kind === 'gear'
          ? 'Gear'
          : pin.kind === 'quests'
            ? 'Campaign rewards'
            : 'My build notes'
    return (
      <section className="hud-card">
        <header className="hud-card-head">
          <span className="hud-card-title">
            {label}
            {guide ? ' · ' + guide : ''}
          </span>
          {unlocked && (
            <button type="button" className="hud-unpin-btn" onClick={onUnpin} aria-label="Unpin card">
              ×
            </button>
          )}
        </header>
        <div className="hud-card-body hud-muted">
          {loading
            ? 'Loading build…'
            : !entry
              ? 'This build is no longer in your Library.'
              : 'This variant is unavailable. Pin a current variant from Build.'}
        </div>
      </section>
    )
  }

  const buildLabel = [guide, sheet?.variantName].filter(Boolean).join(' · ')
  const buildSource = sheet && (
    <div
      className="hud-muted"
      title={buildLabel}
      style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 5 }}
    >
      <span style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>{guide}</span>
      <span
        style={{
          color: 'var(--bronze-sheen)',
          maxWidth: '55%',
          flexShrink: 0,
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis'
        }}
      >
        {sheet.variantName}
      </span>
    </div>
  )

  if (pin.kind === 'skills') {
    const activeVariant = pin.variant
    const steps = sheet?.skillSteps ?? []
    // Switching variants resets the guide's manual step. Never borrow the new
    // variant's selection for a card saved against a different one.
    const manual = manualSkillStep(entry,pin.variant)
    const stepIdx =
      pin.stepIndex ??
      (manual !== undefined && steps[manual] ? manual : selectSkillStepIndexForLevel(steps, charLevel))
    const step = steps[stepIdx]
    const enabledGroups = (step?.groups ?? [])
      .map((group, groupIndex) => ({ group, groupIndex }))
      .filter(({ group }) => group.enabled !== false)

    return (
      <section className="hud-card">
        <header className="hud-card-head">
          <button
            type="button"
            className="hud-card-title-btn"
            onClick={() => void poe2.invoke('openBuildSection', pin.guideKey, 'skills', activeVariant)}
            title={`Open ${buildLabel} Skills`}
          >
            <span className="hud-card-glyph" aria-hidden="true">
              ✦
            </span>
            <span className="hud-card-title">{step?.name || 'Skills'}</span>
          </button>
          <span className="hud-card-right">
            {step && step.totalSpirit > 0 && (
              <span className="hud-mini-pill spirit num">{step.totalSpirit} Sp</span>
            )}
            {unlocked && (
              <button
                type="button"
                className="hud-unpin-btn"
                onClick={onUnpin}
                title="Unpin card"
                aria-label="Unpin card"
              >
                ×
              </button>
            )}
          </span>
        </header>

        <div className="hud-card-body">
          {buildSource}
          {!step || enabledGroups.length === 0 ? (
            <div className="hud-muted">
              {!step && pin.stepIndex !== undefined
                ? 'The pinned skill step is unavailable.'
                : 'No skill links in this stage.'}
            </div>
          ) : (
            <div className="hud-skill-rows">
              {enabledGroups.slice(0, 7).map(({ group, groupIndex }) => (
                <div key={group.id} className="hud-skill-row">
                  <div className="hud-skill-top">
                    <Art icon={group.active.icon} name={group.active.name} size={26} />
                    <span className="hud-skill-name">{group.active.name}</span>
                    {group.weaponSet === 1 && <span className="comp-wset set-1">I</span>}
                    {group.weaponSet === 2 && <span className="comp-wset set-2">II</span>}
                  </div>
                  {group.supports.length > 0 && (
                    <div className="hud-skill-supports">
                      {group.supports.map((sup, idx) => {
                        const checked = isGemChecked(entry?.checkedGems, {
                          variantIndex: activeVariant,
                          stepIndex: step.index,
                          groupIndex,
                          groupId: group.id,
                          gemId: sup.id
                        })
                        return (
                          <span
                            key={`${sup.id}-${idx}`}
                            className={`hud-sup-tag ${checked ? 'checked' : 'missing'}`}
                          >
                            {checked ? '✓ ' : ''}
                            <Art icon={sup.icon} name={sup.name} size={17} /> {sup.name}
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
              {enabledGroups.length > 7 && (
                <div className="hud-muted num">+{enabledGroups.length - 7} more skills</div>
              )}
            </div>
          )}
        </div>
      </section>
    )
  }

  if (pin.kind === 'gear') {
    const activeVariant = pin.variant
    const allGear = sheet?.gear ?? []
    const remaining = allGear.filter((item) => !gearChecked(entry, activeVariant, item))

    return (
      <section className="hud-card">
        <header className="hud-card-head">
          <button
            type="button"
            className="hud-card-title-btn"
            onClick={() => void poe2.invoke('openBuildSection', pin.guideKey, 'gear', activeVariant)}
            title={`Open ${buildLabel} gear`}
          >
            <span className="hud-card-glyph" aria-hidden="true">
              ◈
            </span>
            <span className="hud-card-title">Gear Priorities</span>
          </button>
          <span className="hud-card-right">
            {allGear.length > 0 && (
              <span className="hud-mini-pill num">
                {remaining.length}/{allGear.length} left
              </span>
            )}
            {unlocked && (
              <button
                type="button"
                className="hud-unpin-btn"
                onClick={onUnpin}
                title="Unpin card"
                aria-label="Unpin card"
              >
                ×
              </button>
            )}
          </span>
        </header>

        <div className="hud-card-body">
          {buildSource}
          {allGear.length === 0 ? (
            <div className="hud-muted">No gear targets in this variant.</div>
          ) : remaining.length === 0 ? (
            <div className="hud-done">✓ All build gear slots acquired!</div>
          ) : (
            <div className="hud-gear-rows">
              {remaining.slice(0, 6).map((item) => {
                const prios = item.priorities.join(' · ')
                return (
                  <div key={item.slot} className="hud-gear-row">
                    <div className="hud-gear-top">
                      <span className="hud-gear-slot">{item.slotLabel}</span>
                      <span className="hud-gear-name" style={{ color: rarityColor(item.rarity) }}>
                        {item.name}
                      </span>
                    </div>
                    {prios && <div className="hud-gear-prio">{prios}</div>}
                  </div>
                )
              })}
              {remaining.length > 6 && (
                <div className="hud-muted num">+{remaining.length - 6} more slots</div>
              )}
            </div>
          )}
        </div>
      </section>
    )
  }

  if (pin.kind === 'quests') {
    const allQuests = sheet?.questRewards ?? []
    const remaining = allQuests.filter((q) => entry?.checkedQuests?.[q.id] !== true)

    return (
      <section className="hud-card">
        <header className="hud-card-head">
          <button
            type="button"
            className="hud-card-title-btn"
            onClick={() => void poe2.invoke('openBuildSection', pin.guideKey, 'plan', pin.variant)}
            title={`Open ${buildLabel} quest rewards`}
          >
            <span className="hud-card-glyph" aria-hidden="true">
              ⚑
            </span>
            <span className="hud-card-title">Campaign Rewards</span>
          </button>
          <span className="hud-card-right">
            {allQuests.length > 0 && <span className="hud-mini-pill num">{remaining.length} left</span>}
            {unlocked && (
              <button
                type="button"
                className="hud-unpin-btn"
                onClick={onUnpin}
                title="Unpin card"
                aria-label="Unpin card"
              >
                ×
              </button>
            )}
          </span>
        </header>

        <div className="hud-card-body">
          {buildSource}
          {allQuests.length === 0 ? (
            <div className="hud-muted">No permanent campaign quest rewards recorded for this build.</div>
          ) : remaining.length === 0 ? (
            <div className="hud-done">✓ All permanent quest rewards claimed!</div>
          ) : (
            <div className="hud-quest-rows">
              {remaining.slice(0, 6).map((q) => (
                <div key={q.id} className="hud-quest-row">
                  <div className="hud-quest-top">
                    <span className="hud-quest-act">{q.act}</span>
                    <span className="hud-quest-name">
                      {q.quest}
                      {q.choice ? ` — ${q.choice}` : ''}
                    </span>
                  </div>
                  <div className="hud-quest-reward">{q.reward}</div>
                </div>
              ))}
              {remaining.length > 6 && (
                <div className="hud-muted num">+{remaining.length - 6} more quests</div>
              )}
            </div>
          )}
        </div>
      </section>
    )
  }

  if (pin.kind === 'mynotes') {
    const title = entry?.customName?.trim() || entry?.title || 'My Build Notes'
    const body = entry?.notes?.trim() ?? ''

    return (
      <section className="hud-card">
        <header className="hud-card-head">
          <button
            type="button"
            className="hud-card-title-btn"
            onClick={() => void poe2.invoke('openBuildSection', pin.guideKey, 'notes')}
            title="Edit Build Notes"
          >
            <span className="hud-card-glyph" aria-hidden="true">
              ✎
            </span>
            <span className="hud-card-title">{title}</span>
          </button>
          <span className="hud-card-right">
            {unlocked && (
              <button
                type="button"
                className="hud-unpin-btn"
                onClick={onUnpin}
                title="Unpin card"
                aria-label="Unpin card"
              >
                ×
              </button>
            )}
          </span>
        </header>
        <div className="hud-card-body">
          {body ? (
            <div className="hud-note-body">{body}</div>
          ) : (
            <div className="hud-muted">No personal notes written yet.</div>
          )}
        </div>
      </section>
    )
  }

  // Custom pinned text card (`kind === 'text'`)
  return (
    <section className="hud-card">
      <header className="hud-card-head">
        <div className="hud-card-title-btn static">
          <span className="hud-card-glyph" aria-hidden="true">
            ❖
          </span>
          <span className="hud-card-title">{pin.title || 'Pinned Note'}</span>
        </div>
        <span className="hud-card-right">
          {unlocked && (
            <button
              type="button"
              className="hud-unpin-btn"
              onClick={onUnpin}
              title="Unpin card"
              aria-label="Unpin card"
            >
              ×
            </button>
          )}
        </span>
      </header>
      <div className="hud-card-body">
        <div className="hud-note-body">{pin.body}</div>
      </div>
    </section>
  )
}
