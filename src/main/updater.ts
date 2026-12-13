import { spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import {
  canonicalAllowedUpdateUrl,
  compareSemver,
  normalizeUpdateRepo,
  parseGithubRelease,
  parseSha256File,
  reconcileSha256,
  updateReleasesUrl,
  type UpdateReleaseInfo,
  type UpdateState
} from '@shared/updater'

export const MAX_INSTALLER_BYTES = 350 * 1024 * 1024
const MAX_CHECKSUM_BYTES = 64 * 1024
const MAX_REDIRECTS = 5
const METADATA_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const STARTUP_CHECK_DELAY_MS = 15_000
const PERIODIC_CHECK_MS = 4 * 60 * 60 * 1000
const INSTALLER_FILENAME_RE = /^PoE2Grimoire-Setup-\d+\.\d+\.\d+\.exe$/i

const WINDOWS_UPDATER_SCRIPT = [
  "$ErrorActionPreference = 'SilentlyContinue'",
  '$targetPid = [int]$env:POE2G_UPD_PID',
  '$installer = $env:POE2G_UPD_EXE',
  '$installDir = ($env:POE2G_UPD_DIR).TrimEnd("\\")',
  '$installPrefix = if ($installDir) { $installDir + "\\" } else { "" }',
  '$appExe = $env:POE2G_UPD_APP',
  '$expectedSha = ($env:POE2G_UPD_SHA256).ToLowerInvariant()',
  '$targetVer = $env:POE2G_UPD_VER',
  'if (-not $installer -or -not (Test-Path -LiteralPath $installer -PathType Leaf)) { exit 1 }',
  '$deadline = (Get-Date).AddSeconds(25)',
  'while ((Get-Date) -lt $deadline) {',
  '  $alive = Get-Process -Id $targetPid -ErrorAction SilentlyContinue',
  '  $siblings = Get-Process -Name PoE2Grimoire, TooltipReader -ErrorAction SilentlyContinue | Where-Object {',
  '    try { $_.Path -and $installPrefix -and $_.Path.StartsWith($installPrefix, [System.StringComparison]::OrdinalIgnoreCase) } catch { $false }',
  '  }',
  '  if (-not $alive -and -not $siblings) { break }',
  '  Start-Sleep -Milliseconds 250',
  '}',
  'if ($expectedSha) {',
  '  $sha = [System.Security.Cryptography.SHA256]::Create()',
  '  $fs = [System.IO.File]::OpenRead($installer)',
  '  try { $actualSha = [System.BitConverter]::ToString($sha.ComputeHash($fs)).Replace("-", "").ToLowerInvariant() } finally { $fs.Dispose(); $sha.Dispose() }',
  '  if ($actualSha -ne $expectedSha) {',
  '    Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue',
  '    if ($appExe -and (Test-Path -LiteralPath $appExe -PathType Leaf)) { Start-Process -FilePath $appExe }',
  '    exit 2',
  '  }',
  '}',
  '$psi = New-Object System.Diagnostics.ProcessStartInfo',
  '$psi.FileName = $installer',
  '$psi.Arguments = if ($installDir) { "/S --updated /D=" + $installDir } else { "/S --updated" }',
  '$psi.UseShellExecute = $false',
  '$psi.CreateNoWindow = $true',
  '$proc = [System.Diagnostics.Process]::Start($psi)',
  'if ($proc) { $proc.WaitForExit() }',
  '$ok = ($proc -and $proc.ExitCode -eq 0)',
  'if ($ok -and $appExe -and (Test-Path -LiteralPath $appExe -PathType Leaf)) {',
  '  $installedVer = (Get-Item -LiteralPath $appExe).VersionInfo.ProductVersion',
  '  if ($targetVer -and $installedVer -and $installedVer.StartsWith($targetVer)) {',
  '    Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue',
  '  }',
  '}',
  'if ($appExe -and (Test-Path -LiteralPath $appExe -PathType Leaf)) {',
  '  Start-Process -FilePath $appExe',
  '}'
].join('\n')

export function buildWindowsUpdaterScript(): string {
  return WINDOWS_UPDATER_SCRIPT
}

export function resolveWindowsPowerShellPath(): string {
  const sysRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows'
  return join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
}

export function hashFileSha256(filePath: string): Promise<string> {
  return new Promise((resolveHash, rejectHash) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', rejectHash)
    stream.on('end', () => resolveHash(hash.digest('hex').toLowerCase()))
  })
}

