# PoE2Grimoire Auto-Updater Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:test-driven-development and superpowers:verification-before-completion. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a zero-dependency, SHA-256-verified GitHub Releases auto-updater for PoE2Grimoire that quietly checks `KatoGrey/PoE2Grimoire` releases, alerts players in-app and in the tray without interrupting gameplay, downloads & verifies the Windows installer with live progress, and cleanly installs & restarts on click.

**Architecture:** Split into pure shared logic (`src/shared/updater.ts`: semver parsing/comparison, GitHub release payload normalization, checksum file parsing, HTTPS host allowlisting, release-notes excerpting) and main-process orchestration (`src/main/updater.ts`: scheduled & manual checks, redirect-validated streaming download with live SHA-256 verification, TOCTOU pre-launch re-hash, environment-variable-only detached Windows NSIS install+relaunch helper). Wire state into `AppState.update`, settings into `Settings.updates`, IPC channels restricted to `codex` only, a dismissible top update banner (`src/renderer/src/components/UpdateBanner.tsx`), an Updates card in `Settings → Data` (`src/renderer/src/components/UpdatePanel.tsx`), and status/actions in the System Tray menu.

**Tech Stack:** TypeScript strict, Node `node:crypto` / `node:fs` / `node:child_process`, Electron `net.fetch` (or Node `fetch` with strict manual redirect validation), React 19, Vitest. Zero new runtime dependencies.

## Global Constraints

- Zero new npm runtime dependencies (`npm audit --omit=dev --audit-level=high` stays at 0 findings).
- Never steal focus from Path of Exile 2, never auto-download without click, never auto-restart without explicit user click.
- Never execute any downloaded installer without a verified 64-hex SHA-256 match (checked at download completion AND re-checked immediately before spawn).
- Every updater IPC channel is authorized strictly for the `codex` renderer window (never `hud`, `companion`, or `bubble`).
- Never interpolate filesystem paths into shell strings; pass all paths to the detached Windows installer helper exclusively via environment variables (`POE2G_UPD_*`).
- `releasesPage()` with no arguments continues to return `''` (preserving existing unit test in `tests/shell-logic.test.ts`).

## Review Focus

