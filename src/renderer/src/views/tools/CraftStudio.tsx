import { useMemo, useState } from 'react'
import type { AppState } from '@shared/types'
import type { ParsedEquipment, Poe2BuildSheet } from '@shared/poe2-types'
import { craftTemplate } from '@shared/craft-base'
import type { ReferenceCatalog } from '@shared/reference-types'
import { analyzeCraftItem, solveSocketGaps } from '@shared/craft-advisor'
import { formatCraftPrice } from '@shared/craft-prices'
import { Art } from '@r/components/Art'
import { useCraftPrices } from '@r/lib/craft-prices'
import { useRates } from '@r/lib/quotes'
import { rarityColor } from '@r/lib/bridge'
import { parsePoe2Clipboard } from '../../../../main/poe2/clipboard-parser'

export interface CraftStudioProps {
  checkId?: string
  state: AppState
  sheet: Poe2BuildSheet | null
  catalog: ReferenceCatalog
  league: string
  notify: (msg: string) => void
}

interface ItemOption {
  id: string
  label: string
  source: 'recent' | 'equipped' | 'build'
  item: ParsedEquipment
}

export function CraftStudio({ checkId, state, sheet, catalog, league, notify }: CraftStudioProps) {
  const pricesEnabled = state.settings.inlay.prices
  const curRates = useRates(league, pricesEnabled, 'Currency')
  const omenRates = useRates(league, pricesEnabled, 'Ritual')
  const essRates = useRates(league, pricesEnabled, 'Essences')

  const { mergedRates, unit, status, source } = useCraftPrices(league, pricesEnabled, curRates, omenRates, essRates)

  const options = useMemo<ItemOption[]>(() => {
    const list: ItemOption[] = []
    const seenIds = new Set<string>()

    // 1. Recent copied equipment from Ctrl+C / Ctrl+D
    for (const check of state.recentChecks ?? []) {
      const eq =
        check.kind === 'equipment'
          ? check.verdict.item
          : check.copied?.kind === 'equipment'
            ? check.copied
            : undefined
      if (!eq) continue
      const id = `recent:${check.id}`
      if (seenIds.has(id)) continue
      seenIds.add(id)
      list.push({
        id,
        source: 'recent',
        label: `${check.source==='paste'?'Pasted':'Copied'} · ${eq.name || eq.baseType} (${eq.rarity})`,
        item: eq
      })
    }

    // 2. Character's equipped items
    for (const [slot, eq] of Object.entries(state.character.equipped ?? {})) {
      if (!eq) continue
      list.push({
        id: `eq:${slot}`,
        source: 'equipped',
        label: `Equipped ${slot} · ${eq.name || eq.baseType}`,
        item: eq
      })
    }

    // 3. Build slot base templates
    if (sheet) {
      for (const gear of sheet.gear) {
        if ((!gear.baseType && !gear.name)||gear.slot === 'Flask1' || gear.slot === 'Flask2' || gear.slot.startsWith('Charm')) continue
        list.push({
          id: `build:${gear.slot}`,
          source: 'build',
          label: `${gear.rarity === 'unique' ? 'Unique' : 'Normal base'} · ${gear.slotLabel} · ${gear.baseType || gear.name}`,
          item: craftTemplate(gear)
        })
      }
    }

    return list
  }, [state.recentChecks, state.character.equipped, sheet])

  const [selectedId, setSelectedId] = useState<string>(checkId ? 'recent:' + checkId : '')
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [pastedItem, setPastedItem] = useState<ParsedEquipment | null>(null)
  const [pasteError, setPasteError] = useState('')

  const activeItem = useMemo<ParsedEquipment | null>(() => {
    if (pastedItem) return pastedItem
    if (selectedId) {
      const hit = options.find((o) => o.id === selectedId)
      if (hit) return hit.item
    }
    return options[0]?.item ?? null
  }, [pastedItem, selectedId, options])

  const plan = useMemo(
    () => (activeItem ? analyzeCraftItem(activeItem, sheet, catalog, mergedRates) : null),
    [activeItem, sheet, catalog, mergedRates]
  )

  const socketGaps = useMemo(
    () => solveSocketGaps(state.character, catalog.runes, sheet),
    [state.character, catalog.runes, sheet]
  )

  const handleParsePaste = (): void => {
    const trimmed = pasteText.trim()
    if (!trimmed) {
      setPasteError('Paste an item copied with Ctrl+C or Ctrl+Alt+C in Path of Exile 2.')
      return
    }
    const parsed = parsePoe2Clipboard(trimmed)
    if (!parsed || parsed.kind !== 'equipment') {
      setPasteError('Could not recognize a PoE 2 equipment item in that text.')
      return
    }
    setPasteError('')
    setPastedItem(parsed)
    setPasteOpen(false)
    notify(`Loaded ${parsed.name || parsed.baseType} into Craft Studio`)
  }

  return (
    <div className="tl-container">
      {/* Top Item Source Bar */}
      <section className="tl-panel">
        <div className="tl-panel-head">
          <span className="tl-panel-title">Item Workbench</span>
          <div className="tl-row">
            {pastedItem && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setPastedItem(null)
                  setPasteText('')
                }}
              >
                Use Recent Item
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${pasteOpen ? 'btn-primary' : ''}`}
              onClick={() => setPasteOpen((v) => !v)}
            >
              {pasteOpen ? 'Close Paste' : 'Paste Item Text'}
            </button>
          </div>
        </div>
        <div className="tl-panel-body">
          {options.length > 0 && !pastedItem && (
            <div className="tl-row">
              <select
                className="field-select"
                aria-label="Choose item to craft"
                style={{ flex: 1, minWidth: 200 }}
                value={options.some(o=>o.id===selectedId) ? selectedId : options[0]?.id || ''}
                onChange={(e) => {
                  setPastedItem(null)
                  setSelectedId(e.target.value)
                }}
              >
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {pasteOpen && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <textarea
                className="field-textarea"
                rows={5}
                placeholder="Hover an item in Path of Exile 2, press Ctrl+Alt+C (or Ctrl+C), and paste here…"
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
              />
              {pasteError && <div className="tl-warn-banner">{pasteError}</div>}
              <div className="tl-row">
                <button type="button" className="btn btn-primary btn-sm" onClick={handleParsePaste}>
                  Analyze Pasted Item
                </button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPasteText('')}>
                  Clear
                </button>
              </div>
            </div>
          )}

          {!plan ? (
            <div className="tl-muted">
              Copy any weapon, armour, or jewellery in Path of Exile 2 with <span className="kbd">Ctrl+Alt+C</span>{' '}
              (or paste item text above) to inspect open Prefix/Suffix slots and possible crafting options.
            </div>
          ) : (
            <>
              <div className="tl-row-between">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <strong style={{ color: rarityColor(plan.item.rarity), fontSize: '1.05rem' }}>
                    {plan.item.name}
                    {plan.item.baseType && plan.item.baseType !== plan.item.name ? ` · ${plan.item.baseType}` : ''}
                  </strong>
                  <span className="tl-muted">
                    {[
                      plan.item.itemClass,
                      plan.item.ilvl ? `iLvl ${plan.item.ilvl}` : '',
                      plan.item.quality ? `${plan.item.quality}% Qual` : '',
                      `${plan.item.sockets} Socket${plan.item.sockets === 1 ? '' : 's'}`,
                      plan.corrupted ? 'Corrupted' : ''
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <div className="tl-row">
                  {plan.matchedSlotLabel && (
                    <span className="pill pill-accent">
                      {plan.matchedSlotLabel}
                      {plan.targetName ? ` · ${plan.targetName}` : ''}
                    </span>
                  )}
                  <span className={`pill ${plan.affixPrecision === 'exact' ? 'pill-good' : 'pill-warn'}`}>
                    {plan.item.rarity==='normal' ? 'Normal base' : plan.item.rarity==='unique' ? 'Unique' : plan.affixPrecision === 'exact' ? 'Advanced copy' : 'Estimated slots'}
                  </span>
                </div>
              </div>

              {plan.tip && <div className="tl-tip">{plan.tip}</div>}

              {/* Visual Prefix / Suffix Affix Slot Breakdown (hidden for Normal/Unique) */}
              {(plan.maxPrefixes > 0 || plan.maxSuffixes > 0) && (
                <div className="tl-affix-grid">
                  <div className="tl-affix-col">
                    <div className="tl-affix-col-head">
                      <span>Prefixes</span>
                      <span>
                        {plan.prefixes.length} / {plan.maxPrefixes} ({plan.openPrefixes} open)
                      </span>
                    </div>
                    {plan.prefixes.map((affix, idx) => (
                      <div
                        key={`p-${idx}`}
                        className={`tl-affix-slot ${affix.matchesPriority ? 'matched' : ''} ${affix.fractured ? 'fractured' : ''}`}
                      >
                        <span>
                          {affix.matchesPriority ? '✓ ' : ''}
                          {affix.text}
                        </span>
                        {affix.tier !== undefined && <span className="tl-tier-badge">T{affix.tier}</span>}
                        {affix.fractured && <span className="tl-tier-badge">Frac</span>}
                      </div>
                    ))}
                    {Array.from({ length: plan.openPrefixes }).map((_, i) => (
                      <div key={`p-open-${i}`} className="tl-affix-slot open">
                        <span>[ Open Prefix ]</span>
                      </div>
                    ))}
                  </div>

                  <div className="tl-affix-col">
                    <div className="tl-affix-col-head">
                      <span>Suffixes</span>
                      <span>
                        {plan.suffixes.length} / {plan.maxSuffixes} ({plan.openSuffixes} open)
                      </span>
                    </div>
                    {plan.suffixes.map((affix, idx) => (
                      <div
                        key={`s-${idx}`}
                        className={`tl-affix-slot ${affix.matchesPriority ? 'matched' : ''} ${affix.fractured ? 'fractured' : ''}`}
                      >
                        <span>
                          {affix.matchesPriority ? '✓ ' : ''}
                          {affix.text}
                        </span>
                        {affix.tier !== undefined && <span className="tl-tier-badge">T{affix.tier}</span>}
                        {affix.fractured && <span className="tl-tier-badge">Frac</span>}
                      </div>
                    ))}
                    {Array.from({ length: plan.openSuffixes }).map((_, i) => (
                      <div key={`s-open-${i}`} className="tl-affix-slot open">
                        <span>[ Open Suffix ]</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Build Priority Checklist */}
              {(plan.matchedPriorities.length > 0 || plan.missingPriorities.length > 0) && (
                <div className="tl-row" style={{ gap: 6 }}>
                  {plan.matchedPriorities.map((p) => (
                    <span key={`hit-${p.id}-${p.rank}`} className="pill pill-good">
                      ✓ {p.label}
                    </span>
                  ))}
                  {plan.missingPriorities.map((p) => (
                    <span key={`miss-${p.id}-${p.rank}`} className={`pill ${p.required ? 'pill-bad' : 'pill-warn'}`}>
                      ✕ {p.label}
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Ranked Crafting options + Rune/Soul Core Gap Solver */}
      <div className="tl-grid-2">
        <section className="tl-panel">
          <div className="tl-panel-head">
            <span className="tl-panel-title">Next Crafting Steps</span>
            <span className="tl-muted" title={source}>{league} · {status}</span>
          </div>
          <div className="tl-panel-body">
            {!plan || plan.steps.length === 0 ? (
              <div className="tl-muted">Select or paste an item above to see available options.</div>
            ) : (
              <div className="tl-step-list">
                <small className="tl-muted">Choose one option. Copy the updated item again after each craft.</small>
                {plan.steps.map((step) => (
                  <div key={step.id} className={`tl-step-card risk-${step.risk}`}>
                    <div className="tl-row-between">
                      <span className="tl-step-title">
                        {step.title}
                      </span>
                      <div className="tl-row" style={{ gap: 5 }}>
                        {step.estimatedCost !== undefined ? (
                          <span className="tl-cost-pill" title={source + ' · One of each listed ingredient per use'}>
                            ~{formatCraftPrice(step.estimatedCost, unit)} / use
                          </span>
                        ) : pricesEnabled && step.currency !== 'None' ? (
                          <span className="tl-muted" title="A current price is needed for every ingredient">Unpriced</span>
                        ) : null}
                        <span
                          className={`pill ${
                            step.risk === 'safe' ? 'pill-good' : step.risk === 'medium' ? 'pill-warn' : 'pill-bad'
                          }`}
                        >
                          {step.risk === 'safe' ? 'LOW RISK' : step.risk.toUpperCase()}
                        </span>
                      </div>
                    </div>
                    <div className="tl-row" style={{ gap: 5 }}>
                      {step.currency !== 'None' && <span className="pill pill-accent">{step.currency}</span>}
                      {step.omen && <span className="pill pill-anoint">{step.omen}</span>}
                      {step.essence && step.essence !== step.currency && (
                        <span className="pill pill-spirit">{step.essence}</span>
                      )}
                    </div>
                    <div className="tl-step-reason">{step.reason}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="tl-panel">
          <div className="tl-panel-head">
            <span className="tl-panel-title">Rune &amp; Soul Core Gap Solver</span>
            <span className="tl-muted">
              Lvl {state.character.level} · F:{state.character.resistances.fire}% C:{state.character.resistances.cold}% L:
              {state.character.resistances.lightning}%
            </span>
          </div>
          <div className="tl-panel-body">
            {socketGaps.length === 0 ? (
              <div className="tl-step-card risk-safe">
                <span className="tl-step-title">No matching socket upgrades</span>
                <span className="tl-step-reason">
                  Check your saved totals, equipment and available sockets. Some gaps have no matching fixed bonus in the catalog.
                </span>
              </div>
            ) : (
              <div className="tl-step-list">
                <small className="tl-muted">Each suggestion covers one stat. Check your free sockets and any shared limits before combining them.</small>
                {socketGaps.map((gap) => (
                  <div key={gap.stat} className={`tl-gap-card sev-${gap.severity}`}>
                    <Art icon={gap.rune.icon} name={gap.rune.name} size={32} gear />
                    <div className="tl-gap-info">
                      <div className="tl-row-between">
                        <strong style={{ color: 'var(--ink-bright)', fontSize: '0.92rem' }}>
                          {gap.stat} ({gap.current} / {gap.target})
                        </strong>
                        <span className={`pill ${gap.severity === 'critical' ? 'pill-bad' : 'pill-warn'}`}>
                          +{gap.deficit} needed
                        </span>
                      </div>
                      <div className="tl-row" style={{ gap: 6 }}>
                        <span style={{ color: 'var(--bronze-sheen)', fontWeight: 600, fontSize: '0.88rem' }}>
                          {gap.rune.name}
                        </span>
                        <span className="pill">{gap.recommendedSlot}</span>
                        <span className="pill pill-accent">
                          ×{gap.socketsNeeded} socket{gap.socketsNeeded === 1 ? '' : 's'}
                        </span>
                      </div>
                      <span className="tl-muted">{gap.effectLine}</span>
                      {gap.rune.limit && <span className="tl-muted">Limit {gap.rune.limit.count} · {gap.rune.limit.group}</span>}
                      {!!gap.remaining && <span className="tl-warn-banner">Still need {gap.remaining} {gap.stat} from another source.</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
