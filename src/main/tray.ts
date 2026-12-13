import { Menu, Tray, nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { CodexMode } from '@shared/types'
import type { UpdateState } from '@shared/updater'
import { mainDir } from './paths'

export interface TrayHandle {
  update(paused: boolean, peek: boolean, updateState?: UpdateState): void
  destroy(): void
}

export function iconPath(name = 'icon.png'): string | undefined {
  const candidates = [
    join(mainDir, '../../resources', name),
    join(process.resourcesPath ?? '', name),
    join(process.resourcesPath ?? '', 'resources', name)
  ]
  return candidates.find((p) => Boolean(p) && existsSync(p))
}

export function createTray(h: {
  toggle(): void
  setMode(m: CodexMode): void
  toggleCompanion(): void
  pause(on: boolean): void
  disablePeek(): void
  settings(tab?: 'inlay' | 'appearance' | 'ee2' | 'companions' | 'data'): void
  checkUpdates(): void
  installUpdate(): void
  quit(): void
}): TrayHandle | null {
  const p = iconPath('tray.png') ?? iconPath('icon.png') ?? iconPath('icon.ico')
  if (!p) return null
  const img = nativeImage.createFromPath(p)
  if (img.isEmpty()) return null

  const tray = new Tray(img)
  let lastRenderKey = ''
  const update = (paused: boolean, peek: boolean, updateState?: UpdateState) => {
    const status = updateState?.status ?? 'idle'
    const versionTag = updateState?.release ? `v${updateState.release.version}` : ''
    const pctBucket =
      status === 'downloading'
        ? Math.floor((updateState?.progress?.percent ?? 0) / 10) * 10
        : -1
    const renderKey = `${paused}|${peek}|${status}|${versionTag}|${pctBucket}`
    if (renderKey === lastRenderKey) return
    lastRenderKey = renderKey

    const updateAvailable = status === 'available' && Boolean(versionTag)
    const updateReady = status === 'ready' && Boolean(versionTag)
    const updateChecking = status === 'checking'
    const updateDownloading = status === 'downloading'
    const updateInstalling = status === 'installing'

    const tipParts = ['PoE2Grimoire']
    if (paused) tipParts.push('Paused')
    if (updateInstalling) tipParts.push(`Installing ${versionTag}`)
    else if (updateReady) tipParts.push(`Update ${versionTag} ready`)
    else if (updateAvailable) tipParts.push(`Update ${versionTag} available`)
    tray.setToolTip(tipParts.join(' · '))

    const updateMenuItem = updateInstalling
      ? { label: `Installing ${versionTag || 'update'}…`, enabled: false }
      : updateReady
        ? { label: `Install update ${versionTag} && Restart`, click: () => h.installUpdate() }
        : updateAvailable
          ? { label: `Update available (${versionTag})…`, click: () => h.settings('data') }
          : updateDownloading
            ? {
                label: `Downloading update (${pctBucket}%)…`,
                click: () => h.settings('data')
              }
            : updateChecking
              ? { label: 'Checking for updates…', enabled: false }
              : { label: 'Check for updates…', click: () => h.checkUpdates() }

    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: paused ? 'Resume overlays' : 'Pause all overlays', click: () => h.pause(!paused) },
        { label: paused ? 'Resume and show Grimoire' : 'Show / hide Grimoire', click: () => h.toggle() },
        { label: 'Disable Peek', enabled: peek, click: () => h.disablePeek() },
        { label: 'Toggle Skills Companion', click: () => h.toggleCompanion() },
        { type: 'separator' },
        { label: 'Overlay on Path of Exile 2', click: () => h.setMode('overlay') },
        { label: 'Separate window', click: () => h.setMode('window') },
        { type: 'separator' },
        updateMenuItem,
        { label: 'Settings', click: () => h.settings() },
        { label: 'Quit PoE2Grimoire', click: () => h.quit() }
      ])
    )
  }
  update(false, false)
  tray.on('click', () => h.toggle())
  return { update, destroy: () => tray.destroy() }
}
