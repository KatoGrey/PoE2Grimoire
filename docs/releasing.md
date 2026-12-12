# Windows release process

Build with Windows x64, Node 24 and npm. The Windows installer is unsigned. GitHub downloads are manual and the app never tries to install an update from a private repository.

## Verify a candidate

1. Align the version in `package.json`, `package-lock.json` and `docs/releases/v<version>.md`. The release tag uses a leading `v`.
2. From a clean checkout run the commands below. Setting `GITHUB_REPOSITORY` to the actual owner and repository during a build enables the GitHub releases link in Settings. GitHub Actions supplies this automatically.

```powershell
npm ci
node node_modules/electron/install.js
npm run typecheck
npm test -- --maxWorkers=4
npm audit --omit=dev --audit-level=high
npm run dist
npm run share
```

3. Review the checksum file under `dist`. It includes the setup executable and the Windows ZIP. The checksum inside the ZIP covers the installer only. Verify the packaged reader with `dist\win-unpacked\resources\live\TooltipReader.exe --self-test` on a PC with English Windows OCR installed.
4. Confirm fresh installation and upgrade behavior on a test profile. Check the dock, full workspace, shortcuts, manual tooltip read, saved guides, private backup restore and friend share. Test a real game and a real stream separately when available.

## GitHub workflow

[Windows release](../.github/workflows/windows.yml) tests pull requests targeting main, pushes to main, version tags and manual runs. It builds an artifact without publishing from Electron Builder. A matching tag push also creates a **draft** GitHub release after the checks pass. The draft job receives write permission to repository contents. It needs no separate publishing token.

Review the draft before publishing. Verify the attached EXE and ZIP against the attached checksums. Keep the checksums from the same build as the binaries. Do not mix artifacts from different runs.

A private repository requires read access for each downloader. For direct sharing, distribute the verified Windows ZIP. Keep full backups, app data, local guide caches and test profiles out of releases.