export interface AppUpdaterOptions {
  currentVersion: string
  repo?: string
  updatesDir: string
  isPackaged: boolean
  appExePath: string
  maxInstallerBytes?: number
  fetchImpl?: typeof fetch
  spawnImpl?: typeof spawn
  onQuit?: () => void
  onStateChange?: (state: UpdateState) => void
}

function safeUnlink(filePath: string): void {
  try {
    if (existsSync(filePath)) unlinkSync(filePath)
  } catch {
    /* ignore cleanup failure */
  }
}

async function renameWithRetry(src: string, dst: string): Promise<void> {
  const delays = [60, 160, 350]
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      safeUnlink(dst)
      renameSync(src, dst)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (attempt === delays.length || (code !== 'EPERM' && code !== 'EBUSY')) {
        throw err
      }
      await new Promise((r) => setTimeout(r, delays[attempt]))
    }
  }
}

function cleanStaleInstallers(updatesDir: string, keepFile: string): void {
  try {
    if (!existsSync(updatesDir)) return
    const keepLower = keepFile.toLowerCase()
    for (const name of readdirSync(updatesDir)) {
      if (name.toLowerCase() === keepLower) continue
      if (name.endsWith('.part') || /^PoE2Grimoire-Setup-.*\.exe$/i.test(name)) {
        try {
          rmSync(join(updatesDir, name), { force: true })
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
}

async function readBoundedText(res: Response, maxBytes: number): Promise<string | null> {
  const headerLen = Number(res.headers.get('content-length') ?? '0')
  if (Number.isFinite(headerLen) && headerLen > maxBytes) {
    await res.body?.cancel().catch(() => undefined)
    return null
  }
  if (!res.body) {
    const text = await res.text()
    return Buffer.byteLength(text, 'utf8') <= maxBytes ? text : null
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function isContainedRegularInstaller(updatesDir: string, candidatePath: string): boolean {
  try {
    if (!existsSync(updatesDir) || !existsSync(candidatePath)) return false
    const dirStat = lstatSync(updatesDir)
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return false
    const fileStat = lstatSync(candidatePath)
    if (!fileStat.isFile() || fileStat.isSymbolicLink()) return false
    const realDir = realpathSync(updatesDir)
    const realFile = realpathSync(candidatePath)
    if (dirname(realFile).toLowerCase() !== realDir.toLowerCase()) return false
    return INSTALLER_FILENAME_RE.test(basename(realFile))
  } catch {
    return false
  }
}

export class AppUpdater {
  private readonly currentVersion: string
  private readonly repo: string
  private readonly updatesDir: string
  private readonly isPackaged: boolean
  private readonly appExePath: string
  private readonly maxInstallerBytes: number
  private readonly fetchImpl: typeof fetch
  private readonly spawnImpl: typeof spawn
  private readonly onQuit: () => void
  private readonly onStateChange?: (state: UpdateState) => void

  private state: UpdateState
  private startupTimer: NodeJS.Timeout | null = null
  private periodicTimer: NodeJS.Timeout | null = null
  private checkPromise: Promise<UpdateState> | null = null
  private checkManualRequested = false
  private downloadPromise: Promise<UpdateState> | null = null
  private downloadAbort: AbortController | null = null
  private installPromise: Promise<{ ok: true } | { ok: false; error: string }> | null = null
  private disposed = false

  constructor(opts: AppUpdaterOptions) {
    this.currentVersion = opts.currentVersion
    this.repo = normalizeUpdateRepo(opts.repo)
    this.updatesDir = resolve(opts.updatesDir)
    this.isPackaged = opts.isPackaged
    this.appExePath = opts.appExePath
    this.maxInstallerBytes = opts.maxInstallerBytes ?? MAX_INSTALLER_BYTES
    this.fetchImpl = opts.fetchImpl ?? fetch
    this.spawnImpl = opts.spawnImpl ?? spawn
    this.onQuit = opts.onQuit ?? (() => undefined)
    this.onStateChange = opts.onStateChange

    this.state = {
      status: 'idle',
      currentVersion: this.currentVersion,
      repo: this.repo,
      releasesUrl: updateReleasesUrl(this.repo)
    }
  }

  getState(): UpdateState {
    return {
      ...this.state,
      ...(this.state.release
        ? { release: { ...this.state.release, highlights: [...this.state.release.highlights] } }
        : {}),
      ...(this.state.progress ? { progress: { ...this.state.progress } } : {})
    }
  }

  /** Renderer-safe snapshot omitting local filesystem path and multi-KB raw markdown body. */
  getPublicState(): UpdateState {
    const full = this.getState()
    delete full.downloadedPath
    if (full.release) {
      delete full.release.notes
    }
    return full
  }

  private emit(next: UpdateState): UpdateState {
    this.state = next
    if (!this.disposed) {
      this.onStateChange?.(this.getPublicState())
    }
    return this.getState()
  }

  private isBusyWithInstallOrDownload(): boolean {
    return (
      this.disposed ||
      this.downloadPromise !== null ||
      this.installPromise !== null ||
      this.state.status === 'downloading' ||
      this.state.status === 'installing'
    )
  }

  startAutoCheck(enabled: boolean): void {
    this.stopTimers()
    if (!enabled || this.disposed) return
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null
      void this.checkForUpdates({ manual: false })
    }, STARTUP_CHECK_DELAY_MS)
    this.startupTimer.unref?.()

    this.periodicTimer = setInterval(() => {
      void this.checkForUpdates({ manual: false })
    }, PERIODIC_CHECK_MS)
    this.periodicTimer.unref?.()
  }

  setAutoCheck(enabled: boolean): void {
    if (enabled) {
      if (!this.periodicTimer && !this.startupTimer) {
        this.startAutoCheck(true)
      }
    } else {
      this.stopTimers()
    }
  }

  private stopTimers(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer)
      this.startupTimer = null
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer)
      this.periodicTimer = null
    }
  }

  private async fetchAllowed(
    url: string,
    opts: { headers?: Record<string, string>; timeoutMs: number; signal?: AbortSignal }
  ): Promise<Response> {
    let currentUrl = canonicalAllowedUpdateUrl(url, this.repo)
    if (!currentUrl) {
      throw new Error('Blocked untrusted update URL')
    }
    const timeoutSignal = AbortSignal.timeout(opts.timeoutMs)
    const combinedSignal = opts.signal
      ? AbortSignal.any([opts.signal, timeoutSignal])
      : timeoutSignal

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await this.fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: combinedSignal,
        headers: {
          'User-Agent': `PoE2Grimoire/${this.currentVersion}`,
          ...(opts.headers ?? {})
        }
      })

      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        await res.body?.cancel().catch(() => undefined)
        if (!loc) throw new Error(`Redirect response ${res.status} missing location`)
        const nextUrl = canonicalAllowedUpdateUrl(new URL(loc, currentUrl).toString(), this.repo)
        if (!nextUrl) {
          throw new Error('Blocked redirect to untrusted host')
        }
        currentUrl = nextUrl
        continue
      }
      return res
    }
    throw new Error('Too many redirects while fetching update')
  }

  checkForUpdates(opts?: { manual?: boolean }): Promise<UpdateState> {
    const manual = opts?.manual === true
    if (this.isBusyWithInstallOrDownload()) {
      return Promise.resolve(this.getState())
    }
    if (this.checkPromise) {
      if (manual && !this.checkManualRequested) {
        this.checkManualRequested = true
        if (!this.isBusyWithInstallOrDownload()) {
          this.emit({ ...this.state, status: 'checking', error: undefined })
        }
      }
      return this.checkPromise
    }

    this.checkManualRequested = manual
    const previousState = this.getState()

    const run = async (): Promise<UpdateState> => {
      if (this.checkManualRequested && !this.isBusyWithInstallOrDownload()) {
        this.emit({
          ...this.state,
          status: 'checking',
          error: undefined
        })
      }

      try {
        const apiUrl = `https://api.github.com/repos/${this.repo}/releases/latest`
        const res = await this.fetchAllowed(apiUrl, {
          headers: { Accept: 'application/vnd.github+json' },
          timeoutMs: METADATA_TIMEOUT_MS
        })

        if (this.isBusyWithInstallOrDownload()) return this.getState()

        if (res.status === 404) {
          return this.emit({
            status: 'up-to-date',
            currentVersion: this.currentVersion,
            repo: this.repo,
            releasesUrl: updateReleasesUrl(this.repo),
            checkedAt: Date.now()
          })
        }
        if (res.status === 403 || res.status === 429) {
          throw new Error(`GitHub API rate limit (${res.status}). Try again later.`)
        }
        if (!res.ok) {
          throw new Error(`GitHub release check failed (HTTP ${res.status}).`)
        }

        const payload: unknown = await res.json()
        if (this.isBusyWithInstallOrDownload()) return this.getState()

        const parsed = parseGithubRelease(payload, this.currentVersion, this.repo)
        const checkedAt = Date.now()

        if (!parsed) {
          return this.emit({
            status: 'up-to-date',
            currentVersion: this.currentVersion,
            repo: this.repo,
            releasesUrl: updateReleasesUrl(this.repo),
            checkedAt
          })
        }

        const release: UpdateReleaseInfo = { ...parsed.release }
        let checksumMismatchError: string | undefined

        if (parsed.isNewer && release.installerName && release.checksumUrl) {
          try {
            const sumRes = await this.fetchAllowed(release.checksumUrl, {
              timeoutMs: METADATA_TIMEOUT_MS
            })
            if (sumRes.ok) {
              const text = await readBoundedText(sumRes, MAX_CHECKSUM_BYTES)
              if (text !== null) {
                const fileHash = parseSha256File(text, release.installerName)
                const reconciled = reconcileSha256(fileHash, release.expectedSha256 ?? null)
                if (reconciled.mismatch) {
                  release.expectedSha256 = undefined
                  release.canDownload = false
                  checksumMismatchError =
                    'Release checksum mismatch between SHA256 file and GitHub digest. Download manually from GitHub after verifying.'
                } else if (reconciled.sha256) {
                  release.expectedSha256 = reconciled.sha256
                  release.canDownload = Boolean(release.installerUrl)
                }
              }
            }
          } catch {
            // Fall back to GitHub asset digest if present; otherwise canDownload becomes false below.
          }
        }

        if (this.isBusyWithInstallOrDownload()) return this.getState()

        if (!release.expectedSha256 || !release.installerUrl) {
          release.canDownload = false
        }

        if (!parsed.isNewer) {
          return this.emit({
            status: 'up-to-date',
            currentVersion: this.currentVersion,
            repo: this.repo,
            releasesUrl: updateReleasesUrl(this.repo),
            checkedAt,
            release
          })
        }

        // Check if this exact verified installer is already staged safely on disk.
        if (release.canDownload && release.installerName && release.expectedSha256) {
          const staged = join(this.updatesDir, release.installerName)
          if (isContainedRegularInstaller(this.updatesDir, staged)) {
            try {
              const diskHash = await hashFileSha256(staged)
              if (this.isBusyWithInstallOrDownload()) return this.getState()
              if (diskHash === release.expectedSha256) {
                return this.emit({
                  status: 'ready',
                  currentVersion: this.currentVersion,
                  repo: this.repo,
                  releasesUrl: updateReleasesUrl(this.repo),
                  checkedAt,
                  release,
                  downloadedPath: staged
                })
              }
            } catch {
              /* ignore and re-download when requested */
            }
          }
        }

        return this.emit({
          status: 'available',
          currentVersion: this.currentVersion,
          repo: this.repo,
          releasesUrl: updateReleasesUrl(this.repo),
          checkedAt,
          release,
          ...(checksumMismatchError ? { error: checksumMismatchError } : {})
        })
      } catch (err) {
        if (this.isBusyWithInstallOrDownload()) return this.getState()
        const message = err instanceof Error ? err.message : 'Unable to check for updates.'
        if (!this.checkManualRequested) {
          // Stay silent on background errors without spurious IPC churn.
          this.state = previousState
          return this.getState()
        }
        // Preserve already-verified staged installer if a manual re-check fails offline.
        if (previousState.status === 'ready' && previousState.downloadedPath) {
          return this.emit({
            ...previousState,
            checkedAt: Date.now(),
            error: message
          })
        }
        return this.emit({
          ...previousState,
          status: 'error',
          downloadedPath: undefined,
          checkedAt: Date.now(),
          error: message
        })
      } finally {
        this.checkPromise = null
        this.checkManualRequested = false
      }
    }

    this.checkPromise = run()
    return this.checkPromise
  }

  downloadUpdate(): Promise<UpdateState> {
    if (this.downloadPromise) return this.downloadPromise
    if (this.installPromise || this.state.status === 'installing') {
      return Promise.resolve(this.getState())
    }

    const release = this.state.release
    if (
      !release ||
      compareSemver(release.version, this.currentVersion) <= 0 ||
      !release.canDownload ||
      !release.installerUrl ||
      !release.installerName ||
      !release.expectedSha256
    ) {
      return Promise.resolve(
        this.emit({
          ...this.state,
          status: 'error',
          error: 'No verified newer installer is available for in-app download. Open GitHub releases instead.'
        })
      )
    }

    const installerUrl = release.installerUrl
    const installerName = release.installerName
    const expectedSha256 = release.expectedSha256
    const targetPath = join(this.updatesDir, installerName)

    const controller = new AbortController()
    this.downloadAbort = controller

    const run = async (): Promise<UpdateState> => {
      if (
        this.state.status === 'ready' &&
        this.state.downloadedPath === targetPath &&
        isContainedRegularInstaller(this.updatesDir, targetPath)
      ) {
        try {
          if ((await hashFileSha256(targetPath)) === expectedSha256) {
            return this.getState()
          }
        } catch {
          /* proceed to download */
        }
      }

      mkdirSync(this.updatesDir, { recursive: true })
      const partPath = join(this.updatesDir, `${installerName}.${randomBytes(8).toString('hex')}.part`)
      const totalExpected = release.installerSize ?? 0

      this.emit({
        ...this.state,
        status: 'downloading',
        error: undefined,
        downloadedPath: undefined,
        progress: { downloaded: 0, total: totalExpected, percent: 0 }
      })

      let outStream: ReturnType<typeof createWriteStream> | null = null
      let streamClosed: Promise<void> | null = null
      let streamError: Error | null = null
      try {
        const res = await this.fetchAllowed(installerUrl, {
          timeoutMs: DOWNLOAD_TIMEOUT_MS,
          signal: controller.signal
        })

        if (!res.ok) {
          throw new Error(`Installer download failed (HTTP ${res.status}).`)
        }

        const headerLen = Number(res.headers.get('content-length') ?? '0')
        const total = Number.isFinite(headerLen) && headerLen > 0 ? headerLen : totalExpected
        if (total > this.maxInstallerBytes) {
          await res.body?.cancel().catch(() => undefined)
          throw new Error('Installer exceeds the safety size limit.')
        }
        if (!res.body) {
          throw new Error('Download response had no body.')
        }

        outStream = createWriteStream(partPath, { flags: 'wx' })
        outStream.on('error', (e) => {
          streamError = e
        })
        streamClosed = new Promise<void>((resolveClose) => {
          outStream!.once('close', () => resolveClose())
        })
        const hash = createHash('sha256')
        const reader = res.body.getReader()
        const onAbortRead = () => {
          void reader.cancel().catch(() => undefined)
        }
        controller.signal.addEventListener('abort', onAbortRead, { once: true })
        let downloaded = 0
        let lastEmitAt = 0
        let lastPercent = -1

        try {
          while (true) {
            if (controller.signal.aborted) {
              throw new DOMException('Aborted', 'AbortError')
            }
            if (streamError) throw streamError
            const { done, value } = await reader.read()
            if (done) break
            if (!value || value.byteLength === 0) continue

            downloaded += value.byteLength
            if (downloaded > this.maxInstallerBytes) {
              await reader.cancel().catch(() => undefined)
              throw new Error('Installer download exceeded the safety size limit.')
            }

            hash.update(value)
            if (!outStream.write(value)) {
              await new Promise<void>((resDrain, rejDrain) => {
                const onErr = (e: Error) => {
                  outStream?.off('drain', onDrain)
                  rejDrain(e)
                }
                const onDrain = () => {
                  outStream?.off('error', onErr)
                  resDrain()
                }
                outStream!.once('drain', onDrain)
                outStream!.once('error', onErr)
              })
            }

            const now = Date.now()
            const percent = total > 0 ? Math.min(99, Math.floor((downloaded / total) * 100)) : 0
            if (now - lastEmitAt >= 120 || percent >= lastPercent + 2) {
              lastEmitAt = now
              lastPercent = percent
              this.emit({
                ...this.state,
                status: 'downloading',
                progress: { downloaded, total, percent }
              })
            }
          }
        } finally {
          controller.signal.removeEventListener('abort', onAbortRead)
        }
        if (controller.signal.aborted) {
          throw new DOMException('Aborted', 'AbortError')
        }

        outStream.end()
        await streamClosed
        outStream = null
        streamClosed = null
        if (streamError) throw streamError

        const actualSha256 = hash.digest('hex').toLowerCase()
        if (actualSha256 !== expectedSha256) {
          safeUnlink(partPath)
          throw new Error('Downloaded installer failed SHA-256 checksum verification and was deleted.')
        }

        await renameWithRetry(partPath, targetPath)
        cleanStaleInstallers(this.updatesDir, installerName)

        return this.emit({
          ...this.state,
          status: 'ready',
          error: undefined,
          downloadedPath: targetPath,
          progress: { downloaded, total: total || downloaded, percent: 100 }
        })
      } catch (err) {
        if (outStream) {
          try {
            outStream.destroy()
          } catch {
            /* ignore */
          }
          if (streamClosed) {
            await streamClosed.catch(() => undefined)
          }
        }
        safeUnlink(partPath)

        // Treat ONLY explicit user cancellation as cancel; timeouts surface as errors.
        if (controller.signal.aborted) {
          return this.emit({
            ...this.state,
            status: 'available',
            progress: undefined,
            error: undefined
          })
        }

        const isTimeout = err instanceof Error && err.name === 'TimeoutError'
        const message = isTimeout
          ? 'Installer download timed out. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Installer download failed.'
        return this.emit({
          ...this.state,
          status: 'error',
          progress: undefined,
          downloadedPath: undefined,
          error: message
        })
      } finally {
        if (this.downloadAbort === controller) this.downloadAbort = null
        this.downloadPromise = null
      }
    }

    this.downloadPromise = run()
    return this.downloadPromise
  }

  cancelDownload(): void {
    if (this.downloadAbort) {
      this.downloadAbort.abort(new DOMException('Cancelled by user', 'AbortError'))
    }
  }

  installAndRestart(): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.installPromise) return this.installPromise

    const run = async (): Promise<{ ok: true } | { ok: false; error: string }> => {
      if (!this.isPackaged) {
        return {
          ok: false,
          error:
            'Automatic install is only available in the installed Windows app. Run the installer manually when testing in dev mode.'
        }
      }

      const downloadedPath = this.state.downloadedPath
      const expectedSha256 = this.state.release?.expectedSha256
      const targetVersion = this.state.release?.version
      if (this.state.status !== 'ready' || !downloadedPath || !expectedSha256 || !targetVersion) {
        return { ok: false, error: 'No verified update is ready to install yet.' }
      }

      const resolvedPath = resolve(downloadedPath)
      if (!isContainedRegularInstaller(this.updatesDir, resolvedPath)) {
        return { ok: false, error: 'Staged installer file is missing or invalid. Download the update again.' }
      }

      // Re-hash immediately before spawn (TOCTOU tamper defense; PowerShell re-verifies again after exit wait).
      const diskHash = await hashFileSha256(resolvedPath).catch(() => '')
      if (diskHash !== expectedSha256) {
        safeUnlink(resolvedPath)
        this.emit({
          ...this.state,
          status: 'error',
          downloadedPath: undefined,
          error: 'Staged installer failed final SHA-256 verification and was removed. Download again.'
        })
        return {
          ok: false,
          error: 'Staged installer failed final SHA-256 verification and was removed.'
        }
      }

      const encodedScript = Buffer.from(WINDOWS_UPDATER_SCRIPT, 'utf16le').toString('base64')
      const installDir = dirname(this.appExePath)

      let child: ChildProcess
      try {
        child = this.spawnImpl(
          resolveWindowsPowerShellPath(),
          [
            '-NoProfile',
            '-NonInteractive',
            '-WindowStyle',
            'Hidden',
            '-ExecutionPolicy',
            'Bypass',
            '-EncodedCommand',
            encodedScript
          ],
          {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            env: {
              ...process.env,
              POE2G_UPD_PID: String(process.pid),
              POE2G_UPD_EXE: resolvedPath,
              POE2G_UPD_DIR: installDir,
              POE2G_UPD_APP: this.appExePath,
              POE2G_UPD_SHA256: expectedSha256,
              POE2G_UPD_VER: targetVersion
            }
          }
        )
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start the Windows installer.'
        return { ok: false, error: msg }
      }

      if (typeof child?.once === 'function') {
        const spawnResult = await new Promise<{ ok: true } | { ok: false; error: string }>((resSpawn) => {
          const onSpawn = () => {
            child.off?.('error', onError)
            resSpawn({ ok: true })
          }
          const onError = (e: Error) => {
            child.off?.('spawn', onSpawn)
            resSpawn({ ok: false, error: e.message || 'Unable to launch updater helper.' })
          }
          child.once('spawn', onSpawn)
          child.once('error', onError)
        })
        if (!spawnResult.ok) return spawnResult
      }

      child.unref?.()

      this.emit({
        ...this.state,
        status: 'installing',
        error: undefined
      })
      this.onQuit()
      return { ok: true }
    }

    this.installPromise = run().finally(() => {
      if (this.state.status !== 'installing') {
        this.installPromise = null
      }
    })
    return this.installPromise
  }

  dispose(): void {
    this.disposed = true
    this.stopTimers()
    this.cancelDownload()
  }
}
