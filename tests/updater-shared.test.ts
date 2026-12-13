import { describe, expect, it } from 'vitest'
import {
  DEFAULT_UPDATE_REPO,
  compareSemver,
  extractAssetSha256,
  extractReleaseHighlights,
  isAllowedUpdateUrl,
  parseGithubRelease,
  parseSemver,
  parseSha256File,
  reconcileSha256,
  shouldShowUpdateBanner,
  type UpdateState
} from '@shared/updater'

const GOOD_SHA = 'c6d7c7ed56628d35f30f5f323264cedf77c9b6c48464dfb036f0c3ebc18af37f'
const OTHER_SHA = '2452314cda021fc5e4302a53febdde899a41f69c55e1469e595c426a3a034daa'

describe('updater shared protocol', () => {
  it('parses and compares strict three-part semver versions', () => {
    expect(parseSemver('0.7.2')).toEqual([0, 7, 2])
    expect(parseSemver('v1.2.10')).toEqual([1, 2, 10])
    expect(parseSemver('v1.2.3-beta.1')).toBeNull()
    expect(parseSemver('not-a-version')).toBeNull()

    expect(compareSemver('0.7.2', '0.7.1')).toBeGreaterThan(0)
    expect(compareSemver('v0.7.10', '0.7.2')).toBeGreaterThan(0)
    expect(compareSemver('1.0.0', '0.99.99')).toBeGreaterThan(0)
    expect(compareSemver('v0.7.2', '0.7.2')).toBe(0)
    expect(compareSemver('0.7.1', '0.7.2')).toBeLessThan(0)
  })

  it('strictly allowlists only HTTPS GitHub release and asset hosts without credentials', () => {
    expect(isAllowedUpdateUrl('https://api.github.com/repos/KatoGrey/PoE2Grimoire/releases/latest')).toBe(true)
    expect(isAllowedUpdateUrl('https://github.com/KatoGrey/PoE2Grimoire/releases/download/v0.7.2/PoE2Grimoire-Setup-0.7.2.exe')).toBe(true)
    expect(isAllowedUpdateUrl('https://objects.githubusercontent.com/github-production-release-asset-123/file.exe')).toBe(true)
    expect(isAllowedUpdateUrl('https://release-assets.githubusercontent.com/github-production-release-asset-123/file.exe')).toBe(true)

    expect(isAllowedUpdateUrl('http://github.com/KatoGrey/PoE2Grimoire/releases')).toBe(false)
    expect(isAllowedUpdateUrl('https://github.com:8443/KatoGrey/PoE2Grimoire/releases')).toBe(false)
    expect(isAllowedUpdateUrl('https://evil.example/PoE2Grimoire-Setup-0.7.2.exe')).toBe(false)
    expect(isAllowedUpdateUrl('https://github.com.evil.example/file.exe')).toBe(false)
    expect(isAllowedUpdateUrl('https://user:pass@github.com/KatoGrey/PoE2Grimoire/releases')).toBe(false)
    expect(isAllowedUpdateUrl('file:///C:/Windows/System32/cmd.exe')).toBe(false)
    expect(isAllowedUpdateUrl('')).toBe(false)

    // Repo-scoped validation blocks other GitHub repos & non-release paths
    expect(
      isAllowedUpdateUrl('https://github.com/KatoGrey/PoE2Grimoire/releases/tag/v0.7.2', 'KatoGrey/PoE2Grimoire')
    ).toBe(true)
    expect(
      isAllowedUpdateUrl('https://github.com/attacker/phish/releases/tag/v0.7.2', 'KatoGrey/PoE2Grimoire')
    ).toBe(false)
    expect(
      isAllowedUpdateUrl('https://api.github.com/repos/attacker/repo/releases/latest', 'KatoGrey/PoE2Grimoire')
    ).toBe(false)
  })

  it('parses SHA256 checksum files and GitHub asset digests accurately', () => {
    const file = [
      `${GOOD_SHA}  PoE2Grimoire-Setup-0.7.2.exe`,
      `${OTHER_SHA} *PoE2Grimoire-0.7.2-Windows.zip`
    ].join('\r\n')

    expect(parseSha256File(file, 'PoE2Grimoire-Setup-0.7.2.exe')).toBe(GOOD_SHA)
    expect(parseSha256File(file, 'PoE2Grimoire-0.7.2-Windows.zip')).toBe(OTHER_SHA)
    expect(parseSha256File(file, 'PoE2Grimoire-Setup-0.9.9.exe')).toBeNull()
    expect(parseSha256File('not-a-hash  PoE2Grimoire-Setup-0.7.2.exe', 'PoE2Grimoire-Setup-0.7.2.exe')).toBeNull()

    expect(extractAssetSha256(`sha256:${GOOD_SHA.toUpperCase()}`)).toBe(GOOD_SHA)
    expect(extractAssetSha256('sha512:abc')).toBeNull()
    expect(extractAssetSha256(undefined)).toBeNull()
  })

  it('reconciles checksum file and API digests and flags mismatches', () => {
    expect(reconcileSha256(GOOD_SHA, GOOD_SHA)).toEqual({ sha256: GOOD_SHA, mismatch: false })
    expect(reconcileSha256(GOOD_SHA, null)).toEqual({ sha256: GOOD_SHA, mismatch: false })
    expect(reconcileSha256(null, GOOD_SHA)).toEqual({ sha256: GOOD_SHA, mismatch: false })
    expect(reconcileSha256(null, null)).toEqual({ sha256: null, mismatch: false })
    expect(reconcileSha256(GOOD_SHA, OTHER_SHA)).toEqual({ sha256: null, mismatch: true })
  })

  it('extracts concise markdown bullet highlights and skips download instruction sections', () => {
    const body = [
      '## PoE2Grimoire 0.7.2 for Windows x64',
      '',
      '### Which download do I need?',
      '- **PoE2Grimoire-0.7.2-Windows.zip** is the recommended first download.',
      '- **PoE2Grimoire-Setup-0.7.2.exe** is the installer on its own.',
      '- **SHA256-0.7.2.txt** lists checksums.',
      '',
      '### New in 0.7.2',
      '- **Auto-updater** checks GitHub releases quietly and verifies SHA-256.',
      '- **Duelist icons** restored across all 43 skills.',
      '* Faster passive route navigation.',
      '- Fourth bullet should be capped when maxItems is 3.'
    ].join('\n')

    expect(extractReleaseHighlights(body, 3)).toEqual([
      'Auto-updater checks GitHub releases quietly and verifies SHA-256.',
      'Duelist icons restored across all 43 skills.',
      'Faster passive route navigation.'
    ])
  })

  it('parses a newer GitHub release with installer and checksum assets', () => {
    const raw = {
      tag_name: 'v0.7.2',
      name: 'PoE2Grimoire v0.7.2',
      draft: false,
      prerelease: false,
      published_at: '2026-12-12T22:00:00Z',
      html_url: `https://github.com/${DEFAULT_UPDATE_REPO}/releases/tag/v0.7.2`,
      body: '### New\n- Added verified auto-updater.',
      assets: [
        {
          name: 'PoE2Grimoire-Setup-0.7.2.exe',
          size: 126828072,
          digest: `sha256:${GOOD_SHA}`,
          browser_download_url: `https://github.com/${DEFAULT_UPDATE_REPO}/releases/download/v0.7.2/PoE2Grimoire-Setup-0.7.2.exe`
        },
        {
          name: 'SHA256-0.7.2.txt',
          size: 194,
          browser_download_url: `https://github.com/${DEFAULT_UPDATE_REPO}/releases/download/v0.7.2/SHA256-0.7.2.txt`
        }
      ]
    }

    const parsed = parseGithubRelease(raw, '0.7.1')
    expect(parsed).not.toBeNull()
    expect(parsed?.isNewer).toBe(true)
    expect(parsed?.release.version).toBe('0.7.2')
    expect(parsed?.release.canDownload).toBe(true)
    expect(parsed?.release.installerName).toBe('PoE2Grimoire-Setup-0.7.2.exe')
    expect(parsed?.release.expectedSha256).toBe(GOOD_SHA)
    expect(parsed?.release.checksumUrl).toContain('SHA256-0.7.2.txt')

    const same = parseGithubRelease(raw, '0.7.2')
    expect(same?.isNewer).toBe(false)
  })

  it('ignores drafts and prereleases and marks releases without verified installer assets as manual-only', () => {
    const base = {
      tag_name: 'v0.8.0',
      name: 'PoE2Grimoire v0.8.0',
      draft: false,
      prerelease: false,
      published_at: '2026-12-13T00:00:00Z',
      html_url: `https://github.com/${DEFAULT_UPDATE_REPO}/releases/tag/v0.8.0`,
      body: '- Big update',
      assets: []
    }

    expect(parseGithubRelease({ ...base, draft: true }, '0.7.1')).toBeNull()
    expect(parseGithubRelease({ ...base, prerelease: true }, '0.7.1')).toBeNull()

    const noInstaller = parseGithubRelease(base, '0.7.1')
    expect(noInstaller?.isNewer).toBe(true)
    expect(noInstaller?.release.canDownload).toBe(false)

    // Installer present but neither checksum file nor API digest -> refuse unverified download
    const unverifiedExe = parseGithubRelease(
      {
        ...base,
        assets: [
          {
            name: 'PoE2Grimoire-Setup-0.8.0.exe',
            size: 120000000,
            browser_download_url: `https://github.com/${DEFAULT_UPDATE_REPO}/releases/download/v0.8.0/PoE2Grimoire-Setup-0.8.0.exe`
          }
        ]
      },
      '0.7.1'
    )
    expect(unverifiedExe?.release.canDownload).toBe(false)
  })

  it('rejects untrusted asset URLs inside GitHub release payloads', () => {
    const parsed = parseGithubRelease(
      {
        tag_name: 'v0.8.0',
        name: 'PoE2Grimoire v0.8.0',
        draft: false,
        prerelease: false,
        published_at: '2026-12-13T00:00:00Z',
        html_url: 'https://github.com/attacker/phish/releases/tag/v0.8.0',
        body: '',
        assets: [
          {
            name: 'PoE2Grimoire-Setup-0.8.0.exe',
            size: 120000000,
            digest: `sha256:${GOOD_SHA}`,
            browser_download_url: 'https://github.com/attacker/phish/releases/download/v0.8.0/PoE2Grimoire-Setup-0.8.0.exe'
          }
        ]
      },
      '0.7.1'
    )
    expect(parsed?.release.canDownload).toBe(false)
    expect(parsed?.release.installerUrl).toBeUndefined()
    expect(parsed?.release.htmlUrl).toBe(`https://github.com/${DEFAULT_UPDATE_REPO}/releases/tag/v0.8.0`)
  })

  it('shows update banner for newer versions and respects per-version dismissal', () => {
    const makeState = (status: UpdateState['status'], version = '0.8.0'): UpdateState => ({
      status,
      currentVersion: '0.7.2',
      repo: DEFAULT_UPDATE_REPO,
      releasesUrl: `https://github.com/${DEFAULT_UPDATE_REPO}/releases`,
      release: {
        version,
        tag: `v${version}`,
        name: `PoE2Grimoire v${version}`,
        publishedAt: '2026-12-13T00:00:00Z',
        htmlUrl: `https://github.com/${DEFAULT_UPDATE_REPO}/releases/tag/v${version}`,
        notes: '',
        highlights: [],
        canDownload: true
      }
    })

    expect(shouldShowUpdateBanner(makeState('available', '0.8.0'), { autoCheck: true })).toBe(true)
    expect(shouldShowUpdateBanner(makeState('available', '0.8.0'), { autoCheck: true, dismissedVersion: '0.8.0' })).toBe(false)
    // Next version resurfaces even when 0.8.0 was dismissed
    expect(shouldShowUpdateBanner(makeState('available', '0.8.1'), { autoCheck: true, dismissedVersion: '0.8.0' })).toBe(true)
    // Active download or ready install always remains visible
    expect(shouldShowUpdateBanner(makeState('downloading', '0.8.0'), { autoCheck: true, dismissedVersion: '0.8.0' })).toBe(true)
    expect(shouldShowUpdateBanner(makeState('ready', '0.8.0'), { autoCheck: true, dismissedVersion: '0.8.0' })).toBe(true)
    expect(shouldShowUpdateBanner(makeState('up-to-date', '0.7.2'), { autoCheck: true })).toBe(false)
  })
})
