import { useState } from 'react'
import type { Ee2ConfigSummary } from '@shared/poe2-types'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import {
  OPTIONAL,
  shortcutBindings,
  shortcutFields,
  shortcutIssues,
  shortcutLabels,
  shortcutPatch,
  type ShortcutBindings
} from '@shared/shortcuts'
import { poe2 } from '@r/lib/bridge'

interface ShortcutSettingsProps {
  settings: Settings
  config?: Ee2ConfigSummary | null
}

export function ShortcutSettings({ settings, config }: ShortcutSettingsProps) {
  const [edits, setEdits] = useState<Partial<ShortcutBindings>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const current = shortcutBindings(settings)
  const values = { ...current, ...edits }
  const changed = shortcutFields.filter((field) => current[field] !== values[field])
  const issues = shortcutIssues(values, config)
  const canSave = !saving && changed.length > 0 && !changed.some((field) => issues[field])

  function stage(next: Partial<ShortcutBindings>) {
    setEdits(next)
    setSaved(false)
    setError('')
  }

  async function save() {
    if (!canSave) return
    setSaving(true)
    setError('')
    try {
      await poe2.invoke('settings:patch', shortcutPatch(settings, values))
      setEdits({})
      setSaved(true)
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
          : 'Could not save shortcuts.'
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      aria-label="Keyboard shortcuts"
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 9, minWidth: 0 }}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <div className="setting-hint">
        Match each panel to its single key in PoE 2. For Grimoire shortcuts, type a key or combination like
        Ctrl+F8. Clear an optional shortcut to disable it.
      </div>
      {shortcutFields.map((field) => {
        const optional = field !== 'skillsKey' && field !== 'passivesKey' && OPTIONAL.has(field)
        const id = 'shortcut-' + field
        const issue = issues[field]
        return (
          <div key={field} className="setting-row">
            <div className="setting-row-copy">
              <label htmlFor={id} className="setting-label">
                {shortcutLabels[field]}
              </label>
              {issue ? (
                <span
                  className="setting-hint"
                  id={id + '-error'}
                  style={{ color: '#ffb8b8', overflowWrap: 'anywhere' }}
                >
                  {issue}
                </span>
              ) : (
                optional && <span className="setting-hint">Optional</span>
              )}
            </div>
            <input
              id={id}
              type="text"
              className="field-input"
              style={{
                width: 'min(44%, 155px)',
                minWidth: 0,
                textAlign: 'center',
                borderColor: issue ? 'var(--verdict-bad)' : undefined
              }}
              value={values[field]}
              maxLength={56}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              aria-invalid={!!issue}
              aria-describedby={issue ? id + '-error' : undefined}
              placeholder={optional ? 'Off' : undefined}
              onChange={(event) => stage({ ...edits, [field]: event.target.value })}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation()
                  event.preventDefault()
                  const next = { ...edits }
                  delete next[field]
                  stage(next)
                  event.currentTarget.blur()
                }
              }}
            />
          </div>
        )
      })}
      <div className="setting-hint">
        Shift+F8 inspects the current tooltip. Ctrl+C copies an item in PoE 2.
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button type="submit" className="btn btn-sm btn-primary" disabled={!canSave}>
          {saving ? 'Saving…' : 'Save shortcuts'}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={saving}
          onClick={() => stage(shortcutBindings(DEFAULT_SETTINGS))}
        >
          Use defaults
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          disabled={!changed.length || saving}
          onClick={() => stage({})}
        >
          Revert
        </button>
      </div>
      {error && (
        <div className="setting-hint" role="alert" style={{ color: '#ffb8b8' }}>
          {error}
        </div>
      )}
      {saved && (
        <div className="setting-hint" role="status">
          Shortcuts saved.
        </div>
      )}
    </form>
  )
}
