import { app } from 'electron'
import { PoE2GrimoireApp } from './app'
import { isShots, isTest } from './paths'
import { markQuitting } from './windows/codex'

if (process.env.POE2G_DATA_DIR) {
  app.setPath('userData', process.env.POE2G_DATA_DIR)
}

app.setAppUserModelId('VoyageCode.PoE2Grimoire')

const single = isShots() || isTest() || app.requestSingleInstanceLock()
if (!single) {
  app.quit()
} else {
  let grimoire: PoE2GrimoireApp | null = null

  app.on('second-instance', () => grimoire?.showCodex(true))

  // Keep overlay windows responsive while Path of Exile 2 owns the GPU.
  app.commandLine.appendSwitch('disable-renderer-backgrounding')

  app.whenReady().then(async () => {
    grimoire = new PoE2GrimoireApp()
    await grimoire.start()
  })

  app.on('window-all-closed', () => {
    // Keep running in the tray; quitting is explicit.
  })

  app.on('before-quit', () => {
    markQuitting()
    grimoire?.shutdown()
  })
}
