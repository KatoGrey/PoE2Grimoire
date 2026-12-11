import { Menu, Tray, nativeImage } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { CodexMode } from '@shared/types'
import { mainDir } from './paths'

export interface TrayHandle {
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
  settings(): void
  quit(): void
}): TrayHandle | null {
  const p = iconPath('tray.png') ?? iconPath('icon.png') ?? iconPath('icon.ico')
  if (!p) return null
  const img = nativeImage.createFromPath(p)
  if (img.isEmpty()) return null

  const tray = new Tray(img)
  tray.setToolTip('PoE2Grimoire')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show / hide Grimoire', click: () => h.toggle() },
      { label: 'Toggle Skills Companion', click: () => h.toggleCompanion() },
      { type: 'separator' },
      { label: 'Overlay on Path of Exile 2', click: () => h.setMode('overlay') },
      { label: 'Separate window', click: () => h.setMode('window') },
      { type: 'separator' },
      { label: 'Settings', click: () => h.settings() },
      { label: 'Quit PoE2Grimoire', click: () => h.quit() }
    ])
  )
  tray.on('click', () => h.toggle())
  return { destroy: () => tray.destroy() }
}
