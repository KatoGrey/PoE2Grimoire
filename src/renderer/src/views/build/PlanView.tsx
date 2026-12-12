import { useEffect, useMemo, useState } from 'react'
import {
  GEAR_SLOT_LABELS,
  type GearSlotKey,
  type Poe2BuildSheet,
  type VariantDiff
} from '@shared/poe2-types'
import type { Character, LibraryEntry } from '@shared/types'
import { gearChecked } from '@shared/gear-progress'
import {
  attrColor,
  getSheetGemCheckStatus,
  poe2,
  rarityColor,
  romanTier,
  selectSkillStepIndexForLevel,
  toggleSheetGemCheckedSynced
} from '@r/lib/bridge'

interface PlanViewProps {
  entry: LibraryEntry
  sheet: Poe2BuildSheet
  character: Character
}

export function PlanView({ entry, sheet, character }: PlanViewProps) {
  const [hideChecked, setHideChecked] = useState(false)
  const [fromVar, setFromVar] = useState<number>(sheet.variants[0]?.index ?? 0)
  const [toVar, setToVar] = useState<number>(
    sheet.variants[Math.min(1, Math.max(0, sheet.variants.length - 1))]?.index ?? 0
  )
  const [diff, setDiff] = useState<VariantDiff | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)

  useEffect(() => {
    if (sheet.variants.length >= 2) {
      setFromVar(sheet.variants[0].index)
      setToVar(sheet.variants[sheet.variants.length - 1].index)
    }
  }, [entry.key, sheet.variants.length])

  useEffect(() => {
    if (sheet.variants.length < 2 || fromVar === toVar) {
      setDiff(null)
      return
    }
    let alive = true
    setDiffLoading(true)
    void poe2
      .invoke('build:diff', entry.key, fromVar, toVar)
      .then((res) => {
        if (alive) {
          setDiff(res)
          setDiffLoading(false)
        }
      })
      .catch(() => {
        if (alive) setDiffLoading(false)
      })
    return () => {
      alive = false
    }
  }, [entry.key, fromVar, toVar, sheet.variants.length])

  const shop = sheet.shoppingList

  const supportsByTier = useMemo(() => {
    const groups: Record<1 | 2 | 3, typeof shop.uncutSupportGems> = { 1: [], 2: [], 3: [] }
    for (const s of shop.uncutSupportGems) {
      groups[s.tier].push(s)
    }
    return groups
  }, [shop.uncutSupportGems])

  const equippedEntries = useMemo(() => {
    const slots = Object.keys(character.equipped) as GearSlotKey[]
    return slots
      .map((slot) => ({
        slot,
        equipped: character.equipped[slot]!,
        target: sheet.gear.find((g) => g.slot === slot)
      }))
      .filter((x) => Boolean(x.equipped))
  }, [character.equipped, sheet.gear])

  const preferredStepIndex = useMemo(() => {
    if (sheet.skillSteps.length === 0) return undefined
    const idx =
      entry.skillStep !== undefined && entry.skillStep >= 0 && entry.skillStep < sheet.skillSteps.length
        ? entry.skillStep
        : selectSkillStepIndexForLevel(sheet.skillSteps, character.level)
    return sheet.skillSteps[idx]?.index
  }, [sheet.skillSteps, entry.skillStep, character.level])

  const gemStatus = (gemId: string) =>
    getSheetGemCheckStatus(entry.checkedGems, sheet, gemId, preferredStepIndex)

  const toggleGem = (gemId: string, next: boolean): void => {
    toggleSheetGemCheckedSynced(entry.key, entry.checkedGems, sheet, gemId, next)
  }

  return (
    <div className="plan-view">
      {/* 1. Uncut Gem Shopping List */}
      <section className="plan-section">
        <div className="plan-section-head">
          <span className="poe-card-title">Uncut Gem Shopping List</span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8em', color: 'var(--ink-dim)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              className="poe-check"
              checked={hideChecked}
              onChange={(e) => setHideChecked(e.target.checked)}
            />
            Hide Checked
          </label>
        </div>

        <div className="plan-section-body">
          {/* Uncut Skill Gems */}
          <div>
            <div style={{ fontSize: '0.78em', color: 'var(--bronze-gilt)', marginBottom: 4, fontWeight: 600 }}>
              Uncut Skill Gems ({shop.uncutSkillGems.length})
            </div>
            {shop.uncutSkillGems.length === 0 ? (
              <div style={{ fontSize: '0.82em', color: 'var(--ink-muted)' }}>No active skill gems listed.</div>
            ) : (
              <div className="shop-list">
                {shop.uncutSkillGems.map((g) => {
                  const status = gemStatus(g.gemId)
                  const done = status.checked
                  if (hideChecked && done) return null
                  return (
                    <label key={g.gemId} className={`shop-row ${done ? 'done' : ''}`} style={{ cursor: 'pointer' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          className="poe-check"
                          checked={done}
                          onChange={(e) => toggleGem(g.gemId, e.target.checked)}
                        />
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: attrColor(g.attribute),
                            display: 'inline-block'
                          }}
                        />
                        <span className="shop-row-name" style={{ color: 'var(--ink-bright)', fontWeight: 500 }}>
                          {g.name}
                        </span>
                      </span>
                      <span className="pill num">
                        Uncut Lv {g.uncutLevel}
                        {g.usedInStep ? ` · ${g.usedInStep}` : ''}
                      </span>
                    </label>
                  )
                })}
              </div>
            )}
          </div>

          {/* Uncut Spirit Gems */}
          {shop.uncutSpiritGems.length > 0 && (
            <div>
              <div style={{ fontSize: '0.78em', color: 'var(--spirit)', marginBottom: 4, fontWeight: 600 }}>
                Uncut Spirit Gems ({shop.uncutSpiritGems.length})
              </div>
              <div className="shop-list">
                {shop.uncutSpiritGems.map((g) => {
                  const status = gemStatus(g.gemId)
                  const done = status.checked
                  if (hideChecked && done) return null
                  return (
                    <label key={g.gemId} className={`shop-row ${done ? 'done' : ''}`} style={{ cursor: 'pointer' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="checkbox"
                          className="poe-check"
                          checked={done}
                          onChange={(e) => toggleGem(g.gemId, e.target.checked)}
                        />
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: attrColor(g.attribute),
                            display: 'inline-block'
                          }}
                        />
                        <span className="shop-row-name" style={{ color: 'var(--ink-bright)', fontWeight: 500 }}>
                          {g.name}
                        </span>
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        {g.spiritCost !== undefined && g.spiritCost > 0 && (
                          <span className="pill pill-spirit num">{g.spiritCost} Spirit</span>
                        )}
                        <span className="pill num">Uncut Lv {g.uncutLevel}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}

          {/* Uncut Support Gems grouped by Tier I / II / III */}
          {([1, 2, 3] as const).map((tier) => {
            const list = supportsByTier[tier]
            if (list.length === 0) return null
            return (
              <div key={tier}>
                <div style={{ fontSize: '0.78em', color: 'var(--bronze-gilt)', marginBottom: 4, fontWeight: 600 }}>
                  Uncut Support Gems — Tier {romanTier(tier)} ({list.length})
                </div>
                <div className="shop-list">
                  {list.map((g) => {
                    const status = gemStatus(g.gemId)
                    const done = status.checked
                    if (hideChecked && done) return null
                    return (
                      <label key={g.gemId} className={`shop-row ${done ? 'done' : ''}`} style={{ cursor: 'pointer' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                          <input
                            type="checkbox"
                            className="poe-check"
                            checked={done}
                            onChange={(e) => toggleGem(g.gemId, e.target.checked)}
                          />
                          <span
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: '50%',
                              background: attrColor(g.attribute),
                              display: 'inline-block',
                              flexShrink: 0
                            }}
                          />
                          <span className="shop-row-name" style={{ color: 'var(--ink-bright)', fontWeight: 500 }}>
                            {g.name}
                          </span>
                          {status.totalCount > 1 && (
                            <span
                              className={`pill num ${done ? 'pill-good' : status.checkedCount > 0 ? 'pill-warn' : ''}`}
                              title={`${status.checkedCount} of ${status.totalCount} linked copies checked`}
                            >
                              {status.checkedCount}/{status.totalCount}
                            </span>
                          )}
                        </span>
                        <span style={{ fontSize: '0.78em', color: 'var(--ink-dim)', textAlign: 'right' }}>
                          {g.forSkills.join(', ')}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* 2. Gear, Uniques, Runes & Distilled Emotions */}
      <section className="plan-section">
        <div className="plan-section-head">
          <span className="poe-card-title">Uniques, Runes, Emotions & Rare Bases</span>
        </div>
        <div className="plan-section-body">
          {shop.uniques.length > 0 && (
            <div>
              <div style={{ fontSize: '0.78em', color: 'var(--rarity-unique)', marginBottom: 4, fontWeight: 600 }}>
                Target Uniques ({shop.uniques.length})
              </div>
              <div className="shop-list">
                {shop.uniques.map((u, idx) => {
                  const gearSlot = u.slot !== 'Jewel' ? u.slot : undefined
                  const target = gearSlot && sheet.gear.find((g) => g.slot === gearSlot)
                  const done = gearChecked(entry, sheet.variantIndex, target)
                  return (
                    <div key={`${u.name}-${idx}`} className={`shop-row ${done ? 'done' : ''}`}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        {gearSlot && (
                          <input
                            type="checkbox"
                            className="poe-check"
                            checked={done}
                            onChange={(e) =>
                              void poe2.invoke('library:toggleGear', entry.key, sheet.variantIndex, gearSlot, e.target.checked, target?.targetId)
                            }
                          />
                        )}
                        <span className="shop-row-name" style={{ color: 'var(--rarity-unique)', fontWeight: 600 }}>
                          {u.name}
                        </span>
                        {u.baseType && <span style={{ color: 'var(--ink-dim)', fontSize: '0.84em' }}>({u.baseType})</span>}
                      </span>
                      <span className="pill">{gearSlot ? GEAR_SLOT_LABELS[gearSlot] : 'Jewel'}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {shop.runes.length > 0 && (
            <div>
              <div style={{ fontSize: '0.78em', color: 'var(--bronze-sheen)', marginBottom: 4, fontWeight: 600 }}>
                Runes & Soul Cores ({shop.runes.length})
              </div>
              <div className="shop-list">
                {shop.runes.map((r) => (
                  <div key={r.id} className="shop-row">
                    <span>
                      <strong className="num" style={{ color: 'var(--bronze-sheen)' }}>
                        {r.count}×
                      </strong>{' '}
                      {r.name}
                    </span>
                    <span style={{ fontSize: '0.78em', color: 'var(--ink-dim)' }}>
                      {r.slots.map((s) => GEAR_SLOT_LABELS[s]).join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {shop.emotions.length > 0 && (
            <div>
              <div style={{ fontSize: '0.78em', color: 'var(--anoint)', marginBottom: 4, fontWeight: 600 }}>
                Distilled Emotions (Amulet Anoint)
              </div>
              <div className="shop-list">
                {shop.emotions.map((em) => (
                  <div key={em.name} className="shop-row">
                    <span style={{ color: 'var(--anoint)' }}>
                      <strong className="num">{em.count}×</strong> {em.name}
                    </span>
                    {em.forAnoint && <span className="pill pill-anoint">✦ {em.forAnoint}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {shop.rareBases.length > 0 && (
            <div>
              <div style={{ fontSize: '0.78em', color: 'var(--rarity-rare)', marginBottom: 4, fontWeight: 600 }}>
                Key Rare Bases ({shop.rareBases.length})
              </div>
              <div className="shop-list">
                {shop.rareBases.map((rb) => (
                  <div key={`${rb.slot}-${rb.baseType}`} className="shop-row">
                    <span>
                      <span style={{ color: 'var(--ink-dim)', marginRight: 6 }}>{GEAR_SLOT_LABELS[rb.slot]}:</span>
                      <strong style={{ color: 'var(--rarity-rare)' }}>{rb.baseType}</strong>
                    </span>
                    {rb.priorityPreview.length > 0 && (
                      <span style={{ fontSize: '0.76em', color: 'var(--ink-dim)' }}>
                        {rb.priorityPreview.slice(0, 3).join(' · ')}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {shop.uniques.length === 0 &&
            shop.runes.length === 0 &&
            shop.emotions.length === 0 &&
            shop.rareBases.length === 0 && (
              <div style={{ fontSize: '0.84em', color: 'var(--ink-muted)' }}>
                No gear shopping targets found in this variant.
              </div>
            )}
        </div>
      </section>

      {/* 3. Permanent Campaign Quest Rewards */}
      <section className="plan-section">
        <div className="plan-section-head">
          <span className="poe-card-title">Permanent Campaign Quest Rewards ({sheet.questRewards.length})</span>
        </div>
        <div className="plan-section-body">
          {sheet.questRewards.length === 0 ? (
            <div style={{ fontSize: '0.84em', color: 'var(--ink-muted)' }}>
              No permanent campaign quest reward choices recorded in this planner variant.
            </div>
          ) : (
            <div className="shop-list">
              {sheet.questRewards.map((q) => {
                const done = entry.checkedQuests?.[q.id] === true
                return (
                  <label key={q.id} className={`shop-row ${done ? 'done' : ''}`} style={{ cursor: 'pointer' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="checkbox"
                        className="poe-check"
                        checked={done}
                        onChange={(e) =>
                          void poe2.invoke('library:toggleQuest', entry.key, q.id, e.target.checked)
                        }
                      />
                      <span>
                        <span className="pill" style={{ marginRight: 6 }}>
                          {q.act}
                        </span>
                        <strong className="shop-row-name" style={{ color: 'var(--ink-bright)' }}>
                          {q.quest}
                        </strong>
                        {q.choice && <span style={{ color: 'var(--bronze-sheen)' }}> — {q.choice}</span>}
                      </span>
                    </span>
                    <span style={{ fontSize: '0.82em', color: 'var(--rarity-quest)' }}>{q.reward}</span>
                  </label>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* 4. Variant Diff */}
      {sheet.variants.length >= 2 && (
        <section className="plan-section">
          <div className="plan-section-head">
            <span className="poe-card-title">Variant Transition Diff</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <select
                className="field-select"
                style={{ padding: '2px 7px', fontSize: '0.8em' }}
                value={fromVar}
                onChange={(e) => setFromVar(Number(e.target.value))}
                aria-label="Compare From Variant"
              >
                {sheet.variants.map((v) => (
                  <option key={v.index} value={v.index}>
                    {v.name}
                  </option>
                ))}
              </select>
              <span style={{ color: 'var(--bronze-gilt)' }}>→</span>
              <select
                className="field-select"
                style={{ padding: '2px 7px', fontSize: '0.8em' }}
                value={toVar}
                onChange={(e) => setToVar(Number(e.target.value))}
                aria-label="Compare To Variant"
              >
                {sheet.variants.map((v) => (
                  <option key={v.index} value={v.index}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="plan-section-body">
            {fromVar === toVar ? (
              <div style={{ fontSize: '0.84em', color: 'var(--ink-muted)' }}>
                Pick two different variants above to inspect gear, skill, support, and passive changes.
              </div>
            ) : diffLoading ? (
              <div style={{ fontSize: '0.84em', color: 'var(--ink-dim)' }}>Computing variant diff…</div>
            ) : !diff ? (
              <div style={{ fontSize: '0.84em', color: 'var(--ink-muted)' }}>Unable to diff these variants.</div>
            ) : (
              <div className="diff-grid">
                <div className="poe-card" style={{ padding: 8 }}>
                  <div className="poe-card-title" style={{ fontSize: '0.76em', marginBottom: 6 }}>
                    Gear Changed ({diff.gearChanged.length})
                  </div>
                  {diff.gearChanged.length === 0 ? (
                    <div style={{ fontSize: '0.8em', color: 'var(--ink-muted)' }}>No slot changes</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.82em' }}>
                      {diff.gearChanged.map((g) => (
                        <div key={g.slot}>
                          <strong style={{ color: 'var(--ink-dim)' }}>{g.slotLabel}:</strong>{' '}
                          <span className="diff-removed">{g.from ?? 'Empty'}</span> →{' '}
                          <span className="diff-added">{g.to ?? 'Empty'}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="poe-card" style={{ padding: 8 }}>
                  <div className="poe-card-title" style={{ fontSize: '0.76em', marginBottom: 6 }}>
                    Skills & Supports
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.82em' }}>
                    {diff.skillsAdded.map((s) => (
                      <div key={`sa-${s}`} className="diff-added">
                        + Skill: {s}
                      </div>
                    ))}
                    {diff.skillsRemoved.map((s) => (
                      <div key={`sr-${s}`} className="diff-removed">
                        − Skill: {s}
                      </div>
                    ))}
                    {diff.supportsAdded.map((s, i) => (
                      <div key={`supa-${i}`} className="diff-added">
                        + {s.support} ({s.skill})
                      </div>
                    ))}
                    {diff.supportsRemoved.map((s, i) => (
                      <div key={`supr-${i}`} className="diff-removed">
                        − {s.support} ({s.skill})
                      </div>
                    ))}
                    {diff.skillsAdded.length === 0 &&
                      diff.skillsRemoved.length === 0 &&
                      diff.supportsAdded.length === 0 &&
                      diff.supportsRemoved.length === 0 && (
                        <div style={{ color: 'var(--ink-muted)' }}>No skill or support changes</div>
                      )}
                  </div>
                </div>

                <div className="poe-card" style={{ padding: 8 }}>
                  <div className="poe-card-title" style={{ fontSize: '0.76em', marginBottom: 6 }}>
                    Passives (+{diff.passivesAdded.length} / −{diff.passivesRemoved.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: '0.82em' }}>
                    {diff.notablesAdded.map((n) => (
                      <div key={`na-${n}`} className="diff-added">
                        + {n}
                      </div>
                    ))}
                    {diff.notablesRemoved.map((n) => (
                      <div key={`nr-${n}`} className="diff-removed">
                        − {n}
                      </div>
                    ))}
                    {diff.notablesAdded.length === 0 && diff.notablesRemoved.length === 0 && (
                      <div style={{ color: 'var(--ink-muted)' }}>
                        {diff.passivesAdded.length + diff.passivesRemoved.length > 0
                          ? 'Small/travel node changes only'
                          : 'No passive changes'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 5. My Gear vs Build Comparison */}
      <section className="plan-section">
        <div className="plan-section-head">
          <span className="poe-card-title">My Gear vs Build ({equippedEntries.length} Equipped)</span>
          <span style={{ fontSize: '0.76em', color: 'var(--ink-dim)' }}>
            Press <span className="kbd">Ctrl+D</span> or <span className="kbd">Ctrl+C</span> in PoE 2 to equip via sidecar
          </span>
        </div>
        <div className="plan-section-body">
          {equippedEntries.length === 0 ? (
            <div style={{ fontSize: '0.84em', color: 'var(--ink-muted)' }}>
              No items equipped in My Gear yet. Copy an item in Path of Exile 2 and click &ldquo;Save to My Gear&rdquo; on
              the sidecar bubble to track live resistance &amp; DPS deltas.
            </div>
          ) : (
            <div className="shop-list">
              {equippedEntries.map(({ slot, equipped, target }) => (
                <div key={slot} className="shop-row">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className="pill">{GEAR_SLOT_LABELS[slot]}</span>
                      <strong style={{ color: rarityColor(equipped.rarity) }}>
                        {equipped.name || equipped.baseType}
                      </strong>
                      {equipped.weaponDps && (
                        <span className="pill num">{Math.round(equipped.weaponDps.total)} DPS</span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.78em', color: 'var(--ink-dim)' }}>
                      Target:{' '}
                      {target ? (
                        <span style={{ color: rarityColor(target.rarity) }}>{target.name}</span>
                      ) : (
                        <span>Not specified</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => void poe2.invoke('character:unequip', slot)}
                  >
                    Unequip
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
