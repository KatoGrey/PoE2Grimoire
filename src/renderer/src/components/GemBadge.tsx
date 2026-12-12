import { useState } from 'react'
import type { GemRef } from '@shared/poe2-types'
import { attrLabel, getMonogram, romanTier } from '@r/lib/bridge'

interface GemBadgeProps {
  gem: GemRef
  size?: 'sm' | 'lg'
  socketIndex?: number
  checked?: boolean
  duplicate?: boolean
  duplicateSkills?: string[]
  onToggle?: (nextChecked: boolean) => void
  showSpirit?: boolean
}

export function GemBadge({
  gem,
  size = 'sm',
  socketIndex,
  checked = false,
  duplicate = false,
  duplicateSkills,
  onToggle,
  showSpirit = false
}: GemBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const tierRoman = gem.kind === 'support' ? romanTier(gem.tier) : ''
  const attr = gem.attribute ?? 'none'
  const clickable = Boolean(onToggle)

  const titleParts = [gem.name]
  if (gem.kind === 'support' && tierRoman) titleParts.push(`Tier ${tierRoman} Support`)
  else if (gem.kind === 'spirit') titleParts.push('Spirit Gem')
  else if (gem.kind === 'meta') titleParts.push('Meta Gem')
  if (attrLabel(attr)) titleParts.push(attrLabel(attr))
  if (gem.spiritCost) titleParts.push(`${gem.spiritCost} Spirit`)
  if (gem.requiredLevel) titleParts.push(`Req Lv ${gem.requiredLevel}`)
  if (duplicate && duplicateSkills?.length) {
    titleParts.push(`Duplicate support on: ${duplicateSkills.join(', ')}`)
  }
  if (clickable) {
    titleParts.push(checked ? 'Checked — click to uncheck' : 'Click to mark acquired')
  }

  const handleClick = (): void => {
    if (onToggle) onToggle(!checked)
  }

  return (
    <button
      type="button"
      className={[
        'gem-badge',
        `attr-${attr}`,
        size === 'lg' ? 'size-lg' : '',
        clickable ? 'clickable' : '',
        checked ? 'checked' : '',
        duplicate ? 'duplicate' : ''
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={handleClick}
      title={titleParts.join(' · ')}
      aria-pressed={clickable ? checked : undefined}
    >
      <div className="gem-socket-ring">
        {gem.icon && !imgFailed ? (
          <img src={gem.icon} alt="" loading="lazy" onError={() => setImgFailed(true)} />
        ) : (
          <span className="gem-monogram">{getMonogram(gem.name)}</span>
        )}
      </div>

      <div className="gem-badge-info">
        <span className="gem-badge-name">{gem.name}</span>
        <span className="gem-badge-meta num">
          {socketIndex !== undefined && <span>#{socketIndex}</span>}
          {tierRoman && <span className="gem-tier-tag">T{tierRoman}</span>}
          {gem.level !== undefined && gem.kind !== 'support' && <span>Lv {gem.level}</span>}
          {gem.quality !== undefined && gem.quality > 0 && <span>+{gem.quality}%</span>}
          {showSpirit && gem.spiritCost !== undefined && gem.spiritCost > 0 && (
            <span style={{ color: 'var(--spirit)', fontWeight: 600 }}>{gem.spiritCost} Sp</span>
          )}
          {gem.corrupted && <span style={{ color: 'var(--corrupted)', fontWeight: 700 }}>Vaal</span>}
          {duplicate && <span style={{ color: '#ff7a7a', fontWeight: 700 }}>Dup!</span>}
        </span>
      </div>

      {clickable && (
        <span className="gem-check-pill" aria-hidden="true">
          ✓
        </span>
      )}
    </button>
  )
}
