import { useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { PlannerPreview } from '@shared/native-planner'
import { poe2 } from '@r/lib/bridge'
import { plannerPasteSource, plannerStageAt } from '@r/lib/planner-preview'
import '../styles/planner.css'

interface Props {
  buildKey?: string
  variant?: number
  pageUrl?: string
  level: number
  label?: string
  onOpen?: (open: boolean) => void
}
function message(e: unknown) {
  return e instanceof Error
    ? e.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
    : 'Could not process the build.'
}

export function PlannerButton(props: Props) {
  const [visible, set] = useState(false)
  function show(v: boolean) {
    set(v)
    props.onOpen?.(v)
  }
  return (
    <>
      <button
        type="button"
        className="btn btn-sm native-launch"
        title="Preview and save a native Path of Exile 2 .build file"
        onClick={() => show(true)}
      >
        {props.label || 'PoE 2 Planner'}
      </button>
      {visible && createPortal(<PlannerDialog {...props} close={() => show(false)} />, document.body)}
    </>
  )
}
function PlannerDialog({ buildKey, variant, pageUrl, level, close }: Props & { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  const [plan, setPlan] = useState<PlannerPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [saved, setSaved] = useState('')
  const [cloud, setCloud] = useState('')
  const [info, setInfo] = useState('')
  const [raw, setRaw] = useState('')
  const generation = useRef(0)
  const [files, setFiles] = useState<string[]>([])
  const [fromPage, setFromPage] = useState(!!buildKey)
  async function action(fn: () => Promise<void>) {
    const current = generation.current
    setBusy(true)
    setFailure('')
    setInfo('')
    try {
      await fn()
    } catch (e) {
      if (current === generation.current) setFailure(message(e))
    } finally {
      if (current === generation.current) setBusy(false)
    }
  }
  async function preview(
    source:
      | { key: string; variant?: number; pageUrl?: string }
      | { file: true }
      | { code: string }
      | { filename: string }
  ) {
    const current = ++generation.current
    if (!('file' in source)) setPlan(null)
    await action(async () => {
      for (let pass = 0; pass < 14 && current === generation.current; pass++) {
        const result = await poe2.invoke('planner:preview', source)
        if (current !== generation.current) return
        if (result) {
          setSaved('')
          setCloud('')
          setPlan(result)
          setFromPage('key' in source)
          return
        }
        if (!('key' in source)) return
        await new Promise((resolve) => setTimeout(resolve, 450))
      }
      if (current === generation.current)
        throw new Error(
          'No planner was captured. Open the embedded planner on Maxroll, paste a planner link or choose a .build file.'
        )
    })
  }
  useEffect(() => {
    const el = modal.current!
    el.showModal()
    void poe2
      .invoke('planner:local')
      .then(setFiles)
      .catch(() => setFiles([]))
    if (buildKey) void preview({ key: buildKey, variant, pageUrl })
    return () => {
      generation.current++
      el.close()
    }
  }, [])
  const stage = plan && plannerStageAt(plan.stages, level)
  const gggBuildId = plan?.gggBuildId
  const source = plannerPasteSource(raw)
  function paste() {
    if ('url' in source) {
      void action(async () => {
        const result = await poe2.invoke('library:addUrl', source.url)
        if (!result.ok) throw new Error(result.error)
        close()
      })
    } else void preview(source)
  }
  return (
    <dialog
      ref={modal}
      className="plan-modal"
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label="Path of Exile 2 Build Planner"
    >
      <header>
        <div>
          <small>PATH OF EXILE 2</small>
          <h2>Build Planner</h2>
        </div>
        <button className="btn btn-sm" type="button" aria-label="Close planner" onClick={close}>
          ✕
        </button>
      </header>
      <div className="plan-content">
        {files.length > 0 && (
          <div className="native-shelf">
            <select
              disabled={busy}
              className="field-select"
              aria-label="Installed PoE 2 builds"
              value=""
              onChange={(e) => {
                if (e.target.value) void preview({ filename: e.target.value })
              }}
            >
              <option value="">Open installed builds · {files.length}</option>
              {files.map((file) => (
                <option value={file} key={file}>
                  {file}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => void preview({ file: true })}
            >
              Browse…
            </button>
          </div>
        )}
        {plan && (
          <>
            <div className="native-title">
              <strong>{plan.name}</strong>
              <span>{[plan.className, plan.ascendancy, plan.author].filter(Boolean).join(' · ')}</span>
            </div>
            {buildKey && plan.variants.length > 1 && (
              <label>
                Export variant{' '}
                <select
                  className="field-select"
                  value={plan.variant}
                  disabled={busy}
                  onChange={(e) => void preview({ key: buildKey, variant: Number(e.target.value) })}
                >
                  {plan.variants.map((v) => (
                    <option key={v.index} value={v.index}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {plan.warnings.map((w, i) => (
              <p className="native-warning" key={i}>
                {w}
              </p>
            ))}
            <div className="native-actions">
              {plan.code && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  title="Copy the complete native .build JSON to the clipboard"
                  onClick={() =>
                    void action(async () => {
                      await poe2.invoke('planner:copy', plan.code)
                      setInfo('Copied native .build JSON')
                    })
                  }
                >
                  Copy code
                </button>
              )}
              {gggBuildId && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  title={'GGG build ID supplied by Maxroll · ' + gggBuildId}
                  onClick={() =>
                    void action(async () => {
                      await poe2.invoke('app:copy', gggBuildId)
                      setInfo('Copied GGG build ID · ' + gggBuildId)
                    })
                  }
                >
                  Copy GGG build ID
                </button>
              )}
            </div>
            {gggBuildId && (
              <div className="native-dest">
                <small>GGG BUILD ID FROM MAXROLL</small>
                <div className="selectable">{gggBuildId}</div>
              </div>
            )}
            {info && (
              <div className="native-success" role="status">
                {info}
              </div>
            )}
            {plan.code && (
              <div className="native-counts">
                {[
                  [plan.passives, 'Passives'],
                  [plan.skills, 'Skill groups'],
                  [plan.supports, 'Links'],
                  [plan.slots, 'Gear hints']
                ].map(([count, title]) => (
                  <div key={title}>
                    <b>{count}</b>
                    <span>{title}</span>
                  </div>
                ))}
              </div>
            )}
            {plan.stages.length > 0 && (
              <section>
                <small>GUIDE STEPS · YOUR LEVEL {level}</small>
                {plan.stages.map((s, i) => (
                  <div key={i} className={'native-stage ' + (s === stage ? 'now' : '')}>
                    <b>{s.minLevel ? 'Lv ' + s.minLevel + (s.maxLevel ? '–' + s.maxLevel : '+') : '—'}</b>
                    <span>
                      {s.name} {s === stage ? ' · current' : ''}
                    </span>
                    <span>{s.skills} skills</span>
                  </div>
                ))}
              </section>
            )}
            {plan.code && (
              <>
                <details>
                  <summary>View native build code</summary>
                  <textarea
                    className="field-textarea"
                    rows={6}
                    readOnly
                    value={plan.code}
                    onFocus={(e) => e.target.select()}
                  />
                </details>
                <div className="native-dest">
                  <small>{saved ? 'SAVED TO' : 'GAME PLANNER FOLDER'}</small>
                  <div className="selectable">{saved || plan.directory}</div>
                  {saved
                    ? 'Select the new build in PoE 2’s Build Planner.'
                    : 'Existing files are kept. Matching names get a numbered copy.'}
                </div>
                <div className="native-actions">
                  {!fromPage && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() =>
                        void action(async () => {
                          await poe2.invoke('planner:import', plan.code)
                          close()
                        })
                      }
                    >
                      Add to Library
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy || !!saved}
                    className="btn btn-primary"
                    onClick={() => void action(async () => setSaved(await poe2.invoke('planner:save', plan.code)))}
                  >
                    {saved ? '✓ Saved' : 'Save to PoE 2'}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => void action(() => poe2.invoke('planner:folder'))}
                  >
                    Open folder
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || !!cloud}
                    title="Save a copy in Downloads and open the official upload page. You choose what to upload."
                    onClick={() =>
                      void action(async () => setCloud((await poe2.invoke('planner:cloud', plan.code)) ?? ''))
                    }
                  >
                    {cloud ? '✓ Exported' : 'GeForce NOW · Export'}
                  </button>
                </div>
              </>
            )}
            {fromPage && buildKey && pageUrl && (
              <div className="native-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void action(async () => {
                      const result = await poe2.invoke('library:addUrl', pageUrl)
                      if (!result.ok) throw new Error(result.error)
                      if (plan.variant !== undefined) {
                        await poe2.invoke('library:variant', buildKey, plan.variant)
                        await poe2.invoke('library:follow', buildKey, plan.variant)
                      }
                      close()
                    })
                  }
                >
                  Follow in Grimoire
                </button>
              </div>
            )}
          </>
        )}
        {cloud && (
          <div className="native-success" role="status">
            Choose this file on the PoE 2 website, then subscribe to the build. No file was sent automatically.
            <br />
            {cloud}
          </div>
        )}
        {busy && <div role="status">Preparing build…</div>}
        {failure && (
          <div className="native-warning" role="alert">
            {failure}
          </div>
        )}
        {!busy && (
          <details open={!plan || undefined} className="native-input">
            <summary>Use a link, code or file</summary>
            <textarea
              className="field-textarea"
              aria-label="Build code"
              rows={4}
              value={raw}
              placeholder="Maxroll link, planner ID like 5b9x6007, or Path of Exile 2 .build JSON"
              maxLength={2097152}
              onChange={(e) => setRaw(e.target.value)}
            />
            <div className="native-actions">
              <button type="button" className="btn btn-primary" disabled={!raw.trim()} onClick={paste}>
                {'url' in source ? 'Open in Grimoire' : 'Preview code'}
              </button>
              <button type="button" className="btn" onClick={() => void preview({ file: true })}>
                Choose .build
              </button>
              {buildKey && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void preview({ key: buildKey, variant, pageUrl })}
                >
                  Reload guide
                </button>
              )}
            </div>
          </details>
        )}
      </div>
    </dialog>
  )
}
