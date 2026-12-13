export const DEFAULT_UPDATE_REPO = 'KatoGrey/PoE2Grimoire'

const REPO_RE = /^[a-z0-9-]+\/[a-z0-9_.-]+$/i
const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)$/
const SHA256_RE = /^[a-f0-9]{64}$/i
const DOWNLOAD_HEADING_RE = /\b(download|install|windows\s*x64|checksum|sha-?256|before you play)\b/i
const DOWNLOAD_BULLET_RE = /^(?:PoE2Grimoire-|SHA256-)/i

const ALLOWED_UPDATE_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error'

export interface UpdateReleaseInfo {
  version: string
  tag: string
  name: string
  publishedAt: string
  htmlUrl: string
  notes?: string
  highlights: string[]
  installerName?: string
  installerUrl?: string
  installerSize?: number
  checksumUrl?: string
  expectedSha256?: string
  canDownload: boolean
}

export interface UpdateProgress {
  downloaded: number
  total: number
  percent: number
}

export interface UpdateState {
  status: UpdateStatus
  currentVersion: string
  repo: string
  releasesUrl: string
  checkedAt?: number
  release?: UpdateReleaseInfo
  progress?: UpdateProgress
  error?: string
  downloadedPath?: string
}

export interface UpdateSettings {
  autoCheck: boolean
  dismissedVersion?: string
}

export function normalizeUpdateRepo(repo?: string): string {
  const trimmed = typeof repo === 'string' ? repo.trim() : ''
  if (!REPO_RE.test(trimmed)) return DEFAULT_UPDATE_REPO
  const [, name] = trimmed.split('/')
  if (!name || name === '.' || name === '..' || name.includes('..')) return DEFAULT_UPDATE_REPO
  return trimmed
}

export function updateReleasesUrl(repo?: string): string {
  return `https://github.com/${normalizeUpdateRepo(repo)}/releases`
}

export function parseSemver(raw: string): [number, number, number] | null {
  if (typeof raw !== 'string') return null
  const m = SEMVER_RE.exec(raw.trim())
  if (!m) return null
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3])
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null
  }
  return [major, minor, patch]
}

export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return 0
  if (pa[0] !== pb[0]) return pa[0] - pb[0]
  if (pa[1] !== pb[1]) return pa[1] - pb[1]
  return pa[2] - pb[2]
}

export function canonicalAllowedUpdateUrl(raw: string, repo?: string): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'https:') return null
    if (parsed.port !== '') return null
    if (parsed.username || parsed.password) return null
    const host = parsed.hostname.toLowerCase()
    if (!ALLOWED_UPDATE_HOSTS.has(host)) return null

    if (repo) {
      const safeRepoLower = normalizeUpdateRepo(repo).toLowerCase()
      const pathLower = parsed.pathname.toLowerCase()
      if (host === 'github.com' && !pathLower.startsWith(`/${safeRepoLower}/releases/`)) {
        return null
      }
      if (host === 'api.github.com' && !pathLower.startsWith(`/repos/${safeRepoLower}/releases/`)) {
        return null
      }
    }
    return parsed.toString()
  } catch {
    return null
  }
}

export function isAllowedUpdateUrl(raw: string, repo?: string): boolean {
  return canonicalAllowedUpdateUrl(raw, repo) !== null
}

export function parseSha256File(text: string, filename: string): string | null {
  if (typeof text !== 'string' || !filename) return null
  const target = filename.trim().toLowerCase()
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line)
    if (!match) continue
    const fileToken = match[2].trim().replace(/^\.?[\\/]/, '').toLowerCase()
    if (fileToken === target) {
      return match[1].toLowerCase()
    }
  }
  return null
}

export function extractAssetSha256(digest: unknown): string | null {
  if (typeof digest !== 'string') return null
  const match = /^sha256:([a-f0-9]{64})$/i.exec(digest.trim())
  return match ? match[1].toLowerCase() : null
}

export function reconcileSha256(
  fromFile: string | null,
  fromApi: string | null
): { sha256: string | null; mismatch: boolean } {
  const fileHash = fromFile && SHA256_RE.test(fromFile) ? fromFile.toLowerCase() : null
  const apiHash = fromApi && SHA256_RE.test(fromApi) ? fromApi.toLowerCase() : null
  if (fileHash && apiHash) {
    if (fileHash !== apiHash) return { sha256: null, mismatch: true }
    return { sha256: fileHash, mismatch: false }
  }
  return { sha256: fileHash ?? apiHash ?? null, mismatch: false }
}

