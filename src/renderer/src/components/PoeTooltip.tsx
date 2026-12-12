import type { ParsedEquipment, Poe2GearItem, Poe2JewelItem, Poe2Rarity } from '@shared/poe2-types'
import { Art } from './Art'

interface PoeTooltipProps {
  item: Poe2GearItem | Poe2JewelItem
  equipped?: ParsedEquipment
  compact?: boolean
}

function HeaderCap({ side }: { side: 'left' | 'right' }) {
  return (
    <div className="poe-tooltip-cap" aria-hidden="true">
      <svg
        width="18"
        height="34"
        viewBox="0 0 18 34"
        fill="none"
        style={{ transform: side === 'right' ? 'scaleX(-1)' : undefined }}
      >
        <path
          d="M2 2H15M2 32H15M3 2V32M7 6L12 17L7 28M11 10L14 17L11 24"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeOpacity="0.72"
        />
        <rect x="4" y="15" width="4" height="4" transform="rotate(45 6 17)" fill="currentColor" fillOpacity="0.85" />
      </svg>
    </div>
  )
}

function rarityClass(rarity: Poe2Rarity): string {
  return `rarity-${rarity}`
}

export function PoeTooltip({ item, equipped, compact }: PoeTooltipProps) {
  const isGear = item.slot !== 'Jewel'
  const gearItem = isGear ? (item as Poe2GearItem) : undefined
  const showBase = Boolean(item.baseType && item.baseType.toLowerCase() !== item.name.toLowerCase())

  const hasProps =
    item.ilvl !== undefined ||
    (item.quality !== undefined && item.quality > 0) ||
    item.sockets > 0 ||
    gearItem?.weaponSet !== undefined

  const hasPriority =
    item.priority.required.length > 0 || item.priority.optional.length > 0

  return (
    <div className={`poe-tooltip ${rarityClass(item.rarity)}`}>
      {/* Ornate PoE 2 Double-Bar Rarity Header */}
      <div className="poe-tooltip-header">
        <HeaderCap side="left" />
        {item.name && <Art gear icon={item.icon} name={item.name} size={38}/>}
        <div className="poe-tooltip-title-box">
          <div className="poe-tooltip-name">{item.name}</div>
          {showBase && <div className="poe-tooltip-base">{item.baseType}</div>}
        </div>
        <HeaderCap side="right" />
      </div>

      <div className="poe-tooltip-body">
        {/* Slot + Properties */}
        <div className="poe-tooltip-props">
          <span>
            Slot: <strong>{item.slotLabel}</strong>
          </span>
          {gearItem?.weaponSet !== undefined && (
            <span>
              Set: <strong>{gearItem.weaponSet === 1 ? 'I' : 'II'}</strong>
            </span>
          )}
          {item.ilvl !== undefined && (
            <span className="num">
              Item Level: <strong>{item.ilvl}</strong>
            </span>
          )}
          {item.quality !== undefined && item.quality > 0 && (
            <span className="num">
              Quality: <strong style={{ color: '#889dff' }}>+{item.quality}%</strong>
            </span>
          )}
          {item.sockets > 0 && (
            <span className="num">
              Sockets: <strong>{item.sockets}</strong>
            </span>
          )}
        </div>

        {/* Runes & Soul Cores */}
        {item.runes.length > 0 && (
          <>
            <div className="poe-tooltip-sep" />
            <div>
              {item.runes.map((rune, idx) => (
                <div key={`${rune.id}-${idx}`} className="poe-tooltip-mod rune">
                  <Art icon={rune.icon} name={rune.name} size={18}/> {rune.name}
                  {rune.effect ? ` — ${rune.effect}` : ''}
                </div>
              ))}
            </div>
          </>
        )}

        {/* Enchants */}
        {item.enchants.length > 0 && (
          <>
            <div className="poe-tooltip-sep dashed" />
            <div>
              {item.enchants.map((line, i) => (
                <div key={i} className="poe-tooltip-mod enchant">
                  {line}
                </div>
              ))}
            </div>
          </>
        )}

        {/* Amulet Anoint (Distilled Emotions) */}
        {gearItem?.anoint && (
          <>
            <div className="poe-tooltip-sep dashed" />
            <div>
              <div className="poe-tooltip-mod anoint">Allocates {gearItem.anoint.passiveName}</div>
              {gearItem.anoint.emotions.length > 0 && (
                <div style={{ fontSize: '0.78em', color: 'var(--ink-dim)', marginTop: 2 }}>
                  {gearItem.anoint.emotions.join(' · ')}
                </div>
              )}
              {gearItem.anoint.stats && gearItem.anoint.stats.length > 0 && (
                <div style={{ fontSize: '0.8em', color: 'var(--anoint)', opacity: 0.85, marginTop: 2 }}>
                  {gearItem.anoint.stats.join(' • ')}
                </div>
              )}
            </div>
          </>
        )}

        {/* Implicits */}
        {item.implicits.length > 0 && (
          <>
            <div className="poe-tooltip-sep" />
            <div>
              {item.implicits.map((mod, i) => (
                <div key={i} className="poe-tooltip-mod implicit">
                  {mod}
                </div>
              ))}
            </div>
          </>
        )}

        {/* Explicits */}
        {item.explicits.length > 0 && (
          <>
            <div className="poe-tooltip-sep" />
            <div>
              {item.explicits.map((mod, i) => (
                <div key={i} className="poe-tooltip-mod explicit">
                  {mod}
                </div>
              ))}
            </div>
          </>
        )}

        {/* Flavor text (Uniques) */}
        {item.flavor && !compact && (
          <>
            <div className="poe-tooltip-sep dashed" />
            <div className="poe-tooltip-mod flavor">{item.flavor}</div>
          </>
        )}

        {/* Corrupted tag */}
        {item.corrupted && (
          <>
            <div className="poe-tooltip-sep" />
            <div className="poe-tooltip-mod corrupted">Corrupted</div>
          </>
        )}

        {/* Maxroll Stat Priorities */}
        {hasPriority && (
          <>
            <div className="poe-tooltip-sep" />
            <div className="poe-tooltip-priority">
              <div className="poe-tooltip-priority-head">Stat Priorities</div>
              {item.priority.required.length > 0 && (
                <div style={{ marginBottom: item.priority.optional.length > 0 ? 6 : 0 }}>
                  <div style={{ fontSize: '0.72em', color: 'var(--verdict-good)', marginBottom: 3, fontWeight: 600 }}>
                    Required
                  </div>
                  <div className="poe-tooltip-prio-list">
                    {item.priority.required.map((st) => (
                      <span key={st.id} className="prio-chip required">
                        {st.label}
                        {st.min !== undefined ? ` (≥${st.min})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {item.priority.optional.length > 0 && (
                <div>
                  <div style={{ fontSize: '0.72em', color: 'var(--ink-dim)', marginBottom: 3, fontWeight: 600 }}>
                    Optional
                  </div>
                  <div className="poe-tooltip-prio-list">
                    {item.priority.optional.map((st) => (
                      <span key={st.id} className="prio-chip optional">
                        {st.label}
                        {st.min !== undefined ? ` (≥${st.min})` : ''}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Build Notes */}
        {item.notes && (
          <>
            <div className="poe-tooltip-sep dashed" />
            <div style={{ fontSize: '0.82em', color: 'var(--ink-dim)', textAlign: 'left' }}>{item.notes}</div>
          </>
        )}

        {/* My Equipped comparison snippet */}
        {equipped && (
          <>
            <div className="poe-tooltip-sep" />
            <div className="poe-tooltip-priority">
              <div className="poe-tooltip-priority-head" style={{ color: 'var(--verdict-good)' }}>
                Currently Equipped (My Gear)
              </div>
              <div style={{ fontWeight: 600, color: `var(--rarity-${equipped.rarity})`, fontSize: '0.9em' }}>
                {equipped.name || equipped.baseType}
              </div>
              {equipped.baseType && equipped.name && equipped.name !== equipped.baseType && (
                <div style={{ fontSize: '0.78em', color: 'var(--ink-dim)' }}>{equipped.baseType}</div>
              )}
              {equipped.explicits.slice(0, 4).map((line, i) => (
                <div key={i} style={{ fontSize: '0.78em', color: '#9ab0ff', marginTop: 1 }}>
                  {line}
                </div>
              ))}
            </div>
          </>
        )}

        {!hasProps && item.implicits.length === 0 && item.explicits.length === 0 && !hasPriority && (
          <div style={{ fontSize: '0.84em', color: 'var(--ink-muted)', padding: '6px 0' }}>
            No rolled affix details recorded for this slot.
          </div>
        )}
      </div>
    </div>
  )
}
