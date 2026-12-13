# Read-only sample of the installed Windows overlay. No game input or frame capture.
[CmdletBinding()]
param(
  [ValidateRange(1, 3600)][int]$Seconds = 60,
  [string]$InstallFolder = (Join-Path $env:LOCALAPPDATA 'Programs\PoE2Grimoire')
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $InstallFolder).Path
$main = Join-Path $root 'PoE2Grimoire.exe'
$helper = Join-Path $root 'resources\live\TooltipReader.exe'
$version = (Get-Item -LiteralPath $main).VersionInfo.ProductVersion
function Get-GrimoireSample {
  $totals = @{ processes = 0; helpers = 0; working = 0L; private = 0L; cpu = @{} }
  foreach ($p in (Get-Process -Name PoE2Grimoire,TooltipReader -ErrorAction SilentlyContinue)) {
    try {
      if ($p.Path -ne $main -and $p.Path -ne $helper) { continue }
      $key = "$($p.Id)/$($p.StartTime.Ticks)"
      $cpu = $p.TotalProcessorTime.TotalSeconds
      $ws = $p.WorkingSet64
      $priv = $p.PrivateMemorySize64
      if ($p.HasExited) { continue }
      $totals.cpu[$key] = $cpu
      $totals.working += $ws
      $totals.private += $priv
      $totals.processes++
      if ($p.Path -eq $helper) { $totals.helpers++ }
    } catch [System.InvalidOperationException] {
      # A transient window may close between enumeration and sampling.
      continue
    } finally {
      $p.Dispose()
    }
  }
  return $totals
}

$previous = Get-GrimoireSample
if (!$previous.processes) { throw 'PoE2Grimoire is not running from this installation.' }
$watch = [Diagnostics.Stopwatch]::StartNew()
$last = 0
for ($i = 1; $i -le $Seconds; $i++) {
  Start-Sleep -Milliseconds 1000
  $current = Get-GrimoireSample
  $now = $watch.Elapsed.TotalSeconds
  $cpu = 0
  # Sum CPU time only for the same process lifetime across samples. Flag churn
  # rather than attributing all historic CPU to a newly observed process.
  $changed = $current.processes -ne $previous.processes
  foreach ($key in $current.cpu.Keys) {
    if ($previous.cpu.ContainsKey($key)) {
      $cpu += $current.cpu[$key] - $previous.cpu[$key]
    } else { $changed = $true }
  }
  [pscustomobject]@{
    Version = $version
    Seconds = [math]::Round($now, 2)
    Processes = $current.processes
    Readers = $current.helpers
    WorkingMiB = [math]::Round($current.working / 1MB, 1)
    PrivateMiB = [math]::Round($current.private / 1MB, 1)
    PercentOfOneCore = [math]::Round(100 * $cpu / ($now - $last), 2)
    ProcessesChanged = $changed
  }
  if (!$current.processes) { break }
  $last = $now
  $previous = $current
}
