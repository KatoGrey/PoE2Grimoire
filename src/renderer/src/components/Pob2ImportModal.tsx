import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatRelativeTime, poe2 } from '@r/lib/bridge'
import '../styles/planner.css'

interface LocalBuild {
  name: string
  path: string
  modifiedAt: number
}

function cleanError(err: unknown): string {
  return err instanceof Error
    ? err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    : 'Could not import that PoB2 build.'
}

export function Pob2ImportButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        className="btn btn-sm native-launch"
        title="Import a Path of Building (PoE 2) share code or local .xml build"
        onClick={() => setOpen(true)}
      >
        Import PoB2
      </button>
      {open && createPortal(<Pob2Dialog onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function Pob2Dialog({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [code, setCode] = useState('')
  const [title, setTitle] = useState('')
  const [localBuilds, setLocalBuilds] = useState<LocalBuild[]>([])
  const [loadingLocal, setLoadingLocal] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const el = dialogRef.current
    if (!el) return
    el.showModal()
    void poe2
      .invoke('pob2:listLocal')
      .then((list) => setLocalBuilds(Array.isArray(list) ? list : []))
      .catch(() => setLocalBuilds([]))
      .finally(() => setLoadingLocal(false))
    return () => {
      if (el.open) el.close()
    }
  }, [])

  const runImport = async (fn: () => Promise<unknown>): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const res = await fn()
      if (res) onClose()
    } catch (err) {
      setError(cleanError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="plan-modal"
      onCancel={onClose}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label="Import Path of Building (PoE 2)"
    >
      <header>
        <div>
          <small>PATH OF BUILDING · POE 2</small>
          <h2>Import PoB2 Build</h2>
        </div>
        <button className="btn btn-sm" type="button" aria-label="Close PoB2 import" onClick={onClose}>
          ✕
        </button>
      </header>

      <div className="plan-content">
        <section style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <small>DETECTED LOCAL POB2 BUILDS</small>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => void runImport(() => poe2.invoke('pob2:importFile'))}
            >
              Browse .xml…
            </button>
          </div>

          {loadingLocal ? (
            <div style={{ fontSize: '0.86em', color: 'var(--ink-dim)' }}>Scanning Path of Building (PoE2) folder…</div>
          ) : localBuilds.length === 0 ? (
            <div style={{ fontSize: '0.86em', color: 'var(--ink-dim)' }}>
              No local builds found in Documents\Path of Building (PoE2)\Builds. Paste a share code below or browse for
              an .xml file.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gap: 4,
                maxHeight: 168,
                overflowY: 'auto',
                padding: 4,
                background: 'var(--surface-inset)',
                border: '1px solid var(--bronze-dark)'
              }}
            >
              {localBuilds.map((b) => (
                <div
                  key={b.path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '5px 8px',
                    borderBottom: '1px solid rgba(140, 114, 72, 0.2)'
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: '0.9em',
                        color: 'var(--ink-bright)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                      title={b.name}
                    >
                      {b.name}
                    </div>
                    <div style={{ fontSize: '0.76em', color: 'var(--ink-muted)' }}>
                      Modified {formatRelativeTime(b.modifiedAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy}
                    onClick={() => void runImport(() => poe2.invoke('pob2:importFile', b.path))}
                  >
                    Import
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="native-input" style={{ display: 'grid', gap: 8 }}>
          <small>PASTE POB2 SHARE CODE OR XML</small>
          <input
            type="text"
            className="field-input"
            placeholder="Optional build name (defaults to Ascendancy / Spec title)"
            value={title}
            disabled={busy}
            maxLength={120}
            onChange={(e) => setTitle(e.target.value)}
            aria-label="Build Name"
          />
          <textarea
            className="field-textarea"
            rows={5}
            placeholder="Paste a Path of Building (PoE 2) share code (eNq...) or raw <PathOfBuilding2> XML"
            value={code}
            disabled={busy}
            onChange={(e) => {
              setCode(e.target.value)
              if (error) setError('')
            }}
            aria-label="PoB2 Share Code or XML"
          />
          <div className="native-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !code.trim()}
              onClick={() =>
                void runImport(() => poe2.invoke('pob2:import', code, title.trim() || undefined))
              }
            >
              {busy ? 'Importing…' : 'Import PoB2 Build'}
            </button>
          </div>
        </section>

        {busy && <div role="status">Parsing Path of Building data…</div>}
        {error && (
          <div className="native-warning" role="alert">
            {error}
          </div>
        )}
      </div>
    </dialog>
  )
}
