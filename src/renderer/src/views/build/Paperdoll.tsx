import {useBuildFocus} from '@r/lib/build-focus'
import { useEffect, useMemo, useState, useRef } from 'react'
import {
  GEAR_SLOT_KEYS,
  GEAR_SLOT_LABELS,
  type GearSlotKey,
  type Poe2BuildSheet,
  type Poe2GearItem,
  type Poe2JewelItem
} from '@shared/poe2-types'
import type { Character, LibraryEntry, Settings } from '@shared/types'
import { gearChecked, hasGearTarget } from '@shared/gear-progress'
import { PoeTooltip } from '@r/components/PoeTooltip'
import { Art, useInspect } from '@r/components/Art'
import { ResAttrBar } from '@r/components/ResAttrBar'
import { poe2, rarityColor } from '@r/lib/bridge'
import { PersonalGoals } from './PersonalGoals'

interface PaperdollProps {
  entry: LibraryEntry
  sheet: Poe2BuildSheet
  character: Character
  settings: Settings
  following: boolean
}

type InspectRef =
  | { kind: 'gear'; slot: GearSlotKey }
  | { kind: 'jewel'; index: number }

type InspectTarget =
  | { kind: 'gear'; item: Poe2GearItem }
  | { kind: 'jewel'; item: Poe2JewelItem; index: number }

function SocketPips({ total, filled }: { total: number; filled: number }) {
  const count = Math.max(total, filled)
  if (count <= 0) return null
  return (
    <span className="socket-pips" title={`${filled}/${count} Runes / Soul Cores socketed`}>
      {Array.from({ length: Math.min(count, 6) }).map((_, i) => (
        <span key={i} className={`socket-pip ${i < filled ? 'filled' : ''}`} />
      ))}
    </span>
  )
}

