// Run with Node after npm run build. The child runs the unmodified production
// bundles in Electron's test mode, using only synthetic items and a fresh profile.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { setTimeout: delay } = require('node:timers/promises')

const root = path.resolve(__dirname, '..')
const entry = path.join(root, 'out/main/index.js')

function runIsolated() {
  assert.ok(fs.existsSync(entry), 'Run npm run build first')
  const temp = fs.realpathSync(os.tmpdir())
  const profile = fs.mkdtempSync(path.join(temp, 'poe2g-check-'))
  try {
    fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({
      setupDone: true, panelWidth: 460, journey: { enabled: false },
      inlay: { hover: false, prices: false, league: 'Standard' },
      ee2: { enabled: false, watchClipboard: false }, updates: { autoCheck: false }
    }))
    const env = { ...process.env, POE2G_TEST: '1', POE2G_DATA_DIR: profile }
    for (const name of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'POE2G_SHOTS']) delete env[name]
    const child = require('node:child_process').spawnSync(require('electron'), [
      '--user-data-dir=' + profile, __filename
    ], { cwd: root, env, windowsHide: true, stdio: 'inherit', timeout: 60000 })
    if (child.error) throw child.error
    assert.equal(child.status, 0, 'Windows overlay check failed')
  } finally {
    const actual = fs.realpathSync(profile)
    if (actual === profile && path.dirname(actual) === temp && path.basename(actual).startsWith('poe2g-check-')) {
      fs.rmSync(actual, { recursive: true, maxRetries: 6, retryDelay: 200 })
    }
  }
}

function gloves(name, life, cold, shield) {
  return ['Item Class: Gloves', 'Rarity: Rare', name, 'Torn Gloves', '--------',
    'Energy Shield: ' + shield, '--------', 'Item Level: 34', '--------',
    '+' + life + ' to maximum Life', '+' + cold + '% to Cold Resistance'].join('\n')
}

async function until(message, check) {
  const limit = Date.now() + 12000
  do {
    const result = await check()
    if (result) return result
    await delay(75)
  } while (Date.now() < limit)
  throw Error('Timed out waiting for ' + message)
}

async function verify() {
  const { app, BrowserWindow, session } = require('electron')
  assert.equal(process.env.POE2G_TEST, '1')
  assert.ok(process.env.POE2G_DATA_DIR)
  // Hidden desktop checks only need the DOM and IPC. Avoid GPU contexts on headless hosts.
  app.disableHardwareAcceleration()
  app.setAppPath(root)
  app.setPath('userData', process.env.POE2G_DATA_DIR)
  app.on('browser-window-created', (_, window) => {
    // Exercise visible-only deliveries while keeping test windows off the desktop.
    let visible = false
    for (const method of ['show', 'showInactive']) window[method] = () => { visible = true }
    window.hide = () => { visible = false }
    window.isVisible = () => visible
    for (const method of ['focus', 'moveTop']) window[method] = () => {}
  })
  await app.whenReady()
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] },
    (_, done) => done({ cancel: true }))
  await import(pathToFileURL(entry).href)
  const pageFor = name => {
    for (const win of BrowserWindow.getAllWindows()) {
      const page = win.webContents
      if (page.getURL().endsWith('/' + name + '.html') && !page.isLoadingMainFrame()) return page
    }
  }
  const main = await until('dock', () => pageFor('codex'))
  assert.equal(BrowserWindow.getAllWindows().length, 1, 'Unused overlays should not start at the desktop')
  BrowserWindow.fromWebContents(main).show()
  const js = source => main.executeJavaScript(source)
  const invoke = (...args) => js('window.poe2.invoke(...' + JSON.stringify(args) + ')')
  await until('main navigation', () => js('!!document.querySelector(".expedition-nav")'))
  await invoke('companion:toggle', 'skills')
  const drawer = await until('skills drawer', () => pageFor('companion'))
  const currentMode = () => drawer.executeJavaScript('document.querySelector(".comp-mode-pill.active")?.textContent')
  await until('skills mode', async () => (await currentMode()) === 'Skills')
  await invoke('companion:setMode', 'passives')
  await until('passives mode', async () => (await currentMode()) === 'Passives')
  await invoke('companion:close')
  assert.equal(BrowserWindow.fromWebContents(drawer).isVisible(), false)
  for (const [scene, count, value] of [['gloves', 8, 22], ['partial', 7, undefined], ['weapon', 6, 135]]) {
    const { field } = await invoke('inlay:practice', scene)
    assert.equal(field.rows.length, count, scene)
    assert.equal(field.goals[0].value, value, scene)
    assert.equal(field.incomplete, scene === 'partial', scene)
    assert.equal(field.cloud, false)
  }
  for (const browser of [false, true]) {
    await invoke('settings:patch', { geForceNow: true, geForceNowBrowser: browser })
    const { field } = await invoke('inlay:practice', 'gloves')
    assert.equal(field.cloud, true, 'Cloud preview must avoid local clipboard instructions')
  }
  await invoke('settings:patch', { geForceNow: false, geForceNowBrowser: false })
  assert.equal((await invoke('state:get')).recentChecks.length, 0, 'Previews must leave history empty')
  for (const item of [gloves('Corruption Hand', 22, 14, '1?'), gloves('Dusk Grasp', 62, 7, '21')]) {
    const result = await invoke('checks:paste', item, 'Standard')
    assert.ok(result.ok, result.error)
  }
  await invoke('ui:tab', 'trade')
  await until('Compare drops', () => js('!!document.querySelector(".dc-panel")'))
  await js('document.querySelector(".dc-panel").open = true')
  const deltas = () => js(`Object.fromEntries([...document.querySelectorAll('.dc-panel tbody tr')].map(tr =>
    [tr.cells[0].textContent, tr.cells[3].textContent]))`)
  const first = await until('measured item rows', async () => {
    const rows = await deltas()
    if (rows['Maximum life']) return rows
  })
  assert.ok(['+40', '−40'].includes(first['Maximum life']))
  assert.equal(first['Cold res.'], first['Maximum life'] === '+40' ? '−7%' : '+7%')
  assert.equal(first['Energy shield'], '—', 'Unread defence must not create a delta')
  await js('document.querySelector(".dc-tools button").click()')
  await until('reversed comparison', async () =>
    (await deltas())['Maximum life'] === (first['Maximum life'] === '+40' ? '−40' : '+40'))
  assert.equal((await invoke('state:get')).recentChecks.length, 2)
  console.log('Passed lazy startup, skills and passives, three practice cards, both cloud settings, two pastes, unread defence and column swap.')
}

if (process.versions.electron) {
  const { app } = require('electron')
  verify().then(() => app.quit(), error => {
    console.error(error)
    app.exit(1)
  })
} else {
  runIsolated()
}
