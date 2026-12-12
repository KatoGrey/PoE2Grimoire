import { useEffect, useMemo, useRef, useState } from 'react'
import type { HudUpdatePayload } from '@shared/ipc'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import type { LibraryEntry, Pin } from '@shared/types'
import {
  attrColor,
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

  const pins = hudUpdate?.pins ?? appState?.pins ?? []
  const hudOn = hudUpdate?.hudOn ?? appState?.hudOn ?? true
  const hud = hudUpdate?.hud ?? appState?.settings.hud
  const accent = hudUpdate?.accent ?? appState?.settings.accent ?? 'exalted'
  const sheet = hudUpdate?.sheet ?? null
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

  const removePin = (id: string): void => {
    void poe2.invoke(
      'pins:set',
      pins.filter((p) => p.id !== id)
    )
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

        {pins.map((pin) => (
          <HudPinCard
            key={pin.id}
            pin={pin}
            entry={'guideKey' in pin && pin.guideKey ? entryMap.get(pin.guideKey) : undefined}
            sheet={
              sheet && 'guideKey' in pin && pin.guideKey === sheet.key ? sheet : null
            }
            charLevel={charLevel}
            unlocked={unlocked}
            onUnpin={() => removePin(pin.id)}
          />
        ))}
      </div>
    </div>
  )
}

interface HudPinCardProps {
  pin: Pin
  entry?: LibraryEntry
  sheet: Poe2BuildSheet | null
  charLevel: number
  unlocked: boolean
  onUnpin: () => void
}

function HudPinCard({ pin, entry, sheet, charLevel, unlocked, onUnpin }: HudPinCardProps) {
  if (pin.kind === 'skills') {
    const activeVariant = sheet ? sheet.variantIndex : pin.variant
    const steps = sheet?.skillSteps ?? []
    const stepIdx =
      steps.length > 0
        ? pin.stepIndex !== undefined && pin.stepIndex >= 0 && pin.stepIndex < steps.length
          ? pin.stepIndex
          : entry?.skillStep !== undefined && entry.skillStep >= 0 && entry.skillStep < steps.length
            ? entry.skillStep
            : selectSkillStepIndexForLevel(steps, charLevel)
        : -1
    const step = stepIdx >= 0 ? steps[stepIdx] : undefined
    const enabledGroups = (step?.groups ?? [])
      .map((group, groupIndex) => ({ group, groupIndex }))
      .filter(({ group }) => group.enabled !== false)
    const buildLabel = entry?.customName?.trim() || sheet?.title || 'Active Skills'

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
          {!step || enabledGroups.length === 0 ? (
            <div className="hud-muted">Follow this build in PoE2Grimoire to display active skill links.</div>
          ) : (
            <div className="hud-skill-rows">
              {enabledGroups.slice(0, 7).map(({ group, groupIndex }) => (
                <div key={group.id} className="hud-skill-row">
                  <div className="hud-skill-top">
                    <span
                      className="comp-attr-dot"
                      style={{ background: attrColor(group.active.attribute) }}
                      aria-hidden="true"
                    />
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
                            {sup.name}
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
    const activeVariant = sheet ? sheet.variantIndex : pin.variant
    const allGear = sheet?.gear ?? []
    const remaining = allGear.filter(
      (item) => entry?.checkedGear?.[`${activeVariant}:${item.slot}`] !== true
    )

    return (
      <section className="hud-card">
        <header className="hud-card-head">
          <button
            type="button"
            className="hud-card-title-btn"
            onClick={() => void poe2.invoke('openBuildSection', pin.guideKey, 'gear', activeVariant)}
            title="Open Build Gear"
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
          {allGear.length === 0 ? (
            <div className="hud-muted">Follow this build to display remaining gear targets.</div>
          ) : remaining.length === 0 ? (
            <div className="hud-done">✓ All build gear slots acquired!</div>
          ) : (
            <div className="hud-gear-rows">
              {remaining.slice(0, 6).map((item) => {
                const prios = item.priority.required
                  .slice(0, 2)
                  .map((p) => p.label)
                  .join(' · ')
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
            title="Open Campaign Quest Rewards"
          >
            <span className="hud-card-glyph" aria-hidden="true">
              ⚑
            </span>
            <span className="hud-card-title">Campaign Rewards</span>
          </button>
          <span className="hud-card-right">
            {allQuests.length > 0 && (
              <span className="hud-mini-pill num">
                {remaining.length} left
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
