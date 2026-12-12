import { useEffect, useRef, useState } from 'react'
import { poe2 } from '@r/lib/bridge'
import { Sigil } from './Sigil'
import {
  copyRecords,
  isPortableKey,
  mergeRecords,
  type PortableRecords,
  type RestoreChoices,
  type RestorePreview
} from '@shared/portable-data'
import '../styles/backup.css'

type Notice = { text: string; problem?: boolean }
type Task = 'export' | 'import' | 'restore'
const failureText = {
  export: 'Could not save the backup. Check the destination and try again.',
  import: 'Could not open this file. Choose a PoE2Grimoire backup.',
  restore: 'Could not restore the backup. Review your Library before trying again.'
}

// Native file errors can include the full path to a private folder.
function message(text: string, fallback: string) {
  if (!text || /[\\/\n]|\bE[A-Z]{3,}\b|Error:/.test(text)) return fallback
  if (text === 'This backup contains invalid JSON.') return 'This file is damaged or incomplete. Try another backup.'
  return text
}

export function collectBackupRecords(store: Pick<Storage, 'key' | 'length' | 'getItem'>): PortableRecords {
  const records: PortableRecords = {}
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i)
    if (!key || !isPortableKey(key)) continue
    const raw = store.getItem(key)
    if (raw !== null) records[key] = raw
  }
  return copyRecords(records)
}

export async function restoreBackup(token: string, choices: RestoreChoices): Promise<Notice> {
  const result = await poe2.invoke('library:restore', token, choices).catch(() => {
    discard(token)
    return { ok: false as const, error: failureText.restore }
  })
  if (!result.ok) return { text: message(result.error, failureText.restore), problem: true }
  const text = message(result.message, 'Backup restored.')
  if (!choices.records || !result.records || !Object.keys(result.records).length) return { text }

  // Other windows receive native events. This window needs the changed keys
  // too, particularly for Journey, which listens for the current build only.
  const changed = new Map<string, string>()
  const { added, kept, failed } = mergeRecords(result.records, {
    getItem: (key) => localStorage.getItem(key),
    setItem(key, value) {
      localStorage.setItem(key, value)
      changed.set(key, value)
    }
  })
  for (const [key, newValue] of changed) {
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }))
  }
  const summary = [added && added + ' saved', kept && kept + ' kept locally', failed && failed + ' failed']
    .filter(Boolean).join(' · ')
  return { text: text.replace(/\.$/, '') + '. Progress and lists · ' + summary, problem: failed > 0 }
}

interface ReviewProps {
  preview: RestorePreview
  busy: boolean
  onCancel: () => void
  onRestore: (choices: RestoreChoices) => void
}

