import { useMemo, useState, useRef } from 'react'
import type { AppState } from '@shared/types'
import type { Poe2BuildSheet } from '@shared/poe2-types'
import {
  POE2_REGEX_MAX_LEN,
  REGEX_CHIP_GROUPS,
  buildVendorRegexPresets,
  composeMixedRegex,
  type RegexPreset
} from '@shared/regex-builder'
import { Sigil } from '@r/components/Sigil'

export interface RegexBuilderProps {
  state: AppState
  sheet: Poe2BuildSheet | null
  copy: (text: string) => void
  pinText: (id: string, title: string, body: string) => void
  isPinned: (id: string) => boolean
}

export function RegexBuilder({ state, sheet, copy, pinText, isPinned }: RegexBuilderProps) {
  const composer = useRef<HTMLElement>(null)
  const presets = useMemo(
    () => buildVendorRegexPresets(sheet, state.ee2.config?.mapStats),
    [sheet, state.ee2.config?.mapStats]
  )

  const [selectedInclude, setSelectedInclude] = useState<string[]>([])
  const [selectedExclude, setSelectedExclude] = useState<string[]>([])
  const [customIncludeText, setCustomIncludeText] = useState('')
  const [customExcludeText, setCustomExcludeText] = useState('')

  const toggleChip = (term: string, mode: 'include' | 'exclude'): void => {
    const setter = mode === 'include' ? setSelectedInclude : setSelectedExclude
    setter((prev) => (prev.includes(term) ? prev.filter((x) => x !== term) : [...prev, term]))
  }

  const loadPresetIntoBuilder = (preset: RegexPreset): void => {
    setSelectedInclude(preset.id==='bases'?[]:[...preset.includeTerms])
    setSelectedExclude([...preset.excludeTerms])
    requestAnimationFrame(() => composer.current?.scrollIntoView({ block: 'start' }))
    setCustomIncludeText(preset.id==='bases'?preset.includeTerms.join(', '):'')
    setCustomExcludeText('')
  }

  const composed = useMemo(() => {
    const extraInc = customIncludeText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const extraExc = customExcludeText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    return composeMixedRegex({
      rawInclude: selectedInclude,
      literalInclude: extraInc,
      rawExclude: selectedExclude,
      literalExclude: extraExc,
      maxLen: POE2_REGEX_MAX_LEN
    })
  }, [selectedInclude, selectedExclude, customIncludeText, customExcludeText])

  const pct = Math.min(100, Math.round((composed.length / composed.maxLen) * 100))
  const meterClass =
    composed.truncated || composed.length >= 250 ? 'over' : composed.length >= 200 ? 'near' : ''
  const customPinId = 'regex-custom'

  return (
    <div className="tl-container">
      {/* 4 Build-Tailored Ready-to-Copy Presets */}
      <div className="tl-grid-2">
        {presets.map((preset) => {
          const pinId = `regex-preset-${preset.id}`
          const pinned = isPinned(pinId)
          return (
            <section key={preset.id} className="tl-panel">
              <div className="tl-panel-head">
                <span className="tl-panel-title">{preset.title}</span>
                <span className={`pill ${preset.truncated ? 'pill-warn' : 'pill-good'}`}>
                  {preset.length} / {POE2_REGEX_MAX_LEN}
                </span>
              </div>
              <div className="tl-panel-body">
                <span className="tl-muted">{preset.subtitle}</span>
                <div className="tl-regex-box">{preset.pattern}</div>
                {preset.truncated && (
                  <small className="tl-warn-banner">
                    Some terms did not fit. Review the pattern before copying.
                  </small>
                )}
                <div className="tl-row">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => copy(preset.pattern)}>
                    Copy Regex
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => loadPresetIntoBuilder(preset)}>
                    Customize
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${pinned ? 'btn-primary' : 'btn-ghost'}`}
                    onClick={() => pinText(pinId, preset.title, preset.pattern)}
                  >
                    <Sigil name="pin" />
                    {pinned ? 'Pinned' : 'Pin HUD'}
                  </button>
                </div>
              </div>
            </section>
          )
        })}
      </div>

      {/* Interactive Custom Regex Composer */}
      <section className="tl-panel" ref={composer}>
        <div className="tl-panel-head">
          <span className="tl-panel-title">Custom Vendor &amp; Stash Regex Builder</span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setSelectedInclude([])
              setSelectedExclude([])
              setCustomIncludeText('')
              setCustomExcludeText('')
            }}
          >
            Reset
          </button>
        </div>

        <div className="tl-panel-body">
          {(['include', 'exclude'] as const).map((mode) => {
            const terms = (mode === 'include' ? selectedInclude : selectedExclude).filter(
              (term) => !REGEX_CHIP_GROUPS.some((g) => g.chips.some((c) => c.term === term && c.mode === mode))
            )
            return terms.length ? (
              <div className="tl-row" key={mode}>
                <small className="tl-muted">Preset · {mode}</small>
                {terms.map((term) => (
                  <button
                    key={term}
                    className="btn btn-sm"
                    aria-label={'Remove ' + term}
                    onClick={() => toggleChip(term, mode)}
                  >
                    {term} ×
                  </button>
                ))}
              </div>
            ) : null
          })}
          {REGEX_CHIP_GROUPS.map((group) => (
            <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="tl-muted" style={{ fontWeight: 600, color: 'var(--bronze-sheen)' }}>
                {group.title}
              </span>
              <div className="tl-row" style={{ gap: 6 }}>
                {group.chips.map((chip) => {
                  const active =
                    chip.mode === 'include'
                      ? selectedInclude.includes(chip.term)
                      : selectedExclude.includes(chip.term)
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      className={`tl-chip-toggle ${chip.mode === 'exclude' ? 'exclude' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleChip(chip.term, chip.mode)}
                    >
                      <span>{chip.mode === 'exclude' ? '✕' : '+'}</span>
                      <span>{chip.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}

          <div className="tl-grid-2">
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="tl-muted">Extra Include Terms (comma-separated)</span>
              <input
                type="text"
                className="field-input"
                placeholder="e.g. siphoning wand, +2 to level, spirit"
                value={customIncludeText}
                onChange={(e) => setCustomIncludeText(e.target.value)}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="tl-muted">Extra Exclude Terms (comma-separated)</span>
              <input
                type="text"
                className="field-input"
                placeholder="e.g. reflect, temporal chains, chilled ground"
                value={customExcludeText}
                onChange={(e) => setCustomExcludeText(e.target.value)}
              />
            </label>
          </div>

          <div className="tl-meter-wrap">
            <div className="tl-row-between tl-muted">
              <span>PoE 2 Search Box Limit</span>
              <strong style={{ color: composed.truncated ? 'var(--verdict-bad)' : 'var(--bronze-sheen)' }}>
                {composed.length} / {composed.maxLen} chars
              </strong>
            </div>
            <div className="tl-meter-track">
              <div className={`tl-meter-fill ${meterClass}`} style={{ width: `${pct}%` }} />
            </div>
            {composed.truncated && (
              <div className="tl-warn-banner">
                Exceeded PoE 2’s 250-character search limit — trailing terms were trimmed so the regex pastes
                cleanly in game.
              </div>
            )}
          </div>

          <div className="tl-regex-box">
            {composed.pattern || 'Toggle chips above or enter terms to compose a PoE 2 vendor/stash regex…'}
          </div>

          <div className="tl-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={!composed.pattern}
              onClick={() => copy(composed.pattern)}
            >
              Copy Regex
            </button>
            <button
              type="button"
              className={`btn ${isPinned(customPinId) ? 'btn-primary' : ''}`}
              disabled={!composed.pattern}
              onClick={() => pinText(customPinId, 'Custom PoE 2 Regex', composed.pattern)}
            >
              <Sigil name="pin" />
              {isPinned(customPinId) ? 'Pinned to HUD' : 'Pin to HUD'}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