1. **Corrupted or tampered installer / mismatched SHA-256 / TOCTOU swap before launch:** Download must fail and delete `.part` if SHA-256 differs from `SHA256-<ver>.txt` or GitHub `asset.digest`, if `SHA256-<ver>.txt` and `asset.digest` disagree, or if the file on disk is modified between download and `installAndRestart()`.
2. **Untrusted host or redirect (SSRF / hijack) & oversized downloads:** Reject non-HTTPS URLs, non-allowlisted hosts (`api.github.com`, `github.com`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`) on both initial requests AND every manual redirect hop (max 5 hops), and abort downloads exceeding `350 MiB`.
3. **Drafts, prereleases, missing installer or missing checksum:** Ignore drafts and prereleases; if a newer stable release lacks a valid `PoE2Grimoire-Setup-<ver>.exe` or lacks a valid 64-hex SHA-256 digest, surface manual-only update state (`canDownload: false`, link to release page) and refuse in-app download.
4. **Silent background errors vs explicit manual errors & dismissal semantics:** Background checks failing due to offline/rate-limit/404 must NOT disturb the player or overwrite a previously discovered update; manual checks show a clear error with retry. Dismissing `vX.Y.Z` hides the banner for `X.Y.Z` only and automatically re-appears for `X.Y.(Z+1)`.
5. **Concurrency, cancellation, dev mode, and custom install directory:** Concurrent `check()` or `download()` calls coalesce/guard cleanly; `cancel()` aborts in-flight download, deletes `.part`, and restores `available`; `installAndRestart()` refuses to overwrite Electron in unpackaged dev mode and passes custom install dir safely via env vars to NSIS `/S /D=<dir>`.

---

### Task 1: Pure Updater Protocol, Semver, Checksum & URL Security (`src/shared/updater.ts`)

**Files:**
- Create: `src/shared/updater.ts`
- Test: `tests/updater-shared.test.ts`

**Interfaces:**
- Produces:
  - `DEFAULT_UPDATE_REPO = 'KatoGrey/PoE2Grimoire'`
  - `UpdateStatus`: `'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'`
  - `UpdateReleaseInfo`: `{ version: string; tag: string; name: string; publishedAt: string; htmlUrl: string; notes: string; highlights: string[]; installerName?: string; installerUrl?: string; installerSize?: number; checksumUrl?: string; expectedSha256?: string; canDownload: boolean }`
  - `UpdateState`: `{ status: UpdateStatus; currentVersion: string; repo: string; releasesUrl: string; checkedAt?: number; release?: UpdateReleaseInfo; progress?: { downloaded: number; total: number; percent: number }; error?: string; manualOnly?: boolean; downloadedPath?: string }`
  - `UpdateSettings`: `{ autoCheck: boolean; dismissedVersion?: string }`
  - `parseSemver(raw: string): [number, number, number] | null`
  - `compareSemver(a: string, b: string): number`
  - `isAllowedUpdateUrl(raw: string): boolean`
  - `parseSha256File(text: string, filename: string): string | null`
  - `extractAssetSha256(digest: unknown): string | null`
  - `reconcileSha256(fromFile: string | null, fromApi: string | null): { sha256: string | null; mismatch: boolean }`
  - `extractReleaseHighlights(body: string, maxItems?: number): string[]`
  - `parseGithubRelease(payload: unknown, currentVersion: string, repo?: string): { isNewer: boolean; release: UpdateReleaseInfo } | null`
  - `shouldShowUpdateBanner(state: UpdateState | undefined, settings: UpdateSettings | undefined): boolean`

- [ ] **Step 1: Write failing unit tests in `tests/updater-shared.test.ts`** covering semver parsing/comparison, host allowlisting (valid GitHub hosts, `http:`, evil hosts, credentials in URL), `SHA256-*.txt` parsing, `asset.digest` parsing & mismatch detection, GitHub release selection (newer vs same vs older, draft/prerelease ignored, missing exe/checksum sets `canDownload: false`), release highlight extraction, and banner dismissal across versions.
- [ ] **Step 2: Run `npx vitest run tests/updater-shared.test.ts`** and verify RED.
- [ ] **Step 3: Implement `src/shared/updater.ts`** to satisfy every test cleanly.
- [ ] **Step 4: Run `npx vitest run tests/updater-shared.test.ts`** and verify GREEN.

---

### Task 2: Main-Process Updater Engine & Safe Detached Installer (`src/main/updater.ts`)

**Files:**
- Create: `src/main/updater.ts`
- Test: `tests/updater-main.test.ts`

**Interfaces:**
- Consumes: all exports from `src/shared/updater.ts`
- Produces:
  - `MAX_INSTALLER_BYTES = 350 * 1024 * 1024`
  - `buildWindowsUpdaterScript(): string` (static PowerShell script reading only `POE2G_UPD_PID`, `POE2G_UPD_EXE`, `POE2G_UPD_DIR`, `POE2G_UPD_APP`)
  - `hashFileSha256(filePath: string): Promise<string>`
  - `class AppUpdater` with dependency-injected `{ currentVersion, repo, updatesDir, isPackaged, appExePath, fetchImpl?, spawnImpl?, onQuit?, onStateChange? }`:
    - `getState(): UpdateState`
    - `startAutoCheck(enabled: boolean): void`
    - `setAutoCheck(enabled: boolean): void`
    - `checkForUpdates(opts?: { manual?: boolean }): Promise<UpdateState>`
    - `downloadUpdate(): Promise<UpdateState>`
    - `cancelDownload(): void`
    - `installAndRestart(): Promise<{ ok: true } | { ok: false; error: string }>`
    - `dispose(): void`

- [ ] **Step 1: Write failing tests in `tests/updater-main.test.ts`** covering:
  - Manual & background check against mocked GitHub API + `SHA256-*.txt` (newer release available, up-to-date, silent background error vs visible manual error, mismatched API digest vs `SHA256` file rejected).
  - Manual redirect validation (valid hop `github.com` → `objects.githubusercontent.com` succeeds; redirect to `https://evil.example/a.exe` fails and writes nothing; >5 hops fails).
  - Streaming download progress + exact SHA-256 verification → `ready` state; corrupted download bytes → deletes `.part` file & transitions to `error`; download exceeding `maxBytes` aborts & deletes `.part`; `cancelDownload()` aborts & returns to `available`; single-flight prevents overlapping downloads.
  - `installAndRestart()` re-hashes file (TOCTOU tamper after download is caught and refused!), refuses unpackaged dev mode cleanly, and in packaged mode spawns detached PowerShell with strictly env-passed `POE2G_UPD_*` variables (zero path interpolation in args/script) and invokes `onQuit()`.
- [ ] **Step 2: Run `npx vitest run tests/updater-main.test.ts`** and verify RED.
- [ ] **Step 3: Implement `src/main/updater.ts`**.
- [ ] **Step 4: Run `npx vitest run tests/updater-main.test.ts`** and verify GREEN.

---

### Task 3: Wire Settings, IPC, Main Orchestrator & System Tray

**Files:**
- Modify: `electron.vite.config.ts` (pass `DEFAULT_UPDATE_REPO` fallback for `__RELEASES_PAGE__` and `__UPDATE_REPO__` while keeping `releasesPage()` returning `''` on empty input)
- Modify: `src/shared/types.ts` (add `updates: UpdateSettings` to `Settings` & `DEFAULT_SETTINGS`, add `update?: UpdateState` to `AppState`)
- Modify: `src/main/settings.ts` (normalize `settings.updates` with `autoCheck !== false` and sanitized `dismissedVersion`)
- Modify: `src/shared/ipc.ts` (add `'updater:check'`, `'updater:download'`, `'updater:cancel'`, `'updater:install'`, `'updater:dismiss'` to `Invokes`)
- Modify: `src/preload/index.ts` (add the 5 updater channels to `INVOKE_ALLOW`)
- Modify: `src/main/tray.ts` (accept optional `update?: UpdateState` in `tray.update(paused, peek, update?)` and `checkUpdates` / `installUpdate` / `openUpdates` callbacks so tray tooltip & menu reflect available/ready updates)
- Modify: `src/main/app.ts` (instantiate `AppUpdater`, register the 5 `codex`-only IPC handlers, start scheduled checks when `!isTest() && !isShots()`, sync `settings.updates.autoCheck` on `settings:patch`, include `update: this.updater.getState()` in `state()`, refresh tray on state change, dispose in `shutdown()`)
- Test: update/add tests in `tests/settings.test.ts` (or `tests/updater-shared.test.ts`) verifying `normalizeSettings` preserves/clamps `updates` and `patchSettings` merges `updates` cleanly.

- [ ] **Step 1: Add failing test for `normalizeSettings` & `patchSettings` handling `updates`** and verify RED.
- [ ] **Step 2: Wire `electron.vite.config.ts`, `types.ts`, `settings.ts`, `ipc.ts`, `preload/index.ts`, `tray.ts`, and `app.ts`**.
- [ ] **Step 3: Run `npm run typecheck` and `npx vitest run`** and verify GREEN.

---

### Task 4: Renderer UI — Dismissible Update Banner & Settings Updates Card

**Files:**
- Create: `src/renderer/src/components/UpdateBanner.tsx` (compact Wraeclast-styled banner rendered in `App.tsx` above the active view when `shouldShowUpdateBanner` is true: shows version, 1-line summary / progress bar / ready state, `Download` / `Cancel` / `Install & Restart` / `Release notes` / `×` dismiss; stays sleek at narrow 460px docked widths and fullscreen!)
- Create: `src/renderer/src/components/UpdatePanel.tsx` (richer card inside `Settings → Data` showing current version, status badge, last checked time, auto-check toggle, Check Now / Download / Cancel / Install & Restart buttons, progress bar, collapsible release highlights, and `GitHub releases ↗` link)
- Create: `src/renderer/src/styles/updater.css` (imported in `src/renderer/src/main.tsx`, using Wraeclast basalt/gilt CSS variables, responsive container/flex wrapping for narrow 460px dock and 135% zoom)
- Modify: `src/renderer/src/App.tsx` (render `<UpdateBanner state={state} openUpdates={() => setSettingsOpen(true)} />`, show subtle gilt dot on Settings gear when an update is available/ready)
- Modify: `src/renderer/src/views/Settings.tsx` (render `<UpdatePanel state={state} onPatchUpdates={...} releasesPage={releasesPage} />` cleanly in the Data & System tab, and support opening directly to the `data` tab if triggered from the banner or tray!)
- Modify: `src/renderer/src/main.tsx` (import `./styles/updater.css`)

- [ ] **Step 1: Implement `UpdateBanner.tsx`, `UpdatePanel.tsx`, `updater.css`, and wire into `App.tsx`, `Settings.tsx`, `main.tsx`**.
- [ ] **Step 2: Run `npm run typecheck`, `npx vitest run`, and `npm run build`** to confirm zero warnings/errors.

---

### Task 5: Independent Audit, Live Electron Visual Verification, & v0.7.2 Public Release + Local Upgrade

**Files:**
- Modify: `package.json` (`0.7.1` → `0.7.2`), `docs/releases/v0.7.2.md`, `docs/quick-start.md`, `docs/start-here.html`, `README.md`

- [ ] **Step 1: Dispatch a fresh independent Code Reviewer** (`Model: 'inherit'`) to audit every line of the auto-updater for security, race conditions, Windows NSIS edge cases, and UI polish. Fix any findings immediately.
- [ ] **Step 2: Capture live Electron screenshots** (isolated test profile, never touching `%APPDATA%\PoE2Grimoire`) showing:
  - Update Banner (`available`, `downloading 64%`, `ready` states) in both **narrow docked (460px)** and **fullscreen** layouts,
  - `Settings → Data` Update Panel (`up-to-date`, `available` with highlights, `ready`).
  Visually inspect every PNG with `read_file` and fix any overflow, clipping, or contrast issues.
- [ ] **Step 3: Merge `feat/in-game-experience-070` (including v0.7.0, v0.7.1 Duelist fix, and v0.7.2 auto-updater) cleanly into `main`**, bump version to `0.7.2`, write `docs/releases/v0.7.2.md`, run full `npm run typecheck`, `npm test`, `npm audit --omit=dev --audit-level=high`, `npm run dist`, and `npm run share`.
- [ ] **Step 4: Push `main` and tag `v0.7.2` to public `KatoGrey/PoE2Grimoire`**, publish GitHub Release `v0.7.2` with `PoE2Grimoire-0.7.2-Windows.zip`, `PoE2Grimoire-Setup-0.7.2.exe`, and `SHA256-0.7.2.txt`, and verify remote asset SHA-256 digests + anonymous API check.
- [ ] **Step 5: Back up `%APPDATA%\PoE2Grimoire` to `research/before-072`**, upgrade the user's installed app cleanly from `0.7.1` → `0.7.2` (leaving `PathOfExileSteam` untouched), verify `ProductVersion: 0.7.2.0` + `app.asar` hash + running process + preserved profile.
