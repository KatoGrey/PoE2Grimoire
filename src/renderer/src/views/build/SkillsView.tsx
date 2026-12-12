import { useBuildFocus } from '@r/lib/build-focus'
import { useMemo, useState, useRef, useEffect } from 'react'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import type { Character, LibraryEntry } from '@shared/types'
import { validManualStep } from '@shared/skill-selection'
import { GemBadge } from '@r/components/GemBadge'
import { GemShoppingList, SocketControls, StageChanges } from '@r/components/SkillPlanning'
import { planSkillGems, previewStage, type PlannedGem } from '@r/lib/skill-plan'
import { useSocketLimits } from '@r/lib/skill-preferences'
import {
  countSupportOccurrencesInStep,
  detectStepDuplicateSupports,
  isGemlingAscendancy,
  poe2,
  selectSkillStepIndexForLevel,
  toggleGroupGemCheckedSynced
} from '@r/lib/bridge'

interface SkillsViewProps {
  entry: LibraryEntry
  sheet: Poe2BuildSheet
  character: Character
}

function SpiritCapacity({ spirit, planned }: { spirit: Character['spirit']; planned: number }) {
  const [editing, edit] = useState(false)
  const [draft, setDraft] = useState('')
  const valid = /^\d{1,4}$/.test(draft)
  const save = async (manual: boolean) => {
    if (manual && !valid) return
    await poe2.invoke('character:patch', {
      spirit: { ...spirit, manual, total: manual ? Number(draft) : spirit.total }
    })
    edit(false)
  }
  return (
    <div className="spirit-capacity">
      <div>
        <span>{spirit.manual ? 'Your saved total' : 'Estimate · 100 + saved gear'}</span>
        <button type="button" className="btn btn-sm" aria-expanded={editing} onClick={() => {
          setDraft(String(spirit.total))
          edit(!editing)
        }}>{editing ? 'Cancel' : 'Set current Spirit'}</button>
      </div>
      {editing && (
        <form onSubmit={event => { event.preventDefault(); void save(true) }}>
          <p>Enter total capacity including equipment, before reservation. Update this after gear or campaign changes.</p>
          <div>
            <input aria-label="Total Spirit" inputMode="numeric" maxLength={4} value={draft}
              onChange={event => setDraft(event.target.value)} autoFocus onFocus={event => event.target.select()}/>
            <button type="submit" className="btn btn-sm" disabled={!valid}>Save</button>
            {spirit.manual && <button type="button" className="btn btn-sm" onClick={() => void save(false)}>Use estimate</button>}
          </div>
        </form>
      )}
      {planned !== spirit.total && <small>Planned capacity · {planned} Spirit</small>}
    </div>
  )
}

