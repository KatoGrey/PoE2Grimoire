import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FieldCard } from '@r/components/FieldCard'
import { GearComparison } from './GearComparison'
import { canEquip, verdictForSlot } from '@shared/gear-comparison'
import { copiedStack, priceName, priceTarget } from '@shared/price'
import { canPlanCraft, inspectionQuote, variantRange } from '@r/lib/inspection'
import { lootLeague, SESSION_LOOT_LIMIT, type SessionLootDrop } from '@shared/session-loot'
import { useRates } from '@r/lib/quotes'
import { Art } from '@r/components/Art'
import { PricePanel } from '@r/components/PricePanel'
import { ComparisonSummary, RecentOffers } from '@r/components/Comparables'
import {
  GEAR_SLOT_LABELS,
  type BubblePayload,
  type GemAdvice,
  type GearSlotKey,
  type ItemVerdict,
  type ParsedSkillGem,
  type ParsedSupportGem,
  type ParsedUncutGem,
  type SkillStep,
  type WaystoneVerdict
} from '@shared/poe2-types'
import {
  attrLabel,
  countSupportOccurrencesInStep,
  poe2,
  rarityColor,
  resolveOverlayBuildMeta,
  romanTier,
  toggleStepGemCheckedSynced,
  useAppState
} from '@r/lib/bridge'

const WAYSTONE_RISK_LABEL = {
  avoid: 'AVOID',
  caution: 'CAUTION',
  safe: 'SAFE TO RUN'
} as const

const WAYSTONE_SOURCE_LABEL = {
  build: 'BUILD',
  ee2: 'EE2',
  general: 'MAP'
} as const

function findGroupMatch(
  step: SkillStep | undefined,
  skillIdOrName: string | undefined
): { groupIndex: number; groupId: string } | undefined {
  if (!step || !skillIdOrName) return undefined
  const needle = skillIdOrName.trim().toLowerCase()
  for (let i = 0; i < step.groups.length; i++) {
    const g = step.groups[i]
    if (
      g.active.id.trim().toLowerCase() === needle ||
      g.active.name.trim().toLowerCase() === needle
    ) {
      return { groupIndex: i, groupId: g.id }
    }
  }
  return undefined
}

function invalidStack(item: NonNullable<BubblePayload['copied']>) {
  return /^[ \t]*Stack Size:/im.test(item.raw) && !copiedStack(item)
}

/** Only an interactive copy can log a drop. Keep unit conversions on the quoted board. */
export function bubbleLootDrop(payload: BubblePayload, league: string, now = Date.now()) {
  const { copied, price } = payload
  if (payload.source === 'hover' || payload.source === 'paste' ||
      price?.status === 'loading' || (price && price.league !== league)) return null
  const quote = inspectionQuote(price, league, now, copied?.name ?? (payload.kind === 'inlay' ? payload.hint.name : price?.name))
  const equipment = payload.kind === 'equipment' ? payload.verdict.item :
    copied?.kind === 'equipment' ? copied : undefined
  const rare = equipment?.rarity === 'rare'
  if (!quote && !rare && equipment?.rarity !== 'unique' && copied?.kind !== 'currency') return null
  if (copied?.kind === 'currency' && !priceTarget(copied)) return null
  const name = (rare ? [equipment.name, equipment.baseType].filter(Boolean).join(' · ')
    : equipment ? equipment.name || equipment.baseType
    : copied ? priceName(copied) : payload.kind === 'inlay' ? payload.hint.name : price?.name)?.trim()
  if (!name) return null
  if (copied && invalidStack(copied)) return null
  const count = (copied && copiedStack(copied)) ?? price?.stack ?? 1
  if (!Number.isSafeInteger(count) || count < 1 || count > 100_000) return null

  let unitPriceEx: number | undefined
  if (!rare && price && quote && !variantRange(price)) {
    const ex = quote.unit === 'exalted' ? quote : price.equivalents?.find((r) => r.unit === 'exalted')
    if (ex && ex.low === ex.high && ex.low > 0 && Number.isFinite(ex.low)) unitPriceEx = ex.low
  }
  return { name, count, unitPriceEx }
}