function stripInlineMarkdown(line: string): string {
  return line
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractReleaseHighlights(body: string, maxItems = 4): string[] {
  if (typeof body !== 'string' || !body.trim()) return []
  const primary: string[] = []
  const fallback: string[] = []
  let inDownloadSection = false

  for (const rawLine of body.split(/\r?\n/)) {
    const heading = /^#{1,6}\s+(.+)$/.exec(rawLine.trim())
    if (heading) {
      inDownloadSection = DOWNLOAD_HEADING_RE.test(heading[1])
      continue
    }
    const bullet = /^\s*[-*]\s+(.+)$/.exec(rawLine)
    if (!bullet) continue
    const cleaned = stripInlineMarkdown(bullet[1])
    if (!cleaned) continue

    if (inDownloadSection || DOWNLOAD_BULLET_RE.test(cleaned)) {
      if (fallback.length < maxItems) fallback.push(cleaned)
    } else {
      primary.push(cleaned)
      if (primary.length >= maxItems) break
    }
  }
  return primary.length > 0 ? primary : fallback
}

interface RawGithubAsset {
  name?: unknown
  size?: unknown
  digest?: unknown
  browser_download_url?: unknown
}

export function parseGithubRelease(
  payload: unknown,
  currentVersion: string,
  repo?: string
): { isNewer: boolean; release: UpdateReleaseInfo } | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const rec = payload as Record<string, unknown>
  if (rec.draft === true || rec.prerelease === true) return null
  const tag = typeof rec.tag_name === 'string' ? rec.tag_name.trim() : ''
  const parsedTag = parseSemver(tag)
  if (!parsedTag) return null
  const version = `${parsedTag[0]}.${parsedTag[1]}.${parsedTag[2]}`

  const safeRepo = normalizeUpdateRepo(repo)
  const fallbackHtmlUrl = `https://github.com/${safeRepo}/releases/tag/${encodeURIComponent(tag)}`
  const rawHtmlUrl = typeof rec.html_url === 'string' ? rec.html_url : ''
  const canonicalHtml = canonicalAllowedUpdateUrl(rawHtmlUrl, safeRepo)
  const htmlUrl =
    canonicalHtml && new URL(canonicalHtml).hostname.toLowerCase() === 'github.com'
      ? canonicalHtml
      : fallbackHtmlUrl

  const name =
    typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : `PoE2Grimoire v${version}`
  const publishedAt = typeof rec.published_at === 'string' ? rec.published_at : ''
  const notes = typeof rec.body === 'string' ? rec.body.trim() : ''
  const highlights = extractReleaseHighlights(notes)

  const expectedExe = `PoE2Grimoire-Setup-${version}.exe`
  const expectedChecksum = `SHA256-${version}.txt`
  const assets = Array.isArray(rec.assets) ? (rec.assets as RawGithubAsset[]) : []

  const exeAsset = assets.find(
    (a) => typeof a?.name === 'string' && a.name.toLowerCase() === expectedExe.toLowerCase()
  )
  const checksumAsset = assets.find(
    (a) => typeof a?.name === 'string' && a.name.toLowerCase() === expectedChecksum.toLowerCase()
  )

  const installerUrl =
    typeof exeAsset?.browser_download_url === 'string'
      ? (canonicalAllowedUpdateUrl(exeAsset.browser_download_url, safeRepo) ?? undefined)
      : undefined
  const installerSize =
    typeof exeAsset?.size === 'number' && Number.isFinite(exeAsset.size) && exeAsset.size > 0
      ? Math.round(exeAsset.size)
      : undefined
  const checksumUrl =
    typeof checksumAsset?.browser_download_url === 'string'
      ? (canonicalAllowedUpdateUrl(checksumAsset.browser_download_url, safeRepo) ?? undefined)
      : undefined
  const expectedSha256 = extractAssetSha256(exeAsset?.digest) ?? undefined

  const canDownload = Boolean(installerUrl && (expectedSha256 || checksumUrl))
  const isNewer = compareSemver(version, currentVersion) > 0

  return {
    isNewer,
    release: {
      version,
      tag,
      name,
      publishedAt,
      htmlUrl,
      notes,
      highlights,
      ...(installerUrl ? { installerName: expectedExe, installerUrl } : {}),
      ...(installerSize ? { installerSize } : {}),
      ...(checksumUrl ? { checksumUrl } : {}),
      ...(expectedSha256 ? { expectedSha256 } : {}),
      canDownload
    }
  }
}

export function shouldShowUpdateBanner(
  state: UpdateState | undefined,
  settings: UpdateSettings | undefined
): boolean {
  if (!state || !state.release) return false
  if (state.status === 'downloading' || state.status === 'ready' || state.status === 'installing') {
    return true
  }
  if (state.status !== 'available') return false
  if (settings?.dismissedVersion && settings.dismissedVersion === state.release.version) {
    return false
  }
  return true
}