export function BackupReview({ preview, busy, onCancel, onRestore }: ReviewProps) {
  const { titles, duplicates, skipped, pins, character, appearance, records } = preview
  const [choices, setChoices] = useState<RestoreChoices>({
    builds: titles.length > 0,
    pins: pins > 0,
    records: records > 0,
    character: false,
    appearance: false
  })
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const created = preview.exportedAt ? Date.parse(preview.exportedAt) : NaN
  const available = !!(titles.length || pins || records || character || appearance)
  const selected = Object.values(choices).filter(Boolean).length
  const replace = [choices.character && 'character', choices.appearance && 'appearance'].filter(Boolean)
  const option = (key: keyof RestoreChoices, name: string, detail: string, count?: number) => (
    <label className="bk-choice" data-replace={key === 'character' || key === 'appearance'}>
      <input
        type="checkbox"
        name={key}
        checked={choices[key]}
        onChange={(event) => setChoices({ ...choices, [key]: event.currentTarget.checked })}
      />
      <span>
        <strong>{name}{count !== undefined && <b>{count}</b>}</strong>
        <small>{detail}</small>
      </span>
    </label>
  )

  return (
    <div className="bk-review">
      <header>
        <h3 ref={heading} tabIndex={-1}><Sigil name="library" /> Backup preview</h3>
        {Number.isFinite(created) && (
          <time dateTime={new Date(created).toISOString()}>
            {new Date(created).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        )}
      </header>
      <p className="bk-counts">
        {titles.length} new {titles.length === 1 ? 'build' : 'builds'} · {duplicates} {duplicates === 1 ? 'duplicate' : 'duplicates'} · {skipped} skipped
      </p>
      {titles.length > 0 && (
        <details>
          <summary>Review new builds</summary>
          <ul tabIndex={0} aria-label="New builds">
            {titles.map((name, i) => <li key={i}>{name}</li>)}
          </ul>
        </details>
      )}
      {available ? (
        <fieldset disabled={busy}>
          <legend>Choose what to restore</legend>
          {titles.length > 0 && option('builds', 'New builds', 'Keep existing builds and their notes. Skip duplicates.', titles.length)}
          {pins > 0 && option('pins', 'HUD pins',
            'Keep current pins and add what fits. Linked pins need their build in your Library.', pins)}
          {records > 0 && option('records', 'Progress and lists',
            'Merge Journey rewards. Keep local stash lists, watchlists, price goals and trade notes when both copies exist.', records)}
          {character && option('character', 'Replace my character',
            (character.name || 'Exile') + ' · Lv ' + character.level + ' · ' + character.items +
            (character.items === 1 ? ' item.' : ' items.') + ' Replaces your saved level and My Gear in Grimoire.')}
          {appearance && option('appearance', 'Replace appearance',
            'Apply the saved colors, size, opacity and motion. Keep your shortcuts and game settings.')}
        </fieldset>
      ) : (
        <p>Nothing new to restore. Your saved data is unchanged.</p>
      )}
      {available && (
        <p className="bk-selection" role="status" data-replace={!!replace.length}>
          {selected ? selected + ' selected' : 'Select at least one option.'}
          {replace.length > 0 && ' · Replaces your ' + replace.join(' and ')}
        </p>
      )}
      <div className="bk-actions">
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          {available ? 'Cancel' : 'Close'}
        </button>
        {available && (
          <button
            type="button"
            className={'btn ' + (replace.length ? 'btn-danger' : 'btn-primary')}
            disabled={busy || !selected}
            onClick={() => onRestore(choices)}
          >
            {busy ? 'Restoring…' : 'Restore selected'}
          </button>
        )}
      </div>
    </div>
  )
}

function discard(token: string) {
  void poe2.invoke('library:cancelRestore', token).catch(() => {})
}

export function BackupPanel() {
  const [preview, setPreview] = useState<RestorePreview>()
  const [busy, setBusy] = useState<Task>()
  const [notice, setNotice] = useState<Notice>()
  const mounted = useRef(true)
  const token = useRef<string | undefined>(undefined)
  const choose = useRef<HTMLButtonElement>(null)
  const back = useRef(false)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (token.current) discard(token.current)
    }
  }, [])
  useEffect(() => {
    if (back.current && !preview && !busy) {
      back.current = false
      choose.current?.focus()
    }
  }, [preview, busy])

  function cancel() {
    if (token.current) discard(token.current)
    token.current = undefined
    back.current = true
    setPreview(undefined)
  }

  async function run(task: Task, choices?: RestoreChoices) {
    if (busy) return
    setBusy(task)
    setNotice(undefined)
    try {
      if (task === 'export') {
        const result = await poe2.invoke('library:export', collectBackupRecords(localStorage))
        if (!mounted.current) return
        if (result.ok) setNotice({ text: 'Backup saved. Keep the file somewhere private.' })
        else if (result.error) setNotice({ text: message(result.error, failureText.export), problem: true })
      } else if (task === 'import') {
        const result = await poe2.invoke('library:import')
        if (result.ok) {
          if (!mounted.current) return discard(result.preview.token)
          token.current = result.preview.token
          setPreview(result.preview)
        } else if (mounted.current && result.error) {
          setNotice({ text: message(result.error, failureText.import), problem: true })
        }
      } else if (token.current && choices && Object.values(choices).some(Boolean)) {
        // The submitted restore finishes even if Settings closes. Do not
        // cancel it from the preview cleanup while the main window is busy.
        const selected = token.current
        token.current = undefined
        const report = await restoreBackup(selected, choices)
        if (mounted.current) setNotice(report)
      }
    } catch {
      if (mounted.current) setNotice({ text: failureText[task], problem: true })
    } finally {
      if (mounted.current) {
        if (task === 'restore') cancel()
        setBusy(undefined)
      }
    }
  }

  return (
    <div className="bk-panel" aria-busy={!!busy}>
      {preview ? (
        <BackupReview
          key={preview.token}
          preview={preview}
          busy={!!busy}
          onCancel={cancel}
          onRestore={(choices) => void run('restore', choices)}
        />
      ) : (
        <>
          <p><strong>Keep this file private.</strong> A backup includes your notes and saved gear.</p>
          <div className="bk-actions">
            <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void run('export')}>
              {busy === 'export' ? 'Saving…' : 'Export backup'}
            </button>
            <button type="button" ref={choose} className="btn" disabled={!!busy} onClick={() => void run('import')}>
              {busy === 'import' ? 'Reading…' : 'Import backup'}
            </button>
          </div>
          <small>Import opens a preview of your .json backup. Choose what to restore before anything changes.</small>
        </>
      )}
      {notice && <p className="bk-notice" role={notice.problem ? 'alert' : 'status'}>{notice.text}</p>}
    </div>
  )
}