function LogDropButton({ payload, league, drops }: {
  payload: BubblePayload
  league: string
  drops: SessionLootDrop[]
}) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'saved' | 'failed'>('idle')
  if (!bubbleLootDrop(payload, league)) return null
  const full = drops.length >= SESSION_LOOT_LIMIT
  const log = async () => {
    const drop = bubbleLootDrop(payload, league)
    if (!drop || full || status === 'pending' || status === 'saved') return
    setStatus('pending')
    try {
      const next = await poe2.invoke('journey:logDrop', drop.name, drop.count, drop.unitPriceEx)
      const added = next.at(-1)
      setStatus(added && !drops.some((prior) => prior.id === added.id) ? 'saved' : 'failed')
    } catch {
      setStatus('failed')
    }
  }
  return (
    <>
      <button
        type="button"
        className={`btn btn-sm ${status === 'saved' ? 'btn-equipped' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        disabled={full || status === 'pending' || status === 'saved'}
        onClick={log}
        title="Log this drop in Journey"
      >
        {status === 'saved' ? 'Logged ✓' : full ? 'Loot log full' : status === 'pending' ? 'Saving…' : '+ Log drop'}
      </button>
      {status === 'failed' && <span role="alert">Couldn’t log drop. Check Journey.</span>}
    </>
  )
}

export function Bubble() {
  const appState = useAppState()
  const [payload, setPayload] = useState<BubblePayload | null>(null)
  const {data: rates} = useRates(payload?.price?.league ?? '', !!payload?.price?.league && payload.source !== 'hover' &&
    !!appState?.settings.inlay.prices && (payload.kind === 'inlay' || payload.copied?.kind === 'equipment'))
  const hasDirectUpdateRef = useRef(false)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 })

  // Subscribe to live bubble updates from main
  useEffect(() => {
    const off = poe2.on('bubble:update', (next) => {
      hasDirectUpdateRef.current = true
      setPayload(next)
    })
    return off
  }, [])

  // Seed initial bubble if window opened while a bubble was already active
  useEffect(() => {
    if (!hasDirectUpdateRef.current && appState) {
      setPayload(appState.bubble ?? null)
    }
  }, [appState])

  // Sync Wraeclast accent theme & reduced-motion preference
  useEffect(() => {
    if (!appState) return
    const root = document.documentElement
    root.setAttribute('data-accent', appState.settings.accent)
    root.setAttribute('data-reduce-motion', appState.settings.reduceMotion ? 'true' : 'false')
  }, [appState?.settings.accent, appState?.settings.reduceMotion])

  // Reset equip button confirmation when a new bubble arrives
  useEffect(() => {
    lastSizeRef.current = { w: 0, h: 0 }
  }, [payload?.id])

  // Report measured size via ResizeObserver to BubbleWindow
  useEffect(() => {
    const el = frameRef.current
    if (!el || !payload) return

    const report = (): void => {
      const rect = el.getBoundingClientRect()
      const w = Math.ceil(rect.width)
      const h = Math.ceil(Math.max(rect.height, el.offsetHeight))
      if (w <= 0 || h <= 0) return
      if (lastSizeRef.current.w === w && lastSizeRef.current.h === h) return
      lastSizeRef.current = { w, h }
      void poe2.invoke('bubble:size', w, h)
    }

    report()
    const ro = new ResizeObserver(report)
    ro.observe(el)
    return () => ro.disconnect()
  }, [payload])

  const guideKey =
    appState?.companion.guideKey ?? appState?.following?.key ?? appState?.activeKey

  const buildMeta = useMemo(
    () =>
      resolveOverlayBuildMeta(
        appState?.library ?? [],
        appState?.following,
        guideKey,
        appState?.companion.variantName,
        appState?.character.ascendancy
      ),
    [
      appState?.library,
      appState?.following,
      appState?.character.ascendancy,
      appState?.companion.variantName,
      guideKey
    ]
  )

  const activeStep = appState?.companion.skillStep
  const checkedGems = buildMeta.entry?.checkedGems ?? appState?.companion.checkedGems ?? {}

  const handleToggleGem = (
    gemId: string,
    nextChecked: boolean,
    isSupport: boolean,
    skillIdOrName?: string
  ): void => {
    if (!guideKey || !gemId) return
    const match = findGroupMatch(activeStep, skillIdOrName)
    const perGroup =
      Boolean(match) &&
      isSupport &&
      countSupportOccurrencesInStep(activeStep, gemId) > 1

    toggleStepGemCheckedSynced(
      guideKey,
      checkedGems,
      activeStep,
      {
        variantIndex: buildMeta.variantIndex,
        ...(activeStep && match
          ? {
              stepIndex: activeStep.index,
              groupIndex: match.groupIndex,
              groupId: match.groupId
            }
          : {}),
        gemId
      },
      nextChecked,
      perGroup
    )
  }

  if (!payload) return null

  const sourceTag =
    payload.source === 'hover' ? 'Smart hover' : payload.source === 'ee2-ctrl-d' ? 'EE2 Sidecar · Ctrl+D' : 'Inspect · Ctrl+C'
  const inlayTone = payload.kind === 'inlay' ? payload.hint.tone : undefined


  const league = appState ? lootLeague(appState) : payload.price?.league
  const prices = appState?.settings.inlay.prices ?? true
  const market = {
    payload,
    league,
    enabled: prices,
    stream: !!appState?.game.cloud,
    log: appState && payload.source !== 'hover' && (
      <LogDropButton payload={payload} league={lootLeague(appState)} drops={appState.sessionLoot ?? []} />
    ),
    evidence: payload.source !== 'hover' && payload.price && payload.price.league === league && (
      <>
        <RecentOffers check={payload} history={appState?.recentChecks ?? []} snapshot={prices ? rates : undefined} />
        <ComparisonSummary check={payload} league={payload.price.league} />
      </>
    )
  }
  return (
    <div ref={frameRef} key={payload.id} className={`bubble-frame side-${payload.side} kind-${payload.kind}${inlayTone ? ` tone-${inlayTone}` : ''}`}
      onMouseEnter={()=>{if(payload.source!=='hover')void poe2.invoke('checks:hold',payload.id,true)}}
      onMouseLeave={()=>{if(payload.source!=='hover')void poe2.invoke('checks:hold',payload.id,false)}}>
      {/* Subtle Top Source Tag + Close */}
      <div className="bubble-topbar">
        <span className={`bubble-source-tag ${payload.source === 'ee2-ctrl-d' ? 'ee2' : ''}`}>
          <span className="bubble-source-diamond" aria-hidden="true">
            ◆
          </span>
          {sourceTag}
        </span>

        {payload.source==='hover' ? <span className="hover-dismiss">Move to dismiss</span> : <button
          type="button"
          className="overlay-close-btn sm"
          onClick={() => void poe2.invoke('dismissBubble')}
          title="Dismiss Sidecar"
          aria-label="Dismiss Sidecar"
        >
          ×
        </button>}
      </div>

      {payload.kind === 'inlay' && payload.hint.field && <FieldCard hint={payload.hint}/>}
      {payload.kind==='inlay' && !payload.hint.field && <div className={`glance${inlayTone ? ` tone-${inlayTone}` : ''}`}>
        <div className="art-heading">
          <Art icon={payload.hint.icon} name={payload.hint.name} size={39} gear={!!payload.price}/>
          <div>
            <small className={inlayTone ? `glance-badge tone-${inlayTone}` : undefined}>{payload.hint.caption}</small>
            <strong>{payload.hint.name}</strong>
          </div>
        </div>
        {payload.hint.links?.map((link,i)=><div className="glance-link" key={i}>
          <span className="num">{link.socket}</span><Art icon={link.icon} name={link.name} size={24}/>{link.name}
        </div>)}
        {payload.hint.detail && <div className="glance-detail">{payload.hint.detail}</div>}
        {payload.hint.readQuality && <small className="glance-quality">{payload.hint.readQuality}</small>}
      </div>}
      {payload.source === 'hover'
        ? prices && payload.price && <PriceLine price={payload.price} league={league} itemName={payload.hint.name} />
        : payload.kind === 'inlay' && <CopiedPrice {...market} />}
      {payload.kind === 'equipment' && (
        <EquipmentBubbleBody
          icon={payload.icon}
          market={market}
          verdict={payload.verdict}
          checkId={payload.id}
          onViewSlot={
            guideKey
              ? (slot) => void poe2.invoke('openBuildSection', guideKey, 'gear', buildMeta.variantIndex,slot?{kind:'gear',slot}:undefined)
              : undefined
          }
        />
      )}

      {payload.kind === 'gem' && (
        <GemBubbleBody
          entry={payload.entry}
          advice={payload.advice}
          canToggle={Boolean(guideKey)}
          onToggleGem={handleToggleGem}
          onOpenSkills={
            guideKey
              ? () => void poe2.invoke('openBuildSection', guideKey, 'skills', buildMeta.variantIndex)
              : undefined
          }
        />
      )}

      {payload.kind === 'waystone' && <WaystoneBubbleBody verdict={payload.verdict} />}
      {(payload.kind === 'waystone' || payload.kind === 'gem') && <CopiedPrice {...market} />}
    </div>
  )
}

/* ================================================================== */
/* Equipment Verdict Body                                              */
/* ================================================================== */

export function PriceLine({ price, league, itemName }: {
  price: NonNullable<BubblePayload['price']>
  league?: string
  itemName?: string
}) {
  return <PricePanel price={price} league={league} itemName={itemName} hover />
}

interface CopiedPriceProps {
  payload: BubblePayload
  league?: string
  enabled?: boolean
  stream?: boolean
  log?: ReactNode
  evidence?: ReactNode
  actions?: ReactNode
}

function OpenTrade({ id }: { id: string }) {
  return (
    <button type="button" className="btn btn-sm btn-primary" onClick={() => void poe2.invoke('checks:open', id)}
      title="Compare player listings in the Trade desk">
      Compare listings
    </button>
  )
}

export function CopiedPrice({ payload, league, enabled, stream, log, evidence, actions }: CopiedPriceProps) {
  if (payload.source === 'hover') return null
  const { price, copied } = payload
  if (!price && payload.kind !== 'equipment') return null
  const controls = (
    <div className="inspect-actions">
      <OpenTrade id={payload.id} />
      {copied?.kind === 'currency' && priceTarget(copied) && !invalidStack(copied) && (
        <button type="button" className="btn btn-sm" onClick={() => void poe2.invoke('checks:exchange', payload.id)}>
          Calculate exchange
        </button>
      )}
      {payload.kind === 'inlay' && copied?.kind === 'equipment' && canPlanCraft(copied) && (
        <CraftButton id={payload.id} />
      )}
      {actions}
      {log}
    </div>
  )
  if (!price) return controls
  return (
    <PricePanel price={price} league={league} compact enabled={enabled} stream={stream}
      itemName={copied?.name ?? (payload.kind === 'inlay' ? payload.hint.name : price.name)}
      pasted={payload.source === 'paste'} actions={controls}>
      {evidence}
    </PricePanel>
  )
}

function CraftButton({ id }: { id: string }) {
  return (
    <button type="button" className="btn btn-sm" onClick={() => void poe2.invoke('checks:craft', id)}>
      Craft Studio
    </button>
  )
}

interface EquipmentBubbleProps {
  icon?: string
  verdict: ItemVerdict
  checkId: string
  market?: CopiedPriceProps
  onViewSlot?: (slot?: GearSlotKey) => void
}

export function EquipmentBubbleBody({ icon, verdict: original, checkId, market, onViewSlot }: EquipmentBubbleProps) {
  const [slot, setSlot] = useState<GearSlotKey>()
  const [equipped, setEquipped] = useState<GearSlotKey>()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const verdict = verdictForSlot(original, slot)
  const { item } = verdict
  const allowed = !!verdict.slot && canEquip(original, slot ?? verdict.slot)
  const onEquip = async () => {
    if (!verdict.slot || pending || equipped || !allowed) return
    setPending(true)
    setFailed(false)
    try {
      await poe2.invoke('equipCopiedItem', verdict.slot, checkId)
      setEquipped(verdict.slot)
      setSlot(verdict.slot)
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }
  const name = item.name || item.baseType
  const showBase = item.baseType && item.baseType.trim().toLowerCase() !== name.trim().toLowerCase()
  const actions = (
    <>
      {canPlanCraft(item) && <CraftButton id={checkId} />}
      {verdict.slot && (
        <button
          type="button"
          className={'btn btn-sm' + (equipped ? ' btn-equipped' : '')}
          title="Save this item for local comparisons. Your in-game gear stays unchanged."
          disabled={pending || !!equipped || !allowed}
          onClick={onEquip}
        >
          {equipped ? 'Saved to ' + GEAR_SLOT_LABELS[equipped] + ' ✓' : pending ? 'Saving…'
            : allowed ? 'Save to My Gear' : 'Cannot equip'}
        </button>
      )}
      {onViewSlot && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onViewSlot(verdict.slot)}>
          {verdict.slot ? 'View Slot' : 'View Gear'}
        </button>
      )}
      {failed && <span role="alert" className="bubble-warning-row">Couldn’t save gear. Try again.</span>}
    </>
  )
  return (
    <div className="bubble-body inspect-equipment">
      <div className="inspect-identity">
        <Art gear icon={icon} name={name} size={42} />
        <div>
          <div className="bubble-item-name" style={{ color: rarityColor(item.rarity) }}>{name}</div>
          <div className="inspect-meta num">
            <span>{item.rarity}</span>
            {showBase && <span>{item.baseType}</span>}
            {item.ilvl !== undefined && <span>iLvl {item.ilvl}</span>}
            {item.sockets > 0 && <span>{item.sockets}S</span>}
            {item.weaponDps && <span>{Math.round(item.weaponDps.total)} DPS</span>}
            {item.corrupted && <span className="text-corrupted">Corrupted</span>}
          </div>
        </div>
      </div>
      <GearComparison verdict={original} slot={slot} onSlotChange={setSlot}>
        {market ? <CopiedPrice {...market} actions={actions} /> : (
          <div className="inspect-actions"><OpenTrade id={checkId} />{actions}</div>
        )}
      </GearComparison>
    </div>
  )
}

/* ================================================================== */
/* Skill / Support / Uncut Gem Advisor Body                            */
/* ================================================================== */

interface GemBubbleProps {
  entry: ParsedSkillGem | ParsedSupportGem | ParsedUncutGem
  advice: GemAdvice
  canToggle: boolean
  onToggleGem: (
    gemId: string,
    nextChecked: boolean,
    isSupport: boolean,
    skillIdOrName?: string
  ) => void
  onOpenSkills?: () => void
}

function GemBubbleBody({
  entry,
  advice,
  canToggle,
  onToggleGem,
  onOpenSkills
}: GemBubbleProps) {
  if (entry.kind === 'uncut_gem') {
    const uncutHeaderTitle =
      entry.uncutKind === 'support'
        ? `Uncut Support Gem · Tier ${romanTier(entry.level as 1 | 2 | 3) || entry.level}`
        : entry.uncutKind === 'spirit'
          ? `Uncut Spirit Gem · Lv ${entry.level}`
          : `Uncut Skill Gem · Lv ${entry.level}`

    const recs = advice.uncutRecommendations ?? []

    return (
      <div className="bubble-body">
        <div className="bubble-gem-header uncut">
          <div className="bubble-gem-header-top">
            <span className="bubble-gem-title">{uncutHeaderTitle}</span>
            <span className="bubble-cut-badge">Cut This Next</span>
          </div>
          {advice.subheadline && <div className="bubble-gem-sub">{advice.subheadline}</div>}
        </div>

        {recs.length === 0 ? (
          <div className="bubble-gem-empty">
            <div className="bubble-gem-empty-title">{advice.headline}</div>
            {advice.stepName && (
              <div className="bubble-gem-empty-sub">Active step: {advice.stepName}</div>
            )}
          </div>
        ) : (
          <div className="bubble-uncut-list">
            {recs.slice(0, 6).map((rec, idx) => {
              const badgeLabel = rec.checked
                ? 'DONE'
                : rec.priority === 'primary'
                  ? 'PRIMARY'
                  : rec.priority === 'secondary'
                    ? 'NEXT'
                    : 'LATER'
              const badgeClass = rec.checked
                ? 'done'
                : rec.priority === 'primary'
                  ? 'primary'
                  : rec.priority === 'secondary'
                    ? 'next'
                    : 'later'
              const tierRoman = rec.kind === 'support' ? romanTier(rec.tier) : ''
              const attr = attrLabel(rec.attribute)

              return (
                <div
                  key={`${rec.gemId}-${rec.targetSkill ?? idx}`}
                  className={`bubble-uncut-card attr-${rec.attribute ?? 'none'} ${
                    rec.checked ? 'checked' : rec.priority === 'primary' ? 'primary' : ''
                  }`}
                >
                  <div className="bubble-uncut-top">
                    <span className="bubble-uncut-left">
                      <span className={`bubble-priority-badge ${badgeClass}`}>{badgeLabel}</span>
                      <Art icon={rec.icon} name={rec.name} size={22}/>
                      <span className="bubble-uncut-name">{rec.name}</span>
                    </span>
                    <span className="bubble-uncut-right">
                      {tierRoman && <span className="comp-tier-tag">{tierRoman}</span>}
                      {attr && (
                        <span className={`comp-attr-pill attr-${rec.attribute}`}>{attr}</span>
                      )}
                      {canToggle && (
                        <button
                          type="button"
                          className={`bubble-tick-btn ${rec.checked ? 'checked' : ''}`}
                          onClick={() =>
                            onToggleGem(
                              rec.gemId,
                              !rec.checked,
                              rec.kind === 'support',
                              rec.targetSkill
                            )
                          }
                          title={
                            rec.checked
                              ? 'Checked — click to uncheck'
                              : 'Mark gem engraved / acquired'
                          }
                          aria-pressed={rec.checked}
                        >
                          {rec.checked ? '✓' : '○'}
                        </button>
                      )}
                    </span>
                  </div>

                  {rec.targetSkill && (
                    <div className="bubble-uncut-target">→ link to {rec.targetSkill}</div>
                  )}
                  <div className="bubble-uncut-reason">{rec.reason}</div>
                </div>
              )
            })}
            {recs.length > 6 && (
              <div className="bubble-gem-empty-sub num" style={{ textAlign: 'right' }}>
                +{recs.length - 6} more in Skills
              </div>
            )}
          </div>
        )}

        {onOpenSkills && (
          <div className="bubble-actions">
            <button type="button" className="btn btn-sm" onClick={onOpenSkills}>
              Open Skills
            </button>
          </div>
        )}
      </div>
    )
  }

  if (entry.kind === 'support_gem') {
    const usedBy = advice.usedBySkills ?? []
    const tierRoman = romanTier(entry.tier)

    return (
      <div className="bubble-body">
        <div className="bubble-gem-header">
          <div className="bubble-gem-header-top">
            <span className="bubble-gem-title">{entry.name}</span>
            <span className="bubble-gem-badges">
              {tierRoman && <span className="comp-tier-tag">Tier {tierRoman}</span>}
              {advice.stepName && <span className="bubble-step-tag">{advice.stepName}</span>}
            </span>
          </div>
          {advice.subheadline && <div className="bubble-gem-sub">{advice.subheadline}</div>}
        </div>

        {usedBy.length > 0 ? (
          <div className="bubble-support-users">
            {usedBy.map((u, idx) => (
              <div
                key={`${u.skillId}-${idx}`}
                className={`bubble-sup-row ${u.checked ? 'checked' : 'needed'}`}
              >
                <div className="bubble-sup-row-main">
                  <span className="bubble-sup-socket num">#{u.socketIndex}</span>
                  <span className="bubble-sup-name">{u.skillName}</span>
                  {u.weaponSet === 1 && <span className="comp-wset set-1">Set I</span>}
                  {u.weaponSet === 2 && <span className="comp-wset set-2">Set II</span>}
                </div>
                {canToggle && advice.gemId && (
                  <button
                    type="button"
                    className={`bubble-tick-btn ${u.checked ? 'checked' : ''}`}
                    onClick={() => onToggleGem(advice.gemId!, !u.checked, true, u.skillId)}
                    title={u.checked ? 'Checked — click to uncheck' : 'Click to mark socketed'}
                    aria-pressed={u.checked}
                  >
                    {u.checked ? '✓' : '○'}
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="bubble-not-used-banner">
            <span className="pill">Not used in active build</span>
            {advice.headline && <span className="bubble-not-used-note">{advice.headline}</span>}
          </div>
        )}

        {advice.warnings.length > 0 && (
          <div className="bubble-warnings">
            {advice.warnings.map((w, idx) => (
              <div key={idx} className="bubble-warning-row">
                ⚠ {w}
              </div>
            ))}
          </div>
        )}

        {onOpenSkills && (
          <div className="bubble-actions">
            <button type="button" className="btn btn-sm" onClick={onOpenSkills}>
              Open Skills
            </button>
          </div>
        )}
      </div>
    )
  }

  // Skill Gem (active / spirit / meta)
  const supports = advice.recommendedSupports ?? []

  return (
    <div className="bubble-body">
      <div className="bubble-gem-header">
        <div className="bubble-gem-header-top">
          <span className="bubble-gem-title">{advice.skillName || entry.name}</span>
          <span className="bubble-gem-badges">
            {advice.weaponSet === 1 && <span className="comp-wset set-1">Set I</span>}
            {advice.weaponSet === 2 && <span className="comp-wset set-2">Set II</span>}
            {advice.spiritCost !== undefined && advice.spiritCost > 0 && (
              <span className="pill pill-spirit num">{advice.spiritCost} Sp</span>
            )}
          </span>
        </div>
        <div className="bubble-gem-sub">{advice.subheadline || advice.headline}</div>
      </div>

      {supports.length > 0 ? (
        <div className="bubble-rec-supports">
          <div className="bubble-section-label">Recommended Support Gems (1 → {supports.length})</div>
          {supports.map((sup) => {
            const tierRoman = romanTier(sup.tier)
            return (
              <div
                key={`${sup.id}-${sup.socketIndex}`}
                className={`bubble-sup-row ${sup.checked ? 'checked' : 'needed'} ${
                  sup.alsoUsedOn?.length ? 'duplicate' : ''
                }`}
              >
                <div className="bubble-sup-row-col">
                  <div className="bubble-sup-row-main">
                    <span className="bubble-sup-socket num">{sup.socketIndex}</span>
                    <Art icon={sup.icon} name={sup.name} size={24}/>
                    <span className="bubble-sup-name">{sup.name}</span>
                    {tierRoman && <span className="comp-tier-tag">{tierRoman}</span>}
                  </div>
                  {sup.alsoUsedOn && sup.alsoUsedOn.length > 0 && (
                    <div className="bubble-dup-callout">
                      ⚠ Also linked on: {sup.alsoUsedOn.join(', ')}
                    </div>
                  )}
                </div>

                {canToggle && (
                  <button
                    type="button"
                    className={`bubble-tick-btn ${sup.checked ? 'checked' : ''}`}
                    onClick={() =>
                      onToggleGem(
                        sup.id,
                        !sup.checked,
                        true,
                        advice.gemId ?? advice.skillName ?? entry.name
                      )
                    }
                    title={sup.checked ? 'Socketed — click to uncheck' : 'Click to mark socketed'}
                    aria-pressed={sup.checked}
                  >
                    {sup.checked ? '✓' : '○'}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="bubble-not-used-banner">
          <span className={`pill ${advice.inBuild ? 'pill-good' : ''}`}>
            {advice.inBuild ? 'In Active Build' : 'Not used in active build'}
          </span>
          <span className="bubble-not-used-note">{advice.headline}</span>
        </div>
      )}

      {advice.warnings.length > 0 && (
        <div className="bubble-warnings">
          {advice.warnings.map((w, idx) => (
            <div key={idx} className="bubble-warning-row">
              ⚠ {w}
            </div>
          ))}
        </div>
      )}

      {advice.note && <div className="bubble-note-box">{advice.note}</div>}

      {onOpenSkills && (
        <div className="bubble-actions">
          <button type="button" className="btn btn-sm" onClick={onOpenSkills}>
            Open Skills
          </button>
        </div>
      )}
    </div>
  )
}

/* ================================================================== */
/* Waystone Danger Check Body                                          */
/* ================================================================== */

function WaystoneBubbleBody({ verdict }: { verdict: WaystoneVerdict }) {
  const { waystone, flaggedMods } = verdict

  return (
    <div className="bubble-body">
      <div className={`bubble-waystone-header risk-${verdict.risk}`}>
        <span className={`bubble-risk-pill risk-${verdict.risk}`}>
          {WAYSTONE_RISK_LABEL[verdict.risk]}
        </span>
        <span className="bubble-waystone-tier num">Tier {waystone.tier}</span>
        <span className="bubble-safe-count num">
          {verdict.safeCount} safe mod{verdict.safeCount === 1 ? '' : 's'}
        </span>
      </div>

      <div className="bubble-item-head">
        <div className="bubble-item-name" style={{ color: rarityColor(waystone.rarity) }}>
          {waystone.name || waystone.baseType}
        </div>
        <div className="bubble-item-meta num">
          {waystone.waystoneDropChance !== undefined && (
            <span>+{waystone.waystoneDropChance}% Waystone Drop</span>
          )}
          {waystone.corrupted && <span className="text-corrupted">Corrupted</span>}
        </div>
      </div>

      {flaggedMods.length === 0 ? (
        <div className="bubble-waystone-safe">
          ✓ No dangerous modifiers flagged for your active build.
        </div>
      ) : (
        <div className="bubble-flagged-list">
          {flaggedMods.map((flag, idx) => (
            <div key={idx} className={`bubble-flag-row sev-${flag.severity}`}>
              <span className={`bubble-sev-dot sev-${flag.severity}`} aria-hidden="true" />
              <div className="bubble-flag-main">
                <div className="bubble-flag-top">
                  <span className={`bubble-src-pill src-${flag.source}`}>
                    {WAYSTONE_SOURCE_LABEL[flag.source]}
                  </span>
                  <span className="bubble-flag-mod">{flag.mod}</span>
                </div>
                <div className="bubble-flag-reason">{flag.reason}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