export function Paperdoll({ entry, sheet, character, settings, following }: PaperdollProps) {
  const { inspect, clear, tooltip } = useInspect()
  const [weaponSet, setWeaponSet] = useState<1 | 2>(1)
  const [viewMode, setViewMode] = useState<'paperdoll' | 'list'>('paperdoll')
  const [showJewels, setShowJewels] = useState<boolean>(true)
  const [pinnedRef, setPinnedRef] = useState<InspectRef | null>(null)
  const [hoveredRef, setHoveredRef] = useState<InspectRef | null>(null)

  // Clear pinned/hovered inspector state whenever build or variant changes
  useEffect(() => {
    setPinnedRef(null)
    setHoveredRef(null)
  }, [entry.key, sheet.variantIndex])

  const gearBySlot = useMemo(() => {
    const map = new Map<GearSlotKey, Poe2GearItem>()
    for (const item of sheet.gear) {
      map.set(item.slot, item)
    }
    return map
  }, [sheet.gear])

  const overview=useRef<HTMLDivElement>(null)
  const [missing,setMissing]=useState<GearSlotKey>()
  useEffect(()=>{ setMissing(undefined) },[entry.key,sheet.variantIndex])
  useBuildFocus('gear',entry.key,sheet.variantIndex,({slot})=>{
    setWeaponSet(slot==='Weapon2'||slot==='Offhand2'?2:1)
    setMissing(gearBySlot.has(slot)?undefined:slot)
    setPinnedRef({kind:'gear',slot})
    setHoveredRef(null)
    requestAnimationFrame(()=>overview.current?.scrollIntoView({block:'nearest'}))
  })
  const targets = sheet.gear.filter(hasGearTarget)
  const hasSet2 = targets.some((g) => g.weaponSet === 2)

  const isChecked = (slot: GearSlotKey): boolean =>
    gearChecked(entry, sheet.variantIndex, gearBySlot.get(slot))

  const toggleSlot = (slot: GearSlotKey, checked: boolean): void => {
    const item = gearBySlot.get(slot)
    if (!item || !hasGearTarget(item)) return
    void poe2.invoke('library:toggleGear', entry.key, sheet.variantIndex, slot, checked, item.targetId)
  }

  const totalChecked = targets.filter((g) => isChecked(g.slot)).length

  const resolveInspect = (ref: InspectRef | null): InspectTarget | null => {
    if (!ref) return null
    if (ref.kind === 'gear') {
      const item = gearBySlot.get(ref.slot)
      return item ? { kind: 'gear', item } : null
    }
    const jewel = sheet.jewels[ref.index]
    return jewel ? { kind: 'jewel', item: jewel, index: ref.index } : null
  }

  // Resolve fresh items from current `sheet` so tooltips never go stale across variant/data updates
  const resolvedHovered = resolveInspect(hoveredRef)
  const resolvedPinned = resolveInspect(pinnedRef)
  const activeInspect: InspectTarget | null =
    resolvedHovered ??
    resolvedPinned ??
    (targets.length > 0 ? { kind: 'gear', item: targets[0] } : null)

  const isSelected = (slot: GearSlotKey): boolean =>
    activeInspect?.kind === 'gear' && activeInspect.item.slot === slot

  const renderSlotCard = (slot: GearSlotKey, gridClass?: string) => {
    const item = gearBySlot.get(slot)
    const checked = isChecked(slot)
    const hasMyEquipped = Boolean(character.equipped[slot])
    const label = GEAR_SLOT_LABELS[slot]

    if (!item || !hasGearTarget(item)) {
      return (
        <div
          key={slot}
          className={`gear-slot empty ${gridClass ?? ''}`}
          title={`${label} — empty in this variant`}
        >
          <div className="gear-slot-top">
            <span className="gear-slot-label">{label}</span>
          </div>
          <div style={{ fontSize: '0.74em', color: 'var(--ink-muted)' }}>—</div>
        </div>
      )
    }

    const ref: InspectRef = { kind: 'gear', slot }

    return (
      <div
        key={slot}
        className={[
          'gear-slot',
          `rarity-${item.rarity}`,
          checked ? 'checked' : '',
          isSelected(slot) ? 'selected' : '',
          gridClass ?? ''
        ]
          .filter(Boolean)
          .join(' ')}
        onMouseEnter={e => {
          setHoveredRef(ref)
          if (innerWidth < 820) inspect(e.currentTarget, <PoeTooltip compact item={item} equipped={character.equipped[slot]}/>)
        }}
        onMouseLeave={() => { clear(); setHoveredRef(null) }}
        onClick={() => setPinnedRef((prev) => (prev?.kind === 'gear' && prev.slot === slot ? null : ref))}
      >
        <div className="gear-slot-top">
          <span className="gear-slot-label">{label}</span>
          <input
            type="checkbox"
            className="poe-check"
            checked={checked}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => toggleSlot(slot, e.target.checked)}
            title={checked ? `Unmark ${label}` : `Mark ${label} acquired`}
          />
        </div>

        <Art icon={item.icon} name={item.name || item.slotLabel} size={46} gear/>
        <div className="gear-slot-name" style={{ color: rarityColor(item.rarity) }}>
          {item.name || item.priority.required[0]?.label || item.priority.optional[0]?.label}
        </div>
        {item.baseType && item.baseType.toLowerCase() !== item.name.toLowerCase() && (
          <div className="gear-slot-base">{item.baseType}</div>
        )}

        {item.anoint && (
          <div className="anoint-mini" title={`Anoint: ${item.anoint.passiveName} (${item.anoint.emotions.join(' + ')})`}>
            ✦ {item.anoint.passiveName}
          </div>
        )}

        <div className="gear-slot-foot">
          <SocketPips total={item.sockets} filled={item.runes.length} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {item.corrupted && (
              <span style={{ fontSize: '0.68em', color: 'var(--corrupted)', fontWeight: 700 }}>V</span>
            )}
            {hasMyEquipped && (
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: 'var(--verdict-good)',
                  display: 'inline-block'
                }}
                title="Equipped in My Gear"
              />
            )}
          </div>
        </div>
      </div>
    )
  }

  const mainWeaponSlot: GearSlotKey = weaponSet === 1 ? 'Weapon' : 'Weapon2'
  const offhandSlot: GearSlotKey = weaponSet === 1 ? 'Offhand' : 'Offhand2'

  return (
    <div className="paperdoll-view">
      {tooltip}
      <ResAttrBar character={character} sheet={sheet} />

      <div className="paperdoll-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div className="segmented" role="group" aria-label="Weapon Set">
            <button
              type="button"
              className={weaponSet === 1 ? 'active' : ''}
              onClick={() => setWeaponSet(1)}
            >
              Weapon Set I
            </button>
            <button
              type="button"
              className={weaponSet === 2 ? 'active' : ''}
              onClick={() => setWeaponSet(2)}
              title={hasSet2 ? 'Switch to Weapon Set II' : 'No Weapon Set II gear configured'}
            >
              Weapon Set II{hasSet2 ? ' •' : ''}
            </button>
          </div>

          <div className="segmented" role="group" aria-label="Gear Layout">
            <button
              type="button"
              className={viewMode === 'paperdoll' ? 'active' : ''}
              onClick={() => setViewMode('paperdoll')}
            >
              Paperdoll
            </button>
            <button
              type="button"
              className={viewMode === 'list' ? 'active' : ''}
              onClick={() => setViewMode('list')}
            >
              List
            </button>
          </div>
        </div>

        <span className="pill num">
          Gear Checklist: <strong style={{ color: 'var(--ink-bright)' }}>{totalChecked}</strong> / {targets.length}
        </span>
      </div>

      <PersonalGoals
        key={`${entry.key}:${sheet.plannerId ?? ''}:${sheet.variantIndex}`}
        settings={settings}
        guideKey={entry.key}
        plannerId={sheet.plannerId}
        variant={sheet.variantIndex}
        following={following}
        pinnedSlot={pinnedRef?.kind === 'gear' ? pinnedRef.slot : undefined}
        defaultSlot={targets[0]?.slot ?? mainWeaponSlot}
      />

      <div className="paperdoll-layout">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {viewMode === 'paperdoll' ? (
            <>
              <div className="poe-paperdoll-grid">
                {renderSlotCard(mainWeaponSlot, 'slot-weapon')}
                {renderSlotCard('Helm', 'slot-helm')}
                {renderSlotCard('Amulet', 'slot-amulet')}
                {renderSlotCard(offhandSlot, 'slot-offhand')}

                {renderSlotCard('Ring', 'slot-ring1')}
                {renderSlotCard('BodyArmour', 'slot-body')}
                {renderSlotCard('Ring2', 'slot-ring2')}

                {renderSlotCard('Gloves', 'slot-gloves')}
                {renderSlotCard('Boots', 'slot-boots')}

                {renderSlotCard('Belt', 'slot-belt')}
              </div>

              {/* Bottom Flasks & Charms Tray */}
              <div className="flask-charm-tray">
                {renderSlotCard('Flask1')}
                {renderSlotCard('Flask2')}
                <div className="tray-divider" aria-hidden="true" />
                {renderSlotCard('Charm1')}
                {renderSlotCard('Charm2')}
                {renderSlotCard('Charm3')}
              </div>
            </>
          ) : (
            <div className="gear-list">
              {GEAR_SLOT_KEYS.map((slot) => {
                const item = gearBySlot.get(slot)
                if (!item || !hasGearTarget(item)) return null
                const checked = isChecked(slot)
                const ref: InspectRef = { kind: 'gear', slot }
                return (
                  <div
                    key={slot}
                    className={`gear-list-row ${isSelected(slot) ? 'selected' : ''}`}
                    onMouseEnter={() => setHoveredRef(ref)}
                    onMouseLeave={() => setHoveredRef(null)}
                    onClick={() =>
                      setPinnedRef((prev) =>
                        prev?.kind === 'gear' && prev.slot === slot ? null : ref
                      )
                    }
                  >
                    <input
                      type="checkbox"
                      className="poe-check"
                      checked={checked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => toggleSlot(slot, e.target.checked)}
                    />
                    <span className="gear-slot-label">{item.name && <Art gear icon={item.icon} name={item.name} size={28}/>} {item.slotLabel}</span>
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          color: rarityColor(item.rarity),
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      >
                        {item.name || 'Stat priorities'}
                      </div>
                      <div style={{ fontSize: '0.76em', color: 'var(--ink-dim)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {item.anoint && <span style={{ color: 'var(--anoint)' }}>✦ {item.anoint.passiveName}</span>}
                        {item.runes.length > 0 && (
                          <span style={{ color: 'var(--bronze-sheen)' }}>
                            ◆ {item.runes.map((r) => r.name).join(', ')}
                          </span>
                        )}
                        {[...item.priority.required, ...item.priority.optional].slice(0, 2).map((p) => (
                          <span key={p.id}>{p.label}</span>
                        ))}
                      </div>
                    </div>
                    <SocketPips total={item.sockets} filled={item.runes.length} />
                  </div>
                )
              })}
            </div>
          )}

          {/* Expandable Jewels Tray */}
          {sheet.jewels.length > 0 && (
            <div className="poe-card" style={{ padding: '8px 10px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  cursor: 'pointer'
                }}
                onClick={() => setShowJewels((v) => !v)}
              >
                <span className="poe-card-title">Passive Tree Jewels ({sheet.jewels.length})</span>
                <span style={{ fontSize: '0.78em', color: 'var(--ink-dim)' }}>
                  {showJewels ? 'Hide ▴' : 'Expand ▾'}
                </span>
              </div>

              {showJewels && (
                <div className="jewels-grid">
                  {sheet.jewels.map((jewel, idx) => {
                    const ref: InspectRef = { kind: 'jewel', index: idx }
                    const active =
                      activeInspect?.kind === 'jewel' && activeInspect.index === idx
                    return (
                      <div
                        key={`${jewel.itemId ?? jewel.name}-${idx}`}
                        className={`gear-slot rarity-${jewel.rarity} ${active ? 'selected' : ''}`}
                        style={{ minHeight: 50 }}
                        onMouseEnter={() => setHoveredRef(ref)}
                        onMouseLeave={() => setHoveredRef(null)}
                        onClick={() =>
                          setPinnedRef((prev) =>
                            prev?.kind === 'jewel' && prev.index === idx ? null : ref
                          )
                        }
                      >
                        <div className="gear-slot-label">
                          Jewel {jewel.nodeId ? `#${jewel.nodeId}` : `#${idx + 1}`}
                        </div>
                        <Art gear icon={jewel.icon} name={jewel.name}/>
                        <div className="gear-slot-name" style={{ color: rarityColor(jewel.rarity) }}>
                          {jewel.name}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Authentic PoE 2 Tooltip Inspector */}
        <div ref={overview} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {missing && <div role="status" className="search-preview">
            No guide item in {GEAR_SLOT_LABELS[missing]} for this variant.
            <button className="btn btn-sm" onClick={()=>setMissing(undefined)}>Dismiss</button>
          </div>}
          {activeInspect ? (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '0.76em',
                  color: 'var(--ink-dim)'
                }}
              >
                <span>
                  {resolvedPinned && !resolvedHovered
                    ? 'Pinned Inspector (click slot to unpin)'
                    : 'Hover or click any slot to inspect'}
                </span>
                {resolvedPinned && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setPinnedRef(null)}
                  >
                    Unpin
                  </button>
                )}
              </div>
              <PoeTooltip
                item={activeInspect.item}
                equipped={
                  activeInspect.kind === 'gear'
                    ? character.equipped[activeInspect.item.slot]
                    : undefined
                }
              />
            </>
          ) : (
            <div className="empty-state">
              <div className="font-display" style={{ color: 'var(--bronze-gilt)' }}>
                No Equipment Data
              </div>
              <div style={{ fontSize: '0.86em', color: 'var(--ink-dim)' }}>
                This variant does not contain gear slots yet.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
