import { useEffect, useState } from 'react'
import type { AppState } from '@shared/types'
import { compareSemver, type UpdateSettings } from '@shared/updater'
import { poe2 } from '@r/lib/bridge'

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatCheckedAt(ts: number | undefined, now: number): string {
  if (!ts) return 'Not checked yet'
  const diffSec = Math.max(0, Math.round((now - ts) / 1000))
  if (diffSec < 45) return 'Checked just now'
  if (diffSec < 3600) return `Checked ${Math.round(diffSec / 60)}m ago`
  return `Checked at ${new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

export function UpdatePanel({
  state,
  releasesPage,
  onPatchUpdates
}: {
  state: AppState
  releasesPage: string
  onPatchUpdates: (patch: Partial<UpdateSettings>) => void
}) {
  const upd = state.update
  const status = upd?.status ?? 'idle'
  const release = upd?.release
  const progress = upd?.progress
  const repoUrl = upd?.releasesUrl || releasesPage
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    setNow(Date.now())
    if (!upd?.checkedAt) return
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [upd?.checkedAt])

  const releaseIsNewer = Boolean(release && compareSemver(release.version, state.appVersion) > 0)
  const publishedMs = release?.publishedAt ? Date.parse(release.publishedAt) : Number.NaN

  const statusPill =
    status === 'checking'
      ? { label: 'Checking…', cls: '' }
      : status === 'up-to-date'
        ? { label: 'Up to date', cls: 'pill-good' }
        : status === 'available'
          ? { label: `v${release?.version ?? ''} available`, cls: 'pill-warn' }
          : status === 'downloading'
            ? { label: `Downloading ${progress?.percent ?? 0}%`, cls: 'pill-warn' }
            : status === 'ready'
              ? { label: `v${release?.version ?? ''} verified`, cls: 'pill-good' }
              : status === 'installing'
                ? { label: 'Installing…', cls: 'pill-good' }
                : status === 'error'
                  ? { label: releaseIsNewer ? 'Update error' : 'Check failed', cls: 'pill-bad' }
                  : { label: 'Not checked', cls: '' }

  const showReleaseCard =
    Boolean(release) &&
    (status === 'available' ||
      status === 'downloading' ||
      status === 'ready' ||
      status === 'installing' ||
      (status === 'error' && releaseIsNewer))

  return (
    <section className="settings-section upd-panel">
      <div className="upd-panel-head">
        <div className="settings-section-title">App Updates</div>
        <div className="upd-panel-pills">
          <span className="pill">v{state.appVersion}</span>
          <span className={`pill ${statusPill.cls}`}>{statusPill.label}</span>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-row-copy">
          <span className="setting-label">Check for updates automatically</span>
          <span className="setting-hint">
            Checks GitHub releases quietly on launch and every 4 hours. Never restarts mid-game.
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={state.settings.updates.autoCheck}
          aria-label="Check for updates automatically"
          className="poe-switch"
          onClick={() => onPatchUpdates({ autoCheck: !state.settings.updates.autoCheck })}
        >
          <span className="poe-switch-thumb" />
        </button>
      </div>

      <div className="upd-panel-meta">
        <span>{formatCheckedAt(upd?.checkedAt, now)}</span>
        {upd?.repo && <span>Source: github.com/{upd.repo}</span>}
      </div>

      {showReleaseCard && release && (
        <div className="upd-release-card">
          <div className="upd-release-head">
            <strong>{release.name || `PoE2Grimoire v${release.version}`}</strong>
            {Number.isFinite(publishedMs) && (
              <time dateTime={release.publishedAt}>{new Date(publishedMs).toLocaleDateString()}</time>
            )}
          </div>

          {release.highlights.length > 0 && (
            <ul className="upd-highlights">
              {release.highlights.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          )}

          {status === 'downloading' && (
            <div className="upd-panel-progress">
              <div
                className="upd-progress"
                role="progressbar"
                aria-valuenow={progress?.percent ?? 0}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span className="upd-progress-fill" style={{ width: `${progress?.percent ?? 0}%` }} />
              </div>
              <small>
                {progress && progress.total > 0
                  ? `${progress.percent}% · ${formatMb(progress.downloaded)} of ${formatMb(progress.total)}`
                  : 'Downloading installer…'}
              </small>
            </div>
          )}

          {status === 'ready' && (
            <p className="upd-verified-note">
              ✓ Installer SHA-256 verified against the published release checksum. Click{' '}
              <strong>Install &amp; Restart</strong> to update cleanly while preserving your builds and settings.
            </p>
          )}
        </div>
      )}

      {upd?.error && <div className="upd-error">{upd.error}</div>}

      <div className="upd-panel-actions">
        <button
          type="button"
          className="btn btn-sm"
          disabled={status === 'checking' || status === 'downloading' || status === 'installing'}
          onClick={() => void poe2.invoke('updater:check')}
        >
          {status === 'checking' ? 'Checking…' : 'Check for updates'}
        </button>

        {(status === 'available' || (status === 'error' && releaseIsNewer)) && release?.canDownload && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void poe2.invoke('updater:download')}
          >
            {status === 'error' ? `Retry download v${release.version}` : `Download v${release.version}`}
          </button>
        )}

        {status === 'downloading' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void poe2.invoke('updater:cancel')}
          >
            Cancel download
          </button>
        )}

        {status === 'ready' && release && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void poe2.invoke('updater:install')}
          >
            Install v{release.version} &amp; Restart
          </button>
        )}

        {(release?.htmlUrl || repoUrl) && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void poe2.invoke('app:openExternal', release?.htmlUrl || repoUrl)}
          >
            {release ? 'Release notes ↗' : 'GitHub releases ↗'}
          </button>
        )}
      </div>
    </section>
  )
}
