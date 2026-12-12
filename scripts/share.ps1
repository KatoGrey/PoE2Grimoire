# Requires a local npm run dist build. Packages only the public player files.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

# Windows PowerShell launched from a hosted pwsh runner can lack Get-FileHash.
# Use the same streaming SHA-256 implementation for disk files and ZIP entries.
function Get-StreamDigest {
  param([Parameter(Mandatory)][System.IO.Stream]$InputStream)
  $algorithm = [System.Security.Cryptography.SHA256]::Create()
  try {
    return [BitConverter]::ToString($algorithm.ComputeHash($InputStream)).Replace('-', '').ToLowerInvariant()
  } finally { $algorithm.Dispose() }
}

function Get-AssetDigest {
  param([Parameter(Mandatory)][string]$Path)
  $stream = [System.IO.File]::OpenRead($Path)
  try { return Get-StreamDigest -InputStream $stream }
  finally { $stream.Dispose() }
}

$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+([.-][a-zA-Z0-9.-]+)?$') { throw 'Invalid package version.' }
$dist = Join-Path $root 'dist'
$installer = "PoE2Grimoire-Setup-$version.exe"
$checksum = "SHA256-$version.txt"
$source = Join-Path $dist $installer
$zip = Join-Path $dist "PoE2Grimoire-$version-Windows.zip"
$unpacked = Join-Path $dist 'win-unpacked'
$executable = Join-Path $unpacked 'PoE2Grimoire.exe'
if ((Get-Item -LiteralPath $executable).VersionInfo.ProductVersion -ne "$version.0") {
  throw "Rebuild the Windows release for $version before sharing."
}
foreach ($required in @('app.asar', 'live\TooltipReader.exe', 'live\noactivate64.dll', 'licenses\PoE2Grimoire.txt', 'licenses\OFL-Cinzel.txt', 'licenses\OFL-AlegreyaSans.txt')) {
  $path = Join-Path (Join-Path $unpacked 'resources') $required
  if (!(Test-Path -LiteralPath $path -PathType Leaf) -or (Get-Item -LiteralPath $path).Length -eq 0) {
    throw "Missing packaged file $required"
  }
}
$installerHash = Get-AssetDigest -Path $source
"$installerHash  $installer" | Set-Content -LiteralPath (Join-Path $dist $checksum) -Encoding ASCII
$files = [ordered]@{
  $installer = $source
  $checksum = (Join-Path $dist $checksum)
  'START HERE.html' = (Join-Path $root 'docs\start-here.html')
  'quick-start.md' = (Join-Path $root 'docs\quick-start.md')
  'geforce-now.md' = (Join-Path $root 'docs\geforce-now.md')
}
$temp = Join-Path $dist ("package-" + [Guid]::NewGuid().ToString('N') + '.zip')
$archive = [IO.Compression.ZipFile]::Open($temp, 'Create')
try {
  foreach ($item in $files.GetEnumerator()) {
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $item.Value, $item.Key, 'NoCompression')
  }
} finally { $archive.Dispose() }
$archive = [IO.Compression.ZipFile]::OpenRead($temp)
try {
  if ($archive.Entries.Count -ne $files.Count) { throw 'Unexpected archive contents.' }
  foreach ($item in $files.GetEnumerator()) {
    $stream = $archive.GetEntry($item.Key).Open()
    try {
      $hash = Get-StreamDigest -InputStream $stream
      if ($hash -ne (Get-AssetDigest -Path $item.Value)) {
        throw "Verification failed for $($item.Key)"
      }
      Write-Output "Verified $($item.Key)"
    } finally { $stream.Dispose() }
  }
} finally { $archive.Dispose() }
Move-Item -LiteralPath $temp -Destination $zip -Force
$zipHash = Get-AssetDigest -Path $zip
@("$installerHash  $installer", "$zipHash  $([IO.Path]::GetFileName($zip))") |
  Set-Content -LiteralPath (Join-Path $dist $checksum) -Encoding Ascii
Write-Output "Verified $zip"
Get-Content -LiteralPath (Join-Path $dist $checksum)
