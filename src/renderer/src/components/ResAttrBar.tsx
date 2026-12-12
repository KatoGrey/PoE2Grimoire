import type { Poe2BuildSheet } from '@shared/poe2-types'
import type { Character } from '@shared/types'

interface ResAttrBarProps {
  character: Character
  sheet?: Poe2BuildSheet | null
  compact?: boolean
}

const ELE_CAP = 75

export function ResAttrBar({ character, sheet, compact }: ResAttrBarProps) {
  const { resistances, attributes } = character
  const spiritTotal = Math.max(character.spirit.total, sheet?.spiritBudget.total ?? 0)
  const spiritReserved = sheet?.spiritBudget.reserved ?? character.spirit.reserved
  const overSpirit = spiritTotal > 0 && spiritReserved > spiritTotal

  const resEntries: Array<{ key: string; label: string; val: number; cls: string; cap: number }> = [
    { key: 'fire', label: 'FIRE', val: resistances.fire, cls: 'res-fire', cap: ELE_CAP },
    { key: 'cold', label: 'COLD', val: resistances.cold, cls: 'res-cold', cap: ELE_CAP },
    { key: 'lightning', label: 'LTNG', val: resistances.lightning, cls: 'res-lightning', cap: ELE_CAP },
    { key: 'chaos', label: 'CHAOS', val: resistances.chaos, cls: 'res-chaos', cap: ELE_CAP }
  ]

  const picks = sheet?.passivesSummary.attributePicks

  return (
    <div className="res-attr-bar" aria-label="Character Resistances, Attributes, and Spirit">
      <div className="res-group" title="My Gear Resistances (target 75% cap)">
        {resEntries.map((r) => {
          const capped = r.val >= r.cap
          const low = r.val < 0 || (r.key !== 'chaos' && r.val < 40 && Object.keys(character.equipped).length > 0)
          return (
            <span
              key={r.key}
              className={`stat-chip ${r.cls} ${capped ? 'capped' : low ? 'danger' : ''}`}
            >
              <span className="stat-chip-label">{r.label}</span>
              <span className="stat-chip-val">{r.val}%</span>
            </span>
          )
        })}
      </div>

      {!compact && (
        <div className="attr-group" title="My Gear Attributes (with Build Passive travel-node picks)">
          <span className="stat-chip attr-str">
            <span className="stat-chip-label">STR</span>
            <span className="stat-chip-val">{attributes.str}</span>
            {picks && picks.str > 0 && (
              <span style={{ color: 'var(--ink-muted)', fontSize: '0.85em' }}>+{picks.str * 5}</span>
            )}
          </span>
          <span className="stat-chip attr-dex">
            <span className="stat-chip-label">DEX</span>
            <span className="stat-chip-val">{attributes.dex}</span>
            {picks && picks.dex > 0 && (
              <span style={{ color: 'var(--ink-muted)', fontSize: '0.85em' }}>+{picks.dex * 5}</span>
            )}
          </span>
          <span className="stat-chip attr-int">
            <span className="stat-chip-label">INT</span>
            <span className="stat-chip-val">{attributes.int}</span>
            {picks && picks.int > 0 && (
              <span style={{ color: 'var(--ink-muted)', fontSize: '0.85em' }}>+{picks.int * 5}</span>
            )}
          </span>
        </div>
      )}

      <div className="spirit-group">
        <span
          className={`stat-chip spirit ${overSpirit ? 'danger' : ''}`}
          title={
            overSpirit
              ? `Spirit reservation (${spiritReserved}) exceeds budget (${spiritTotal})`
              : `Spirit reserved / budget`
          }
        >
          <span className="stat-chip-label">SPIRIT</span>
          <span className="stat-chip-val">
            {spiritReserved} / {spiritTotal}
          </span>
        </span>
      </div>
    </div>
  )
}
