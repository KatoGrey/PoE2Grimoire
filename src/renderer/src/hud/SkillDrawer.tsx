import { useEffect, useState } from 'react'
import type { CompanionState, SkillStep } from '@shared/poe2-types'
import type { AppState } from '@shared/types'
import { validManualStep } from '@shared/skill-selection'
import {
  attrLabel, countSupportOccurrencesInStep, detectStepDuplicateSupports, poe2,
  romanTier, toggleStepGemCheckedSynced, type resolveOverlayBuildMeta
} from '@r/lib/bridge'
import { acquisitionHint, planSkillGems, previewStage, type PlannedGem } from '@r/lib/skill-plan'
import { useSocketLimits } from '@r/lib/skill-preferences'
import { Art, GemDetail, useInspect } from '@r/components/Art'
import { GemShoppingList, SocketControls, StageChanges } from '@r/components/SkillPlanning'
import { useLinkChooser } from './LinkChooser'

interface DrawerProps {
  guideKey: string
  companion: CompanionState
  meta: ReturnType<typeof resolveOverlayBuildMeta>
  state: AppState | null
}

export function SkillDrawer({ guideKey, companion, meta, state }: DrawerProps) {
  const { variantIndex, entry, ascendancy } = meta
  const { visible, stepIndex, totalSteps, skillStep } = companion
  const level = companion.characterLevel ?? state?.character.level ?? 1
  const [steps, setSteps] = useState<SkillStep[] | null>([])
  const [requested, preview] = useState<number>()
  const [retry, reload] = useState(0)
  const [error, setError] = useState(false)
  useEffect(() => {
    if (!visible || totalSteps < 2) return
    let alive = true
    void poe2.invoke('build:get', guideKey, variantIndex).then(sheet => {
      if (!alive) return
      const matches = sheet?.key === guideKey && sheet.variantIndex === variantIndex &&
        sheet.skillSteps.length === totalSteps
      setSteps(matches ? sheet.skillSteps : null)
    }).catch(() => { if (alive) setSteps(null) })
    return () => { alive = false }
  }, [visible, guideKey, variantIndex, totalSteps, retry, state?.gameData.updatedAt])

  const { step, index, preview: readOnly, changes } = previewStage(skillStep, stepIndex, steps ?? [], requested)
  const manual = validManualStep(entry, variantIndex, totalSteps) !== undefined
  const apply = async (target: number | null) => {
    setError(false)
    try {
      await poe2.invoke('library:skillStep', guideKey, target, variantIndex)
      preview(undefined)
    } catch {
      setError(true)
    }
  }
  const spirit = state?.character.spirit
  const reserved = step?.totalSpirit ?? 0
  const duplicates = readOnly && step
    ? Object.fromEntries(Object.entries(detectStepDuplicateSupports(step.groups, ascendancy))
        .map(([id, record]) => [id, record.skills]))
    : companion.duplicateSupports
  const conflicts = Object.entries(duplicates)
  const { ee2, inlay } = state?.settings ?? {}
  const checkHint = state?.game.cloud === 'candidate'
    ? 'Link the stream to inspect gems'
    : !state?.game.cloud && ee2?.watchClipboard && ee2.showGemAdvisor
      ? 'Ctrl+C on a gem to find its links'
      : inlay?.hover && inlay.guide
        ? 'Shift+F8 on a gem to find its links'
        : 'Enable guide hints in Settings → Hover'
  return <>
    <div className="comp-toolbar skill-toolbar" data-preview={readOnly}>
      <div className="comp-step-bar">
        <button type="button" className="comp-step-btn"
          disabled={!steps?.length || index <= 0}
          onClick={() => preview(index - 1)}
          title="Preview previous stage" aria-label="Preview previous stage">‹</button>
        <div className="comp-step-label" aria-live="polite" title={step?.name || 'Skills'}>
          {readOnly && <strong>Preview</strong>}
          <span className="comp-step-name">{step?.name || 'Skills'}</span>
          {totalSteps > 1 && <span className="comp-step-count num">{index + 1}/{totalSteps}</span>}
        </div>
        <button type="button" className="comp-step-btn"
          disabled={!steps?.length || index >= totalSteps - 1}
          onClick={() => preview(index + 1)}
          title="Preview next stage" aria-label="Preview next stage">›</button>
      </div>
      {readOnly && <div className="skill-preview-status">Read-only · Active stage is {skillStep?.name}</div>}
      <div className="comp-status-row">
        {readOnly && <>
          <button type="button" className="btn btn-sm" onClick={() => preview(undefined)}>Back</button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void apply(index)}>Switch to stage</button>
        </>}
        {manual && !readOnly && <span className="skill-follow">Manual</span>}
        {manual || readOnly ? (
          <button type="button" className="btn btn-sm" onClick={() => void apply(null)}
            title={'Follow your saved level · Lv ' + level}>Follow my level</button>
        ) : totalSteps > 1 && <span className="skill-follow">Following Lv {level}</span>}
        {spirit && <span className={'pill num ' + (reserved > spirit.total ? 'pill-bad' : 'pill-spirit')}
          title={spirit.manual ? 'Your saved Spirit total' : 'Estimate. Set your current Spirit in Build → Skills.'}>
          ✦ {reserved} / {spirit.manual ? '' : '~'}{spirit.total} Spirit
        </span>}
        {conflicts.length > 0 && <span className="pill pill-bad"
          title={conflicts.map(([id, names]) => {
            const support = step?.groups.flatMap(g => g.supports).find(s => s.id.trim().toLowerCase() === id)
            return (support?.name || id) + ' · ' + names.join(', ')
          }).join('\n')}>⚠ {conflicts.length} duplicate {conflicts.length === 1 ? 'support' : 'supports'}</span>}
      </div>
      {steps === null && <button type="button" className="btn btn-sm" onClick={() => reload(retry + 1)}>
        Preview unavailable · Retry
      </button>}
      {error && <div role="alert">Couldn’t change stage. Try again.</div>}
    </div>
    {step ? (
      <SkillLinks key={index} guideKey={guideKey} variantIndex={variantIndex} step={step} level={level}
        open={visible} checkHint={checkHint} checks={companion.checkedGems} duplicates={duplicates}
        preview={readOnly} changes={changes} />
    ) : <div className="comp-empty compact">
      This build has no skill stages.
      <button type="button" className="btn btn-sm"
        onClick={() => void poe2.invoke('openBuildSection', guideKey, 'skills', variantIndex)}>Open Skills</button>
    </div>}
  </>
}

