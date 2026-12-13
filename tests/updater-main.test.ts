import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppUpdater, buildWindowsUpdaterScript, hashFileSha256 } from '../src/main/updater'
import { normalizeSettings, patchSettings } from '../src/main/settings'

function sha256(buf: Buffer | string): string {
  return createHash('sha256').update(buf).digest('hex')
}

function makeResponse(
  body: string | Buffer | Uint8Array | ReadableStream<Uint8Array>,
  init: { status?: number; headers?: Record<string, string> } = {}
): Response {
  const status = init.status ?? 200
  const headers = new Headers(init.headers ?? {})
  if (body instanceof ReadableStream) {
    return new Response(body, { status, headers })
  }
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body)
  return new Response(bytes, { status, headers })
}

describe('AppUpdater main process engine', () => {
  let tempDir: string
  let updatesDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'poe2g-updater-'))
    updatesDir = join(tempDir, 'updates')
  })

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true })
    } catch {
      /* best effort cleanup */
    }
  })

  it('discovers a newer GitHub release, reconciles SHA256 file + API digest, and tracks up-to-date state', async () => {
    const exeBytes = Buffer.from('fake-nsis-installer-payload-0.7.2')
    const exeHash = sha256(exeBytes)
    const releasePayload = {
      tag_name: 'v0.7.2',
      name: 'PoE2Grimoire v0.7.2',
      draft: false,
      prerelease: false,
      published_at: '2026-12-12T22:30:00Z',
      html_url: 'https://github.com/KatoGrey/PoE2Grimoire/releases/tag/v0.7.2',
      body: '### New\n- Auto-updater included.',
      assets: [
        {
          name: 'PoE2Grimoire-Setup-0.7.2.exe',
          size: exeBytes.length,
          digest: `sha256:${exeHash}`,
          browser_download_url:
            'https://github.com/KatoGrey/PoE2Grimoire/releases/download/v0.7.2/PoE2Grimoire-Setup-0.7.2.exe'
        },
        {
          name: 'SHA256-0.7.2.txt',
          size: 120,
          browser_download_url:
            'https://github.com/KatoGrey/PoE2Grimoire/releases/download/v0.7.2/SHA256-0.7.2.txt'
        }
      ]
    }

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(JSON.stringify(releasePayload), {
          headers: { 'content-type': 'application/json' }
        })
      }
      if (url.endsWith('SHA256-0.7.2.txt')) {
        return makeResponse(`${exeHash}  PoE2Grimoire-Setup-0.7.2.exe\n`)
      }
      throw new Error(`Unexpected URL: ${url}`)
    })

    const updater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\Users\\Exile\\AppData\\Local\\Programs\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const state = await updater.checkForUpdates({ manual: true })
    expect(state.status).toBe('available')
    expect(state.release?.version).toBe('0.7.2')
    expect(state.release?.canDownload).toBe(true)
    expect(state.release?.expectedSha256).toBe(exeHash)

    // Same version reports up-to-date
    const currentUpdater = new AppUpdater({
      currentVersion: '0.7.2',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\Program Files\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchMock as unknown as typeof fetch
    })
    const same = await currentUpdater.checkForUpdates({ manual: true })
    expect(same.status).toBe('up-to-date')
    expect(same.release?.version).toBe('0.7.2')
  })

  it('disables in-app download when SHA256 file disagrees with GitHub API asset digest', async () => {
    const exeHash = sha256('good-bytes')
    const wrongHash = sha256('different-bytes')
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: 100,
                digest: `sha256:${exeHash}`,
                browser_download_url:
                  'https://github.com/KatoGrey/PoE2Grimoire/releases/download/v0.7.2/PoE2Grimoire-Setup-0.7.2.exe'
              },
              {
                name: 'SHA256-0.7.2.txt',
                size: 100,
                browser_download_url:
                  'https://github.com/KatoGrey/PoE2Grimoire/releases/download/v0.7.2/SHA256-0.7.2.txt'
              }
            ]
          })
        )
      }
      return makeResponse(`${wrongHash}  PoE2Grimoire-Setup-0.7.2.exe\n`)
    })

    const updater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const state = await updater.checkForUpdates({ manual: true })
    expect(state.status).toBe('available')
    expect(state.release?.canDownload).toBe(false)
    expect(state.error).toMatch(/checksum mismatch/i)
  })

  it('keeps background errors silent while surfacing manual check failures', async () => {
    const fetchMock = vi.fn(async () => makeResponse('rate limited', { status: 403 }))
    const updater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchMock as unknown as typeof fetch
    })

    const bg = await updater.checkForUpdates({ manual: false })
    expect(bg.status).toBe('idle')
    expect(bg.error).toBeUndefined()

    const manual = await updater.checkForUpdates({ manual: true })
    expect(manual.status).toBe('error')
    expect(manual.error).toMatch(/403|rate limit/i)
  })

  it('follows allowlisted GitHub redirects, verifies SHA-256 on download, and rejects untrusted redirects', async () => {
    const exeBytes = Buffer.from('verified-windows-installer-binary')
    const exeHash = sha256(exeBytes)

    const fetchAllowed = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: exeBytes.length,
                digest: `sha256:${exeHash}`,
                browser_download_url:
                  'https://github.com/KatoGrey/PoE2Grimoire/releases/download/v0.7.2/PoE2Grimoire-Setup-0.7.2.exe'
              }
            ]
          })
        )
      }
      if (url.startsWith('https://github.com/')) {
        return new Response(null, {
          status: 302,
          headers: {
            location: 'https://objects.githubusercontent.com/release-asset-1/PoE2Grimoire-Setup-0.7.2.exe'
          }
        })
      }
      if (url.startsWith('https://objects.githubusercontent.com/')) {
        return makeResponse(exeBytes, {
          headers: { 'content-length': String(exeBytes.length) }
        })
      }
      throw new Error(`Unexpected url ${url}`)
    })

    const updater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchAllowed as unknown as typeof fetch
    })

    await updater.checkForUpdates({ manual: true })
    const dl = await updater.downloadUpdate()
    expect(dl.status).toBe('ready')
    expect(dl.downloadedPath).toBe(join(updatesDir, 'PoE2Grimoire-Setup-0.7.2.exe'))
    expect(existsSync(dl.downloadedPath!)).toBe(true)
    expect(await hashFileSha256(dl.downloadedPath!)).toBe(exeHash)

    // Untrusted redirect must fail cleanly and leave no staged file
    const evilDir = join(tempDir, 'evil-updates')
    const fetchEvil = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: exeBytes.length,
                digest: `sha256:${exeHash}`,
                browser_download_url:
                  'https://github.com/KatoGrey/PoE2Grimoire/releases/download/v0.7.2/PoE2Grimoire-Setup-0.7.2.exe'
              }
            ]
          })
        )
      }
      return new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example/malware.exe' }
      })
    })
    const evilUpdater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir: evilDir,
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchEvil as unknown as typeof fetch
    })
    await evilUpdater.checkForUpdates({ manual: true })
    const evilDl = await evilUpdater.downloadUpdate()
    expect(evilDl.status).toBe('error')
    expect(evilDl.error).toMatch(/untrusted/i)
    expect(existsSync(join(evilDir, 'PoE2Grimoire-Setup-0.7.2.exe'))).toBe(false)
  })

  it('deletes staged file on SHA-256 corruption or oversized download', async () => {
    const goodHash = sha256('expected-installer')
    const tamperedBytes = Buffer.from('corrupted-installer')

    const fetchCorrupt = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: tamperedBytes.length,
                digest: `sha256:${goodHash}`,
                browser_download_url:
                  'https://objects.githubusercontent.com/PoE2Grimoire-Setup-0.7.2.exe'
              }
            ]
          })
        )
      }
      return makeResponse(tamperedBytes, {
        headers: { 'content-length': String(tamperedBytes.length) }
      })
    })

    const updater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchCorrupt as unknown as typeof fetch
    })

    await updater.checkForUpdates({ manual: true })
    const res = await updater.downloadUpdate()
    expect(res.status).toBe('error')
    expect(res.error).toMatch(/checksum|sha-?256/i)
    expect(existsSync(updatesDir) ? readdirSync(updatesDir) : []).toEqual([])

    // Oversized stream rejected by maxInstallerBytes
    const bigBytes = Buffer.alloc(1024, 0x41)
    const fetchBig = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: 512,
                digest: `sha256:${sha256(bigBytes)}`,
                browser_download_url:
                  'https://objects.githubusercontent.com/PoE2Grimoire-Setup-0.7.2.exe'
              }
            ]
          })
        )
      }
      return makeResponse(bigBytes)
    })
    const cappedUpdater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir: join(tempDir, 'capped'),
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      maxInstallerBytes: 512,
      fetchImpl: fetchBig as unknown as typeof fetch
    })
    await cappedUpdater.checkForUpdates({ manual: true })
    const bigRes = await cappedUpdater.downloadUpdate()
    expect(bigRes.status).toBe('error')
    expect(bigRes.error).toMatch(/too large|size limit/i)
  })

  it('re-verifies SHA-256 before spawning install (TOCTOU guard), guards dev mode, and passes all paths via env vars', async () => {
    const exeBytes = Buffer.from('authentic-nsis-binary')
    const exeHash = sha256(exeBytes)
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: exeBytes.length,
                digest: `sha256:${exeHash}`,
                browser_download_url:
                  'https://objects.githubusercontent.com/PoE2Grimoire-Setup-0.7.2.exe'
              }
            ]
          })
        )
      }
      return makeResponse(exeBytes, { headers: { 'content-length': String(exeBytes.length) } })
    })

    const spawnMock = vi.fn(() => ({ unref: vi.fn() }))
    const quitMock = vi.fn()

    // 1. Unpackaged dev mode refuses overwrite cleanly
    const devUpdater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir: join(tempDir, 'dev'),
      isPackaged: false,
      appExePath: 'C:\\Dev\\PoE2Grimoire\\node_modules\\electron\\dist\\electron.exe',
      fetchImpl: fetchMock as unknown as typeof fetch,
      spawnImpl: spawnMock as never,
      onQuit: quitMock
    })
    await devUpdater.checkForUpdates({ manual: true })
    await devUpdater.downloadUpdate()
    const devInstall = await devUpdater.installAndRestart()
    expect(devInstall.ok).toBe(false)
    expect(spawnMock).not.toHaveBeenCalled()

    // 2. TOCTOU file tampering after download is caught before launch
    const updater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\My Apps & Games\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchMock as unknown as typeof fetch,
      spawnImpl: spawnMock as never,
      onQuit: quitMock
    })
    await updater.checkForUpdates({ manual: true })
    const ready = await updater.downloadUpdate()
    expect(ready.status).toBe('ready')

    // Tamper with staged installer on disk
    writeFileSync(ready.downloadedPath!, Buffer.from('swapped-after-download'))
    const tamperedInstall = await updater.installAndRestart()
    expect(tamperedInstall.ok).toBe(false)
    if (!tamperedInstall.ok) {
      expect(tamperedInstall.error).toMatch(/verification|tamper|checksum/i)
    }
    expect(spawnMock).not.toHaveBeenCalled()
    expect(existsSync(ready.downloadedPath!)).toBe(false)

    // 3. Clean re-download + valid install spawns absolute PowerShell with env vars ONLY
    await updater.downloadUpdate()
    expect(updater.getPublicState().downloadedPath).toBeUndefined()
    const [ok1, ok2] = await Promise.all([updater.installAndRestart(), updater.installAndRestart()])
    expect(ok1).toEqual({ ok: true })
    expect(ok2).toEqual({ ok: true })
    expect(spawnMock).toHaveBeenCalledTimes(1)
    const [cmd, args, opts] = spawnMock.mock.calls[0] as unknown as [
      string,
      string[],
      { detached?: boolean; windowsHide?: boolean; env?: Record<string, string> }
    ]
    expect(cmd.toLowerCase()).toContain('windowspowershell\\v1.0\\powershell.exe')
    expect(args.join(' ')).not.toContain('My Apps & Games')
    expect(opts.detached).toBe(true)
    expect(opts.windowsHide).toBe(true)
    expect(opts.env?.POE2G_UPD_EXE).toBe(join(updatesDir, 'PoE2Grimoire-Setup-0.7.2.exe'))
    expect(opts.env?.POE2G_UPD_APP).toBe('C:\\My Apps & Games\\PoE2Grimoire\\PoE2Grimoire.exe')
    expect(opts.env?.POE2G_UPD_DIR).toBe('C:\\My Apps & Games\\PoE2Grimoire')
    expect(opts.env?.POE2G_UPD_PID).toBe(String(process.pid))
    expect(opts.env?.POE2G_UPD_SHA256).toBe(exeHash)
    expect(opts.env?.POE2G_UPD_VER).toBe('0.7.2')
    expect(quitMock).toHaveBeenCalledTimes(1)

    // Static script uses ProcessStartInfo (no Start-Process trailing space bug), re-hashes SHA-256, and waits on TooltipReader
    const script = buildWindowsUpdaterScript()
    expect(script).toContain('$env:POE2G_UPD_EXE')
    expect(script).toContain('$env:POE2G_UPD_DIR')
    expect(script).toContain('$env:POE2G_UPD_APP')
    expect(script).toContain('$env:POE2G_UPD_SHA256')
    expect(script).toContain('System.Diagnostics.ProcessStartInfo')
    expect(script).toContain('UseShellExecute = $false')
    expect(script).toContain('/S --updated /D=')
    expect(script).toContain('TooltipReader')
    expect(script).toContain('SHA256')
  })

  it('refuses downloading an already-installed version and does not quit if spawn emits error', async () => {
    const exeBytes = Buffer.from('installer-payload')
    const exeHash = sha256(exeBytes)
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: exeBytes.length,
                digest: `sha256:${exeHash}`,
                browser_download_url:
                  'https://objects.githubusercontent.com/PoE2Grimoire-Setup-0.7.2.exe'
              }
            ]
          })
        )
      }
      return makeResponse(exeBytes, { headers: { 'content-length': String(exeBytes.length) } })
    })

    // Up-to-date instance cannot download same version
    const upToDate = new AppUpdater({
      currentVersion: '0.7.2',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir: join(tempDir, 'same'),
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchMock as unknown as typeof fetch
    })
    await upToDate.checkForUpdates({ manual: true })
    const blocked = await upToDate.downloadUpdate()
    expect(blocked.status).toBe('error')

    // Async spawn error must NOT invoke onQuit()
    const quitMock = vi.fn()
    const failSpawn = vi.fn(() => {
      const listeners = new Map<string, (e: Error) => void>()
      queueMicrotask(() => listeners.get('error')?.(new Error('spawn EACCES')))
      return {
        once: (ev: string, cb: (e: Error) => void) => listeners.set(ev, cb),
        off: (ev: string) => listeners.delete(ev),
        unref: vi.fn()
      }
    })
    const u = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir: join(tempDir, 'spawn-err'),
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchMock as unknown as typeof fetch,
      spawnImpl: failSpawn as never,
      onQuit: quitMock
    })
    await u.checkForUpdates({ manual: true })
    await u.downloadUpdate()
    const res = await u.installAndRestart()
    expect(res.ok).toBe(false)
    expect(quitMock).not.toHaveBeenCalled()
  })

  it('aborts cleanly on cancelDownload, deletes partial file, and returns to available state', async () => {
    const exeHash = sha256('full-payload')

    const fetchSlow = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/releases/latest')) {
        return makeResponse(
          JSON.stringify({
            tag_name: 'v0.7.2',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'PoE2Grimoire-Setup-0.7.2.exe',
                size: 1000,
                digest: `sha256:${exeHash}`,
                browser_download_url:
                  'https://objects.githubusercontent.com/PoE2Grimoire-Setup-0.7.2.exe'
              }
            ]
          })
        )
      }
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('chunk-1'))
          init?.signal?.addEventListener('abort', () => {
            try {
              controller.error(new DOMException('Aborted', 'AbortError'))
            } catch {
              /* already closed */
            }
          })
        }
      })
      return makeResponse(stream, { headers: { 'content-length': '1000' } })
    })

    const updater = new AppUpdater({
      currentVersion: '0.7.1',
      repo: 'KatoGrey/PoE2Grimoire',
      updatesDir,
      isPackaged: true,
      appExePath: 'C:\\PoE2Grimoire\\PoE2Grimoire.exe',
      fetchImpl: fetchSlow as unknown as typeof fetch
    })

    await updater.checkForUpdates({ manual: true })
    const p1 = updater.downloadUpdate()
    const p2 = updater.downloadUpdate()
    expect(p1).toBe(p2)

    await new Promise((r) => setTimeout(r, 15))
    updater.cancelDownload()
    const state = await p1

    expect(state.status).toBe('available')
    expect(state.error).toBeUndefined()
    expect(existsSync(updatesDir) ? readdirSync(updatesDir) : []).toEqual([])
  })

  it('normalizes and patches settings.updates safely', () => {
    const fresh = normalizeSettings({})
    expect(fresh.updates).toEqual({ autoCheck: true })

    const custom = normalizeSettings({
      updates: { autoCheck: false, dismissedVersion: 'v0.8.0' }
    })
    expect(custom.updates).toEqual({ autoCheck: false, dismissedVersion: '0.8.0' })

    const invalidDismiss = normalizeSettings({
      updates: { autoCheck: true, dismissedVersion: '../bad' }
    })
    expect(invalidDismiss.updates).toEqual({ autoCheck: true })

    const patched = patchSettings(custom, { updates: { autoCheck: true } })
    expect(patched.updates).toEqual({ autoCheck: true, dismissedVersion: '0.8.0' })
  })
})
