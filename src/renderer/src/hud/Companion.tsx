import {validManualStep} from '@shared/skill-selection'
import {linkProgress} from '@shared/link-focus'
import {useLinkChooser} from './LinkChooser'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CompanionMode, CompanionState, SkillGroup } from '@shared/poe2-types'
import {
  attrLabel,
  countSupportOccurrencesInStep,
  isGemChecked,
  poe2,
  resolveOverlayBuildMeta,
  romanTier,
  toggleStepGemCheckedSynced,
  useAppState
} from '@r/lib/bridge'

import { Art, GemDetail, useInspect } from '@r/components/Art'
import { Trail } from './Trail'
import { InlayControls } from '@r/components/InlayControls'

export function Companion() {
  const { inspect, clear, tooltip } = useInspect()
  const appState = useAppState()
  const [trailFocus, setTrailFocus] = useState<number>()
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

  const checkedGems = companion?.checkedGems ?? buildMeta.entry?.checkedGems ?? {}
  const activeStep = companion?.skillStep
  const mode: CompanionMode = companion?.mode ?? 'skills'
  const charLevel = companion?.characterLevel ?? appState?.character.level ?? 1
  const guideKey = companion?.guideKey

  const dupEntries = useMemo(
    () => Object.entries(companion?.duplicateSupports ?? {}),
    [companion?.duplicateSupports]
  )
  const dupSet = useMemo(() => new Set(dupEntries.map(([id]) => id.trim().toLowerCase())), [dupEntries])
  const supportNameById = useMemo(() => {
    const map = new Map<string, string>()
    if (!activeStep) return map
    for (const g of activeStep.groups) {
      for (const s of g.supports) {
        const key = s.id.trim().toLowerCase()
        if (!map.has(key)) map.set(key, s.name)
      }
    }
    return map
  }, [activeStep])

  const spiritReserved = activeStep?.totalSpirit ?? 0
  const rawSpiritTotal = appState?.character.spirit.total
  const spiritBudget =
    typeof rawSpiritTotal === 'number' && Number.isFinite(rawSpiritTotal) ? Math.max(0, rawSpiritTotal) : 100
  const overSpirit = spiritReserved > spiritBudget
  const manualSpirit = !!appState?.character.spirit.manual
  const cloud = appState?.game.cloud === 'bound' || appState?.game.cloud === 'detected'
  const checkHint = !cloud && appState?.settings.ee2.watchClipboard
    ? 'Ctrl+C on a gem to find its links'
    : appState?.settings.inlay.hover
      ? 'Shift+F8 on a gem to find its links'
      : 'Enable inspection in Settings → Hover'

  const {total:totalSupports, missing:missingSupports, byGroup} = linkProgress(activeStep,(i,gemId)=>
    isGemChecked(checkedGems,{variantIndex:buildMeta.variantIndex,stepIndex:activeStep?.index,groupIndex:i,groupId:activeStep?.groups[i].id,gemId}))
  const chooser = useLinkChooser(activeStep,[guideKey,buildMeta.variantIndex,activeStep?.index].join(':'),!!companion?.visible&&mode==='skills',byGroup)

  const handleToggleGem = (
    group: SkillGroup,
    groupIndex: number,
    gemId: string,
    nextChecked: boolean,
    isSupport: boolean
  ): void => {
    if (!guideKey || !activeStep) return
    const perGroup = isSupport && countSupportOccurrencesInStep(activeStep, gemId) > 1
    toggleStepGemCheckedSynced(
      guideKey,
      checkedGems,
      activeStep,
      {
        variantIndex: buildMeta.variantIndex,
        stepIndex: activeStep.index,
        groupIndex,
        groupId: group.id,
        gemId
      },
      nextChecked,
      perGroup
    )
  }

  const stepIndex = companion?.stepIndex ?? 0
  const totalSteps = companion?.totalSteps ?? 0
  const passiveSteps = companion?.passiveNextSteps ?? []

  return (
    <div ref={frameRef} className="companion-frame" style={{maxHeight:room}} data-short={room<560}>
      {tooltip}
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
      ) : mode === 'skills' ? (
        <>
          {/* Leveling Step Selector + Status Pills */}
          <div className="comp-toolbar">
            <div className="comp-step-bar">
              <button
                type="button"
                className="comp-step-btn"
                disabled={stepIndex <= 0}
                onClick={() => void poe2.invoke('companion:setStep', Math.max(0, stepIndex - 1))}
                title="Previous leveling skill step"
                aria-label="Previous Skill Step"
              >
                ‹
              </button>
              <div className="comp-step-label" title={activeStep?.name ?? 'Skills'}>
                <span className="comp-step-name">{activeStep?.name || 'Skills'}</span>
                {totalSteps > 1 && (
                  <span className="comp-step-count num">
                    {stepIndex + 1}/{totalSteps}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="comp-step-btn"
                disabled={stepIndex >= totalSteps - 1}
                onClick={() =>
                  void poe2.invoke('companion:setStep', Math.min(Math.max(0, totalSteps - 1), stepIndex + 1))
                }
                title="Next leveling skill step"
                aria-label="Next Skill Step"
              >
                ›
              </button>
            </div>

            <div className="comp-status-row">
              {guideKey && totalSteps > 1 && validManualStep(buildMeta.entry,buildMeta.variantIndex,totalSteps) !== undefined && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void poe2.invoke('library:skillStep', guideKey, null,buildMeta.variantIndex)}
                >
                  Match Lv {charLevel}
                </button>
              )}
              <span
                className={`pill num ${overSpirit ? 'pill-bad' : 'pill-spirit'}`}
                title={manualSpirit ? 'Using your saved Spirit total' : 'Estimated total. Set your current Spirit in Build → Skills.'}
              >
                ✦ {spiritReserved} / {manualSpirit ? '' : '~'}{spiritBudget} Spirit
              </span>

              {dupEntries.length > 0 && (
                <span
                  className="pill pill-bad"
                  title={dupEntries
                    .map(
                      ([id, skills]) =>
                        `${supportNameById.get(id.trim().toLowerCase()) ?? id}: ${skills.join(', ')}`
                    )
                    .join('\n')}
                >
                  ⚠ {dupEntries.length} Dup Support{dupEntries.length > 1 ? 's' : ''}
                </span>
              )}
            </div>
          </div>

          {chooser.bar}
          <div className="comp-body" ref={chooser.body}>
            {chooser.noMatch ? chooser.noMatch : chooser.empty ? <div className="comp-empty compact">All planned supports checked. Choose All to review them.</div> : !activeStep || activeStep.groups.length === 0 ? (
              <div className="comp-empty compact">
                <div className="comp-empty-desc">No skill groups defined for this leveling step.</div>
              </div>
            ) : (
              <div className="comp-skill-list">
                {activeStep.groups.map((group, groupIndex) => {
                  if(!chooser.visible(groupIndex))return null
                  const activeChecked = isGemChecked(checkedGems, {
                    variantIndex: buildMeta.variantIndex,
                    stepIndex: activeStep.index,
                    groupIndex,
                    groupId: group.id,
                    gemId: group.active.id
                  })

                  const groupSpirit =
                    (group.active.spiritCost ?? 0) +
                    group.supports.reduce((sum, s) => sum + (s.spiritCost ?? 0), 0)

                  const checkedSupCount = group.supports.filter((sup) =>
                    isGemChecked(checkedGems, {
                      variantIndex: buildMeta.variantIndex,
                      stepIndex: activeStep.index,
                      groupIndex,
                      groupId: group.id,
                      gemId: sup.id
                    })
                  ).length

                  return (
                    <div
                      key={group.id+'-'+groupIndex}
                      className={`comp-skill-group ${group.enabled === false ? 'disabled' : ''}`}
                    >
                      <button
                        type="button"
                        data-focus-link={chooser.highlight(groupIndex)}
                        className={`comp-active-row ${activeChecked ? 'checked' : ''}`}
                        onMouseEnter={(e) => inspect(e.currentTarget, <GemDetail gem={group.active} />)}
                        onMouseLeave={clear}
                        onClick={() =>
                          handleToggleGem(group, groupIndex, group.active.id, !activeChecked, false)
                        }
                        aria-label={
                          activeChecked
                            ? `${group.active.name} acquired — click to uncheck`
                            : `Click to mark ${group.active.name} acquired`
                        }
                        aria-pressed={activeChecked}
                      >
                        <span className="comp-active-left">
                          <Art icon={group.active.icon} name={group.active.name} size={34} />
                          <span className="comp-active-name">{group.active.name}</span>
                          {group.active.kind === 'spirit' && (
                            <span className="comp-mini-tag spirit">Spirit</span>
                          )}
                          {group.active.kind === 'meta' && <span className="comp-mini-tag meta">Meta</span>}
                          {group.weaponSet === 1 && <span className="comp-wset set-1">Set I</span>}
                          {group.weaponSet === 2 && <span className="comp-wset set-2">Set II</span>}
                        </span>

                        <span className="comp-active-right">
                          {groupSpirit > 0 && <span className="comp-spirit-num num">{groupSpirit} Sp</span>}
                          {group.supports.length > 0 && (
                            <span className="comp-sup-progress num">
                              {checkedSupCount}/{group.supports.length}
                            </span>
                          )}
                          <span
                            className={`comp-check-box ${activeChecked ? 'checked' : ''}`}
                            aria-hidden="true"
                          >
                            {activeChecked ? '✓' : ''}
                          </span>
                        </span>
                      </button>

                      {group.supports.length > 0 && (
                        <div className="comp-supports-grid">
                          {group.supports.map((sup, supIdx) => {
                            const supChecked = isGemChecked(checkedGems, {
                              variantIndex: buildMeta.variantIndex,
                              stepIndex: activeStep.index,
                              groupIndex,
                              groupId: group.id,
                              gemId: sup.id
                            })
                            const canonicalId = sup.id.trim().toLowerCase()
                            const isDup = dupSet.has(canonicalId)
                            const dupSkills = companion?.duplicateSupports[canonicalId]
                            const tierRoman = romanTier(sup.tier)

                            return (
                              <button
                                key={`${sup.id}-${supIdx}`}
                                data-focus-link={chooser.highlight(groupIndex,supIdx)}
                                onMouseEnter={(e) =>
                                  inspect(
                                    e.currentTarget,
                                    <GemDetail gem={sup} label={'Link to ' + group.active.name} />
                                  )
                                }
                                onMouseLeave={clear}
                                type="button"
                                className={[
                                  'comp-sup-chip',
                                  `attr-${sup.attribute ?? 'none'}`,
                                  supChecked ? 'checked' : 'needed',
                                  isDup ? 'duplicate' : ''
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                                onClick={() => handleToggleGem(group, groupIndex, sup.id, !supChecked, true)}
                                aria-label={[
                                  `#${supIdx + 1} ${sup.name}`,
                                  tierRoman ? `Tier ${tierRoman}` : '',
                                  attrLabel(sup.attribute),
                                  isDup && dupSkills ? `Duplicate on: ${dupSkills.join(', ')}` : '',
                                  supChecked ? 'Checked — click to uncheck' : 'Missing — click to check off'
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                                aria-pressed={supChecked}
                              >
                                <Art icon={sup.icon} name={sup.name} size={22} />
                                <span className="comp-sup-idx num">{supIdx + 1}</span>
                                <span className="comp-sup-name">{sup.name}</span>
                                {tierRoman && <span className="comp-tier-tag">{tierRoman}</span>}
                                <span className="comp-sup-tick" aria-hidden="true">
                                  {supChecked ? '✓' : '○'}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      )}

                      {group.note && <div className="comp-group-note">{group.note}</div>}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="gilded-rule subtle" />

          {/* Skills Footer */}
          <footer className="comp-footer">
            <span className="comp-footer-hint">
              {totalSupports>0 && missingSupports===0 ? 'Supports checked' : (totalSupports-missingSupports)+'/'+totalSupports+' links checked'} · {checkHint}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void poe2.invoke('openBuildSection', guideKey, 'skills', buildMeta.variantIndex)}
            >
              Open Skills
            </button>
          </footer>
        </>
      ) : (
        <>
          {companion?.passivePosition && (
            <div className="comp-footer">
              <Art icon={companion.passivePosition.icon} name={companion.passivePosition.name} size={28} />
              <div style={{ flex: 1 }}>
                <div className="comp-footer-hint">
                  {companion.passivePosition.confirmed ? 'My marker' : 'Level estimate'} ·{' '}
                  {companion.passivePosition.order}/{companion.passivePosition.total}
                </div>
                {companion.passivePosition.name}
              </div>
              {companion.passivePosition.confirmed && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void poe2.invoke('library:marker', guideKey, buildMeta.variantIndex, null)}
                >
                  Auto
                </button>
              )}
            </div>
          )}
          {buildMeta.entry && (
            <Trail
              entry={buildMeta.entry}
              variant={buildMeta.variantIndex}
              level={charLevel}
              focus={trailFocus}
            />
          )}
          {/* Passives Mode: Next Notable & Keystone Milestones */}
          {(companion?.nextNotable || companion?.nextKeystone) && (
            <div className="comp-milestones">
              {companion.nextNotable && (
                <div className="comp-milestone notable">
                  <div className="comp-milestone-top">
                    <span className="comp-milestone-kind">Next Notable</span>
                    <span className="comp-milestone-dist num">
                      {companion.nextNotable.stepsAway} {companion.nextNotable.stepsAway === 1 ? 'pt' : 'pts'}{' '}
                      away
                    </span>
                  </div>
                  <div className="comp-milestone-name">{companion.nextNotable.name}</div>
                  {companion.nextNotable.stats[0] && (
                    <div className="comp-milestone-stat">{companion.nextNotable.stats[0]}</div>
                  )}
                </div>
              )}

              {companion.nextKeystone && (
                <div className="comp-milestone keystone">
                  <div className="comp-milestone-top">
                    <span className="comp-milestone-kind">Next Keystone</span>
                    <span className="comp-milestone-dist num">
                      {companion.nextKeystone.stepsAway} {companion.nextKeystone.stepsAway === 1 ? 'pt' : 'pts'}{' '}
                      away
                    </span>
                  </div>
                  <div className="comp-milestone-name">{companion.nextKeystone.name}</div>
                  {companion.nextKeystone.stats[0] && (
                    <div className="comp-milestone-stat">{companion.nextKeystone.stats[0]}</div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Next 10 Passive Steps */}
          <div className="comp-body">
            {!!companion?.passiveRefunds?.length && <div className="comp-passive-stats" style={{color:'#f2ba86',padding:'5px 8px'}}>
              Refund first · {companion.passiveRefunds.join(' · ')}
            </div>}
            {passiveSteps.length === 0 ? (
              <div className="comp-empty compact">
                <div className="comp-empty-title font-display">No Upcoming Passive Steps</div>
                <div className="comp-empty-desc">
                  All planned passive points are allocated for Lv {charLevel}, or tree history hasn&apos;t been
                  captured yet.
                </div>
              </div>
            ) : (
              <div className="comp-passive-list">
                {passiveSteps.map((step) => (
                  <div
                    onPointerEnter={() => setTrailFocus(step.id)}
                    onPointerLeave={() => setTrailFocus(undefined)}
                    key={`${step.order}-${step.id}`}
                    className={`comp-passive-row kind-${step.kind}`}
                  >
                    <button
                      type="button"
                      title="Mark through this step in Grimoire"
                      className="btn btn-sm"
                      style={{ padding: 3, display: 'grid', justifyItems: 'center' }}
                      onClick={() =>
                        void poe2.invoke('library:marker', guideKey, buildMeta.variantIndex, step.id, false, step.visit)
                      }
                    >
                      <Art icon={step.icon} name={step.name} size={24} />
                      <span className="comp-passive-order num">#{step.order}</span>
                    </button>
                    <div className="comp-passive-main">
                      <div className="comp-passive-head">
                        <span className="comp-passive-name">{step.name}</span>
                        <span className="comp-passive-tags">
                          {step.kind === 'notable' && <span className="comp-node-tag notable">Notable</span>}
                          {step.kind === 'keystone' && <span className="comp-node-tag keystone">Keystone</span>}
                          {step.kind === 'jewel' && <span className="comp-node-tag jewel">Jewel</span>}
                          {step.kind === 'ascendancy' && (
                            <span className="comp-node-tag ascendancy">Ascend</span>
                          )}
                          {step.attributeChoice && (
                            <span className={`comp-attr-pill attr-${step.attributeChoice}`}>
                              {attrLabel(step.attributeChoice)}
                            </span>
                          )}
                          {step.weaponSet === 1 && <span className="comp-wset set-1">Set I</span>}
                          {step.weaponSet === 2 && <span className="comp-wset set-2">Set II</span>}
                        </span>
                      </div>
                      {step.stats.length > 0 && (
                        <div className="comp-passive-stats">{step.stats.slice(0, 2).join(' · ')}</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="gilded-rule subtle" />

          {/* Passives Footer */}
          <footer className="comp-footer">
            <span className="comp-footer-hint num">Lv {charLevel} · Click an icon to mark progress</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void poe2.invoke('openBuildSection', guideKey, 'tree', buildMeta.variantIndex)}
            >
              Open Tree
            </button>
          </footer>
        </>
      )}
    </div>
  )
}
