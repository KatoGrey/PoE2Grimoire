import { useEffect, useRef, useState } from 'react'
import type { LookupResult } from '@shared/types'
import { attrColor, poe2, rarityColor } from '@r/lib/bridge'

interface PaletteProps {
  onClose: () => void
}

const KIND_LABELS: Record<LookupResult['kind'], string> = {
  build: 'Build',
  skill: 'Skill',
  support: 'Support',
  unique: 'Unique',
  item: 'Item',
  notable: 'Notable',
  keystone: 'Keystone',
  rune: 'Rune',
  anoint: 'Anoint'
}

export function Palette({ onClose }: PaletteProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<LookupResult[]>([])
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    const focusInput = (): void => {
      inputRef.current?.focus()
    }
    focusInput()
    window.addEventListener('focus', focusInput)
    return () => {
      window.removeEventListener('focus', focusInput)
    }
  }, [])

  useEffect(() => {
    let alive = true
    void poe2
      .invoke('lookup', query)
      .then((res) => {
        if (!alive) return
        setResults(Array.isArray(res) ? res : [])
        setSelected(0)
      })
      .catch(() => {
        if (alive) setResults([])
      })
    return () => {
      alive = false
    }
  }, [query])

  const activate = (item: LookupResult): void => {
    if (item.kind === 'build') {
      void poe2.invoke('library:open', item.guideKey ?? item.id, { tab: 'build' })
    } else if ((item.kind === 'skill' || item.kind === 'support') && item.guideKey) {
      void poe2.invoke('openBuildSection', item.guideKey, 'skills')
    } else if ((item.kind === 'notable' || item.kind === 'keystone') && item.guideKey) {
      void poe2.invoke('openBuildSection', item.guideKey, 'tree')
    } else if (item.guideKey) {
      void poe2.invoke('openBuildSection', item.guideKey, 'gear')
    }
    onClose()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelected((i) => (results.length > 0 ? (i + 1) % results.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelected((i) => (results.length > 0 ? (i - 1 + results.length) % results.length : 0))
    } else if (e.key === 'Enter' && results[selected]) {
      e.preventDefault()
      activate(results[selected])
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Global PoE 2 Search"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="palette-box">
        <div className="palette-input-row">
          <span style={{ color: 'var(--bronze-gilt)' }} aria-hidden="true">
            ⌕
          </span>
          <input
            ref={inputRef}
            type="text"
            className="palette-input"
            placeholder="Search saved builds, skills, supports, uniques, notables, anoints…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <span className="kbd">Esc</span>
        </div>

        <div className="palette-results" role="listbox">
          {results.length === 0 ? (
            <div style={{ padding: '20px 12px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.88em' }}>
              {query.trim()
                ? `No matches found for "${query.trim()}"`
                : 'Type to search builds, gems, supports, uniques, notables, runes, and anoints.'}
            </div>
          ) : (
            results.map((item, idx) => {
              const nameColor = item.rarity
                ? rarityColor(item.rarity)
                : item.attribute && item.attribute !== 'none'
                  ? attrColor(item.attribute)
                  : undefined
              return (
                <button
                  key={`${item.kind}:${item.id}:${idx}`}
                  type="button"
                  role="option"
                  aria-selected={idx === selected}
                  className={`palette-row ${idx === selected ? 'selected' : ''}`}
                  onMouseEnter={() => setSelected(idx)}
                  onClick={() => activate(item)}
                >
                  <div className="palette-row-main">
                    <span className="palette-row-name" style={nameColor ? { color: nameColor } : undefined}>
                      {item.name}
                    </span>
                    {item.subtitle && <span className="palette-row-sub">{item.subtitle}</span>}
                  </div>
                  <span className="palette-kind">{KIND_LABELS[item.kind]}</span>
                </button>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
