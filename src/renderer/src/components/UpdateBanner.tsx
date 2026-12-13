import { shouldShowUpdateBanner } from '@shared/updater'
import type { AppState } from '@shared/types'
import { poe2 } from '@r/lib/bridge'

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function UpdateBanner({
  state,
  onOpenUpdates
}: {
  state: AppState
  onOpenUpdates: () => void
}) {
  const upd = state.update
  if (!shouldShowUpdateBanner(upd, state.settings.updates) || !upd?.release) return null

  const { release, status, progress } = upd
  const summary =
    status === 'installing'
      ? `Launching PoE2Grimoire v${release.version} installer…`
      : status === 'ready'
        ? 'SHA-256 verified and ready to install when you finish this zone.'
        : status === 'downloading'
          ? progress && progress.total > 0
            ? `Downloading ${progress.percent}% (${formatMb(progress.downloaded)} / ${formatMb(progress.total)})`
            : 'Downloading verified installer…'
          : !release.canDownload
            ? 'New release on GitHub (manual download).'
            : release.highlights[0] || `PoE2Grimoire v${release.version} is ready to download.`

  return (
    <div
      className={`upd-banner upd-${status}`}
      role="status"
      aria-live="polite"
      data-update-status={status}
    >
      <div className="upd-banner-copy">
        <span className="upd-dot" aria-hidden="true" />
        <strong className="upd-banner-title">
          {status === 'ready'
            ? `Update ready · v${release.version}`
            : status === 'downloading'
              ? `Updating · v${release.version}`
              : status === 'installing'
                ? `Installing · v${release.version}`
                : `Update available · v${release.version}`}
        </strong>
        <span className="upd-banner-text">{summary}</span>
      </div>

      {status === 'downloading' && (
        <div
          className="upd-progress"
          role="progressbar"
          aria-valuenow={progress?.percent ?? 0}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span className="upd-progress-fill" style={{ width: `${progress?.percent ?? 0}%` }} />
        </div>
      )}

      <div className="upd-banner-actions">
        {status === 'available' && release.canDownload && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void poe2.invoke('updater:download')}
          >
            Download
          </button>
        )}
        {status === 'available' && !release.canDownload && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void poe2.invoke('app:openExternal', release.htmlUrl)}
          >
            Releases ↗
          </button>
        )}
        {status === 'downloading' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void poe2.invoke('updater:cancel')}
          >
            Cancel
          </button>
        )}
        {status === 'ready' && (
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void poe2.invoke('updater:install')}
          >
            Install &amp; Restart
          </button>
        )}
        {status !== 'installing' && (
          <button type="button" className="btn btn-sm" onClick={onOpenUpdates}>
            Details
          </button>
        )}
        {status === 'available' && (
          <button
            type="button"
            className="upd-dismiss"
            aria-label={`Dismiss v${release.version} notification`}
            title={`Hide banner until a version newer than v${release.version} is released`}
            onClick={() => void poe2.invoke('updater:dismiss', release.version)}
          >
            ✕
          </button>
        )}
      </div>
    </div>
  )
}