interface LinkProps {
  guideKey: string
  variantIndex: number
  step: SkillStep
  level: number
  open: boolean
  checkHint: string
  checks: Record<string, boolean>
  duplicates: Record<string, string[]>
  preview: boolean
  changes: string[]
}

export function SkillLinks({ guideKey, variantIndex, step, level, open, checkHint, checks, duplicates, preview, changes }: LinkProps) {
  const { limits, setLimit } = useSocketLimits(guideKey, variantIndex, step)
  const plan = planSkillGems(step, variantIndex, checks, limits, level)
  const chooser = useLinkChooser(step, guideKey, variantIndex, open, plan.byGroup, preview)
  const { inspect, clear, tooltip } = useInspect()
  const links = plan.groups.flatMap((g, i) => step.groups[i].enabled === false ? [] : g.supports)
  const toggle = (item: PlannedGem) => {
    const { groupIndex, gem, socket, checked } = item
    if (preview || step.groups[groupIndex].enabled === false) return
    clear()
    toggleStepGemCheckedSynced(guideKey, checks, step, {
      variantIndex, stepIndex: step.index, groupIndex, groupId: step.groups[groupIndex].id, gemId: gem.id
    }, !checked, socket !== undefined && countSupportOccurrencesInStep(step, gem.id) > 1)
  }
  return <>
    {tooltip}
    {chooser.bar}
    <div className="comp-body skill-links" ref={chooser.body}>
      {preview && <StageChanges changes={changes} />}
      {chooser.noMatch || (chooser.shopping ? (
        <GemShoppingList plan={plan} acquire={preview ? undefined : toggle} />
      ) : step.groups.length === 0 ? (
        <div className="comp-empty compact">No skill groups in this stage.</div>
      ) : (
        <div className="comp-skill-list">
          {step.groups.map((group, i) => {
            if (!chooser.visible(i)) return null
            const { active, supports, next, upgrade } = plan.groups[i]
            const { gem } = active
            const disabled = group.enabled === false
            const readOnly = preview || disabled
            const spirit = (gem.spiritCost ?? 0) + group.supports.reduce((sum, s) => sum + (s.spiritCost ?? 0), 0)
            return (
              <div key={group.id + '-' + i} className={'comp-skill-group' + (disabled ? ' disabled' : '')}>
                <button type="button" className={'comp-active-row' + (active.checked ? ' checked' : '')}
                  data-focus-link={chooser.highlight(i)}
                  disabled={readOnly}
                  aria-pressed={active.checked}
                  aria-label={gem.name + (active.checked ? ' · Acquired' : ' · Missing')}
                  onMouseEnter={e => inspect(e.currentTarget, <GemDetail gem={gem} label={acquisitionHint(gem)} />)}
                  onMouseLeave={clear} onClick={() => toggle(active)}>
                  <span className="comp-active-left">
                    <Art icon={gem.icon} name={gem.name} size={31} />
                    <span className="comp-active-name">
                      {gem.name}
                      {(disabled || gem.kind === 'spirit' || gem.kind === 'meta' || group.weaponSet !== 'both') &&
                        <small>{[
                          disabled && 'Disabled', gem.kind === 'spirit' && 'Spirit', gem.kind === 'meta' && 'Meta',
                          group.weaponSet === 1 && 'Set I', group.weaponSet === 2 && 'Set II'
                        ].filter(Boolean).join(' · ')}</small>}
                    </span>
                  </span>
                  <span className="comp-active-right">
                    {spirit > 0 && <span className="comp-spirit-num num">{spirit} Sp</span>}
                    {supports.length > 0 && <span className="comp-sup-progress num">
                      {supports.filter(s => s.checked).length}/{supports.length}
                    </span>}
                    <span className={'comp-check-box' + (active.checked ? ' checked' : '')} aria-hidden="true">
                      {active.checked ? '✓' : ''}
                    </span>
                  </span>
                </button>
                {supports.length > 0 && <>
                  {!disabled && <SocketControls name={gem.name} limit={limits[i]}
                    setLimit={readOnly ? undefined : n => setLimit(i, n)} />}
                  <div className="comp-supports-grid">
                    {supports.map((item, j) => {
                      const { gem: sup, checked } = item
                      const duplicate = duplicates[sup.id.trim().toLowerCase()]
                      const tier = romanTier(sup.tier)
                      const hint = item.needsSocket ? 'Later' :
                        item.needsLevel ? 'Lv ' + Math.max(sup.requiredLevel ?? 0, item.targetLevel ?? 0) : item === next ? 'Next' : ''
                      return (
                        <button type="button" key={sup.id + '-' + j} disabled={readOnly}
                          className={['comp-sup-chip', 'attr-' + sup.attribute, checked ? 'checked' : 'needed',
                            duplicate && 'duplicate'].filter(Boolean).join(' ')}
                          data-focus-link={chooser.highlight(i, j)}
                          data-later={item.needsLevel || item.needsSocket}
                          aria-pressed={checked}
                          aria-label={['#' + item.socket + ' ' + sup.name, hint, tier && 'Tier ' + tier,
                            attrLabel(sup.attribute), duplicate && 'Duplicate on ' + duplicate.join(', '),
                            checked ? 'Checked' : 'Missing'].filter(Boolean).join(' · ')}
                          onMouseEnter={e => inspect(e.currentTarget,
                            <GemDetail gem={sup} label={'Link to ' + gem.name + ' · ' + acquisitionHint(sup)} />)}
                          onMouseLeave={clear} onClick={() => toggle(item)}>
                          <Art icon={sup.icon} name={sup.name} size={21} />
                          <span className="comp-sup-idx num">{item.socket}</span>
                          {hint && <small className="skill-link-hint">{hint}</small>}
                          <span className="comp-sup-name">{sup.name}</span>
                          {duplicate && <span aria-hidden="true">⚠</span>}
                          <span className="comp-sup-tick" aria-hidden="true">{checked ? '✓' : '○'}</span>
                        </button>
                      )
                    })}
                  </div>
                  {upgrade && <div className="skill-upgrade">Socket {upgrade.socket} unlocks {upgrade.gem.name}</div>}
                </>}
                {group.note && <div className="comp-group-note">{group.note}</div>}
              </div>
            )
          })}
        </div>
      ))}
    </div>
    <div className="gilded-rule subtle" />
    <footer className="comp-footer">
      <span className="comp-footer-hint">
        {links.length > 0 && links.filter(s => s.checked).length + '/' + links.length + ' links checked · '}
        {checkHint}
      </span>
      <button type="button" className="btn btn-sm"
        onClick={() => void poe2.invoke('openBuildSection', guideKey, 'skills', variantIndex)}>
        Open Skills
      </button>
    </footer>
  </>
}