export function SkillsView({ entry, sheet, character }: SkillsViewProps) {
  const steps = sheet.skillSteps
  const autoStepIndex = useMemo(
    () => selectSkillStepIndexForLevel(steps, character.level),
    [steps, character.level]
  )

  const manual = validManualStep(entry, sheet.variantIndex, steps.length)
  const currentStepIndex = manual ?? autoStepIndex
  const [preview, setPreview] = useState<{ step: number; group?: number }>()
  const groupCard=useRef<HTMLDivElement>(null)
  useEffect(()=>{setPreview(undefined)},[entry.key,sheet.variantIndex,currentStepIndex])
  useBuildFocus('gem',entry.key,sheet.variantIndex,({id})=>{
    const groupAt=(step:number)=>steps[step]?.groups.findIndex(g=>g.active.id===id||g.supports.some(s=>s.id===id))??-1
    const step=groupAt(currentStepIndex)>=0?currentStepIndex:steps.findIndex((_,i)=>groupAt(i)>=0)
    if(step>=0)setPreview({step,group:groupAt(step)})
  })
  useEffect(()=>{
    if(preview)groupCard.current?.scrollIntoView({block:'nearest'})
  },[preview])
  const view = previewStage(steps[currentStepIndex], currentStepIndex, steps, preview?.step)
  const { step: activeStep, index: activeStepIndex, preview: readOnly } = view
  const { limits, setLimit } = useSocketLimits(entry.key, sheet.variantIndex, activeStep)
  const plan = planSkillGems(activeStep, sheet.variantIndex, entry.checkedGems, limits, character.level)
  const isGemling = isGemlingAscendancy(sheet.ascendancy)

  const duplicates = useMemo(
    () => (activeStep ? detectStepDuplicateSupports(activeStep.groups, sheet.ascendancy) : {}),
    [activeStep, sheet.ascendancy]
  )
  const dupEntries = Object.entries(duplicates)

  const spiritBudget = character.spirit.total
  const spiritReserved = activeStep?.totalSpirit ?? 0
  const overSpirit = spiritReserved > spiritBudget
  const spiritPct = spiritBudget > 0 ? Math.min(100, Math.round((spiritReserved / spiritBudget) * 100)) : overSpirit ? 100 : 0

  const selectStep = (idx: number | null): void => {
    setPreview(undefined)
    void poe2.invoke('library:skillStep', entry.key, idx,sheet.variantIndex)
  }

  const handleToggleGem = (item: PlannedGem): void => {
    if (!activeStep || readOnly) return
    const { groupIndex, gem, socket, checked } = item
    const group = activeStep.groups[groupIndex]
    if (group.enabled === false) return
    const perGroup = socket !== undefined && countSupportOccurrencesInStep(activeStep, gem.id) > 1
    toggleGroupGemCheckedSynced(
      entry.key,
      entry.checkedGems,
      sheet,
      {
        variantIndex: sheet.variantIndex,
        stepIndex: activeStep.index,
        groupIndex,
        groupId: group.id,
        gemId: gem.id
      },
      !checked,
      perGroup
    )
  }

  return (
    <div className="skills-view">
      {/* Leveling Step Selector + Live Companion Launcher */}
      <div className="skills-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1, minWidth: 200 }}>
          {steps.length > 6 ? (
            <select
              className="field-select"
              value={activeStepIndex}
              onChange={(e) => setPreview({ step: Number(e.target.value) })}
              aria-label="Preview skill stage"
            >
              {steps.map((s, idx) => (
                <option key={s.index} value={idx}>
                  {s.name}
                  {s.minLevel !== undefined ? ` (Lv ${s.minLevel}+)` : ''}
                </option>
              ))}
            </select>
          ) : (
            <div className="step-pills" role="group" aria-label="Preview skill stage">
              {steps.map((s, idx) => (
                <button
                  key={s.index}
                  type="button"
                  className={`variant-pill ${idx === activeStepIndex ? 'active' : ''}`}
                  aria-pressed={idx === activeStepIndex}
                  onClick={() => setPreview({ step: idx })}
                >
                  {s.name}
                  {s.minLevel !== undefined ? ` · Lv ${s.minLevel}` : ''}
                </button>
              ))}
            </div>
          )}

          {steps.length > 1 && (manual !== undefined || readOnly) && (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => selectStep(null)}
              title={`Jump to recommended step for Level ${character.level}`}
            >
              Follow my level
            </button>
          )}
        </div>

        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => void poe2.invoke('companion:toggle', 'skills')}
          title="Preview or toggle the non-activating in-game Skills Companion (G)"
        >
          Open Live Companion <span className="kbd">G</span>
        </button>
      </div>

      {readOnly && <>
        <div className="search-preview">
          <span>Preview · {activeStep?.name} · Read-only</span>
          <button className="btn btn-sm" onClick={() => setPreview(undefined)}>Back to {view.active?.name}</button>
          <button className="btn btn-sm btn-primary" onClick={() => selectStep(activeStepIndex)}>Switch to stage</button>
        </div>
        <StageChanges changes={view.changes} />
      </>}

      {/* Spirit Reservation Meter */}
      <div className={`spirit-meter ${overSpirit ? 'over' : ''}`}>
        <div className="spirit-meter-top">
          <span style={{ color: overSpirit ? '#ff8585' : 'var(--spirit)', fontWeight: 600 }}>
            ✦ {overSpirit ? `Need ${spiritReserved - spiritBudget} more` : 'Spirit reserved'}
          </span>
          <span className="num" style={{ color: overSpirit ? '#ff8585' : 'var(--ink-bright)', fontWeight: 700 }}>
            {spiritReserved} / {character.spirit.manual ? '' : '~'}{spiritBudget} Spirit
          </span>
        </div>
        <div className="spirit-meter-track">
          <div className="spirit-meter-fill" style={{ width: `${spiritPct}%` }} />
        </div>
        {!readOnly && <SpiritCapacity spirit={character.spirit} planned={sheet.spiritBudget.total} />}
      </div>

      {/* Duplicate Support Warning Banner */}
      {dupEntries.length > 0 && (
        <div className="dup-warning-banner" role="alert">
          <strong style={{ color: '#ff8a8a' }}>
            ⚠ Duplicate Support Gem{dupEntries.length > 1 ? 's' : ''} Detected
            {isGemling ? ' (check Gemling allowances)' : ' (check support restrictions)'}
          </strong>
          {dupEntries.map(([id, rec]) => (
            <div key={id}>
              <strong>{rec.name}</strong> is linked on: {rec.skills.join(', ')}
            </div>
          ))}
        </div>
      )}

      {activeStep && activeStep.groups.some(group => group.enabled !== false) && (
        <details className="skill-shopping-wrap">
          <summary>Missing gems · {plan.now.length} now · {plan.later.length} later</summary>
          <GemShoppingList plan={plan} acquire={readOnly ? undefined : handleToggleGem} />
        </details>
      )}

      {/* Linked Skill Groups */}
      {!activeStep || activeStep.groups.length === 0 ? (
        <div className="empty-state">
          <div className="font-display" style={{ color: 'var(--bronze-gilt)' }}>
            No Skill Gems in This Step
          </div>
          <div style={{ fontSize: '0.86em', color: 'var(--ink-dim)' }}>
            Select another leveling step or open the Maxroll guide to capture skill links.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {activeStep.groups.map((group, groupIndex) => {
            const { active, supports, next, upgrade } = plan.groups[groupIndex]
            const editable = !readOnly && group.enabled !== false

            const groupSpirit =
              (group.active.spiritCost ?? 0) +
              group.supports.reduce((sum, s) => sum + (s.spiritCost ?? 0), 0)

            return (
              <div
                key={group.id}
                data-highlight={preview?.group===groupIndex}
                ref={preview?.group===groupIndex?groupCard:undefined}
                className={`skill-chain-card ${group.enabled === false ? 'disabled' : ''}`}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    flexWrap: 'wrap'
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <span className="pill" style={{ textTransform: 'uppercase', fontSize: '0.7em' }}>
                      {group.active.kind === 'spirit'
                        ? 'Spirit Skill'
                        : group.active.kind === 'meta'
                          ? 'Meta Skill'
                          : 'Active Skill'}
                    </span>
                    {group.weaponSet === 1 && <span className="wset-badge set-1">Weapon Set I</span>}
                    {group.weaponSet === 2 && <span className="wset-badge set-2">Weapon Set II</span>}
                    {groupSpirit > 0 && (
                      <span className="pill pill-spirit num">{groupSpirit} Spirit</span>
                    )}
                    {group.enabled === false && <span className="pill">Disabled</span>}
                  </div>
                  {supports.length > 0 && group.enabled !== false && <SocketControls
                    name={group.active.name} limit={limits[groupIndex]}
                    setLimit={editable ? n => setLimit(groupIndex, n) : undefined} />}
                </div>

                <div className="skill-chain-row">
                  <GemBadge
                    gem={group.active}
                    size="lg"
                    checked={active.checked}
                    showSpirit
                    onToggle={editable ? () => handleToggleGem(active) : undefined}
                  />

                  {group.supports.length > 0 && (
                    <>
                      <span className="skill-chain-link" aria-hidden="true">
                        ━━━
                      </span>
                      <div className="skill-chain-supports">
                        {supports.map((item, supIdx) => {
                          const sup = item.gem
                          const dupRec = duplicates[sup.id.trim().toLowerCase()]
                          return (
                            <div
                              key={`${sup.id}-${supIdx}`}
                              data-later={item.needsSocket || item.needsLevel}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%' }}
                            >
                              {supIdx > 0 && (
                                <span className="skill-chain-link" aria-hidden="true">
                                  ─
                                </span>
                              )}
                              <GemBadge
                                gem={sup}
                                size="sm"
                                socketIndex={supIdx + 1}
                                checked={item.checked}
                                duplicate={Boolean(dupRec)}
                                duplicateSkills={dupRec?.skills}
                                onToggle={editable ? () => handleToggleGem(item) : undefined}
                              />
                            </div>
                          )
                        })}
                      </div>
                    </>
                  )}
                </div>

                {(next || upgrade) && <div className="skill-recommendations">
                  {next && <span>Next support · #{next.socket} {next.gem.name}</span>}
                  {upgrade && <span>Next socket · #{upgrade.socket} {upgrade.gem.name}</span>}
                </div>}
                {group.note && (
                  <div style={{ fontSize: '0.82em', color: 'var(--ink-dim)', paddingLeft: 4 }}>
                    Note: {group.note}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Skill Rotations (Clear & Single Target Combos) */}
      {sheet.rotations.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
          <div className="gilded-rule subtle" />
          <div className="poe-card-title">Skill Rotations</div>
          {sheet.rotations.map((rot, idx) => (
            <div key={idx} className="rotation-card">
              <div style={{ fontWeight: 600, color: 'var(--bronze-sheen)', fontSize: '0.92em' }}>
                {rot.title}
              </div>
              {rot.description && (
                <div style={{ fontSize: '0.82em', color: 'var(--ink-dim)' }}>{rot.description}</div>
              )}
              <div className="rotation-steps">
                {rot.steps.map((st, sIdx) => (
                  <div key={sIdx} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {sIdx > 0 && <span style={{ color: 'var(--bronze-gilt)' }}>→</span>}
                    <div className="rotation-chip">
                      <strong style={{ color: 'var(--ink-bright)' }}>{st.skillName}</strong>
                      {st.note && <span style={{ fontSize: '0.78em', color: 'var(--ink-dim)' }}>{st.note}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
